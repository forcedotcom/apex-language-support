/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { getLogger, type LoggerInterface } from '@salesforce/apex-lsp-shared';
import type {
  ISymbolManager,
  SymbolTable,
} from '@salesforce/apex-lsp-parser-ast';

import type { ApexStorageInterface } from '../storage/ApexStorageInterface';
import type { ApexStorageManager } from '../storage/ApexStorageManager';
import { fullDetailCursorBySymbolManager } from './cursor/fullDetailCursorCache';
import {
  DocumentLifecycleState,
  isWorkspaceFileOperationUri,
  uriIsWithin,
} from './DocumentLifecycleState';
import { getDocumentStateCache } from './DocumentStateCache';
import { DocumentSymbolResultStore } from './DocumentSymbolResultStore';

/** Outcome of a workspace file operation. */
export interface FileOperationOutcome {
  /** URIs evicted (deleted targets expanded to the stored URIs under them). */
  readonly evictedUris: string[];
  /** URIs re-admitted (tombstones cleared). */
  readonly admittedUris: string[];
}

export interface FileLifecycleDeps {
  readonly symbolManager: Pick<
    ISymbolManager,
    'removeFile' | 'getSymbolTableForFile'
  > & { readonly getAllFileUris?: () => readonly string[] };
  readonly storageManager: Pick<ApexStorageManager, 'getStorage'>;
  readonly lifecycle?: DocumentLifecycleState;
  /**
   * Per-URI hook for process-specific state the service cannot see (the data
   * owner's readiness latches and symbol-state flight recorder).
   */
  readonly onEvicted?: (uri: string) => void;
  readonly logger?: LoggerInterface;
}

/**
 * Applies workspace file operations (workspace/didDeleteFiles, didRenameFiles,
 * didCreateFiles) to one process's document state (W-23631139).
 *
 * The data owner runs it on its serialized write queue against the
 * authoritative store/graph; the coordinator runs it against its own copies
 * (and, with workers disabled, as the only implementation). Every operation is
 * idempotent: deleting an unknown URI is a no-op.
 *
 * Folder deletes are handled by URI prefix matching against the stored
 * documents (`<folder>/...`) — URI string mechanics, not semantic analysis.
 * Graph-only entries nested under a deleted folder that have no stored
 * document cannot be enumerated here; every workspace file is stored on
 * ingest, so that set is empty in practice.
 */
export class FileLifecycleService {
  private readonly lifecycle: DocumentLifecycleState;
  private readonly logger: LoggerInterface;

  constructor(private readonly deps: FileLifecycleDeps) {
    this.lifecycle = deps.lifecycle ?? DocumentLifecycleState.getInstance();
    this.logger = deps.logger ?? getLogger();
  }

  /**
   * Evict deleted files/folders: stored documents, graph symbols
   * (`removeFile` unregisters GlobalTypeRegistry entries, edges, file metadata
   * and caches), per-URI caches and workspace-origin marks; tombstone every
   * target so a late ingest or change cannot bring it back.
   */
  async deleteFiles(uris: readonly string[]): Promise<FileOperationOutcome> {
    const targets = uris.filter(isWorkspaceFileOperationUri);
    if (targets.length === 0) {
      return { evictedUris: [], admittedUris: [] };
    }

    // Tombstone first: anything racing this delete is refused from here on.
    for (const target of targets) {
      this.lifecycle.markDeleted(target);
    }

    let storage: ApexStorageInterface | null = null;
    try {
      storage = this.deps.storageManager.getStorage();
    } catch (error) {
      this.logger.error(
        () => `[FileLifecycle] Storage unavailable for delete: ${error}`,
      );
    }

    const evicted = new Set<string>(targets);
    if (storage) {
      try {
        const stored = await storage.getAllDocumentContents();
        for (const { uri } of stored) {
          if (targets.some((target) => uriIsWithin(uri, target))) {
            evicted.add(uri);
          }
        }
      } catch (error) {
        // Folder expansion is best-effort; exact targets are still evicted.
        this.logger.error(
          () => `[FileLifecycle] Could not list stored documents: ${error}`,
        );
      }
    }

    for (const uri of evicted) {
      if (storage) {
        try {
          await storage.deleteDocument(uri);
        } catch (error) {
          this.logger.error(
            () => `[FileLifecycle] Error deleting stored ${uri}: ${error}`,
          );
        }
      }
      try {
        await this.deps.symbolManager.removeFile(uri);
      } catch (error) {
        this.logger.error(
          () => `[FileLifecycle] Error removing symbols for ${uri}: ${error}`,
        );
      }
      evictPerUriCaches(uri);
      this.lifecycle.forgetWorkspaceDocument(uri);
      this.deps.onEvicted?.(uri);
    }

    this.logger.debug(
      () =>
        `[FileLifecycle] Deleted ${targets.length} target(s), ` +
        `evicted ${evicted.size} URI(s)`,
    );
    return { evictedUris: [...evicted], admittedUris: [] };
  }

