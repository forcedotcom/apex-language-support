/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

/**
 * Workspace-wide occurrence resolution for find-references: recompile the
 * cursor file, resolve the target under the cursor, read the cursor file's
 * occurrences from its own full-detail symbol table, then ask the data owner
 * for the occurrences it already holds in its parser-built symbol tables for
 * every other workspace file. All semantic facts come from the parser and
 * symbol tables; no source text is scanned and no file is re-parsed here.
 */

import { Effect } from 'effect';
import { findOccurrencesInFile } from '@salesforce/apex-lsp-parser-ast';
import {
  getLogger,
  type WorkspaceIncompleteReason,
} from '@salesforce/apex-lsp-shared';
import type { WorkerAssistancePort } from '../assistance/WorkerAssistancePort';
import {
  targetSymbolForCursor,
  type CursorOccurrence,
  type SymbolManagerHost,
} from '../cursor/cursorResolution';
import {
  loadReferencedTypesForFile,
  recompileCursorFileAtFullDetail,
} from '../cursor/crossFileResolution';
import type { PositionReq } from '../cursor/requestTypes';

/** How long the data owner waits for stale/missing tables before reporting them. */
const WORKSPACE_READINESS_BUDGET_MS = 2000;

/**
 * Completeness of a find-references result. `partial` is a telemetry/log
 * signal only (LSP has no incomplete marker): some workspace files were not
 * current, a table came from a parse with errors, a workspace load was still
 * running, or the cursor file itself parsed incompletely.
 */
export function classifyReferencesOutcome(input: {
  readonly incompleteCount: number;
  readonly degradedTableCount: number;
  readonly workspaceLoadActive: boolean;
  readonly cursorDegraded?: boolean;
  /**
   * What the coordinator knew when it dispatched the request (load state,
   * ingestion, how the bounded wait ended). The data owner cannot observe
   * these, so any entry makes the result partial.
   */
  readonly coordinatorIncompleteReasons?: readonly string[];
}): 'complete' | 'partial' {
  return input.incompleteCount > 0 ||
    input.degradedTableCount > 0 ||
    input.workspaceLoadActive ||
    input.cursorDegraded === true ||
    (input.coordinatorIncompleteReasons?.length ?? 0) > 0
    ? 'partial'
    : 'complete';
}

type CoordinatorReasons = {
  readonly workspaceIncompleteReasons?: readonly WorkspaceIncompleteReason[];
};

/** Targets that cannot be referenced from another file. */
const FILE_LOCAL_KINDS: ReadonlySet<string> = new Set([
  'variable',
  'parameter',
]);

/**
 * The resolved target symbol plus every occurrence of it across the workspace,
 * as produced by {@link resolveOccurrencesForCursor}. `null` occurrences here
 * never happen — the helper returns the whole struct as `null` instead — but
 * the shape keeps target + occurrences together for the caller.
 */
export type CursorOccurrenceResolution = {
  target: { name: string; kind?: string };
  occurrences: CursorOccurrence[];
  /**
   * `partial` when some workspace files could not be consulted (stale or
   * missing table, or the data-owner query failed); the occurrences returned
   * are still genuine, but may be incomplete.
   */
  outcome: 'complete' | 'partial';
};

/**
 * Cursor→occurrences core for find-references. Runs, in order:
 *
 *   1. recompile the cursor file at full detail (so in-body usages resolve),
 *      aborting when there's no text to compile;
 *   2. resolve the cursor position → target symbol name + kind
 *      ({@link targetSymbolForCursor});
 *   3. read the cursor file's occurrences from its own full-detail table;
 *   4. unless the target is file-local (variable/parameter), ask the data
 *      owner for the occurrences held in its symbol tables for every other
 *      workspace file (`FindReferenceOccurrences`).
 *
 * Returns the target + its occurrences, or `null` when the cursor can't be
 * resolved (no text / no target). Result assembly is left to the caller: it
 * maps occurrences to an LSP `Location[]` and adds the declaration when
 * `includeDeclaration` is set.
 */
