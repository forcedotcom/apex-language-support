/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import type { AssistanceProxy } from '../WorkspaceLoadCoordinator';

/**
 * Typed view of the data-owner queries that request-pool services (rename,
 * references) issue through the worker → coordinator assistance bus.
 *
 * The worker platform owns the transport; it builds a port with
 * {@link createWorkerAssistancePort} and injects it into the services. Services
 * never import worker modules, and run without a port on the coordinator-local
 * path (where these queries are unavailable).
 *
 * Return types are intentionally loose (optional fields, nullable) and match
 * how callers already consume the wire response, so each call site's
 * `?.` / `?? []` handling is unchanged. Every call is blocking and rejects when
 * the assistance bus fails; callers own the fallback/decline policy.
 */
export interface FindOccurrenceCandidatesResult {
  readonly candidates?: Array<{ uri: string; content: string }>;
}

export interface FindReferenceOccurrencesParams {
  readonly symbolName: string;
  readonly symbolKind?: string;
  /** Documents the caller already scanned locally (e.g. the cursor file). */
  readonly excludeUris: string[];
  /** Max time the data owner waits for stale/missing tables to land. */
  readonly readinessBudgetMs?: number;
}

export interface FindReferenceOccurrencesResult {
  readonly occurrences?: Array<{
    uri: string;
    identifierRange: {
      startLine: number;
      startColumn: number;
      endLine: number;
      endColumn: number;
    };
  }>;
  /** Number of documents whose table was not current when the budget ran out. */
  readonly incompleteCount?: number;
  /** A capped sample of those URIs, for diagnostics only. */
  readonly incompleteSampleUris?: string[];
  readonly documentCount?: number;
  readonly scannedTableCount?: number;
  readonly degradedTableCount?: number;
  readonly workspaceLoadActive?: boolean;
}

export interface CheckMemberConflictsParams {
  readonly definingTypeFqn: string;
  readonly newName: string;
  readonly memberKind: 'field' | 'method';
  readonly isRenamedMemberPrivate: boolean;
  readonly currentName?: string;
  readonly signature?: string[];
  readonly isStatic?: boolean;
}

export interface CheckMemberConflictsResult {
  readonly conflict?: boolean;
  readonly conflictingTypeFqn?: string;
  readonly reason?: 'same-type' | 'ancestor' | 'descendant';
}

export interface ResolveMethodRenameFamilyParams {
  readonly definingTypeFqn: string;
  readonly methodName: string;
  readonly signature?: string[];
  readonly isStatic: boolean;
}

export interface ResolveMethodRenameFamilyResult {
  readonly familyFqns?: string[];
  readonly overrideSites?: Array<{
    typeFqn: string;
    fileUri: string;
    /** The site's own raw parameter-type strings (its spelling may differ). */
    signature?: string[];
  }>;
  readonly targetArityAmbiguous?: boolean;
  /**
   * Types proven (on the complete graph) to bind a same-named method outside
   * the family. Omitted when not proven (the pool then stays conservative).
   */
  readonly unrelatedTypeFqns?: string[];
}

export interface WorkerAssistancePort {
  /** Raw bus call, for cross-file substrate queries (`QuerySymbolByName`). */
  readonly transport: AssistanceProxy;
  findOccurrenceCandidates(): Promise<
    FindOccurrenceCandidatesResult | null | undefined
  >;
  findReferenceOccurrences(
    params: FindReferenceOccurrencesParams,
  ): Promise<FindReferenceOccurrencesResult | null | undefined>;
  checkMemberConflicts(
    params: CheckMemberConflictsParams,
  ): Promise<CheckMemberConflictsResult | null>;
  resolveMethodRenameFamily(
    params: ResolveMethodRenameFamilyParams,
  ): Promise<ResolveMethodRenameFamilyResult>;
}

/** Build a {@link WorkerAssistancePort} over a worker assistance transport. */
export const createWorkerAssistancePort = (
  transport: AssistanceProxy,
): WorkerAssistancePort => ({
  transport,
  findOccurrenceCandidates: () =>
    transport('dataOwner:FindOccurrenceCandidates', {}, true) as Promise<
      FindOccurrenceCandidatesResult | null | undefined
    >,
  findReferenceOccurrences: (params) =>
    transport('dataOwner:FindReferenceOccurrences', params, true) as Promise<
      FindReferenceOccurrencesResult | null | undefined
    >,
  checkMemberConflicts: (params) =>
    transport(
      'dataOwner:CheckMemberConflicts',
      params,
      true,
    ) as Promise<CheckMemberConflictsResult | null>,
  resolveMethodRenameFamily: (params) =>
    transport(
      'dataOwner:ResolveMethodRenameFamily',
      params,
      true,
    ) as Promise<ResolveMethodRenameFamilyResult>,
});
