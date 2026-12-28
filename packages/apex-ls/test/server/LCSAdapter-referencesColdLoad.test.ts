/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { Effect } from 'effect';
import { vi } from 'vitest';

vi.mock('@salesforce/apex-lsp-shared', async () => {
  const actual = await vi.importActual('@salesforce/apex-lsp-shared');
  return {
    ...actual,
    LSPConfigurationManager: { getInstance: vi.fn() },
  };
});

const { submitReferencesRequest } = vi.hoisted(() => ({
  submitReferencesRequest: vi.fn(),
}));

vi.mock('@salesforce/apex-lsp-compliant-services', async () => {
  const actual = await vi.importActual(
    '@salesforce/apex-lsp-compliant-services',
  );
  return {
    ...actual,
    LSPQueueManager: {
      getInstance: () => ({ submitReferencesRequest }),
    },
  };
});

import { LCSAdapter } from '../../src/server/LCSAdapter';
import { LSPConfigurationManager } from '@salesforce/apex-lsp-shared';
import {
  beginWorkspaceIngestion,
  endWorkspaceIngestion,
  onWorkspaceLoadComplete,
  onWorkspaceLoadFailed,
  reset as resetWorkspaceLoadState,
} from '@salesforce/apex-lsp-compliant-services';

const makeConnection = () => {
  const cache = new Map<string, any>();
  return new Proxy(
    {},
    {
      get(_t, prop: string) {
        if (!cache.has(prop)) cache.set(prop, vi.fn());
        return cache.get(prop);
      },
    },
  ) as any;
};

const params = {
  textDocument: { uri: 'file:///w/Target.cls' },
  position: { line: 1, character: 1 },
  context: { includeDeclaration: true },
};
const token = {
  isCancellationRequested: false,
  onCancellationRequested: vi.fn((_cb: () => void) => ({ dispose: vi.fn() })),
};

const spanRuns = vi.hoisted(() => ({ calls: [] as Array<[string, any]> }));

const registerReferencesHandler = (
  opts: {
    waitMs?: number;
    sendNotification?: () => void;
    suppress?: boolean;
  } = {},
) => {
  const connection = makeConnection();
  if (opts.sendNotification) {
    connection.sendNotification.mockImplementation(opts.sendNotification);
  }
  (LSPConfigurationManager.getInstance as any).mockReturnValue({
    shouldSuppressDefaultAllow: vi.fn().mockReturnValue(opts.suppress ?? false),
    getCapabilities: vi.fn().mockReturnValue({ referencesProvider: true }),
    getSettings: vi.fn().mockReturnValue({ apex: {} }),
    getCapabilitiesManager: vi
      .fn()
      .mockReturnValue({ getMode: vi.fn().mockReturnValue('production') }),
    getExtendedServerCapabilities: vi.fn().mockReturnValue({}),
  });
  const logger = {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    log: vi.fn(),
    alwaysLog: vi.fn(),
  };
  // @ts-expect-error - private constructor, protocol handler registration only
  const adapter = new LCSAdapter({ connection, logger });
  (adapter as any).runWithSpanAndRecord = vi.fn(
    (name: string, fn: () => Promise<unknown>, attrs?: unknown) => {
      spanRuns.calls.push([name, attrs]);
      return fn();
    },
  );
  if (opts.waitMs !== undefined) {
    (adapter as any).referencesWorkspaceLoadWaitMs = opts.waitMs;
  }
  (adapter as any).setupProtocolHandlers();
  return connection.onReferences.mock.calls[0][0] as (
    p: typeof params,
    t: typeof token,
  ) => Promise<unknown>;
};

