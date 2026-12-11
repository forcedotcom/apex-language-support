/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { vi } from 'vitest';
import * as vscode from 'vscode';
import * as path from 'path';
import { createServerOptions, createClientOptions } from '../src/server-config';
import { determineServerMode } from '../src/utils/serverUtils';
import * as configuration from '../src/configuration';
import { logToOutputChannel } from '../src/logging';

// Mock vscode.Uri.joinPath
vi.mock('vscode', async () => ({
  ...(await vi.importActual('vscode')),
  Uri: {
    ...(await vi.importActual('vscode').Uri),
    joinPath: vi.fn((baseUri: any, ...pathSegments: string[]) => {
      const basePath = baseUri.fsPath || baseUri.path;
      const joinedPath = [basePath, ...pathSegments].join('/');
      return { fsPath: joinedPath, path: joinedPath };
    }),
  },
  env: {
    uiKind: 1, // UIKind.Desktop (1), UIKind.Web (2)
  },
  UIKind: {
    Desktop: 1,
    Web: 2,
  },
}));

// Mock the configuration module
vi.mock('../src/configuration', () => ({
  getDebugConfig: vi.fn().mockReturnValue({ mode: 'off', port: 6009 }),
  getTraceServerConfig: vi.fn().mockReturnValue('off'),
  getWorkspaceSettings: vi.fn().mockReturnValue({
    apex: {
      test: 'settings',
      ls: {
        logLevel: 'error',
      },
    },
  }),
}));

// Mock the logging module
vi.mock('../src/logging', () => ({
  logToOutputChannel: vi.fn(),
  logServerMessage: vi.fn(),
  getWorkerServerOutputChannel: vi.fn().mockReturnValue({
    appendLine: vi.fn(),
  }),
  createSafeOutputChannel: vi.fn().mockImplementation((ch: any) => ch),
  getOutputChannel: vi.fn().mockReturnValue({
    appendLine: vi.fn(),
  }),
  createFormattedOutputChannel: vi.fn().mockReturnValue({
    appendLine: vi.fn(),
    replace: vi.fn(),
    clear: vi.fn(),
    show: vi.fn(),
    hide: vi.fn(),
    dispose: vi.fn(),
  }),
}));

// Mock vscode-languageclient types
vi.mock('vscode-languageclient/lib/node/main', () => ({
  LanguageClientOptions: vi.fn(),
  ServerOptions: vi.fn(),
  TransportKind: {
    ipc: 'ipc',
    pipe: 'pipe',
    stdio: 'stdio',
  },
  CloseAction: {
    Restart: 'restart',
    DoNotRestart: 'do-not-restart',
  },
  ErrorAction: {
    Continue: 'continue',
  },
}));

/**
 * Type-safe helper to extract the run module path from ServerOptions
 */
function getRunModule(serverOptions: any): string {
  return serverOptions.run.module;
}

/**
 * Type-safe helper to extract the debug module path from ServerOptions
 */
function getDebugModule(serverOptions: any): string {
  return serverOptions.debug.module;
}

/**
 * Type-safe helper to extract the APEX_LS_MODE environment variable from run options
 */
function getRunApexLsMode(serverOptions: any): string | undefined {
  return serverOptions.run.options?.env?.APEX_LS_MODE;
}

/**
 * Type-safe helper to extract the APEX_LS_MODE environment variable from debug options
 */
function getDebugApexLsMode(serverOptions: any): string | undefined {
  return serverOptions.debug.options?.env?.APEX_LS_MODE;
}

/**
 * Type-safe helper to extract execArgv from run options
 */
function getRunExecArgv(serverOptions: any): string[] | undefined {
  return serverOptions.run.options?.execArgv;
}

/**
 * Type-safe helper to extract execArgv from debug options
 */
function getDebugExecArgv(serverOptions: any): string[] | undefined {
  return serverOptions.debug.options?.execArgv;
}

