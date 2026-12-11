/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { vi } from 'vitest';
import { makeBrowserWorkerLayerFactory } from '../../src/server/WorkerCoordinator';

describe('browser worker layer factory', () => {
  const workerUrl = 'https://example.test/dist/worker.platform.web.js';
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('checks the worker bundle before exposing role-specific layers', async () => {
    globalThis.fetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      text: async () => '/* worker */',
    }) as typeof fetch;

    const factory = await makeBrowserWorkerLayerFactory(workerUrl, {
      compilationPoolSize: 3,
      compilationConcurrency: 2,
    });

    expect(globalThis.fetch).toHaveBeenNthCalledWith(1, workerUrl);
    expect(factory('dataOwner')).toBeDefined();
    expect(factory('lspRequest')).toBeDefined();
  });

  it('does not create a blob worker URL', async () => {
    globalThis.fetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      text: async () => '/* worker */',
    }) as typeof fetch;
    const createObjectUrl = vi.spyOn(URL, 'createObjectURL');
    const factory = await makeBrowserWorkerLayerFactory(workerUrl, {
      compilationPoolSize: 1,
      compilationConcurrency: 1,
    });

    expect(factory('lspRequest')).toBeDefined();
    expect(createObjectUrl).not.toHaveBeenCalled();
  });

  it('fails topology preparation when the common bundle is unavailable', async () => {
    globalThis.fetch = vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 404,
      statusText: 'Not Found',
    }) as typeof fetch;

    await expect(
      makeBrowserWorkerLayerFactory(workerUrl, {
        compilationPoolSize: 1,
        compilationConcurrency: 1,
      }),
    ).rejects.toThrow('Unable to load browser worker bundle');
  });
});
