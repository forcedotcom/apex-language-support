/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import * as vscode from 'vscode';
import { formattedError, getLogLevel } from '@salesforce/apex-lsp-shared';
import type { DocumentSemanticStateParams } from '@salesforce/apex-lsp-shared';
import { logToOutputChannel } from './logging';
import {
  getProfilingStatus,
  startProfiling,
  stopProfiling,
} from './extensionServerOperations';

/**
 * Language status items for log levels and restart
 */
let logLevelStatusItems: {
  error: vscode.LanguageStatusItem;
  warning: vscode.LanguageStatusItem;
  info: vscode.LanguageStatusItem;
  debug: vscode.LanguageStatusItem;
};

// Order from lowest to highest priority (most verbose to least verbose)
const LOG_LEVELS = ['debug', 'info', 'warning', 'error'] as const;

let apexServerStatusItem: vscode.LanguageStatusItem | undefined;
let apexDocumentSemanticStatusItem: vscode.LanguageStatusItem | undefined;
const documentSemanticStates = new Map<string, DocumentSemanticStateParams>();

const documentSemanticStageRank: Readonly<
  Record<DocumentSemanticStateParams['lifecycleStage'], number>
> = {
  compiling: 0,
  stale: 0,
  'parser-current': 1,
  'semantic-pending': 2,
  'semantically-current': 3,
  blocked: 3,
};
let profilingToggleItem: vscode.LanguageStatusItem | undefined;

/**
 * Get the preferred profiling type from workspace settings
 * Defaults to 'cpu' if not set
 */
function getPreferredProfilingType(): 'cpu' | 'heap' | 'both' {
  const config = vscode.workspace.getConfiguration('apex.environment');
  const profilingType = config.get<'cpu' | 'heap' | 'both'>(
    'profilingType',
    'cpu',
  );
  return profilingType;
}

/**
 * Get the profiling tag from workspace settings
 * Returns empty string if not set
 */
export function getProfilingTag(): string {
  const config = vscode.workspace.getConfiguration('apex.environment');
  const tag = config.get<string>('profilingTag', '');
  return tag || '';
}

/**
 * Set the profiling tag in workspace settings
 * @param tag The tag to set (empty string to clear)
 */
export async function setProfilingTag(tag: string): Promise<void> {
  const config = vscode.workspace.getConfiguration('apex.environment');
  await config.update(
    'profilingTag',
    tag || undefined, // Store undefined to clear the setting
    vscode.ConfigurationTarget.Workspace,
  );
}

/**
 * Creates LanguageStatusItems for log levels and restart
 * @param context The extension context
 * @param getCurrentLogLevel Function to get the current log level
 * @param setLogLevel Function to set the log level
 * @param restartHandler Function to restart the language server
 */
export const createApexLanguageStatusActions = (
  context: vscode.ExtensionContext,
  getCurrentLogLevel: () => string,
  setLogLevel: (level: string) => Promise<void>,
  restartHandler: () => Promise<void>,
): void => {
  // Create items in priority order (Debug → Info → Warning → Error)
  // IDs are prefixed with numbers to ensure VS Code displays them in the correct order
  logLevelStatusItems = {
    debug: vscode.languages.createLanguageStatusItem(
      'ApexLSTSLSPLogLevel1Debug',
      {
        language: 'apex',
      },
    ),
    info: vscode.languages.createLanguageStatusItem(
      'ApexLSTSLSPLogLevel2Info',
      {
        language: 'apex',
      },
    ),
    warning: vscode.languages.createLanguageStatusItem(
      'ApexLSTSLSPLogLevel3Warning',
      {
        language: 'apex',
      },
    ),
    error: vscode.languages.createLanguageStatusItem(
      'ApexLSTSLSPLogLevel4Error',
      {
        language: 'apex',
      },
    ),
  };

  // Register log level items
  LOG_LEVELS.forEach((level) => {
    const item = logLevelStatusItems[level];
    item.name = 'Apex-LS-TS Log Level';
    item.severity = vscode.LanguageStatusSeverity.Information;
    item.command = {
      title: `SFDX: Set Apex-LS-TS Log Level: ${level.charAt(0).toUpperCase() + level.slice(1)}`,
      command: `apex-ls-ts.setLogLevel.${level}`,
    };
    context.subscriptions.push(item);
  });

  // Initial update
  updateLogLevelStatusItems(getCurrentLogLevel());
};

