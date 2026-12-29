/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import type { Mock } from 'vitest';
import { vi } from 'vitest';
// The shared vscode mock omits env/UIKind; provide them for environment detection.
vi.mock('vscode', async () => ({
  ...(await vi.importActual('vscode')),
  env: { uiKind: 1, language: 'en' },
  UIKind: { Desktop: 1, Web: 2 },
}));

import * as vscode from 'vscode';
import { LanguageClient } from 'vscode-languageclient/node';
import {
  getWorkspaceSettings,
  getDebugConfig,
  getTraceServerConfig,
  registerConfigurationChangeListener,
  sendInitialConfiguration,
} from '../src/configuration';
import { EXTENSION_CONSTANTS } from '../src/constants';

// Mock vscode-languageclient
vi.mock('vscode-languageclient/node', () => ({
  LanguageClient: vi.fn(),
  State: {
    Stopped: 1,
    Starting: 2,
    Running: 3,
  },
  TransportKind: {
    ipc: 'ipc',
    pipe: 'pipe',
    stdio: 'stdio',
  },
  Trace: {
    Off: 'off',
    Messages: 'messages',
    Verbose: 'verbose',
  },
}));

// Mock the logging module
vi.mock('../src/logging', () => ({
  updateLogLevel: vi.fn(),
  logToOutputChannel: vi.fn(),
  alwaysLogToOutputChannel: vi.fn(),
}));