  /** Evict artifacts belonging to an explicitly registered URI scheme. */
  async evictUriScheme(scheme: string): Promise<FileOperationOutcome> {
    const graphUris = this.deps.symbolManager.getAllFileUris?.() ?? [];
    let storage: ApexStorageInterface | undefined;
    try {
      storage = this.deps.storageManager.getStorage();
    } catch (error) {
      this.logger.error(
        () =>
          `[FileLifecycle] Storage unavailable for catalog eviction: ${error}`,
      );
    }

    const storedUris = storage
      ? (await storage.getAllDocumentContents()).map(({ uri }) => uri)
      : [];
    const candidates = new Set([...graphUris, ...storedUris]);
    const evictedUris = await Promise.all(
      [...candidates].map(async (uri) =>
        (await this.isUriSchemeArtifact(uri, scheme)) ? uri : undefined,
      ),
    );

    const evicted = evictedUris.filter(
      (uri): uri is string => uri !== undefined,
    );
    for (const uri of evicted) {
      if (storage) {
        try {
          await storage.deleteDocument(uri);
        } catch (error) {
          this.logger.error(
            () =>
              `[FileLifecycle] Error deleting catalog document ${uri}: ${error}`,
          );
        }
      }
      try {
        await this.deps.symbolManager.removeFile(uri);
      } catch (error) {
        this.logger.error(
          () =>
            `[FileLifecycle] Error removing catalog symbols for ${uri}: ${error}`,
        );
      }
      evictPerUriCaches(uri);
      this.deps.onEvicted?.(uri);
    }
    this.logger.debug(
      () => `[FileLifecycle] Evicted ${evicted.length} catalog artifact(s)`,
    );
    return { evictedUris: evicted, admittedUris: [] };
  }

  private async isUriSchemeArtifact(
    uri: string,
    scheme: string,
  ): Promise<boolean> {
    if (uriScheme(uri) === scheme) {
      return true;
    }
    const table = await this.deps.symbolManager.getSymbolTableForFile(uri);
    return tableHasDefinitionTargetForScheme(table, scheme);
  }

  /**
   * Rename / move: evict every old URI (as {@link deleteFiles}) strictly
   * before admitting any new URI, so a case-only rename (old and new may
   * normalize to the same graph key) can never delete the new file's state.
   * Content for the new URIs is NOT moved here; it arrives separately (a
   * one-file workspace ingest from the client, or a didOpen).
   */
  async renameFiles(
    files: ReadonlyArray<{ readonly oldUri: string; readonly newUri: string }>,
  ): Promise<FileOperationOutcome> {
    const deleted = await this.deleteFiles(files.map((f) => f.oldUri));
    const admitted = this.createFiles(files.map((f) => f.newUri));
    return {
      evictedUris: deleted.evictedUris,
      admittedUris: admitted.admittedUris,
    };
  }

  /**
   * Created files/folders: clear tombstones so a following ingest for them is
   * accepted. Stores nothing — content is supplied by that ingest.
   */
  createFiles(uris: readonly string[]): FileOperationOutcome {
    const admittedUris = uris.filter(isWorkspaceFileOperationUri);
    for (const uri of admittedUris) {
      this.lifecycle.admit(uri);
    }
    return { evictedUris: [], admittedUris };
  }
}

const uriScheme = (uri: string): string =>
  uri.slice(0, uri.indexOf(':')).toLowerCase();

const tableHasDefinitionTargetForScheme = (
  table: SymbolTable | undefined,
  scheme: string,
): boolean =>
  table
    ?.getRoots()
    .some(
      (symbol) => uriScheme(symbol.definitionTarget?.uri ?? '') === scheme,
    ) ?? false;

function evictPerUriCaches(uri: string): void {
  try {
    getDocumentStateCache().invalidate(uri);
  } catch {
    // Cache not initialised in this process.
  }
  try {
    DocumentSymbolResultStore.getInstance().invalidate(uri);
  } catch {
    // Store not initialised in this process.
  }
}

/**
 * Request-pool worker eviction (W-23631139): each pool worker keeps a
 * persistent local symbol manager that only accumulates tables loaded from the
 * data owner, a full-detail cursor cache and local document copies. Drop all
 * of them for the evicted URIs (and any local copy nested under one, for
 * folder deletes) so a later request cannot resolve against a deleted file.
 * @returns the number of URIs evicted
 */
export async function evictFilesFromRequestWorker(
  svc: {
    readonly symbolManager: Pick<ISymbolManager, 'removeFile'>;
    readonly storageManager: Pick<ApexStorageManager, 'getStorage'>;
  },
  uris: readonly string[],
): Promise<number> {
  if (uris.length === 0) {
    return 0;
  }
  const storage = svc.storageManager.getStorage();
  const evicted = new Set(uris);
  for (const { uri } of await storage.getAllDocumentContents()) {
    if (uris.some((target) => uriIsWithin(uri, target))) {
      evicted.add(uri);
    }
  }
  const cursorCache = fullDetailCursorBySymbolManager.get(
    svc.symbolManager as never,
  );
  for (const uri of evicted) {
    await storage.deleteDocument(uri);
    await svc.symbolManager.removeFile(uri);
    cursorCache?.delete(uri);
    evictPerUriCaches(uri);
  }
  return evicted.size;
}