/**
 * Updates the log level LanguageStatusItems to show a checkmark for the current log level
 * @param currentLogLevel The current log level
 */
export const updateLogLevelStatusItems = (currentLogLevel: string): void => {
  if (!logLevelStatusItems) return;
  LOG_LEVELS.forEach((level) => {
    const item = logLevelStatusItems[level];
    item.text = `Log Level: ${level.charAt(0).toUpperCase() + level.slice(1)}`;
    item.detail = currentLogLevel === level ? 'Current' : undefined;
  });
};

/**
 * Registers a language status item for Apex with a menu of actions
 * @param context The extension context
 * @param getCurrentLogLevel A function that returns the current log level
 * @param setLogLevel A function to set the log level
 * @param restartHandler A function to restart the language server
 */
export const registerApexLanguageStatusMenu = (
  context: vscode.ExtensionContext,
  getCurrentLogLevel: () => string,
  setLogLevel: (level: string) => Promise<void>,
  restartHandler: () => Promise<void>,
): void => {
  const langStatusItem = vscode.languages.createLanguageStatusItem(
    'apex-ls-ts.actions',
    'apex',
  );
  langStatusItem.name = 'Apex-LS-TS';
  langStatusItem.text = 'Apex-LS-TS';
  langStatusItem.detail = 'Apex-LS-TS Language Actions';
  langStatusItem.command = {
    title: 'SFDX: Apex-LS-TS Actions',
    command: 'apex-ls-ts.languageStatusMenu',
  };
  context.subscriptions.push(langStatusItem);

  // Register the menu command
  const menuCommand = vscode.commands.registerCommand(
    'apex-ls-ts.languageStatusMenu',
    async () => {
      const currentLogLevel = getCurrentLogLevel();
      // Order from lowest to highest priority (most verbose to least verbose)
      const logLevels = ['debug', 'info', 'warning', 'error'];
      const quickPickItems: vscode.QuickPickItem[] = [
        ...logLevels.map((level) => ({
          label: `Log Level: ${level.charAt(0).toUpperCase() + level.slice(1)}`,
          picked: currentLogLevel === level,
          description: currentLogLevel === level ? 'Current' : undefined,
        })),
        { label: 'Restart Apex-LS-TS Language Server', alwaysShow: true },
      ];
      const pick = await vscode.window.showQuickPick(quickPickItems, {
        placeHolder: 'Select an action',
      });
      if (!pick) return;
      if (pick.label.startsWith('Log Level:')) {
        const selectedLevel = pick.label
          .split(':')[1]
          .replace('$(check)', '')
          .trim()
          .toLowerCase();
        await setLogLevel(selectedLevel);
      } else if (pick.label === 'Restart Apex-LS-TS Language Server') {
        await restartHandler();
      }
    },
  );
  context.subscriptions.push(menuCommand);
};

/**
 * Creates the persistent LanguageStatusItem for Apex server status
 */
export const createApexServerStatusItem = (
  context: vscode.ExtensionContext,
) => {
  apexServerStatusItem = vscode.languages.createLanguageStatusItem(
    'apex-ls-ts.serverStatus',
    {
      // Web workspaces use memfs URIs; readiness must be visible there too.
      language: 'apex',
    },
  );
  apexServerStatusItem.name = 'Apex-LS-TS Language Server Status';
  apexServerStatusItem.text = '$(sync~spin) Starting Apex-LS-TS Server';
  apexServerStatusItem.detail = 'Apex-LS-TS Language Server is starting';
  apexServerStatusItem.severity = vscode.LanguageStatusSeverity.Information;
  apexServerStatusItem.command = {
    title: 'SFDX: Restart Apex-LS-TS Language Server',
    command: 'apex-ls-ts.restart.server',
  };
  apexServerStatusItem.busy = true;
  context.subscriptions.push(apexServerStatusItem);
};

