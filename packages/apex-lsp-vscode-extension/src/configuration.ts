/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import * as vscode from 'vscode';
import { DebugConfig } from './types';
import { EXTENSION_CONSTANTS } from './constants';
import {
  alwaysLogToOutputChannel,
  logToOutputChannel,
  updateLogLevel,
} from './logging';
import {
  ApexLanguageServerSettings,
  formattedError,
  generateChangeSummary,
  generateStartupSummary,
  mergeWithDefaults,
} from '@salesforce/apex-lsp-shared';
import { detectEnvironment } from './utils/serverUtils';
import type { ServerMode } from './utils/serverUtils';
import type { ApexClientCore } from '@salesforce/apex-lsp-client';
import type { BaseLanguageClient } from 'vscode-languageclient';

const getWorkspaceSettingsForServerMode = (
  serverMode: ServerMode,
): ApexLanguageServerSettings => {
  const workspaceSettings = getWorkspaceSettings();
  return {
    apex: {
      ...workspaceSettings.apex,
      environment: {
        ...workspaceSettings.apex.environment,
        serverMode,
      },
    },
  };
};

/**
 * Creates a clean, serializable notification object for workspace/didChangeConfiguration
 * @param settings The settings object to send
 * @returns A clean, serializable notification object
 */
const createSerializableNotification = (
  settings: ApexLanguageServerSettings,
) => {
  try {
    // Isolate the notification without changing undefined settings values.
    const cleanSettings = structuredClone(settings);
    return { settings: cleanSettings };
  } catch (error) {
    console.error('Failed to create serializable notification:', error);
    // Return a minimal safe object
    return { settings: {} };
  }
};

/**
 * Gets the current workspace settings for the Apex Language Server
 * @returns The workspace settings object
 */
export const getWorkspaceSettings = (): ApexLanguageServerSettings => {
  const config = vscode.workspace.getConfiguration();
  const rawSettings =
    config.get(EXTENSION_CONSTANTS.APEX_LS_CONFIG_SECTION) ?? {};

  // VS Code wraps configuration values in Proxy objects whose toJSON trap
  // exposes their serializable shape. structuredClone rejects those proxies.
  // JSON.parse returns an untyped JSON boundary suitable for the partial
  // configuration object accepted by mergeWithDefaults.
  let settings = JSON.parse('{}');
  try {
    settings = JSON.parse(JSON.stringify(rawSettings));
  } catch (error) {
    console.error('Failed to clone settings, using defaults:', error);
    settings = {};
  }

  // Merge user settings with defaults, ensuring all required properties exist
  const userSettings = { apex: settings };
  return mergeWithDefaults(userSettings, detectEnvironment());
};

/**
 * Gets debug configuration from workspace settings
 * @returns The debug configuration
 */
export const getDebugConfig = (): DebugConfig => {
  const config = vscode.workspace.getConfiguration(
    EXTENSION_CONSTANTS.APEX_LS_EXTENSION_CONFIG_SECTION,
  );

  return {
    mode: config.get<string>('debug', 'off') as
      'off' | 'inspect' | 'inspect-brk',
    port: config.get<number>('debugPort', 6009),
  };
};

/**
 * Gets trace server configuration
 * @returns The trace server setting as a string value
 */
export const getTraceServerConfig = (): string => {
  const config = vscode.workspace.getConfiguration(
    EXTENSION_CONSTANTS.APEX_LS_CONFIG_SECTION,
  );
  const traceValue = config.get<string>('trace.server', 'off');

  // Return string values directly for client compatibility
  switch (traceValue.toLowerCase()) {
    case 'verbose':
      return 'verbose';
    case 'messages':
      return 'messages';
    case 'off':
    default:
      return 'off';
  }
};

/**
 * Registers a listener for configuration changes and notifies the server
 * @param client The client (any client with sendNotification method and optional languageClient)
 */
