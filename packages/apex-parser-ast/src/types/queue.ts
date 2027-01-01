/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { Latch, Deferred, Effect, Fiber, Queue, Ref, Scope } from 'effect';
import { Priority } from '@salesforce/apex-lsp-shared';

// Re-export Priority for convenience
export { Priority };

/**
 * Internal Critical priority (value 0) - highest priority for system tasks.
 * NOT exposed in public Priority enum to maintain API stability.
 * Used internally for system-initiated tasks like workspace load.
 */
export const Critical = 0 as const;

/**
 * Internal priority list that includes Critical priority.
 * Used by scheduler internally, not exposed to consumers.
 */
export const AllPrioritiesWithCritical: readonly number[] = [
  Critical,
  Priority.Immediate,
  Priority.High,
  Priority.Normal,
  Priority.Low,
  Priority.Background,
] as const;

export interface ScheduledTask<A = never, E = never, R = never> {
  readonly fiber: Effect.Effect<Fiber.Fiber<A, E>, E, R>;
  readonly requestType?: string;
}

export interface SchedulerMetrics {
  readonly queueSizes: Readonly<Record<Priority, number>>;
  readonly tasksStarted: number;
  readonly tasksCompleted: number;
  readonly tasksDropped: number;
  /** Request type breakdown per priority: priority -> requestType -> count (processed/completed tasks) */
  readonly requestTypeBreakdown?: Readonly<
    Record<Priority, Readonly<Record<string, number>>>
  >;
  /** Queued request type breakdown per priority: priority -> requestType -> count (waiting in queue) */
  readonly queuedRequestTypeBreakdown?: Readonly<
    Record<Priority, Readonly<Record<string, number>>>
  >;
  /** Active request type breakdown per priority: priority -> requestType -> count (currently executing) */
  readonly activeRequestTypeBreakdown?: Readonly<
    Record<Priority, Readonly<Record<string, number>>>
  >;
  /** Queue utilization percentage per priority (0-100) */
  readonly queueUtilization?: Readonly<Record<Priority, number>>;
  /** Currently active (executing) tasks per priority */
  readonly activeTasks?: Readonly<Record<Priority, number>>;
  /** Queue capacity per priority (bounded size) - can be single number (legacy) or per-priority Record */
  readonly queueCapacity: number | Readonly<Record<Priority, number>>;
  /** Back pressure metrics: enqueue retry counts per priority */
  readonly enqueueRetries?: Readonly<Record<Priority, number>>;
  /** Back pressure metrics: average enqueue wait time per priority (ms) */
  readonly enqueueWaitTime?: Readonly<Record<Priority, number>>;
  /** Back pressure metrics: back pressure duration per priority (ms) */
  readonly backPressureDuration?: Readonly<Record<Priority, number>>;
  /** Back pressure metrics: back pressure event count per priority */
  readonly backPressureEvents?: Readonly<Record<Priority, number>>;
  /** Worker topology status (present when workers are enabled) */
  readonly workerTopology?: {
    readonly enabled: boolean;
    readonly dataOwner: { readonly active: boolean };
    readonly requestPool: {
      readonly size: number;
      readonly active: boolean;
    };
    readonly resourceLoader: { readonly active: boolean } | null;
    readonly dispatchedCount: number;
    readonly coordinatorOnlyTypes: readonly string[];
  };
}

export interface PriorityScheduler {
  offer: <A, E, R>(
    priority: Priority | typeof Critical,
    queuedItem: QueuedItem<A, E, R>,
  ) => Effect.Effect<ScheduledTask<A, E, R>>;
  metrics: Effect.Effect<SchedulerMetrics>;
  shutdown: Effect.Effect<void>;
}

export interface PrioritySchedulerConfigShape {
  /** Queue capacity - can be a single number (applied to all) or per-priority Record */
  queueCapacity: number | Record<string, number>;
  maxHighPriorityStreak: number;
  idleSleepMs: number;
  /** Per-priority concurrency limits */
  maxConcurrency: Record<string, number>;
  /** Optional overall maximum concurrent tasks across all priorities */
  maxTotalConcurrency?: number;
}

export interface QueuedItem<A = never, E = never, R = never> {
  readonly id: string;
  readonly eff: Effect.Effect<A, E, R>;
  readonly fiberDeferred: Deferred.Deferred<Fiber.Fiber<A, E>, E>;
  readonly requestType?: string;
}

// Internal priority type that includes Critical
export type InternalPriority = Priority | typeof Critical;

// Internal state types for scheduler implementation
export interface SchedulerInternalState {
  readonly queues: ReadonlyMap<
    number,
    Queue.Queue<QueuedItem<unknown, unknown, unknown>>
  >;
  readonly tasksStarted: Ref.Ref<number>;
  readonly tasksCompleted: Ref.Ref<number>;
  readonly tasksDropped: Ref.Ref<number>;
  readonly shutdownSignal: Deferred.Deferred<void, void>;
  /** Opened when work is offered or finishes, or on shutdown, to wake the idle controller */
  readonly wake: Latch.Latch;
  /** Request type counts per priority: priority -> requestType -> count (processed/completed tasks) */
  readonly requestTypeCounts: Ref.Ref<Map<number, Map<string, number>>>;
  /** Queued request type counts per priority: priority -> requestType -> count (waiting in queue) */
  readonly queuedRequestTypeCounts: Ref.Ref<Map<number, Map<string, number>>>;
  /** Active request type counts per priority: priority -> requestType -> count (currently executing) */
  readonly activeRequestTypeCounts: Ref.Ref<Map<number, Map<string, number>>>;
  /** Active tasks per priority (currently executing) */
  readonly activeTaskCounts: Ref.Ref<Map<number, number>>;
  /** Queue capacity per priority - can be single number (legacy) or per-priority Record */
  readonly queueCapacity: number | Record<string, number>;
  /** Per-priority concurrency limits */
  readonly maxConcurrency: Record<string, number>;
  /** Overall maximum concurrent tasks across all priorities */
  readonly maxTotalConcurrency: number;
  /** Back pressure tracking: enqueue retry counts per priority */
  readonly enqueueRetries: Ref.Ref<Map<number, number>>;
  /** Back pressure tracking: total enqueue wait time per priority (ms) */
  readonly enqueueWaitTime: Ref.Ref<Map<number, number>>;
  /** Back pressure tracking: back pressure event counts per priority */
  readonly backPressureEvents: Ref.Ref<Map<number, number>>;
  /** Back pressure tracking: back pressure start time per priority (timestamp) */
  readonly backPressureStartTime: Ref.Ref<Map<number, number>>;
}

// Internal state types for scheduler utils
export interface SchedulerUtilsUninitializedState {
  readonly type: 'uninitialized';
  readonly config?: PrioritySchedulerConfigShape;
}

export interface SchedulerUtilsInitializedState {
  readonly type: 'initialized';
  // Built scheduler service instance - stored for reuse
  // This ensures singleton behavior - the same scheduler instance is used across all calls
  readonly scheduler: PriorityScheduler;
  // Persistent scope that keeps the scheduler alive across calls
  // This ensures singleton behavior for the scoped layer
  // Must be Closeable (from Scope.make()) so it can be closed during shutdown
  readonly scope: Scope.Closeable;
}

export type SchedulerUtilsState =
  SchedulerUtilsUninitializedState | SchedulerUtilsInitializedState;
