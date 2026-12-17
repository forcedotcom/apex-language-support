/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

/** Standard-LSP commands that provide document-scoped Apex debugger metadata. */
export const APEX_DEBUGGER_COMMANDS = {
  lineBreakpoints: 'apex.debugger.lineBreakpoints',
  exceptionBreakpoints: 'apex.debugger.exceptionBreakpoints',
} as const;

/** Server commands used by the client to maintain language-server document state. */
export const APEX_LANGUAGE_SERVER_COMMANDS = {
  evictUriScheme: 'apex.languageServer.evictUriScheme',
} as const;

/** Registered schemes accepted by {@link APEX_LANGUAGE_SERVER_COMMANDS.evictUriScheme}. */
export const EVICTABLE_URI_SCHEMES = [
  'sf-org-metadata',
  'apex-org-artifact',
] as const;

export type EvictableUriScheme = (typeof EVICTABLE_URI_SCHEMES)[number];

/** Decode the one registered URI-scheme argument accepted by the eviction command. */
export const getEvictableUriScheme = (
  arguments_: unknown,
): EvictableUriScheme => {
  if (
    !Array.isArray(arguments_) ||
    arguments_.length !== 1 ||
    typeof arguments_[0] !== 'string' ||
    !EVICTABLE_URI_SCHEMES.includes(arguments_[0] as EvictableUriScheme)
  ) {
    throw new Error(
      'Apex language-server eviction command requires exactly one registered ' +
        `URI scheme: ${EVICTABLE_URI_SCHEMES.join(', ')}`,
    );
  }
  return arguments_[0] as EvictableUriScheme;
};

/** Opaque debugger metadata for one Apex type declared in a source document. */
export interface LineBreakpointInfo {
  readonly uri: string;
  readonly typeref: string;
  readonly lines: readonly number[];
}

/** Opaque debugger metadata for a user-defined or system Apex exception. */
export interface ExceptionBreakpointInfo {
  readonly uri?: string | null;
  readonly typeref: string;
  readonly label: string;
}

/** Extract the sole canonical document URI accepted by debugger commands. */
export const getDebuggerCommandUri = (arguments_: unknown): string => {
  if (
    !Array.isArray(arguments_) ||
    arguments_.length !== 1 ||
    typeof arguments_[0] !== 'string'
  ) {
    throw new Error(
      'Apex debugger command requires exactly one document URI string argument',
    );
  }
  return arguments_[0];
};