export const registerConfigurationChangeListener = (
  client: Pick<ApexClientCore, 'notify'>,
  rawClient: Pick<BaseLanguageClient, 'setTrace'>,
  serverMode: ServerMode,
  restartForHeapSizeChange?: () => Promise<void>,
): vscode.Disposable => {
  // Track last known settings to produce before/after change diffs
  let previousSettings = getWorkspaceSettingsForServerMode(serverMode);

  // Listen for configuration changes
  const configListener = vscode.workspace.onDidChangeConfiguration(
    async (event) => {
      if (
        event.affectsConfiguration(
          EXTENSION_CONSTANTS.APEX_LS_EXTENSION_CONFIG_SECTION,
        )
      ) {
        // Update client-side log level filter if apex.logLevel changed
        if (event.affectsConfiguration('apex.logLevel')) {
          const config = vscode.workspace.getConfiguration(
            EXTENSION_CONSTANTS.APEX_LS_CONFIG_SECTION,
          );
          const newLogLevel = config.get<string>('logLevel') ?? 'info';
          updateLogLevel(newLogLevel);
          logToOutputChannel(`🔍 Log level updated to: ${newLogLevel}`, 'info');
        }

        // Get updated settings
        const settings = getWorkspaceSettingsForServerMode(serverMode);
        try {
          logToOutputChannel(
            `Configuration changed: ${JSON.stringify(settings, null, 2)}`,
            'debug',
          );
        } catch (_error) {
          logToOutputChannel(
            'Configuration changed: [unable to serialize settings]',
            'debug',
          );
        }
        alwaysLogToOutputChannel(
          generateChangeSummary(previousSettings, settings),
        );
        const heapSizeChanged =
          previousSettings.apex.environment?.jsHeapSizeGB !==
          settings.apex.environment?.jsHeapSizeGB;
        previousSettings = settings;

        // V8 reads --max-old-space-size only while spawning the server. The
        // server then translates that inherited flag into the data owner's
        // Worker resourceLimits. A runtime configuration notification cannot
        // change either existing isolate, so relaunch before forwarding this
        // restart-required setting to the old process.
        if (
          event.affectsConfiguration('apex.environment.jsHeapSizeGB') &&
          heapSizeChanged &&
          restartForHeapSizeChange
        ) {
          logToOutputChannel(
            'Restarting Apex Language Server to apply JavaScript heap size change',
            'info',
          );
          await restartForHeapSizeChange();
          return;
        }

        // Update trace level if trace.server configuration changed
        if (
          event.affectsConfiguration(
            `${EXTENSION_CONSTANTS.APEX_LS_CONFIG_SECTION}.trace.server`,
          )
        ) {
          try {
            const traceConfig = getTraceServerConfig();
            // Import Trace enum dynamically to avoid circular dependency
            const { Trace } = await import('vscode-languageclient');
            const traceLevel =
              traceConfig === 'verbose'
                ? Trace.Verbose
                : traceConfig === 'messages'
                  ? Trace.Messages
                  : Trace.Off;
            await rawClient.setTrace(traceLevel);
            logToOutputChannel(
              `🔍 Trace level updated to: ${traceConfig}`,
              'info',
            );
          } catch (error) {
            logToOutputChannel(
              `Failed to update trace level: ${formattedError(error)}`,
              'error',
            );
          }
        }

        // Notify the server of the configuration change
        try {
          logToOutputChannel(
            'Sending configuration change notification',
            'debug',
          );
          client.notify(
            'workspace/didChangeConfiguration',
            createSerializableNotification(settings),
          );
          logToOutputChannel(
            'Successfully sent configuration change notification',
            'debug',
          );
        } catch (_error) {
          logToOutputChannel(
            `Failed to send configuration change notification: ${_error}`,
            'error',
          );
          try {
            logToOutputChannel(
              `Configuration settings: ${JSON.stringify(settings, null, 2)}`,
              'error',
            );
          } catch (_jsonError) {
            logToOutputChannel(
              'Configuration settings: [unable to serialize settings]',
              'error',
            );
          }
          throw _error;
        }
      }
    },
  );

  return configListener;
};

/**
 * Sends initial configuration to the language server
 * This should be called when the language server starts up
 * @param client The client (any client with sendNotification method)
 */
export const sendInitialConfiguration = (
  client: {
    notify: (method: string, params?: unknown) => void;
  },
  serverMode: ServerMode,
): void => {
  const settings = getWorkspaceSettingsForServerMode(serverMode);
  logToOutputChannel(
    'Sending initial configuration to language server',
    'debug',
  );
  try {
    logToOutputChannel(
      `Initial settings: ${JSON.stringify(settings, null, 2)}`,
      'debug',
    );
  } catch (_error) {
    logToOutputChannel(
      'Initial settings: [unable to serialize settings]',
      'debug',
    );
  }
  alwaysLogToOutputChannel(generateStartupSummary(settings, serverMode));

  // Send initial configuration to the server
  try {
    logToOutputChannel('Sending initial configuration notification', 'debug');
    client.notify(
      'workspace/didChangeConfiguration',
      createSerializableNotification(settings),
    );
    logToOutputChannel(
      'Successfully sent initial configuration notification',
      'debug',
    );
  } catch (_error) {
    logToOutputChannel(
      `Failed to send initial configuration notification: ${_error}`,
      'error',
    );
    try {
      logToOutputChannel(
        `Initial configuration settings: ${JSON.stringify(settings, null, 2)}`,
        'error',
      );
    } catch (_jsonError) {
      logToOutputChannel(
        'Initial configuration settings: [unable to serialize settings]',
        'error',
      );
    }
    throw _error;
  }
};
