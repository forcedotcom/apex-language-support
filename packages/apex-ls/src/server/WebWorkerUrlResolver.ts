/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

/**
 * Default placeholder base used when neither the parent bundle origin nor a
 * client-injected worker URL is usable. It is a syntactically valid absolute
 * URL so `new URL(relative, base)` never throws.
 */
export const PLACEHOLDER_WORKER_BASE = 'file:///server.web.js';

/** Name of the web worker entry script bundled alongside the server. */
export const WEB_WORKER_SCRIPT = 'worker.platform.web.js';

export interface ResolveWebWorkerUrlInput {
  /**
   * `globalThis.location?.href` of the parent server bundle. Used as the base
   * for same-origin worker resolution when it is a usable base.
   */
  readonly locationHref?: unknown;
  /**
   * Absolute worker URL injected by the client (VS Code Web passes the
   * extension-relative URI). Preferred over the parent bundle's virtual URL.
   */
  readonly injectedWorkerUrl?: string;
  /** Worker script file name. Defaults to {@link WEB_WORKER_SCRIPT}. */
  readonly fileName?: string;
}

/**
 * Resolve the absolute URL of the web worker entry script.
 *
 * Resolution order:
 *  1. The client-injected absolute worker URL. VS Code Web's parent server
 *     bundle can be a virtual workbench URL, which does not resolve to the
 *     extension asset even when it is syntactically usable.
 *  2. `locationHref` as a fallback base, except `blob:`/empty/non-string URLs.
 *  3. A `file://` placeholder base — always a valid base, so this function
 *     never throws.
 *
 * This is the pure core of the browser branch of
 * `LCSAdapter.startWorkerTopologyIfEnabled`, extracted so the blob-URL
 * regression can be unit-tested without standing up an Effect pipeline.
 */
export function resolveWebWorkerUrl(input: ResolveWebWorkerUrlInput): string {
  const fileName = input.fileName ?? WEB_WORKER_SCRIPT;
  const build = (base: string) => new URL(`./${fileName}`, base).href;

  // The injected extension URI is the authoritative worker asset. The server
  // bundle's location can be a VS Code Web virtual origin whose path resolves
  // to the workbench instead of the extension asset, even when it is not a
  // blob URL. Prefer the client-provided URI whenever it is available.
  if (input.injectedWorkerUrl) return input.injectedWorkerUrl;

  const href = input.locationHref;
  if (
    typeof href === 'string' &&
    href.length > 0 &&
    !href.startsWith('blob:')
  ) {
    return build(href);
  }

  return build(PLACEHOLDER_WORKER_BASE);
}
