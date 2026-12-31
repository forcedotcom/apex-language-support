/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { TextDocumentChangeEvent } from 'vscode-languageserver';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { LoggerInterface } from '@salesforce/apex-lsp-shared';

import { ApexStorageManager } from '../storage/ApexStorageManager';
import { shouldRetainStoredDocumentOnClose } from './DocumentLifecycleState';
import { getDocumentStateCache } from './DocumentStateCache';
import { DocumentSymbolResultStore } from './DocumentSymbolResultStore';

/**
 * Interface for document close processing functionality
 */
export interface IDocumentCloseProcessor {
  /**
   * Process a document close event (LSP notification - fire-and-forget)
   * @param event The document close event
   */
  processDocumentClose(event: TextDocumentChangeEvent<TextDocument>): void;
}

/**
 * Service for processing document close events.
 *
 * A close ends the EDITOR SESSION, not the file (W-23631139). Workspace-backed
 * documents keep their last known stored text so stored-document scans
 * (rename / find-references candidate discovery) still see them; only
 * in-memory-only documents (untitled buffers, synthetic read-only sources)
 * are dropped. See {@link shouldRetainStoredDocumentOnClose} for the exact
 * rule and why the last known text (not a delete) is the safe interim value.
 *
 * Symbols are NOT removed here - only didDelete operations remove symbols.
 * Per-session caches (document state, documentSymbol result) are always
 * invalidated: they must not outlive the editor session.
 */
export class DocumentCloseProcessingService implements IDocumentCloseProcessor {
  private readonly logger: LoggerInterface;

  constructor(logger: LoggerInterface) {
    this.logger = logger;
  }

  /**
   * Process a document close event (LSP notification - fire-and-forget).
   * Returns a promise that settles once storage and caches have been updated,
   * for callers (the data owner's serialized write queue) that must sequence
   * on it; fire-and-forget callers may ignore it.
   * @param event The document close event
   */
  public processDocumentClose(
    event: TextDocumentChangeEvent<TextDocument>,
  ): Promise<void> {
    this.logger.debug(
      () =>
        `Processing document close for: ${event.document.uri} (version: ${event.document.version})`,
    );

    return (async () => {
      // Get the storage manager instance
      let storage;
      try {
        const storageManager = ApexStorageManager.getInstance();
        storage = storageManager.getStorage();
      } catch (error) {
        this.logger.error(
          () =>
            `Error getting storage manager for ${event.document.uri}: ${error}`,
        );
        storage = null;
      }

      // Drop the stored document only when it has no workspace backing (its
      // sole copy was the editor buffer). VS Code restores discarded dirty
      // edits through didChange before didClose, so workspace text is current.
      if (storage && !shouldRetainStoredDocumentOnClose(event.document.uri)) {
        try {
          await storage.deleteDocument(event.document.uri);
        } catch (error) {
          this.logger.error(
            () =>
              `Error deleting document ${event.document.uri} from storage: ${error}`,
          );
        }
      }

      // Invalidate document state cache so stale compilation data is not reused
      // when the file is reopened. Symbols remain in SymbolManager for
      // cross-file operations (Go to Definition, Find References).
      try {
        getDocumentStateCache().invalidate(event.document.uri);
      } catch (error) {
        this.logger.error(
          () => `Error invalidating cache for ${event.document.uri}: ${error}`,
        );
      }

      // Invalidate cached documentSymbol result for the closed URI.
      try {
        DocumentSymbolResultStore.getInstance().invalidate(event.document.uri);
      } catch (error) {
        this.logger.error(
          () =>
            `Error invalidating documentSymbol cache for ${event.document.uri}: ${error}`,
        );
      }

      this.logger.debug(
        () =>
          `Document close processed: ${event.document.uri} (version: ${event.document.version})`,
      );
    })();
  }
}
