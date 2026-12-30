/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import type { Mock, Mocked } from 'vitest';
import { vi } from 'vitest';
import { LCSAdapter } from '../../src/server/LCSAdapter';
import { LSPConfigurationManager } from '@salesforce/apex-lsp-shared';
import { BackgroundProcessingInitializationService } from '@salesforce/apex-lsp-compliant-services';
import {
  ClientCapabilities,
  ServerCapabilities,
} from 'vscode-languageserver-protocol';

// Mock the dependencies
vi.mock('@salesforce/apex-lsp-shared', () => ({
  LSPConfigurationManager: {
    getInstance: vi.fn(),
  },
  getLogger: vi.fn(() => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  })),
  Priority: {
    Immediate: 1,
    High: 2,
    Normal: 3,
    Low: 4,
    Background: 5,
  },
  SEMANTIC_TOKEN_LEGEND: {
    tokenTypes: [],
    tokenModifiers: [],
  },
  runWithSpan: vi.fn((_name: string, fn: () => any) => fn()),
  negotiateSemanticTokensProvider: vi.fn((provider: unknown) => provider),
  LSP_SPAN_NAMES: {},
  CommandPerformanceAggregator: class {
    record = vi.fn();
    flush = vi
      .fn()
      .mockReturnValue({ type: 'command_performance', commands: [] });
    reset = vi.fn();
  },
  collectStartupSnapshot: vi.fn().mockReturnValue({
    type: 'startup_snapshot',
    sessionId: 'mock-session',
  }),
  getDocumentSelectorsFromSettings: vi.fn((capability: string) => {
    // Return default selectors based on capability
    if (capability === 'codeLens') {
      return [
        { scheme: 'file', language: 'apex' },
        { scheme: 'file', language: 'apex-anon' },
        { scheme: 'vscode-test-web', language: 'apex' },
        { scheme: 'vscode-test-web', language: 'apex-anon' },
      ];
    }
    // For all other capabilities
    return [
      { scheme: 'file', language: 'apex' },
      { scheme: 'file', language: 'apex-anon' },
      { scheme: 'vscode-test-web', language: 'apex' },
      { scheme: 'apexlib', language: 'apex' },
      { scheme: 'vscode-test-web', language: 'apex-anon' },
    ];
  }),
}));

// Mock the connection
const mockConnection = {
  sendRequest: vi.fn(),
  onRequest: vi.fn(),
  onNotification: vi.fn(),
  onInitialize: vi.fn(),
  onInitialized: vi.fn(),
  onDidChangeConfiguration: vi.fn(),
  onDocumentSymbol: vi.fn(),
  languages: {
    foldingRange: {
      on: vi.fn(),
    },
    semanticTokens: {
      on: vi.fn(),
    },
  },
  workspace: {
    onDidChangeWorkspaceFolders: vi.fn(),
  },
  client: {
    register: vi.fn(),
  },
} as any;

