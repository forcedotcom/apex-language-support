/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { Deferred, Effect, Fiber, Option } from 'effect';
import { vi } from 'vitest';
import {
  INCOMPLETE_URI_SAMPLE_LIMIT,
  sampleIncompleteUris,
} from '@salesforce/apex-lsp-shared';
import type { ReferenceOccurrenceScan } from '@salesforce/apex-lsp-compliant-services';
import { collectOccurrencesWithReadiness } from '../../src/worker/referenceOccurrenceReadiness';

const range = (line: number) => ({
  startLine: line,
  startColumn: 1,
  endLine: line,
  endColumn: 5,
});

const scan = (
  overrides: Partial<ReferenceOccurrenceScan> = {},
): ReferenceOccurrenceScan => ({
  occurrences: [],
  pending: [],
  documentCount: 0,
  scannedTableCount: 0,
  degradedTableCount: 0,
  staleTableCount: 0,
  ...overrides,
});

describe('collectOccurrencesWithReadiness', () => {
  it('does not hang on a latch that never resolves and reports every incomplete document', async () => {
    const unlatched = Array.from({ length: 12 }, (_, i) => ({
      uri: `file:///t/Unlatched${i}.cls`,
    }));
    const stuckUri = 'file:///t/Stuck.cls';
    const stuck = {
      uri: stuckUri,
      deferred: Deferred.makeUnsafe<void, never>(),
    };
    const rescan = vi.fn(
      (uris: ReadonlySet<string>): Effect.Effect<ReferenceOccurrenceScan> =>
        Effect.succeed(
          scan({
            pending: [...uris].map((uri) => ({
              uri,
              deferred: stuck.deferred,
            })),
          }),
        ),
    );

    const result = await Effect.runPromise(
      collectOccurrencesWithReadiness({
        firstPass: Effect.succeed({
          scan: scan({
            pending: [...unlatched, stuck],
            documentCount: 13,
            occurrences: [
              { uri: 'file:///t/Seen.cls', identifierRange: range(1) },
            ],
            scannedTableCount: 1,
          }),
          workspaceLoadActive: false,
        }),
        rescan,
        budgetMs: 30,
      }).pipe(Effect.timeoutOption('2 seconds')),
    );

    expect(Option.isSome(result)).toBe(true);
    const value = Option.getOrThrow(result);
    expect(value.incompleteUris).toHaveLength(13);
    expect(new Set(value.incompleteUris)).toEqual(
      new Set([...unlatched.map((p) => p.uri), stuckUri]),
    );
    const sample = sampleIncompleteUris(value.incompleteUris);
    expect(sample).toHaveLength(INCOMPLETE_URI_SAMPLE_LIMIT);
    expect(sample.length).toBeLessThan(value.incompleteUris.length);
    expect(value.waitedMs).toBeGreaterThanOrEqual(30);
    expect(rescan).toHaveBeenCalledTimes(1);
    expect([...rescan.mock.calls[0][0]]).toEqual([stuckUri]);
    // The first pass's findings survive the timed-out wait.
    expect(value.occurrences).toHaveLength(1);
    expect(value.scannedTableCount).toBe(1);
  });

  it('picks up a latch that resolves during the wait', async () => {
    const uri = 'file:///t/Late.cls';
    const latch = Deferred.makeUnsafe<void, never>();
    const rescan = vi.fn((): Effect.Effect<ReferenceOccurrenceScan> =>
      Effect.succeed(
        scan({
          occurrences: [{ uri, identifierRange: range(7) }],
          scannedTableCount: 1,
          degradedTableCount: 1,
        }),
      ),
    );

    const program = Effect.gen(function* () {
      const fiber = yield* Effect.forkChild(
        collectOccurrencesWithReadiness({
          firstPass: Effect.succeed({
            scan: scan({ pending: [{ uri, deferred: latch }] }),
          }),
          rescan,
          budgetMs: 5_000,
        }),
      );
      yield* Effect.sleep('20 millis');
      yield* Deferred.succeed(latch, undefined);
      return yield* Fiber.join(fiber);
    });
    const value = Option.getOrThrow(
      await Effect.runPromise(program.pipe(Effect.timeoutOption('2 seconds'))),
    );

    expect(value.incompleteUris).toEqual([]);
    expect(value.occurrences.map((o) => o.uri)).toEqual([uri]);
    expect(value.scannedTableCount).toBe(1);
    expect(value.degradedTableCount).toBe(1);
    expect(value.waitedMs).toBeLessThan(5_000);
    expect(rescan).toHaveBeenCalledTimes(1);
  });

  it('skips the wait and rescan when nothing is awaitable', async () => {
    const rescan = vi.fn((): Effect.Effect<ReferenceOccurrenceScan> =>
      Effect.succeed(scan()),
    );
    const value = await Effect.runPromise(
      collectOccurrencesWithReadiness({
        firstPass: Effect.succeed({
          scan: scan({ pending: [{ uri: 'file:///t/Nope.cls' }] }),
        }),
        rescan,
        budgetMs: 30,
      }),
    );
    expect(value.incompleteUris).toEqual(['file:///t/Nope.cls']);
    expect(value.waitedMs).toBe(0);
    expect(rescan).not.toHaveBeenCalled();
  });

  it('counts stale tables that remain incomplete, before and after the wait', async () => {
    const stuck = Deferred.makeUnsafe<void, never>();
    const rescan = vi.fn((): Effect.Effect<ReferenceOccurrenceScan> =>
      Effect.succeed(
        scan({
          pending: [{ uri: 'file:///t/StillStale.cls', stale: true }],
        }),
      ),
    );
    const value = await Effect.runPromise(
      collectOccurrencesWithReadiness({
        firstPass: Effect.succeed({
          scan: scan({
            pending: [
              { uri: 'file:///t/Stale.cls', stale: true },
              { uri: 'file:///t/Missing.cls' },
              { uri: 'file:///t/StillStale.cls', deferred: stuck, stale: true },
            ],
          }),
        }),
        rescan,
        budgetMs: 10,
      }),
    );
    expect(value.incompleteUris).toHaveLength(3);
    expect(value.staleTableCount).toBe(2);
  });
});
