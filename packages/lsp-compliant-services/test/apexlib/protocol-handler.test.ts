/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import type { Mock } from 'vitest';
import { vi } from 'vitest';
import { ApexLibManagerImpl } from '../../src/apexlib/manager';
import { ApexLibProtocolHandler } from '../../src/apexlib/protocol-handler';
import { getLogger } from '@salesforce/apex-lsp-shared';

// Mock the logger
const mockLogger = {
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
} as any;
(getLogger as Mock).mockReturnValue(mockLogger);

vi.mock('@salesforce/apex-lsp-shared', async () => {
  const actual = await vi.importActual('@salesforce/apex-lsp-shared');
  return {
    ...actual,
    getLogger: vi.fn(),
  };
});

describe('ApexLibProtocolHandler', () => {
  let mockClient: any;
  let mockConfig: any;
  let handler: ApexLibProtocolHandler;

  beforeEach(() => {
    vi.clearAllMocks();

    mockClient = {
      sendRequest: vi.fn(),
      sendNotification: vi.fn(),
    };

    mockConfig = {
      customScheme: 'apexlib',
      languageId: 'apex',
      fileExtension: 'cls',
    };

    handler = new ApexLibProtocolHandler(mockClient, mockConfig);
  });

  describe('provideTextDocumentContent', () => {
    it('should resolve content through the language server', async () => {
      const uri = 'apexlib://resources/StandardApexLibrary/System/System.cls';
      const expectedContent = 'global class System { }';

      mockClient.sendRequest.mockResolvedValue({ content: expectedContent });

      const result = await handler.provideTextDocumentContent(uri);

      expect(result).toBe(expectedContent);
      expect(mockClient.sendRequest).toHaveBeenCalledWith('apexlib/resolve', {
        uri,
      });
      expect(mockClient.sendNotification).toHaveBeenCalledWith(
        'textDocument/didOpen',
        expect.objectContaining({
          textDocument: expect.objectContaining({
            uri,
            languageId: 'apex',
            version: 1,
          }),
        }),
      );
      expect(mockLogger.debug).toHaveBeenCalledWith(expect.any(Function));
    });

    it('should handle LSP resolve errors gracefully', async () => {
      const uri = 'apexlib://resources/StandardApexLibrary/System/System.cls';

      // Mock LSP resolve request to throw error
      mockClient.sendRequest.mockRejectedValue(new Error('LSP resolve failed'));

      await expect(handler.provideTextDocumentContent(uri)).rejects.toThrow(
        'LSP resolve failed',
      );
    });

    // Skip ResourceLoader error test due to implementation complexity

    it('should handle various standard Apex library URIs', async () => {
      const standardApexUris = [
        'apexlib://resources/StandardApexLibrary/System/System.cls',
        'apexlib://resources/StandardApexLibrary/Database/Database.cls',
        'apexlib://resources/StandardApexLibrary/Schema/Schema.cls',
        'apexlib://resources/StandardApexLibrary/System/Assert.cls',
        'apexlib://resources/StandardApexLibrary/System/Debug.cls',
      ];

      mockClient.sendRequest.mockResolvedValue({
        content: 'global class TestClass { }',
      });

      for (const uri of standardApexUris) {
        const result = await handler.provideTextDocumentContent(uri);
        expect(result).toBe('global class TestClass { }');
        expect(mockClient.sendNotification).toHaveBeenCalledWith(
          'textDocument/didOpen',
          expect.objectContaining({
            textDocument: expect.objectContaining({
              uri,
              languageId: 'apex',
              version: 1,
            }),
          }),
        );
      }
    });
  });
});

describe('ApexLibManagerImpl', () => {
  it('registers the virtual-document provider', async () => {
    const manager = new ApexLibManagerImpl(
      { sendRequest: vi.fn(), sendNotification: vi.fn() },
      {
        customScheme: 'apexlib',
        languageId: 'apex',
        fileExtension: 'cls',
        documentSelectors: [],
      },
    );
    const editorContext = {
      registerTextDocumentContentProvider: vi.fn(),
    };

    await manager.initialize(editorContext);

    expect(
      editorContext.registerTextDocumentContentProvider,
    ).toHaveBeenCalledWith('apexlib', manager.protocolHandler);
  });
});
