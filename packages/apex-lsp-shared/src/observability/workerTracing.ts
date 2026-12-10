/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

/**
 * Worker-side OTEL tracing with @effect/opentelemetry.
 *
 * Creates one worker-lifetime OtlpTracer runtime that handlers provide to their
 * Effects so spans can export without delaying serialized worker responses.
 */

import * as OtlpTracer from 'effect/observability/OtlpTracer';
import { layerJson as OtlpSerializationLayer } from 'effect/observability/OtlpSerialization';
import * as EffectTracer from 'effect/Tracer';
import { layer as FetchHttpClientLayer } from 'effect/http/FetchHttpClient';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Layer from 'effect/Layer';
import * as ManagedRuntime from 'effect/ManagedRuntime';
import { context, propagation } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import { getLogger } from '../logger';

let tracerRuntime: ManagedRuntime.ManagedRuntime<never, never> | undefined;
let collectorUrl: string | undefined;

/**
 * Initialize worker tracing with @effect/opentelemetry.
 *
 * Acquires an OTLP/HTTP tracer runtime for the worker lifetime. Effect.fn calls
 * within provided Effects automatically create spans that export to the
 * collector without finalizing the exporter for every request.
 *
 * @param url - The span collector endpoint (e.g., http://127.0.0.1:12345)
 * @param serviceName - The service name for this worker (e.g., "apex-ls-worker-data-owner")
 */
export async function initWorkerTracing(
  url: string,
  serviceName: string,
): Promise<void> {
  if (tracerRuntime) {
    // Already initialized
    return;
  }

  try {
    collectorUrl = url;

    // CRITICAL: Set up OTEL context infrastructure for distributed tracing
    // Without these, trace context extraction and async context propagation fail

    // Set up W3C trace context propagator - required for propagation.extract() to work
    propagation.setGlobalPropagator(new W3CTraceContextPropagator());

    // Set up async context manager - required for maintaining parent context across async boundaries
    const contextManager = new AsyncLocalStorageContextManager();
    contextManager.enable();
    context.setGlobalContextManager(contextManager);

    // Create OTLP tracer layer with resource metadata. OtlpTracer.layer
    // requires HttpClient and OtlpSerialization — provide both so the
    // resulting layer has no outstanding requirements; otherwise the first
    // span created against it dies with "Service not found" and takes down
    // whatever Effect it was provided to (topology init, in the worker case).
    //
    const tracerLayer = OtlpTracer.layer({
      url: `${url}/v1/traces`,
      // Export completed spans promptly without making each worker response
      // wait for an exporter scope finalizer.
      exportInterval: 250,
      resource: {
        serviceName,
      },
    }).pipe(Layer.provide([FetchHttpClientLayer, OtlpSerializationLayer]));
    const runtime = ManagedRuntime.make(tracerLayer);
    await runtime.context();
    tracerRuntime = runtime;

    getLogger().log(
      'info',
      `[workerTracing] Initialized Effect tracer layer for ${serviceName} -> ${url}`,
    );
  } catch (error) {
    // Tracing is optional - don't fail worker init if it doesn't work
    getLogger().log('error', `Failed to initialize worker tracing: ${error}`);
    tracerRuntime = undefined;
  }
}

/**
 * Shut down the worker-lifetime OTLP exporter after the worker has stopped
 * accepting requests. Disposal makes a bounded best-effort flush; an in-flight
 * export can still be interrupted by worker shutdown.
 */
export async function shutdownWorkerTracing(): Promise<void> {
  const runtime = tracerRuntime;
  tracerRuntime = undefined;
  collectorUrl = undefined;
  if (runtime) {
    await runtime.dispose();
  }
}

/**
 * Get the tracer runtime for worker Effect runtimes.
 *
 * Returns the worker-lifetime OtlpTracer runtime if tracing was initialized.
 */
export function getWorkerTracerRuntime():
  ManagedRuntime.ManagedRuntime<never, never> | undefined {
  return tracerRuntime;
}

/**
 * Provide the worker tracer runtime to an Effect if tracing is initialized.
 *
 * This is a helper that handlers can pipe their Effects through to enable
 * Effect.fn span creation. If tracing isn't initialized, returns the Effect
 * unchanged.
 *
 * Usage:
 * ```typescript
 * const handler = (req) =>
 *   Effect.fn('myHandler', {attributes: {telemetryIgnore: true}})(function* () {
 *     // handler body
 *   })().pipe(provideWorkerTracing());
 * ```
 *
 * @returns A function that provides the tracer layer to an Effect
 */
