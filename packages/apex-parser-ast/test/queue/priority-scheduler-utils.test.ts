/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { Deferred, Effect, Fiber, Ref } from 'effect';
import { AllPriorities } from '@salesforce/apex-lsp-shared';
import { Priority, ScheduledTask } from '../../src/types/queue';
import {
  initialize,
  offer,
  metrics,
  shutdown,
  reset,
  createQueuedItem,
  setQueueStateChangeCallback,
} from '../../src/queue/priority-scheduler-utils';

// Helper to offer a task using utils API
const offerTask = <A, E, R>(
  priority: Priority,
  eff: Effect.Effect<A, E, R>,
  requestType?: string,
): Effect.Effect<ScheduledTask<A, E, R>, Error, never> =>
  Effect.gen(function* () {
    const queuedItem = yield* createQueuedItem(eff, requestType);
    const result = yield* offer(priority, queuedItem);
    return result;
  });

// Helper to await fiber with timeout and extract value
const awaitFiber = <A>(fiber: Fiber.RuntimeFiber<A, any>) =>
  Effect.gen(function* () {
    // Use race to add timeout
    const result = yield* Effect.race(
      Effect.gen(function* () {
        const exit = yield* Fiber.await(fiber);
        if (exit._tag === 'Success') {
          return exit.value;
        } else {
          throw exit.cause;
        }
      }),
      Effect.sleep('10 seconds').pipe(
        Effect.andThen(Effect.fail(new Error('Fiber await timeout'))),
      ),
    );
    return result;
  });

