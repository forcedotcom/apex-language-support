/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { Connection, ProgressToken } from 'vscode-languageserver';
import {
  LoggerInterface,
  LSPConfigurationManager,
  RequestWorkspaceLoadParams,
  WorkspaceLoadCompleteParams,
  WorkspaceLoadReason,
  type WorkspaceIncompleteReason,
} from '@salesforce/apex-lsp-shared';
import { Effect, Option, Ref } from 'effect';

/**
 * The slice of {@link Connection} that the workspace-load notification path
 * actually uses. Declared explicitly so callers holding only a partial
 * connection (e.g. the coordinator assistance handler) can pass it without
 * an unchecked widening cast.
 */
export type WorkspaceLoadConnection = Pick<Connection, 'sendNotification'>;

/**
 * Workspace load coordinator — abstracts how a service triggers the
 * workspace-load notification. Has two implementations:
 *
 *   - {@link LocalWorkspaceLoadCoordinator}: holds an LSP Connection and
 *     calls {@link ensureWorkspaceLoaded} directly. Used in the coordinator
 *     process where the Connection is available.
 *
 *   - {@link RemoteWorkspaceLoadCoordinator}: forwards to the coordinator
 *     over the assistance bus via `coordinator:EnsureWorkspaceLoaded`. Used
 *     in enrichment/data-owner workers, which have no LSP Connection.
 *
 * Services depending on this interface work in either context without
 * branching on the runtime topology.
 */
export interface IWorkspaceLoadCoordinator {
  /**
   * Trigger workspace load if not already loaded/loading. Returns a void
   * Effect to allow queueing alongside other work; the underlying load is
   * fire-and-forget at the LSP layer (the client responds via separate
   * notification).
   */
  ensureLoaded(token?: ProgressToken): Effect.Effect<void, never, never>;
}

/**
 * Result of the notification send step.
 * - `sent`: the notification was handed to the connection.
 * - `suppressed`: the client capabilities say it does not handle the request.
 * - `send-failed`: the connection threw while sending.
 */
export type WorkspaceLoadSendOutcome = 'sent' | 'suppressed' | 'send-failed';

/**
 * What {@link ensureWorkspaceLoaded} did.
 * - `already-loaded` / `in-flight`: no notification sent, state unchanged.
 * - `requested`: a load was requested; the client will answer with
 *   `workspaceLoadComplete` / `workspaceLoadFailed`.
 * - `suppressed` / `send-failed`: nothing reached the client, so no
 *   completion will ever arrive and the load state was rolled back.
 */
export type WorkspaceLoadTriggerOutcome =
  'already-loaded' | 'in-flight' | 'requested' | 'suppressed' | 'send-failed';

/**
 * Worker → coordinator assistance bus call. Structurally matches the
 * `requestCoordinatorAssistancePromise` exported by the worker platform;
 * the worker bootstrap supplies that function when constructing a
 * {@link RemoteWorkspaceLoadCoordinator}.
 */
export type AssistanceProxy = (
  method: string,
  params: unknown,
  blocking: boolean,
) => Promise<unknown>;

/**
 * Module-level Refs for tracking workspace load state.
 * Initialized once at module load time.
 */
const isLoadedRef = Effect.runSync(Ref.make(false));
const isLoadingRef = Effect.runSync(Ref.make(false));
const hasFailedRef = Effect.runSync(Ref.make(false));
/**
 * Set once a bounded wait timed out, so later requests do not wait again.
 * Cleared when a load finishes (complete or failed), on a new trigger, and
 * by {@link reset}.
 */
const waitTimedOutRef = Effect.runSync(Ref.make(false));

/**
 * Server-side batch-processing sessions still running. The client sends
 * `apex/workspaceLoadComplete` as soon as `apex/processWorkspaceBatches` is
 * acknowledged, but that handler only schedules the work: decode, data-owner
 * ingest, compilation and the deferred-reference drain run afterwards in the
 * background. Until they finish the data owner does not hold the new symbol
 * tables, so a workspace-wide read that only waits for `isLoading` would see
 * a partial graph.
 */
const pendingIngestionsRef = Effect.runSync(Ref.make(0));