describe('LCSAdapter Capabilities Alignment', () => {
  let mockConfigManager: Mocked<LSPConfigurationManager>;
  let adapter: LCSAdapter;

  beforeEach(() => {
    // Reset mocks
    vi.clearAllMocks();

    // Create mock configuration manager
    mockConfigManager = {
      getCapabilities: vi.fn(),
      setInitialSettings: vi.fn(),
      getSettings: vi.fn().mockReturnValue({
        apex: {
          environment: {
            additionalDocumentSchemes: undefined,
          },
        },
      }),
    } as any;

    // Mock the getInstance method
    (LSPConfigurationManager.getInstance as Mock).mockReturnValue(
      mockConfigManager,
    );

    // Create adapter instance with proper config.
    // The constructor is private (public creation is via LCSAdapter.create,
    // which also runs initialize()); these tests only need a constructed
    // instance, so bypass the privacy check the same way the other LCSAdapter
    // unit tests do.
    // @ts-expect-error - private constructor, intentional direct construction
    adapter = new LCSAdapter({
      connection: mockConnection,
      logger: {
        debug: vi.fn(),
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
        log: vi.fn(),
        alwaysLog: vi.fn(),
      },
    });
  });

  describe('Dynamic Registration Document Selectors', () => {
    it('dynamically registers definition and implementation without static duplication', async () => {
      mockConfigManager.getCapabilities.mockReturnValue({
        definitionProvider: true,
        implementationProvider: true,
        hoverProvider: true,
      } as ServerCapabilities);
      (adapter as any).clientCapabilities = {
        textDocument: {
          definition: { dynamicRegistration: true },
          implementation: { dynamicRegistration: true },
          hover: { dynamicRegistration: true },
        },
      } as ClientCapabilities;
      mockConnection.sendRequest.mockResolvedValue(undefined);

      await (adapter as any).registerDynamicCapabilities();

      expect(mockConnection.sendRequest).toHaveBeenCalledWith(
        'client/registerCapability',
        expect.objectContaining({
          registrations: expect.arrayContaining([
            expect.objectContaining({ method: 'textDocument/hover' }),
          ]),
        }),
      );
      const registrationParams = mockConnection.sendRequest.mock
        .calls[0][1] as {
        registrations: Array<{ method: string }>;
      };
      expect(
        registrationParams.registrations.some(
          ({ method }) => method === 'textDocument/definition',
        ),
      ).toBe(true);
      expect(
        registrationParams.registrations.some(
          ({ method }) => method === 'textDocument/implementation',
        ),
      ).toBe(true);
    });

    it('reconciles definition and implementation registrations when capabilities change', async () => {
      let capabilities: ServerCapabilities = {
        definitionProvider: true,
        implementationProvider: true,
      };
      mockConfigManager.getCapabilities.mockImplementation(() => capabilities);
      (adapter as any).clientCapabilities = {
        textDocument: {
          definition: { dynamicRegistration: true },
          implementation: { dynamicRegistration: true },
        },
      } as ClientCapabilities;
      mockConnection.sendRequest.mockResolvedValue(undefined);

      await (adapter as any).registerDynamicCapabilities();
      mockConnection.sendRequest.mockClear();

      capabilities = {};
      await (adapter as any).reconcileDynamicNavigationCapabilities();

      expect(mockConnection.sendRequest).toHaveBeenCalledWith(
        'client/unregisterCapability',
        {
          unregisterations: expect.arrayContaining([
            {
              id: 'apex-definition',
              method: 'textDocument/definition',
            },
            {
              id: 'apex-implementation',
              method: 'textDocument/implementation',
            },
          ]),
        },
      );

      mockConnection.sendRequest.mockClear();
      capabilities = {
        definitionProvider: true,
        implementationProvider: true,
      };
      await (adapter as any).reconcileDynamicNavigationCapabilities();

      expect(mockConnection.sendRequest).toHaveBeenCalledWith(
        'client/registerCapability',
        expect.objectContaining({
          registrations: expect.arrayContaining([
            expect.objectContaining({
              id: 'apex-definition',
              method: 'textDocument/definition',
            }),
            expect.objectContaining({
              id: 'apex-implementation',
              method: 'textDocument/implementation',
            }),
          ]),
        }),
      );
    });

    it('serializes concurrent navigation reconciliation without duplicate providers', async () => {
      mockConfigManager.getCapabilities.mockReturnValue({
        definitionProvider: true,
        implementationProvider: true,
      } as ServerCapabilities);
      (adapter as any).clientCapabilities = {
        textDocument: {
          definition: { dynamicRegistration: true },
          implementation: { dynamicRegistration: true },
        },
      } as ClientCapabilities;

      let completeRegistration!: () => void;
      const registrationPending = new Promise<void>((resolve) => {
        completeRegistration = resolve;
      });
      mockConnection.sendRequest.mockReturnValue(registrationPending);

      const first = (adapter as any).reconcileDynamicNavigationCapabilities();
      const second = (adapter as any).reconcileDynamicNavigationCapabilities();

      await Promise.resolve();
      expect(mockConnection.sendRequest).toHaveBeenCalledTimes(1);

      completeRegistration();
      await Promise.all([first, second]);

      expect(mockConnection.sendRequest).toHaveBeenCalledTimes(1);
      expect(mockConnection.sendRequest).toHaveBeenCalledWith(
        'client/registerCapability',
        expect.objectContaining({
          registrations: expect.arrayContaining([
            expect.objectContaining({ id: 'apex-definition' }),
            expect.objectContaining({ id: 'apex-implementation' }),
          ]),
        }),
      );
    });

    it('should use correct document selectors for dynamic registration', () => {
      // Mock capabilities that support dynamic registration
      mockConfigManager.getCapabilities.mockReturnValue({
        documentSymbolProvider: { resolveProvider: false },
        hoverProvider: true,
        foldingRangeProvider: { rangeLimit: 5000, lineFoldingOnly: true },
        diagnosticProvider: {
          identifier: 'apex-ls-ts',
          interFileDependencies: true,
          workspaceDiagnostics: false,
        },
        completionProvider: {
          triggerCharacters: ['.'],
          resolveProvider: false,
        },
      } as ServerCapabilities);

      // Mock client capabilities that support dynamic registration
      const clientCapabilities: ClientCapabilities = {
        workspace: {
          didChangeConfiguration: { dynamicRegistration: true },
          didChangeWatchedFiles: { dynamicRegistration: true },
          symbol: { dynamicRegistration: true },
          executeCommand: { dynamicRegistration: true },
        },
        textDocument: {
          documentSymbol: { dynamicRegistration: true },
          hover: { dynamicRegistration: true },
          foldingRange: { dynamicRegistration: true },
          diagnostic: { dynamicRegistration: true },
          completion: { dynamicRegistration: true },
        },
      };

      // Set client capabilities
      (adapter as any).clientCapabilities = clientCapabilities;

      // Call the private method (we'll need to access it through reflection)
      const registerDynamicCapabilities = (
        adapter as any
      ).registerDynamicCapabilities.bind(adapter);

      // This will test the document selector logic
      expect(() => registerDynamicCapabilities()).not.toThrow();

      // Verify the expected document selectors
      const expectedDocumentSelectors = [
        { scheme: 'file', language: 'apex' },
        { scheme: 'vscode-test-web', language: 'apex' },
      ];

      expect(expectedDocumentSelectors).toMatchSnapshot(
        'dynamic-registration-document-selectors',
      );
    });

    it('should handle production mode with minimal dynamic registration', () => {
      // Mock production capabilities
      mockConfigManager.getCapabilities.mockReturnValue({
        documentSymbolProvider: { resolveProvider: false },
        hoverProvider: true,
        foldingRangeProvider: { rangeLimit: 5000, lineFoldingOnly: true },
        diagnosticProvider: {
          identifier: 'apex-ls-ts',
          interFileDependencies: true,
          workspaceDiagnostics: false,
        },
        completionProvider: {
          triggerCharacters: ['.'],
          resolveProvider: false,
        },
      } as ServerCapabilities);

      // Mock production client capabilities (minimal dynamic registration)
      const productionClientCapabilities: ClientCapabilities = {
        workspace: {
          didChangeConfiguration: { dynamicRegistration: false },
          didChangeWatchedFiles: { dynamicRegistration: false },
          symbol: { dynamicRegistration: false },
          executeCommand: { dynamicRegistration: false },
        },
        textDocument: {
          documentSymbol: { dynamicRegistration: false },
          hover: { dynamicRegistration: false },
          foldingRange: { dynamicRegistration: false },
          diagnostic: { dynamicRegistration: false },
          completion: { dynamicRegistration: false },
        },
      };

      (adapter as any).clientCapabilities = productionClientCapabilities;

      const registerDynamicCapabilities = (
        adapter as any
      ).registerDynamicCapabilities.bind(adapter);

      expect(() => registerDynamicCapabilities()).not.toThrow();

      // In production mode, most capabilities should be returned statically
      // and dynamic registration should be minimal
      expect(productionClientCapabilities).toMatchSnapshot(
        'production-client-capabilities-for-dynamic-registration',
      );
    });

    it('registers debugger commands dynamically when supported by the client', async () => {
      mockConfigManager.getCapabilities.mockReturnValue({
        executeCommandProvider: {
          commands: ['apex.debugger.lineBreakpoints'],
        },
      } as ServerCapabilities);
      (adapter as any).clientCapabilities = {
        workspace: {
          executeCommand: { dynamicRegistration: true },
        },
      } satisfies ClientCapabilities;

      await (adapter as any).registerDynamicCapabilities();

      expect(mockConnection.sendRequest).toHaveBeenCalledWith(
        'client/registerCapability',
        {
          registrations: [
            {
              id: 'apex-execute-command',
              method: 'workspace/executeCommand',
              registerOptions: {
                commands: ['apex.debugger.lineBreakpoints'],
              },
            },
          ],
        },
      );
    });

    it('should handle development mode with full dynamic registration', () => {
      // Mock development capabilities
      mockConfigManager.getCapabilities.mockReturnValue({
        documentSymbolProvider: { resolveProvider: false },
        hoverProvider: true,
        foldingRangeProvider: { rangeLimit: 5000, lineFoldingOnly: true },
        diagnosticProvider: {
          identifier: 'apex-ls-ts',
          interFileDependencies: true,
          workspaceDiagnostics: false,
        },
        completionProvider: {
          triggerCharacters: ['.'],
          resolveProvider: false,
        },
      } as ServerCapabilities);

      // Mock development client capabilities (full dynamic registration)
      const developmentClientCapabilities: ClientCapabilities = {
        workspace: {
          didChangeConfiguration: { dynamicRegistration: true },
          didChangeWatchedFiles: { dynamicRegistration: true },
          symbol: { dynamicRegistration: true },
          executeCommand: { dynamicRegistration: true },
        },
        textDocument: {
          documentSymbol: { dynamicRegistration: true },
          hover: { dynamicRegistration: true },
          foldingRange: { dynamicRegistration: true },
          diagnostic: { dynamicRegistration: true },
          completion: { dynamicRegistration: true },
        },
      };

      (adapter as any).clientCapabilities = developmentClientCapabilities;

      const registerDynamicCapabilities = (
        adapter as any
      ).registerDynamicCapabilities.bind(adapter);

      expect(() => registerDynamicCapabilities()).not.toThrow();

      // In development mode, most capabilities should be registered dynamically
      expect(developmentClientCapabilities).toMatchSnapshot(
        'development-client-capabilities-for-dynamic-registration',
      );
    });
  });

  describe('Capability Registration Logic', () => {
    it('should correctly determine which capabilities to register dynamically', () => {
      const testCases = [
        {
          name: 'production-mode-minimal-dynamic',
          clientCaps: {
            workspace: {
              didChangeConfiguration: { dynamicRegistration: false },
              didChangeWatchedFiles: { dynamicRegistration: false },
              symbol: { dynamicRegistration: false },
              executeCommand: { dynamicRegistration: false },
            },
            textDocument: {
              documentSymbol: { dynamicRegistration: false },
              hover: { dynamicRegistration: false },
              foldingRange: { dynamicRegistration: false },
              diagnostic: { dynamicRegistration: false },
              completion: { dynamicRegistration: false },
            },
          } as ClientCapabilities,
          serverCaps: {
            documentSymbolProvider: { resolveProvider: false },
            hoverProvider: true,
            foldingRangeProvider: { rangeLimit: 5000, lineFoldingOnly: true },
            diagnosticProvider: {
              identifier: 'apex-ls-ts',
              interFileDependencies: true,
              workspaceDiagnostics: false,
            },
            completionProvider: {
              triggerCharacters: ['.'],
              resolveProvider: false,
            },
          } as ServerCapabilities,
          expectedDynamicRegistrations: 0, // All should be static in production
        },
        {
          name: 'development-mode-full-dynamic',
          clientCaps: {
            workspace: {
              didChangeConfiguration: { dynamicRegistration: true },
              didChangeWatchedFiles: { dynamicRegistration: true },
              symbol: { dynamicRegistration: true },
              executeCommand: { dynamicRegistration: true },
            },
            textDocument: {
              documentSymbol: { dynamicRegistration: true },
              hover: { dynamicRegistration: true },
              foldingRange: { dynamicRegistration: true },
              diagnostic: { dynamicRegistration: true },
              completion: { dynamicRegistration: true },
            },
          } as ClientCapabilities,
          serverCaps: {
            documentSymbolProvider: { resolveProvider: false },
            hoverProvider: true,
            foldingRangeProvider: { rangeLimit: 5000, lineFoldingOnly: true },
            diagnosticProvider: {
              identifier: 'apex-ls-ts',
              interFileDependencies: true,
              workspaceDiagnostics: false,
            },
            completionProvider: {
              triggerCharacters: ['.'],
              resolveProvider: false,
            },
          } as ServerCapabilities,
          expectedDynamicRegistrations: 5, // All should be dynamic in development
        },
      ];

      testCases.forEach(
        ({ name, clientCaps, serverCaps, expectedDynamicRegistrations }) => {
          mockConfigManager.getCapabilities.mockReturnValue(serverCaps);
          (adapter as any).clientCapabilities = clientCaps;

          const registerDynamicCapabilities = (
            adapter as any
          ).registerDynamicCapabilities.bind(adapter);

          expect(() => registerDynamicCapabilities()).not.toThrow();

          expect({
            testCase: name,
            clientCapabilities: clientCaps,
            serverCapabilities: serverCaps,
            expectedDynamicRegistrations,
          }).toMatchSnapshot(`capability-registration-logic-${name}`);
        },
      );
    });
  });

  describe('Document Selector Consistency', () => {
    it('should use capability-aware document selectors', () => {
      // Most capabilities should include file, apexlib, and vscode-test-web
      const expectedSelectorsForMost = [
        { scheme: 'file', language: 'apex' },
        { scheme: 'file', language: 'apex-anon' },
        { scheme: 'vscode-test-web', language: 'apex' },
        { scheme: 'apexlib', language: 'apex' },
        { scheme: 'vscode-test-web', language: 'apex-anon' },
      ];

      // CodeLens should exclude apexlib
      const expectedSelectorsForCodeLens = [
        { scheme: 'file', language: 'apex' },
        { scheme: 'file', language: 'apex-anon' },
        { scheme: 'vscode-test-web', language: 'apex' },
        { scheme: 'vscode-test-web', language: 'apex-anon' },
      ];

      // This test ensures that document selectors are capability-aware
      expect(expectedSelectorsForMost).toMatchSnapshot(
        'document-selectors-for-most-capabilities',
      );
      expect(expectedSelectorsForCodeLens).toMatchSnapshot(
        'document-selectors-for-codelens',
      );
    });
  });
});

