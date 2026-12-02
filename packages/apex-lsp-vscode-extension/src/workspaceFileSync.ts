/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import * as vscode from 'vscode';
import type { LanguageClientOptions } from 'vscode-languageclient';
import {
  formattedError,
  type SendWorkspaceBatchParams,
} from '@salesforce/apex-lsp-shared';
import {
  compressWorkspaceFileBatch,
  createWorkspaceFileBatches,
  encodeWorkspaceBatchForTransport,
  type ApexClientCore,
  type WorkspaceFileInput,
} from '@salesforce/apex-lsp-client';
import { logToOutputChannel } from './logging';
import {
  loadWorkspaceNamespaceRoots,
  namespaceForUri,
} from './workspace-namespace-provenance';

/**
 * Client half of the workspace file lifecycle (W-23631139).
 *
 * The server learns about file operations through the standard
 * workspace/didCreateFiles / didRenameFiles notifications (advertised via
 * `workspace.fileOperations`), but those carry no content: a rename only evicts
 * the old URI and re-admits the new one. This module then pushes the on-disk
 * text of every affected Apex file as a one-file workspace batch
 * (`apex/sendWorkspaceBatch` + `apex/processWorkspaceBatches`, i.e. ingest +
 * compile on the data owner).
 *
 * On didClose the server keeps the last known text of a workspace document;
 * re-pushing the on-disk text reverts edits the user discarded when closing.
 *
 * Open editor buffers stay authoritative: the data owner keeps an open
 * document's content when an ingest for it arrives (see
 * DocumentLifecycleState.shouldSkipWorkspaceIngest), so pushing a renamed file
 * that is open in an editor cannot clobber unsaved edits.
 *
 * Everything here is URI/path mechanics and file transport; the server parses
 * the content.
 */

type WorkspaceBatchSender = Pick<
  ApexClientCore,
  'sendWorkspaceBatch' | 'processWorkspaceBatches'
>;

interface WorkspaceFileSyncDeps {
  /** The running client, or undefined while (re)starting / stopped. */
  readonly getCore: () => WorkspaceBatchSender | undefined;
  readonly fs?: Pick<vscode.FileSystem, 'readFile' | 'stat' | 'readDirectory'>;
  readonly joinPath?: (base: vscode.Uri, name: string) => vscode.Uri;
  readonly isInWorkspace?: (uri: vscode.Uri) => boolean;
  readonly namespaceOf?: (
    uris: readonly vscode.Uri[],
  ) => Promise<(uri: vscode.Uri) => string | undefined>;
}

type Middleware = NonNullable<LanguageClientOptions['middleware']>;

export type WorkspaceFileSyncMiddleware = Pick<Middleware, 'didClose'> & {
  readonly workspace: Pick<
    NonNullable<Middleware['workspace']>,
    'didCreateFiles' | 'didRenameFiles'
  >;
};

const APEX_SOURCE_EXTENSIONS = ['.cls', '.trigger'] as const;

/** Folders never worth enumerating for workspace Apex sources. */
const SKIPPED_FOLDER_NAMES = new Set(['node_modules', '.git', '.sf', '.sfdx']);

/** True for `.cls` / `.trigger` URIs (case-insensitive path suffix). */
export const isApexSourceUri = (uri: vscode.Uri): boolean => {
  const path = uri.path.toLowerCase();
  return APEX_SOURCE_EXTENSIONS.some((extension) => path.endsWith(extension));
};

const defaultNamespaceOf = async (): Promise<
  (uri: vscode.Uri) => string | undefined
> => {
  const roots = await loadWorkspaceNamespaceRoots();
  return (uri) => namespaceForUri(uri, roots);
};

const createSessionId = (reason: string): string =>
  `workspace-file-sync-${reason}-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 9)}`;

