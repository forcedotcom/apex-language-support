/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { vi } from 'vitest';
import { Effect } from 'effect';
import {
  enableConsoleLogging,
  getLogger,
  LSPConfigurationManager,
  setLogLevel,
} from '@salesforce/apex-lsp-shared';
import {
  awaitWorkspaceLoadSettled,
  beginWorkspaceIngestion,
  endWorkspaceIngestion,
  ensureWorkspaceLoaded,
  hasWorkspaceLoadFailed,
  isWorkspaceIngestionPending,
  isWorkspaceLoading,
  LocalWorkspaceLoadCoordinator,
  onWorkspaceLoadComplete,
  onWorkspaceLoadFailed,
  recordWorkspaceIngestionFailed,
  RemoteWorkspaceLoadCoordinator,
  reset as resetWorkspaceLoadState,
  workspaceIncompleteReasons,
} from '../../src/services/WorkspaceLoadCoordinator';

// The load-state Refs (isLoadedRef / isLoadingRef) are module-level
// singletons shared by every coordinator instance — by design, since the
// coordinator process owns one true workspace-load lifecycle. Neither
// coordinator clears isLoadingRef once set (the worker keeps it latched
// until a coordinator load-complete broadcast, a follow-up story), so each
// test must reset() to start from a known unloaded state; otherwise the
// "already loading" guard from a prior test would leak across cases.
describe('LocalWorkspaceLoadCoordinator', () => {
  beforeEach(() => {
    resetWorkspaceLoadState();
    enableConsoleLogging();
    setLogLevel('error');
  });

  afterEach(() => {
    // Restore logger state to prevent leaking into other tests
    setLogLevel('error');
  });

  it('sends apex/requestWorkspaceLoad notification on first call', async () => {
    const sendNotification = vi.fn();
    const connection = { sendNotification } as any;
    const coord = new LocalWorkspaceLoadCoordinator(connection, getLogger());

    await Effect.runPromise(coord.ensureLoaded('token-1'));

    expect(sendNotification).toHaveBeenCalledTimes(1);
    expect(sendNotification).toHaveBeenCalledWith('apex/requestWorkspaceLoad', {
      workDoneToken: 'token-1',
    });
  });

  it('skips notification when already loading', async () => {
    const sendNotification = vi.fn();
    const connection = { sendNotification } as any;
    const coord = new LocalWorkspaceLoadCoordinator(connection, getLogger());

    await Effect.runPromise(coord.ensureLoaded());
    await Effect.runPromise(coord.ensureLoaded());

    expect(sendNotification).toHaveBeenCalledTimes(1);
  });
});

describe('RemoteWorkspaceLoadCoordinator', () => {
  beforeEach(() => {
    resetWorkspaceLoadState();
    enableConsoleLogging();
    setLogLevel('error');
  });

  afterEach(() => {
    // Restore logger state to prevent leaking into other tests
    setLogLevel('error');
  });

  it('forwards to coordinator:EnsureWorkspaceLoaded over the assistance proxy', async () => {
    const proxy = vi.fn().mockResolvedValue(undefined);
    const coord = new RemoteWorkspaceLoadCoordinator(proxy, getLogger());

    await Effect.runPromise(coord.ensureLoaded(42));

    expect(proxy).toHaveBeenCalledWith(
      'coordinator:EnsureWorkspaceLoaded',
      { workDoneToken: 42 },
      true,
    );
  });

  it('skips the assistance round-trip on subsequent calls while loading', async () => {
    // Simulates the hot-path on a worker: many references requests come in
    // before the coordinator finishes loading. Only the first should hit
    // the assistance bus; the rest read worker-local state and no-op.
    const proxy = vi.fn().mockResolvedValue(undefined);
    const coord = new RemoteWorkspaceLoadCoordinator(proxy, getLogger());

    await Effect.runPromise(coord.ensureLoaded());
    await Effect.runPromise(coord.ensureLoaded());
    await Effect.runPromise(coord.ensureLoaded());

    expect(proxy).toHaveBeenCalledTimes(1);
  });

  it('swallows proxy failures so the worker can continue with partial results', async () => {
    const proxy = vi
      .fn()
      .mockRejectedValue(new Error('coordinator unreachable'));
    const coord = new RemoteWorkspaceLoadCoordinator(proxy, getLogger());

    await expect(
      Effect.runPromise(coord.ensureLoaded()),
    ).resolves.toBeUndefined();
    expect(proxy).toHaveBeenCalledTimes(1);
  });
});

