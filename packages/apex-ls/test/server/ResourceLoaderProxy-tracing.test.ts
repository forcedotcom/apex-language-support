/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import type { Mock } from 'vitest';
import { vi } from 'vitest';
import { Effect } from 'effect';
import { ResourceLoaderProxy } from '../../src/server/ResourceLoaderProxy';
import type { LoggerInterface } from '@salesforce/apex-lsp-shared';

const traceContext = '00-0123456789abcdef0123456789abcdef-0123456789abcdef-01';

vi.mock('../../src/server/traceContextInjection', () => ({
  injectTraceContextFromOtelSpan: vi.fn((payload: Record<string, unknown>) => ({
    ...payload,
    traceContext: '00-0123456789abcdef0123456789abcdef-0123456789abcdef-01',
  })),
}));

vi.mock('@salesforce/apex-lsp-shared', async () => {
  const actual = await vi.importActual('@salesforce/apex-lsp-shared');
  return {
    ...actual,
    runWithSpan: vi.fn((_name: string, fn: () => Promise<unknown>) => fn()),
  };
});

describe('ResourceLoaderProxy tracing', () => {
  it('forwards the active assistance span to the resource-loader worker', async () => {
    const messages: Array<Record<string, unknown>> = [];
    const worker = {
      ResourceLoaderGetFile: (message: Record<string, unknown>) => {
        messages.push(message);
        return Effect.succeed({ found: false });
      },
    } as any;
    const logger = {
      debug: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
      log: vi.fn(),
      alwaysLog: vi.fn(),
    } as unknown as LoggerInterface;
    const proxy = new ResourceLoaderProxy(worker, logger);

    await proxy.getFile('System/String.cls');

    expect(messages).toHaveLength(1);
    expect(messages[0].traceContext).toBe(traceContext);
  });

  it('records caller-side cache waits for both misses and hits', async () => {
    const worker = {
      ResourceLoaderResolveClass: vi.fn(() => Effect.succeed({ found: false })),
    } as any;
    const logger = {
      debug: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
      log: vi.fn(),
      alwaysLog: vi.fn(),
    } as unknown as LoggerInterface;
    const proxy = new ResourceLoaderProxy(worker, logger);

    await proxy.resolveStandardClassFqn('System.String');
    await proxy.resolveStandardClassFqn('System.String');

    const { runWithSpan } =
      (await import('@salesforce/apex-lsp-shared')) as unknown as {
        runWithSpan: Mock;
      };
    const calls = runWithSpan.mock.calls.filter(
      ([name]) => name === 'resourceLoader.proxy.resolveClass',
    );
    expect(calls).toHaveLength(2);
    expect(calls[0][2]['resource.cache_hit']).toBe(false);
    expect(calls[1][2]['resource.cache_hit']).toBe(true);
    expect(worker.ResourceLoaderResolveClass).toHaveBeenCalledTimes(1);
  });
});