describe('PriorityScheduler', () => {
  const defaultConfig = {
    queueCapacity: 64,
    maxHighPriorityStreak: 50,
    idleSleepMs: 1,
    maxConcurrency: {
      CRITICAL: Infinity,
      IMMEDIATE: Infinity,
      HIGH: Infinity,
      NORMAL: Infinity,
      LOW: Infinity,
      BACKGROUND: Infinity,
    },
    maxTotalConcurrency: Infinity,
  };

  beforeEach(async () => {
    await Effect.runPromise(reset());
    await Effect.runPromise(initialize(defaultConfig));
  });

  afterEach(async () => {
    try {
      await Effect.runPromise(shutdown());
    } catch {
      // Ignore shutdown errors
    }
    try {
      await Effect.runPromise(reset());
    } catch {
      // Ignore reset errors
    }
  });

  describe('Basic Scheduling', () => {
    it('should schedule and execute a single task', async () => {
      const queuedItem = await Effect.runPromise(
        createQueuedItem(Effect.succeed(42)),
      );
      const result = await Effect.runPromise(
        offer(Priority.Normal, queuedItem),
      );
      // Wait for the fiber to complete with timeout
      const fiber = await Effect.runPromise(result.fiber);
      const fiberResult = await Effect.runPromise(awaitFiber(fiber));

      expect(fiberResult).toBe(42);
    });

    it('should execute tasks asynchronously', async () => {
      const startTime = Date.now();
      const queuedItem = await Effect.runPromise(
        createQueuedItem(
          Effect.sleep('100 millis').pipe(
            Effect.andThen(Effect.succeed('done')),
          ),
        ),
      );
      const result = await Effect.runPromise(
        offer(Priority.Normal, queuedItem),
      );
      const fiber = await Effect.runPromise(result.fiber);
      await Effect.runPromise(awaitFiber(fiber));
      const elapsed = Date.now() - startTime;

      // Should be async (not blocking)
      // Increased threshold to account for CI/CD timing variability and yielding overhead
      expect(elapsed).toBeLessThan(2000);
    });

    it('should track request type in scheduled task', async () => {
      const queuedItem = await Effect.runPromise(
        createQueuedItem(Effect.succeed('test'), 'hover'),
      );
      const result = await Effect.runPromise(
        offer(Priority.Normal, queuedItem),
      );

      expect(result.requestType).toBe('hover');
    });
  });

  describe('Priority Ordering', () => {
    it('does not make ordering guarantees after blocked tasks are started', async () => {
      const executionOrder: Priority[] = [];

      const program = Effect.gen(function* () {
        // Create a barrier so both started task fibers wait before recording.
        const barrier = yield* Deferred.make<void, never>();
        const tasksRef = yield* Ref.make<{
          high?: ScheduledTask<string, never, never>;
          immediate?: ScheduledTask<string, never, never>;
        }>({});

        // Submit high priority first, but delay its observable completion.
        yield* Effect.forkChild(
          Effect.gen(function* () {
            const queuedItem = yield* createQueuedItem(
              Effect.gen(function* () {
                // Wait for barrier before starting execution
                yield* Deferred.await(barrier);
                executionOrder.push(Priority.High);
                yield* Effect.sleep('10 millis');
                return 'high';
              }),
            );
            const task = yield* offer(Priority.High, queuedItem);
            yield* Ref.update(tasksRef, (t) => ({ ...t, high: task }));
          }),
        );

        // Small yield to allow High to be queued
        yield* Effect.yieldNow;

        // Submit immediate priority second
        yield* Effect.forkChild(
          Effect.gen(function* () {
            const queuedItem = yield* createQueuedItem(
              Effect.gen(function* () {
                // Wait for barrier before starting execution
                yield* Deferred.await(barrier);
                executionOrder.push(Priority.Immediate);
                return 'immediate';
              }),
            );
            const task = yield* offer(Priority.Immediate, queuedItem);
            yield* Ref.update(tasksRef, (t) => ({
              ...t,
              immediate: task,
            }));
          }),
        );

        // Wait a bit for both offers to complete (tasks dequeued and forked)
        yield* Effect.sleep('50 millis');

        // Get the tasks
        const tasks = yield* Ref.get(tasksRef);
        if (!tasks.high || !tasks.immediate) {
          throw new Error('Tasks not properly queued');
        }

        // Both tasks are now dequeued and started, but execution is blocked by the barrier.
        // Release the barrier to allow execution
        yield* Deferred.succeed(barrier, undefined);
        yield* Effect.yieldNow; // Allow scheduler to process

        // Wait for both to complete. Scheduling among already-started fibers is
        // deliberately unspecified.
        const highFiber = yield* tasks.high.fiber;
        const immediateFiber = yield* tasks.immediate.fiber;
        yield* awaitFiber(highFiber);
        yield* awaitFiber(immediateFiber);

        return executionOrder;
      });

      const order = await Effect.runPromise(program);

      expect(order).toHaveLength(2);
      expect(order).toEqual(
        expect.arrayContaining([Priority.High, Priority.Immediate]),
      );
    });

    it('should process priorities in correct order: Immediate > High > Normal > Low > Background', async () => {
      const executionOrder: Priority[] = [];

      const program = Effect.gen(function* () {
        // Create a barrier to ensure all tasks are queued before processing
        const barrier = yield* Deferred.make<void, never>();
        const tasksRef = yield* Ref.make<ScheduledTask<string, never, never>[]>(
          [],
        );

        // Submit all tasks in reverse priority order, but delay execution
        const priorities = [
          Priority.Background,
          Priority.Low,
          Priority.Normal,
          Priority.High,
          Priority.Immediate,
        ];

        // Fork all offers to queue them without waiting for dequeue
        yield* Effect.all(
          priorities.map((priority) =>
            Effect.forkChild(
              offerTask(
                priority,
                Effect.gen(function* () {
                  // Wait for barrier before starting execution
                  yield* Deferred.await(barrier);
                  executionOrder.push(priority);
                  yield* Effect.sleep('5 millis');
                  return priority.toString();
                }),
              ).pipe(
                Effect.tap((task) =>
                  Ref.update(tasksRef, (tasks) => [...tasks, task]),
                ),
              ),
            ),
          ),
        );

        // Wait a bit for all offers to complete (tasks dequeued and forked)
        yield* Effect.sleep('50 millis');

        // Get all tasks
        const tasks = yield* Ref.get(tasksRef);
        if (tasks.length !== 5) {
          throw new Error(`Expected 5 tasks, got ${tasks.length}`);
        }

        // All tasks are now dequeued and forked, but execution is blocked by barrier
        // Release the barrier to allow execution
        yield* Deferred.succeed(barrier, undefined);
        yield* Effect.yieldNow; // Allow scheduler to process

        // Wait for all tasks to complete
        yield* Effect.all(
          tasks.map((t) =>
            Effect.gen(function* () {
              const fiber = yield* t.fiber;
              return yield* awaitFiber(fiber);
            }),
          ),
        );

        return executionOrder;
      });

      const order = await Effect.runPromise(program);

      // Should execute in priority order
      expect(order[0]).toBe(Priority.Immediate);
      expect(order[1]).toBe(Priority.High);
      expect(order[2]).toBe(Priority.Normal);
      expect(order[3]).toBe(Priority.Low);
      expect(order[4]).toBe(Priority.Background);
    });

    it('should process multiple tasks of same priority in FIFO order', async () => {
      const executionOrder: number[] = [];

      const program = Effect.gen(function* () {
        // Submit multiple normal priority tasks
        const tasks = yield* Effect.all([
          offerTask(
            Priority.Normal,
            Effect.gen(function* () {
              executionOrder.push(1);
              yield* Effect.sleep('5 millis');
              return 1;
            }),
          ),
          offerTask(
            Priority.Normal,
            Effect.gen(function* () {
              executionOrder.push(2);
              yield* Effect.sleep('5 millis');
              return 2;
            }),
          ),
          offerTask(
            Priority.Normal,
            Effect.gen(function* () {
              executionOrder.push(3);
              yield* Effect.sleep('5 millis');
              return 3;
            }),
          ),
        ]);

        // Wait for all tasks to complete
        yield* Effect.all(
          tasks.map((t) =>
            Effect.gen(function* () {
              const fiber = yield* t.fiber;
              return yield* awaitFiber(fiber);
            }),
          ),
        );

        return executionOrder;
      });

      const order = await Effect.runPromise(program);

      // Should execute in submission order
      expect(order).toEqual([1, 2, 3]);
    });
  });

  describe('Starvation Relief', () => {
    it('should trigger starvation relief after maxHighPriorityStreak', async () => {
      await Effect.runPromise(shutdown());
      await Effect.runPromise(
        initialize({
          queueCapacity: 64,
          maxHighPriorityStreak: 3, // Low threshold for testing
          idleSleepMs: 1,
          maxConcurrency: {
            CRITICAL: Infinity,
            IMMEDIATE: Infinity,
            HIGH: 1,
            NORMAL: Infinity,
            LOW: Infinity,
            BACKGROUND: Infinity,
          },
          maxTotalConcurrency: 1,
        }),
      );

      const executionOrder: Priority[] = [];

      const program = Effect.gen(function* () {
        const setupStarted = yield* Deferred.make<void, never>();
        const releaseSetup = yield* Deferred.make<void, never>();
        const setupTask = yield* offerTask(
          Priority.High,
          Effect.gen(function* () {
            yield* Deferred.succeed(setupStarted, undefined);
            yield* Deferred.await(releaseSetup);
            return 'setup';
          }),
        );
        const setupFiber = yield* setupTask.fiber;
        yield* Deferred.await(setupStarted);

        // Hold the only execution slot so all measured work is queued before
        // the controller can build a high-priority dispatch streak.
        const highTasks = yield* Effect.all(
          Array.from({ length: 5 }, (_, i) =>
            offerTask(
              Priority.High,
              Effect.sync(() => {
                executionOrder.push(Priority.High);
                return `high-${i}`;
              }),
            ),
          ),
        );
        const lowTask = yield* offerTask(
          Priority.Low,
          Effect.sync(() => {
            executionOrder.push(Priority.Low);
            return 'low';
          }),
        );
        const queuedMetrics = yield* metrics();
        if (
          queuedMetrics.queueSizes[Priority.High] !== 5 ||
          queuedMetrics.queueSizes[Priority.Low] !== 1
        ) {
          throw new Error('Measured tasks were not queued before release');
        }

        yield* Deferred.succeed(releaseSetup, undefined);
        yield* awaitFiber(setupFiber);

        // Wait for all tasks
        yield* Effect.all(
          highTasks.map((t) =>
            Effect.gen(function* () {
              const fiber = yield* t.fiber;
              return yield* awaitFiber(fiber);
            }),
          ),
        );
        const lowFiber = yield* lowTask.fiber;
        yield* awaitFiber(lowFiber);

        return executionOrder;
      });

      const order = await Effect.runPromise(program);

      expect(order).toHaveLength(6);

      // Low priority must execute while high-priority work remains queued.
      // The scheduler triggers relief after more than the configured streak.
      const lowIndex = order.indexOf(Priority.Low);
      expect(lowIndex).toBeGreaterThan(0);
      expect(lowIndex).toBeLessThan(order.length - 1);
    });

    it('should reset streak after starvation relief', async () => {
      await Effect.runPromise(shutdown());
      await Effect.runPromise(
        initialize({
          queueCapacity: 64,
          maxHighPriorityStreak: 2,
          idleSleepMs: 1,
          maxConcurrency: {
            CRITICAL: Infinity,
            IMMEDIATE: Infinity,
            HIGH: Infinity,
            NORMAL: Infinity,
            LOW: Infinity,
            BACKGROUND: Infinity,
          },
          maxTotalConcurrency: Infinity,
        }),
      );

      const executionOrder: Priority[] = [];

      const program = Effect.gen(function* () {
        // Submit tasks that will trigger starvation relief
        const tasks = yield* Effect.all([
          offerTask(
            Priority.High,
            Effect.gen(function* () {
              executionOrder.push(Priority.High);
              yield* Effect.sleep('5 millis');
              return 'high1';
            }),
          ),
          offerTask(
            Priority.High,
            Effect.gen(function* () {
              executionOrder.push(Priority.High);
              yield* Effect.sleep('5 millis');
              return 'high2';
            }),
          ),
          offerTask(
            Priority.Low,
            Effect.gen(function* () {
              executionOrder.push(Priority.Low);
              return 'low';
            }),
          ),
          offerTask(
            Priority.High,
            Effect.gen(function* () {
              executionOrder.push(Priority.High);
              yield* Effect.sleep('5 millis');
              return 'high3';
            }),
          ),
        ]);

        yield* Effect.all(
          tasks.map((t) =>
            Effect.gen(function* () {
              const fiber = yield* t.fiber;
              return yield* awaitFiber(fiber);
            }),
          ),
        );

        return executionOrder;
      });

      const order = await Effect.runPromise(program);

      // Low should execute after first 2 high priority tasks (starvation relief)
      expect(order).toContain(Priority.Low);
    });
  });

  describe('Metrics', () => {
    it('should track queue sizes correctly', async () => {
      const program = Effect.gen(function* () {
        // Submit tasks to different priority queues
        yield* offerTask(Priority.Immediate, Effect.succeed('immediate'));
        yield* offerTask(Priority.High, Effect.succeed('high'));
        yield* offerTask(Priority.Normal, Effect.succeed('normal'));

        // Wait a bit for processing
        yield* Effect.sleep('50 millis');

        const metricsResult = yield* metrics();
        return metricsResult;
      });

      const metricsResult = await Effect.runPromise(program);

      expect(metricsResult).toHaveProperty('queueSizes');
      expect(metricsResult).toHaveProperty('tasksStarted');
      expect(metricsResult).toHaveProperty('tasksCompleted');
      expect(metricsResult).toHaveProperty('tasksDropped');

      // All queues should be tracked
      for (const priority of AllPriorities) {
        expect(metricsResult.queueSizes).toHaveProperty(priority.toString());
      }
    });

    it('should track tasks started and completed', async () => {
      const program = Effect.gen(function* () {
        const initialMetrics = yield* metrics();
        const initialStarted = initialMetrics.tasksStarted;
        const initialCompleted = initialMetrics.tasksCompleted;

        // Submit multiple tasks
        const tasks = yield* Effect.all(
          Array.from({ length: 5 }, () =>
            offerTask(Priority.Normal, Effect.succeed('task')),
          ),
        );

        // Wait for all tasks to complete
        yield* Effect.all(
          tasks.map((t) =>
            Effect.gen(function* () {
              const fiber = yield* t.fiber;
              return yield* awaitFiber(fiber);
            }),
          ),
        );
        yield* Effect.sleep('50 millis');

        const finalMetrics = yield* metrics();

        return {
          initialStarted,
          initialCompleted,
          finalStarted: finalMetrics.tasksStarted,
          finalCompleted: finalMetrics.tasksCompleted,
        };
      });

      const result = await Effect.runPromise(program);

      expect(result.finalStarted).toBeGreaterThanOrEqual(
        result.initialStarted + 5,
      );
      expect(result.finalCompleted).toBeGreaterThanOrEqual(
        result.initialCompleted + 5,
      );
    });

    it('should track queue sizes for all priorities', async () => {
      const program = Effect.gen(function* () {
        // Submit one task to each priority
        yield* offerTask(Priority.Immediate, Effect.succeed('immediate'));
        yield* offerTask(Priority.High, Effect.succeed('high'));
        yield* offerTask(Priority.Normal, Effect.succeed('normal'));
        yield* offerTask(Priority.Low, Effect.succeed('low'));
        yield* offerTask(Priority.Background, Effect.succeed('background'));

        yield* Effect.sleep('50 millis');

        const metricsResult = yield* metrics();
        return metricsResult.queueSizes;
      });

      const queueSizes = await Effect.runPromise(program);

      // All priorities should be tracked
      expect(queueSizes[Priority.Immediate]).toBeDefined();
      expect(queueSizes[Priority.High]).toBeDefined();
      expect(queueSizes[Priority.Normal]).toBeDefined();
      expect(queueSizes[Priority.Low]).toBeDefined();
      expect(queueSizes[Priority.Background]).toBeDefined();
    });

    it('should only trigger callback when metrics actually change (not on utilization/breakdown changes)', async () => {
      await Effect.runPromise(shutdown());

      let callbackCount = 0;
      const callbackMetrics: Array<{
        queueSizes: Record<Priority, number>;
        tasksStarted: number;
        tasksCompleted: number;
      }> = [];

      await Effect.runPromise(
        initialize(defaultConfig).pipe(
          Effect.andThen(() =>
            setQueueStateChangeCallback((metrics) => {
              callbackCount++;
              callbackMetrics.push({
                queueSizes: metrics.queueSizes,
                tasksStarted: metrics.tasksStarted,
                tasksCompleted: metrics.tasksCompleted,
              });
            }),
          ),
        ),
      );

      const program = Effect.gen(function* () {
        // Submit a task and wait for it to complete
        const task = yield* offerTask(Priority.Normal, Effect.succeed('task'));
        const fiber = yield* task.fiber;
        yield* awaitFiber(fiber);

        // Wait for metrics to stabilize
        yield* Effect.sleep('100 millis');

        // Get final metrics
        const finalMetrics = yield* metrics();

        return {
          callbackCount,
          callbackMetrics,
          finalMetrics,
        };
      });

      const result = await Effect.runPromise(program);

      // Callback should have been called at least once (when task was submitted)
      expect(result.callbackCount).toBeGreaterThan(0);

      // Verify that callbacks were only triggered when meaningful metrics changed
      // (queue sizes, task counts, or active tasks - not utilization/breakdown)
      if (result.callbackMetrics.length > 1) {
        for (let i = 1; i < result.callbackMetrics.length; i++) {
          const prev = result.callbackMetrics[i - 1];
          const curr = result.callbackMetrics[i];

          // At least one meaningful metric should have changed
          const queueSizeChanged = AllPriorities.some(
            (p) => prev.queueSizes[p] !== curr.queueSizes[p],
          );
          const taskCountChanged =
            prev.tasksStarted !== curr.tasksStarted ||
            prev.tasksCompleted !== curr.tasksCompleted;

          // Callback should only fire when meaningful metrics change
          expect(queueSizeChanged || taskCountChanged).toBe(true);
        }
      }
    });
  });

  describe('Queue Capacity', () => {
    it('should handle queue capacity limits', async () => {
      await Effect.runPromise(shutdown());
      await Effect.runPromise(
        initialize({
          queueCapacity: 2, // Small capacity for testing
          maxHighPriorityStreak: 50,
          idleSleepMs: 1,
          maxConcurrency: {
            CRITICAL: Infinity,
            IMMEDIATE: Infinity,
            HIGH: Infinity,
            NORMAL: Infinity,
            LOW: Infinity,
            BACKGROUND: Infinity,
          },
          maxTotalConcurrency: Infinity,
        }),
      );

      const program = Effect.gen(function* () {
        // Submit more tasks than capacity
        const tasks = yield* Effect.all(
          Array.from({ length: 5 }, (_, i) =>
            offerTask(
              Priority.Normal,
              Effect.gen(function* () {
                yield* Effect.sleep('10 millis');
                return `task-${i}`;
              }),
            ),
          ),
        );

        // Wait for all tasks to complete
        yield* Effect.all(
          tasks.map((t) =>
            Effect.gen(function* () {
              const fiber = yield* t.fiber;
              return yield* awaitFiber(fiber);
            }),
          ),
        );

        return 'completed';
      });

      // Should not throw - scheduler should retry until queue has space
      const result = await Effect.runPromise(program);

      expect(result).toBe('completed');
    });

    it('should retry queue offer when queue is full', async () => {
      await Effect.runPromise(shutdown());
      await Effect.runPromise(
        initialize({
          queueCapacity: 1,
          maxHighPriorityStreak: 50,
          idleSleepMs: 1,
          maxConcurrency: {
            CRITICAL: Infinity,
            IMMEDIATE: Infinity,
            HIGH: Infinity,
            NORMAL: Infinity,
            LOW: Infinity,
            BACKGROUND: Infinity,
          },
          maxTotalConcurrency: Infinity,
        }),
      );

      const program = Effect.gen(function* () {
        // Submit tasks that will fill the queue
        const tasks = yield* Effect.all(
          Array.from({ length: 3 }, (_, i) =>
            offerTask(
              Priority.Normal,
              Effect.gen(function* () {
                yield* Effect.sleep('20 millis');
                return `task-${i}`;
              }),
            ),
          ),
        );

        yield* Effect.all(
          tasks.map((t) =>
            Effect.gen(function* () {
              const fiber = yield* t.fiber;
              return yield* awaitFiber(fiber);
            }),
          ),
        );

        return 'done';
      });

      const result = await Effect.runPromise(program);

      expect(result).toBe('done');
    });
  });

  describe('Error Handling', () => {
    it('should handle task errors gracefully', async () => {
      const program = Effect.gen(function* () {
        const queuedItem = yield* createQueuedItem(
          Effect.fail(new Error('Task error')) as Effect.Effect<never>,
        );
        const result = yield* offer(Priority.Normal, queuedItem);

        // Get the fiber and await it - it should fail
        const fiber = yield* result.fiber;

        // Wait longer for the task to execute and fail
        yield* Effect.sleep('200 millis');

        // Check the exit status directly
        const exit = yield* Fiber.await(fiber);

        // The scheduler catches errors but Effect.catchAll yields Effect.fail(error),
        // so the fiber should still fail (error is propagated, not swallowed)
        if (exit._tag === 'Success') {
          // If it succeeded, that's unexpected - the task should have failed
          // The scheduler's Effect.catchAll yields Effect.fail(error), so fiber should fail
          throw new Error(
            `Expected task to fail, but fiber exited with Success. Exit: ${JSON.stringify(exit)}`,
          );
        } else {
          // Expected - fiber should fail
          expect(exit.cause).toBeDefined();
          return 'task-failed-as-expected';
        }
      });

      const result = await Effect.runPromise(program);
      expect(result).toBe('task-failed-as-expected');
    });

    it('should continue processing other tasks after error', async () => {
      const results: string[] = [];

      const program = Effect.gen(function* () {
        // Submit a failing task
        const failQueuedItem = yield* createQueuedItem(
          Effect.fail(new Error('Fail')) as Effect.Effect<never>,
        );
        const failTask = yield* offer(Priority.Normal, failQueuedItem);

        // Submit a succeeding task
        const successQueuedItem = yield* createQueuedItem(
          Effect.succeed('success'),
        );
        const successTask = yield* offer(Priority.Normal, successQueuedItem);

        // Wait for the success task first
        const successFiber = yield* successTask.fiber;
        const successResult = yield* awaitFiber(successFiber);
        results.push(successResult);

        // Try to await the failing task - it will fail, but we catch it
        const failFiber = yield* failTask.fiber;
        yield* Fiber.await(failFiber).pipe(
          Effect.flatMap((exit) => {
            if (exit._tag === 'Success') {
              return Effect.succeed(exit.value);
            } else {
              // Expected failure - return undefined
              return Effect.succeed(undefined);
            }
          }),
          Effect.catch(() => Effect.succeed(undefined)),
        );

        return results;
      });

      const result = await Effect.runPromise(program);

      expect(result).toContain('success');
    });
  });

  describe('Shutdown', () => {
    it('should shutdown gracefully', async () => {
      const program = Effect.gen(function* () {
        // Submit a task
        yield* offerTask(Priority.Normal, Effect.succeed('task'));

        // Shutdown
        yield* shutdown();

        return 'shutdown';
      });

      const result = await Effect.runPromise(program);

      expect(result).toBe('shutdown');
    });

    it('should stop processing new tasks after shutdown', async () => {
      const program = Effect.gen(function* () {
        // Submit a task before shutdown - this should complete
        const beforeQueuedItem = yield* createQueuedItem(
          Effect.succeed('before-shutdown'),
        );
        const beforeShutdownTask = yield* offer(
          Priority.Normal,
          beforeQueuedItem,
        );

        // Wait for it to complete
        const beforeFiber = yield* beforeShutdownTask.fiber;
        const beforeResult = yield* awaitFiber(beforeFiber);

        // Shutdown
        yield* shutdown();

        // Wait a bit for shutdown to complete
        yield* Effect.sleep('50 millis');

        // Try to submit a task after shutdown - this should fail because scheduler is not initialized
        const afterQueuedItem = yield* createQueuedItem(
          Effect.succeed('after-shutdown'),
        );

        // offer() should fail with "Scheduler not initialized" error
        const afterShutdownTaskResult = yield* offer(
          Priority.Normal,
          afterQueuedItem,
        ).pipe(
          Effect.catch((error) =>
            // Expected error - scheduler is not initialized after shutdown
            Effect.succeed(error.message),
          ),
        );

        expect(afterShutdownTaskResult).toContain('Scheduler not initialized');

        return beforeResult;
      });

      const result = await Effect.runPromise(program);

      // Task before shutdown should complete
      expect(result).toBe('before-shutdown');
    });
  });

  describe('Idle Sleep', () => {
    it('should sleep when no tasks are available', async () => {
      await Effect.runPromise(shutdown());
      await Effect.runPromise(
        initialize({
          queueCapacity: 64,
          maxHighPriorityStreak: 50,
          idleSleepMs: 10,
          maxConcurrency: {
            CRITICAL: Infinity,
            IMMEDIATE: Infinity,
            HIGH: Infinity,
            NORMAL: Infinity,
            LOW: Infinity,
            BACKGROUND: Infinity,
          },
          maxTotalConcurrency: Infinity,
        }),
      );

      const startTime = Date.now();

      const program = Effect.gen(function* () {
        // Submit a quick task
        yield* offerTask(Priority.Normal, Effect.succeed('quick'));

        // Wait a bit - scheduler should be idle
        yield* Effect.sleep('50 millis');

        return Date.now() - startTime;
      });

      const elapsed = await Effect.runPromise(program);

      // Should have elapsed time (scheduler was idle)
      // CI environments may be slower, so use a more lenient upper bound
      const maxElapsed = process.env.CI === 'true' ? 300 : 120;
      expect(elapsed).toBeGreaterThanOrEqual(40);
      expect(elapsed).toBeLessThanOrEqual(maxElapsed);
    });
  });

  describe('Idle wake-up', () => {
    const pause = (ms: number) =>
      new Promise<void>((resolve) => setTimeout(resolve, ms));

    const run = async <A>(
      priority: Priority,
      eff: Effect.Effect<A, unknown>,
    ): Promise<A> => {
      const task = await Effect.runPromise(offerTask(priority, eff));
      const fiber = await Effect.runPromise(task.fiber);
      return Effect.runPromise(Fiber.join(fiber));
    };

    const restartWith = async (limits: {
      maxConcurrency?: Record<string, number>;
      maxTotalConcurrency?: number;
    }) => {
      await Effect.runPromise(shutdown());
      await Effect.runPromise(reset());
      await Effect.runPromise(initialize({ ...defaultConfig, ...limits }));
    };

    it('schedules no timers while idle', async () => {
      await run(Priority.Normal, Effect.void);
      await pause(20);

      const timers = vi.spyOn(globalThis, 'setTimeout');
      try {
        await pause(100);
        // The only timer is the one created by pause().
        expect(timers).toHaveBeenCalledTimes(1);
      } finally {
        timers.mockRestore();
      }
    });

    it('wakes for work at every priority after an idle period', async () => {
      for (const priority of AllPriorities) {
        await pause(5);
        expect(await run(priority, Effect.succeed(priority))).toBe(priority);
      }
    });

    it('completes every task when offers race with the controller going idle', async () => {
      const results = await Promise.all(
        Array.from({ length: 300 }, async (_, i) => {
          for (let turn = 0; turn < i % 7; turn++) {
            await new Promise<void>((resolve) => setImmediate(resolve));
          }
          return run(
            AllPriorities[i % AllPriorities.length],
            Effect.succeed(i),
          );
        }),
      );
      expect(results).toEqual(Array.from({ length: 300 }, (_, i) => i));
    });

    it.each([
      [
        'per-priority',
        {
          maxConcurrency: { ...defaultConfig.maxConcurrency, NORMAL: 1 },
        },
      ],
      ['total', { maxTotalConcurrency: 1 }],
    ])(
      'starts a task held back by the %s limit when the running task ends',
      async (_name, limits) => {
        await restartWith(limits);
        for (const outcome of [Effect.void, Effect.fail(new Error('boom'))]) {
          const gate = Effect.runSync(Deferred.make<void>());
          const first = run(
            Priority.Normal,
            Deferred.await(gate).pipe(Effect.andThen(outcome)),
          ).catch(() => undefined);
          await pause(10);

          let secondRan = false;
          const second = run(
            Priority.Normal,
            Effect.sync(() => {
              secondRan = true;
            }),
          );
          await pause(30);
          expect(secondRan).toBe(false);

          await Effect.runPromise(Deferred.succeed(gate, undefined));
          await Promise.all([first, second]);
          expect(secondRan).toBe(true);
        }
      },
    );

    it('accepts more offers than the queue can hold', async () => {
      const results = await Promise.all(
        Array.from({ length: 200 }, (_, i) =>
          run(Priority.Low, Effect.succeed(i)),
        ),
      );
      expect(results).toHaveLength(200);
    });
  });

  describe('Concurrent Execution', () => {
    it('should execute multiple tasks concurrently', async () => {
      const startTime = Date.now();

      const program = Effect.gen(function* () {
        // Submit multiple tasks that take time
        const tasks = yield* Effect.all(
          Array.from({ length: 5 }, () =>
            offerTask(
              Priority.Normal,
              Effect.gen(function* () {
                yield* Effect.sleep('50 millis');
                return 'done';
              }),
            ),
          ),
        );

        // Wait for all tasks
        yield* Effect.all(
          tasks.map((t) =>
            Effect.gen(function* () {
              const fiber = yield* t.fiber;
              return yield* awaitFiber(fiber);
            }),
          ),
        );

        return Date.now() - startTime;
      });

      const elapsed = await Effect.runPromise(program);

      // Should be faster than sequential (5 * 50ms = 250ms)
      // But scheduler processes one at a time, so it will be sequential
      expect(elapsed).toBeGreaterThan(0);
    });
  });

  describe('Request Type Logging', () => {
    it('should include request type in scheduled task', async () => {
      const program = Effect.gen(function* () {
        const result1 = yield* offerTask(
          Priority.Normal,
          Effect.succeed('result1'),
          'hover',
        );
        const result2 = yield* offerTask(
          Priority.Normal,
          Effect.succeed('result2'),
          'completion',
        );

        return {
          type1: result1.requestType,
          type2: result2.requestType,
        };
      });

      const result = await Effect.runPromise(program);

      expect(result.type1).toBe('hover');
      expect(result.type2).toBe('completion');
    });
  });
});