describe('LocalWorkspaceLoadCoordinator — capability gating', () => {
  beforeEach(() => {
    enableConsoleLogging();
    setLogLevel('error');
    resetWorkspaceLoadState();
    LSPConfigurationManager.resetInstance();
  });

  afterEach(() => {
    LSPConfigurationManager.resetInstance();
  });

  it('sends when clientCapabilities is undefined (legacy — default-allow)', async () => {
    // Ensure LSPConfigurationManager exists but has no client caps
    LSPConfigurationManager.getInstance();
    expect(
      LSPConfigurationManager.getInstance().getClientCapabilities(),
    ).toBeUndefined();

    const sendNotification = vi.fn();
    const connection = { sendNotification } as any;
    const coord = new LocalWorkspaceLoadCoordinator(connection, getLogger());

    await Effect.runPromise(coord.ensureLoaded('tok'));

    expect(sendNotification).toHaveBeenCalledWith(
      'apex/requestWorkspaceLoad',
      expect.objectContaining({ workDoneToken: 'tok' }),
    );
  });

  it('sends when client advertises requestWorkspaceLoadProvider', async () => {
    const cm = LSPConfigurationManager.getInstance();
    cm.setClientCapabilities({
      experimental: { requestWorkspaceLoadProvider: { enabled: true } },
    } as any);

    const sendNotification = vi.fn();
    const connection = { sendNotification } as any;
    const coord = new LocalWorkspaceLoadCoordinator(connection, getLogger());

    await Effect.runPromise(coord.ensureLoaded());

    expect(sendNotification).toHaveBeenCalledWith(
      'apex/requestWorkspaceLoad',
      expect.any(Object),
    );
  });

  it('suppresses when caps present but key absent', async () => {
    const cm = LSPConfigurationManager.getInstance();
    cm.setClientCapabilities({
      experimental: {},
    } as any);

    const sendNotification = vi.fn();
    const connection = { sendNotification } as any;
    const coord = new LocalWorkspaceLoadCoordinator(connection, getLogger());

    await Effect.runPromise(coord.ensureLoaded());

    expect(sendNotification).not.toHaveBeenCalled();
  });
});

describe('awaitWorkspaceLoadSettled', () => {
  const connection = { sendNotification: vi.fn() } as any;

  beforeEach(() => {
    resetWorkspaceLoadState();
    setLogLevel('error');
  });

  it('settles immediately when no load is in flight', async () => {
    await expect(
      Effect.runPromise(awaitWorkspaceLoadSettled(1000)),
    ).resolves.toBe('settled');
  });

  it('waits for the load-complete notification, not just the trigger', async () => {
    const coord = new LocalWorkspaceLoadCoordinator(connection, getLogger());
    await Effect.runPromise(coord.ensureLoaded());

    const waiting = Effect.runPromise(awaitWorkspaceLoadSettled(5000));
    let done = false;
    void waiting.then(() => {
      done = true;
    });
    await new Promise((r) => setTimeout(r, 150));
    expect(done).toBe(false);

    await Effect.runPromise(
      onWorkspaceLoadComplete({ success: true }, getLogger()),
    );
    await expect(waiting).resolves.toBe('settled');
  });

  it('times out when the load never completes, then skips later waits', async () => {
    const coord = new LocalWorkspaceLoadCoordinator(connection, getLogger());
    await Effect.runPromise(coord.ensureLoaded());

    await expect(
      Effect.runPromise(awaitWorkspaceLoadSettled(100)),
    ).resolves.toBe('timeout');
    await expect(
      Effect.runPromise(awaitWorkspaceLoadSettled(100)),
    ).resolves.toBe('skipped');
  });

  // The client reports the load complete once batch processing is scheduled;
  // the data owner only holds the files when server-side ingestion finishes.
  it('keeps waiting after load-complete until server-side ingestion ends', async () => {
    const coord = new LocalWorkspaceLoadCoordinator(connection, getLogger());
    await Effect.runPromise(coord.ensureLoaded());
    beginWorkspaceIngestion();
    await Effect.runPromise(
      onWorkspaceLoadComplete({ success: true }, getLogger()),
    );

    const waiting = Effect.runPromise(awaitWorkspaceLoadSettled(5000));
    let done = false;
    void waiting.then(() => {
      done = true;
    });
    await new Promise((r) => setTimeout(r, 150));
    expect(done).toBe(false);

    endWorkspaceIngestion();
    await expect(waiting).resolves.toBe('settled');
  });

  it('waits for every overlapping ingestion session', async () => {
    beginWorkspaceIngestion();
    beginWorkspaceIngestion();
    endWorkspaceIngestion();
    expect(isWorkspaceIngestionPending()).toBe(true);
    await expect(
      Effect.runPromise(awaitWorkspaceLoadSettled(100)),
    ).resolves.toBe('timeout');

    endWorkspaceIngestion();
    expect(isWorkspaceIngestionPending()).toBe(false);
    // The finished ingestion clears the timeout latch.
    await expect(
      Effect.runPromise(awaitWorkspaceLoadSettled(100)),
    ).resolves.toBe('settled');
  });

  it('never lets an unmatched end make the pending count negative', async () => {
    endWorkspaceIngestion();
    beginWorkspaceIngestion();
    expect(isWorkspaceIngestionPending()).toBe(true);
    endWorkspaceIngestion();
    expect(isWorkspaceIngestionPending()).toBe(false);
  });

  it('reset clears pending ingestion', () => {
    beginWorkspaceIngestion();
    resetWorkspaceLoadState();
    expect(isWorkspaceIngestionPending()).toBe(false);
  });
});

