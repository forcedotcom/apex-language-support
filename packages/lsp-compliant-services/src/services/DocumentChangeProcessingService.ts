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

import { DocumentLifecycleState } from './DocumentLifecycleState';
import { DocumentProcessingService } from './DocumentProcessingService';
import { DocumentSymbolResultStore } from './DocumentSymbolResultStore';

/**
 * Interface for document change processing functionality
 */
export interface IDocumentChangeProcessor {
  /**
   * Process a document change event (LSP notification - fire-and-forget)
   * @param event The document change event
   */
  processDocumentChange(event: TextDocumentChangeEvent<TextDocument>): void;
}

/**
 * Service for processing document change events.
 *
 * Delegates to the same shared tier-1 pipeline used by didOpen
 * (parse with VisibilitySymbolListener, setDocument, addSymbolTable, cache merge).
 *
 * The DocumentChangeBatcher debounces rapid edits per-URI before calling this
 * service, so each invocation processes the latest document version.
 */
export class DocumentChangeProcessingService implements IDocumentChangeProcessor {
  private readonly logger: LoggerInterface;
  private readonly documentProcessingService: DocumentProcessingService;

  constructor(
    logger: LoggerInterface,
    documentProcessingService?: DocumentProcessingService,
  ) {
    this.logger = logger;
    this.documentProcessingService =
      documentProcessingService ?? new DocumentProcessingService(logger);
  }

  /**
   * Process a document change event (LSP notification - fire-and-forget)
   * Delegates to the shared tier-1 pipeline (same as didOpen):
   * parse → setDocument → addSymbolTable(version) → cache merge
   * @param event The document change event
   */
  public processDocumentChange(
    event: TextDocumentChangeEvent<TextDocument>,
  ): void {
    this.logger.debug(
      () =>
        `Processing document change for: ${event.document.uri} (version: ${event.document.version})`,
    );

    // A change stamped before a didClose this process has already applied
    // belongs to an ended editor session (W-23631139): applying it would
    // resurrect the closed URI with edited text. The worker topology enforces
    // the same guard on the data owner; this covers the coordinator-local path.
    // Likewise a change for a deleted (tombstoned) URI.
    const sessionEpoch = (event as { sessionEpoch?: number }).sessionEpoch;
    const lifecycle = DocumentLifecycleState.getInstance();
    if (
      lifecycle.isStaleSessionEpoch(event.document.uri, sessionEpoch) ||
      lifecycle.isDeleted(event.document.uri)
    ) {
      this.logger.debug(
        () =>
          `Dropping stale document change for ${event.document.uri} ` +
          `(session epoch ${sessionEpoch} closed, or file deleted)`,
      );
      return;
    }

    // documentSymbol cache is URI-keyed; invalidate eagerly on any content/version change.
    DocumentSymbolResultStore.getInstance().invalidate(event.document.uri);

    // Delegate to the shared tier-1 pipeline used by didOpen.
    // processDocumentOpenInternal handles: storage update, compile with
    // VisibilitySymbolListener, addSymbolTable(version), cache merge.
    this.documentProcessingService
      .processDocumentOpenInternal(event)
      .then(() => {
        this.logger.debug(
          () =>
            `Document change processed: ${event.document.uri} (version: ${event.document.version})`,
        );
      })
      .catch((error) => {
        this.logger.error(
          () =>
            `Error processing document change for ${event.document.uri}: ${error}`,
        );
      });
  }
}