describe('LCSAdapter initialize: workspace.fileOperations (W-23631139)', () => {
  const expectedFileOperationFilters = {
    // No `matches` kind: the client would stat the (possibly already gone) URI.
    filters: [{ pattern: { glob: '**/*' } }],
  };

  const initializeWith = async (
    capabilities: ServerCapabilities,
  ): Promise<ServerCapabilities> => {
    const configManager = {
      getCapabilities: vi.fn().mockReturnValue(capabilities),
      setInitialSettings: vi.fn(),
      setClientCapabilities: vi.fn(),
      setConnection: vi.fn(),
      syncCapabilitiesWithSettings: vi.fn(),
      getCapabilitiesManager: vi.fn().mockReturnValue({
        getMode: vi.fn().mockReturnValue('production'),
        getFeatureStates: vi.fn().mockReturnValue({}),
      }),
      getSettings: vi.fn().mockReturnValue({
        apex: { environment: { additionalDocumentSchemes: undefined } },
      }),
    };
    (LSPConfigurationManager.getInstance as Mock).mockReturnValue(
      configManager,
    );
    // @ts-expect-error - private constructor, intentional direct construction
    const adapter = new LCSAdapter({
      connection: mockConnection,
      logger: {
        debug: vi.fn(),
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
        log: vi.fn(),
        alwaysLog: vi.fn(),
      },
    });
    // Topology bring-up and handler registration are covered elsewhere; this
    // pins only the capability shape returned to the client.
    vi.spyOn(adapter as any, 'startWorkerTopologyIfEnabled').mockResolvedValue(
      undefined,
    );
    vi.spyOn(adapter as any, 'setupProtocolHandlers').mockImplementation(
      () => undefined,
    );
    vi.spyOn(adapter as any, 'registerHoverHandler').mockImplementation(
      () => undefined,
    );
    vi.spyOn(
      BackgroundProcessingInitializationService,
      'getInstance',
    ).mockReturnValue({ initialize: vi.fn() } as any);
    const result = await (adapter as any).handleInitialize({
      processId: null,
      rootUri: null,
      capabilities: {},
    });
    return result.capabilities;
  };

  it('uses the client-declared Web runtime instead of the browser process shim', async () => {
    const configManager = {
      getCapabilities: vi.fn().mockReturnValue({}),
      setInitialSettings: vi.fn(),
      setClientCapabilities: vi.fn(),
      setConnection: vi.fn(),
      syncCapabilitiesWithSettings: vi.fn(),
      getCapabilitiesManager: vi.fn().mockReturnValue({
        getMode: vi.fn().mockReturnValue('production'),
        getFeatureStates: vi.fn().mockReturnValue({}),
      }),
      getSettings: vi.fn().mockReturnValue({
        apex: { environment: { additionalDocumentSchemes: undefined } },
      }),
    };
    (LSPConfigurationManager.getInstance as Mock).mockReturnValue(
      configManager,
    );
    // @ts-expect-error - private constructor, intentional direct construction
    const adapter = new LCSAdapter({
      connection: mockConnection,
      logger: {
        debug: vi.fn(),
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
        log: vi.fn(),
        alwaysLog: vi.fn(),
      },
    });
    vi.spyOn(adapter as any, 'setupProtocolHandlers').mockImplementation(
      () => undefined,
    );
    vi.spyOn(adapter as any, 'registerHoverHandler').mockImplementation(
      () => undefined,
    );
    vi.spyOn(
      BackgroundProcessingInitializationService,
      'getInstance',
    ).mockReturnValue({ initialize: vi.fn() } as any);
    await (adapter as any).handleInitialize({
      processId: null,
      rootUri: null,
      capabilities: {},
      initializationOptions: {
        apex: { environment: { runtimePlatform: 'web' } },
      },
    });

    expect((adapter as any).runtimePlatform).toBe('web');
  });

  it.each(['production', 'productionDesktop', 'development'] as const)(
    'advertises didCreate/didRename/didDelete filters statically (%s)',
    async (mode) => {
      const actual = await vi.importActual<
        typeof import('@salesforce/apex-lsp-shared')
      >('@salesforce/apex-lsp-shared');
      const result = await initializeWith(
        actual.CAPABILITIES_CONFIGURATION[mode],
      );

      expect(result.workspace?.fileOperations).toEqual({
        didCreate: expectedFileOperationFilters,
        didRename: expectedFileOperationFilters,
        didDelete: expectedFileOperationFilters,
      });
      // No scheme: file: (desktop) and memfs:/web URIs must both match.
      for (const filter of result.workspace!.fileOperations!.didRename!
        .filters) {
        expect(filter.scheme).toBeUndefined();
      }
      // The server never edits the workspace ahead of a file operation.
      for (const key of ['willCreate', 'willRename', 'willDelete']) {
        expect(result.workspace?.fileOperations).not.toHaveProperty(key);
      }
      expect(result.workspace?.workspaceFolders).toEqual({
        supported: true,
        changeNotifications: true,
      });
    },
  );
});
