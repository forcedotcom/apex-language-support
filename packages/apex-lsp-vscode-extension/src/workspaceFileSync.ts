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
 * Client half of the workspace file lifecycle (W-23631139, narrowed by
 * W-25444931).
 *
 * The server learns about file operations through the standard
 * workspace/didCreateFiles / didRenameFiles notifications (advertised via
 * `workspace.fileOperations`), but those carry no content: a rename only evicts
 * the old URI. Apex sources stay lazily loaded (editor-driven), so this module
 * does NOT read or push files created, dropped or moved through VS Code
 * Explorer.
 *
 * The one exception is a language-server-driven type rename: the server's
 * `textDocument/rename` WorkspaceEdit carries `RenameFile` operations, which
 * this module records (see {@link WorkspaceFileSyncMiddleware.sendRequest}).
 * When VS Code then emits `workspace/didRenameFiles` for exactly those
 * destinations, their on-disk text is pushed as a one-file workspace batch
 * (`apex/sendWorkspaceBatch` + `apex/processWorkspaceBatches`, i.e. ingest +
 * compile on the data owner). Explorer renames, creates and drops are
 * forwarded for old-URI eviction only; the destination is deliberately left
 * lazy.
 *
 * Open editor buffers stay authoritative: the data owner keeps an open
 * document's content when an ingest for it arrives (see
 * DocumentLifecycleState.shouldSkipWorkspaceIngest).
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
  readonly fs?: Pick<vscode.FileSystem, 'readFile'>;
  readonly now?: () => number;
  readonly isInWorkspace?: (uri: vscode.Uri) => boolean;
  readonly namespaceOf?: (
    uris: readonly vscode.Uri[],
  ) => Promise<(uri: vscode.Uri) => string | undefined>;
}

type Middleware = NonNullable<LanguageClientOptions['middleware']>;

export type WorkspaceFileSyncMiddleware = Pick<
  Middleware,
  'didClose' | 'sendRequest'
> & {
  readonly workspace: Pick<
    NonNullable<Middleware['workspace']>,
    'didCreateFiles' | 'didRenameFiles'
  >;
};

/** How long a server-issued RenameFile destination awaits its didRenameFiles. */
const SERVER_RENAME_TTL_MS = 2 * 60 * 1000;

/** `RenameFile` destinations in a raw LSP WorkspaceEdit (documentChanges). */
const renameFileTargets = (edit: unknown): string[] => {
  const changes = (edit as { documentChanges?: unknown } | null | undefined)
    ?.documentChanges;
  if (!Array.isArray(changes)) {
    return [];
  }
  return changes.flatMap((change: unknown) => {
    const op = change as { kind?: unknown; newUri?: unknown };
    return op?.kind === 'rename' && typeof op.newUri === 'string'
      ? [op.newUri]
      : [];
  });
};

const APEX_SOURCE_EXTENSIONS = ['.cls', '.trigger'] as const;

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
  const now = deps.now ?? Date.now;
  const isInWorkspace =
    deps.isInWorkspace ??
    ((uri) => vscode.workspace.getWorkspaceFolder(uri) !== undefined);
  const namespaceOf = deps.namespaceOf ?? defaultNamespaceOf;

  /** Destination URIs (string form) of server-issued RenameFile ops → expiry. */
  const serverRenames = new Map<string, number>();

  const recordServerRenames = (edit: unknown): void => {
    const expiry = now() + SERVER_RENAME_TTL_MS;
    for (const target of renameFileTargets(edit)) {
      serverRenames.set(target, expiry);
    }
  };

  /** Consume (one-shot) a server-issued rename destination if still pending. */
  const consumeServerRename = (uri: vscode.Uri): boolean => {
    const key = uri.toString();
    const expiry = serverRenames.get(key);
    if (expiry === undefined) {
      return false;
    }
    serverRenames.delete(key);
    return expiry >= now();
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

  const middleware: WorkspaceFileSyncMiddleware = {
    // Observe (never alter) the server's rename response so its RenameFile
    // destinations can be correlated with the later didRenameFiles.
    sendRequest: async (type, params, token, next) => {
      const result = await next(type, params, token);
      const method = typeof type === 'string' ? type : type.method;
      if (method === 'textDocument/rename') {
        recordServerRenames(result);
      }
      return result;
    },
    // VS Code sends a restoring didChange before didClose when a user discards
    // dirty edits. Forwarding the close is therefore sufficient: re-reading
    // and recompiling the same on-disk file would discard the completed
    // version-bound lifecycle result on every clean close.
    didClose: async (document, next) => {
      await next(document);
    },
    workspace: {
      // Notify first: the server evicts the old URIs. Only destinations the
      // server itself issued as RenameFile ops are ingested; an Explorer rename
      // destination stays lazy.
      didRenameFiles: async (event, next) => {
        await next(event);
        const correlated: vscode.Uri[] = [];
        const lazy: string[] = [];
        for (const file of event.files) {
          if (
            consumeServerRename(file.newUri) &&
            isInWorkspace(file.newUri) &&
            isApexSourceUri(file.newUri)
          ) {
            correlated.push(file.newUri);
          } else {
            lazy.push(file.newUri.toString());
          }
        }
        if (lazy.length > 0) {
          logToOutputChannel(
            `📄 [file-sync] rename origin=explorer: left lazy (not ingested): ${lazy.join(', ')}`,
            'debug',
          );
        }
        await pushFiles(correlated, 'server-rename');
      },
      // Explorer create / drop never reads or ingests content; sources load
      // lazily when an editor or reference needs them.
      didCreateFiles: async (event, next) => {
        await next(event);
        const created = event.files.map((file) => file.toString()).join(', ');
        logToOutputChannel(
          `📄 [file-sync] create origin=explorer: left lazy: ${created}`,
          'debug',
        );
      },
    },
  };

  return {
    middleware,
    /** File-operation pushes are awaited by their middleware handlers. */
    whenIdle: async (): Promise<void> => undefined,
  };
};
