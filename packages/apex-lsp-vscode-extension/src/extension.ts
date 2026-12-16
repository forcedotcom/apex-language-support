/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

// Import polyfills first for web compatibility
import './polyfills';

import * as vscode from 'vscode';
import {
  initializeExtensionLogging,
  logToOutputChannel,
  updateLogLevel,
} from './logging';
import {
  createApexLanguageStatusActions,
  updateLogLevelStatusItems,
  createApexServerStatusItem,
  createApexDocumentSemanticStatusItem,
  createProfilingToggleItem,
  registerProfilingToggleCommand,
  hideProfilingToggleItem,
  updateProfilingToggleItem,
} from './status-bar';
import {
  initializeCommandState,
  registerLogLevelCommands,
  registerRestartCommand,
  registerGraphCommand,
  registerQueueStateCommand,
  registerPerformanceSettingsCommand,
  registerProfilingCommands,
  setRestartHandler,
} from './commands';
import { registerPerformanceSettingsSerializer } from './settings/showPerformanceSettings';
import { registerQueueStateSerializer } from './queue/showQueueState';
import { registerGraphSerializer } from './graph/showGraph';
import {
  startLanguageServer,
  restartLanguageServer,
  stopLanguageServer,
  getClient,
  isDocumentSemanticStateSupported,
} from './language-server';
import type { CodeLensCallbackRegistry } from '@salesforce/apex-lsp-client';
import {
  type ApexClient as PublicApexClient,
  type ApexExtensionApi as PublicApexExtensionApi,
} from '@salesforce/apex-language-server-extension-api';

/** Public extension API for consumers that depend on this extension. */
export type ApexExtensionApi = Omit<
  PublicApexExtensionApi<vscode.CodeLens>,
  'client' | 'codeLens'
> & {
  readonly client: PublicApexClient;
  /** Semantic CodeLens callbacks that companion extensions can register. */
  readonly codeLens: CodeLensCallbackRegistry<vscode.CodeLens>;
};
import { getWorkspaceSettings } from './configuration';
import { formattedError } from '@salesforce/apex-lsp-shared';
import {
  initializeExtensionTracing,
  shutdownExtensionTracing,
} from './observability/extensionTracing';
import { createVsCodeCodeLensCallbackRegistry } from './codeLensCommandHandlers';
import {
  getOrgSObjectDocumentStore,
  registerOrgSObjectDocumentStore,
} from './services/org-sobject-document-store';

/**
 * Wrapper function for restart that matches the expected signature
 * @param context The extension context
 */
const handleRestart = async (
  context: vscode.ExtensionContext,
  codeLens: CodeLensCallbackRegistry<vscode.CodeLens>,
): Promise<void> => {
  await restartLanguageServer(context, codeLens);
};

const unavailableClient = (): Promise<never> =>
  Promise.reject(new Error('Apex Language Server client is unavailable'));

const createPublicClient = (): PublicApexClient => ({
  getLineBreakpointInfo: (uri) =>
    getClient()?.getLineBreakpointInfo(uri) ?? unavailableClient(),
  getExceptionBreakpointInfo: (uri) =>
    getClient()?.getExceptionBreakpointInfo(uri) ?? unavailableClient(),
  getFeatureState: (feature) =>
    getClient()?.getFeatureState(feature) ?? {
      supported: false,
      enabled: false,
    },
  hover: (params) => getClient()?.hover(params) ?? unavailableClient(),
  completion: (params) =>
    getClient()?.completion(params) ?? unavailableClient(),
  definition: (params) =>
    getClient()?.definition(params) ?? unavailableClient(),
  documentSymbol: (params) =>
    getClient()?.documentSymbol(params) ?? unavailableClient(),
  semanticTokens: ({ partialResultToken: _partialResultToken, ...params }) =>
    getClient()?.semanticTokens(params) ?? unavailableClient(),
});

/**
 * Main extension activation function
 * @param context The extension context
 */
export function activate(
  context: vscode.ExtensionContext,
): Promise<ApexExtensionApi> {
  return activateExtension(context);
}

