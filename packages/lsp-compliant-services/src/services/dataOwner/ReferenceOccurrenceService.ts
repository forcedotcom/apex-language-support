/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { Effect, type Deferred } from 'effect';
import {
  findOccurrencesInFile,
  type ISymbolManager,
} from '@salesforce/apex-lsp-parser-ast';
import type { FindReferenceOccurrences } from '@salesforce/apex-lsp-shared';
import type { ApexStorageManager } from '../../storage/ApexStorageManager';

/** How the data owner decides whether a stored table reflects the document. */
export interface ReferenceReadiness {
  /**
   * Whether the table for `uri` is not known to be awaiting a merge. This is
   * necessary but not sufficient: the scan also requires the table's document
   * version to equal the stored document's version.
   */
  readonly isCurrent: (uri: string, hasTable: boolean) => boolean;
  /** The latch a pending compile will resolve, when one is armed. */
  readonly pendingLatch: (
    uri: string,
  ) => Deferred.Deferred<void, never> | undefined;
}

export interface PendingDocument {
  readonly uri: string;
  /** Present when an open/change compile is in flight and can be awaited. */
  readonly deferred?: Deferred.Deferred<void, never>;
  /** A table exists but does not match the stored text (not merely absent). */
  readonly stale?: boolean;
}

export interface ReferenceOccurrenceScan {
  readonly occurrences: Array<{
    uri: string;
    identifierRange: {
      startLine: number;
      startColumn: number;
      endLine: number;
      endColumn: number;
    };
  }>;
  /** Documents whose table is not current yet; some may be awaitable. */
  readonly pending: PendingDocument[];
  readonly documentCount: number;
  readonly scannedTableCount: number;
  readonly degradedTableCount: number;
  /**
   * Pending documents whose table existed but did not match the stored text
   * (version differs or is unrecorded). Their ranges are never returned.
   */
  readonly staleTableCount: number;
}

const YIELD_EVERY = 200;

/**
 * Data-owner side of find-references: reads genuine reference occurrences from
 * the parser-built symbol tables the data owner already holds for every stored
 * workspace document. No source text is read or interpreted; only identifier
 * ranges leave the data owner. A table is scanned only when it is provably the
 * one built from the stored text: its document version must equal the stored
 * version (strictly: an older table lags newer text, a newer one means the
 * version counter was reset) and the readiness hook must not know of a pending
 * compile. Anything else is reported as pending, its ranges dropped, so the
 * caller can wait for it or mark the result incomplete.
 */
export class ReferenceOccurrenceService {
  constructor(
    private readonly deps: {
      readonly symbolManager: ISymbolManager;
      readonly storageManager: ApexStorageManager;
      readonly readiness: ReferenceReadiness;
    },
  ) {}

  /**
   * Scan stored documents for the target. When `onlyUris` is given, only those
   * documents are (re)scanned, which is how documents that were pending on the
   * first pass are picked up after their compile lands.
   */
  public scan(
    req: Pick<
      FindReferenceOccurrences,
      'symbolName' | 'symbolKind' | 'excludeUris'
    >,
    onlyUris?: ReadonlySet<string>,
  ) {
    const { symbolManager, storageManager, readiness } = this.deps;
    return Effect.gen(function* () {
      const documents = yield* Effect.promise(() =>
        storageManager.getStorage().getAllDocumentVersions(),
      );
      const excluded = new Set(req.excludeUris);
      const occurrences: ReferenceOccurrenceScan['occurrences'] = [];
      const pending: PendingDocument[] = [];
      let scannedTableCount = 0;
      let degradedTableCount = 0;
      let staleTableCount = 0;
      let visited = 0;

      for (const { uri, version } of documents) {
        if (excluded.has(uri)) continue;
        if (onlyUris && !onlyUris.has(uri)) continue;
        if (++visited % YIELD_EVERY === 0) yield* Effect.yieldNow;

        const table = yield* Effect.promise(() =>
          symbolManager.getSymbolTableForFile(uri),
        );
        const tableMatchesStoredText =
          table !== undefined &&
          table.getMetadata().documentVersion === version;
        if (
          !table ||
          !tableMatchesStoredText ||
          !readiness.isCurrent(uri, true)
        ) {
          if (table && !tableMatchesStoredText) staleTableCount++;
          pending.push({
            uri,
            deferred: readiness.pendingLatch(uri),
            stale: table !== undefined && !tableMatchesStoredText,
          });
          continue;
        }

        scannedTableCount++;
        const metadata = table.getMetadata();
        if (
          metadata.hasErrors ||
          metadata.parseCompleteness === 'incomplete' ||
          metadata.occurrencesIncomplete === true
        ) {
          degradedTableCount++;
        }
        for (const match of findOccurrencesInFile(table, uri, {
          name: req.symbolName,
          kind: req.symbolKind,
        })) {
          occurrences.push({
            uri,
            identifierRange: match.identifierRange,
          });
        }
      }

      const result: ReferenceOccurrenceScan = {
        occurrences,
        pending,
        documentCount: documents.length,
        scannedTableCount,
        degradedTableCount,
        staleTableCount,
      };
      return result;
    });
  }
}