describe('LCSAdapter references on a cold workspace', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    spanRuns.calls.length = 0;
    resetWorkspaceLoadState();
    submitReferencesRequest.mockResolvedValue([]);
  });

  it('holds the first request until the triggered load completes', async () => {
    const handler = registerReferencesHandler();

    const pending = handler(params, token);
    await new Promise((r) => setTimeout(r, 200));
    expect(submitReferencesRequest).not.toHaveBeenCalled();

    await Effect.runPromise(
      onWorkspaceLoadComplete({ success: true }, console as any),
    );
    await pending;
    expect(submitReferencesRequest).toHaveBeenCalledTimes(1);
  });

  // The client sends load-complete once batch processing is scheduled; the
  // data owner holds the files only when server-side ingestion ends. Answering
  // in between returned just the declaration on the first web request.
  it('holds the first request until server-side ingestion ends', async () => {
    const handler = registerReferencesHandler();

    const pending = handler(params, token);
    beginWorkspaceIngestion();
    await Effect.runPromise(
      onWorkspaceLoadComplete({ success: true }, console as any),
    );
    await new Promise((r) => setTimeout(r, 200));
    expect(submitReferencesRequest).not.toHaveBeenCalled();

    endWorkspaceIngestion();
    await pending;
    expect(submitReferencesRequest).toHaveBeenCalledTimes(1);
  });

  it('waits for ingestion still running after the load was reported complete', async () => {
    const handler = registerReferencesHandler();
    await Effect.runPromise(
      onWorkspaceLoadComplete({ success: true }, console as any),
    );
    beginWorkspaceIngestion();

    const pending = handler(params, token);
    await new Promise((r) => setTimeout(r, 200));
    expect(submitReferencesRequest).not.toHaveBeenCalled();

    endWorkspaceIngestion();
    await pending;
    expect(submitReferencesRequest).toHaveBeenCalledTimes(1);
  });

  it('does not wait when the workspace is already loaded', async () => {
    const handler = registerReferencesHandler();
    await Effect.runPromise(
      onWorkspaceLoadComplete({ success: true }, console as any),
    );

    await handler(params, token);
    expect(submitReferencesRequest).toHaveBeenCalledTimes(1);
  });

  it('does not wait when the client suppresses the load request', async () => {
    const handler = registerReferencesHandler({ suppress: true });
    const start = Date.now();
    await handler(params, token);
    expect(Date.now() - start).toBeLessThan(500);
    expect(submitReferencesRequest).toHaveBeenCalledTimes(1);
  });

  it('does not wait when sending the load request throws', async () => {
    const handler = registerReferencesHandler({
      sendNotification: () => {
        throw new Error('send failed');
      },
    });
    const start = Date.now();
    await handler(params, token);
    expect(Date.now() - start).toBeLessThan(500);
    expect(submitReferencesRequest).toHaveBeenCalledTimes(1);
  });

  it('skips the wait on a second request after a timeout', async () => {
    const handler = registerReferencesHandler({ waitMs: 100 });
    await handler(params, token);
    expect(submitReferencesRequest).toHaveBeenCalledTimes(1);

    const start = Date.now();
    await handler(params, token);
    expect(Date.now() - start).toBeLessThan(90);
    expect(submitReferencesRequest).toHaveBeenCalledTimes(2);
  });

  it('proceeds immediately when the request is cancelled while waiting', async () => {
    let cancel: (() => void) | undefined;
    const cancellableToken = {
      isCancellationRequested: false,
      onCancellationRequested: vi.fn((cb: () => void) => {
        cancel = cb;
        return { dispose: vi.fn() };
      }),
    };
    const handler = registerReferencesHandler();
    const pending = handler(params, cancellableToken);
    await new Promise((r) => setTimeout(r, 100));
    expect(submitReferencesRequest).not.toHaveBeenCalled();
    cancel?.();
    await pending;
    expect(submitReferencesRequest).toHaveBeenCalledTimes(1);
  });

  describe('coordinator incompleteness snapshot', () => {
    const submittedReasons = () =>
      submitReferencesRequest.mock.calls[0][0].workspaceIncompleteReasons;
    const spanReasons = () =>
      spanRuns.calls[0][1]['references.workspace_incomplete_reasons'];

    it('carries wait-timeout and load-in-flight when the wait budget elapses', async () => {
      const handler = registerReferencesHandler({ waitMs: 100 });
      await handler(params, token);
      expect(submittedReasons()).toEqual(['load-in-flight', 'wait-timeout']);
      expect(spanReasons()).toBe('load-in-flight,wait-timeout');
    });

    it('carries wait-skipped on a second request after a timeout', async () => {
      const handler = registerReferencesHandler({ waitMs: 100 });
      await handler(params, token);
      await handler(params, token);
      expect(
        submitReferencesRequest.mock.calls[1][0].workspaceIncompleteReasons,
      ).toEqual(['load-in-flight', 'wait-skipped']);
    });

    it('carries load-failed when the load fails while the request waits', async () => {
      const handler = registerReferencesHandler();
      const pending = handler(params, token);
      await new Promise((r) => setTimeout(r, 100));
      await Effect.runPromise(
        onWorkspaceLoadFailed(
          { success: false, error: 'boom' },
          console as any,
        ),
      );
      await pending;
      expect(submittedReasons()).toEqual(['load-failed']);
      expect(spanReasons()).toBe('load-failed');
    });

    it('carries ingestion-pending when ingestion outlasts the wait', async () => {
      const handler = registerReferencesHandler({ waitMs: 100 });
      await Effect.runPromise(
        onWorkspaceLoadComplete({ success: true }, console as any),
      );
      beginWorkspaceIngestion();
      try {
        await handler(params, token);
        expect(submittedReasons()).toEqual([
          'ingestion-pending',
          'wait-timeout',
        ]);
      } finally {
        endWorkspaceIngestion();
      }
    });

    it('carries wait-cancelled when the request is cancelled while waiting', async () => {
      let cancel: (() => void) | undefined;
      const cancellableToken = {
        isCancellationRequested: false,
        onCancellationRequested: vi.fn((cb: () => void) => {
          cancel = cb;
          return { dispose: vi.fn() };
        }),
      };
      const handler = registerReferencesHandler();
      const pending = handler(params, cancellableToken);
      await new Promise((r) => setTimeout(r, 100));
      cancel?.();
      await pending;
      expect(submittedReasons()).toEqual(['load-in-flight', 'wait-cancelled']);
    });

    it('carries not-loaded when the client never loads the workspace', async () => {
      const handler = registerReferencesHandler({ suppress: true });
      await handler(params, token);
      expect(submittedReasons()).toEqual(['not-loaded']);
    });

    it('is empty once the load completed successfully', async () => {
      const handler = registerReferencesHandler();
      const pending = handler(params, token);
      await new Promise((r) => setTimeout(r, 100));
      await Effect.runPromise(
        onWorkspaceLoadComplete({ success: true }, console as any),
      );
      await pending;
      expect(submittedReasons()).toEqual([]);
      expect(spanReasons()).toBe('none');
    });

    it('is empty when the workspace was already loaded', async () => {
      const handler = registerReferencesHandler();
      await Effect.runPromise(
        onWorkspaceLoadComplete({ success: true }, console as any),
      );
      await handler(params, token);
      expect(submittedReasons()).toEqual([]);
    });
  });
});
