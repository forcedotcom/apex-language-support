/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { LSP_SPAN_NAMES as nodeSpanNames } from '../../src/observability/tracing';
import { LSP_SPAN_NAMES as browserSpanNames } from '../../src/observability/tracing.browser';

describe('LSP_SPAN_NAMES (W-23631139)', () => {
  it('is identical in the Node and browser tracing builds', () => {
    expect(browserSpanNames).toBe(nodeSpanNames);
  });

  it('defines every workspace-load span name the coordinator passes to Effect.withSpan', () => {
    // An undefined name makes Effect.withSpan take its data-first overload,
    // which broke every workspace batch on web.
    for (const key of [
      'WORKSPACE_LOAD_TOTAL',
      'WORKSPACE_BATCH_DECODE',
      'WORKSPACE_BATCH_INGEST_CHUNK',
      'WORKSPACE_BATCH_COMPILE_CHUNK',
      'WORKSPACE_CROSS_FILE_ENRICHMENT',
      'COLD_READ_GATE_WAIT',
    ] as const) {
      expect(typeof browserSpanNames[key]).toBe('string');
    }
  });
});