/**
 * Set when a server-side batch-processing session failed (files may never
 * have reached the data owner) even though {@link endWorkspaceIngestion} still
 * ran. Cleared when the next session begins and by {@link reset}.
 */
const hasIngestionFailedRef = Effect.runSync(Ref.make(false));

/**
 * Send workspace load request notification to client (pure Effect)
 * Returns immediately (fire-and-forget notification)
 *
 * @param connection Connection for server-client communication
 * @param logger Logger for debug/error messages
 * @param workDoneToken Optional progress token from client
 * @returns Effect yielding whether the notification was sent
 */
function sendRequestWorkspaceLoadNotification(
  connection: WorkspaceLoadConnection,
  logger: LoggerInterface,
  workDoneToken?: ProgressToken,
  reason?: WorkspaceLoadReason,
): Effect.Effect<WorkspaceLoadSendOutcome, never, never> {
  return Effect.gen(function* () {
    const notificationStartTime = Date.now();
    const tokenStatus = workDoneToken ? 'present' : 'none';
    logger.debug(
      () =>
        `[WORKSPACE-LOAD] Sending request notification (workDoneToken: ${tokenStatus}, ` +
        `reason: ${reason ?? 'startup'}) at ${notificationStartTime}`,
    );

    // Default-allow: send unless client capabilities are present AND the
    // specific key is NOT advertised (legacy clients lacking caps still get it)
    try {
      const cm = LSPConfigurationManager.getInstance();
      if (cm.shouldSuppressDefaultAllow('requestWorkspaceLoadProvider')) {
        logger.debug(
          () =>
            '[WORKSPACE-LOAD] Suppressing apex/requestWorkspaceLoad' +
            ' — client did not advertise requestWorkspaceLoadProvider',
        );
        return 'suppressed' as const;
      }
    } catch (e) {
      // getInstance() creates instance if absent — this only fires if the
      // constructor throws (e.g., dependency initialization failure).
      // Proceed with default-allow so notification still reaches client.
      logger.debug(
        () =>
          `[WORKSPACE-LOAD] Capability check failed (proceeding with default-allow): ${e}`,
      );
    }

    // sendNotification is synchronous and returns void
    try {
      connection.sendNotification('apex/requestWorkspaceLoad', {
        workDoneToken,
        ...(reason ? { reason } : {}),
      } as RequestWorkspaceLoadParams);
    } catch (error) {
      logger.error(
        () => `[WORKSPACE-LOAD] Failed to send request notification: ${error}`,
      );
      return 'send-failed' as const;
    }

    const notificationDuration = Date.now() - notificationStartTime;
    logger.debug(
      () =>
        `[WORKSPACE-LOAD] Request notification sent in ${notificationDuration}ms`,
    );
    return 'sent' as const;
  });
}

/**
 * Handle workspace load complete notification from client
 * Updates server state based on notification
 *
 * @param params Notification parameters
 * @param logger Logger for debug/error messages
 * @returns Effect that updates state
 */
export function onWorkspaceLoadComplete(
  params: WorkspaceLoadCompleteParams,
  logger: LoggerInterface,
): Effect.Effect<void, never, never> {
  return Effect.gen(function* () {
    logger.debug(
      () =>
        `[WORKSPACE-LOAD] Received workspace load complete notification: ${JSON.stringify(params)}`,
    );

    // A finished load (either way) ends the lifecycle the latch belongs to.
    yield* Ref.set(waitTimedOutRef, false);
    if (params.success) {
      yield* Ref.set(isLoadedRef, true);
      yield* Ref.set(isLoadingRef, false);
      yield* Ref.set(hasFailedRef, false);
      logger.debug(
        () => '[WORKSPACE-LOAD] Workspace load completed successfully',
      );
    } else {
      yield* Ref.set(hasFailedRef, true);
      yield* Ref.set(isLoadingRef, false);
      yield* Ref.set(isLoadedRef, false);
      logger.error(
        () =>
          `[WORKSPACE-LOAD] Workspace load failed: ${params.error ?? 'Unknown error'}`,
      );
    }
  });
}

/**
 * Handle workspace load failed notification from client
 * Updates server state based on notification
 *
 * @param params Notification parameters
 * @param logger Logger for debug/error messages
 * @returns Effect that updates state
 */
