/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import type { Mock } from 'vitest';
import { vi } from 'vitest';
import {
  DocumentCloseProcessingService,
  IDocumentCloseProcessor,
} from '../../src/services/DocumentCloseProcessingService';
import { TextDocumentChangeEvent } from 'vscode-languageserver';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { getLogger } from '@salesforce/apex-lsp-shared';
import { DocumentSymbolResultStore } from '../../src/services/DocumentSymbolResultStore';
import { ApexStorageManager } from '../../src/storage/ApexStorageManager';
import { getDocumentStateCache } from '../../src/services/DocumentStateCache';
import { DocumentLifecycleState } from '../../src/services/DocumentLifecycleState';

// Only mock storage - use real implementations for everything else
vi.mock('../../src/storage/ApexStorageManager');

const closeEvent = (
  uri: string,
  content = 'public class TestClass {}',
): TextDocumentChangeEvent<TextDocument> => ({
  document: TextDocument.create(uri, 'apex', 1, content),
});

describe('DocumentCloseProcessingService', () => {
  let service: DocumentCloseProcessingService;
  let logger: ReturnType<typeof getLogger>;
  let mockStorage: any;
  let mockDocumentSymbolCache: { invalidate: Mock };

  beforeEach(() => {
    vi.clearAllMocks();
    DocumentLifecycleState.resetInstance();

    logger = getLogger();

    mockStorage = {
      setDocument: vi.fn(),
      getDocument: vi.fn(),
      deleteDocument: vi.fn(),
      getAllDocuments: vi.fn(),
    };
    mockDocumentSymbolCache = {
      invalidate: vi.fn(),
    };
    vi.spyOn(DocumentSymbolResultStore, 'getInstance').mockReturnValue(
      mockDocumentSymbolCache as any,
    );

    (ApexStorageManager.getInstance as Mock).mockReturnValue({
      getStorage: vi.fn(() => mockStorage),
    });

    service = new DocumentCloseProcessingService(logger);
  });

  afterEach(() => {
    DocumentLifecycleState.resetInstance();
  });

  it('implements IDocumentCloseProcessor', () => {
    const processor: IDocumentCloseProcessor = service;
    expect(typeof processor.processDocumentClose).toBe('function');
  });

  describe('stored document retention (W-23631139)', () => {
    it.each([
      'file:///workspace/Consumer.cls',
      'vscode-test-web://mount/force-app/Consumer.cls',
      'memfs:/workspace/Consumer.cls',
      'reefs:/org/Consumer.cls',
    ])(
      'keeps the stored text of a workspace-filesystem document: %s',
      async (uri) => {
        await service.processDocumentClose(closeEvent(uri));
        expect(mockStorage.deleteDocument).not.toHaveBeenCalled();
      },
    );

    it('keeps a document that came from workspace ingestion on any scheme', async () => {
      const uri = 'custom-fs:/workspace/Ingested.cls';
      DocumentLifecycleState.getInstance().markWorkspaceDocument(uri);
      await service.processDocumentClose(closeEvent(uri));
      expect(mockStorage.deleteDocument).not.toHaveBeenCalled();
    });

    it.each([
      'untitled:Untitled-1',
      'custom-fs:/workspace/NeverIngested.cls',
      'apexlib://resources/StandardApexLibrary/System/String.cls',
      'apex-sobject://Account.cls',
      '',
    ])('drops an in-memory-only document: %s', async (uri) => {
      await service.processDocumentClose(closeEvent(uri));
      expect(mockStorage.deleteDocument).toHaveBeenCalledWith(uri);
    });

    it('settles only after the drop has been applied', async () => {
      let resolveDelete!: () => void;
      mockStorage.deleteDocument.mockReturnValue(
        new Promise<void>((resolve) => {
          resolveDelete = resolve;
        }),
      );
      let settled = false;
      const closing = service
        .processDocumentClose(closeEvent('untitled:Untitled-2'))
        .then(() => {
          settled = true;
        });
      await Promise.resolve();
      expect(settled).toBe(false);
      resolveDelete();
      await closing;
      expect(settled).toBe(true);
    });
  });

  describe('error scenarios', () => {
    it('handles a storage deletion failure', async () => {
      mockStorage.deleteDocument.mockRejectedValue(new Error('Storage error'));
      await expect(
        service.processDocumentClose(closeEvent('untitled:Untitled-3')),
      ).resolves.toBeUndefined();
      expect(mockStorage.deleteDocument).toHaveBeenCalled();
    });

    it('handles storage manager errors', async () => {
      (ApexStorageManager.getInstance as Mock).mockImplementation(() => {
        throw new Error('Storage manager not available');
      });
      const errorService = new DocumentCloseProcessingService(logger);
      await errorService.processDocumentClose(closeEvent('untitled:X'));
      expect(mockStorage.deleteDocument).not.toHaveBeenCalled();
    });
  });

  describe('cache invalidation', () => {
    it('invalidates the document state cache even when the text is kept', async () => {
      const cache = getDocumentStateCache();
      const testUri = 'file:///cachetest.cls';
      cache.merge(testUri, {
        diagnostics: [],
        documentVersion: 1,
        documentLength: 100,
        symbolsIndexed: false,
      });
      expect(cache.get(testUri, 1)).not.toBeNull();

      await service.processDocumentClose(closeEvent(testUri));

      expect(cache.get(testUri, 1)).toBeNull();
      expect(mockStorage.deleteDocument).not.toHaveBeenCalled();
    });

    it('invalidates the documentSymbol cache on close', async () => {
      const testUri = 'file:///docsymbol-cachetest.cls';
      await service.processDocumentClose(closeEvent(testUri));
      expect(mockDocumentSymbolCache.invalidate).toHaveBeenCalledWith(testUri);
    });
  });
});