/** Creates the active-editor status item from server-owned semantic state. */
export const createApexDocumentSemanticStatusItem = (
  context: vscode.ExtensionContext,
): void => {
  apexDocumentSemanticStatusItem = vscode.languages.createLanguageStatusItem(
    'apex-ls-ts.documentSemanticStatus',
    { language: 'apex' },
  );
  apexDocumentSemanticStatusItem.name = 'Apex-LS-TS Active File Analysis';
  apexDocumentSemanticStatusItem.text = 'Apex analysis pending';
  apexDocumentSemanticStatusItem.detail =
    'Waiting for server-owned semantic state';
  apexDocumentSemanticStatusItem.severity =
    vscode.LanguageStatusSeverity.Information;
  apexDocumentSemanticStatusItem.busy = true;
  context.subscriptions.push(apexDocumentSemanticStatusItem);
  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor((editor) => {
      const state = editor
        ? documentSemanticStates.get(editor.document.uri.toString())
        : undefined;
      if (state) {
        renderApexDocumentSemanticStatus(state);
      } else {
        renderPendingApexDocumentSemanticStatus();
      }
    }),
  );
  context.subscriptions.push(
    vscode.workspace.onDidCloseTextDocument((document) => {
      const uri = document.uri.toString();
      documentSemanticStates.delete(uri);
      if (vscode.window.activeTextEditor?.document.uri.toString() === uri) {
        renderPendingApexDocumentSemanticStatus();
      }
    }),
  );
};

/** Renders only the semantic state reported by the language server. */
export const updateApexDocumentSemanticStatus = (
  state: DocumentSemanticStateParams,
): void => {
  const existing = documentSemanticStates.get(state.uri);
  if (existing && existing.documentVersion > state.documentVersion) return;
  if (
    existing &&
    existing.documentVersion === state.documentVersion &&
    documentSemanticStageRank[existing.lifecycleStage] >
      documentSemanticStageRank[state.lifecycleStage]
  ) {
    return;
  }
  documentSemanticStates.set(state.uri, state);
  const activeUri = vscode.window.activeTextEditor?.document.uri.toString();
  if (activeUri !== undefined && activeUri !== state.uri) return;
  renderApexDocumentSemanticStatus(state);
};

/** Clears cached semantic state when the language server restarts. */
export const clearApexDocumentSemanticStatusState = (): void => {
  documentSemanticStates.clear();
  renderPendingApexDocumentSemanticStatus();
};

const renderApexDocumentSemanticStatus = (
  state: DocumentSemanticStateParams,
): void => {
  if (!apexDocumentSemanticStatusItem) return;

  const prerequisiteDetail = state.unresolvedPrerequisites.length
    ? `; awaiting ${state.unresolvedPrerequisites.join(', ')}`
    : '';
  const presentation = {
    compiling: {
      text: '$(sync~spin) Analyzing current version',
      detail: 'Compilation is pending for the current file version',
      severity: vscode.LanguageStatusSeverity.Information,
      busy: true,
    },
    'parser-current': {
      text: '$(check) Syntax checked; semantic analysis pending',
      detail: 'Parser state is current; semantic prerequisites remain',
      severity: vscode.LanguageStatusSeverity.Information,
      busy: true,
    },
    'semantic-pending': {
      text: '$(sync~spin) Semantic analysis pending',
      detail: 'Parser state is current; semantic prerequisites remain',
      severity: vscode.LanguageStatusSeverity.Information,
      busy: true,
    },
    'semantically-current': {
      text: '$(check) Semantically current',
      detail: 'Semantic analysis is current for this file version',
      severity: vscode.LanguageStatusSeverity.Information,
      busy: false,
    },
    blocked: {
      text: '$(warning) Analysis incomplete',
      detail: 'Semantic analysis is blocked',
      severity: vscode.LanguageStatusSeverity.Warning,
      busy: false,
    },
    stale: {
      text: '$(sync~spin) Analysis stale: newer edit pending',
      detail: 'A newer file version has superseded this analysis',
      severity: vscode.LanguageStatusSeverity.Warning,
      busy: true,
    },
  }[state.lifecycleStage];

  apexDocumentSemanticStatusItem.text = presentation.text;
  apexDocumentSemanticStatusItem.detail =
    `${presentation.detail} (version ${state.documentVersion}, ${state.detailLevel})` +
    prerequisiteDetail;
  apexDocumentSemanticStatusItem.severity = presentation.severity;
  apexDocumentSemanticStatusItem.busy = presentation.busy;
};