export function onWorkspaceLoadFailed(
  params: WorkspaceLoadCompleteParams,
  logger: LoggerInterface,
): Effect.Effect<void, never, never> {
  return Effect.gen(function* () {
    logger.debug(
      () =>
        `[WORKSPACE-LOAD] Received workspace load failed notification: ${JSON.stringify(params)}`,
    );

    yield* Ref.set(waitTimedOutRef, false);
    yield* Ref.set(hasFailedRef, true);
    yield* Ref.set(isLoadingRef, false);
    yield* Ref.set(isLoadedRef, false);
    logger.error(
      () =>
        `[WORKSPACE-LOAD] Workspace load failed: ${params.error ?? 'Unknown error'}`,
    );
  });
}

/**
 * Ensure workspace is loaded (pure Effect, can be queued)
 * Checks local state, sends notification if needed
 * Returns Effect that can be queued for non-blocking operation
 * Use isWorkspaceLoaded(), isWorkspaceLoading(), hasWorkspaceLoadFailed() to check state
 *
 * @param connection Connection for server-client communication
 * @param logger Logger for debug/error messages
 * @param workDoneToken Optional progress token from client
 * @param reason Why the load was triggered; the client maps it to an
 *   action-tailored busy status message (defaults to 'startup' when omitted)
 * @returns Effect yielding what was done; resolves immediately
 *   (fire-and-forget notification)
 */
export function ensureWorkspaceLoaded(
  connection: WorkspaceLoadConnection,
  logger: LoggerInterface,
  workDoneToken?: ProgressToken,
  reason?: WorkspaceLoadReason,
): Effect.Effect<WorkspaceLoadTriggerOutcome, never, never> {
  return Effect.gen(function* () {
    if (yield* Ref.get(isLoadedRef)) {
      logger.debug(() => 'Workspace already loaded (from local state)');
      return 'already-loaded' as const;
    }

    if (yield* Ref.get(isLoadingRef)) {
      logger.debug(() => 'Workspace currently loading (from local state)');
      return 'in-flight' as const;
    }

    // Not loaded and not loading - request a load. State flips BEFORE the
    // send so a waiter that runs right after the trigger never observes
    // "not loading" for a load that is about to start.
    logger.debug(() => 'Requesting workspace load via notification');
    const previouslyFailed = yield* Ref.get(hasFailedRef);
    yield* Ref.set(isLoadingRef, true);
    yield* Ref.set(hasFailedRef, false);
    yield* Ref.set(waitTimedOutRef, false);

    const sent = yield* sendRequestWorkspaceLoadNotification(
      connection,
      logger,
      workDoneToken,
      reason,
    );
    if (sent === 'sent') return 'requested' as const;

    // Nothing reached the client, so no completion notification will ever
    // clear the latch. Roll back so waiters settle and the next trigger
    // retries.
    yield* Ref.set(isLoadingRef, false);
    yield* Ref.set(hasFailedRef, previouslyFailed);
    return sent;
  });
}

/**
 * Check if workspace is loaded
 *
 * @returns true if workspace is loaded, false otherwise
 */
export function isWorkspaceLoaded(): boolean {
  return Effect.runSync(Ref.get(isLoadedRef));
}

/**
 * Check if workspace load is currently in progress
 *
 * @returns true if load is in progress, false otherwise
 */
export function isWorkspaceLoading(): boolean {
  return Effect.runSync(Ref.get(isLoadingRef));
}

/**
 * Check if workspace load has failed
 *
 * @returns true if load has failed, false otherwise
 */
export function hasWorkspaceLoadFailed(): boolean {
  return Effect.runSync(Ref.get(hasFailedRef));
}

/**
 * Record that a server-side batch-processing session has been scheduled. Call
 * synchronously before `apex/processWorkspaceBatches` returns so the session
 * is visible before the client's `apex/workspaceLoadComplete` can arrive.
 */
export function beginWorkspaceIngestion(): void {
  Effect.runSync(Ref.set(hasIngestionFailedRef, false));
  Effect.runSync(Ref.update(pendingIngestionsRef, (n) => n + 1));
}