describe('Configuration Module', () => {
  let mockContext: vscode.ExtensionContext;
  let mockClient: LanguageClient & { notify: Mock };
  let mockRawClient: LanguageClient;
  let mockGetConfiguration: Mock;
  let restartForHeapSizeChange: Mock;

  beforeEach(() => {
    // Reset mocks
    vi.clearAllMocks();

    // Create mock client
    mockClient = {
      sendNotification: vi.fn(),
      notify: vi.fn(),
    } as unknown as LanguageClient & { notify: Mock };
    mockRawClient = { setTrace: vi.fn() } as unknown as LanguageClient;
    restartForHeapSizeChange = vi.fn().mockResolvedValue(undefined);

    // Create mock context
    mockContext = {
      subscriptions: [],
    } as unknown as vscode.ExtensionContext;

    // Create mock configuration
    mockGetConfiguration = vi.fn();

    // Mock vscode.workspace.getConfiguration
    vi.spyOn(vscode.workspace, 'getConfiguration').mockReturnValue({
      get: mockGetConfiguration,
    } as unknown as vscode.WorkspaceConfiguration);

    // Mock vscode.workspace.onDidChangeConfiguration
    vi.spyOn(vscode.workspace, 'onDidChangeConfiguration').mockReturnValue({
      dispose: vi.fn(),
    } as unknown as vscode.Disposable);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('getWorkspaceSettings', () => {
    it('preserves custom capability overrides', () => {
      mockGetConfiguration.mockImplementation((key: string) =>
        key === 'apex'
          ? {
              custom: {
                publishDiagnostics: false,
                diagnosticProvider: false,
              },
            }
          : undefined,
      );

      expect(getWorkspaceSettings().apex.custom).toEqual({
        publishDiagnostics: false,
        diagnosticProvider: false,
      });
    });

    it('reads settings from VS Code proxy-backed configuration values', () => {
      mockGetConfiguration.mockImplementation((key: string) =>
        key === 'apex'
          ? new Proxy(
              { environment: { jsHeapSizeGB: 4 } },
              {
                get(target, property, receiver) {
                  if (property === 'toJSON') {
                    return () => target;
                  }
                  return Reflect.get(target, property, receiver);
                },
              },
            )
          : undefined,
      );

      expect(getWorkspaceSettings().apex.environment.jsHeapSizeGB).toBe(4);
    });

    it('should return workspace settings with default values', () => {
      // Mock configuration values
      mockGetConfiguration.mockImplementation(
        (key: string, defaultValue: any) => {
          if (key === 'apex') {
            return { logLevel: 'info' };
          }
          return defaultValue;
        },
      );

      const settings = getWorkspaceSettings();

      expect(settings).toEqual({
        apex: {
          custom: {},
          commentCollection: {
            enableCommentCollection: true,
            includeSingleLineComments: false,
            associateCommentsWithSymbols: false,
            enableForDocumentChanges: true,
            enableForDocumentOpen: false,
            enableForDocumentSymbols: false,
            enableForFoldingRanges: false,
          },
          deferredReferenceProcessing: {
            deferredBatchSize: 10,
            initialReferenceBatchSize: 25,
            yieldTimeThresholdMs: 50,
            enableCrossFileDeferral: false,
          },
          performance: {
            commentCollectionMaxFileSize: 102400,
            useAsyncCommentProcessing: true,
            documentChangeDebounceMs: 300,
          },
          queueProcessing: {
            maxConcurrency: {
              CRITICAL: 4,
              HIGH: 2,
              IMMEDIATE: 4,
              LOW: 2,
              NORMAL: 2,
              BACKGROUND: 1,
            },
            // maxTotalConcurrency is calculated as sum * 1.2 if not provided
            // (4+4+2+2+2+1) * 1.2 = 18, but hard cap is 9
            maxTotalConcurrency: 9,
            yieldDelayMs: 25,
            yieldInterval: 10,
          },
          environment: {
            runtimePlatform: 'desktop',
            serverMode: 'production',
            symbolStateRecorderDetail: 'off',
            profilingMode: 'none',
            profilingType: 'cpu',
            commentCollectionLogLevel: 'info',
            jsHeapSizeGB: undefined,
          },
          resources: {
            standardApexLibraryPath: undefined,
          },
          scheduler: {
            queueCapacity: {
              CRITICAL: 128,
              IMMEDIATE: 128,
              HIGH: 128,
              NORMAL: 128,
              LOW: 256,
              BACKGROUND: 256,
            },
            maxHighPriorityStreak: 10,
            idleSleepMs: 25,
            queueStateNotificationIntervalMs: 500,
          },
          findMissingArtifact: {
            enabled: true,
            blockingWaitTimeoutMs: 2000,
            indexingBarrierPollMs: 100,
            maxCandidatesToOpen: 3,
            timeoutMsHint: 1500,
            enablePerfMarks: false,
          },
          loadWorkspace: {
            enabled: false,
            maxConcurrency: 4,
            yieldDelayMs: 25,
            yieldInterval: 10,
            batchSize: 100,
            includeSfdxToolsCustomObjects: false,
          },
          symbolGraph: {
            enabled: true,
            preloadNamespaces: ['Database', 'System'],
          },
          telemetry: {
            enabled: false,
          },
          experimental: {
            workers: {
              enabled: true,
              lspRequest: {
                poolSize: 3,
              },
              dataOwner: {
                concurrency: 10,
              },
              compilation: {
                poolSize: 2,
                concurrency: 1,
              },
              resourceLoader: {
                enabled: true,
              },
            },
          },
          version: undefined,
          logLevel: 'info',
        },
      });
    });

    it('should use default values when configuration is not set', () => {
      // Mock to return the default values when configuration is not set
      mockGetConfiguration.mockImplementation(
        (key: string, defaultValue: any) =>
          // Return the default value provided by the implementation
          defaultValue,
      );

      const settings = getWorkspaceSettings();

      expect(settings.apex.commentCollection.enableCommentCollection).toBe(
        true,
      );
      expect(settings.apex.commentCollection.includeSingleLineComments).toBe(
        false,
      );
      expect(settings.apex.performance.commentCollectionMaxFileSize).toBe(
        102400,
      );
      expect(settings.apex.environment.profilingMode).toBe('none');
      expect(settings.apex.environment.profilingType).toBe('cpu');
    });

    it('should handle missing artifact configuration settings', () => {
      // Mock configuration to return empty settings (no apex config)
      mockGetConfiguration.mockImplementation(
        (key: string, defaultValue: any) => {
          // Return empty object for apex config section
          if (key === 'apex') return {};
          return defaultValue;
        },
      );

      const settings = getWorkspaceSettings();

      // Should use default values from mergeWithDefaults
      expect(settings.apex.findMissingArtifact.enabled).toBe(true); // Default from DEFAULT_APEX_SETTINGS
      expect(settings.apex.findMissingArtifact.blockingWaitTimeoutMs).toBe(
        2000, // Default from DEFAULT_APEX_SETTINGS
      );
      expect(settings.apex.findMissingArtifact.indexingBarrierPollMs).toBe(100); // Default
      expect(settings.apex.findMissingArtifact.maxCandidatesToOpen).toBe(3); // Default
      expect(settings.apex.findMissingArtifact.timeoutMsHint).toBe(1500); // Default
      expect(settings.apex.findMissingArtifact.enablePerfMarks).toBe(false); // Default

      // Should also have loadWorkspace defaults
      expect(settings.apex.loadWorkspace.enabled).toBe(false); // Default
      expect(settings.apex.loadWorkspace.maxConcurrency).toBe(4); // Default
      expect(settings.apex.loadWorkspace.yieldInterval).toBe(10); // Default
      expect(settings.apex.loadWorkspace.yieldDelayMs).toBe(25); // Default
      expect(settings.apex.loadWorkspace.batchSize).toBe(100); // Default
      expect(settings.apex.loadWorkspace.includeSfdxToolsCustomObjects).toBe(
        false,
      ); // Default
      expect(settings.apex.loadWorkspace.maxFileCount).toBeUndefined(); // undefined = no limit
    });

    it('should merge user loadWorkspace settings with defaults', () => {
      // Mock configuration to return partial loadWorkspace settings
      mockGetConfiguration.mockImplementation(
        (key: string, defaultValue: any) => {
          if (key === 'apex') {
            return {
              loadWorkspace: {
                enabled: false, // User overrides default
                maxConcurrency: 25, // User overrides default
                // yieldInterval and yieldDelayMs not provided, should use defaults
              },
            };
          }
          return defaultValue;
        },
      );

      const settings = getWorkspaceSettings();

      // Should use user overrides where provided
      expect(settings.apex.loadWorkspace.enabled).toBe(false); // User override
      expect(settings.apex.loadWorkspace.maxConcurrency).toBe(25); // User override

      // Should use defaults where not provided
      expect(settings.apex.loadWorkspace.yieldInterval).toBe(10); // Default
      expect(settings.apex.loadWorkspace.yieldDelayMs).toBe(25); // Default
      expect(settings.apex.loadWorkspace.batchSize).toBe(100); // Default
      expect(settings.apex.loadWorkspace.includeSfdxToolsCustomObjects).toBe(
        false,
      ); // Default
      expect(settings.apex.loadWorkspace.maxFileCount).toBeUndefined(); // undefined = no limit
    });
  });

  describe('getDebugConfig', () => {
    it('should return debug configuration with default values', () => {
      mockGetConfiguration.mockImplementation(
        (key: string, defaultValue: any) => {
          if (key === 'debug') return 'off';
          if (key === 'debugPort') return 6009;
          return defaultValue;
        },
      );

      const config = getDebugConfig();

      expect(config).toEqual({
        mode: 'off',
        port: 6009,
      });
    });

    it('should return custom debug configuration', () => {
      mockGetConfiguration.mockImplementation(
        (key: string, defaultValue: any) => {
          if (key === 'debug') return 'inspect-brk';
          if (key === 'debugPort') return 9229;
          return defaultValue;
        },
      );

      const config = getDebugConfig();

      expect(config).toEqual({
        mode: 'inspect-brk',
        port: 9229,
      });
    });
  });

  describe('getTraceServerConfig', () => {
    it('should return trace server configuration', () => {
      mockGetConfiguration.mockReturnValue('messages');

      const config = getTraceServerConfig();

      expect(config).toBe('messages');
    });

    it('should return default trace server configuration', () => {
      // Mock to return the default value when configuration is not set
      mockGetConfiguration.mockImplementation(
        (key: string, defaultValue: any) =>
          // Return the default value provided by the implementation
          defaultValue,
      );

      const config = getTraceServerConfig();

      expect(config).toBe('off');
    });
  });

  describe('sendInitialConfiguration', () => {
    it('uses the resolved server mode instead of the contributed configuration default', () => {
      mockGetConfiguration.mockImplementation((key: string) =>
        key === 'apex'
          ? { environment: { serverMode: 'production' } }
          : undefined,
      );

      sendInitialConfiguration(mockClient, 'development');

      expect(mockClient.notify).toHaveBeenCalledWith(
        'workspace/didChangeConfiguration',
        expect.objectContaining({
          settings: expect.objectContaining({
            apex: expect.objectContaining({
              environment: expect.objectContaining({
                serverMode: 'development',
              }),
            }),
          }),
        }),
      );
    });
  });

  describe('registerConfigurationChangeListener', () => {
    it('should register configuration change listener', () => {
      const listener = registerConfigurationChangeListener(
        mockClient,
        mockRawClient,
        'development',
      );

      expect(vscode.workspace.onDidChangeConfiguration).toHaveBeenCalled();
      expect(listener).toBe(
        (vscode.workspace.onDidChangeConfiguration as Mock).mock.results[0]
          .value,
      );
      expect(mockContext.subscriptions).toHaveLength(0);
    });

    it('sends configuration updates with the resolved server mode', async () => {
      registerConfigurationChangeListener(
        mockClient,
        mockRawClient,
        'development',
      );

      // Get the registered listener
      const listener = (vscode.workspace.onDidChangeConfiguration as Mock).mock
        .calls[0][0];

      // Mock getWorkspaceSettings to return test settings
      const testSettings = {
        apex: {
          commentCollection: {
            enableCommentCollection: true,
            includeSingleLineComments: false,
            associateCommentsWithSymbols: false,
            enableForDocumentChanges: true,
            enableForDocumentOpen: false,
            enableForDocumentSymbols: false,
            enableForFoldingRanges: false,
          },
          performance: {
            commentCollectionMaxFileSize: 102400,
            useAsyncCommentProcessing: true,
            documentChangeDebounceMs: 300,
          },
          environment: {
            profilingMode: 'none',
            profilingType: 'cpu',
          },
          resources: {},
          logLevel: 'info',
          custom: {},
          findMissingArtifact: {
            enabled: false,
            blockingWaitTimeoutMs: 2000,
            indexingBarrierPollMs: 100,
            maxCandidatesToOpen: 3,
            timeoutMsHint: 1500,
            enablePerfMarks: false,
          },
        },
      };
      mockGetConfiguration.mockImplementation((key: string) =>
        key === 'apex' ? testSettings.apex : undefined,
      );

      // Mock configuration change event
      const mockEvent = {
        affectsConfiguration: vi.fn().mockReturnValue(true),
      };

      // Call the listener
      await listener(mockEvent);

      expect(mockClient.notify).toHaveBeenCalledWith(
        'workspace/didChangeConfiguration',
        expect.any(Object),
      );
      expect(mockClient.notify.mock.calls[0][1].settings.apex).toMatchObject({
        ...testSettings.apex,
        environment: {
          ...testSettings.apex.environment,
          serverMode: 'development',
        },
      });
    });

    it('should not send notification when apex config is not affected', async () => {
      registerConfigurationChangeListener(
        mockClient,
        mockRawClient,
        'development',
      );

      // Get the registered listener
      const listener = (vscode.workspace.onDidChangeConfiguration as Mock).mock
        .calls[0][0];

      // Mock configuration change event
      const mockEvent = {
        affectsConfiguration: vi.fn().mockReturnValue(false),
      };

      // Call the listener
      await listener(mockEvent);

      expect(mockClient.notify).not.toHaveBeenCalled();
    });

    it('restarts instead of notifying the running server when heap size changes', async () => {
      mockGetConfiguration.mockImplementation((key: string) =>
        key === 'apex' ? { environment: { jsHeapSizeGB: 4 } } : undefined,
      );
      registerConfigurationChangeListener(
        mockClient,
        mockRawClient,
        'development',
        restartForHeapSizeChange,
      );
      mockGetConfiguration.mockImplementation((key: string) =>
        key === 'apex' ? { environment: { jsHeapSizeGB: 32 } } : undefined,
      );
      const listener = (vscode.workspace.onDidChangeConfiguration as Mock).mock
        .calls[0][0];
      const mockEvent = {
        affectsConfiguration: vi.fn((section: string) =>
          [
            EXTENSION_CONSTANTS.APEX_LS_EXTENSION_CONFIG_SECTION,
            'apex.environment.jsHeapSizeGB',
          ].includes(section),
        ),
      };

      await listener(mockEvent);

      expect(restartForHeapSizeChange).toHaveBeenCalledOnce();
      expect(mockClient.notify).not.toHaveBeenCalled();
    });

    it('does not restart when a heap configuration event keeps the same value', async () => {
      mockGetConfiguration.mockImplementation((key: string) =>
        key === 'apex' ? { environment: { jsHeapSizeGB: 32 } } : undefined,
      );
      registerConfigurationChangeListener(
        mockClient,
        mockRawClient,
        'development',
        restartForHeapSizeChange,
      );
      const listener = (vscode.workspace.onDidChangeConfiguration as Mock).mock
        .calls[0][0];
      const mockEvent = {
        affectsConfiguration: vi.fn((section: string) =>
          [
            EXTENSION_CONSTANTS.APEX_LS_EXTENSION_CONFIG_SECTION,
            'apex.environment.jsHeapSizeGB',
          ].includes(section),
        ),
      };

      await listener(mockEvent);

      expect(restartForHeapSizeChange).not.toHaveBeenCalled();
      expect(mockClient.notify).toHaveBeenCalledWith(
        'workspace/didChangeConfiguration',
        expect.any(Object),
      );
    });
  });
});