describe('ensureWorkspaceLoaded outcomes and wait state machine', () => {
  const logger = () => getLogger();
  const suppressCaps = () =>
    LSPConfigurationManager.getInstance().setClientCapabilities({
      experimental: {},
    } as any);
  const run = <A>(e: Effect.Effect<A>) => Effect.runPromise(e);

  beforeEach(() => {
    resetWorkspaceLoadState();
    LSPConfigurationManager.getInstance().setClientCapabilities(
      undefined as any,
    );
    setLogLevel('error');
  });

  it('reports requested and marks the load in flight before sending', async () => {
    let loadingAtSend: boolean | undefined;
    const sendNotification = vi.fn(() => {
      loadingAtSend = isWorkspaceLoading();
    });
    const outcome = await run(
      ensureWorkspaceLoaded({ sendNotification } as any, logger()),
    );
    expect(outcome).toBe('requested');
    expect(loadingAtSend).toBe(true);
    expect(isWorkspaceLoading()).toBe(true);
  });

  it('reports suppressed, leaves no load in flight, and waits settle at once', async () => {
    suppressCaps();
    const sendNotification = vi.fn();
    const outcome = await run(
      ensureWorkspaceLoaded({ sendNotification } as any, logger()),
    );
    expect(outcome).toBe('suppressed');
    expect(sendNotification).not.toHaveBeenCalled();
    expect(isWorkspaceLoading()).toBe(false);
    const start = Date.now();
    await expect(run(awaitWorkspaceLoadSettled(5000))).resolves.toBe('settled');
    expect(Date.now() - start).toBeLessThan(50);
  });

  it('rolls back on send failure, restores failed, and retries next time', async () => {
    await run(onWorkspaceLoadFailed({ success: false, error: 'x' }, logger()));
    expect(hasWorkspaceLoadFailed()).toBe(true);
    const sendNotification = vi
      .fn()
      .mockImplementationOnce(() => {
        throw new Error('boom');
      })
      .mockImplementation(() => undefined);
    const connection = { sendNotification } as any;

    await expect(
      run(ensureWorkspaceLoaded(connection, logger())),
    ).resolves.toBe('send-failed');
    expect(isWorkspaceLoading()).toBe(false);
    expect(hasWorkspaceLoadFailed()).toBe(true);

    await expect(
      run(ensureWorkspaceLoaded(connection, logger())),
    ).resolves.toBe('requested');
    expect(sendNotification).toHaveBeenCalledTimes(2);
    expect(hasWorkspaceLoadFailed()).toBe(false);
  });

  it('does not send a second notification while in flight', async () => {
    const sendNotification = vi.fn();
    const connection = { sendNotification } as any;
    await run(ensureWorkspaceLoaded(connection, logger()));
    await expect(
      run(ensureWorkspaceLoaded(connection, logger())),
    ).resolves.toBe('in-flight');
    expect(sendNotification).toHaveBeenCalledTimes(1);
  });

  it('reports already-loaded without sending', async () => {
    await run(onWorkspaceLoadComplete({ success: true }, logger()));
    const sendNotification = vi.fn();
    await expect(
      run(ensureWorkspaceLoaded({ sendNotification } as any, logger())),
    ).resolves.toBe('already-loaded');
    expect(sendNotification).not.toHaveBeenCalled();
  });

  it('timeout -> skipped -> failed load -> new request waits again', async () => {
    const connection = { sendNotification: vi.fn() } as any;
    await run(ensureWorkspaceLoaded(connection, logger()));
    await expect(run(awaitWorkspaceLoadSettled(60))).resolves.toBe('timeout');
    await expect(run(awaitWorkspaceLoadSettled(60))).resolves.toBe('skipped');

    await run(onWorkspaceLoadComplete({ success: false }, logger()));
    await expect(
      run(ensureWorkspaceLoaded(connection, logger())),
    ).resolves.toBe('requested');
    await expect(run(awaitWorkspaceLoadSettled(60))).resolves.toBe('timeout');
  });

  it('timeout -> onWorkspaceLoadFailed clears the latch so the next wait waits', async () => {
    const connection = { sendNotification: vi.fn() } as any;
    await run(ensureWorkspaceLoaded(connection, logger()));
    await expect(run(awaitWorkspaceLoadSettled(60))).resolves.toBe('timeout');
    await run(onWorkspaceLoadFailed({ success: false }, logger()));
    await run(ensureWorkspaceLoaded(connection, logger()));

    const waiting = run(awaitWorkspaceLoadSettled(5000));
    let done = false;
    void waiting.then(() => {
      done = true;
    });
    await new Promise((r) => setTimeout(r, 120));
    expect(done).toBe(false);
    await run(onWorkspaceLoadComplete({ success: true }, logger()));
    await expect(waiting).resolves.toBe('settled');
  });

  it('timeout -> successful completion -> wait settles', async () => {
    const connection = { sendNotification: vi.fn() } as any;
    await run(ensureWorkspaceLoaded(connection, logger()));
    await expect(run(awaitWorkspaceLoadSettled(60))).resolves.toBe('timeout');
    await run(onWorkspaceLoadComplete({ success: true }, logger()));
    await expect(run(awaitWorkspaceLoadSettled(60))).resolves.toBe('settled');
  });
});