/**
 * Record that a batch-processing session failed. Call before
 * {@link endWorkspaceIngestion}; the failure stays visible to
 * {@link workspaceIncompleteReasons} until the next session begins.
 */
export function recordWorkspaceIngestionFailed(): void {
  Effect.runSync(Ref.set(hasIngestionFailedRef, true));
}

/**
 * Record that a batch-processing session finished (successfully or not).
 * Exactly one call per {@link beginWorkspaceIngestion}.
 */
export function endWorkspaceIngestion(): void {
  const remaining = Effect.runSync(
    Ref.updateAndGet(pendingIngestionsRef, (n) => Math.max(0, n - 1)),
  );
  // The lifecycle a timed-out wait belonged to is over once nothing is left
  // to ingest.
  if (remaining === 0) Effect.runSync(Ref.set(waitTimedOutRef, false));
}

/**
 * Check if a server-side batch-processing session is still running
 *
 * @returns true while ingested files may still be missing from the data owner
 */
export function isWorkspaceIngestionPending(): boolean {
  return Effect.runSync(Ref.get(pendingIngestionsRef)) > 0;
}

/**
 * Outcome of {@link awaitWorkspaceLoadSettled}.
 * - `settled`: the load finished (successfully or not) or none is in flight.
 * - `timeout`: the budget elapsed while a load was still in flight.
 * - `skipped`: a previous wait in this load lifecycle already timed out.
 */
export type WorkspaceLoadWaitOutcome = 'settled' | 'timeout' | 'skipped';

const WORKSPACE_LOAD_POLL_MS = 50;

/**
 * How long Find All References waits for a cold workspace load before
 * answering with the partial result. Kept well under the 15s `references`
 * request timeout in ServiceConfiguration, which starts only after this wait.
 */
export const REFERENCES_WORKSPACE_LOAD_WAIT_MS = 8000;

/**
 * Wait (bounded) for an in-flight workspace load to finish.
 *
 * The coordinator flips `isLoading` synchronously inside
 * {@link ensureWorkspaceLoaded}, before the fire-and-forget notification is
 * sent, so a request that triggers the load and then calls this is never
 * racing the data owner's own session start. `isLoading` clears when the
 * client's `apex/workspaceLoadComplete` / `workspaceLoadFailed` notification
 * arrives, but the client sends that once batch processing is merely
 * scheduled, so the wait also covers every server-side ingestion session
 * still running (see {@link beginWorkspaceIngestion}).
 *
 * The wait happens at most once per load lifecycle: a client that never
 * answers the load request (it leaves `isLoading` latched) must not stall
 * every later request. Never invents results; on timeout the caller proceeds
 * with whatever the data owner holds and reports it as incomplete.
 *
 * @param budgetMs Maximum time to wait
 */
export function awaitWorkspaceLoadSettled(
  budgetMs: number,
): Effect.Effect<WorkspaceLoadWaitOutcome> {
  return Effect.gen(function* () {
    if (yield* Ref.get(waitTimedOutRef)) return 'skipped' as const;
    const isBusy = Effect.gen(function* () {
      return (
        (yield* Ref.get(isLoadingRef)) ||
        (yield* Ref.get(pendingIngestionsRef)) > 0
      );
    });
    if (!(yield* isBusy)) return 'settled' as const;
    const settled = yield* Effect.gen(function* () {
      while (yield* isBusy) {
        yield* Effect.sleep(`${WORKSPACE_LOAD_POLL_MS} millis`);
      }
      return true as const;
    }).pipe(
      Effect.timeoutOption(`${budgetMs} millis`),
      Effect.map(Option.isSome),
    );
    if (settled) return 'settled' as const;
    yield* Ref.set(waitTimedOutRef, true);
    return 'timeout' as const;
  });
}

/**
 * Everything the coordinator knows that can make a workspace-wide read miss
 * files, snapshotted synchronously. Empty means no coordinator-side signal of
 * incompleteness.
 *
 * @param wait How the caller's bounded {@link awaitWorkspaceLoadSettled}
 *   ended (`not-needed` when it did not wait, `cancelled` when the request
 *   was cancelled while waiting)
 */
