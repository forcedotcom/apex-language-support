/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { Effect } from 'effect';
import {
  getLogger,
  type FindOccurrenceCandidates,
} from '@salesforce/apex-lsp-shared';
import type { ISymbolManager } from '@salesforce/apex-lsp-parser-ast';
import type { ApexStorageManager } from '../../storage/ApexStorageManager';

/**
 * Data-owner side of rename candidate discovery: returns ALL stored workspace
 * documents for the request-pool worker to parse and scan. Find-references does
 * not use this path; it reads occurrences from the data owner's symbol tables
 * (see ReferenceOccurrenceService). Reached over the worker assistance bus; the
 * worker platform owns queueing and tracing.
 */
export class OccurrenceCandidateService {
  constructor(
    private readonly deps: {
      readonly symbolManager: ISymbolManager;
      readonly storageManager: ApexStorageManager;
    },
  ) {}

  public findOccurrenceCandidates(_req: FindOccurrenceCandidates) {
    const svc = this.deps;
    return Effect.gen(function* () {
      // The returned document set is treated by rename as the COMPLETE
      // reference set: the caller parses each candidate and the rename
      // proceeds on the result. During an active workspace-load session the
      // store holds only a PARTIAL workspace — files that reference the symbol
      // may not have arrived yet — so returning the current store would let a
      // rename edit a declaration while leaving those not-yet-loaded
      // references dangling. Fail closed (as CheckMemberConflicts already
      // does) so the rename declines and preserves uncertainty.
      if (svc.symbolManager.isWorkspaceLoadSessionActive()) {
        yield* Effect.annotateCurrentSpan(
          'references.outcome',
          'incomplete-workspace',
        );
        return yield* Effect.fail({
          _tag: 'FindOccurrenceCandidatesError' as const,
          message:
            'Workspace load session still active; the stored document ' +
            'set is incomplete, so a complete reference set for rename ' +
            'cannot be guaranteed.',
        });
      }

      // Rename candidate discovery must not depend on any prefilter: a false
      // negative would silently drop a file and dangle a reference after the
      // declaration renames. The caller parses every returned doc and
      // declines on any unprovable reference, so returning ALL stored docs is
      // correct-by-construction.
      const candidates = yield* Effect.promise(() =>
        svc.storageManager.getStorage().getAllDocumentContents(),
      );
      getLogger().info(
        () => `[RENAME] FindOccurrenceCandidates: ${candidates.length} docs`,
      );
      yield* Effect.annotateCurrentSpan({
        'references.document_count': candidates.length,
        'references.candidate_count': candidates.length,
        'references.content_chars': candidates.reduce(
          (sum, candidate) => sum + candidate.content.length,
          0,
        ),
        'references.outcome': candidates.length > 0 ? 'found' : 'empty',
      });
      return { candidates };
    });
  }
}