describe('workspaceIncompleteReasons', () => {
  const logger = () => getLogger();

  beforeEach(() => {
    resetWorkspaceLoadState();
    enableConsoleLogging();
    setLogLevel('error');
  });

  afterEach(() => {
    resetWorkspaceLoadState();
  });

  it('reports not-loaded before any load was requested', () => {
    expect(workspaceIncompleteReasons('not-needed')).toEqual(['not-loaded']);
  });

  it('reports load-in-flight while a load runs', async () => {
    await Effect.runPromise(
      ensureWorkspaceLoaded({ sendNotification: vi.fn() } as any, logger()),
    );
    expect(workspaceIncompleteReasons('settled')).toEqual(['load-in-flight']);
  });

  it('reports load-failed after a failed load', async () => {
    await Effect.runPromise(
      onWorkspaceLoadFailed({ success: false, error: 'boom' }, logger()),
    );
    expect(workspaceIncompleteReasons('not-needed')).toEqual(['load-failed']);
  });

  it('reports ingestion-pending while a batch session runs', async () => {
    await Effect.runPromise(
      onWorkspaceLoadComplete({ success: true }, logger()),
    );
    beginWorkspaceIngestion();
    expect(workspaceIncompleteReasons('not-needed')).toEqual([
      'ingestion-pending',
    ]);
    endWorkspaceIngestion();
    expect(workspaceIncompleteReasons('not-needed')).toEqual([]);
  });

  it('reports ingestion-failed after a failed session until the next begins', async () => {
    await Effect.runPromise(
      onWorkspaceLoadComplete({ success: true }, logger()),
    );
    beginWorkspaceIngestion();
    recordWorkspaceIngestionFailed();
    endWorkspaceIngestion();
    expect(workspaceIncompleteReasons('settled')).toEqual(['ingestion-failed']);

    beginWorkspaceIngestion();
    expect(workspaceIncompleteReasons('settled')).toEqual([
      'ingestion-pending',
    ]);
    endWorkspaceIngestion();
    expect(workspaceIncompleteReasons('settled')).toEqual([]);
  });

  it('clears ingestion-failed on reset', () => {
    recordWorkspaceIngestionFailed();
    expect(workspaceIncompleteReasons('settled')).toContain('ingestion-failed');
    resetWorkspaceLoadState();
    expect(workspaceIncompleteReasons('settled')).not.toContain(
      'ingestion-failed',
    );
  });

  it.each([
    ['timeout', 'wait-timeout'],
    ['skipped', 'wait-skipped'],
    ['cancelled', 'wait-cancelled'],
  ] as const)('reports %s as %s', async (wait, reason) => {
    await Effect.runPromise(
      onWorkspaceLoadComplete({ success: true }, logger()),
    );
    expect(workspaceIncompleteReasons(wait)).toEqual([reason]);
  });

  it('is empty once a load completed and nothing is pending', async () => {
    await Effect.runPromise(
      onWorkspaceLoadComplete({ success: true }, logger()),
    );
    expect(workspaceIncompleteReasons('settled')).toEqual([]);
    expect(workspaceIncompleteReasons('not-needed')).toEqual([]);
  });
});