const renderPendingApexDocumentSemanticStatus = (): void => {
  if (!apexDocumentSemanticStatusItem) return;
  apexDocumentSemanticStatusItem.text = 'Apex analysis pending';
  apexDocumentSemanticStatusItem.detail =
    'Waiting for server-owned semantic state';
  apexDocumentSemanticStatusItem.severity =
    vscode.LanguageStatusSeverity.Information;
  apexDocumentSemanticStatusItem.busy = true;
};

export const updateApexServerStatusLoading = (message: string) => {
  if (apexServerStatusItem) {
    apexServerStatusItem.text = `$(sync~spin) ${message}`;
    apexServerStatusItem.detail = 'Loading Apex workspace';
    apexServerStatusItem.severity = vscode.LanguageStatusSeverity.Information;
    apexServerStatusItem.busy = true;
  }
};

let ingestionTimeoutHandle: ReturnType<typeof setTimeout> | undefined;
const INGESTION_TIMEOUT_MS = 5 * 60 * 1000;

export function startIngestionTimeout() {
  clearIngestionTimeout();
  ingestionTimeoutHandle = setTimeout(() => {
    logToOutputChannel(
      '⚠️ Ingestion complete notification not received within 5 minutes — clearing spinner',
      'warning',
    );
    updateApexServerStatusReady();
  }, INGESTION_TIMEOUT_MS);
}

export function clearIngestionTimeout() {
  if (ingestionTimeoutHandle !== undefined) {
    clearTimeout(ingestionTimeoutHandle);
    ingestionTimeoutHandle = undefined;
  }
}

export const updateApexServerStatusStarting = () => {
  if (apexServerStatusItem) {
    const currentLogLevel = getLogLevel();
    apexServerStatusItem.text = '$(sync~spin) Starting Apex-LS-TS Server';
    apexServerStatusItem.detail = `Apex-LS-TS Language Server is starting (Log Level: ${currentLogLevel})`;
    apexServerStatusItem.severity = vscode.LanguageStatusSeverity.Information;
    apexServerStatusItem.busy = true;
  }
};

export const updateApexServerStatusReady = () => {
  if (apexServerStatusItem) {
    const currentLogLevel = getLogLevel();
    apexServerStatusItem.text = '$(check) Apex-LS-TS Server Ready';
    apexServerStatusItem.detail = `Apex-LS-TS Language Server is running (Log Level: ${currentLogLevel})`;
    apexServerStatusItem.severity = vscode.LanguageStatusSeverity.Information;
    apexServerStatusItem.busy = false;
  }
  // Update profiling toggle item when server becomes ready
  // Add a small delay to ensure handlers are registered
  setTimeout(() => {
    updateProfilingToggleItem().catch((error) => {
      console.error(
        'Error updating profiling toggle item after server ready:',
        error,
      );
    });
  }, 500);
};

export const updateApexServerStatusStopped = () => {
  if (apexServerStatusItem) {
    const currentLogLevel = getLogLevel();
    apexServerStatusItem.text = '$(error) Apex-LS-TS Server Stopped';
    apexServerStatusItem.detail = `Apex-LS-TS Language Server has stopped (Log Level: ${currentLogLevel})`;
    apexServerStatusItem.severity = vscode.LanguageStatusSeverity.Error;
    apexServerStatusItem.busy = false;
  }
};

export const updateApexServerStatusError = () => {
  if (apexServerStatusItem) {
    const currentLogLevel = getLogLevel();
    apexServerStatusItem.text = '$(error) Apex-LS-TS Server Error';
    apexServerStatusItem.detail = `Apex-LS-TS Language Server encountered an error (Log Level: ${currentLogLevel})`;
    apexServerStatusItem.severity = vscode.LanguageStatusSeverity.Error;
    apexServerStatusItem.busy = false;
  }
};

/**
 * Updates the server status item to reflect the current log level
 * Preserves the current server state (starting, ready, stopped, error)
 */
export const refreshApexServerStatusLogLevel = () => {
  if (!apexServerStatusItem) return;

  const currentLogLevel = getLogLevel();
  // Preserve the current text but update the detail with new log level
  const baseDetail =
    apexServerStatusItem.detail?.replace(/\s*\(Log Level: [^)]+\)/, '') || '';

  apexServerStatusItem.detail = `${baseDetail} (Log Level: ${currentLogLevel})`;
};