export function workspaceIncompleteReasons(
  wait: WorkspaceLoadWaitOutcome | 'cancelled' | 'not-needed',
): WorkspaceIncompleteReason[] {
  const loaded = isWorkspaceLoaded();
  const loading = isWorkspaceLoading();
  const failed = hasWorkspaceLoadFailed();
  const reasons: WorkspaceIncompleteReason[] = [];
  if (!loaded && !loading && !failed) reasons.push('not-loaded');
  if (loading) reasons.push('load-in-flight');
  if (failed) reasons.push('load-failed');
  if (isWorkspaceIngestionPending()) reasons.push('ingestion-pending');
  if (Effect.runSync(Ref.get(hasIngestionFailedRef))) {
    reasons.push('ingestion-failed');
  }
  if (wait === 'timeout') reasons.push('wait-timeout');
  if (wait === 'skipped') reasons.push('wait-skipped');
  if (wait === 'cancelled') reasons.push('wait-cancelled');
  return reasons;
}

/**
 * Reset the workspace load state (useful for testing)
 */
export function reset(): void {
  Effect.runSync(Ref.set(hasIngestionFailedRef, false));
  Effect.runSync(Ref.set(waitTimedOutRef, false));
  Effect.runSync(Ref.set(isLoadedRef, false));
  Effect.runSync(Ref.set(isLoadingRef, false));
  Effect.runSync(Ref.set(hasFailedRef, false));
  Effect.runSync(Ref.set(pendingIngestionsRef, 0));
}

/**
 * Coordinator-process implementation: holds the LSP Connection and calls
 * {@link ensureWorkspaceLoaded} directly. Module-level state (isLoadedRef
 * etc.) is shared with the standalone functions, so checks like
 * {@link isWorkspaceLoaded} continue to work alongside this class.
 */
export class LocalWorkspaceLoadCoordinator implements IWorkspaceLoadCoordinator {
  constructor(
    private readonly connection: Connection,
    private readonly logger: LoggerInterface,
  ) {}

  ensureLoaded(token?: ProgressToken): Effect.Effect<void, never, never> {
    return Effect.asVoid(
      ensureWorkspaceLoaded(this.connection, this.logger, token),
    );
  }
}

/**
 * Worker-process implementation: forwards to the coordinator over the
 * assistance bus. The proxy is supplied by the worker bootstrap (which
 * knows how to reach the coordinator); this class stays platform-agnostic.
 *
 * The assistance call is awaited so the worker can sequence further work
 * after the coordinator has fired the LSP notification, even though the
 * notification itself carries no result.
 */
export class RemoteWorkspaceLoadCoordinator implements IWorkspaceLoadCoordinator {
  constructor(
    private readonly assistanceProxy: AssistanceProxy,
    private readonly logger: LoggerInterface,
  ) {}

  ensureLoaded(token?: ProgressToken): Effect.Effect<void, never, never> {
    const proxy = this.assistanceProxy;
    const logger = this.logger;
    return Effect.gen(function* () {
      // Worker-side dedup: if this coordinator already fired (or is firing)
      // a request to the coordinator process, skip the round-trip. The
      // coordinator's own ensureWorkspaceLoaded would no-op on its second
      // call, but the assistance-bus hop is still wasted on every Find
      // References request between request-1 and load-completion. The
      // coordinator broadcasts completion via onWorkspaceLoadComplete in
      // a follow-up story; until then, isLoadingRef stays true on the
      // worker until reset(), which is acceptable since the worker simply
      // proceeds with partial results in the meantime.
      if (yield* Ref.get(isLoadedRef)) return;
      if (yield* Ref.get(isLoadingRef)) return;
      yield* Ref.set(isLoadingRef, true);

      yield* Effect.tryPromise({
        try: () =>
          proxy(
            'coordinator:EnsureWorkspaceLoaded',
            { workDoneToken: token },
            true,
          ),
        catch: (err) => (err instanceof Error ? err : new Error(String(err))),
      }).pipe(
        Effect.catch((err) =>
          Effect.sync(() => {
            logger.warn(
              () =>
                `[WORKSPACE-LOAD] Remote ensureLoaded failed: ${err.message}`,
            );
          }),
        ),
      );
    });
  }
}
