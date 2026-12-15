/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { DeleteFilesParams } from 'vscode-languageserver';
import { LoggerInterface } from '@salesforce/apex-lsp-shared';

import { ApexStorageManager } from '../storage/ApexStorageManager';
import {
  ApexSymbolProcessingManager,
  ISymbolManager,
} from '@salesforce/apex-lsp-parser-ast';
import {
  FileLifecycleService,
  type FileOperationOutcome,
} from './FileLifecycleService';

/**
 * Interface for document delete processing functionality
 */
export interface IDocumentDeleteProcessor {
  /**
   * Process a file delete event
   * @param event The file delete event
   * @returns Promise resolving to void
   */
  processDocumentDelete(event: DeleteFilesParams): Promise<void>;
}

/**
 * Service for processing file delete events on THIS process's state.
 * This is the ONLY place where symbols should be removed from the symbol manager/graph.
 *
 * Delegates to {@link FileLifecycleService} (W-23631139), so folder deletes
 * (prefix match over stored URIs), non-workspace schemes, tombstones and
 * per-URI caches are handled the same way here as on the data owner. With
 * workers enabled the data owner applies the delete to the authoritative
 * store/graph and this service cleans the coordinator's own copies; with
 * workers disabled it is the only implementation.
 */
export class DocumentDeleteProcessingService implements IDocumentDeleteProcessor {
  private readonly logger: LoggerInterface;
  private readonly symbolManager: ISymbolManager;

  constructor(logger: LoggerInterface, symbolManager?: ISymbolManager) {
    this.logger = logger;
    this.symbolManager =
      symbolManager ||
      ApexSymbolProcessingManager.getInstance().getSymbolManager();
  }

  /**
   * Process a file delete event
   * @param event The file delete event
   * @returns Promise resolving to void
   */
  public async processDocumentDelete(event: DeleteFilesParams): Promise<void> {
    this.logger.debug(
      () =>
        `Processing file delete for: ${event.files.map((f: { uri: string }) => f.uri).join(', ')}`,
    );

    const outcome = await this.lifecycleService().deleteFiles(
      event.files.map((f) => f.uri),
    );

    this.logger.debug(
      () =>
        `File delete processed for ${event.files.length} file(s), ` +
        `${outcome.evictedUris.length} URI(s) evicted`,
    );
  }

  /** Apply a rename/move to this process's state (old URIs evicted first). */
  public renameFiles(
    files: ReadonlyArray<{ readonly oldUri: string; readonly newUri: string }>,
  ): Promise<FileOperationOutcome> {
    return this.lifecycleService().renameFiles(files);
  }

  /** Re-admit created URIs (clear tombstones) in this process. */
  public createFiles(uris: readonly string[]): FileOperationOutcome {
    return this.lifecycleService().createFiles(uris);
  }

  /** Remove artifacts accepted for a registered URI scheme. */
  public evictUriScheme(scheme: string): Promise<FileOperationOutcome> {
    return this.lifecycleService().evictUriScheme(scheme);
  }

  private lifecycleService(): FileLifecycleService {
    return new FileLifecycleService({
      symbolManager: this.symbolManager,
      storageManager: {
        getStorage: () => ApexStorageManager.getInstance().getStorage(),
      },
      logger: this.logger,
    });
  }
}