/**
 * Creates the LanguageStatusItem for profiling toggle
 * Only creates if environment is desktop and interactive profiling is enabled
 * @param context The extension context
 */
export const createProfilingToggleItem = (
  context: vscode.ExtensionContext,
): void => {
  // Only create in desktop environment
  if (vscode.env.uiKind === vscode.UIKind.Web) {
    return;
  }

  // Only create if interactive profiling is enabled
  const config = vscode.workspace.getConfiguration('apex.environment');
  const profilingMode = config.get<'none' | 'full' | 'interactive'>(
    'profilingMode',
    'none',
  );

  if (profilingMode !== 'interactive') {
    return;
  }

  if (profilingToggleItem) {
    // Already created, just show it
    showProfilingToggleItem();
    return;
  }

  profilingToggleItem = vscode.languages.createLanguageStatusItem(
    'apex-ls-ts.profiling.toggle',
    {
      language: 'apex',
      scheme: 'file',
    },
  );
  profilingToggleItem.name = 'Apex-LS-TS Profiling Toggle';
  profilingToggleItem.command = {
    title: 'SFDX: Toggle Profiling',
    command: 'apex-ls-ts.profiling.toggle',
  };
  context.subscriptions.push(profilingToggleItem);
  // Show the status item
  showProfilingToggleItem();
};

/**
 * Shows the profiling toggle status item
 */
export const showProfilingToggleItem = (): void => {
  if (!profilingToggleItem) return;
  // Status item will be visible when text is set
  updateProfilingToggleItem();
};

/**
 * Hides and disposes the profiling toggle status item
 */
export const hideProfilingToggleItem = (): void => {
  if (!profilingToggleItem) return;
  profilingToggleItem.dispose();
  profilingToggleItem = undefined;
};

/**
 * Updates the profiling toggle status item based on current state
 * Queries server for profiling status if client is available
 */
export const updateProfilingToggleItem = async (): Promise<void> => {
  if (!profilingToggleItem) return;

  // Check if interactive profiling is enabled in settings
  const config = vscode.workspace.getConfiguration('apex.environment');
  const profilingMode = config.get<'none' | 'full' | 'interactive'>(
    'profilingMode',
    'none',
  );

  if (profilingMode !== 'interactive') {
    hideProfilingToggleItem();
    return;
  }

  // Show status item
  try {
    const { getClient } = await import('./language-server');
    const client = getClient();

    if (!client || client.isDisposed()) {
      // Server not available or disposed - show inactive state
      profilingToggleItem.text = '$(record) Profiling';
      profilingToggleItem.detail = 'Server not available';
      profilingToggleItem.severity = vscode.LanguageStatusSeverity.Warning;
      return;
    }

    // Query server for profiling status
    try {
      const status = await getProfilingStatus(client, {});

      // Check if status response is valid
      if (!status || typeof status !== 'object') {
        profilingToggleItem.text = '$(record) Profiling';
        profilingToggleItem.detail = 'Profiling not available';
        profilingToggleItem.severity = vscode.LanguageStatusSeverity.Warning;
        return;
      }

      // Check if profiling is available
      if (!status.available) {
        profilingToggleItem.text = '$(record) Profiling';
        profilingToggleItem.detail = 'Profiling not available';
        profilingToggleItem.severity = vscode.LanguageStatusSeverity.Warning;
        return;
      }

      if (status.isProfiling) {
        // Profiling is active - show stop icon
        profilingToggleItem.text = '$(stop) Profiling';
        profilingToggleItem.detail = 'Click to stop profiling';
        profilingToggleItem.severity =
          vscode.LanguageStatusSeverity.Information;
      } else {
        // Profiling is inactive - show record icon
        const preferredType = getPreferredProfilingType();
        const typeLabel =
          preferredType === 'cpu'
            ? 'CPU'
            : preferredType === 'heap'
              ? 'Heap'
              : 'Both';
        profilingToggleItem.text = '$(record) Profiling';
        profilingToggleItem.detail = `Click to start ${typeLabel} profiling`;
        profilingToggleItem.severity =
          vscode.LanguageStatusSeverity.Information;
      }
    } catch (error: any) {
      // Check if item still exists (might have been disposed)
      if (!profilingToggleItem) return;

      // Error querying status - check if it's a method not found error
      const errorMessage = error?.message || String(error);
      const errorCode = error?.code;
      const isMethodNotFound =
        errorMessage.includes('Method not found') ||
        errorMessage.includes('Unknown method') ||
        errorCode === -32601; // LSP MethodNotFound error code

      if (isMethodNotFound) {
        // Handler not registered - profiling not available
        profilingToggleItem.text = '$(record) Profiling';
        profilingToggleItem.detail = 'Profiling not available';
        profilingToggleItem.severity = vscode.LanguageStatusSeverity.Warning;
      } else {
        // Other error - log and show unavailable
        const errorDetails = error?.message || String(error);
        logToOutputChannel(
          `Error querying profiling toggle status: ${errorDetails}`,
          'error',
        );
        console.error('Error querying profiling toggle status:', error);
        profilingToggleItem.text = '$(record) Profiling';
        profilingToggleItem.detail = `Error: ${errorDetails.substring(0, 50)}`;
        profilingToggleItem.severity = vscode.LanguageStatusSeverity.Warning;
      }
    }
  } catch (_error) {
    // Check if item still exists (might have been disposed)
    if (!profilingToggleItem) return;

    // Error getting client - show inactive
    profilingToggleItem.text = '$(record) Profiling';
    profilingToggleItem.detail = 'Server not available';
    profilingToggleItem.severity = vscode.LanguageStatusSeverity.Warning;
  }
};