async function activateExtension(
  context: vscode.ExtensionContext,
): Promise<ApexExtensionApi> {
  const codeLens = createVsCodeCodeLensCallbackRegistry();
  // Initialize simple extension logging
  initializeExtensionLogging(context);
  registerOrgSObjectDocumentStore(context);

  const extensionMode =
    context.extensionMode === vscode.ExtensionMode.Development
      ? 'Development'
      : 'Production';
  logToOutputChannel(`📍 Extension context: ${extensionMode} mode`, 'info');
  logToOutputChannel(`📂 Extension path: ${context.extensionPath}`, 'debug');

  // Initialize command state
  initializeCommandState(context);
  logToOutputChannel('⚙️ Command state initialized', 'debug');

  // Create persistent server status LanguageStatusItem
  createApexServerStatusItem(context);
  logToOutputChannel('📊 Server status item created', 'debug');

  // Set the restart handler
  setRestartHandler(() => handleRestart(context, codeLens));
  logToOutputChannel('🔄 Restart handler configured', 'debug');

  // Register restart command
  registerRestartCommand(context);
  logToOutputChannel('📝 Restart command registered', 'debug');

  registerLogLevelCommands(context);
  logToOutputChannel('📝 Log level commands registered', 'debug');

  // Register graph command
  registerGraphCommand(context);
  logToOutputChannel('📝 Graph command registered', 'debug');

  // Register queue state command
  registerQueueStateCommand(context);
  registerPerformanceSettingsCommand(context);
  logToOutputChannel('📝 Queue state command registered', 'debug');

  // Register webview panel serializers for proper restoration/disposal
  registerPerformanceSettingsSerializer(context);
  registerQueueStateSerializer(context);
  registerGraphSerializer(context);
  logToOutputChannel('📝 Webview serializers registered', 'debug');

  // Register profiling commands (only in desktop environment)
  if (vscode.env.uiKind !== vscode.UIKind.Web) {
    registerProfilingCommands(context);
    logToOutputChannel('📝 Profiling commands registered', 'debug');

    // Register profiling toggle command
    registerProfilingToggleCommand(context);
    logToOutputChannel('📝 Profiling toggle command registered', 'debug');

    // Create profiling toggle item if interactive profiling is enabled
    createProfilingToggleItem(context);
    logToOutputChannel('📊 Profiling toggle item checked', 'debug');

    // Listen for configuration changes to show/hide profiling toggle item
    context.subscriptions.push(
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration('apex.environment.profilingMode')) {
          const newConfig =
            vscode.workspace.getConfiguration('apex.environment');
          const newProfilingMode = newConfig.get<
            'none' | 'full' | 'interactive'
          >('profilingMode', 'none');
          if (newProfilingMode === 'interactive') {
            // Create/show the toggle item
            createProfilingToggleItem(context);
          } else {
            // Hide/dispose the toggle item
            hideProfilingToggleItem();
          }
        }
        // Update toggle item when profilingType changes
        if (event.affectsConfiguration('apex.environment.profilingType')) {
          updateProfilingToggleItem().catch((error) => {
            console.error(
              'Error updating profiling toggle item after setting change:',
              error,
            );
          });
        }
      }),
    );
  }

  // Create language status actions for log levels and restart
  createApexLanguageStatusActions(
    context,
    () => getWorkspaceSettings().apex.logLevel ?? 'error',
    async (level: string) => {
      updateLogLevel(level);
      updateLogLevelStatusItems(level);
    },
    async () => {
      await handleRestart(context, codeLens);
    },
  );
  logToOutputChannel('🎛️ Language status actions created', 'debug');

  // Log activation
  logToOutputChannel(
    '✅ Extension setup completed, starting language server...',
    'info',
  );

  // Set up OTEL tracing and span collector BEFORE starting language server.
  // The language server needs spanCollectorUrl to pass to workers.
  try {
    await initializeExtensionTracing(context);
    logToOutputChannel('Extension tracing initialized', 'debug');
  } catch (error) {
    logToOutputChannel(
      `Extension tracing init error: ${formattedError(error)}`,
      'warning',
    );
  }

  let client = getClient();
  if (client) {
    logToOutputChannel('Client already exists, skipping start', 'warning');
  } else {
    logToOutputChannel('Starting language server...', 'debug');
    await startLanguageServer(context, codeLens);
    client = getClient();
  }
  if (!client) {
    throw new Error(
      'Language server client was not materialized during activation',
    );
  }
  if (isDocumentSemanticStateSupported()) {
    createApexDocumentSemanticStatusItem(context);
  }
  logToOutputChannel('Language server started successfully', 'info');

  return {
    client: createPublicClient(),
    codeLens,
  };
}

/**
 * Main extension deactivation function
 */
export async function deactivate(): Promise<void> {
  logToOutputChannel('Deactivating Apex Language Server extension', 'info');
  await stopLanguageServer();
  getOrgSObjectDocumentStore().clear();
  await shutdownExtensionTracing();
}
