/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { Deferred, Effect } from 'effect';
import type { ReferenceOccurrenceScan } from '@salesforce/apex-lsp-compliant-services';

export interface OccurrencesWithReadiness<First extends FirstPass> {
  readonly first: First;
  readonly occurrences: ReferenceOccurrenceScan['occurrences'];
  readonly scannedTableCount: number;
  readonly degradedTableCount: number;
  /** Incomplete documents whose table existed but did not match the stored text. */
  readonly staleTableCount: number;
  /** Documents that were not current after the first pass and the wait. */
  readonly incompleteUris: readonly string[];
  readonly waitedMs: number;
}

interface FirstPass {
  readonly scan: ReferenceOccurrenceScan;
}

/**
 * Run a find-references occurrence scan, then wait (bounded by `budgetMs`)
 * for documents whose compile is in flight and rescan just those. Documents
 * with no armed latch cannot be awaited and are incomplete straight away;
 * documents still not current after the wait are incomplete too, so the
 * caller can mark the result partial instead of hanging on them.
 *
 * Both scans arrive as effects already wrapped for the data-owner lane, so
 * the lane is never held while waiting.
 */
export const collectOccurrencesWithReadiness = <First extends FirstPass, E, R>({
  firstPass,
  rescan,
  budgetMs,
}: {
  readonly firstPass: Effect.Effect<First, E, R>;
  readonly rescan: (
    uris: ReadonlySet<string>,
  ) => Effect.Effect<ReferenceOccurrenceScan, E, R>;
  readonly budgetMs: number;
}): Effect.Effect<OccurrencesWithReadiness<First>, E, R> =>
  Effect.gen(function* () {
    const first = yield* firstPass;
    const occurrences = [...first.scan.occurrences];
    let scannedTableCount = first.scan.scannedTableCount;
    let degradedTableCount = first.scan.degradedTableCount;
    const incompleteUris: string[] = [];
    let staleTableCount = 0;

    // Only documents with something to await are waited on: an armed latch
    // (open/change compile) or an ingest marker (workspace text stored, its
    // compile commit pending), so a fast re-push lands inside the budget and
    // is rescanned. Failed or never-ingested files have no Deferred and count
    // as incomplete straight away.
    const awaitable = first.scan.pending.filter((p) => p.deferred);
    for (const p of first.scan.pending) {
      if (!p.deferred) {
        incompleteUris.push(p.uri);
        if (p.stale) staleTableCount++;
      }
    }

    let waitedMs = 0;
    if (awaitable.length > 0) {
      const waitStartedAt = Date.now();
      // One timer for the whole wait: a cold load can have thousands of
      // pending files and they all share the same budget.
      yield* Effect.forEach(awaitable, (p) => Deferred.await(p.deferred!), {
        concurrency: 'unbounded',
        discard: true,
      }).pipe(
        Effect.timeoutOrElse({
          duration: `${budgetMs} millis`,
          orElse: () => Effect.void,
        }),
      );
      waitedMs = Date.now() - waitStartedAt;
      const retry = yield* rescan(new Set(awaitable.map((p) => p.uri)));
      occurrences.push(...retry.occurrences);
      scannedTableCount += retry.scannedTableCount;
      degradedTableCount += retry.degradedTableCount;
      for (const p of retry.pending) {
        incompleteUris.push(p.uri);
        if (p.stale) staleTableCount++;
      }
    }

    return {
      first,
      occurrences,
      scannedTableCount,
      degradedTableCount,
      staleTableCount,
      incompleteUris,
      waitedMs,
    };
  });