export function provideWorkerTracing<A, E>() {
  return (effect: Effect.Effect<A, E, never>): Effect.Effect<A, E, never> =>
    runWithWorkerTracer(effect);
}

/**
 * Run an effect in the worker tracer runtime without collapsing its typed
 * failure channel into a rejected Promise defect.
 */
function runWithWorkerTracer<A, E>(
  effect: Effect.Effect<A, E, never>,
): Effect.Effect<A, E, never> {
  const runtime = getWorkerTracerRuntime();
  return runtime
    ? Effect.promise(() => runtime.runPromiseExit(effect)).pipe(
        Effect.flatMap(
          Exit.match({
            onSuccess: Effect.succeed,
            onFailure: Effect.failCause,
          }),
        ),
      )
    : effect;
}

/**
 * Get the collector URL if tracing is initialized.
 */
export function getCollectorUrl(): string | undefined {
  return collectorUrl;
}

/**
 * Legacy synchronous compatibility hook. Effect v4 stores spans in the fiber,
 * so callers must use `getActiveWorkerTraceContextEffect` before crossing an
 * asynchronous boundary.
 */
export function getActiveWorkerTraceContext(): string | undefined {
  return undefined;
}

/** Returns the active Effect span as a W3C traceparent, when one exists. */
export const getActiveWorkerTraceContextEffect = Effect.gen(function* () {
  const span = yield* Effect.option(Effect.currentSpan);
  if (span._tag === 'None') {
    return undefined;
  }
  const { traceId, spanId, sampled } = span.value;
  return `00-${traceId}-${spanId}-${sampled ? '01' : '00'}`;
});

/**
 * Extract trace context from a request and run an Effect within that context.
 * This maintains parent-child span relationships when the coordinator passes
 * trace context in the request payload.
 *
 * Uses Effect's native `Effect.withParentSpan` to set the parent span from
 * the W3C traceparent header, ensuring worker spans appear as children of
 * coordinator spans in distributed traces.
 *
 * Usage in worker handlers:
 * ```typescript
 * const handler = (req) =>
 *   withExtractedTraceContext(req,
 *     Effect.fn('myHandler')(function* () {
 *       // handler body - spans created here will be children of the coordinator span
 *     })()
 *   );
 * ```
 */
export function withExtractedTraceContext<A, E>(
  request: { traceContext?: string },
  effect: Effect.Effect<A, E, never>,
): Effect.Effect<A, E, never> {
  if (!request.traceContext) {
    // No coordinator parent: run in the worker tracer runtime without one.
    return runWithWorkerTracer(effect);
  }

  // Parse W3C traceparent format: 00-{traceId}-{spanId}-{flags}
  // Example: 00-06c39d7869fe71eefe5fdb316c051c4f-68e12f83a3ffd969-01
  try {
    const parts = request.traceContext.split('-');
    if (parts.length !== 4 || parts[0] !== '00') {
      getLogger().log(
        'warning',
        `[traceContext] Invalid traceparent format: ${request.traceContext}`,
      );
      return runWithWorkerTracer(effect);
    }

    const [, traceId, spanId, flagsHex] = parts;
    const traceFlags = parseInt(flagsHex, 16);

    getLogger().log(
      'debug',
      `[traceContext] Extracted parent: traceId=${traceId} spanId=${spanId} ` +
        `flags=${traceFlags} from ${request.traceContext}`,
    );

    // Create an ExternalSpan from the coordinator's trace context.
    // This tells Effect that spans created within this Effect should be
    // children of the coordinator span.
    const parentSpan = EffectTracer.externalSpan({
      traceId,
      spanId,
      sampled: (traceFlags & 1) === 1,
    });

    // Apply the worker-lifetime tracer and set the coordinator parent span.
    const effectWithParent = Effect.withParentSpan(effect, parentSpan);
    return runWithWorkerTracer(effectWithParent);
  } catch (error) {
    // Trace context extraction failed: run in the worker tracer runtime without a parent.
    getLogger().log('error', `Failed to extract trace context: ${error}`);
    return runWithWorkerTracer(effect);
  }
}