/**
 * Registers the profiling toggle command
 * @param context The extension context
 */
export const registerProfilingToggleCommand = (
  context: vscode.ExtensionContext,
): void => {
  // Only register in desktop environment
  if (vscode.env.uiKind === vscode.UIKind.Web) {
    return;
  }

  const toggleCommand = vscode.commands.registerCommand(
    'apex-ls-ts.profiling.toggle',
    async () => {
      try {
        const { getClient } = await import('./language-server');
        const client = getClient();

        if (!client || client.isDisposed()) {
          vscode.window.showErrorMessage(
            'Language server is not available. Please wait for it to start.',
          );
          return;
        }

        // Get current profiling status
        let currentStatus: {
          isProfiling: boolean;
          type: 'idle' | 'cpu' | 'heap' | 'both';
          available: boolean;
        } = {
          isProfiling: false,
          type: 'idle',
          available: false,
        };

        try {
          currentStatus = await getProfilingStatus(client, {});
        } catch (_error) {
          // Status not available
          vscode.window.showErrorMessage(
            'Unable to query profiling status. Please try again.',
          );
          return;
        }

        if (currentStatus.isProfiling) {
          // Profiling is active - stop it
          // Use tag from workspace settings (no prompt for seamless toggle)
          try {
            const tag = getProfilingTag();

            const result = await stopProfiling(client, {
              tag: tag || undefined,
            });

            if (result.success) {
              const filesMessage = result.files
                ? `\nFiles saved:\n${result.files.join('\n')}`
                : '';
              vscode.window.showInformationMessage(
                `Profiling stopped: ${result.message}${filesMessage}`,
              );
            } else {
              vscode.window.showErrorMessage(
                `Failed to stop profiling: ${result.message}`,
              );
            }
          } catch (error) {
            vscode.window.showErrorMessage(
              `Error stopping profiling: ${formattedError(error)}`,
            );
          }
        } else {
          // Profiling is stopped - start it with preferred type
          const preferredType = getPreferredProfilingType();

          try {
            const result = await startProfiling(client, {
              type: preferredType,
            });

            if (result.success) {
              const typeLabel =
                preferredType === 'cpu'
                  ? 'CPU'
                  : preferredType === 'heap'
                    ? 'Heap'
                    : 'Both';
              vscode.window.showInformationMessage(
                `${typeLabel} profiling started: ${result.message}`,
              );
            } else {
              vscode.window.showErrorMessage(
                `Failed to start profiling: ${result.message}`,
              );
            }
          } catch (error) {
            vscode.window.showErrorMessage(
              `Error starting profiling: ${formattedError(error)}`,
            );
          }
        }

        // Update toggle item after action
        await updateProfilingToggleItem();
      } catch (error) {
        const errorMessage = `Error in profiling toggle: ${formattedError(error)}`;
        vscode.window.showErrorMessage(errorMessage);
      }
    },
  );

  context.subscriptions.push(toggleCommand);
};