/**
 * Type-safe helper to check if debug options are defined
 */
function hasDebugOptions(serverOptions: any): boolean {
  return serverOptions.debug.options !== undefined;
}

/**
 * Type-safe helper to extract the run transport type
 */
function getRunTransport(serverOptions: any): string {
  return serverOptions.run.transport;
}

/**
 * Type-safe helper to extract the debug transport type
 */
function getDebugTransport(serverOptions: any): string {
  return serverOptions.debug.transport;
}

describe('Server Config Module', () => {
  let mockContext: vscode.ExtensionContext;

  beforeEach(() => {
    // Reset mocks
    vi.clearAllMocks();
    // Reset workspace settings mock to default
    vi.mocked(configuration.getWorkspaceSettings).mockReturnValue({
      apex: {
        test: 'settings',
        ls: {
          logLevel: 'error',
        },
      },
    });

    mockContext = {
      subscriptions: [],
      extensionPath: '/mock/path',
      asAbsolutePath: vi.fn((p: string) => `/mock/path/${p}`),
      extensionMode: vscode.ExtensionMode.Development,
      extension: {
        packageJSON: {
          contributes: {
            standardApexLibrary: 'path/to/standard/apex/library',
          },
        },
      },
      extensionUri: { fsPath: '/mock/extension/path' } as vscode.Uri,
    } as unknown as vscode.ExtensionContext;

    // Mock workspace configuration
    vi.spyOn(vscode.workspace, 'getConfiguration').mockReturnValue({
      get: vi.fn().mockReturnValue('off'),
      inspect: vi.fn(),
    } as unknown as vscode.WorkspaceConfiguration);

    // Mock vscode.workspace.createFileSystemWatcher
    vi.spyOn(vscode.workspace, 'createFileSystemWatcher').mockReturnValue({
      dispose: vi.fn(),
    } as unknown as vscode.FileSystemWatcher);

    // Mock vscode.workspace.workspaceFolders
    Object.defineProperty(vscode.workspace, 'workspaceFolders', {
      value: [{ uri: { fsPath: '/mock/workspace' } }],
      writable: true,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  describe('createServerOptions', () => {
    it('uses the bundled server by default in development mode', () => {
      const serverOptions = createServerOptions(mockContext, 'development');

      // Dev mode uses path.join(extensionPath, '..', 'apex-ls') - not asAbsolutePath
      expect(getRunModule(serverOptions)).toBe(
        path.join('/mock', 'apex-ls', 'dist', 'server.node.js'),
      );
      expect(getRunTransport(serverOptions)).toBe('stdio');
      expect(getDebugModule(serverOptions)).toBe(
        path.join('/mock', 'apex-ls', 'dist', 'server.node.js'),
      );
      expect(getDebugTransport(serverOptions)).toBe('stdio');
    });

    it('uses individual files only when explicitly enabled', () => {
      vi.stubEnv('APEX_LS_DEBUG_USE_INDIVIDUAL_FILES', 'true');

      const serverOptions = createServerOptions(mockContext, 'development');

      expect(getRunModule(serverOptions)).toBe(
        path.join('/mock', 'apex-ls', 'out', 'node', 'server.node.js'),
      );
      expect(getDebugModule(serverOptions)).toBe(
        path.join('/mock', 'apex-ls', 'out', 'node', 'server.node.js'),
      );
    });

    it('should create server options for production mode', () => {
      const productionContext = {
        ...mockContext,
        extensionMode: vscode.ExtensionMode.Production,
      } as vscode.ExtensionContext;

      const serverOptions = createServerOptions(
        productionContext,
        'production',
      );

      const expectedArg = path.join('dist', 'server.node.js');
      const expectedPath = `/mock/path/${expectedArg}`;

      expect(productionContext.asAbsolutePath).toHaveBeenCalledWith(
        expectedArg,
      );
      expect(getRunModule(serverOptions)).toBe(expectedPath);
      expect(getDebugModule(serverOptions)).toBe(expectedPath);
    });

    it('should include debug options when debug is enabled', () => {
      vi.mocked(configuration.getDebugConfig).mockReturnValue({
        mode: 'inspect',
        port: 6009,
      });

      const serverOptions = createServerOptions(mockContext, 'development');

      expect(hasDebugOptions(serverOptions)).toBe(true);
      expect(getDebugExecArgv(serverOptions)).toContain('--inspect=6009');
    });

    it('should override extension mode with APEX_LS_MODE environment variable', () => {
      vi.stubEnv('APEX_LS_MODE', 'production');

      const serverMode = determineServerMode(mockContext);
      const serverOptions = createServerOptions(mockContext, serverMode);

      // Should use environment variable instead of extension mode
      expect(getRunApexLsMode(serverOptions)).toBe('production');
      expect(getDebugApexLsMode(serverOptions)).toBe('production');
    });

    it('should use extension mode when APEX_LS_MODE is not set', () => {
      vi.stubEnv('APEX_LS_MODE', undefined);

      const serverMode = determineServerMode(mockContext);
      const serverOptions = createServerOptions(mockContext, serverMode);

      // Should use extension mode (development)
      expect(getRunApexLsMode(serverOptions)).toBe('development');
      expect(getDebugApexLsMode(serverOptions)).toBe('development');
    });

    it('does not let the contributed production default override a development host', () => {
      vi.stubEnv('APEX_LS_MODE', undefined);
      vi.spyOn(vscode.workspace, 'getConfiguration').mockReturnValue({
        get: vi.fn(() => 'production'),
        inspect: vi.fn(() => ({ defaultValue: 'production' })),
      } as unknown as vscode.WorkspaceConfiguration);

      expect(determineServerMode(mockContext)).toBe('development');
    });

    it('should map Test extension mode to development server mode', () => {
      const testContext = {
        ...mockContext,
        extensionMode: vscode.ExtensionMode.Test,
      } as vscode.ExtensionContext;

      const serverMode = determineServerMode(testContext);
      const serverOptions = createServerOptions(testContext, serverMode);

      expect(getRunApexLsMode(serverOptions)).toBe('development');
    });

    it('should add heap size flag when jsHeapSizeGB is set', () => {
      vi.mocked(configuration.getWorkspaceSettings).mockReturnValue({
        apex: {
          environment: {
            jsHeapSizeGB: 4,
          },
        },
      });

      const serverOptions = createServerOptions(mockContext, 'development');

      expect(getRunExecArgv(serverOptions)).toContain(
        '--max-old-space-size=4096',
      );
      expect(getDebugExecArgv(serverOptions)).toContain(
        '--max-old-space-size=4096',
      );
    });

    it('should not add heap size flag when jsHeapSizeGB is not set', () => {
      vi.mocked(configuration.getWorkspaceSettings).mockReturnValue({
        apex: {
          environment: {},
        },
      });

      const serverOptions = createServerOptions(mockContext, 'development');

      if (getRunExecArgv(serverOptions)) {
        expect(getRunExecArgv(serverOptions)).not.toContain(
          '--max-old-space-size',
        );
      }
      if (getDebugExecArgv(serverOptions)) {
        expect(getDebugExecArgv(serverOptions)).not.toContain(
          '--max-old-space-size',
        );
      }
    });

    it('should not add heap size flag when jsHeapSizeGB is 0', () => {
      vi.mocked(configuration.getWorkspaceSettings).mockReturnValue({
        apex: {
          environment: {
            jsHeapSizeGB: 0,
          },
        },
      });

      const serverOptions = createServerOptions(mockContext, 'development');

      if (getRunExecArgv(serverOptions)) {
        expect(getRunExecArgv(serverOptions)).not.toContain(
          '--max-old-space-size',
        );
      }
    });

    it('should not add heap size flag when jsHeapSizeGB is negative', () => {
      vi.mocked(configuration.getWorkspaceSettings).mockReturnValue({
        apex: {
          environment: {
            jsHeapSizeGB: -1,
          },
        },
      });

      const serverOptions = createServerOptions(mockContext, 'development');

      if (getRunExecArgv(serverOptions)) {
        expect(getRunExecArgv(serverOptions)).not.toContain(
          '--max-old-space-size',
        );
      }
    });

    it('should convert GB to MB correctly (rounding)', () => {
      vi.mocked(configuration.getWorkspaceSettings).mockReturnValue({
        apex: {
          environment: {
            jsHeapSizeGB: 2.5, // 2.5 GB = 2560 MB
          },
        },
      });

      const serverOptions = createServerOptions(mockContext, 'development');

      expect(getRunExecArgv(serverOptions)).toContain(
        '--max-old-space-size=2560',
      );
    });

    it('should not add heap size flag in web environment', () => {
      // Mock web environment
      Object.defineProperty(vscode.env, 'uiKind', {
        value: 2, // UIKind.Web
        writable: true,
      });

      vi.mocked(configuration.getWorkspaceSettings).mockReturnValue({
        apex: {
          environment: {
            jsHeapSizeGB: 4,
          },
        },
      });

      const serverOptions = createServerOptions(mockContext, 'development');

      if (getRunExecArgv(serverOptions)) {
        expect(getRunExecArgv(serverOptions)).not.toContain(
          '--max-old-space-size',
        );
      }

      // Restore desktop environment
      Object.defineProperty(vscode.env, 'uiKind', {
        value: 1, // UIKind.Desktop
        writable: true,
      });
    });

    it('should enforce maximum heap size of 32GB', () => {
      vi.mocked(configuration.getWorkspaceSettings).mockReturnValue({
        apex: {
          environment: {
            jsHeapSizeGB: 64, // Exceeds maximum of 32GB
          },
        },
      });

      const serverOptions = createServerOptions(mockContext, 'development');

      // Should use 32GB (32768 MB) instead of 64GB
      expect(getRunExecArgv(serverOptions)).toContain(
        '--max-old-space-size=32768',
      );
      expect(getDebugExecArgv(serverOptions)).toContain(
        '--max-old-space-size=32768',
      );

      // Should log a warning
      expect(logToOutputChannel).toHaveBeenCalledWith(
        expect.stringContaining('exceeds maximum of 32 GB'),
        'warning',
      );
    });

    it('should accept maximum heap size of 32GB', () => {
      vi.mocked(configuration.getWorkspaceSettings).mockReturnValue({
        apex: {
          environment: {
            jsHeapSizeGB: 32, // Exactly at maximum
          },
        },
      });

      const serverOptions = createServerOptions(mockContext, 'development');

      expect(getRunExecArgv(serverOptions)).toContain(
        '--max-old-space-size=32768',
      );
    });

    it('should use workspace settings when APEX_LS_MODE is not set', () => {
      vi.stubEnv('APEX_LS_MODE', undefined);

      // Mock production extension mode
      const prodContext = {
        ...mockContext,
        extensionMode: vscode.ExtensionMode.Production,
      } as vscode.ExtensionContext;

      // Mock workspace configuration to return development mode
      vi.spyOn(vscode.workspace, 'getConfiguration').mockReturnValue({
        get: vi.fn((key: string) => {
          if (key === 'environment.serverMode') {
            return 'development';
          }
          return 'off';
        }),
        inspect: vi.fn(() => ({ workspaceValue: 'development' })),
      } as unknown as vscode.WorkspaceConfiguration);

      const serverMode = determineServerMode(prodContext);
      const serverOptions = createServerOptions(prodContext, serverMode);

      // Should use workspace settings (development) over extension mode (production)
      expect(getRunApexLsMode(serverOptions)).toBe('development');
      expect(getDebugApexLsMode(serverOptions)).toBe('development');
    });

    it('should prioritize APEX_LS_MODE over workspace settings', () => {
      vi.stubEnv('APEX_LS_MODE', 'production');

      // Mock workspace configuration to return development mode
      vi.spyOn(vscode.workspace, 'getConfiguration').mockReturnValue({
        get: vi.fn((key: string) => {
          if (key === 'environment.serverMode') {
            return 'development';
          }
          return 'off';
        }),
        inspect: vi.fn(() => ({ workspaceValue: 'development' })),
      } as unknown as vscode.WorkspaceConfiguration);

      const serverMode = determineServerMode(mockContext);
      const serverOptions = createServerOptions(mockContext, serverMode);

      // Should use environment variable (production) over workspace settings (development)
      expect(getRunApexLsMode(serverOptions)).toBe('production');
      expect(getDebugApexLsMode(serverOptions)).toBe('production');
    });
  });

  describe('createClientOptions', () => {
    it('should create client options with correct document selector', () => {
      const initializationOptions = {
        enableDocumentSymbols: true,
        extensionMode: 'development',
      };
      const clientOptions = createClientOptions(initializationOptions);

      // Should include all default schemes for 'all' capability
      expect(clientOptions.documentSelector).toEqual(
        expect.arrayContaining([
          { scheme: 'file', language: 'apex' },
          { scheme: 'apexlib', language: 'apex' },
          { scheme: 'file', language: 'apex-anon' },
          { scheme: 'vscode-test-web', language: 'apex' },
          { scheme: 'vscode-test-web', language: 'apex-anon' },
        ]),
      );
    });

    it('should include apexlib scheme in document selector for standard library support', () => {
      const initializationOptions = {
        enableDocumentSymbols: true,
        extensionMode: 'development',
      };
      const clientOptions = createClientOptions(initializationOptions);

      expect(clientOptions.documentSelector).toContainEqual({
        scheme: 'apexlib',
        language: 'apex',
      });
    });

    it('synchronizes temporary Apex sources but excludes sObject renderings', () => {
      const clientOptions = createClientOptions({});
      const orgSelectors = (
        clientOptions.documentSelector as vscode.DocumentSelector
      ).filter(
        (selector): selector is vscode.DocumentFilter =>
          typeof selector !== 'string' &&
          selector.scheme === 'apex-org-artifact',
      );

      expect(orgSelectors).toEqual([
        {
          scheme: 'apex-org-artifact',
          language: 'apex',
          pattern: '**/*.cls',
        },
        {
          scheme: 'apex-org-artifact',
          language: 'apex',
          pattern: '**/*.trigger',
        },
      ]);
      expect(orgSelectors).not.toContainEqual(
        expect.objectContaining({ pattern: '**/*.sobject.json' }),
      );
    });

    it('synchronizes only Apex source artifacts from the Org Catalog scheme', () => {
      const clientOptions = createClientOptions({});
      const orgCatalogSelectors = (
        clientOptions.documentSelector as vscode.DocumentSelector
      ).filter(
        (selector): selector is vscode.DocumentFilter =>
          typeof selector !== 'string' && selector.scheme === 'sf-org-metadata',
      );

      expect(orgCatalogSelectors).toEqual([
        {
          scheme: 'sf-org-metadata',
          language: 'apex',
          pattern: '**/*.cls',
        },
        {
          scheme: 'sf-org-metadata',
          language: 'apex',
          pattern: '**/*.trigger',
        },
      ]);
    });

    it('should support both file and apexlib schemes for comprehensive Apex support', () => {
      const initializationOptions = {
        enableDocumentSymbols: true,
        extensionMode: 'development',
      };
      const clientOptions = createClientOptions(initializationOptions);

      const expectedSchemes = [
        { scheme: 'file', language: 'apex' },
        { scheme: 'apexlib', language: 'apex' },
        { scheme: 'file', language: 'apex-anon' },
        { scheme: 'vscode-test-web', language: 'apex' },
        { scheme: 'vscode-test-web', language: 'apex-anon' },
      ];

      expect(clientOptions.documentSelector).toEqual(
        expect.arrayContaining(expectedSchemes),
      );
    });

    it('should include error and close action handlers', () => {
      const initializationOptions = {
        enableDocumentSymbols: true,
        extensionMode: 'development',
      };
      const clientOptions = createClientOptions(initializationOptions);

      expect(clientOptions.errorHandler).toBeDefined();
      expect(typeof clientOptions.errorHandler!.error).toBe('function');
      expect(typeof clientOptions.errorHandler!.closed).toBe('function');
    });

    it('should use shared CodeLens middleware', () => {
      const clientOptions = createClientOptions({});

      expect(clientOptions.middleware?.provideCodeLenses).toEqual(
        expect.any(Function),
      );
    });

    it('should include workspace settings in initialization options', () => {
      const testSettings = {
        apex: {
          test: 'value',
          ls: {
            logLevel: 'error',
          },
        },
        enableDocumentSymbols: true,
        extensionMode: 'development',
      };

      const clientOptions = createClientOptions(testSettings);

      expect(clientOptions.initializationOptions).toEqual(testSettings);
    });

    it('should map Test extension mode to development in client options', () => {
      const testSettings = {
        enableDocumentSymbols: true,
        extensionMode: 'development',
      };

      const clientOptions = createClientOptions(testSettings);

      expect(clientOptions.initializationOptions).toEqual(
        expect.objectContaining({
          enableDocumentSymbols: true,
          extensionMode: 'development',
        }),
      );
    });

    describe('hover middleware supersede semantics', () => {
      function createMiddleware() {
        const clientOptions = createClientOptions({
          enableDocumentSymbols: true,
          extensionMode: 'development',
        } as any);
        return clientOptions.middleware!.provideHover! as (
          doc: any,
          pos: any,
          token: any,
          next: any,
        ) => Promise<any>;
      }

      const doc = { uri: 'file:///Test.cls' };
      const pos = { line: 0, character: 0 };

      it('should return null and suppress promise when token is cancelled', async () => {
        const provideHover = createMiddleware();
        const token = {
          isCancellationRequested: true,
          onCancellationRequested: vi.fn(),
        };

        const result = await provideHover(
          doc,
          pos,
          token,
          () => new Promise(() => {}),
        );

        expect(result).toBeNull();
      });

      it('should supersede older hover when newer hover arrives', async () => {
        const provideHover = createMiddleware();
        const token = {
          isCancellationRequested: false,
          onCancellationRequested: vi.fn(),
        };

        const slow = provideHover(doc, pos, token, () => new Promise(() => {}));
        const fast = provideHover(doc, pos, token, async () => ({
          contents: 'fast',
        }));

        const [slowResult, fastResult] = await Promise.all([slow, fast]);

        expect(slowResult).toBeNull();
        expect(fastResult).toEqual({ contents: 'fast' });
      });

      it('logs raw hover request timing and failure through sendRequest middleware', async () => {
        const clientOptions = createClientOptions({
          enableDocumentSymbols: true,
          extensionMode: 'development',
        } as any);
        const sendRequest = clientOptions.middleware!.sendRequest!;
        const next = vi.fn().mockRejectedValue(new Error('hover failed'));

        await expect(
          sendRequest(
            'textDocument/hover',
            {
              textDocument: { uri: 'file:///Test.cls' },
              position: { line: 2, character: 4 },
            },
            undefined,
            next,
          ),
        ).rejects.toThrow('hover failed');

        const { logToOutputChannel } = await vi.importMock('../src/logging');
        expect(logToOutputChannel).toHaveBeenCalledWith(
          expect.stringContaining(
            'Hover request initiated: file:///Test.cls at 2:4',
          ),
          'debug',
        );
        expect(logToOutputChannel).toHaveBeenCalledWith(
          expect.stringContaining('Hover request failed after'),
          'error',
        );
      });
    });
  });
});