export const createWorkspaceFileSync = (deps: WorkspaceFileSyncDeps) => {
  const fs = deps.fs ?? vscode.workspace.fs;
  const joinPath =
    deps.joinPath ?? ((base, name) => vscode.Uri.joinPath(base, name));
  const isInWorkspace =
    deps.isInWorkspace ??
    ((uri) => vscode.workspace.getWorkspaceFolder(uri) !== undefined);
  const namespaceOf = deps.namespaceOf ?? defaultNamespaceOf;

  /**
   * Expand file and folder URIs to the Apex source files they contain. A URI
   * that no longer exists (or cannot be stat'ed) contributes nothing.
   */
  const collectApexFiles = async (
    uris: readonly vscode.Uri[],
  ): Promise<vscode.Uri[]> => {
    const found = new Map<string, vscode.Uri>();
    const visit = async (uri: vscode.Uri): Promise<void> => {
      let type: vscode.FileType;
      try {
        type = (await fs.stat(uri)).type;
      } catch {
        return;
      }
      // FileType is a bit set (File = 1, Directory = 2, SymbolicLink = 64).
      if (type & 2) {
        let children: [string, vscode.FileType][];
        try {
          children = await fs.readDirectory(uri);
        } catch {
          return;
        }
        for (const [name, childType] of children) {
          if (childType & 2 && SKIPPED_FOLDER_NAMES.has(name)) {
            continue;
          }
          await visit(joinPath(uri, name));
        }
        return;
      }
      if (type & 1 && isApexSourceUri(uri)) {
        found.set(uri.toString(), uri);
      }
    };
    for (const uri of uris) {
      await visit(uri);
    }
    return [...found.values()];
  };

  /**
   * Read each file from disk (vscode.workspace.fs: desktop `file:` and web
   * `memfs:` alike) and push it as one workspace batch session (ingest +
   * compile). Unreadable files are skipped. Never throws.
   */
  const pushFiles = async (
    uris: readonly vscode.Uri[],
    reason: string,
  ): Promise<number> => {
    const core = deps.getCore();
    if (!core || uris.length === 0) {
      return 0;
    }
    try {
      const resolveNamespace = await namespaceOf(uris);
      const files: WorkspaceFileInput[] = [];
      for (const uri of uris) {
        try {
          const content = new TextDecoder().decode(await fs.readFile(uri));
          // URIs travel as strings (see lsp-custom-requests skill).
          files.push({
            uri: uri.toString(),
            version: 1,
            content,
            namespace: resolveNamespace(uri),
          });
        } catch {
          // Gone again (deleted / renamed away) — nothing to push.
        }
      }
      if (files.length === 0) {
        return 0;
      }
      const sessionId = createSessionId(reason);
      const batches = createWorkspaceFileBatches(files, files.length);
      for (const batch of batches) {
        const params: SendWorkspaceBatchParams = {
          sessionId,
          batchIndex: batch.batchIndex,
          totalBatches: batch.totalBatches,
          isLastBatch: batch.isLastBatch,
          compressedData: encodeWorkspaceBatchForTransport(
            compressWorkspaceFileBatch(batch),
          ),
          fileMetadata: batch.fileMetadata,
        };
        const stored = await core.sendWorkspaceBatch(params);
        if (!stored.success) {
          logToOutputChannel(
            `⚠️ [file-sync] ${reason}: batch rejected: ${stored.error ?? 'unknown error'}`,
            'warning',
          );
          return 0;
        }
      }
      const processed = await core.processWorkspaceBatches({
        sessionId,
        totalBatches: batches.length,
      });
      if (!processed.success) {
        logToOutputChannel(
          `⚠️ [file-sync] ${reason}: processing rejected: ${processed.error ?? 'unknown error'}`,
          'warning',
        );
        return 0;
      }
      logToOutputChannel(
        `📄 [file-sync] ${reason}: pushed ${files.length} file(s): ` +
          files.map((file) => file.uri).join(', '),
        'debug',
      );
      return files.length;
    } catch (error) {
      logToOutputChannel(
        `⚠️ [file-sync] ${reason}: failed to push files: ${formattedError(error)}`,
        'warning',
      );
      return 0;
    }
  };

  /** Push the Apex files under the given (new) file / folder URIs. */
  const pushCreatedOrMoved = async (
    uris: readonly vscode.Uri[],
    reason: string,
  ): Promise<number> =>
    pushFiles(await collectApexFiles(uris.filter(isInWorkspace)), reason);

  /**
   * After a workspace Apex document closes, re-push its on-disk text so the
   * server's stored copy drops any edits discarded on close. Untitled buffers
   * and documents outside the workspace (apexlib:, org artifacts) are skipped.
   */
  const pushClosedDocument = async (
    document: Pick<vscode.TextDocument, 'uri'>,
  ): Promise<number> => {
    const { uri } = document;
    if (uri.scheme === 'untitled' || !isApexSourceUri(uri)) {
      return 0;
    }
    if (!isInWorkspace(uri)) {
      return 0;
    }
    return pushFiles([uri], 'close');
  };

  const inFlight = new Set<Promise<unknown>>();
  const track = <T>(work: Promise<T>): void => {
    inFlight.add(work);
    void work.finally(() => inFlight.delete(work));
  };

  const middleware: WorkspaceFileSyncMiddleware = {
    // Send the close FIRST so the server ends the editor session before the
    // re-pushed text arrives (same connection, so it is received in order).
    // The push is not awaited: the client's close bookkeeping (pending change
    // cleanup) runs after this middleware resolves.
    didClose: async (document, next) => {
      await next(document);
      track(pushClosedDocument(document));
    },
    workspace: {
      // Notify first: the server evicts the old URIs and re-admits the new
      // ones, then accepts the new content.
      didRenameFiles: async (event, next) => {
        await next(event);
        await pushCreatedOrMoved(
          event.files.map((file) => file.newUri),
          'rename',
        );
      },
      didCreateFiles: async (event, next) => {
        await next(event);
        await pushCreatedOrMoved(event.files, 'create');
      },
    },
  };

  return {
    middleware,
    /** Resolves once every push started by the middleware has settled. */
    whenIdle: async (): Promise<void> => {
      while (inFlight.size > 0) {
        await Promise.allSettled([...inFlight]);
      }
    },
    collectApexFiles,
    pushFiles,
    pushCreatedOrMoved,
    pushClosedDocument,
  };
};
