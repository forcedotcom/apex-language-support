/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import * as Effect from 'effect/Effect';
import * as EffectTracer from 'effect/Tracer';

/** Applies a propagated W3C trace parent to an Effect without requiring Node OTEL runtime support. */
export function withExtractedTraceContext<A, E, R>(
  request: { readonly traceContext?: string },
  effect: Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R> {
  if (!request.traceContext) {
    return effect;
  }

  try {
    const parts = request.traceContext.split('-');
    if (parts.length !== 4 || parts[0] !== '00') {
      return effect;
    }

    const [, traceId, spanId, flagsHex] = parts;
    const traceFlags = Number.parseInt(flagsHex, 16);
    if (Number.isNaN(traceFlags)) {
      return effect;
    }

    return Effect.withParentSpan(
      effect,
      EffectTracer.externalSpan({
        traceId,
        spanId,
        sampled: (traceFlags & 1) === 1,
      }),
    );
  } catch {
    return effect;
  }
}
