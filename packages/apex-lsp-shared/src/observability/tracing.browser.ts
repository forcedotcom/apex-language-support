/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

/**
 * Browser replacement for tracing.ts.
 *
 * The browser environment cannot load Node.js-only OpenTelemetry packages.
 * All tracing functions become no-ops, executing the wrapped logic directly.
 */

/** No-op enable in browser */
export const enableTracing = (): void => {
  // No-op
};

/** No-op disable in browser */
export const disableTracing = (): void => {
  // No-op
};

/** Always returns false in browser */
export const isTracingEnabled = (): boolean => false;

/**
 * Common span attributes for LSP operations (type-only, no runtime impact)
 */
export interface LspSpanAttributes {
  'lsp.method'?: string;
  'document.uri'?: string;
  'document.position'?: string;
  [key: string]: string | number | boolean | undefined;
}

/**
 * No-op span wrapper - directly executes the function
 */
export const runWithSpan = async <T>(
  _spanName: string,
  fn: () => Promise<T>,
  _attributes?: LspSpanAttributes,
  _resultAttributes?: (result: T) => LspSpanAttributes,
): Promise<T> => fn();

/**
 * No-op synchronous span wrapper
 */
export const runSyncWithSpan = <T>(
  _spanName: string,
  fn: () => T,
  _attributes?: LspSpanAttributes,
): T => fn();

/**
 * No-op context capture - directly executes the function
 */
export const runWithCapturedContext = async <T>(
  fn: () => Promise<T>,
): Promise<T> => fn();

/**
 * No-op context capture - returns identity function
 */
export const captureActiveTraceContext =
  (): (<T>(fn: () => T) => T) =>
  <T>(fn: () => T): T =>
    fn();

/**
 * No-op HOF wrapper
 */
export const withTracing =
  <TArgs extends unknown[], TReturn>(
    _spanName: string,
    fn: (...args: TArgs) => TReturn,
  ): ((...args: TArgs) => TReturn) =>
  (...args: TArgs): TReturn =>
    fn(...args);

export { LSP_SPAN_NAMES } from './spanNames';