export async function resolveOccurrencesForCursor(
  svc: SymbolManagerHost,
  port: WorkerAssistancePort,
  req: PositionReq & CoordinatorReasons,
  logPrefix = 'OCCURRENCES',
): Promise<CursorOccurrenceResolution | null> {
  return Effect.runPromise(
    resolveOccurrencesForCursorEffect(svc, port, req, logPrefix),
  );
}

// One parser-owned pipeline for traced requests and existing async callers.
export function resolveOccurrencesForCursorEffect(
  svc: SymbolManagerHost,
  port: WorkerAssistancePort,
  req: PositionReq & CoordinatorReasons,
  logPrefix = 'OCCURRENCES',
): Effect.Effect<CursorOccurrenceResolution | null> {
  return Effect.gen(function* () {
    const cursorRecompiled = yield* Effect.gen(function* () {
      const recompiled = yield* Effect.promise(() =>
        recompileCursorFileAtFullDetail(
          svc,
          req.textDocument.uri,
          req.content,
          { resolveCrossFileReferences: false },
        ),
      );
      yield* Effect.annotateCurrentSpan({
        'references.content_chars': req.content?.length ?? 0,
        'references.cursor_recompiled': recompiled,
        'references.outcome': recompiled
          ? 'compiled'
          : typeof req.content === 'string'
            ? 'not-compiled'
            : 'no-text',
      });
      return recompiled;
    }).pipe(Effect.withSpan('references.cursor.compile'));
    if (!cursorRecompiled && typeof req.content !== 'string') {
      getLogger().warn(
        () =>
          `[${logPrefix}] No document text for ${req.textDocument.uri}; ` +
          'cursor file cannot be recompiled at full detail, so position ' +
          'resolution cannot succeed. Aborting with no result.',
      );
      yield* Effect.annotateCurrentSpan('references.outcome', 'no-text');
      return null;
    }
    const target = yield* Effect.gen(function* () {
      // Load parser-declared dependencies before binding the cursor identity.
      yield* Effect.promise(() =>
        loadReferencedTypesForFile(svc, req.textDocument.uri, port.transport),
      );
      const target = yield* Effect.promise(() =>
        targetSymbolForCursor(svc, req.textDocument.uri, req.position),
      );
      yield* Effect.annotateCurrentSpan(
        'references.outcome',
        target?.name ? 'resolved' : 'no-target',
      );
      return target;
    }).pipe(Effect.withSpan('references.cursor.prerequisites'));
    getLogger().info(
      () =>
        `[${logPrefix}] target: name=${target?.name ?? '<none>'} ` +
        `kind=${target?.kind ?? '<none>'}`,
    );
    if (!target?.name) {
      yield* Effect.annotateCurrentSpan('references.outcome', 'no-target');
      return null;
    }

    const { found: cursorOccurrences, cursorDegraded } = yield* Effect.gen(
      function* () {
        const table = yield* Effect.promise(() =>
          svc.symbolManager.getSymbolTableForFile(req.textDocument.uri),
        );
        const cursorMetadata = table?.getMetadata();
        const cursorDegraded =
          cursorMetadata?.hasErrors === true ||
          cursorMetadata?.parseCompleteness === 'incomplete' ||
          cursorMetadata?.occurrencesIncomplete === true;
        const found: CursorOccurrence[] = table
          ? findOccurrencesInFile(table, req.textDocument.uri, target).map(
              (m) => ({ uri: m.uri, identifierRange: m.identifierRange }),
            )
          : [];
        yield* Effect.annotateCurrentSpan({
          'references.occurrence_count': found.length,
          'references.cursor_degraded': cursorDegraded,
          'references.outcome': table ? 'scanned' : 'no-table',
        });
        return { found, cursorDegraded };
      },
    ).pipe(Effect.withSpan('references.cursor.occurrences'));

    const workspace = yield* Effect.gen(function* () {
      if (target.kind && FILE_LOCAL_KINDS.has(target.kind)) {
        yield* Effect.annotateCurrentSpan(
          'references.outcome',
          'skipped-local',
        );
        return {
          occurrences: [] as CursorOccurrence[],
          outcome: classifyReferencesOutcome({
            incompleteCount: 0,
            degradedTableCount: 0,
            workspaceLoadActive: false,
            cursorDegraded,
          }),
        };
      }
      const coordinatorIncompleteReasons = req.workspaceIncompleteReasons ?? [];
      const response = yield* Effect.tryPromise(() =>
        port.findReferenceOccurrences({
          symbolName: target.name,
          symbolKind: target.kind,
          excludeUris: [req.textDocument.uri],
          readinessBudgetMs: WORKSPACE_READINESS_BUDGET_MS,
        }),
      ).pipe(
        Effect.catch((error) => {
          getLogger().warn(
            () =>
              `[${logPrefix}] data-owner occurrence query failed; returning ` +
              `cursor-file occurrences only: ${error}`,
          );
          return Effect.succeed(null);
        }),
      );
      if (!response) {
        yield* Effect.annotateCurrentSpan({
          'references.occurrence_count': 0,
          'references.incomplete_count': 0,
          'references.degraded_count': 0,
          'references.coordinator_incomplete_reasons':
            coordinatorIncompleteReasons.join(',') || 'none',
          'references.outcome': 'partial',
        });
        return {
          occurrences: [] as CursorOccurrence[],
          outcome: 'partial' as const,
        };
      }
      const occurrences = (response.occurrences ?? []).map((o) => ({
        uri: o.uri,
        identifierRange: o.identifierRange,
      }));
      const incompleteCount = response.incompleteCount ?? 0;
      const degradedTableCount = response.degradedTableCount ?? 0;
      // A workspace load still in flight means files that reference the
      // target may not have been stored yet: the result cannot be complete.
      const workspaceLoadActive = response.workspaceLoadActive === true;
      const outcome = classifyReferencesOutcome({
        incompleteCount,
        degradedTableCount,
        workspaceLoadActive,
        cursorDegraded,
        coordinatorIncompleteReasons,
      });
      if (outcome === 'partial') {
        getLogger().warn(
          () =>
            `[${logPrefix}] result is partial: ${incompleteCount} workspace ` +
            `file(s) without a current symbol table, ${degradedTableCount} ` +
            'table(s) from a parse with errors, workspace load active: ' +
            `${workspaceLoadActive}, cursor file degraded: ${cursorDegraded}, ` +
            'coordinator reasons: ' +
            `${coordinatorIncompleteReasons.join(',') || 'none'}`,
        );
        if (incompleteCount > 0) {
          getLogger().debug(
            () =>
              `[${logPrefix}] incomplete sample (${(response.incompleteSampleUris ?? []).length} ` +
              `of ${incompleteCount}): ${(response.incompleteSampleUris ?? []).join(', ')}`,
          );
        }
      }
      yield* Effect.annotateCurrentSpan({
        'references.occurrence_count': occurrences.length,
        'references.incomplete_count': incompleteCount,
        'references.degraded_count': degradedTableCount,
        'references.cursor_degraded': cursorDegraded,
        'references.coordinator_incomplete_reasons':
          coordinatorIncompleteReasons.join(',') || 'none',
        'references.outcome': outcome,
      });
      return { occurrences, outcome };
    }).pipe(Effect.withSpan('references.workspace.query'));

    const occurrences = [...cursorOccurrences, ...workspace.occurrences];
    getLogger().info(
      () =>
        `[${logPrefix}] ${occurrences.length} occurrence(s) ` +
        `(${cursorOccurrences.length} cursor file, ` +
        `${workspace.occurrences.length} workspace; ${workspace.outcome})`,
    );
    return {
      target: { name: target.name, kind: target.kind },
      occurrences,
      outcome: workspace.outcome,
    };
  });
}
