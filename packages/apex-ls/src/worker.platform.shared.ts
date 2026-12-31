/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

/**
 * Platform-neutral worker logic shared by worker.platform.ts (Node) and
 * worker.platform.web.ts (Web/browser). Each entry file imports this module
 * with an explicit .ts extension — required because integration tests spawn
 * the entry files directly via tsx in a worker_threads subprocess, and tsx
 * cannot resolve bare relative specifiers in that context.
 *
 * Platform-specific values this module needs (coordinator assistance
 * transport, workerId, resource loader layer factory) are injected by each
 * shell via the setter functions below, called once at module load.
 */

import type { TextDocument } from 'vscode-languageserver-textdocument';
import { Cause, Deferred, Effect, Schema } from 'effect';
import {
  WorkerInit,
  PingWorker,
  WorkerRemoteStdlibWarmup,
  DataOwnerPreloadStandardNamespaces,
  QuerySymbolSubset,
  AwaitSymbolReadiness,
  UpdateSymbolSubset,
  InstallSObjectArtifacts,
  ResolveDepUris,
  ResolveDependentUris,
  WorkspaceBatchIngest,
  WorkspaceBatchCompileOnDataOwner,
  BeginWorkspaceLoadSession,
  DrainDeferredReferences,
  CompileDocument,
  CompileApexFile,
  InitializeCompilationWorker,
  ResourceLoaderGetSymbolTable,
  ResourceLoaderGetSymbolTables,
  ResourceLoaderGetFile,
  ResourceLoaderResolveClass,
  ResourceLoaderGetStandardNamespaces,
  DispatchDocumentOpen,
  DispatchDocumentChange,
  DispatchDocumentSave,
  DispatchDocumentClose,
  DispatchFilesDeleted,
  DispatchUriSchemeEvicted,
  DispatchFilesRenamed,
  DispatchFilesCreated,
  EvictFiles,
  DispatchHover,
  DispatchDefinition,
  DispatchCompletion,
  DispatchSignatureHelp,
  DispatchCodeAction,
  DispatchReferences,
  DispatchRename,
  DispatchPrepareRename,
  DispatchImplementation,
  DispatchDocumentSymbol,
  DispatchSemanticTokens,
  DispatchFoldingRange,
  DispatchCodeLens,
  DispatchDiagnostic,
  DispatchCrossFileEnrichment,
  DispatchGenericLspRequest,
  QueryGraphData,
  QueryDebuggerMetadata,
  DataOwnerQuerySymbolByName,
  CheckMemberConflicts,
  FindOccurrenceCandidates,
  FindReferenceOccurrences,
  ResolveMethodRenameFamily,
  WIRE_PROTOCOL_VERSION,
  sampleIncompleteUris,
  ApexCapabilitiesManager,
  ApexSettingsManager,
  getLogger,
  textFingerprint,
  type LineBreakpointInfo,
  type ExceptionBreakpointInfo,
} from '@salesforce/apex-lsp-shared';
import {
  DocumentLifecycleState,
  FileLifecycleService,
  evictFilesFromRequestWorker,
  getDocumentStateCache,
  getLspRequestPreparationPolicy,
  isSearchingHover,
  type DataOwnerServices,
  type LSPRequestType,
  type LspRequestPreparationPolicy,
  type RequestServices,
  type CursorOccurrenceResolution,
  createWorkerAssistancePort,
  resolveOccurrencesForCursor as coreResolveOccurrencesForCursor,
  fullDetailCursorBySymbolManager,
  referenceIdentity,
  exactCursorReference,
  resolveCursorSymbol,
  declaringFileForCursorSymbol,
  targetSymbolForCursor,
  declarationLocationForCursor,
  fieldDeclarationRangeFromParse,
  fieldRenameDeclarationDecision,
  methodDeclarationRangeFromParse,
  classifyReferencesOutcome,
  type OccurrenceRange,
  type CursorOccurrence,
} from '@salesforce/apex-lsp-compliant-services';
import type {
  ApexSymbol,
  SymbolCollectionLevel,
  SerializedSymbolTableData,
} from '@salesforce/apex-lsp-parser-ast';
import {
  composeSObjectSymbolTable,
  ownerUriForSObject,
  STANDARD_APEX_LIBRARY_URI,
  SymbolTable,
} from '@salesforce/apex-lsp-parser-ast';
import {
  CompilationWorkerPool,
  type CompilationWorkerPoolService,
} from './compiler/CompilationWorkerPool.ts';
import {
  createCompilationWorkerHandlers,
  reconstructCompiledSymbolTable,
} from './compiler/CompilationWorkerHandler.ts';
import { runWorkspaceCompilationPipeline } from './compiler/WorkspaceCompilationPipeline.ts';
import {
  clearSymbolStateForUri,
  recordSymbolStateEvent,
  selectSymbolStateReference,
  type SymbolStateReference,
  type SymbolStateSpanAttributes,
  type SymbolStateSymbol,
} from './server/SymbolStateFlightRecorder.ts';
import {
  assignedRole,
  setAssignedRole,
  guardRole,
  LOG_LEVEL_PRIORITY,
  currentWorkerLogLevel,
  setWorkerLogLevel,
  effectLogLevelToWire,
  setAssistanceTransport,
  requestCoordinatorAssistancePromiseShared,
  workerTracingHooks,
  setWorkerTracingHooks,
  workerId,
  setWorkerId,
  makeResourceLoaderRemoteLayer,
  setResourceLoaderLayerFactory,
  warmRemoteStdlibNamespaceCacheShared,
  setWarmRemoteStdlibNamespaceCache,
} from './worker/runtimeContext.ts';
import {
  dataOwnerRead,
  dataOwnerWrite,
  readinessLatches,
  armReadiness,
  resolveReadiness,
  clearReadiness,
  symbolsAreCurrent,
  markIngestPending,
  ingestPendingSession,
  settleIngest,
  failIngestSession,
  clearIngestPending,
  dataOwnerReferenceReadiness,
  type DOQueueItem,
  type DOQueues,
  type ReadinessLatch,
} from './worker/dataOwnerQueue.ts';
import { collectOccurrencesWithReadiness } from './worker/referenceOccurrenceReadiness.ts';
import {
  completionResultForWire,
  type PositionReq,
  type DocOnlyReq,
  type DocWithContentReq,
  type RefsReq,
  type RenameReq,
  type CompletionReq,
  type SignatureHelpReq,
  type CodeActionReq,
} from './worker/requestTypes.ts';
import {
  resolveMissingNamesViaDataOwner,
  hasCompleteLocalSymbolTable,
  hasCompleteLocalSObjectTable,
  recompileCursorFileAtFullDetail,
  loadReferencedTypesForFile,
} from './worker/crossFileResolution.ts';

// Cross-file resolution substrate lives in ./worker/crossFileResolution.ts.
// Re-exported here to preserve the public surface consumed by the platform
// shells and tests.
export {
  resolveMissingNamesViaDataOwner,
  recompileCursorFileAtFullDetail,
  loadReferencedTypesForFile,
};

// Cursor / occurrence / declaration-range resolution substrate lives in
// @salesforce/apex-lsp-compliant-services. Re-exported here to preserve the public
// surface consumed by the platform shells and tests.
export {
  exactCursorReference,
  resolveCursorSymbol,
  declaringFileForCursorSymbol,
  targetSymbolForCursor,
  declarationLocationForCursor,
  fieldDeclarationRangeFromParse,
  fieldRenameDeclarationDecision,
  methodDeclarationRangeFromParse,
};
export type { OccurrenceRange, CursorOccurrence };

// ---------------------------------------------------------------------------
// Schema union of all coordinator → worker requests
// WorkerAssistanceRequest excluded: it flows worker → coordinator
// ---------------------------------------------------------------------------

export const AllWorkerRequests = Schema.Union([
  WorkerInit,
  PingWorker,
  WorkerRemoteStdlibWarmup,
  DataOwnerPreloadStandardNamespaces,
  QuerySymbolSubset,
  AwaitSymbolReadiness,
  UpdateSymbolSubset,
  InstallSObjectArtifacts,
  ResolveDepUris,
  ResolveDependentUris,
  WorkspaceBatchIngest,
  WorkspaceBatchCompileOnDataOwner,
  BeginWorkspaceLoadSession,
  DrainDeferredReferences,
  QueryGraphData,
  QueryDebuggerMetadata,
  DataOwnerQuerySymbolByName,
  CheckMemberConflicts,
  FindOccurrenceCandidates,
  FindReferenceOccurrences,
  ResolveMethodRenameFamily,
  CompileDocument,
  ResourceLoaderGetSymbolTable,
  ResourceLoaderGetSymbolTables,
  ResourceLoaderGetFile,
  ResourceLoaderResolveClass,
  ResourceLoaderGetStandardNamespaces,
  DispatchDocumentOpen,
  DispatchDocumentChange,
  DispatchDocumentSave,
  DispatchDocumentClose,
  DispatchFilesDeleted,
  DispatchFilesRenamed,
  DispatchFilesCreated,
  DispatchUriSchemeEvicted,
  DispatchHover,
  DispatchDefinition,
  DispatchCompletion,
  DispatchSignatureHelp,
  DispatchCodeAction,
  DispatchReferences,
  DispatchRename,
  DispatchPrepareRename,
  DispatchImplementation,
  DispatchDocumentSymbol,
  DispatchSemanticTokens,
  DispatchFoldingRange,
  DispatchCodeLens,
  DispatchDiagnostic,
  DispatchCrossFileEnrichment,
  DispatchGenericLspRequest,
  EvictFiles,
  InitializeCompilationWorker,
  CompileApexFile,
]);

// ---------------------------------------------------------------------------
// Minimal document interface matching the subset of TextDocument used
// by storage/processing services. Avoids importing the full
// vscode-languageserver-textdocument package in worker context.
// ---------------------------------------------------------------------------

export interface WorkerDocument
  extends
    Pick<TextDocument, 'uri' | 'languageId' | 'version' | 'getText'>,
    Partial<Pick<TextDocument, 'offsetAt' | 'positionAt'>> {
  readonly namespace?: string;
  // Position/offset helpers. Completion (analyzeCompletionContext,
  // GeneralCompletionStrategy.getWordAtPosition) calls document.offsetAt(); a
  // bare object without it throws "offsetAt is not a function" and the request
  // returns zero items. These are optional so existing minimal WorkerDocuments
  // (hover/documentSymbol only use getText()) keep compiling; makeWorkerDocument
  // supplies real implementations for the enrichment path.
  offsetAt?(position: { line: number; character: number }): number;
  positionAt?(offset: number): { line: number; character: number };
}

/**
 * Build a WorkerDocument backed by `content` with working offsetAt/positionAt
 * helpers. The worker deliberately avoids importing the full
 * vscode-languageserver-textdocument package (see WorkerDocument), so we compute
 * line/character⇄offset from the text directly. Newlines are counted as part of
 * the preceding line (matching TextDocument's line-start indexing), so an
 * offset/position round-trips for the line/character values the LSP hands us.
 */
export function makeWorkerDocument(
  uri: string,
  content: string,
  version = 0,
): WorkerDocument {
  // Offsets of the first character of each line. lineStarts[0] === 0.
  const lineStarts: number[] = [0];
  for (let i = 0; i < content.length; i++) {
    if (content.charCodeAt(i) === 10 /* \n */) {
      lineStarts.push(i + 1);
    }
  }
  const offsetAt = (position: { line: number; character: number }): number => {
    const line = Math.max(0, Math.min(position.line, lineStarts.length - 1));
    const lineStart = lineStarts[line];
    const lineEnd =
      line + 1 < lineStarts.length ? lineStarts[line + 1] : content.length;
    const maxChar = lineEnd - lineStart;
    return lineStart + Math.max(0, Math.min(position.character, maxChar));
  };
  return {
    uri,
    languageId: 'apex',
    version,
    getText: (range) =>
      range
        ? content.substring(offsetAt(range.start), offsetAt(range.end))
        : content,
    offsetAt,
    positionAt: (offset) => {
      const clamped = Math.max(0, Math.min(offset, content.length));
      // Binary search for the line whose start is the greatest ≤ clamped.
      let low = 0;
      let high = lineStarts.length - 1;
      while (low < high) {
        const mid = Math.floor((low + high + 1) / 2);
        if (lineStarts[mid] <= clamped) {
          low = mid;
        } else {
          high = mid - 1;
        }
      }
      return { line: low, character: clamped - lineStarts[low] };
    },
  };
}

/** Parser-owned plain-data view safe for the structured-clone worker contract. */
function symbolTableForWire(
  symbolTable: SymbolTable,
): SerializedSymbolTableData {
  return {
    symbols: symbolTable.getAllSymbols(),
    references: symbolTable.getAllReferences(),
    hierarchicalReferences: symbolTable.getAllHierarchicalReferences(),
    occurrenceReferences: symbolTable.getOccurrenceReferences(),
    metadata: symbolTable.getMetadata(),
    fileUri: symbolTable.getFileUri(),
  };
}

// ---------------------------------------------------------------------------
// Worker runtime context (mutable singletons + platform DI shims)
//
// Definitions live in ./worker/runtimeContext.ts and are imported at the top
// of this module for local use. Re-exported here to preserve the public
// surface consumed by the platform shells (worker.platform.ts / .web.ts) and
// the tests that import them.
// ---------------------------------------------------------------------------

export {
  assignedRole,
  setAssignedRole,
  guardRole,
  LOG_LEVEL_PRIORITY,
  currentWorkerLogLevel,
  setWorkerLogLevel,
  effectLogLevelToWire,
  setAssistanceTransport,
  requestCoordinatorAssistancePromiseShared,
  setWorkerTracingHooks,
  workerId,
  setWorkerId,
  setResourceLoaderLayerFactory,
  setWarmRemoteStdlibNamespaceCache,
};

type SymbolStateRecorderDetail = 'off' | 'summary' | 'full';

function symbolStateRecorderDetail(): SymbolStateRecorderDetail {
  return ((globalThis as Record<string, unknown>)
    .__apexWorkerInitSymbolStateRecorderDetail ??
    'off') as SymbolStateRecorderDetail;
}

function symbolStateTracingEnabled(): boolean {
  return symbolStateRecorderDetail() !== 'off';
}

type SymbolStateTableSnapshot = {
  readonly detailLevel: string | null;
  readonly tableVersion?: number;
  readonly parseCompleteness: string;
  readonly symbolCount: number;
  readonly referenceCount: number;
  readonly symbols?: readonly unknown[];
  readonly references?: readonly SymbolStateReference[];
  readonly cursorReferences: readonly SymbolStateReference[];
  readonly cursorSymbols: readonly SymbolStateSymbol[];
  readonly cursorPosition?: {
    readonly line: number;
    readonly character: number;
  };
};

function compactSymbolForState(symbol: unknown): unknown {
  const value = symbol as {
    id?: string;
    name?: string;
    kind?: unknown;
    parentId?: string | null;
    location?: unknown;
  };
  return {
    id: value.id,
    name: value.name,
    kind: String(value.kind ?? ''),
    parentId: value.parentId,
    location: value.location,
  };
}

function compactReferenceForState(reference: unknown): SymbolStateReference {
  const value = reference as {
    name?: string;
    context?: string | number;
    resolvedSymbolId?: string;
    location?: { identifierRange?: unknown };
    semanticContext?: unknown;
    chainNodes?: readonly unknown[];
  };
  return {
    name: value.name,
    context: value.context,
    range: value.location?.identifierRange,
    resolvedSymbolId: value.resolvedSymbolId,
    semanticContext: value.semanticContext,
    chainNodes: value.chainNodes?.map(compactReferenceForState),
  };
}

async function captureSymbolStateTable(
  svc: RequestServices | DataOwnerServices,
  uri: string,
  position?: { line: number; character: number },
  detail: Exclude<
    SymbolStateRecorderDetail,
    'off'
  > = symbolStateRecorderDetail() as Exclude<SymbolStateRecorderDetail, 'off'>,
): Promise<SymbolStateTableSnapshot> {
  const table = await svc.symbolManager.getSymbolTableForFile(uri);
  if (!table) {
    return {
      detailLevel: null,
      tableVersion: undefined,
      parseCompleteness: 'unknown',
      symbolCount: 0,
      referenceCount: 0,
      ...(detail === 'full' ? { symbols: [], references: [] } : {}),
      cursorReferences: [],
      cursorSymbols: [],
      cursorPosition: position
        ? { line: position.line + 1, character: position.character }
        : undefined,
    };
  }
  const tableSymbols = table.getAllSymbols();
  const tableReferences = table.getAllReferences();
  const parserPosition = position
    ? { line: position.line + 1, character: position.character }
    : undefined;
  const cursorReferences = parserPosition
    ? table
        .getReferencesAtPosition(parserPosition)
        .map(compactReferenceForState)
    : [];
  const cursorSymbols = parserPosition
    ? tableSymbols
        .filter((symbol) =>
          positionInParserRange(
            parserPosition,
            symbol.location?.identifierRange,
          ),
        )
        .map((symbol) => ({
          id: symbol.id,
          name: symbol.name,
          kind: String(symbol.kind),
          range: symbol.location?.identifierRange,
        }))
    : [];
  const metadata = table.getMetadata();
  return {
    detailLevel: table.getDetailLevel(),
    tableVersion: metadata.documentVersion,
    parseCompleteness: metadata.parseCompleteness,
    symbolCount: tableSymbols.length,
    referenceCount: tableReferences.length,
    ...(detail === 'full'
      ? {
          symbols: tableSymbols.map(compactSymbolForState),
          references: tableReferences.map(compactReferenceForState),
        }
      : {}),
    cursorReferences,
    cursorSymbols,
    cursorPosition: parserPosition,
  };
}

function symbolStateAttributes(
  input: (
    detail: Exclude<SymbolStateRecorderDetail, 'off'>,
  ) => Parameters<typeof recordSymbolStateEvent>[0],
): SymbolStateSpanAttributes {
  const detail = symbolStateRecorderDetail();
  return detail === 'off' ? {} : recordSymbolStateEvent(input(detail));
}

export interface StandardNamespacePreloadResult {
  readonly namespaces: readonly string[];
  readonly loadedClasses: number;
  readonly totalClasses: number;
  readonly missingNamespaces: readonly string[];
  readonly failedClasses: readonly string[];
}

/**
 * Load configured stdlib namespaces into the DataOwner's authoritative graph.
 *
 * The ResourceLoaderService namespace map must already be warm. Keeping this
 * operation in the DataOwner avoids populating a coordinator-local graph that
 * worker-backed LSP requests never read.
 */
export async function preloadStandardNamespaces(
  svc: DataOwnerServices,
  configuredNamespaces: readonly string[],
): Promise<StandardNamespacePreloadResult> {
  const available = svc.stdlibProvider.getStandardNamespaces();
  const availableByLowerName = new Map(
    [...available.entries()].map(([namespace, classes]) => [
      namespace.toLowerCase(),
      { namespace, classes },
    ]),
  );

  const requested =
    configuredNamespaces.includes('*') && available.size > 0
      ? [...available.keys()]
      : configuredNamespaces;
  const selected = new Map<string, { namespace: string; classes: string[] }>();
  const missingNamespaces: string[] = [];

  for (const requestedNamespace of requested) {
    const match = availableByLowerName.get(requestedNamespace.toLowerCase());
    if (!match) {
      missingNamespaces.push(requestedNamespace);
      continue;
    }
    selected.set(match.namespace.toLowerCase(), match);
  }

  if (configuredNamespaces.includes('*') && available.size === 0) {
    missingNamespaces.push('*');
  }

  let loadedClasses = 0;
  let totalClasses = 0;
  const failedClasses: string[] = [];
  const classesToLoad: Array<{
    classPath: string;
    fqn: string;
  }> = [];

  for (const { namespace, classes } of selected.values()) {
    for (const classFile of classes) {
      if (!classFile.toLowerCase().endsWith('.cls')) {
        continue;
      }
      const className = classFile.replace(/\.cls$/i, '');
      classesToLoad.push({
        classPath: `${namespace}/${classFile}`,
        fqn: `${namespace}.${className}`,
      });
    }
  }

  totalClasses = classesToLoad.length;
  const serializedTables =
    classesToLoad.length === 0
      ? {}
      : ((await requestCoordinatorAssistancePromiseShared(
          'resourceLoader:getSymbolTables',
          { classPaths: classesToLoad.map(({ classPath }) => classPath) },
          true,
        )) as Record<string, unknown | null>);

  for (const { classPath, fqn } of classesToLoad) {
    const serialized = serializedTables[classPath];
    if (!serialized) {
      failedClasses.push(fqn);
      continue;
    }
    try {
      const table = SymbolTable.fromJSON(serialized);
      await Effect.runPromise(
        svc.symbolManager.addSymbolTable(
          table,
          `${STANDARD_APEX_LIBRARY_URI}/${classPath}`,
        ),
      );
      loadedClasses++;
    } catch {
      failedClasses.push(fqn);
    }
  }

  return {
    namespaces: [...selected.values()].map(({ namespace }) => namespace),
    loadedClasses,
    totalClasses,
    missingNamespaces,
    failedClasses,
  };
}

// ---------------------------------------------------------------------------
// Data-owner concurrency substrate (tiered queue + readiness latches)
//
// Definitions live in ./worker/dataOwnerQueue.ts and are imported at the top
// of this module. Re-exported here to preserve the public surface consumed by
// the handlers and tests.
// ---------------------------------------------------------------------------

export {
  dataOwnerRead,
  dataOwnerWrite,
  readinessLatches,
  armReadiness,
  resolveReadiness,
  clearReadiness,
  symbolsAreCurrent,
};
export type { DOQueueItem, DOQueues, ReadinessLatch };

// ---------------------------------------------------------------------------
// Handler factories & request types
//
// The outer shell (guardRole → dataOwnerWrite/ensureRequestServices) is
// identical across handlers; each factory captures the shared shell and
// leaves the caller to supply only the unique body logic.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Data-owner document handler factory
//
// The outer shell (guardRole → dataOwnerWrite → ensureDataOwnerServices)
// is identical for all document mutation handlers. The factory captures
// this; each handler only provides its unique body logic.
// ---------------------------------------------------------------------------

/**
 * True (and annotated on the current span) when a document mutation was
 * stamped before a close the data owner has already applied (W-23631139). The
 * coordinator stamps open/change/save with the editor-session epoch current at
 * receipt; debouncing and queue priorities can deliver it after the close (and
 * even after a reopen), where applying it would resurrect the closed URI with
 * edited text. Callers return `{ accepted: false }`, which also makes the
 * coordinator skip the follow-up compile.
 */
function rejectStaleSessionMutation(
  phase: string,
  req: { readonly uri: string; readonly sessionEpoch?: number },
  options: { readonly rejectDeleted?: boolean } = {},
): Effect.Effect<boolean> {
  return Effect.gen(function* () {
    const lifecycle = DocumentLifecycleState.getInstance();
    if (options.rejectDeleted && lifecycle.isDeleted(req.uri)) {
      // Tombstoned by a workspace delete/rename (W-23631139): a debounced or
      // in-flight change must not bring the file back.
      yield* Effect.annotateCurrentSpan(
        'document.lifecycle_outcome',
        'rejected-deleted',
      );
      yield* Effect.logDebug(
        `[DATA-OWNER] ${phase}: dropped mutation for deleted ${req.uri}`,
      );
      return true;
    }
    if (!lifecycle.isStaleSessionEpoch(req.uri, req.sessionEpoch)) {
      return false;
    }
    yield* Effect.annotateCurrentSpan({
      'document.lifecycle_outcome': 'rejected-stale-session',
      'document.session_epoch': req.sessionEpoch ?? -1,
      'document.closed_epoch': lifecycle.currentSessionEpoch(req.uri),
    });
    yield* Effect.logDebug(
      `[DATA-OWNER] ${phase}: dropped stale mutation for ${req.uri} ` +
        `(session epoch ${req.sessionEpoch} < closed epoch ` +
        `${lifecycle.currentSessionEpoch(req.uri)})`,
    );
    return true;
  });
}

/**
 * Data-owner file-operation service (W-23631139): the authoritative store and
 * graph, plus the worker-local readiness latches and symbol-state recorder the
 * service cannot see. Always run inside `dataOwnerWrite`.
 */
function dataOwnerFileLifecycle(svc: DataOwnerServices): FileLifecycleService {
  return new FileLifecycleService({
    symbolManager: svc.symbolManager,
    storageManager: svc.storageManager,
    onEvicted: (uri) => {
      clearReadiness(uri);
      clearIngestPending(uri);
      clearSymbolStateForUri(uri);
    },
  });
}

const fileOperationAttributes = (outcome: {
  readonly evictedUris: readonly string[];
  readonly admittedUris: readonly string[];
}) => ({
  'file_operation.evicted_count': outcome.evictedUris.length,
  'file_operation.admitted_count': outcome.admittedUris.length,
});

export const dataOwnerDocHandler =
  <R, A>(
    tag: string,
    body: (svc: DataOwnerServices, req: R) => Effect.Effect<A>,
  ) =>
  (req: R) =>
    guardRole(tag).pipe(
      Effect.flatMap(() =>
        dataOwnerWrite(
          Effect.gen(function* () {
            const svc = yield* ensureDataOwnerServices;
            return yield* body(svc, req);
          }),
        ),
      ),
    );

// ---------------------------------------------------------------------------
// Enrichment handler factory
//
// All enrichment dispatch handlers follow the same pattern: guard the
// role, lazily bootstrap services, call a service method, clone the
// result for structured-clone-safe postMessage. The factory captures
// this pattern; each handler is a one-liner config.
// ---------------------------------------------------------------------------

export const requestHandler =
  <R>(
    tag: string,
    callService: (svc: RequestServices, req: R) => Promise<unknown>,
  ) =>
  (req: R) =>
    guardRole(tag).pipe(
      Effect.flatMap(() =>
        workerTracingHooks.withParent(
          req as { traceContext?: string },
          Effect.gen(function* () {
            const svc = yield* ensureRequestServices;
            const result = yield* Effect.promise(() => callService(svc, req));
            return { result };
          }).pipe(
            Effect.withSpan(`worker.lspRequest.${tag}`, {
              attributes: { telemetryIgnore: true },
            }),
          ),
        ),
      ),
    );

/**
 * Effect-returning request handler variant for handlers that need to yield*
 * Effect-returning helpers (e.g. loadSymbolDataForEnrichment after Part B
 * conversion). Identical to requestHandler except callService returns an Effect
 * and is yielded directly instead of wrapped in Effect.promise.
 */
export const effectRequestHandler =
  <R>(
    tag: string,
    callService: (
      svc: RequestServices,
      req: R,
    ) => Effect.Effect<unknown, never, never>,
  ) =>
  (req: R) =>
    guardRole(tag).pipe(
      Effect.flatMap(() =>
        workerTracingHooks.withParent(
          req as { traceContext?: string },
          Effect.gen(function* () {
            const svc = yield* ensureRequestServices;
            const result = yield* callService(svc, req);
            return { result };
          }).pipe(
            Effect.withSpan(`worker.lspRequest.${tag}`, {
              attributes: { telemetryIgnore: true },
            }),
          ),
        ),
      ),
    );

export type SemanticTokensReq = {
  textDocument: { uri: string };
  content: string;
  documentVersion: number;
  semanticTokenLegend: {
    tokenTypes: readonly string[];
    tokenModifiers: readonly string[];
  };
};

export type FoldingRangeReq = {
  textDocument: { uri: string };
  content: string;
  documentVersion: number;
};

export function processSemanticTokensRequest(
  svc: Pick<RequestServices, 'storageManager' | 'semanticTokensService'>,
  req: SemanticTokensReq,
): Effect.Effect<unknown, never, never> {
  return Effect.gen(function* () {
    // Semantic tokens are Tier 1 parser output for the live editor buffer.
    // Do not load the data-owner graph or run enrichment for this request.
    const document = makeWorkerDocument(
      req.textDocument.uri,
      req.content,
      req.documentVersion,
    );
    svc.storageManager
      .getStorage()
      .setDocument(req.textDocument.uri, document as never);
    return yield* Effect.promise(() =>
      svc.semanticTokensService.processSemanticTokens(
        req.textDocument.uri,
        req.semanticTokenLegend,
      ),
    );
  });
}

export function processFoldingRangeRequest(
  svc: Pick<RequestServices, 'storageManager' | 'factory'>,
  req: FoldingRangeReq,
): Effect.Effect<unknown, never, never> {
  return Effect.gen(function* () {
    // Folding is parser-only output for the live editor buffer. Keep it in the
    // request pool: it must not contend with data-owner graph mutations.
    const document = makeWorkerDocument(
      req.textDocument.uri,
      req.content,
      req.documentVersion,
    );
    const storage = svc.storageManager.getStorage();
    yield* Effect.promise(() =>
      storage.setDocument(req.textDocument.uri, document as never),
    );
    const foldingRangeService = svc.factory.createFoldingRangeService();
    return yield* Effect.promise(() =>
      foldingRangeService.processFoldingRange({
        textDocument: { uri: req.textDocument.uri },
      }),
    );
  });
}
// Wire-request types moved to ./worker/requestTypes.ts (imported at the top of
// this module and re-exported below to preserve the public surface).
export type {
  PositionReq,
  DocOnlyReq,
  DocWithContentReq,
  RefsReq,
  RenameReq,
  CompletionReq,
  SignatureHelpReq,
  CodeActionReq,
};
export { completionResultForWire };

// ---------------------------------------------------------------------------
// Enrichment helpers
// ---------------------------------------------------------------------------

export interface EnrichmentLoadOptions {
  /** Materialize every cross-file edge in the cursor file. */
  readonly materializeCrossFileReferences?: boolean;
  /** Preserve an unchanged full-detail cursor table owned by this worker. */
  readonly reuseCompiledCursor?: boolean;
  /** Cursor-target preparation loads dependencies after full-detail compile. */
  readonly deferDependencyPrefetch?: boolean;
  /** Exact live document version used to validate a local cursor fast path. */
  readonly sourceVersion?: number;
  /** Enable metadata-only or skipped owner queries for cursor preparation. */
  readonly allowOwnerQuerySkip?: boolean;
  readonly telemetry?: {
    reusedLocalTables?: number;
    ingestedTables?: number;
    ownerQuerySkipped?: boolean;
    ownerMetadataOnly?: boolean;
  };
}

/**
 * Load symbol data from the data-owner worker into the local enrichment
 * worker's symbol manager. Stores the document text in local storage
 * and queries the data-owner for the file's symbol table via the
 * coordinator assistance proxy.
 *
 * Returns version and detail level metadata for the loaded URI.
 */
export function loadSymbolDataForEnrichment(
  svc: RequestServices,
  uri: string,
  content?: string,
  options: EnrichmentLoadOptions = {},
): Effect.Effect<
  {
    version: number;
    detailLevel: string;
    graphRevision?: number;
    localDetailLevel?: string;
  },
  never,
  never
> {
  let version = -1;
  let detailLevel = 'public-api';
  let graphRevision: number | undefined;
  let reusedLocalTables = 0;
  let ingestedTables = 0;
  const materializeCrossFileReferences =
    options.materializeCrossFileReferences ?? true;
  const ownerMetadataOnly =
    options.allowOwnerQuerySkip === true && content !== undefined;
  const localDetailLevel: string | undefined = ownerMetadataOnly
    ? 'public-api'
    : undefined;

  return Effect.gen(function* () {
    if (
      options.allowOwnerQuerySkip &&
      options.reuseCompiledCursor &&
      content !== undefined &&
      options.sourceVersion !== undefined
    ) {
      const cached = fullDetailCursorBySymbolManager
        .get(svc.symbolManager)
        ?.get(uri);
      const currentTable = yield* Effect.promise(() =>
        svc.symbolManager.getSymbolTableForFile(uri),
      );
      const currentDetail = currentTable?.getDetailLevel();
      // Dependencies, including native SObjects installed by a concurrent
      // missing-artifact request, live only in the authoritative data owner.
      // The request worker's unchanged cursor table is safe to reuse, but it
      // must not skip the owner query or it will never observe those tables.
      // Keep the fast path only when the current cursor has no unresolved
      // cross-file references to refresh.
      const hasUnresolvedReferences = currentTable
        ?.getAllReferences()
        .some(
          (reference) =>
            !reference.resolvedSymbolId && !reference.resolvedTypeId,
        );
      if (
        cached?.content === content &&
        cached.sourceVersion === options.sourceVersion &&
        cached.table === currentTable &&
        currentDetail === 'full' &&
        !hasUnresolvedReferences
      ) {
        reusedLocalTables = 1;
        if (options.telemetry) {
          options.telemetry.reusedLocalTables = reusedLocalTables;
          options.telemetry.ingestedTables = ingestedTables;
          options.telemetry.ownerQuerySkipped = true;
        }
        return {
          version: options.sourceVersion,
          detailLevel: currentDetail,
        };
      }
    }

    const response = (yield* Effect.tryPromise({
      try: () =>
        requestCoordinatorAssistancePromiseShared(
          'dataOwner:QuerySymbolSubset',
          { uris: [uri], includeEntries: !ownerMetadataOnly },
          true,
        ),
      catch: (cause) => String(cause),
    }).pipe(
      Effect.withSpan('worker.enrichment.querySymbolSubset', {
        attributes: { uri, 'query.include_entries': !ownerMetadataOnly },
      }),
    )) as {
      entries: Record<string, unknown>;
      versions: Record<string, number>;
      detailLevels: Record<string, string>;
      graphRevisions?: Record<string, number>;
    };

    version = response?.versions?.[uri] ?? -1;
    detailLevel = response?.detailLevels?.[uri] ?? 'public-api';
    graphRevision = response?.graphRevisions?.[uri];

    if (content !== undefined) {
      // Keep local prerequisite/cache keys aligned with the data owner's
      // version, so a rejected write-back invalidates the completed run that
      // created it. Completion also needs offsetAt/positionAt for live-buffer
      // analysis.
      const doc = makeWorkerDocument(uri, content, version);
      svc.storageManager.getStorage().setDocument(uri, doc as never);
    }

    if (!ownerMetadataOnly && response?.entries) {
      const { SymbolTable, ReferenceContext } = yield* Effect.tryPromise({
        try: () => import('@salesforce/apex-lsp-parser-ast'),
        catch: (cause) => String(cause),
      });
      const ingestEntries = (entries: Record<string, unknown>) => {
        const tables: Array<{ fileUri: string; st: any }> = [];
        for (const [fileUri, stData] of Object.entries(entries)) {
          if (stData) {
            tables.push({
              fileUri,
              st: SymbolTable.fromSerializedData(
                stData as SerializedSymbolTableData,
              ),
            });
          }
        }
        return tables;
      };

      const entriesToLoad: Record<string, unknown> = {};
      let reusedCursorTable: any | undefined;
      for (const [fileUri, stData] of Object.entries(response.entries)) {
        let reuse = false;
        if (
          options.reuseCompiledCursor &&
          fileUri === uri &&
          content !== undefined
        ) {
          const cached = fullDetailCursorBySymbolManager
            .get(svc.symbolManager)
            ?.get(uri);
          const existing = yield* Effect.promise(() =>
            svc.symbolManager.getSymbolTableForFile(fileUri),
          );
          const ownerDetailLevel = response.detailLevels?.[fileUri];
          const existingDetailLevel = existing?.getDetailLevel();
          reuse =
            cached !== undefined &&
            cached.table !== undefined &&
            cached.content === content &&
            cached.sourceVersion === version &&
            cached.table === existing &&
            existingDetailLevel !== null &&
            existingDetailLevel !== undefined &&
            (ownerDetailLevel === undefined ||
              !shouldEnrich(
                existingDetailLevel,
                asSymbolCollectionLevel(ownerDetailLevel),
              ));
          if (reuse) reusedCursorTable = existing;
        }
        if (reuse) {
          reusedLocalTables++;
        } else {
          entriesToLoad[fileUri] = stData;
        }
      }

      const loaded = yield* Effect.sync(() =>
        ingestEntries(entriesToLoad),
      ).pipe(
        Effect.withSpan('worker.enrichment.deserializeSymbolTables', {
          attributes: {
            uri,
            count: Object.keys(entriesToLoad).length,
            'cache.reused_count': reusedLocalTables,
          },
        }),
      );
      for (const { fileUri, st } of loaded) {
        yield* svc.symbolManager.addSymbolTable(st, fileUri).pipe(
          Effect.withSpan('worker.enrichment.addSymbolTable', {
            attributes: { uri: fileUri },
          }),
        );
        ingestedTables++;
      }

      // Phase 2: pre-fetch cross-file dependencies.
      // Extract unresolved CLASS_REFERENCE / CONSTRUCTOR_CALL names from the
      // loaded file and ask the data-owner to resolve them to symbol tables.
      const currentSt =
        loaded.find((e) => e.fileUri === uri)?.st ?? reusedCursorTable;
      if (currentSt && !options.deferDependencyPrefetch) {
        const refs = currentSt.getAllReferences() as Array<{
          name: string;
          context: number;
          resolvedSymbolId?: string;
        }>;
        const classNames = new Set<string>();
        for (const ref of refs) {
          const isUnresolvedTypeRef =
            !ref.resolvedSymbolId &&
            (ref.context === ReferenceContext.CLASS_REFERENCE ||
              ref.context === ReferenceContext.CONSTRUCTOR_CALL ||
              ref.context === ReferenceContext.TYPE_DECLARATION);
          const isSupertypeRef =
            ref.context === ReferenceContext.INHERITANCE ||
            ref.context === ReferenceContext.INTERFACE_IMPLEMENTATION;
          if (isUnresolvedTypeRef || isSupertypeRef) {
            classNames.add(ref.name);
          }
        }
        if (classNames.size > 0) {
          const depResponse = yield* Effect.gen(function* () {
            return (yield* Effect.tryPromise({
              try: () =>
                requestCoordinatorAssistancePromiseShared(
                  'dataOwner:ResolveDepUris',
                  { classNames: [...classNames] },
                  true,
                ),
              catch: () => undefined,
            }).pipe(Effect.orElseSucceed(() => undefined))) as
              { entries: Record<string, unknown> } | undefined;
          }).pipe(
            Effect.withSpan('worker.enrichment.resolveDepUris', {
              attributes: { uri, depCount: classNames.size },
            }),
          );
          if (depResponse?.entries) {
            const dependencies = ingestEntries(depResponse.entries);
            yield* Effect.gen(function* () {
              for (const { fileUri: depUri, st: depSt } of dependencies) {
                yield* svc.symbolManager.addSymbolTable(depSt, depUri);
              }
            }).pipe(
              Effect.withSpan('worker.enrichment.ingestDependencies', {
                attributes: { uri, count: dependencies.length },
              }),
            );
          }

          // Cross-worker fallback: ResolveDepUris resolves names that map to a
          // file via the data-owner's class→file index, but a qualified
          // TypeReference can still miss when the target file is not loaded in
          // this enrichment worker's LOCAL name index. Ask the data-owner
          // (which holds ALL workspace symbols) to resolve the remaining names
          // in one batched query and ingest the owning files' symbol tables.
          // The ingest count is intentionally not captured (see below).
          yield* Effect.gen(function* () {
            const ingested = yield* Effect.tryPromise({
              try: () => resolveMissingNamesViaDataOwner(svc, [...classNames]),
              catch: () => 0,
            }).pipe(Effect.orElseSucceed(() => 0));
            yield* Effect.annotateCurrentSpan({ ingested });
          }).pipe(
            Effect.withSpan('worker.enrichment.resolveMissingNames', {
              attributes: { uri, candidateCount: classNames.size },
            }),
          );

          // Ingestion alone only lands the owning files' SYMBOLS in the local
          // name index (addSymbolTable processes same-file refs only and defers
          // cross-file edges). Hover/Completion/Definition resolve via an
          // on-demand name lookup, so the symbol is enough for them — but the
          // requesting file's TypeReference is still unresolved (no
          // resolvedSymbolId, no reverse-index edge). Materialize those edges
          // now so reverse-index + position-precise consumers see them too.
          //
          // NOT gated on resolveMissingNamesViaDataOwner's ingest count: the
          // earlier ResolveDepUris pass may have already loaded every dep, which
          // makes that count 0 even though the cursor file's references are
          // still unbound. find-references' 'precise' position→symbol lookup
          // needs those bindings (unlike hover/definition's on-demand by-name
          // resolution), so resolve whenever ANY class dep was requested.
          // resolveCrossFileReferencesForFile is re-entrancy-guarded and
          // addReference de-dupes, so this is near-free when nothing changed.
          if (materializeCrossFileReferences) {
            yield* svc.symbolManager
              .resolveCrossFileReferencesForFile(uri)
              .pipe(
                Effect.withSpan(
                  'worker.enrichment.resolveCrossFileReferences',
                  {
                    attributes: { uri },
                  },
                ),
              );
          }
        }
      }
    }

    yield* Effect.annotateCurrentSpan({
      'enrichment.local_tables_reused': reusedLocalTables,
      'enrichment.tables_ingested': ingestedTables,
      'enrichment.cross_file_materialized': materializeCrossFileReferences,
      'enrichment.owner_metadata_only': ownerMetadataOnly,
    });
    if (options.telemetry) {
      options.telemetry.reusedLocalTables = reusedLocalTables;
      options.telemetry.ingestedTables = ingestedTables;
      options.telemetry.ownerMetadataOnly = ownerMetadataOnly;
    }
    return {
      version,
      detailLevel,
      ...(graphRevision === undefined ? {} : { graphRevision }),
      ...(localDetailLevel === undefined ? {} : { localDetailLevel }),
    };
  }).pipe(
    Effect.catch((error) =>
      Effect.sync(() => {
        // Assistance failures are expected during degradation. Preserve the
        // partial graph and let the LSP request continue.
        getLogger().warn(
          () =>
            `[ENRICHMENT] Symbol-subset load failed for ${uri}: ${String(error)}`,
        );
        if (options.telemetry) {
          options.telemetry.reusedLocalTables = reusedLocalTables;
          options.telemetry.ingestedTables = ingestedTables;
        }
        if (content !== undefined) {
          // No owner version was available. Retain the live buffer with the
          // explicit unknown-version sentinel rather than silently treating it
          // as version zero.
          const doc = makeWorkerDocument(uri, content, version);
          svc.storageManager.getStorage().setDocument(uri, doc as never);
        }
        return {
          version,
          detailLevel,
          ...(graphRevision === undefined ? {} : { graphRevision }),
          ...(localDetailLevel === undefined ? {} : { localDetailLevel }),
        };
      }),
    ),
  );
}

/**
 * Code Lens only inspects symbols declared in the requested file. It does not
 * resolve types, references, or members, so loading dependencies and
 * materializing cross-file edges cannot affect its result.
 */
export function loadCodeLensSymbolData(
  svc: RequestServices,
  uri: string,
  content?: string,
): Effect.Effect<
  { version: number; detailLevel: string; localDetailLevel?: string },
  never,
  never
> {
  return loadSymbolDataForEnrichment(svc, uri, content, {
    materializeCrossFileReferences: false,
    deferDependencyPrefetch: true,
  });
}

interface CursorTargetDependencyTelemetry {
  candidateCount: number;
  localHitCount: number;
  requestedCount: number;
  ingestedCount: number;
  artifactDiscoveryRequested: boolean;
}

type DependencyTypeShape = {
  name?: string;
  typeReferenceId?: string;
  isArray?: boolean;
  isCollection?: boolean;
  isPrimitive?: boolean;
  isBuiltIn?: boolean;
  namespace?: string | { name?: string; global?: string };
  typeParameters?: DependencyTypeShape[];
  keyType?: DependencyTypeShape;
  resolvedType?: DependencyTypeShape;
  resolvedSymbol?: { id?: string; name?: string; fqn?: string };
};

type DependencyCursorReference = {
  name: string;
  context: number;
  isSObject?: boolean;
  resolvedSymbolId?: string;
  resolvedTypeId?: string;
  semanticContext?: {
    memberAccess?: {
      operatorRange: {
        startLine: number;
        startColumn: number;
        endLine: number;
        endColumn: number;
      };
      memberRange?: {
        startLine: number;
        startColumn: number;
        endLine: number;
        endColumn: number;
      };
      incomplete: boolean;
    };
  };
  location?: {
    identifierRange?: {
      startLine: number;
      startColumn: number;
      endLine: number;
      endColumn: number;
    };
  };
  chainNodes?: DependencyCursorReference[];
};

const positionInParserRange = (
  position: { line: number; character: number },
  range:
    | {
        startLine: number;
        startColumn: number;
        endLine: number;
        endColumn: number;
      }
    | undefined,
): boolean =>
  range !== undefined &&
  (position.line > range.startLine ||
    (position.line === range.startLine &&
      position.character >= range.startColumn)) &&
  (position.line < range.endLine ||
    (position.line === range.endLine && position.character <= range.endColumn));

/** Select parser references whose token or member-access range owns the cursor. */
export const dependencyReferencesAtCursor = (
  references: DependencyCursorReference[],
  position: { line: number; character: number },
): DependencyCursorReference[] => {
  const exact = references.filter((reference) =>
    positionInParserRange(position, reference.location?.identifierRange),
  );
  if (exact.length > 0) {
    // Preserve the enclosing chain when its leaf owns the cursor. The leaf is
    // the right target for hover, while the chain head identifies the producer
    // table needed to resolve that target in a request-pool worker.
    const enclosingChains = references.filter(
      (reference) =>
        reference.chainNodes &&
        reference.chainNodes.length >= 2 &&
        reference.chainNodes.some((node) =>
          positionInParserRange(position, node.location?.identifierRange),
        ),
    );
    const rangeSize = (reference: DependencyCursorReference): number => {
      const range = reference.location?.identifierRange;
      if (!range) return Number.POSITIVE_INFINITY;
      return (
        (range.endLine - range.startLine) * 1_000_000 +
        (range.endColumn - range.startColumn)
      );
    };
    const narrowest = Math.min(...exact.map(rangeSize));
    return [
      ...exact.filter((reference) => rangeSize(reference) === narrowest),
      ...enclosingChains,
    ];
  }

  return references.filter((reference) => {
    const access = reference.semanticContext?.memberAccess;
    if (!access) return false;
    const end = access.memberRange ?? access.operatorRange;
    return positionInParserRange(position, {
      startLine: access.operatorRange.startLine,
      startColumn: access.operatorRange.endColumn,
      endLine: end.endLine,
      endColumn: end.endColumn,
    });
  });
};

/**
 * Load only type tables that can participate in the expression at the cursor.
 * The full-detail cursor table must already be installed so body references,
 * local variable types, method return types, and receiver keywords are visible.
 */
// The manager's re-entrancy guard is URI-wide, not table-wide. A replacement
// must wait for the older table's pass before it can run its own reconciliation.
const cursorTableResolutionInFlight = new WeakMap<
  object,
  Map<string, { table: object; resolution: Deferred.Deferred<void> }>
>();
// Canonical table identity and URI coordination handle cursor replacement.
// The manager revision invalidates on any accepted mutable table change (including
// late native SObjects), but not on the reference edges this pass materializes.
const completedHoverCursorResolution = new WeakMap<object, number>();

function materializeCursorCrossFileReferences(
  svc: RequestServices,
  uri: string,
  reuseCompleted = false,
): Effect.Effect<void, never, never> {
  const resolve = (): Effect.Effect<void, never, never> =>
    Effect.gen(function* () {
      let inFlight = cursorTableResolutionInFlight.get(svc.symbolManager);
      if (!inFlight) {
        inFlight = new Map();
        cursorTableResolutionInFlight.set(svc.symbolManager, inFlight);
      }
      const symbolTable = yield* Effect.promise(() =>
        svc.symbolManager.getSymbolTableForFile(uri),
      );
      if (!symbolTable) return;
      const existing = inFlight.get(uri);
      if (existing) {
        yield* Deferred.await(existing.resolution);
        const canonical = yield* Effect.promise(() =>
          svc.symbolManager.getSymbolTableForFile(uri),
        );
        if (
          canonical === existing.table &&
          (!reuseCompleted || !svc.symbolManager.getSymbolTableRevision)
        ) {
          return;
        }
        // Re-read canonical identity and revision after the older URI pass.
        return yield* resolve();
      }
      const revision = svc.symbolManager.getSymbolTableRevision?.();
      if (
        reuseCompleted &&
        revision !== undefined &&
        completedHoverCursorResolution.get(symbolTable) === revision
      ) {
        return;
      }

      const resolution = yield* Deferred.make<void>();
      inFlight.set(uri, { table: symbolTable, resolution });
      yield* svc.symbolManager.resolveCrossFileReferencesForFile(uri).pipe(
        Effect.tap(() =>
          Effect.sync(() => {
            if (reuseCompleted && revision !== undefined) {
              // Stamp the starting revision so a dependency arriving mid-pass
              // cannot be mistaken for state that the whole pass observed.
              completedHoverCursorResolution.set(symbolTable, revision);
            }
          }),
        ),
        Effect.ensuring(
          Effect.sync(() => {
            if (inFlight.get(uri)?.resolution === resolution) {
              inFlight.delete(uri);
            }
          }).pipe(Effect.andThen(Deferred.succeed(resolution, undefined))),
        ),
      );
      if (
        (yield* Effect.promise(() =>
          svc.symbolManager.getSymbolTableForFile(uri),
        )) === symbolTable
      ) {
        return;
      }
      // An edit during this pass invalidates its table, even if the pass succeeded.
      return yield* resolve();
    });
  return Effect.suspend(resolve);
}

function loadCursorTargetDependencies(
  svc: RequestServices,
  requestType: LSPRequestType,
  uri: string,
  position: { line: number; character: number },
  attemptedMissingNames = new Set<string>(),
  remainingDependencyPasses?: number,
): Effect.Effect<CursorTargetDependencyTelemetry, never, never> {
  return Effect.gen(function* () {
    const empty: CursorTargetDependencyTelemetry = {
      candidateCount: 0,
      localHitCount: 0,
      requestedCount: 0,
      ingestedCount: 0,
      artifactDiscoveryRequested: false,
    };
    const symbolTable = yield* Effect.promise(() =>
      svc.symbolManager.getSymbolTableForFile(uri),
    );
    if (!symbolTable) return empty;

    const {
      ReferenceContext,
      SObjectRegistry,
      SymbolKind,
      SymbolTable,
      isExplicitTypeReferenceContext,
    } = yield* Effect.promise(() => import('@salesforce/apex-lsp-parser-ast'));
    const parserPosition = {
      line: position.line + 1,
      character: position.character,
    };
    let references = dependencyReferencesAtCursor(
      symbolTable.getReferencesAtPosition(
        parserPosition,
      ) as DependencyCursorReference[],
      parserPosition,
    );
    if (references.length === 0) {
      references = dependencyReferencesAtCursor(
        symbolTable.getAllReferences() as DependencyCursorReference[],
        parserPosition,
      );
    }
    const passBudget =
      remainingDependencyPasses ??
      Math.max(
        1,
        ...references.map((reference) => reference.chainNodes?.length ?? 1),
      );
    const cursorReferenceNodes = references.flatMap((reference) => [
      reference,
      ...(reference.chainNodes ?? []),
    ]);
    const needsCrossFileResolution = cursorReferenceNodes.some(
      (reference) =>
        !reference.resolvedSymbolId &&
        !reference.resolvedTypeId &&
        reference.name.toLowerCase() !== 'this' &&
        reference.name.toLowerCase() !== 'super',
    );
    const candidateNames = new Map<
      string,
      { name: string; exactFqn?: string }
    >();
    const apexClassCandidateReferences = new Map<
      string,
      DependencyCursorReference
    >();
    const sObjectCandidateReferences = new Map<
      string,
      DependencyCursorReference
    >();
    const hasUnresolvedMemberTarget = references.some((reference) => {
      const member = reference.chainNodes?.at(-1) ?? reference;
      return (
        member.context === ReferenceContext.FIELD_ACCESS &&
        !member.resolvedSymbolId
      );
    });
    const addCandidate = (
      name: string | undefined,
      exactFqn?: string,
      provenanceReference?: DependencyCursorReference,
    ): void => {
      if (!name) return;
      const lower = name.toLowerCase();
      if (['this', 'super', 'unknown', 'void', 'null'].includes(lower)) return;
      candidateNames.set((exactFqn ?? name).toLowerCase(), {
        name,
        ...(exactFqn ? { exactFqn } : {}),
      });
      if (provenanceReference) {
        apexClassCandidateReferences.set(
          (exactFqn ?? name).toLowerCase(),
          provenanceReference,
        );
        if (SObjectRegistry.isCustomSObjectName(name)) {
          sObjectCandidateReferences.set(lower, provenanceReference);
        }
      }
    };
    const addSObjectCandidate = (
      reference: DependencyCursorReference,
    ): void => {
      if (requestType !== 'hover' && requestType !== 'definition') return;
      const lower = reference.name.toLowerCase();
      if (['this', 'super', 'unknown', 'void', 'null'].includes(lower)) return;
      if (
        reference.isSObject === true ||
        reference.context === ReferenceContext.TYPE_DECLARATION ||
        reference.context === ReferenceContext.CONSTRUCTOR_CALL ||
        reference.context === ReferenceContext.RETURN_TYPE ||
        reference.context === ReferenceContext.PARAMETER_TYPE ||
        reference.context === ReferenceContext.GENERIC_PARAMETER_TYPE ||
        reference.context === ReferenceContext.CAST_TYPE_REFERENCE ||
        reference.context === ReferenceContext.INSTANCEOF_TYPE_REFERENCE
      ) {
        sObjectCandidateReferences.set(lower, reference);
      }
    };
    const visitedTypes = new Set<object>();
    const pendingResolvedSymbolIds = new Set<string>();
    const addTypeInfoCandidate = (
      value: unknown,
      provenanceReference?: DependencyCursorReference,
    ): void => {
      if (!value || typeof value !== 'object' || visitedTypes.has(value))
        return;
      visitedTypes.add(value);
      const type = value as DependencyTypeShape;
      const resolvedFqn = type.resolvedSymbol?.fqn;
      const namespace =
        typeof type.namespace === 'string'
          ? type.namespace
          : (type.namespace?.name ?? type.namespace?.global);
      const structuredFqn =
        namespace && type.name ? `${namespace}.${type.name}` : undefined;
      const exactFqn = resolvedFqn ?? structuredFqn;
      if (!type.isArray && !type.isPrimitive && !type.isBuiltIn) {
        addCandidate(exactFqn ?? type.name, exactFqn, provenanceReference);
      }
      // A member cursor selects the receiver value, not its declaration's
      // type token. Preserve that parser-owned type reference for the same
      // sObject probe used when the cursor is directly on a type. Stdlib flags
      // do not disambiguate a declared name that can also denote an org type.
      if (
        !type.isArray &&
        !type.isCollection &&
        // Standard Apex classes and standard sObjects can share a name (for
        // example, BusinessHours). When the parser cannot resolve the selected
        // member, retain its declared type reference as an sObject candidate so
        // coordinator-side metadata can disambiguate it. Resolved primitive
        // member access remains excluded.
        (!type.isPrimitive || hasUnresolvedMemberTarget) &&
        type.typeReferenceId
      ) {
        for (const reference of symbolTable.getAllReferences()) {
          const range = reference.location.identifierRange;
          const identity =
            `${uri}:${range.startLine}:${range.startColumn}:` +
            `${reference.name}:${ReferenceContext[reference.context]}`;
          if (identity === type.typeReferenceId) {
            addSObjectCandidate(reference);
          }
        }
      }
      addTypeInfoCandidate(type.keyType, provenanceReference);
      for (const parameter of type.typeParameters ?? []) {
        addTypeInfoCandidate(parameter, provenanceReference);
      }
      addTypeInfoCandidate(type.resolvedType, provenanceReference);
      if (type.resolvedSymbol?.id) {
        pendingResolvedSymbolIds.add(type.resolvedSymbol.id);
      }
    };

    const loadedResolvedSymbols = new Map<string, ApexSymbol | null>();

    const addResolvedSymbolType = function* (
      resolvedSymbolId: string | undefined,
      includeSymbolIdentity = false,
      provenanceReference?: DependencyCursorReference,
    ) {
      if (!resolvedSymbolId) return;
      let symbol = loadedResolvedSymbols.get(resolvedSymbolId);
      if (!loadedResolvedSymbols.has(resolvedSymbolId)) {
        symbol = yield* Effect.promise(() =>
          svc.symbolManager.getSymbol(resolvedSymbolId),
        );
        loadedResolvedSymbols.set(resolvedSymbolId, symbol ?? null);
      }
      if (!symbol) return;
      if (includeSymbolIdentity) {
        const symbolFqn = 'fqn' in symbol ? symbol.fqn : undefined;
        addCandidate(symbolFqn ?? symbol.name, symbolFqn);
      }
      if ('type' in symbol) {
        addTypeInfoCandidate(symbol.type, provenanceReference);
      }
      if (symbol && 'returnType' in symbol) {
        addTypeInfoCandidate(symbol.returnType, provenanceReference);
      }
    };

    for (const reference of references) {
      addSObjectCandidate(reference);
      if (
        reference.context === ReferenceContext.CLASS_REFERENCE ||
        isExplicitTypeReferenceContext(reference.context)
      ) {
        addCandidate(reference.name, undefined, reference);
      }
      yield* addResolvedSymbolType(reference.resolvedSymbolId);
      yield* addResolvedSymbolType(reference.resolvedTypeId, true);
      for (const node of reference.chainNodes ?? []) {
        addSObjectCandidate(node);
        if (
          node.context === ReferenceContext.CLASS_REFERENCE ||
          isExplicitTypeReferenceContext(node.context)
        ) {
          addCandidate(node.name, undefined, node);
        }
        yield* addResolvedSymbolType(node.resolvedSymbolId, false, node);
        yield* addResolvedSymbolType(node.resolvedTypeId, true, node);
      }

      // The parser may conservatively classify a static type receiver as a
      // value reference in a member chain. When the receiver is unresolved,
      // fetch its owning table from the data owner so the member can be bound
      // locally instead of falling through to missing-artifact search.
      const chainNodes = reference.chainNodes;
      const chainHead = chainNodes?.[0];
      if (chainHead && chainNodes.length >= 2) {
        addCandidate(chainHead.name, undefined, chainHead);
      }

      const selectedNodeIndex = chainNodes?.findIndex((node) =>
        positionInParserRange(parserPosition, node.location?.identifierRange),
      );
      // Loading the chain head can make the next parser-owned member
      // resolvable, exposing its declared type for the next dependency pass.
      // Only inspect the prefix needed for the selected member; suffixes cannot
      // affect its definition and must not delay this request.
      const requiredPrefix =
        selectedNodeIndex && selectedNodeIndex > 0
          ? (chainNodes ?? []).slice(0, selectedNodeIndex)
          : [];
      for (const node of requiredPrefix) {
        const nodeRange = node.location?.identifierRange;
        if (!nodeRange) continue;
        const resolvedNode = yield* Effect.promise(() =>
          svc.symbolManager.getSymbolAtPosition(
            uri,
            {
              line: nodeRange.startLine,
              character: nodeRange.startColumn,
            },
            'precise',
          ),
        );
        if (!resolvedNode) continue;
        if ('type' in resolvedNode) {
          addTypeInfoCandidate(resolvedNode.type, node);
        }
        if ('returnType' in resolvedNode) {
          addTypeInfoCandidate(resolvedNode.returnType, node);
        }
      }
    }

    for (const resolvedSymbolId of pendingResolvedSymbolIds) {
      yield* addResolvedSymbolType(resolvedSymbolId, true);
    }

    // `this.member`, `super.member`, and omitted member calls can resolve in a
    // declared supertypes. Include only the immediate parser-owned hierarchy
    // edges; member lookup walks already-loaded ancestors and a later miss
    // remains observable.
    const receiverReferences = references.flatMap((reference) => [
      reference,
      ...(reference.chainNodes ?? []),
    ]);
    const needsReceiverHierarchy = receiverReferences.some((reference) => {
      const lower = reference.name.toLowerCase();
      return (
        lower === 'super' ||
        lower.startsWith('super.') ||
        ((reference.context === ReferenceContext.METHOD_CALL ||
          reference.context === ReferenceContext.FIELD_ACCESS) &&
          !reference.resolvedSymbolId)
      );
    });
    if (needsReceiverHierarchy) {
      const allSymbols = symbolTable.getAllSymbols();
      const symbolsById = new Map(
        allSymbols.map((symbol) => [symbol.id, symbol]),
      );
      const hierarchy = symbolTable.getScopeHierarchy(parserPosition);
      let current = symbolsById.get(hierarchy.at(-1)?.id ?? '');
      const visited = new Set<string>();
      while (current && !visited.has(current.id)) {
        visited.add(current.id);
        if (
          current.kind === SymbolKind.Class ||
          current.kind === SymbolKind.Interface
        ) {
          const superClass =
            'superClass' in current && typeof current.superClass === 'string'
              ? current.superClass
              : undefined;
          addCandidate(superClass);
          if ('interfaces' in current && Array.isArray(current.interfaces)) {
            for (const interfaceName of current.interfaces) {
              if (typeof interfaceName === 'string') {
                addCandidate(interfaceName);
              }
            }
          }
          break;
        }
        current = current.parentId
          ? symbolsById.get(current.parentId)
          : undefined;
      }
    }

    const triggerTargetNames = new Set(
      references
        .filter(
          (reference) =>
            reference.context === ReferenceContext.TRIGGER_TARGET_SOBJECT,
        )
        .map((reference) => reference.name.toLowerCase()),
    );
    const missingNames: string[] = [];
    const locallyAvailableNames = new Set<string>();
    let localHitCount = 0;
    for (const candidateName of candidateNames.values()) {
      const exact = yield* Effect.promise(() =>
        svc.symbolManager.findSymbolByFQN(
          candidateName.exactFqn ?? candidateName.name,
        ),
      );
      const matches = exact
        ? [exact]
        : yield* Effect.promise(() =>
            svc.symbolManager.findSymbolByName(candidateName.name),
          );
      // Same-named values prove neither type availability nor type ambiguity.
      const candidates = matches.filter(
        (candidate) =>
          candidate.kind === SymbolKind.Class ||
          candidate.kind === SymbolKind.Interface ||
          candidate.kind === SymbolKind.Enum ||
          candidate.kind === SymbolKind.SObject,
      );
      let locallyAvailable = false;
      for (const candidate of candidates) {
        if (
          triggerTargetNames.has(candidateName.name.toLowerCase()) &&
          candidate.kind !== SymbolKind.SObject
        ) {
          continue;
        }
        if (!candidate.fileUri) continue;
        const table = yield* Effect.promise(() =>
          svc.symbolManager.getSymbolTableForFile(candidate.fileUri!),
        );
        if (table && table.getMetadata().parseCompleteness !== 'incomplete') {
          locallyAvailable = true;
          break;
        }
      }
      if (locallyAvailable) {
        localHitCount++;
        locallyAvailableNames.add(candidateName.name.toLowerCase());
      } else if (
        triggerTargetNames.has(candidateName.name.toLowerCase()) ||
        candidates.length <= 1
      ) {
        const lower = candidateName.name.toLowerCase();
        if (!attemptedMissingNames.has(lower)) {
          missingNames.push(candidateName.name);
        }
      }
    }

    let ingestedCount = 0;
    let addedDependencyTable = false;
    let artifactDiscoveryRequested = false;
    if (missingNames.length > 0 || sObjectCandidateReferences.size > 0) {
      if (missingNames.length > 0) {
        for (const name of missingNames) {
          attemptedMissingNames.add(name.toLowerCase());
        }
        const response = (yield* Effect.tryPromise({
          try: () =>
            requestCoordinatorAssistancePromiseShared(
              'dataOwner:ResolveDepUris',
              { classNames: missingNames },
              true,
            ),
          catch: () => undefined,
        }).pipe(Effect.orElseSucceed(() => undefined))) as
          { entries?: Record<string, unknown> } | undefined;
        for (const [fileUri, data] of Object.entries(response?.entries ?? {})) {
          if (!data || fileUri === uri) continue;
          const table = SymbolTable.fromSerializedData(
            data as SerializedSymbolTableData,
          );
          yield* svc.symbolManager.addSymbolTable(table, fileUri);
          ingestedCount++;
          addedDependencyTable = true;
        }
        const fallbackIngested = yield* Effect.tryPromise({
          try: () =>
            resolveMissingNamesViaDataOwner(
              svc,
              missingNames,
              requestCoordinatorAssistancePromiseShared,
              undefined,
              new Set([uri]),
            ),
          catch: () => 0,
        }).pipe(Effect.orElseSucceed(() => 0));
        ingestedCount += fallbackIngested;
        addedDependencyTable ||= fallbackIngested > 0;
      }

      // A cursor-target miss can be the first semantic observation of an org
      // SObject. The data owner cannot return a table it has never seen, so
      // forward only parser-evidenced SObject type references through the
      // existing missing-artifact service, then retry the data-owner ingest.
      // No document text is inspected here.
      const artifactRequestKind = requestType;
      const metadata = symbolTable.getMetadata();
      const allReferences = symbolTable.getAllReferences();
      const hasSObjectTargetAtCursor = references.some(
        (reference) =>
          reference.context === ReferenceContext.FIELD_ACCESS ||
          (reference.chainNodes?.length ?? 0) >= 2 ||
          reference.semanticContext?.memberAccess !== undefined ||
          reference.context === ReferenceContext.TRIGGER_TARGET_SOBJECT,
      );
      const stillMissingNames = yield* Effect.promise(() =>
        Promise.all(
          missingNames.map(async (name) => ({
            name,
            available: await hasCompleteLocalSymbolTable(svc, name),
          })),
        ).then((results) =>
          results
            .filter((result) => !result.available)
            .map((result) => result.name),
        ),
      );
      const sObjectTargetNames = [...triggerTargetNames];
      const missingSObjectTargetNames = yield* Effect.promise(() =>
        Promise.all(
          sObjectTargetNames.map(async (name) => ({
            name,
            available: await hasCompleteLocalSymbolTable(
              svc,
              name,
              SymbolKind.SObject,
            ),
          })),
        ).then((results) =>
          results
            .filter((result) => !result.available)
            .map((result) => result.name),
        ),
      );
      const confirmedSObjectIdentifiers = hasSObjectTargetAtCursor
        ? [
            ...new Set([...stillMissingNames, ...missingSObjectTargetNames]),
          ].flatMap((name) => {
            const normalizedName = name.toLowerCase();
            const reference = allReferences.find((candidate) => {
              const candidateName = candidate.name
                .split('.')
                .pop()
                ?.toLowerCase();
              return (
                candidateName === normalizedName &&
                (candidate.isSObject === true ||
                  candidate.context === ReferenceContext.SOQL_FROM_TYPE ||
                  SObjectRegistry.isCustomSObjectName(candidate.name))
              );
            });
            if (!reference) return [];
            return [
              {
                name,
                identifierType: 'sobject' as const,
                provenance: {
                  sourceUri: uri,
                  ...(metadata.documentVersion !== undefined && {
                    documentVersion: metadata.documentVersion,
                  }),
                  referenceRange: reference.location.identifierRange,
                  referenceIdentity: referenceIdentity(reference),
                  ...(reference.resolvedSymbolId && {
                    resolvedSymbolId: reference.resolvedSymbolId,
                  }),
                  ...(reference.resolvedTypeId && {
                    resolvedTypeId: reference.resolvedTypeId,
                  }),
                  parseCompleteness: metadata.parseCompleteness ?? 'unknown',
                },
              },
            ];
          })
        : [];
      const ambiguousSObjectIdentifiers = yield* Effect.promise(() =>
        Promise.all(
          [...sObjectCandidateReferences.values()].map(async (reference) => {
            const name = reference.name;
            const referenceRange = reference.location?.identifierRange;
            if (!referenceRange) return undefined;
            if (
              !hasUnresolvedMemberTarget &&
              !isExplicitTypeReferenceContext(reference.context) &&
              !locallyAvailableNames.has(name.toLowerCase()) &&
              !SObjectRegistry.isCustomSObjectName(name)
            ) {
              return undefined;
            }
            const completeSObject = await hasCompleteLocalSObjectTable(
              svc,
              name,
            );
            if (completeSObject) return undefined;
            return {
              name,
              identifierType: 'sobject' as const,
              // Ambiguous type references must not install a placeholder that
              // masks a same-named Apex class while describe is in flight.
              allowSObjectPlaceholder: false,
              provenance: {
                sourceUri: uri,
                ...(metadata.documentVersion !== undefined && {
                  documentVersion: metadata.documentVersion,
                }),
                referenceRange,
                referenceIdentity: [
                  reference.context,
                  reference.name,
                  referenceRange.startLine,
                  referenceRange.startColumn,
                  referenceRange.endLine,
                  referenceRange.endColumn,
                ].join('|'),
                ...(reference.resolvedSymbolId && {
                  resolvedSymbolId: reference.resolvedSymbolId,
                }),
                ...(reference.resolvedTypeId && {
                  resolvedTypeId: reference.resolvedTypeId,
                }),
                parseCompleteness: metadata.parseCompleteness ?? 'unknown',
              },
            };
          }),
        ).then((identifiers) =>
          identifiers.filter(
            (identifier): identifier is NonNullable<typeof identifier> =>
              identifier !== undefined,
          ),
        ),
      );
      const apexClassIdentifiers = stillMissingNames.flatMap((name) => {
        const provenanceReference = apexClassCandidateReferences.get(
          name.toLowerCase(),
        );
        const referenceRange = provenanceReference?.location?.identifierRange;
        if (!provenanceReference || !referenceRange) return [];
        return [
          {
            name,
            identifierType: 'apex-class' as const,
            provenance: {
              sourceUri: uri,
              ...(metadata.documentVersion !== undefined && {
                documentVersion: metadata.documentVersion,
              }),
              referenceRange,
              referenceIdentity: [
                provenanceReference.context,
                provenanceReference.name,
                referenceRange.startLine,
                referenceRange.startColumn,
                referenceRange.endLine,
                referenceRange.endColumn,
              ].join('|'),
              ...(provenanceReference.resolvedSymbolId && {
                resolvedSymbolId: provenanceReference.resolvedSymbolId,
              }),
              ...(provenanceReference.resolvedTypeId && {
                resolvedTypeId: provenanceReference.resolvedTypeId,
              }),
              parseCompleteness: metadata.parseCompleteness ?? 'unknown',
            },
          },
        ];
      });
      const sObjectIdentifiers = [
        ...confirmedSObjectIdentifiers,
        ...ambiguousSObjectIdentifiers,
        ...apexClassIdentifiers.map((identifier) => ({
          ...identifier,
          identifierType: 'sobject' as const,
          allowSObjectPlaceholder: false,
        })),
      ];
      const artifactIdentifiers = [
        ...sObjectIdentifiers,
        ...apexClassIdentifiers,
      ];
      // Only suppress hover's service-owned ambiguity fan-out when preparation
      // itself has parser-proven SObject evidence. A type declaration that is
      // presently represented only as an Apex-class candidate remains
      // ambiguous; HoverProcessingService will dispatch both typed candidates.
      artifactDiscoveryRequested = artifactIdentifiers.length > 0;

      if (artifactIdentifiers.length > 0) {
        // Hover must return promptly with its searching fallback while artifact
        // discovery continues independently. Definition may wait because its
        // contract is to navigate to the resolved owner when possible.
        const artifactResolutionMode: 'background' | 'blocking' =
          requestType === 'hover' ? 'background' : 'blocking';
        const artifactParams = {
          identifiers: artifactIdentifiers,
          origin: {
            uri,
            position,
            requestKind: artifactRequestKind,
          },
          mode: artifactResolutionMode,
        };
        const artifactLoadingEnabled =
          ApexSettingsManager.getInstance().getSettings().apex
            .findMissingArtifact.enabled;
        const rawArtifactResult = artifactLoadingEnabled
          ? artifactResolutionMode === 'background'
            ? yield* Effect.sync(() => {
                // Hover must not await discovery, but the coordinator must
                // await its handler so an eventual payload reaches the
                // authoritative data owner. The detached promise owns errors
                // because the request has already returned a searching hover.
                void requestCoordinatorAssistancePromiseShared(
                  'apex/findMissingArtifact',
                  artifactParams,
                  true,
                ).catch(() => undefined);
                return undefined;
              })
            : yield* Effect.tryPromise({
                try: () =>
                  requestCoordinatorAssistancePromiseShared(
                    'apex/findMissingArtifact',
                    artifactParams,
                    true,
                  ),
                catch: () => undefined,
              }).pipe(Effect.orElseSucceed(() => undefined))
          : undefined;
        const { decodeFindMissingArtifactResult } = yield* Effect.promise(
          () => import('@salesforce/apex-lsp-compliant-services'),
        );
        const artifactResult = decodeFindMissingArtifactResult(
          rawArtifactResult,
          artifactParams,
        );
        if (artifactResult && 'artifacts' in artifactResult) {
          for (const artifact of artifactResult.artifacts) {
            const ownerUri = ownerUriForSObject(artifact.name);
            const existing = yield* Effect.promise(() =>
              svc.symbolManager.getSymbolTableForFile(ownerUri),
            );
            const version = (existing?.getMetadata().documentVersion ?? 0) + 1;
            const table = yield* Effect.try({
              try: () => composeSObjectSymbolTable(artifact.describe, version),
              catch: (error) => String(error),
            }).pipe(
              Effect.catch((error) =>
                Effect.logWarning(
                  `[ENRICHMENT] Rejected malformed sObject artifact ${artifact.name}: ${error}`,
                ).pipe(Effect.as(undefined)),
              ),
            );
            if (!table) {
              continue;
            }
            yield* svc.symbolManager.addSymbolTable(
              table,
              ownerUri,
              version,
              false,
            );
            ingestedCount++;
          }
        }
        // The coordinator installs validated payloads into the authoritative
        // data owner before replying. Retry that source even when the local
        // outcome is conservative (for example, a rolling-upgrade decoder
        // rejects a response shape) so the current request can observe the
        // authoritative table without waiting for another keystroke.
        const names = artifactIdentifiers.map(({ name }) => name);
        let artifactIngested = yield* Effect.tryPromise({
          try: () => resolveMissingNamesViaDataOwner(svc, names),
          catch: () => 0,
        }).pipe(Effect.catch(() => Effect.succeed(0)));
        ingestedCount += artifactIngested;
        addedDependencyTable ||= artifactIngested > 0;

        // Only blocking requests wait for a workspace source opened by the
        // client. Hover returns its searching fallback while didOpen/compile
        // progresses asynchronously, so it must not wait here.
        if (
          artifactResolutionMode === 'blocking' &&
          artifactIngested === 0 &&
          artifactResult &&
          'opened' in artifactResult &&
          Array.isArray(artifactResult.opened) &&
          artifactResult.opened.length > 0
        ) {
          const pollMs =
            ApexSettingsManager.getInstance().getSettings().apex
              .findMissingArtifact.indexingBarrierPollMs ?? 100;
          const retryAttempts = Math.max(1, Math.floor(500 / pollMs));
          let retriedIngested = 0;
          for (let attempt = 0; attempt < retryAttempts; attempt++) {
            yield* Effect.sleep(pollMs);
            retriedIngested = yield* Effect.tryPromise({
              try: () => resolveMissingNamesViaDataOwner(svc, names),
              catch: () => 0,
            }).pipe(Effect.orElseSucceed(() => 0));
            if (retriedIngested > 0) break;
          }
          artifactIngested += retriedIngested;
          ingestedCount += retriedIngested;
          addedDependencyTable ||= retriedIngested > 0;
        }
      }

      // Name-based dependency lookup prefers the warmed standard-library class
      // when it shares a name with an sObject. Fetch the parser-selected
      // sObject owner table explicitly so the local declaration and receiver
      // bind to the describe-backed type before hover resolution.
      if (sObjectIdentifiers.length > 0) {
        const ownerUris = [
          ...new Set(
            sObjectIdentifiers.map((identifier) =>
              ownerUriForSObject(identifier.name),
            ),
          ),
        ];
        const response = (yield* Effect.tryPromise({
          try: () =>
            requestCoordinatorAssistancePromiseShared(
              'dataOwner:QuerySymbolSubset',
              { uris: ownerUris, includeEntries: true },
              true,
            ),
          catch: () => undefined,
        }).pipe(Effect.orElseSucceed(() => undefined))) as
          { entries?: Record<string, unknown> } | undefined;
        for (const [fileUri, data] of Object.entries(response?.entries ?? {})) {
          if (!data) continue;
          const table = SymbolTable.fromSerializedData(
            data as SerializedSymbolTableData,
          );
          yield* svc.symbolManager.addSymbolTable(table, fileUri);
          ingestedCount++;
        }
      }
    }

    // The cursor is deliberately compiled before its targeted dependencies are
    // loaded. Re-resolve it now that those tables are present; otherwise hover
    // retains the unresolved `property.Beds__c` chain and incorrectly falls
    // through to missing-artifact search. All downstream features consume this
    // parser-owned state; none reconstruct the receiver from document text.
    if (
      candidateNames.size > 0 &&
      (needsCrossFileResolution ||
        ingestedCount > 0 ||
        (requestType === 'hover' && symbolTable.getDetailLevel() === 'full'))
    ) {
      yield* materializeCursorCrossFileReferences(
        svc,
        uri,
        requestType === 'hover' && symbolTable.getDetailLevel() === 'full',
      );
    }

    const nextPass =
      addedDependencyTable && passBudget > 1
        ? yield* loadCursorTargetDependencies(
            svc,
            requestType,
            uri,
            position,
            attemptedMissingNames,
            passBudget - 1,
          )
        : undefined;

    const telemetry = {
      candidateCount: candidateNames.size + (nextPass?.candidateCount ?? 0),
      localHitCount: localHitCount + (nextPass?.localHitCount ?? 0),
      requestedCount: missingNames.length + (nextPass?.requestedCount ?? 0),
      ingestedCount: ingestedCount + (nextPass?.ingestedCount ?? 0),
      artifactDiscoveryRequested:
        artifactDiscoveryRequested ||
        (nextPass?.artifactDiscoveryRequested ?? false),
    };
    yield* Effect.annotateCurrentSpan({
      'cursor_target.candidate_count': telemetry.candidateCount,
      'cursor_target.local_hit_count': telemetry.localHitCount,
      'cursor_target.requested_count': telemetry.requestedCount,
      'cursor_target.ingested_count': telemetry.ingestedCount,
    });
    return telemetry;
  }).pipe(
    Effect.withSpan('worker.enrichment.loadCursorTargetDependencies', {
      attributes: { uri },
    }),
    Effect.catch((error) =>
      Effect.sync(() => {
        getLogger().warn(
          () =>
            `[ENRICHMENT] Cursor-target dependency load failed for ${uri}: ${String(error)}`,
        );
        return {
          candidateCount: 0,
          localHitCount: 0,
          requestedCount: 0,
          ingestedCount: 0,
          artifactDiscoveryRequested: false,
        };
      }),
    ),
  );
}

/**
 * Load caller-side symbol tables needed by Find References into the local
 * enrichment worker's symbol manager.
 *
 * Where {@link loadSymbolDataForEnrichment} pre-fetches *outbound* deps (the
 * files this file references), Find References needs the *inbound* direction:
 * the files whose declared symbols reference the target. Those caller tables
 * must be present locally before `processReferences` runs so the reference
 * search sees cross-file usages, not just same-file ones.
 *
 * Best-effort: a failed resolve leaves the graph partial and the caller
 * proceeds with whatever tables are already loaded.
 *
 * @param svc Enrichment services (symbol manager + storage).
 * @param uri Target file URI whose dependents we want to load.
 * @param symbolName Optional narrowing to a single declared symbol's
 *   dependents; when omitted, dependents of any symbol declared in `uri`.
 * @param fetchDependents Coordinator-assistance fetcher; injectable so the
 *   ingestion contract can be unit-tested without a live assistance bus.
 *   Defaults to {@link requestCoordinatorAssistancePromise}.
 * @returns Count of dependent files ingested (0 on failure or no dependents).
 */
async function loadDependentsForReferencesImpl(
  svc: RequestServices,
  uri: string,
  symbolName?: string,
  fetchDependents: (
    method: string,
    params: unknown,
    blocking: boolean,
  ) => Promise<unknown> = requestCoordinatorAssistancePromiseShared,
): Promise<DependentLoadStats> {
  const empty: DependentLoadStats = { ingested: 0, references: 0 };
  try {
    const response = (await fetchDependents(
      'dataOwner:ResolveDependentUris',
      { uri, symbolName },
      true,
    )) as { entries: Record<string, unknown> };

    if (!response?.entries) return empty;

    const { SymbolTable } = await import('@salesforce/apex-lsp-parser-ast');
    let ingested = 0;
    let references = 0;
    const ingestedUris: string[] = [];
    for (const [fileUri, stData] of Object.entries(response.entries)) {
      if (!stData) continue;
      const st = SymbolTable.fromSerializedData(
        stData as SerializedSymbolTableData,
      );
      await Effect.runPromise(svc.symbolManager.addSymbolTable(st, fileUri));
      ingested++;
      references += st.getAllReferences().length;
      ingestedUris.push(fileUri);
    }

    // Resolve each freshly-loaded dependent's own cross-file references so its
    // OUTGOING edges — crucially the implements/extends supertype edges — land
    // in this worker's reverse index. find-implementation / find-references on a
    // supertype reads the reverse index of the TARGET (interface/superclass) for
    // its INCOMING edges; that edge is authored on the DEPENDENT (implementor/
    // subclass) side, so resolving the target file alone never materializes it.
    // The dependents were just ingested above, so their resolution targets are
    // present and this is bounded; resolveCrossFileReferencesForFile is
    // re-entrancy-guarded and addReference de-dupes, keeping it near-free on
    // repeat. (Replaces the former whole-workspace superClass/interfaces[] string
    // scan in ImplementationProcessingService, which masked this gap.)
    for (const fileUri of ingestedUris) {
      await Effect.runPromise(
        svc.symbolManager.resolveCrossFileReferencesForFile(fileUri),
      );
    }

    getLogger().debug(
      () =>
        `[REFERENCES] Loaded ${ingested} dependent table(s) for ${uri}` +
        (symbolName ? ` (symbol: ${symbolName})` : ''),
    );
    return {
      ingested,
      references,
    };
  } catch (err) {
    // Dependent pre-fetch is best-effort; reference search can still run on
    // the tables already loaded (e.g. same-file references). But reaching this
    // catch means cross-file callers were NOT loaded, so the result is likely
    // incomplete — warn so a "cross-file references missing" report has a
    // breadcrumb to follow.
    getLogger().warn(
      () => `[REFERENCES] Dependent pre-fetch failed for ${uri}: ${err}`,
    );
    return empty;
  }
}

interface DependentLoadStats {
  ingested: number;
  references: number;
}

export const loadDependentsForReferences = (
  svc: RequestServices,
  uri: string,
  symbolName?: string,
  fetchDependents?: (
    method: string,
    params: unknown,
    blocking: boolean,
  ) => Promise<unknown>,
): Promise<number> =>
  Effect.runPromise(
    Effect.promise(() =>
      loadDependentsForReferencesImpl(svc, uri, symbolName, fetchDependents),
    ).pipe(
      Effect.tap((stats) =>
        Effect.annotateCurrentSpan({
          'implementation.dependent_count': stats.ingested,
          'implementation.dependent_reference_count': stats.references,
        }),
      ),
      Effect.map((stats) => stats.ingested),
      Effect.withSpan('worker.implementation.loadDependents'),
    ),
  );

export interface PreparedLspRequestContext {
  readonly requestType: LSPRequestType;
  readonly uri: string;
  readonly documentVersion: number;
  readonly initialSymbolCollectionLevel: SymbolCollectionLevel;
  readonly achievedSymbolCollectionLevel: SymbolCollectionLevel;
  readonly cacheHit: boolean;
  readonly localTableChanged: boolean;
  readonly ready: boolean;
  readonly writeBackRequired: boolean;
  readonly artifactDiscoveryRequested: boolean;
  readonly policy: LspRequestPreparationPolicy;
}

const isLiveContentPolicy = (policy: LspRequestPreparationPolicy): boolean =>
  policy.content === 'live-if-available' || policy.content === 'live-required';

const shouldMaterializeWholeFile = (
  policy: LspRequestPreparationPolicy,
): boolean => policy.dependencyScope === 'outbound-file';

const asSymbolCollectionLevel = (value: string): SymbolCollectionLevel => {
  switch (value) {
    case 'public-api':
    case 'protected':
    case 'private':
    case 'full':
      return value;
    default:
      return 'public-api';
  }
};

/**
 * Prepare a cursor-oriented request using the authoritative request policy.
 * The returned achieved detail is based on work that actually completed; a
 * requested target level is never treated as proof of enrichment.
 */
export function prepareLspRequestCursor(
  svc: RequestServices,
  requestType: LSPRequestType,
  uri: string,
  content?: string,
  position?: { line: number; character: number },
  documentVersion?: number,
): Effect.Effect<PreparedLspRequestContext, never, never> {
  const policy = getLspRequestPreparationPolicy(requestType);
  return Effect.gen(function* () {
    const useCursorTargetDependencies =
      policy.dependencyScope === 'cursor-target' && position !== undefined;
    const loadTelemetry: {
      reusedLocalTables?: number;
      ingestedTables?: number;
      ownerQuerySkipped?: boolean;
      ownerMetadataOnly?: boolean;
    } = {};
    const loadResult = yield* loadSymbolDataForEnrichment(svc, uri, content, {
      materializeCrossFileReferences: shouldMaterializeWholeFile(policy),
      reuseCompiledCursor: policy.reuseUnchangedCursor,
      deferDependencyPrefetch: useCursorTargetDependencies,
      sourceVersion: documentVersion,
      allowOwnerQuerySkip: useCursorTargetDependencies,
      telemetry: loadTelemetry,
    });
    // Live editor content is authoritative for the request. The data owner can
    // still report the preceding version while the change compile is in
    // flight; tagging this recompile with that older version turns it into a
    // same-version merge and preserves declarations/references removed by the
    // edit. Install and write back the cursor table at the version that
    // supplied `content`, falling back to the owner version only for callers
    // that do not carry a document version.
    const cursorDocumentVersion = documentVersion ?? loadResult.version;
    const initialSymbolCollectionLevel = asSymbolCollectionLevel(
      loadResult.detailLevel,
    );
    let achievedSymbolCollectionLevel = asSymbolCollectionLevel(
      loadResult.localDetailLevel ?? loadResult.detailLevel,
    );
    const ownerSnapshotIsStale =
      documentVersion !== undefined && loadResult.version !== documentVersion;
    // loadSymbolDataForEnrichment can reuse a version-matched local full table
    // before preparation decides whether a rebuild is necessary. Preserve that
    // cache-hit signal even when the already-sufficient table means the full
    // recompile helper is correctly skipped below.
    let cacheHit = (loadTelemetry.reusedLocalTables ?? 0) > 0;
    let localTableChanged = false;
    let canonicalDetailPromoted = false;
    let canonicalPromotionAttempted = false;
    let canonicalSnapshotReimported = false;

    const ensureCanonicalDetail = (
      requiredDetailLevel: SymbolCollectionLevel,
    ) =>
      Effect.tryPromise({
        try: () =>
          requestCoordinatorAssistancePromiseShared(
            'dataOwner:EnsureSymbolDetail',
            {
              uri,
              content,
              documentVersion: cursorDocumentVersion,
              requiredDetailLevel,
            },
            true,
          ),
        catch: () => new Error('canonical detail promotion failed'),
      }).pipe(
        Effect.map(
          (result) =>
            typeof result === 'object' &&
            result !== null &&
            'compiledCount' in result,
        ),
        Effect.tapError((error) =>
          Effect.logDebug(
            `[ENRICHMENT] Canonical detail promotion unavailable for ${uri}: ${String(error)}`,
          ),
        ),
        Effect.catch(() => Effect.succeed(false)),
      );

    const requiresDetailedCursor =
      policy.enrichmentRequirement === 'private' ||
      policy.enrichmentRequirement === 'full';
    // Completion's lifecycle policy is private because that is sufficient for
    // the data owner's ordinary open-document graph. Its live cursor analysis
    // has always compiled full detail, however, so it can resolve expressions
    // and members introduced in the unsaved buffer. Preserve that semantic
    // requirement when promotion replaces the request-worker fallback.
    const canonicalRequiredDetailLevel: SymbolCollectionLevel =
      requestType === 'completion'
        ? 'full'
        : (policy.enrichmentRequirement as SymbolCollectionLevel);
    if (
      requiresDetailedCursor &&
      isLiveContentPolicy(policy) &&
      content !== undefined &&
      (shouldEnrich(
        achievedSymbolCollectionLevel,
        canonicalRequiredDetailLevel,
      ) ||
        ownerSnapshotIsStale)
    ) {
      // Promote this exact snapshot through the data owner, which owns the
      // compiler pool and canonical graph. The coordinator joins concurrent
      // URI/version/content/detail requests before they reach this operation.
      if (documentVersion !== undefined) {
        canonicalPromotionAttempted = true;
        const promoted = yield* ensureCanonicalDetail(
          canonicalRequiredDetailLevel,
        );
        if (promoted) {
          const canonical = yield* loadSymbolDataForEnrichment(
            svc,
            uri,
            content,
            {
              materializeCrossFileReferences:
                shouldMaterializeWholeFile(policy),
              reuseCompiledCursor: policy.reuseUnchangedCursor,
              deferDependencyPrefetch: useCursorTargetDependencies,
              sourceVersion: cursorDocumentVersion,
              allowOwnerQuerySkip: false,
            },
          );
          achievedSymbolCollectionLevel = asSymbolCollectionLevel(
            canonical.localDetailLevel ?? canonical.detailLevel,
          );
          canonicalSnapshotReimported =
            canonical.version === cursorDocumentVersion;
        }
      }

      let recompiled = false;
      const recompileTelemetry: {
        reused?: boolean;
        compileMs?: number;
        addSymbolTableMs?: number;
      } = {};
      const hasRequiredDetail = !shouldEnrich(
        achievedSymbolCollectionLevel,
        canonicalRequiredDetailLevel,
      );
      const promotedCurrentSnapshot =
        canonicalPromotionAttempted &&
        (!ownerSnapshotIsStale || canonicalSnapshotReimported);
      if (hasRequiredDetail && promotedCurrentSnapshot) {
        cacheHit = true;
        canonicalDetailPromoted = true;
      } else {
        recompiled = yield* Effect.promise(() =>
          recompileCursorFileAtFullDetail(svc, uri, content, {
            resolveCrossFileReferences: shouldMaterializeWholeFile(policy),
            reuseUnchangedContent: policy.reuseUnchangedCursor,
            sourceVersion: cursorDocumentVersion,
            telemetry: recompileTelemetry,
          }),
        );
        cacheHit = recompileTelemetry.reused === true;
        localTableChanged = recompiled && !cacheHit;
        // Honest readiness: `recompiled === true` only means the compile+register
        // call ran, NOT that the full table became canonical. addSymbolTable
        // silently drops a table rejected as stale, so trusting `recompiled`
        // alone reports ready against a field-less public-api table and returns a
        // wrong/empty definition (W-23715603). Confirm the canonical table for
        // the cursor file actually reached full detail before claiming it.
        if (recompiled) {
          // Read the detail level from the canonical table itself rather than
          // the manager's separate enrichment tracker (which addSymbolTable does
          // not update). getDetailLevel() derives the level from the symbols the
          // registered table actually holds, so a stale-rejected recompile
          // (canonical stays public-api) is reported honestly.
          const canonicalTable = yield* Effect.promise(() =>
            svc.symbolManager.getSymbolTableForFile(uri),
          );
          if (canonicalTable?.getDetailLevel() === 'full') {
            achievedSymbolCollectionLevel = 'full';
          }
        }
      }

      yield* Effect.annotateCurrentSpan({
        // `recompileCursorFileAtFullDetail` also returns true when an
        // unchanged local table is reused. Keep this attribute about actual
        // compilation so cache-hit traces are not contradictory.
        'request.cursor_recompiled': recompiled && !cacheHit,
        'request.cursor_cache_hit': cacheHit,
        'request.compile_ms': recompileTelemetry.compileMs ?? 0,
        'request.add_symbol_table_ms': recompileTelemetry.addSymbolTableMs ?? 0,
      });
    }

    const cursorTargetTelemetry = useCursorTargetDependencies
      ? yield* loadCursorTargetDependencies(svc, requestType, uri, position)
      : {
          candidateCount: 0,
          localHitCount: 0,
          requestedCount: 0,
          ingestedCount: 0,
          artifactDiscoveryRequested: false,
        };

    const detailReady =
      policy.enrichmentRequirement === 'none' ||
      !shouldEnrich(
        achievedSymbolCollectionLevel,
        policy.enrichmentRequirement,
      );
    const contentReady =
      policy.content !== 'live-required' || content !== undefined;
    const ready = detailReady && contentReady;
    const writeBackRequired =
      policy.writeBack &&
      ready &&
      !canonicalDetailPromoted &&
      shouldEnrich(initialSymbolCollectionLevel, achievedSymbolCollectionLevel);

    const stateSnapshot = symbolStateTracingEnabled()
      ? yield* Effect.tryPromise({
          try: () =>
            captureSymbolStateTable(
              svc,
              uri,
              position,
              symbolStateRecorderDetail() as Exclude<
                SymbolStateRecorderDetail,
                'off'
              >,
            ),
          catch: (cause) => String(cause),
        }).pipe(
          Effect.tapError((error) =>
            Effect.logDebug(
              `[SYMBOL-STATE] Skipping prepared-request tracing: ${String(error)}`,
            ),
          ),
          Effect.catch(() => Effect.void),
        )
      : undefined;
    const stateAnomaly =
      ready && content !== undefined && stateSnapshot?.symbolCount === 0
        ? 'prepared-request-has-no-cursor-symbol-table'
        : undefined;

    yield* Effect.annotateCurrentSpan({
      'request.content_available': content !== undefined,
      'request.initial_symbol_collection_level': initialSymbolCollectionLevel,
      'request.achieved_symbol_collection_level': achievedSymbolCollectionLevel,
      'request.dependency_scope': policy.dependencyScope,
      'request.failure_mode': policy.failureMode,
      'request.local_tables_reused': loadTelemetry.reusedLocalTables ?? 0,
      'request.tables_ingested': loadTelemetry.ingestedTables ?? 0,
      'request.owner_query_skipped': loadTelemetry.ownerQuerySkipped ?? false,
      'request.owner_metadata_only': loadTelemetry.ownerMetadataOnly ?? false,
      'request.cursor_target_candidate_count':
        cursorTargetTelemetry.candidateCount,
      'request.cursor_target_local_hit_count':
        cursorTargetTelemetry.localHitCount,
      'request.cursor_target_requested_count':
        cursorTargetTelemetry.requestedCount,
      'request.cursor_target_ingested_count':
        cursorTargetTelemetry.ingestedCount,
      'request.ready': ready,
      'request.write_back_required': writeBackRequired,
      'request.canonical_detail_promoted': canonicalDetailPromoted,
      ...symbolStateAttributes((detail) => ({
        phase: `request.prepare.${requestType}`,
        uri,
        workerId,
        workerRole: assignedRole ?? 'unassigned',
        documentVersion,
        ownerVersion: loadResult.version,
        tableVersion: stateSnapshot?.tableVersion,
        parseCompleteness: stateSnapshot?.parseCompleteness,
        content,
        detailLevel:
          stateSnapshot?.detailLevel ?? achievedSymbolCollectionLevel,
        ...(detail === 'full'
          ? {
              symbols: stateSnapshot?.symbols,
              references: stateSnapshot?.references,
            }
          : {
              symbolCount: stateSnapshot?.symbolCount,
              referenceCount: stateSnapshot?.referenceCount,
            }),
        cursorReferences: stateSnapshot?.cursorReferences,
        cursorSymbols: stateSnapshot?.cursorSymbols,
        cursorPosition: stateSnapshot?.cursorPosition,
        outcome: ready ? 'ready' : 'not-ready',
        anomaly: stateAnomaly,
        extra: {
          'symbol_state.cursor_reference_count':
            stateSnapshot?.cursorReferences.length ?? 0,
          'symbol_state.cursor_cache_hit': cacheHit,
          'symbol_state.local_table_changed': localTableChanged,
        },
      })),
    });

    return {
      requestType,
      uri,
      documentVersion: cursorDocumentVersion,
      initialSymbolCollectionLevel,
      achievedSymbolCollectionLevel,
      cacheHit,
      localTableChanged,
      ready,
      writeBackRequired,
      artifactDiscoveryRequested:
        cursorTargetTelemetry.artifactDiscoveryRequested,
      policy,
    };
  }).pipe(
    Effect.withSpan('worker.lspRequest.prepare', {
      attributes: { 'request.type': requestType, uri },
    }),
  );
}

export function writeBackPreparedLspRequest(
  svc: RequestServices,
  prepared: PreparedLspRequestContext,
): Effect.Effect<boolean, never, never> {
  if (!prepared.writeBackRequired) return Effect.succeed(false);
  return writeBackEnrichedSymbols(
    svc,
    prepared.uri,
    prepared.documentVersion,
    prepared.achievedSymbolCollectionLevel,
  );
}

/**
 * Get numeric order index for detail levels.
 * Matches LayerEnrichmentService's ordering.
 */
export function getLayerOrderIndex(
  level: 'public-api' | 'protected' | 'private' | 'full',
): number {
  const order: Record<string, number> = {
    'public-api': 1,
    protected: 2,
    private: 3,
    full: 4,
  };
  return order[level] || 0;
}

export const ensureDataOwnerServices: Effect.Effect<DataOwnerServices> =
  Effect.runSync(
    Effect.cached(
      Effect.gen(function* () {
        const { bootstrapDataOwnerServices } = yield* Effect.promise(
          () => import('@salesforce/apex-lsp-compliant-services'),
        );
        const resourceLoaderLayer = (yield* Effect.promise(() =>
          makeResourceLoaderRemoteLayer(),
        )) as import('effect').Layer.Layer<
          import('@salesforce/apex-lsp-parser-ast').ResourceLoaderService
        >;
        const svc = yield* Effect.promise(() =>
          bootstrapDataOwnerServices(
            resourceLoaderLayer,
            dataOwnerReferenceReadiness,
          ),
        );
        yield* Effect.logInfo('[DATA-OWNER] services bootstrapped');
        return svc;
      }),
    ),
  );

export const ensureRequestServices: Effect.Effect<RequestServices> =
  Effect.runSync(
    Effect.cached(
      Effect.gen(function* () {
        const {
          bootstrapRequestServices,
          EnhancedMissingArtifactResolutionService,
        } = yield* Effect.promise(
          () => import('@salesforce/apex-lsp-compliant-services'),
        );
        const resourceLoaderLayer = (yield* Effect.promise(() =>
          makeResourceLoaderRemoteLayer(),
        )) as import('effect').Layer.Layer<
          import('@salesforce/apex-lsp-parser-ast').ResourceLoaderService
        >;
        const svc = yield* Effect.promise(() =>
          bootstrapRequestServices(resourceLoaderLayer),
        );

        // Wire coordinator assistance so the enrichment worker can forward
        // apex/findMissingArtifact to the coordinator (which holds the LSP
        // client connection) rather than silently dropping the request.
        //
        // blocking=true: the coordinator mediator must await its handler (drive
        // the client to open the artifact, which flows to the data-owner via
        // didOpen) and return the real FindMissingArtifactResult. With
        // blocking=false it returns {accepted:true} immediately, which the
        // blocking-resolution caller mis-reads as "resolved" before the artifact
        // loads. The background caller doesn't await, so blocking=true is
        // harmless there.
        EnhancedMissingArtifactResolutionService.setAssistanceProxy((params) =>
          requestCoordinatorAssistancePromiseShared(
            'apex/findMissingArtifact',
            params,
            true,
          ),
        );

        // Feature services reach the data owner through a typed port over the
        // same transport; without it they degrade to the coordinator-local
        // result (no references; local rename only).
        const assistancePort = createWorkerAssistancePort(
          requestCoordinatorAssistancePromiseShared,
        );
        svc.referencesService.setAssistancePort(assistancePort);
        svc.renameService.setAssistancePort(assistancePort);

        yield* Effect.logInfo('[ENRICHMENT] services bootstrapped');
        return svc;
      }),
    ),
  );

// ---------------------------------------------------------------------------
// Role-specific initialization
// ---------------------------------------------------------------------------

export const handleWorkerInitRole = (
  req: Schema.Schema.Type<typeof WorkerInit>,
): Effect.Effect<{ ready: boolean }, never, CompilationWorkerPoolService> => {
  if (req.role === 'resourceLoader') {
    return Effect.gen(function* () {
      const { ResourceLoader } = yield* Effect.promise(
        () => import('@salesforce/apex-lsp-parser-ast'),
      );
      yield* Effect.promise(() => ResourceLoader.getInstance().initialize());
      yield* Effect.logInfo('[resource-loader] stdlib loaded');
      return { ready: true };
    });
  }
  if (req.role === 'dataOwner') {
    return Effect.gen(function* () {
      yield* ensureDataOwnerServices;
      const compilationPool = yield* CompilationWorkerPool;
      if (compilationPool.available) {
        yield* Effect.logInfo(
          `[DATA-OWNER] compilation pool ready (size=${compilationPool.size}, ` +
            `concurrencyPerWorker=${compilationPool.concurrency})`,
        );
      } else {
        // Some focused worker topologies do not install workspace-compilation
        // infrastructure. They may still serve ordinary data-owner requests;
        // WorkspaceBatchCompileOnDataOwner fails explicitly if invoked.
        yield* Effect.logDebug(
          '[DATA-OWNER] workspace compilation capability is not installed',
        );
      }
      return { ready: true };
    });
  }
  if (req.role === 'lspRequest') {
    return Effect.gen(function* () {
      yield* ensureRequestServices;
      return { ready: true };
    });
  }
  return Effect.succeed({ ready: true });
};

// ---------------------------------------------------------------------------
// Enrichment write-back gating & write-back (Step 5)
// ---------------------------------------------------------------------------

/**
 * Determine if enrichment is needed based on current and required detail levels.
 * Uses the same ordering as LayerEnrichmentService on origin/main.
 */
export function shouldEnrich(
  currentLevel: string,
  requiredLevel: 'public-api' | 'protected' | 'private' | 'full',
): boolean {
  const levelOrder: Record<string, number> = {
    'public-api': 1,
    protected: 2,
    private: 3,
    full: 4,
  };

  const currentOrder = levelOrder[currentLevel] || 0;
  const requiredOrder = levelOrder[requiredLevel] || 0;

  return requiredOrder > currentOrder;
}

/**
 * Write back enriched symbol data to the data-owner worker.
 * Returns true if the write-back was accepted, false otherwise.
 */
export function writeBackEnrichedSymbols(
  svc: RequestServices,
  uri: string,
  documentVersion: number,
  enrichedDetailLevel: 'public-api' | 'protected' | 'private' | 'full',
  semanticEnrichment = false,
): Effect.Effect<boolean, never, never> {
  const startTime = Date.now();
  return Effect.gen(function* () {
    const symbolTable = yield* Effect.tryPromise({
      try: () => svc.symbolManager.getSymbolTableForFile(uri),
      catch: () => undefined,
    }).pipe(Effect.orElseSucceed(() => undefined));
    if (!symbolTable) {
      yield* Effect.logDebug(
        `[ENRICHMENT] Write-back skipped: no symbol table for ${uri}`,
      );
      return false;
    }

    const actualDetailLevel = symbolTable.getDetailLevel();
    if (
      actualDetailLevel === null ||
      shouldEnrich(actualDetailLevel, enrichedDetailLevel)
    ) {
      yield* Effect.logWarning(
        `[ENRICHMENT] Write-back skipped: table for ${uri} reached ` +
          `${actualDetailLevel ?? 'unknown'}, below claimed ${enrichedDetailLevel}`,
      );
      return false;
    }

    // The owner merges the table under `documentVersion`. A table that came
    // from another version (e.g. the owner's previous commit, loaded before
    // its new compile landed) must not be relabelled as this one.
    const tableVersion = symbolTable.getMetadata().documentVersion;
    if (tableVersion !== documentVersion) {
      yield* Effect.logDebug(
        `[ENRICHMENT] Write-back skipped: table for ${uri} is v${tableVersion}, ` +
          `not claimed v${documentVersion}`,
      );
      return false;
    }

    // Identity of the text this worker compiled, so the owner can drop a
    // write-back whose source text is not its stored text for the version.
    const localDocument = yield* Effect.tryPromise({
      try: () =>
        Promise.resolve(svc.storageManager.getStorage().getDocument(uri)),
      catch: () => undefined,
    }).pipe(Effect.orElseSucceed(() => undefined));
    const sourceContentFingerprint =
      localDocument && localDocument.version === documentVersion
        ? textFingerprint(localDocument.getText())
        : undefined;

    // Transfer the parser DTO through the explicitly structured-clone-aware
    // UpdateSymbolSubset field. JSON.parse(JSON.stringify(...)) transiently
    // materializes a second complete graph in this request worker and OOMs
    // large files.
    const { enrichedSymbolTable, serializeMs } = yield* Effect.gen(
      function* () {
        const serializeStart = Date.now();
        const enrichedSymbolTable = {
          symbols: symbolTable.getAllSymbols(),
          references: symbolTable.getAllReferences(),
          hierarchicalReferences: symbolTable.getAllHierarchicalReferences(),
          occurrenceReferences: symbolTable.getOccurrenceReferences(),
          metadata: symbolTable.getMetadata(),
          fileUri: symbolTable.getFileUri(),
        };
        const serializeMs = Date.now() - serializeStart;

        return {
          enrichedSymbolTable,
          serializeMs,
        };
      },
    ).pipe(
      Effect.withSpan('worker.enrichment.serializeSymbols', {
        attributes: { uri },
      }),
    );

    const symbolCount = symbolTable.getAllSymbols().length;
    const referenceCount = symbolTable.getAllReferences().length;

    const response = (yield* Effect.gen(function* () {
      const ipcCallStart = Date.now();
      const result = yield* Effect.tryPromise({
        try: () =>
          requestCoordinatorAssistancePromiseShared(
            'dataOwner:UpdateSymbolSubset',
            {
              uri,
              documentVersion,
              enrichedSymbolTable,
              enrichedDetailLevel: actualDetailLevel,
              semanticEnrichment,
              sourceWorkerId: workerId,
              ...(sourceContentFingerprint === undefined
                ? {}
                : { sourceContentFingerprint }),
            },
            true,
          ),
        // A failed coordinator round-trip is indistinguishable from a rejected
        // write-back to this request worker; preserve that established result.
        catch: () => ({
          accepted: false,
          merged: 0,
          versionMismatch: false,
        }),
      });

      const ipcCallMs = Date.now() - ipcCallStart;

      // Track post-IPC cleanup/overhead
      yield* Effect.void.pipe(
        Effect.withSpan('worker.enrichment.postIpcCleanup', {
          attributes: { uri, ipcCallMs },
        }),
      );

      return result;
    }).pipe(
      Effect.withSpan('worker.enrichment.updateSymbolSubset', {
        attributes: {
          uri,
          symbolCount,
          referenceCount,
          detailLevel: actualDetailLevel,
          serializeMs,
        },
      }),
    )) as { accepted: boolean; merged: number; versionMismatch: boolean };

    const elapsed = Date.now() - startTime;
    const accepted = response?.accepted ?? false;

    yield* Effect.logDebug(
      `[ENRICHMENT] Write-back ${accepted ? 'accepted' : 'rejected'}: ` +
        `${symbolCount} symbols, ${actualDetailLevel} level, ${uri} ` +
        `(v${documentVersion}, ${elapsed}ms)` +
        (response?.versionMismatch ? ' [version mismatch]' : ''),
    );

    return accepted;
  }).pipe(
    Effect.catch((error) =>
      Effect.gen(function* () {
        const elapsed = Date.now() - startTime;
        yield* Effect.logWarning(
          `[ENRICHMENT] Write-back failed: ${uri} (${elapsed}ms) - ${String(error)}`,
        );
        return false;
      }),
    ),
  );
}

// ---------------------------------------------------------------------------
// Find-references (W-23272674)
// ---------------------------------------------------------------------------

// The occurrence-resolution core and the Location[] assembly live in
// `ReferencesProcessingService` (@salesforce/apex-lsp-compliant-services). This
// wrapper binds the worker's data-owner assistance transport for existing
// callers (tests, platform shells) that resolve occurrences directly.
export async function resolveOccurrencesForCursor(
  svc: RequestServices,
  req: PositionReq,
  logPrefix = 'OCCURRENCES',
): Promise<CursorOccurrenceResolution | null> {
  return coreResolveOccurrencesForCursor(
    svc,
    createWorkerAssistancePort(requestCoordinatorAssistancePromiseShared),
    req,
    logPrefix,
  );
}
export type { CursorOccurrenceResolution };

async function captureResolutionStateAttributes(
  svc: RequestServices,
  requestType: 'hover' | 'completion' | 'definition',
  req: PositionReq,
  prepared: PreparedLspRequestContext,
  result: unknown,
): Promise<SymbolStateSpanAttributes> {
  if (!symbolStateTracingEnabled()) return {};
  const uri = req.textDocument.uri;
  const snapshot = await captureSymbolStateTable(svc, uri, req.position);
  const resultMissing =
    result == null ||
    (Array.isArray(result) && result.length === 0) ||
    (typeof result === 'object' &&
      result !== null &&
      'items' in result &&
      Array.isArray((result as { items?: unknown[] }).items) &&
      (result as { items: unknown[] }).items.length === 0);
  const searchingFallback = isSearchingHover(result);
  const unresolvedCursor =
    snapshot.cursorReferences.length > 0 &&
    snapshot.cursorReferences.every((reference) => !reference.resolvedSymbolId);
  const selectedReference = selectSymbolStateReference(
    snapshot.cursorReferences,
    snapshot.cursorPosition,
  );
  const selectedReferenceAttributes: SymbolStateSpanAttributes = {
    ...(selectedReference?.name
      ? { 'symbol_state.selected_reference_name': selectedReference.name }
      : {}),
    ...(selectedReference?.context !== undefined
      ? {
          'symbol_state.selected_reference_context': String(
            selectedReference.context,
          ),
        }
      : {}),
    ...(selectedReference?.resolvedSymbolId
      ? {
          'symbol_state.selected_symbol_id': selectedReference.resolvedSymbolId,
        }
      : {}),
  };
  const anomaly = searchingFallback
    ? `${requestType}-returned-searching-fallback`
    : resultMissing && snapshot.cursorReferences.length > 0
      ? `${requestType}-returned-empty-with-cursor-reference`
      : undefined;
  const itemCount =
    typeof result === 'object' &&
    result !== null &&
    'items' in result &&
    Array.isArray((result as { items?: unknown[] }).items)
      ? (result as { items: unknown[] }).items.length
      : Array.isArray(result)
        ? result.length
        : result == null
          ? 0
          : 1;
  return symbolStateAttributes((detail) => ({
    phase: `request.resolve.${requestType}`,
    uri,
    workerId,
    workerRole: assignedRole ?? 'unassigned',
    documentVersion: req.documentVersion,
    ownerVersion: prepared.documentVersion,
    tableVersion: snapshot.tableVersion,
    parseCompleteness: snapshot.parseCompleteness,
    content: req.content,
    detailLevel: snapshot.detailLevel,
    ...(detail === 'full'
      ? { symbols: snapshot.symbols, references: snapshot.references }
      : {
          symbolCount: snapshot.symbolCount,
          referenceCount: snapshot.referenceCount,
        }),
    cursorReferences: snapshot.cursorReferences,
    cursorSymbols: snapshot.cursorSymbols,
    cursorPosition: snapshot.cursorPosition,
    outcome: searchingFallback
      ? 'searching-fallback'
      : resultMissing
        ? 'empty'
        : 'resolved',
    anomaly,
    extra: {
      'symbol_state.cursor_reference_count': snapshot.cursorReferences.length,
      'symbol_state.cursor_references_unresolved': unresolvedCursor,
      'symbol_state.result_count': itemCount,
      ...selectedReferenceAttributes,
    },
  }));
}

function safelyCaptureResolutionStateAttributes(
  svc: RequestServices,
  requestType: 'hover' | 'completion' | 'definition',
  req: PositionReq,
  prepared: PreparedLspRequestContext,
  result: unknown,
): Effect.Effect<SymbolStateSpanAttributes> {
  return Effect.tryPromise({
    try: () =>
      captureResolutionStateAttributes(svc, requestType, req, prepared, result),
    catch: (cause) => String(cause),
  }).pipe(
    Effect.tapError((error) =>
      Effect.logDebug(
        `[SYMBOL-STATE] Skipping ${requestType} tracing: ${String(error)}`,
      ),
    ),
    Effect.catch(() => Effect.succeed({})),
  );
}

// ---------------------------------------------------------------------------
// Enrichment dispatch handlers (Step 11 on the original file)
// ---------------------------------------------------------------------------

const requestHandlers = {
  DispatchHover: effectRequestHandler<PositionReq>(
    'DispatchHover',
    (svc, req) =>
      Effect.gen(function* () {
        const uri = req.textDocument.uri;
        const prepared = yield* prepareLspRequestCursor(
          svc,
          'hover',
          uri,
          req.content,
          req.position,
          req.documentVersion,
        );

        const result = yield* Effect.gen(function* () {
          const hoverResult = yield* Effect.promise(() =>
            svc.hoverService.processHover(
              {
                textDocument: { uri },
                position: req.position,
              },
              {
                prerequisitesPrepared: true,
              },
            ),
          );
          const stateAttributes = yield* safelyCaptureResolutionStateAttributes(
            svc,
            'hover',
            req,
            prepared,
            hoverResult,
          );
          yield* Effect.annotateCurrentSpan(stateAttributes);
          return hoverResult;
        }).pipe(
          Effect.withSpan('worker.hover.process', { attributes: { uri } }),
        );

        const wroteBack = yield* writeBackPreparedLspRequest(
          svc,
          prepared,
        ).pipe(
          Effect.withSpan('worker.hover.writeBack', { attributes: { uri } }),
        );

        yield* Effect.annotateCurrentSpan({
          'hover.cursor_cache_hit': prepared.cacheHit,
          'hover.write_back': wroteBack,
        });

        return result;
      }),
  ),
  DispatchCompletion: effectRequestHandler<CompletionReq>(
    'DispatchCompletion',
    (svc, req) =>
      Effect.gen(function* () {
        const prepared = yield* prepareLspRequestCursor(
          svc,
          'completion',
          req.textDocument.uri,
          req.content,
          req.position,
          req.documentVersion,
        );
        if (!prepared.ready) {
          return { items: [], isIncomplete: true };
        }

        // triggerKind crosses the wire as a plain number but IS a
        // CompletionTriggerKind value (1/2/3); the worker avoids importing LSP
        // types, so build the params untyped and let the service narrow.
        const completionParams = {
          textDocument: { uri: req.textDocument.uri },
          position: req.position,
          ...(req.context ? { context: req.context } : {}),
        };
        const result = yield* Effect.gen(function* () {
          const completionResult = yield* Effect.promise(() =>
            svc.completionService.processCompletionWithReadiness(
              completionParams as Parameters<
                typeof svc.completionService.processCompletionWithReadiness
              >[0],
              { prerequisitesPrepared: true },
            ),
          );
          const stateAttributes = yield* safelyCaptureResolutionStateAttributes(
            svc,
            'completion',
            req,
            prepared,
            completionResult,
          );
          yield* Effect.annotateCurrentSpan(stateAttributes);
          return completionResult;
        }).pipe(
          Effect.withSpan('worker.completion.process', {
            attributes: { uri: req.textDocument.uri },
          }),
        );

        yield* writeBackPreparedLspRequest(svc, prepared);

        return completionResultForWire(result);
      }),
  ),
  DispatchSignatureHelp: effectRequestHandler<SignatureHelpReq>(
    'DispatchSignatureHelp',
    (svc, req) =>
      Effect.gen(function* () {
        const prepared = yield* prepareLspRequestCursor(
          svc,
          'signatureHelp',
          req.textDocument.uri,
          req.content,
          req.position,
          req.documentVersion,
        );
        if (!prepared.ready) return null;
        const params = {
          textDocument: { uri: req.textDocument.uri },
          position: req.position,
          ...(req.context !== undefined ? { context: req.context } : {}),
        };
        const result = yield* Effect.promise(() =>
          svc.signatureHelpService.processSignatureHelp(
            params as Parameters<
              typeof svc.signatureHelpService.processSignatureHelp
            >[0],
            { prerequisitesPrepared: true },
          ),
        ).pipe(
          Effect.withSpan('worker.signatureHelp.process', {
            attributes: { uri: req.textDocument.uri },
          }),
        );
        yield* writeBackPreparedLspRequest(svc, prepared);
        return result;
      }),
  ),
  DispatchCodeAction: effectRequestHandler<CodeActionReq>(
    'DispatchCodeAction',
    (svc, req) =>
      Effect.gen(function* () {
        const prepared = yield* prepareLspRequestCursor(
          svc,
          'codeAction',
          req.textDocument.uri,
          req.content,
        );
        if (!prepared.ready) return [];
        const params = {
          textDocument: { uri: req.textDocument.uri },
          range: req.range,
          ...(req.context !== undefined ? { context: req.context } : {}),
        };
        const result = yield* Effect.promise(() =>
          svc.codeActionService.processCodeAction(
            params as Parameters<
              typeof svc.codeActionService.processCodeAction
            >[0],
          ),
        ).pipe(
          Effect.withSpan('worker.codeAction.process', {
            attributes: { uri: req.textDocument.uri },
          }),
        );
        yield* writeBackPreparedLspRequest(svc, prepared);
        return result;
      }),
  ),
  DispatchDefinition: effectRequestHandler<PositionReq>(
    'DispatchDefinition',
    (svc, req) =>
      Effect.gen(function* () {
        const prepared = yield* prepareLspRequestCursor(
          svc,
          'definition',
          req.textDocument.uri,
          req.content,
          req.position,
          req.documentVersion,
        );
        if (!prepared.ready) return null;

        const result = yield* Effect.gen(function* () {
          const definitionResult = yield* Effect.promise(() =>
            svc.definitionService.processDefinition(
              {
                textDocument: { uri: req.textDocument.uri },
                position: req.position,
              },
              { prerequisitesPrepared: true },
            ),
          );
          const stateAttributes = yield* safelyCaptureResolutionStateAttributes(
            svc,
            'definition',
            req,
            prepared,
            definitionResult,
          );
          yield* Effect.annotateCurrentSpan(stateAttributes);
          return definitionResult;
        }).pipe(
          Effect.withSpan('worker.definition.process', {
            attributes: { uri: req.textDocument.uri },
          }),
        );

        yield* writeBackPreparedLspRequest(svc, prepared);

        return result;
      }),
  ),
  DispatchReferences: effectRequestHandler<RefsReq>(
    'DispatchReferences',
    (svc, req) => svc.referencesService.resolveReferences(req),
  ),
  // renameLocal (W-23631077): resolve the local variable/parameter under the
  // cursor and return a single-file WorkspaceEdit renaming its declaration and
  // every scope-bound usage. A local is single-file and lexically scoped, so
  // this parses the cursor file standalone rather than running the workspace
  // scan (which would surface same-named locals in other files). A cursor that
  // doesn't resolve to a renamable local returns `null` (LSP: "nothing to
  // rename"). Field, method and top-level type (and constructor) renames are
  // resolved by the same chain (local → field → method → type).
  DispatchRename: requestHandler<RenameReq>('DispatchRename', (svc, req) =>
    svc.renameService.resolveRename(req),
  ),
  // Generalized prepareRename (W-23631152): local → field → method → type,
  // mirroring the DispatchRename resolve chain so F2 opens the rename box on
  // every kind that rename can service.
  DispatchPrepareRename: requestHandler<PositionReq>(
    'DispatchPrepareRename',
    (svc, req) => svc.renameService.resolvePrepareRename(req),
  ),
  DispatchImplementation: effectRequestHandler<PositionReq>(
    'DispatchImplementation',
    (svc, req) =>
      Effect.gen(function* () {
        const prepared = yield* prepareLspRequestCursor(
          svc,
          'implementation',
          req.textDocument.uri,
          req.content,
        );
        if (!prepared.ready) return null;

        // Go-to-implementation must see every implementor/subtype of the target
        // type, which live in *other* files. loadDependentsForReferences pulls the
        // inbound tables (files whose declared symbols reference symbols in this
        // file) from the data-owner AND resolves each one's cross-file references,
        // so the implements/extends edges authored on those implementor/subclass
        // files land in this worker's reverse index — which is what
        // ImplementationProcessingService.findSubtypes reads.
        yield* Effect.promise(() =>
          loadDependentsForReferences(svc, req.textDocument.uri),
        );

        // Also resolve the target file's own cross-file refs (e.g. an interface
        // that extends another interface) so the full supertype graph is present.
        yield* svc.symbolManager.resolveCrossFileReferencesForFile(
          req.textDocument.uri,
        );

        const result = yield* Effect.promise(() =>
          svc.implementationService.processImplementation({
            textDocument: { uri: req.textDocument.uri },
            position: req.position,
          }),
        );

        yield* writeBackPreparedLspRequest(svc, prepared);

        return result;
      }),
  ),
  DispatchDocumentSymbol: effectRequestHandler<
    DocWithContentReq & { documentVersion: number }
  >('DispatchDocumentSymbol', (svc, req) =>
    Effect.gen(function* () {
      // DefaultApexDocumentSymbolProvider parses the live document with its own
      // FullSymbolCollectorListener. It needs the buffer in local storage, but
      // it does not read the data-owner graph. Loading that graph first forces a
      // giant table through QuerySymbolSubset, local indexing, and cross-file
      // reference resolution only to discard it for the provider's fresh parse.
      // On large files that prerequisite consumes most of VS Code's five-second
      // outline deadline and leaves the outline empty after cancellation.
      const content = req.content;
      if (content === undefined) {
        return [];
      }
      const document = makeWorkerDocument(
        req.textDocument.uri,
        content,
        req.documentVersion,
      );
      yield* Effect.promise(() =>
        svc.storageManager
          .getStorage()
          .setDocument(req.textDocument.uri, document as never),
      );
      return yield* Effect.promise(() =>
        svc.documentSymbolService.processDocumentSymbol({
          textDocument: { uri: req.textDocument.uri },
        }),
      ).pipe(
        Effect.withSpan('worker.documentSymbol.process', {
          attributes: {
            uri: req.textDocument.uri,
            'document.version': req.documentVersion,
          },
        }),
      );
    }),
  ),
  DispatchSemanticTokens: effectRequestHandler<SemanticTokensReq>(
    'DispatchSemanticTokens',
    processSemanticTokensRequest,
  ),
  DispatchFoldingRange: effectRequestHandler<FoldingRangeReq>(
    'DispatchFoldingRange',
    processFoldingRangeRequest,
  ),
  DispatchCodeLens: effectRequestHandler<DocOnlyReq>(
    'DispatchCodeLens',
    (svc, req) =>
      Effect.gen(function* () {
        // The data owner compiles each open/change/save buffer asynchronously.
        // Code Lens is low-priority initial-editor decoration, so it must not
        // start another full-detail compilation while that version is pending.
        // Loading the currently committed local subset lets an existing table
        // produce lenses; a cold large file returns no temporary lenses until
        // the normal editor refresh asks again after semantic state advances.
        yield* loadCodeLensSymbolData(svc, req.textDocument.uri, req.content);
        return yield* Effect.promise(() =>
          svc.codeLensService.processCodeLens({
            textDocument: { uri: req.textDocument.uri },
          }),
        ).pipe(
          Effect.withSpan('worker.lspRequest.processCodeLens', {
            attributes: { uri: req.textDocument.uri },
          }),
        );
      }),
  ),
  DispatchDiagnostic: effectRequestHandler<DocOnlyReq>(
    'DispatchDiagnostic',
    (svc, req) =>
      Effect.gen(function* () {
        // DiagnosticProcessingService owns validator-oriented compilation.
        // Store live text and load the local graph here, but do not run the
        // shared cursor compiler and duplicate that compute.
        const { version, detailLevel, graphRevision } =
          yield* loadSymbolDataForEnrichment(
            svc,
            req.textDocument.uri,
            req.content,
          );

        // The request worker owns the locally enriched table; this asynchronous
        // follow-up commits it to the data owner before the coordinator asks the
        // client to re-pull diagnostics. The parser-owned result remains the
        // response to the current request.
        const backgroundEnrichment = Effect.gen(function* () {
          const prerequisitesChanged = yield* Effect.gen(function* () {
            // Capture the prerequisite-run span before crossing into the
            // promise-based service. Each phase recreates that parent in the
            // worker's Effect tracer so it exports as a child rather than as an
            // unrelated OpenTelemetry span from the shared-services runtime.
            const traceContext = yield* workerTracingHooks.activeTraceContext();
            return yield* Effect.tryPromise({
              try: () =>
                svc.diagnosticService.runDiagnosticPrerequisiteEnrichment(
                  req.textDocument.uri,
                  {
                    traceContext,
                    tracePhase: (spanName, fn, attributes) =>
                      Effect.runPromise(
                        workerTracingHooks.withParent(
                          { traceContext },
                          Effect.tryPromise({
                            try: fn,
                            catch: (error) =>
                              error instanceof Error
                                ? error
                                : new Error(String(error)),
                          }).pipe(Effect.withSpan(spanName, { attributes })),
                        ),
                      ),
                    traceEffectPhase: (spanName, effect, attributes) =>
                      Effect.runPromise(
                        workerTracingHooks.withParent(
                          { traceContext },
                          effect.pipe(
                            Effect.withSpan(spanName, { attributes }),
                          ),
                        ),
                      ),
                  },
                ),
              catch: () => false,
            });
          }).pipe(
            Effect.orElseSucceed(() => false),
            Effect.withSpan('diagnostic.prerequisite.run', {
              attributes: {
                'document.uri': req.textDocument.uri,
                'document.version': version,
              },
            }),
          );
          if (!prerequisitesChanged) {
            yield* Effect.annotateCurrentSpan({
              'diagnostic.prerequisite_changed': false,
              'diagnostic.write_back_attempted': false,
            });
            return;
          }

          const table = yield* Effect.promise(() =>
            svc.symbolManager.getSymbolTableForFile(req.textDocument.uri),
          );
          const achievedSymbolCollectionLevel = table?.getDetailLevel() ?? null;
          const canWriteBack =
            achievedSymbolCollectionLevel !== null &&
            shouldEnrich(detailLevel, achievedSymbolCollectionLevel);
          const wroteBack = canWriteBack
            ? yield* writeBackEnrichedSymbols(
                svc,
                req.textDocument.uri,
                version,
                achievedSymbolCollectionLevel,
                true,
              )
            : false;

          yield* Effect.annotateCurrentSpan({
            'diagnostic.prerequisite_changed': true,
            'diagnostic.write_back_attempted': canWriteBack,
            'diagnostic.write_back_accepted': wroteBack,
            'diagnostic.achieved_detail_level':
              achievedSymbolCollectionLevel ?? 'none',
          });

          if (canWriteBack && !wroteBack) {
            svc.diagnosticService.invalidateCompletedDiagnosticPrerequisites(
              req.textDocument.uri,
              version,
            );
            yield* Effect.logDebug(
              `[DIAGNOSTICS] Enriched symbol write-back rejected for ${req.textDocument.uri} ` +
                `at version ${version}; invalidated prerequisite cache for retry`,
            );
          }

          if (wroteBack) {
            yield* Effect.tryPromise({
              try: () =>
                requestCoordinatorAssistancePromiseShared(
                  'coordinator:SignalDiagnosticRefresh',
                  {},
                  false,
                ),
              catch: () => undefined,
            }).pipe(Effect.ignore);
          }
        });
        const activeSpan = yield* Effect.option(Effect.currentSpan);
        const traceContext =
          activeSpan._tag === 'Some'
            ? `00-${activeSpan.value.traceId}-${activeSpan.value.spanId}-${
                activeSpan.value.sampled ? '01' : '00'
              }`
            : undefined;
        const result = yield* Effect.promise(() =>
          svc.diagnosticService.processDiagnostic(
            {
              textDocument: { uri: req.textDocument.uri },
            },
            {
              waitForDocumentCache: false,
              // The request worker has no coordinator-only queue handler.
              // It runs the background semantic step above and asks the
              // coordinator to refresh only after the data owner accepts it.
              queuePrerequisiteEnrichment: false,
              semanticGraphRevision: graphRevision,
              runValidatorEffect: (effect) =>
                Effect.runPromise(
                  workerTracingHooks.withParent({ traceContext }, effect),
                ),
            },
          ),
        );

        const documentState = getDocumentStateCache().getCurrentState(
          req.textDocument.uri,
        );
        const diagnosticState = documentState?.diagnosticState;
        yield* Effect.annotateCurrentSpan({
          'diagnostic.item_count': result.length,
          'diagnostic.completeness': diagnosticState?.completeness ?? 'unknown',
          'diagnostic.outstanding_prerequisite_count':
            diagnosticState?.outstandingPrerequisites?.length ?? 0,
          'diagnostic.deferred_validator_count':
            diagnosticState?.deferredValidatorNames?.length ?? 0,
        });

        // Worker request scopes close as soon as their response is serialized.
        // Detach this follow-up so returning parser diagnostics cannot interrupt
        // enrichment, the accepted write-back, or the refresh signal.
        yield* Effect.forkDetach(
          backgroundEnrichment.pipe(
            Effect.withSpan('diagnostic.prerequisiteEnrichment', {
              attributes: {
                'document.uri': req.textDocument.uri,
                'document.version': version,
                'diagnostic.detail_level': detailLevel,
              },
            }),
            Effect.ignore,
          ),
        );

        return result;
      }),
  ),
  DispatchCrossFileEnrichment: effectRequestHandler<DocOnlyReq>(
    'DispatchCrossFileEnrichment',
    (svc, req) =>
      Effect.gen(function* () {
        const { version } = yield* loadSymbolDataForEnrichment(
          svc,
          req.textDocument.uri,
        );
        yield* svc.symbolManager.resolveCrossFileReferencesForFile(
          req.textDocument.uri,
        );
        yield* writeBackEnrichedSymbols(
          svc,
          req.textDocument.uri,
          version,
          'public-api',
        );
        return { resolved: true };
      }),
  ),
};

// ---------------------------------------------------------------------------
// Write-back metrics tracking (worker.platform.ts:161-194)
//
// Not named in the plan's export list — moved here because it's mutated
// inside UpdateSymbolSubset, which is moving in this task. The two exported
// accessor wrappers Node carried (`getWriteBackMetrics`/
// `resetWriteBackMetrics`) are confirmed dead (zero consumers repo-wide, per
// the plan doc) and are intentionally NOT re-exported here — only the
// underlying mutable object, which UpdateSymbolSubset needs, moves.
// ---------------------------------------------------------------------------

interface WriteBackMetrics {
  attempted: number;
  accepted: number;
  rejectedVersionMismatch: number;
  rejectedSourceMismatch: number;
  rejectedDocumentMissing: number;
  rejectedDetailLevel: number;
  totalSymbolsMerged: number;
}

class CompilationPoolUnavailable extends Schema.TaggedError<CompilationPoolUnavailable>()(
  'CompilationPoolUnavailable',
  { message: Schema.String },
) {}

const writeBackMetrics: WriteBackMetrics = {
  attempted: 0,
  accepted: 0,
  rejectedVersionMismatch: 0,
  rejectedSourceMismatch: 0,
  rejectedDocumentMissing: 0,
  rejectedDetailLevel: 0,
  totalSymbolsMerged: 0,
};

/**
 * Latest lifecycle snapshot with an accepted owner parser and cross-file graph
 * pass. Versions restart after close, so the editor session epoch and a text
 * fingerprint distinguish a reopened document from its previous session (the
 * fingerprint also covers callers that carry no epoch). Keyed by identity
 * rather than text so an open document's source is not retained twice.
 */
const completedInteractiveCompileSnapshots = new Map<
  string,
  { key: string; detailLevel: SymbolCollectionLevel }
>();

const interactiveCompileSnapshotKey = (
  version: number,
  sessionEpoch: number | undefined,
  content: string,
) => `${version}:${sessionEpoch ?? '-'}:${textFingerprint(content)}`;

/**
 * Fingerprint of the text the owner's interactive compile last committed per
 * document. Unlike the snapshot above it survives close: a closed document
 * keeps its table, and a reopen at the same version with different text must
 * not treat that table as current canonical detail.
 */
const lastInteractiveCompileSourceFingerprints = new Map<string, string>();

/** The table for this uri was replaced or removed; drop all lifecycle completion state. */
const forgetInteractiveCompile = (uri: string): void => {
  completedInteractiveCompileSnapshots.delete(uri);
  lastInteractiveCompileSourceFingerprints.delete(uri);
};

/**
 * A lifecycle compile from an ended editor session must not commit text the
 * owner no longer stores. A close keeps a workspace document's stored text, so
 * when the stored snapshot is still exactly this request's version and text,
 * compiling it only brings the table in line with that text. Blocking it would
 * leave the kept document without a matching table (and find-references
 * reporting it pending) whenever the close lands before the compile commits.
 */
const isSessionBlockedCompile = (
  req: { uri: string; version: number; content: string; sessionEpoch?: number },
  currentDocument: { version: number; getText(): string } | null | undefined,
): boolean =>
  DocumentLifecycleState.getInstance().isStaleSessionEpoch(
    req.uri,
    req.sessionEpoch,
  ) &&
  !(
    currentDocument?.version === req.version &&
    currentDocument.getText() === req.content
  );

// ---------------------------------------------------------------------------
// Handlers — one per _tag in AllWorkerRequests
// ---------------------------------------------------------------------------

type UntypedWorkerHandler = (
  request: never,
) => Effect.Effect<unknown, unknown, never>;

type WorkerRequest = Schema.Schema.Type<typeof AllWorkerRequests>;

type WorkerHandlers = {
  readonly [Tag in WorkerRequest['_tag']]: (
    request: Extract<WorkerRequest, { readonly _tag: Tag }>,
  ) => Effect.Effect<unknown, unknown, CompilationWorkerPoolService>;
};

/**
 * Apply the incoming coordinator context and create one processing span for a
 * serialized worker request. Keeping this at the runner boundary prevents a
 * role-specific handler factory from accidentally being the only traced path.
 */
export function withWorkerRequestTracing<A, E>(
  tag: string,
  request: { readonly traceContext?: string },
  effect: Effect.Effect<A, E, never>,
): Effect.Effect<A, E, never> {
  const role = assignedRole ?? 'unassigned';
  const tracedEffect = effect.pipe(
    Effect.withSpan(`worker.${role}.${tag}`, {
      attributes: { telemetryIgnore: true, 'worker.role': role },
    }),
  );

  return workerTracingHooks.withParent(request, tracedEffect);
}

const compilationHandlers = createCompilationWorkerHandlers();

/**
 * Initializes the isolated resource-loader role before its RPC server starts.
 * The role owns the standard library and never requires the data-owner's
 * compilation-pool service.
 */
export const initializeResourceLoaderWorker = (
  request: Schema.Schema.Type<typeof WorkerInit>,
): Effect.Effect<Schema.Schema.Type<(typeof WorkerInit)['success']>> => {
  if (request.role !== 'resourceLoader') {
    return Effect.die(
      new Error(
        `Resource-loader RPC worker received role=${request.role} initialization`,
      ),
    );
  }
  if (request.protocolVersion !== WIRE_PROTOCOL_VERSION) {
    return Effect.die(
      new Error(
        `Worker protocol mismatch: coordinator=${request.protocolVersion}, ` +
          `worker=${WIRE_PROTOCOL_VERSION}`,
      ),
    );
  }
  setAssignedRole('resourceLoader');
  if (request.logLevel) {
    setWorkerLogLevel(request.logLevel);
  }
  ApexCapabilitiesManager.getInstance().setMode(
    request.serverMode ?? 'production',
  );
  (
    globalThis as Record<string, unknown>
  ).__apexWorkerInitSymbolStateRecorderDetail =
    request.symbolStateRecorderDetail ?? 'off';

  return Effect.gen(function* () {
    if (request.spanCollectorUrl) {
      yield* Effect.tryPromise({
        try: () =>
          workerTracingHooks.initialize(
            request.spanCollectorUrl!,
            'apex-ls-worker-resourceLoader',
          ),
        catch: () => undefined,
      }).pipe(Effect.ignore);
    }
    const { ResourceLoader } = yield* Effect.promise(
      () => import('@salesforce/apex-lsp-parser-ast'),
    );
    yield* Effect.promise(() => ResourceLoader.getInstance().initialize());
    yield* Effect.logInfo('[resource-loader] stdlib loaded');
    return { ready: true };
  });
};

/** Schema-specific handlers for the resource-loader-only RPC server. */
export const resourceLoaderRpcHandlers = {
  WorkerRemoteStdlibWarmup: (
    request: Schema.Schema.Type<typeof WorkerRemoteStdlibWarmup>,
  ) =>
    withWorkerRequestTracing(
      'WorkerRemoteStdlibWarmup',
      request as { readonly traceContext?: string },
      Effect.succeed({ ok: true as const }),
    ),

  ResourceLoaderGetSymbolTable: (
    request: Schema.Schema.Type<typeof ResourceLoaderGetSymbolTable>,
  ) =>
    withWorkerRequestTracing(
      'ResourceLoaderGetSymbolTable',
      request,
      Effect.gen(function* () {
        const { ResourceLoader } = yield* Effect.promise(
          () => import('@salesforce/apex-lsp-parser-ast'),
        );
        const symbolTable = yield* Effect.promise(() =>
          ResourceLoader.getInstance().getSymbolTable(request.classPath),
        );
        return symbolTable
          ? {
              found: true as const,
              symbolTable: symbolTableForWire(symbolTable),
            }
          : { found: false as const };
      }),
    ),

  ResourceLoaderGetSymbolTables: (
    request: Schema.Schema.Type<typeof ResourceLoaderGetSymbolTables>,
  ) =>
    withWorkerRequestTracing(
      'ResourceLoaderGetSymbolTables',
      request,
      Effect.gen(function* () {
        const { ResourceLoader } = yield* Effect.promise(
          () => import('@salesforce/apex-lsp-parser-ast'),
        );
        const loader = ResourceLoader.getInstance();
        const entries: Record<string, unknown> = {};
        for (const classPath of request.classPaths) {
          const symbolTable = yield* Effect.promise(() =>
            loader.getSymbolTable(classPath),
          );
          if (symbolTable) {
            entries[classPath] = symbolTableForWire(symbolTable);
          }
        }
        return { entries };
      }),
    ),

  ResourceLoaderGetFile: (
    request: Schema.Schema.Type<typeof ResourceLoaderGetFile>,
  ) =>
    withWorkerRequestTracing(
      'ResourceLoaderGetFile',
      request,
      Effect.gen(function* () {
        const { ResourceLoader } = yield* Effect.promise(
          () => import('@salesforce/apex-lsp-parser-ast'),
        );
        const content = yield* Effect.promise(() =>
          ResourceLoader.getInstance().getFile(request.path),
        );
        return content === undefined
          ? { found: false as const }
          : { found: true as const, content };
      }),
    ),

  ResourceLoaderResolveClass: (
    request: Schema.Schema.Type<typeof ResourceLoaderResolveClass>,
  ) =>
    withWorkerRequestTracing(
      'ResourceLoaderResolveClass',
      request,
      Effect.gen(function* () {
        const { ResourceLoader } = yield* Effect.promise(
          () => import('@salesforce/apex-lsp-parser-ast'),
        );
        const fqn = ResourceLoader.getInstance().resolveStandardClassFqn(
          request.className,
        );
        return fqn === null
          ? { found: false as const }
          : { found: true as const, fqn };
      }),
    ),

  ResourceLoaderGetStandardNamespaces: (
    request: Schema.Schema.Type<typeof ResourceLoaderGetStandardNamespaces>,
  ) =>
    withWorkerRequestTracing(
      'ResourceLoaderGetStandardNamespaces',
      request,
      Effect.gen(function* () {
        const { ResourceLoader } = yield* Effect.promise(
          () => import('@salesforce/apex-lsp-parser-ast'),
        );
        const namespaces: Record<string, string[]> = {};
        for (const [
          name,
          classes,
        ] of ResourceLoader.getInstance().getStandardNamespaces()) {
          namespaces[name] = classes.map((entry) =>
            typeof entry === 'string' ? entry : entry.value,
          );
        }
        return { namespaces };
      }),
    ),
};

/** Concrete per-operation worker implementations used by the RPC server. */

export const workerHandlers = {
  InitializeCompilationWorker: (req) =>
    guardRole('InitializeCompilationWorker').pipe(
      Effect.flatMap(() =>
        compilationHandlers.InitializeCompilationWorker(req),
      ),
    ),

  CompileApexFile: (req) =>
    guardRole('CompileApexFile').pipe(
      Effect.flatMap(() => compilationHandlers.CompileApexFile(req)),
    ),

  WorkerInit: (req) => {
    if (assignedRole !== null) {
      return Effect.die(
        new Error('WorkerInit received but role already assigned'),
      );
    }
    if (req.protocolVersion !== WIRE_PROTOCOL_VERSION) {
      return Effect.die(
        new Error(
          `Worker protocol mismatch: coordinator=${req.protocolVersion}, ` +
            `worker=${WIRE_PROTOCOL_VERSION}`,
        ),
      );
    }
    setAssignedRole(req.role);
    if (req.logLevel) {
      setWorkerLogLevel(req.logLevel);
    }
    const resolvedServerMode = req.serverMode ?? 'production';
    ApexCapabilitiesManager.getInstance().setMode(resolvedServerMode);
    (globalThis as Record<string, unknown>).__apexWorkerInitServerMode =
      resolvedServerMode;
    (
      globalThis as Record<string, unknown>
    ).__apexWorkerInitSymbolStateRecorderDetail =
      req.symbolStateRecorderDetail ?? 'off';

    return Effect.gen(function* () {
      if (req.spanCollectorUrl) {
        const serviceName = `apex-ls-worker-${req.role}`;
        yield* Effect.tryPromise({
          try: () =>
            workerTracingHooks.initialize(req.spanCollectorUrl!, serviceName),
          catch: (error) => {
            getLogger().log(
              'error',
              `Failed to initialize worker tracing: ${error}`,
            );
            return undefined;
          },
        }).pipe(Effect.ignore);
      }
      yield* Effect.logInfo(
        `[worker] role=${req.role} protocol=v${req.protocolVersion}/${WIRE_PROTOCOL_VERSION}` +
          ` logLevel=${currentWorkerLogLevel}` +
          (req.spanCollectorUrl ? ' tracing=enabled' : ''),
      );
    }).pipe(Effect.flatMap(() => handleWorkerInitRole(req)));
  },

  PingWorker: (req) =>
    withWorkerRequestTracing(
      'PingWorker',
      req as { readonly traceContext?: string },
      guardRole('PingWorker').pipe(Effect.map(() => ({ echo: req.echo }))),
    ),

  WorkerRemoteStdlibWarmup: (_req) =>
    guardRole('WorkerRemoteStdlibWarmup').pipe(
      Effect.flatMap(() =>
        Effect.gen(function* () {
          if (assignedRole === 'dataOwner') {
            yield* ensureDataOwnerServices;
            yield* Effect.tryPromise({
              try: () => warmRemoteStdlibNamespaceCacheShared(),
              catch: (e) => ({
                _tag: 'WorkerRemoteStdlibWarmupError' as const,
                message: e instanceof Error ? e.message : String(e),
              }),
            });
          } else if (assignedRole === 'lspRequest') {
            yield* ensureRequestServices;
            yield* Effect.tryPromise({
              try: () => warmRemoteStdlibNamespaceCacheShared(),
              catch: (e) => ({
                _tag: 'WorkerRemoteStdlibWarmupError' as const,
                message: e instanceof Error ? e.message : String(e),
              }),
            });
          } else if (assignedRole === 'resourceLoader') {
            // resourceLoader IS the stdlib source - warm it by initializing ResourceLoader
            // which triggers stdlib protobuf loading and namespace indexing
            const { ResourceLoader } = yield* Effect.promise(
              () => import('@salesforce/apex-lsp-parser-ast'),
            );
            yield* Effect.tryPromise({
              try: () => ResourceLoader.getInstance().initialize(),
              catch: (e) => ({
                _tag: 'WorkerRemoteStdlibWarmupError' as const,
                message: e instanceof Error ? e.message : String(e),
              }),
            });
          }
          return { ok: true as const };
        }),
      ),
    ),

  DataOwnerPreloadStandardNamespaces: (req) =>
    guardRole('DataOwnerPreloadStandardNamespaces').pipe(
      Effect.flatMap(() =>
        dataOwnerWrite(
          Effect.gen(function* () {
            const svc = yield* ensureDataOwnerServices;
            const result = yield* Effect.tryPromise({
              try: () => preloadStandardNamespaces(svc, req.namespaces),
              catch: (e) => ({
                _tag: 'DataOwnerPreloadStandardNamespacesError' as const,
                message: e instanceof Error ? e.message : String(e),
              }),
            });
            yield* Effect.logInfo(
              `[DATA-OWNER] stdlib preload: ${result.loadedClasses}/${result.totalClasses} classes ` +
                `from [${result.namespaces.join(', ')}]`,
            );
            return {
              namespaces: [...result.namespaces],
              loadedClasses: result.loadedClasses,
              totalClasses: result.totalClasses,
              missingNamespaces: [...result.missingNamespaces],
              failedClasses: [...result.failedClasses],
            };
          }),
        ),
      ),
    ),

  // -- Data-owner handlers (routed through internal tiered queue) ------------

  QuerySymbolSubset: (req) =>
    guardRole('QuerySymbolSubset').pipe(
      Effect.flatMap(() =>
        dataOwnerRead(
          Effect.gen(function* () {
            const svc = yield* ensureDataOwnerServices;
            const sm = svc.symbolManager;
            const storage = svc.storageManager.getStorage();
            const cache = getDocumentStateCache();

            const entries: Record<string, unknown> = {};
            const versions: Record<string, number> = {};
            const detailLevels: Record<
              string,
              'public-api' | 'protected' | 'private' | 'full'
            > = {};
            const graphRevisions: Record<string, number> = {};
            const includeEntries = req.includeEntries !== false;

            // `occurrenceReferences` must stay in this payload (unlike
            // ResolveDependentUris): the pool holds the fetched copy of the
            // cursor file's table and writeBackEnrichedSymbols re-serializes it
            // to the data owner (DispatchCrossFileEnrichment, diagnostic
            // prerequisite enrichment). Dropping the field here would make that
            // write-back erase the file's body occurrences, which
            // find-references reads from the data owner's tables.
            const serializeSt = (st: SymbolTable) => symbolTableForWire(st);

            for (const uri of req.uris) {
              if (includeEntries) {
                const st = yield* Effect.promise(() =>
                  sm.getSymbolTableForFile(uri),
                );
                entries[uri] = st ? serializeSt(st) : null;
              }

              // Get document version
              const doc = yield* Effect.promise(() => storage.getDocument(uri));
              versions[uri] = doc?.version ?? -1;

              // Get detail level from cache
              const state = cache.getCurrentState(uri);
              const level = state?.symbolCollectionLevel ?? 'public-api';
              // Ensure type safety
              detailLevels[uri] =
                level === 'public-api' ||
                level === 'protected' ||
                level === 'private' ||
                level === 'full'
                  ? level
                  : 'public-api';
              graphRevisions[uri] = sm.getSymbolTableRevision?.() ?? 0;
            }

            return { entries, versions, detailLevels, graphRevisions };
          }),
        ),
      ),
    ),

  // Deterministic readiness wait: block until the symbol graph for
  // {uri, version} is populated, or report why not.
  //
  // "Snapshot in runner, await outside": the serial data-owner fiber must never
  // block on a Deferred whose resolver (UpdateSymbolSubset) is queued behind it
  // on that same fiber — that is a self-deadlock. So the only work done *inside*
  // the runner (peekReadiness) is a fast, non-blocking read that returns either
  // an immediate verdict or the latch's Deferred handle. The actual wait happens
  // here, on the handler's own fiber.
  AwaitSymbolReadiness: (req) =>
    guardRole('AwaitSymbolReadiness').pipe(
      Effect.flatMap(() => {
        // Peek: resolve the current state through the serial runner without
        // blocking it. Returns the latch's Deferred only when a compile for this
        // (or a newer) version is actually pending.
        // A negative req.version means "match whatever version is currently
        // armed" — the coordinator gate uses it when the triggering request
        // (e.g. documentSymbol) carries no version of its own and simply wants
        // the latest open/change to finish compiling.
        const matchLatest = req.version < 0;
        const peekReadiness = dataOwnerRead(
          Effect.gen(function* () {
            const svc = yield* ensureDataOwnerServices;
            const st = yield* Effect.promise(() =>
              svc.symbolManager.getSymbolTableForFile(req.uri),
            );
            const latch = readinessLatches.get(req.uri);
            if (symbolsAreCurrent(req.uri, req.version, st != null)) {
              return { kind: 'ready' as const };
            }
            if (!latch) {
              // Nothing armed: no open/change is driving a compile for this URI.
              // The coordinator decides whether to fall back to a local handler.
              return { kind: 'no-latch' as const };
            }
            if (!matchLatest && latch.version > req.version) {
              // A newer edit superseded the version we were asked about.
              return { kind: 'stale-version' as const };
            }
            return { kind: 'await' as const, deferred: latch.deferred };
          }),
        );

        return Effect.gen(function* () {
          const startedAt = Date.now();
          const withElapsed = <T extends { ready: boolean }>(result: T) => ({
            ...result,
            handlerElapsedMs: Date.now() - startedAt,
            handlerStartedAtMs: startedAt,
            responseReadyAtMs: Date.now(),
          });
          const snapshot = yield* peekReadiness;
          if (snapshot.kind === 'ready') {
            return withElapsed({ ready: true });
          }
          if (snapshot.kind === 'no-latch') {
            return withElapsed({
              ready: false,
              reason: 'no-compile-pending' as const,
            });
          }
          if (snapshot.kind === 'stale-version') {
            return withElapsed({
              ready: false,
              reason: 'stale-version' as const,
            });
          }

          // Await the latch off the serial fiber, bounded by the caller's
          // timeout. A `false` here means the timer won the race.
          const fired = yield* Deferred.await(snapshot.deferred).pipe(
            Effect.as(true),
            Effect.timeoutOrElse({
              duration: `${req.timeoutMs} millis`,
              orElse: () => Effect.succeed(false),
            }),
          );
          if (!fired) {
            return withElapsed({ ready: false, reason: 'timeout' as const });
          }

          // The latch resolves on a successful merge, on supersession by a newer
          // version, AND on a rejected write-back (armReadiness/clearReadiness/
          // the reject branches). Re-peek with the SAME currency check as the
          // initial peek (symbolsAreCurrent) to tell a real merge from a stale
          // wake-up: a supersession or rejected-write-back wake-up leaves the
          // prior version's table present while the merged version has NOT
          // advanced — reporting ready off that stale table is the bug. When not
          // current, return stale-version so the coordinator re-issues the gate
          // against the newer version.
          const after = yield* dataOwnerRead(
            Effect.gen(function* () {
              const svc = yield* ensureDataOwnerServices;
              const st = yield* Effect.promise(() =>
                svc.symbolManager.getSymbolTableForFile(req.uri),
              );
              return symbolsAreCurrent(req.uri, req.version, st != null);
            }),
          );
          return withElapsed(
            after
              ? { ready: true }
              : { ready: false, reason: 'stale-version' as const },
          );
        });
      }),
    ),

  UpdateSymbolSubset: (req) =>
    guardRole('UpdateSymbolSubset').pipe(
      Effect.flatMap(() =>
        dataOwnerWrite(
          Effect.gen(function* () {
            writeBackMetrics.attempted++;

            const svc = yield* ensureDataOwnerServices;
            const storage = svc.storageManager.getStorage();
            const cache = getDocumentStateCache();

            // Version validation
            const currentDoc = yield* Effect.promise(() =>
              storage.getDocument(req.uri),
            );

            if (!currentDoc) {
              writeBackMetrics.rejectedDocumentMissing++;
              yield* Effect.annotateCurrentSpan(
                'data_owner.outcome',
                'rejected-document-missing',
              );
              yield* Effect.annotateCurrentSpan(
                symbolStateAttributes(() => ({
                  phase: 'enrichment.write_back.reject',
                  uri: req.uri,
                  workerId,
                  workerRole: assignedRole ?? 'unassigned',
                  documentVersion: req.documentVersion,
                  outcome: 'rejected-document-missing',
                })),
              );
              yield* Effect.logDebug(
                `[DATA-OWNER] Write-back rejected: document not found for ${req.uri}`,
              );
              // Terminal for this version: no document means no awaiter can ever
              // be satisfied by it. Release so the coordinator stops waiting and
              // falls back rather than blocking the full gate budget.
              resolveReadiness(req.uri, req.documentVersion);
              return {
                accepted: false,
                merged: 0,
                versionMismatch: false,
              };
            }

            if (currentDoc.version !== req.documentVersion) {
              writeBackMetrics.rejectedVersionMismatch++;
              yield* Effect.annotateCurrentSpan({
                'data_owner.outcome': 'rejected-version-mismatch',
                'document.current_version': currentDoc.version,
                ...symbolStateAttributes(() => ({
                  phase: 'enrichment.write_back.reject',
                  uri: req.uri,
                  workerId,
                  workerRole: assignedRole ?? 'unassigned',
                  documentVersion: req.documentVersion,
                  ownerVersion: currentDoc.version,
                  content: currentDoc.getText(),
                  outcome: 'rejected-version-mismatch',
                })),
              });
              yield* Effect.logDebug(
                '[DATA-OWNER] Write-back rejected: version mismatch ' +
                  `(current=${currentDoc.version}, update=${req.documentVersion}) ` +
                  `for ${req.uri} from ${req.sourceWorkerId}`,
              );
              // The compile was for a stale version; the current version's
              // write-back (if any) will resolve its own latch. Release any
              // awaiter for this version so it re-evaluates.
              resolveReadiness(req.uri, req.documentVersion);
              return {
                accepted: false,
                merged: 0,
                versionMismatch: true,
              };
            }

            // Source validation: the table must have been built from this
            // version's stored text. A request worker can hold the owner's
            // previous table (or newer live text) while it reports the stored
            // version; merging that table would overwrite this version's own
            // compile with declarations from different source.
            const tableVersion = (
              req.enrichedSymbolTable as {
                metadata?: { documentVersion?: number };
              } | null
            )?.metadata?.documentVersion;
            const sourceMismatch =
              tableVersion !== undefined && tableVersion !== req.documentVersion
                ? 'table-version'
                : req.sourceContentFingerprint !== undefined &&
                    req.sourceContentFingerprint !==
                      textFingerprint(currentDoc.getText())
                  ? 'content'
                  : undefined;
            if (sourceMismatch) {
              writeBackMetrics.rejectedSourceMismatch++;
              yield* Effect.annotateCurrentSpan({
                'data_owner.outcome': `rejected-${sourceMismatch}-mismatch`,
                'document.table_version': tableVersion ?? -1,
                ...symbolStateAttributes(() => ({
                  phase: 'enrichment.write_back.reject',
                  uri: req.uri,
                  workerId,
                  workerRole: assignedRole ?? 'unassigned',
                  documentVersion: req.documentVersion,
                  ownerVersion: currentDoc.version,
                  tableVersion,
                  content: currentDoc.getText(),
                  outcome: `rejected-${sourceMismatch}-mismatch`,
                })),
              });
              yield* Effect.logDebug(
                `[DATA-OWNER] Write-back rejected: ${sourceMismatch} mismatch ` +
                  `(table=v${tableVersion ?? '?'}, update=v${req.documentVersion}) ` +
                  `for ${req.uri} from ${req.sourceWorkerId}`,
              );
              // Not terminal for this version: the owner's own compile of the
              // stored text resolves the readiness latch when it commits.
              return {
                accepted: false,
                merged: 0,
                versionMismatch: true,
              };
            }

            // Detail level validation
            // When no cache entry exists (file not yet compiled on data-owner),
            // currentOrder is 0 so any write-back level is accepted.
            const currentState = cache.getCurrentState(req.uri);
            const rawLevel = currentState?.symbolCollectionLevel;
            const currentOrder =
              rawLevel === 'public-api' ||
              rawLevel === 'protected' ||
              rawLevel === 'private' ||
              rawLevel === 'full'
                ? getLayerOrderIndex(rawLevel)
                : 0;
            const enrichedOrder = getLayerOrderIndex(req.enrichedDetailLevel);

            // The detail-level downgrade guard prevents a poorer enrichment from
            // overwriting a richer one — but ONLY for the SAME document version.
            // A write-back for a NEWER version carries fresh content and MUST
            // merge even at an equal/lower detail level: the cached level
            // describes the OLD version's symbols, which are now stale. Guarding
            // on level alone dropped a new version's symbols whenever its compile
            // happened to land at the same level (e.g. public-api after an edit),
            // leaving the graph stuck on the prior version's symbols until some
            // later write-back happened to raise the level. Only skip when the
            // cache is at the same-or-newer version AND same-or-richer level.
            const cachedVersion = currentState?.documentVersion ?? -1;
            const sameOrOlderVersion = req.documentVersion <= cachedVersion;
            if (
              sameOrOlderVersion &&
              enrichedOrder <= currentOrder &&
              !req.semanticEnrichment
            ) {
              writeBackMetrics.rejectedDetailLevel++;
              yield* Effect.annotateCurrentSpan({
                'data_owner.outcome': 'rejected-detail-level',
                'document.cached_version': cachedVersion,
                'symbol.current_detail_level': rawLevel ?? 'none',
                ...symbolStateAttributes(() => ({
                  phase: 'enrichment.write_back.skip',
                  uri: req.uri,
                  workerId,
                  workerRole: assignedRole ?? 'unassigned',
                  documentVersion: req.documentVersion,
                  ownerVersion: currentDoc.version,
                  content: currentDoc.getText(),
                  detailLevel: rawLevel,
                  outcome: 'already-current-or-richer',
                })),
              });
              yield* Effect.logDebug(
                `[DATA-OWNER] Write-back skipped: already have ${rawLevel ?? 'none'} ` +
                  `(order=${currentOrder}) >= ${req.enrichedDetailLevel} ` +
                  `at v${cachedVersion} >= v${req.documentVersion} for ${req.uri}`,
              );
              // Symbols at this (or a richer) level are already in the graph for
              // this (or a newer) version — the awaiter's data IS ready. Release.
              resolveReadiness(req.uri, req.documentVersion);
              return { accepted: false, merged: 0, versionMismatch: false };
            }

            // Rehydrate the parser-owned DTO received through native worker
            // structured clone.
            const enrichedSt = yield* Effect.withSpan(
              'dataOwner.update.deserialize',
              { attributes: { 'document.uri': req.uri } },
            )(
              Effect.gen(function* () {
                const { SymbolTable } = yield* Effect.promise(
                  () => import('@salesforce/apex-lsp-parser-ast'),
                );
                return SymbolTable.fromSerializedData(
                  req.enrichedSymbolTable as never,
                );
              }),
            );

            const mergedCount = enrichedSt.getAllSymbols().length;
            const referenceCount = enrichedSt.getAllReferences().length;

            // Merge into symbol manager (returns Effect, so yield directly)
            yield* Effect.withSpan('dataOwner.update.mergeSymbols', {
              attributes: {
                'document.uri': req.uri,
                'document.version': req.documentVersion,
                'symbol.count': mergedCount,
                'reference.count': referenceCount,
              },
            })(
              svc.symbolManager.addSymbolTable(
                enrichedSt,
                req.uri,
                req.documentVersion,
                false, // hasErrors
              ),
            );

            // Populate cross-file incoming edges for this file now that its
            // symbols are merged. During workspace batch load the workspace load
            // session is active and we skip eager full per-file resolution —
            // addSymbolTable already deferred supertype edges to deferredResolutions
            // (drained at session end), and ordinary cross-file refs resolve on-demand
            // via PrerequisiteOrchestrationService. After the workspace load session
            // ends, single-file didOpen/didChange write-backs (session inactive) still
            // resolve eagerly for that one file — bounded, correct interactive behavior.
            if (!svc.symbolManager.isWorkspaceLoadSessionActive()) {
              yield* Effect.withSpan('dataOwner.update.resolveCrossFile', {
                attributes: {
                  'document.uri': req.uri,
                  'reference.count': referenceCount,
                },
              })(svc.symbolManager.resolveCrossFileReferencesForFile(req.uri));
            }

            // Update cache with the enriched symbol collection level.
            cache.merge(req.uri, {
              documentVersion: req.documentVersion,
              symbolCollectionLevel: req.enrichedDetailLevel,
              timestamp: Date.now(),
            });

            writeBackMetrics.accepted++;
            writeBackMetrics.totalSymbolsMerged += mergedCount;

            yield* Effect.annotateCurrentSpan({
              'data_owner.outcome': 'accepted',
              'symbol.count': mergedCount,
              'reference.count': referenceCount,
              ...symbolStateAttributes((detail) => ({
                phase: 'enrichment.write_back.accept',
                uri: req.uri,
                workerId,
                workerRole: assignedRole ?? 'unassigned',
                documentVersion: req.documentVersion,
                ownerVersion: currentDoc.version,
                tableVersion: enrichedSt.getMetadata().documentVersion,
                parseCompleteness: enrichedSt.getMetadata().parseCompleteness,
                content: currentDoc.getText(),
                detailLevel: enrichedSt.getDetailLevel(),
                ...(detail === 'full'
                  ? {
                      symbols: enrichedSt
                        .getAllSymbols()
                        .map(compactSymbolForState),
                      references: enrichedSt
                        .getAllReferences()
                        .map(compactReferenceForState),
                    }
                  : {
                      symbolCount: mergedCount,
                      referenceCount,
                    }),
                outcome: 'accepted',
              })),
            });

            // Symbols for this version are now in the graph — release any
            // coordinator request awaiting readiness for this URI/version.
            resolveReadiness(req.uri, req.documentVersion);

            // Log to both Effect logger and console for debugging
            const logMsg =
              `[DATA-OWNER] Write-back accepted: ${mergedCount} symbols ` +
              `merged at ${req.enrichedDetailLevel} level for ${req.uri} ` +
              `(from ${req.sourceWorkerId})`;
            console.log(logMsg);
            yield* Effect.logDebug(logMsg);

            return {
              accepted: true,
              merged: mergedCount,
              versionMismatch: false,
            };
          }),
          {
            spanName: 'dataOwner.update.execute',
            attributes: {
              'document.uri': req.uri,
              'document.version': req.documentVersion,
              'symbol.detail_level': req.enrichedDetailLevel,
              'worker.source_id': req.sourceWorkerId,
            },
          },
        ),
      ),
    ),

  FindOccurrenceCandidates: (req) =>
    guardRole('FindOccurrenceCandidates').pipe(
      Effect.flatMap(() =>
        dataOwnerRead(
          Effect.gen(function* () {
            const svc = yield* ensureDataOwnerServices;
            return yield* svc.occurrenceCandidateService.findOccurrenceCandidates(
              req,
            );
          }),
          { spanName: 'dataOwner.rename.candidates' },
        ),
      ),
    ),

  // Find-references workspace query: reads occurrences from the parser-built
  // symbol tables this worker already holds, never from document text. Tables
  // that are stale (an open/change compile is in flight) are awaited off the
  // serial fiber, bounded by `readinessBudgetMs`, then rescanned; whatever is
  // still not current is counted in `incompleteCount` (plus a capped URI
  // sample) so the caller marks the result partial. Same peek-then-wait
  // discipline as AwaitSymbolReadiness.
  //
  // Serial-fiber note: the whole sweep is ONE dataOwnerRead item. Effect.yieldNow
  // inside the scan does not free the data-owner lane, so edit merges queue
  // behind the entire sweep (under ~250ms at 2000 tables). Chunking the sweep
  // across lane items is deferred: a document added between chunks could be
  // missed without being reported.
  FindReferenceOccurrences: (req) =>
    guardRole('FindReferenceOccurrences').pipe(
      Effect.flatMap(() =>
        Effect.gen(function* () {
          const startedAt = Date.now();
          const budgetMs = req.readinessBudgetMs ?? 2000;
          const scanAll = dataOwnerRead(
            Effect.gen(function* () {
              const svc = yield* ensureDataOwnerServices;
              const scanStartedAt = Date.now();
              const scan = yield* svc.referenceOccurrenceService.scan(req);
              yield* Effect.annotateCurrentSpan({
                'references.document_count': scan.documentCount,
                'references.scanned_table_count': scan.scannedTableCount,
                'references.occurrence_count': scan.occurrences.length,
                'references.pending_count': scan.pending.length,
                'references.degraded_count': scan.degradedTableCount,
                'references.scan_ms': Date.now() - scanStartedAt,
              });
              return {
                scan,
                workspaceLoadActive:
                  svc.symbolManager.isWorkspaceLoadSessionActive(),
              };
            }),
            { spanName: 'dataOwner.references.occurrences' },
          );
          const {
            first,
            occurrences,
            scannedTableCount,
            degradedTableCount,
            staleTableCount,
            incompleteUris,
            waitedMs,
          } = yield* collectOccurrencesWithReadiness({
            firstPass: scanAll,
            rescan: (uris) =>
              dataOwnerRead(
                Effect.gen(function* () {
                  const svc = yield* ensureDataOwnerServices;
                  return yield* svc.referenceOccurrenceService.scan(req, uris);
                }),
                { spanName: 'dataOwner.references.occurrences.retry' },
              ),
            budgetMs,
          });

          yield* Effect.annotateCurrentSpan({
            'references.document_count': first.scan.documentCount,
            'references.scanned_table_count': scannedTableCount,
            'references.occurrence_count': occurrences.length,
            'references.incomplete_count': incompleteUris.length,
            'references.degraded_count': degradedTableCount,
            'references.stale_table_count': staleTableCount,
            'references.readiness_wait_ms': waitedMs,
            'references.total_ms': Date.now() - startedAt,
            'references.outcome': classifyReferencesOutcome({
              incompleteCount: incompleteUris.length,
              degradedTableCount,
              workspaceLoadActive: first.workspaceLoadActive,
            }),
          });
          return {
            occurrences,
            incompleteCount: incompleteUris.length,
            incompleteSampleUris: sampleIncompleteUris(incompleteUris),
            documentCount: first.scan.documentCount,
            scannedTableCount,
            degradedTableCount,
            workspaceLoadActive: first.workspaceLoadActive,
          };
        }),
      ),
    ),

  CheckMemberConflicts: (req) =>
    guardRole('CheckMemberConflicts').pipe(
      Effect.flatMap(() =>
        dataOwnerRead(
          Effect.gen(function* () {
            const svc = yield* ensureDataOwnerServices;
            return yield* svc.renameAssistService.checkMemberConflicts(req);
          }),
        ),
      ),
    ),

  // renameMethod edit-target discovery (WI 5.2). Returns the type-family cone
  // (FQNs) whose calls the pool accepts as occurrences, plus each family type
  // that DECLARES a signature-matching method (an override site the rename must
  // rewrite). Runs on the data owner because only its post-load graph has the
  // complete subtype/implementor cone.
  ResolveMethodRenameFamily: (req) =>
    guardRole('ResolveMethodRenameFamily').pipe(
      Effect.flatMap(() =>
        dataOwnerRead(
          Effect.gen(function* () {
            const svc = yield* ensureDataOwnerServices;
            return yield* svc.renameAssistService.resolveMethodRenameFamily(
              req,
            );
          }),
        ),
      ),
    ),

  DrainDeferredReferences: (req) =>
    guardRole('DrainDeferredReferences').pipe(
      Effect.flatMap(() =>
        dataOwnerWrite(
          Effect.gen(function* () {
            const svc = yield* ensureDataOwnerServices;

            // End workspace load session and resolve all deferred files (if sessionId provided)
            let processedCount = 0;
            if (req.sessionId) {
              const sessionId = req.sessionId; // Capture for type narrowing
              processedCount = yield* Effect.promise(() =>
                svc.symbolManager.endWorkspaceLoadSession(sessionId),
              );
              yield* Effect.logInfo(
                `[DATA-OWNER] End workspace load session: ${sessionId}, ` +
                  `resolved=${processedCount} deferred files`,
              );
            }

            // Files this session stored but never committed (a failed compile
            // or a whole-call failure) stay unproven; only their waiters are
            // released. The batch handler runs this after every commit.
            if (req.sessionId) failIngestSession(req.sessionId);

            // Drain remaining deferred references (legacy behavior)
            const resolved =
              yield* svc.symbolManager.drainAllDeferredReferences();
            yield* Effect.annotateCurrentSpan(
              'reference.resolved_count',
              resolved,
            );
            yield* Effect.logDebug(
              `[DATA-OWNER] DrainDeferredReferences resolved ${resolved} additional edge(s)`,
            );
            return { resolved, processedCount };
          }),
          {
            spanName: 'dataOwner.references.drain',
            attributes: req.sessionId
              ? { 'workspace.session_id': req.sessionId }
              : {},
          },
        ),
      ),
    ),

  InstallSObjectArtifacts: (req) =>
    guardRole('InstallSObjectArtifacts').pipe(
      Effect.flatMap(() =>
        dataOwnerWrite(
          Effect.gen(function* () {
            const svc = yield* ensureDataOwnerServices;
            let installed = 0;

            for (const artifact of req.artifacts) {
              const ownerUri = ownerUriForSObject(artifact.name);
              const existing = yield* Effect.promise(() =>
                svc.symbolManager.getSymbolTableForFile(ownerUri),
              );
              const version =
                (existing?.getMetadata().documentVersion ?? 0) + 1;
              const table = yield* Effect.try({
                try: () =>
                  composeSObjectSymbolTable(artifact.describe, version),
                catch: (error) => ({
                  _tag: 'InstallSObjectArtifactsError' as const,
                  message:
                    error instanceof Error ? error.message : String(error),
                }),
              });
              yield* svc.symbolManager.addSymbolTable(
                table,
                ownerUri,
                version,
                false,
              );
              installed++;
            }

            if (installed > 0 && req.originUri) {
              yield* svc.symbolManager.resolveCrossFileReferencesForFile(
                req.originUri,
              );
            }

            return { installed };
          }),
        ),
      ),
    ),

  ResolveDepUris: (req) =>
    guardRole('ResolveDepUris').pipe(
      Effect.flatMap(() =>
        dataOwnerRead(
          Effect.gen(function* () {
            const svc = yield* ensureDataOwnerServices;
            const sm = svc.symbolManager;

            const uris = new Set<string>();
            for (const name of req.classNames) {
              const files = yield* Effect.promise(() =>
                sm.findFilesForSymbol(name),
              );
              for (const f of files) uris.add(f);
            }

            const entries: Record<string, unknown> = {};
            for (const uri of uris) {
              const st = yield* Effect.promise(() =>
                sm.getSymbolTableForFile(uri),
              );
              if (st) {
                // Key the entry by the table's CANONICAL fileUri, not the
                // lookup `uri`. findFilesForSymbol strips the `file://` scheme
                // (returns `/test/X.cls`), so keying by `uri` would make the
                // requesting worker ingest the table under a schemeless URI that
                // never matches its references' `file:///test/X.cls` targets —
                // cross-file edges then fail to bind and find-references on a
                // usage of this type returns []. getFileUri() preserves scheme.
                const canonicalUri = st.getFileUri();
                // Ingest-only: the pool adds this table for cross-file edges and
                // never scans or writes it back, so `occurrenceReferences` is
                // omitted (see resolveDependentUris.serializeSymbolTable).
                entries[canonicalUri] = {
                  ...symbolTableForWire(st),
                  occurrenceReferences: undefined,
                  fileUri: canonicalUri,
                };
              }
            }

            return { entries };
          }),
        ),
      ),
    ),

  DataOwnerQuerySymbolByName: (req) =>
    guardRole('DataOwnerQuerySymbolByName').pipe(
      Effect.flatMap(() =>
        dataOwnerRead(
          Effect.gen(function* () {
            const svc = yield* ensureDataOwnerServices;
            const sm = svc.symbolManager;

            // Resolve a batch (`names`) or a single name. Batching lets an
            // enrichment worker collapse N per-keystroke blocking round-trips
            // into one. De-dupe so a name repeated across callers is queried
            // once.
            const queryNames = [
              ...new Set(
                (req.names && req.names.length > 0
                  ? req.names
                  : req.name
                    ? [req.name]
                    : []
                ).filter((n): n is string => !!n),
              ),
            ];

            // Optional namespace hint: a qualified reference (`MyNs.Foo`)
            // carries its leading qualifier so the data-owner can disambiguate
            // same-named matches across namespaces. Applied as a SOFT
            // preference, not a hard filter — if no symbol's namespace matches
            // the hint, fall back to all matches. This keeps inner-class
            // qualifiers (`Outer.Inner`, where `Outer` is a type, not a
            // namespace) working: nothing matches the hint, so all candidates
            // are returned as before.
            const nsHint = req.namespace?.toLowerCase();
            const symbolNamespace = (s: {
              namespace?: unknown;
            }): string | undefined => {
              const ns = s.namespace;
              if (!ns) return undefined;
              return (typeof ns === 'string' ? ns : String(ns)).toLowerCase();
            };

            const matches: Array<{
              name: string;
              fileUri: string;
              kind?: string;
            }> = [];
            const uris = new Set<string>();
            for (const queryName of queryNames) {
              // The data-owner holds ALL workspace symbols, so its name index
              // resolves names an enrichment worker's local subset may miss.
              const symbols = yield* Effect.promise(() =>
                sm.findSymbolByName(queryName),
              );
              const withFile = symbols.filter((s) => !!s?.fileUri);
              // Prefer the namespace-matched subset when the hint actually
              // matches something; otherwise keep every candidate.
              const nsMatched = nsHint
                ? withFile.filter((s) => symbolNamespace(s) === nsHint)
                : [];
              const selected = nsMatched.length > 0 ? nsMatched : withFile;
              for (const symbol of selected) {
                matches.push({
                  name: symbol.name,
                  fileUri: symbol.fileUri!,
                  kind:
                    typeof symbol.kind === 'string' ? symbol.kind : undefined,
                });
                uris.add(symbol.fileUri!);
              }
            }

            // Return the owning files' symbol tables so the worker can ingest
            // them and finish resolving the reference (mirrors ResolveDepUris).
            const entries: Record<string, unknown> = {};
            for (const uri of uris) {
              const st = yield* Effect.promise(() =>
                sm.getSymbolTableForFile(uri),
              );
              if (st) {
                // Ingest-only (same as ResolveDepUris): no occurrenceReferences.
                entries[uri] = {
                  ...symbolTableForWire(st),
                  occurrenceReferences: undefined,
                };
              }
            }

            return { matches, entries };
          }),
        ),
      ),
    ),

  ResolveDependentUris: (req) =>
    guardRole('ResolveDependentUris').pipe(
      Effect.flatMap(() =>
        dataOwnerRead(
          Effect.gen(function* () {
            const svc = yield* ensureDataOwnerServices;
            const { resolveDependentUris } = yield* Effect.promise(
              () => import('@salesforce/apex-lsp-parser-ast'),
            );
            const result = yield* Effect.promise(() =>
              resolveDependentUris(svc.symbolManager, req.uri, req.symbolName),
            );
            const wire: Record<string, unknown> = {};
            for (const [uri, entry] of Object.entries(result.entries)) {
              wire[uri] = entry;
            }
            return { entries: wire };
          }),
        ),
      ),
    ),

  BeginWorkspaceLoadSession: (req) =>
    guardRole('BeginWorkspaceLoadSession').pipe(
      Effect.flatMap(() =>
        dataOwnerWrite(
          Effect.gen(function* () {
            const svc = yield* ensureDataOwnerServices;
            svc.symbolManager.beginWorkspaceLoadSession(req.sessionId);
            yield* Effect.logInfo(
              `[DATA-OWNER] Begin workspace load session: ${req.sessionId}`,
            );
            return { ok: true as const };
          }),
        ),
      ),
    ),

  WorkspaceBatchCompileOnDataOwner: (req) =>
    guardRole('WorkspaceBatchCompileOnDataOwner').pipe(
      Effect.flatMap(() =>
        Effect.gen(function* () {
          const pool = yield* CompilationWorkerPool;
          if (!pool.available) {
            return yield* new CompilationPoolUnavailable({
              message:
                'Workspace compilation requires the data-owner-managed compilation pool',
            });
          }

          yield* Effect.logInfo(
            '[DATA-OWNER] WorkspaceBatchCompileOnDataOwner received: ' +
              `${req.entries.length} files, poolSize=${pool.size}, ` +
              `workerConcurrency=${pool.concurrency}`,
          );
          const batchStartTime = Date.now();
          const svc = yield* ensureDataOwnerServices;
          // CPU parallelism comes from distinct Effect Workers. The worker's
          // own Effect concurrency controls request scheduling, not additional
          // CPU execution within that worker. Keeping workspace admission at
          // one request per backing worker also avoids preloading the Effect
          // pool's FIFO lease queue: an interactive request that arrives while
          // all workers are busy waits ahead of the next, not-yet-submitted
          // workspace file.
          const compilationParallelism = Math.max(1, pool.size);
          const resultBufferCapacity = Math.max(1, pool.size * 4);

          yield* Effect.annotateCurrentSpan({
            'workspace.session_id': req.sessionId,
            'workspace.file_count': req.entries.length,
            'workspace.content_chars': req.entries.reduce(
              (total, entry) => total + entry.content.length,
              0,
            ),
            'workspace.worker_count': pool.size,
            'workspace.concurrency_per_worker': pool.concurrency,
            'workspace.compile_parallelism': compilationParallelism,
            'workspace.result_buffer_capacity': resultBufferCapacity,
            'workspace.compile_location': 'data-owner-effect-worker-pool',
          });

          const pipeline = yield* runWorkspaceCompilationPipeline({
            entries: req.entries,
            parallelism: compilationParallelism,
            bufferCapacity: resultBufferCapacity,
            compile: (entry) =>
              pool.execute(
                new CompileApexFile({
                  uri: entry.uri,
                  content: entry.content,
                  languageId: entry.languageId,
                  version: entry.version,
                  detailLevel: 'public-api',
                  collectReferences: true,
                  traceContext: req.traceContext,
                }),
                'low',
              ),
            commit: (compiled, entry, index) =>
              dataOwnerWrite(
                Effect.gen(function* () {
                  const storage = svc.storageManager.getStorage();
                  const currentDocument = yield* Effect.promise(() =>
                    storage.getDocument(entry.uri),
                  );
                  // Same guard as WorkspaceBatchIngest: the on-disk text must
                  // not overwrite an open editor buffer's symbols (VS Code
                  // versions start at 1, so the version check alone cannot
                  // tell a freshly opened buffer from the disk ingest).
                  const openDocumentWins =
                    DocumentLifecycleState.getInstance().shouldSkipWorkspaceIngest(
                      entry.uri,
                      entry.sessionEpoch,
                    );
                  // A newer ingest (another session) re-stored this file's
                  // text after our entry was read: our compiled table is for
                  // text that is no longer stored, and the newer session's own
                  // commit will settle the marker.
                  const markerSession = ingestPendingSession(entry.uri);
                  const supersededByNewerIngest =
                    markerSession !== undefined &&
                    markerSession !== req.sessionId;
                  if (
                    !currentDocument ||
                    currentDocument.version !== entry.version ||
                    openDocumentWins ||
                    supersededByNewerIngest
                  ) {
                    yield* Effect.annotateCurrentSpan({
                      'workspace.merge_outcome': !currentDocument
                        ? 'rejected-document-missing'
                        : openDocumentWins
                          ? 'rejected-open-document'
                          : supersededByNewerIngest
                            ? 'rejected-superseded-ingest'
                            : 'rejected-version-mismatch',
                      'document.current_version':
                        currentDocument?.version ?? -1,
                    });
                    // An open buffer's latch is settled by its own compile,
                    // not by this rejected disk ingest at a coincident version.
                    if (!openDocumentWins) {
                      resolveReadiness(entry.uri, entry.version);
                    }
                    // Our own marker for a file that can no longer commit
                    // (deleted, edited past it, opened): release it.
                    settleIngest(entry.uri, req.sessionId);
                    return { outcome: 'rejected' as const };
                  }

                  // The stored text is exactly what this entry compiled, so
                  // its table must win even over a higher-versioned leftover
                  // (client versions reset to 1 across close/re-push).
                  const existingTable = yield* Effect.promise(() =>
                    svc.symbolManager.getSymbolTableForFile(entry.uri),
                  );
                  const existingTableVersion =
                    existingTable?.getMetadata().documentVersion;
                  const supersede =
                    markerSession === req.sessionId ||
                    (existingTableVersion !== undefined &&
                      existingTableVersion > entry.version);

                  const deserializeStart = Date.now();
                  const symbolTable = reconstructCompiledSymbolTable(compiled);
                  const deserializeMs = Date.now() - deserializeStart;

                  const mergeStart = Date.now();
                  yield* svc.symbolManager.addSymbolTable(
                    symbolTable,
                    entry.uri,
                    entry.version,
                    compiled.parserDiagnostics.length > 0,
                    { supersede },
                  );
                  const mergeMs = Date.now() - mergeStart;
                  getDocumentStateCache().merge(entry.uri, {
                    documentVersion: entry.version,
                    symbolCollectionLevel: 'public-api',
                    timestamp: Date.now(),
                  });
                  resolveReadiness(entry.uri, entry.version);
                  settleIngest(entry.uri, req.sessionId);

                  yield* Effect.annotateCurrentSpan({
                    'workspace.compile_ms': compiled.metrics.compileMs,
                    'workspace.serialize_ms': compiled.metrics.serializeMs,
                    'workspace.payload_size_bytes':
                      compiled.metrics.payloadSizeBytes,
                    'workspace.deserialize_ms': deserializeMs,
                    'workspace.merge_ms': mergeMs,
                    'workspace.merge_outcome': 'compiled',
                    'symbol.count': compiled.metrics.symbolCount,
                    'reference.count': compiled.metrics.referenceCount,
                  });
                  return { outcome: 'compiled' as const };
                }),
                {
                  spanName: 'workspace.file.commit',
                  attributes: {
                    'workspace.session_id': req.sessionId,
                    'workspace.file_index': index,
                    'workspace.file_total': req.entries.length,
                    'document.uri': entry.uri,
                    'document.version': entry.version,
                  },
                },
              ),
          });

          for (const failure of pipeline.failures) {
            resolveReadiness(failure.entry.uri, failure.entry.version);
            // Not committed: the file stays unproven (marker kept) but its
            // waiters are released now rather than at session close.
            failIngestSession(req.sessionId, failure.entry.uri);
            yield* Effect.logWarning(
              `[DATA-OWNER] Workspace compilation failed for ${failure.entry.uri}: ` +
                Cause.pretty(failure.cause),
            );
          }

          const compiledCount = pipeline.results.filter(
            (result) => result.outcome === 'compiled',
          ).length;
          const errorCount = req.entries.length - compiledCount;
          const elapsedMs = Date.now() - batchStartTime;

          yield* Effect.annotateCurrentSpan({
            'workspace.compiled_count': compiledCount,
            'workspace.error_count': errorCount,
            'workspace.elapsed_ms': elapsedMs,
          });
          yield* Effect.logInfo(
            `[DATA-OWNER] Effect Worker batch compile: ${compiledCount} compiled, ` +
              `${errorCount} errors, ${elapsedMs}ms (${pool.size} workers)`,
          );

          return {
            compiledCount,
            errorCount,
            elapsedMs,
            workerCount: pool.size,
          };
        }).pipe(
          Effect.mapError((error) => ({
            _tag: 'WorkspaceBatchCompileOnDataOwnerError' as const,
            message: error instanceof Error ? error.message : String(error),
          })),
        ),
      ),
    ),

  WorkspaceBatchIngest: (req) =>
    guardRole('WorkspaceBatchIngest').pipe(
      Effect.flatMap(() =>
        dataOwnerWrite(
          Effect.gen(function* () {
            const startTime = Date.now();
            const svc = yield* ensureDataOwnerServices;

            const storage = svc.storageManager.getStorage();
            const lifecycle = DocumentLifecycleState.getInstance();
            let skippedDeleted = 0;
            let skippedOpen = 0;
            for (const entry of req.entries) {
              // A late workspace-load batch must not resurrect a file deleted
              // (or renamed away) since the batch was read (W-23631139). Its
              // compile commit is then rejected as document-missing.
              if (lifecycle.isDeleted(entry.uri)) {
                skippedDeleted++;
                continue;
              }
              // An open editor buffer is authoritative over the on-disk text
              // (W-23631139): keep its content and version, adopt only the
              // workspace metadata (namespace, workspace origin). The compile
              // commit for this entry is rejected the same way.
              if (
                lifecycle.shouldSkipWorkspaceIngest(
                  entry.uri,
                  entry.sessionEpoch,
                )
              ) {
                skippedOpen++;
                const openDocument = (yield* Effect.promise(() =>
                  storage.getDocument(entry.uri),
                )) as WorkerDocument | null;
                if (
                  openDocument &&
                  entry.namespace !== undefined &&
                  openDocument.namespace !== entry.namespace
                ) {
                  const withNamespace: WorkerDocument = {
                    uri: openDocument.uri,
                    getText: () => openDocument.getText(),
                    languageId: openDocument.languageId,
                    version: openDocument.version,
                    namespace: entry.namespace,
                  };
                  yield* Effect.promise(() =>
                    storage.setDocument(entry.uri, withNamespace as never),
                  );
                }
                lifecycle.markWorkspaceDocument(entry.uri);
                continue;
              }
              const doc: WorkerDocument = {
                uri: entry.uri,
                getText: () => entry.content,
                languageId: entry.languageId,
                version: entry.version,
                namespace: entry.namespace,
              };
              // Keep the ingest span open until storage has accepted the
              // document. Besides making the timing honest, this guarantees
              // the compilation worker's subsequent write-back cannot race a
              // still-pending document store and be rejected as missing.
              yield* Effect.promise(() =>
                storage.setDocument(entry.uri, doc as never),
              );
              // A workspace commit is public-api detail and can replace an
              // older private lifecycle table at the same version. It must
              // therefore make any prior lifecycle completion ineligible for
              // reopen suppression.
              forgetInteractiveCompile(entry.uri);
              // Workspace origin: a later didClose keeps this stored text
              // rather than dropping it (W-23631139).
              DocumentLifecycleState.getInstance().markWorkspaceDocument(
                entry.uri,
              );
              // The table (if any) predates this text: unproven until the
              // compile commit for this session lands.
              markIngestPending(entry.uri, entry.version, req.sessionId);
            }
            const elapsed = Date.now() - startTime;
            yield* Effect.annotateCurrentSpan({
              'workspace.ingest_elapsed_ms': elapsed,
              'workspace.skipped_deleted_count': skippedDeleted,
              'workspace.skipped_open_count': skippedOpen,
            });
            const stats = (yield* Effect.promise(
              () =>
                (svc.symbolManager as any).getStats?.() ??
                Promise.resolve(null),
            )) as {
              totalFiles: number;
              totalSymbols: number;
              totalReferences: number;
            } | null;
            const statsStr = stats
              ? ` | graph: ${stats.totalFiles} files, ${stats.totalSymbols} symbols, ${stats.totalReferences} refs`
              : '';
            yield* Effect.logDebug(
              `[DATA-OWNER] WorkspaceBatchIngest: session=${req.sessionId}, ` +
                `stored=${req.entries.length} files in ${elapsed}ms${statsStr}`,
            );
            return { processedCount: req.entries.length };
          }),
          {
            spanName: 'dataOwner.batch.ingest',
            attributes: {
              'workspace.session_id': req.sessionId,
              'workspace.file_count': req.entries.length,
              'workspace.content_chars': req.entries.reduce(
                (total, entry) => total + entry.content.length,
                0,
              ),
            },
          },
        ),
      ),
    ),

  QueryGraphData: (req) =>
    guardRole('QueryGraphData').pipe(
      Effect.flatMap(() =>
        dataOwnerRead(
          Effect.gen(function* () {
            const svc = yield* ensureDataOwnerServices;
            const { GraphDataProcessingService } = yield* Effect.promise(
              () => import('@salesforce/apex-lsp-compliant-services'),
            );
            const service = new GraphDataProcessingService(
              getLogger(),
              svc.symbolManager,
            );
            const result = yield* Effect.promise(() =>
              service.processGraphData({
                type: req.type,
                fileUri: req.fileUri,
                symbolType: req.symbolType,
                includeMetadata: req.includeMetadata ?? false,
                includeDiagnostics: req.includeDiagnostics ?? false,
              }),
            );
            return result;
          }),
        ),
      ),
    ),

  QueryDebuggerMetadata: (req) =>
    guardRole('QueryDebuggerMetadata').pipe(
      Effect.flatMap(() =>
        dataOwnerRead(
          Effect.gen(function* () {
            const svc = yield* ensureDataOwnerServices;
            const onError = (cause: unknown) => ({
              _tag: 'QueryDebuggerMetadataError' as const,
              message: cause instanceof Error ? cause.message : String(cause),
            });
            const document = yield* Effect.tryPromise({
              try: () => svc.storageManager.getStorage().getDocument(req.uri),
              catch: onError,
            });
            if (!document) {
              return yield* Effect.fail({
                _tag: 'QueryDebuggerMetadataError' as const,
                message: `No document state is available for ${req.uri}`,
              });
            }
            const { getLineBreakpointInfo, getExceptionBreakpointInfo } =
              yield* Effect.tryPromise({
                try: () => import('@salesforce/apex-lsp-compliant-services'),
                catch: onError,
              });
            const namespace =
              'namespace' in document && typeof document.namespace === 'string'
                ? document.namespace
                : undefined;
            let result:
              | readonly LineBreakpointInfo[]
              | readonly ExceptionBreakpointInfo[];
            if (req.kind === 'lineBreakpoints') {
              result = yield* Effect.tryPromise({
                try: () =>
                  getLineBreakpointInfo(
                    svc.symbolManager,
                    req.uri,
                    document.getText(),
                    namespace,
                  ),
                catch: onError,
              });
            } else {
              const standardNamespaces = yield* Effect.tryPromise({
                try: async (): Promise<
                  ReadonlyMap<string, readonly string[]>
                > => {
                  const raw = await requestCoordinatorAssistancePromiseShared(
                    'resourceLoader:getStandardNamespaces',
                    {},
                    true,
                  );
                  const isStandardNamespaces = (
                    value: unknown,
                  ): value is Record<string, string[]> =>
                    !!value &&
                    typeof value === 'object' &&
                    !Array.isArray(value) &&
                    Object.values(value).every(
                      (entries) =>
                        Array.isArray(entries) &&
                        entries.every((item) => typeof item === 'string'),
                    );
                  if (!isStandardNamespaces(raw)) {
                    throw new Error('Invalid standard namespace response');
                  }
                  return new Map(Object.entries(raw));
                },
                catch: onError,
              });
              result = yield* Effect.tryPromise({
                try: () =>
                  getExceptionBreakpointInfo(
                    svc.symbolManager,
                    req.uri,
                    standardNamespaces,
                    namespace,
                  ),
                catch: onError,
              });
            }
            return result;
          }),
        ),
      ),
    ),

  DispatchDocumentOpen: dataOwnerDocHandler(
    'DispatchDocumentOpen',
    (svc, req) =>
      Effect.gen(function* () {
        if (yield* rejectStaleSessionMutation('DispatchDocumentOpen', req)) {
          return { accepted: false };
        }
        // An open re-admits a previously deleted URI and makes the editor
        // buffer authoritative over workspace ingests until closed
        // (W-23631139).
        DocumentLifecycleState.getInstance().admit(req.uri);
        DocumentLifecycleState.getInstance().markOpened(req.uri);
        const existingDocument = (yield* Effect.promise(() =>
          svc.storageManager.getStorage().getDocument(req.uri),
        )) as WorkerDocument | null;
        const doc: WorkerDocument = {
          uri: req.uri,
          getText: () => req.content,
          languageId: req.languageId,
          version: req.version,
          namespace: existingDocument?.namespace,
        };
        // Await the store: the write-back's version check (UpdateSymbolSubset)
        // and the readiness latch both require the document to be present at
        // this version BEFORE the compile this open triggers runs. The prior
        // `void` left that a race — a fast compile could write back before the
        // store landed and be rejected as "document not found".
        yield* Effect.promise(() =>
          svc.storageManager.getStorage().setDocument(req.uri, doc as never),
        );
        // Arm before returning: dispatch() sequences this store ahead of the
        // compile, so the latch exists when a fast-following documentSymbol
        // awaits it.
        armReadiness(req.uri, req.version);
        yield* Effect.annotateCurrentSpan(
          symbolStateAttributes(() => ({
            phase: 'document.open.store',
            uri: req.uri,
            workerId,
            workerRole: assignedRole ?? 'unassigned',
            documentVersion: req.version,
            ownerVersion: req.version,
            content: req.content,
            outcome: 'stored-and-armed',
          })),
        );
        return { accepted: true };
      }),
  ),

  DispatchDocumentChange: dataOwnerDocHandler(
    'DispatchDocumentChange',
    (svc, req) =>
      Effect.gen(function* () {
        if (
          yield* rejectStaleSessionMutation('DispatchDocumentChange', req, {
            rejectDeleted: true,
          })
        ) {
          return { accepted: false };
        }
        const existingDocument = (yield* Effect.promise(() =>
          svc.storageManager.getStorage().getDocument(req.uri),
        )) as WorkerDocument | null;
        const doc: WorkerDocument = {
          uri: req.uri,
          getText: () => req.content,
          languageId: 'apex',
          version: req.version,
          namespace: existingDocument?.namespace,
        };
        yield* Effect.promise(() =>
          svc.storageManager.getStorage().setDocument(req.uri, doc as never),
        );
        // Re-arm at the new version; supersedes the prior latch so an awaiter
        // for the old version stops waiting and re-evaluates.
        armReadiness(req.uri, req.version);
        yield* Effect.annotateCurrentSpan(
          symbolStateAttributes(() => ({
            phase: 'document.change.store',
            uri: req.uri,
            workerId,
            workerRole: assignedRole ?? 'unassigned',
            documentVersion: req.version,
            ownerVersion: req.version,
            content: req.content,
            outcome: 'stored-and-armed',
          })),
        );
        return { accepted: true };
      }),
  ),

  DispatchDocumentSave: dataOwnerDocHandler(
    'DispatchDocumentSave',
    (svc, req) =>
      Effect.gen(function* () {
        if (yield* rejectStaleSessionMutation('DispatchDocumentSave', req)) {
          return { accepted: false };
        }
        // A save writes the file to disk again: re-admit it (W-23631139).
        DocumentLifecycleState.getInstance().admit(req.uri);
        // Mirror DispatchDocumentChange: persist the authoritative saved text
        // before compilation and arm readiness at this version.
        const existingDocument = (yield* Effect.promise(() =>
          svc.storageManager.getStorage().getDocument(req.uri),
        )) as WorkerDocument | null;
        const doc: WorkerDocument = {
          uri: req.uri,
          getText: () => req.content,
          languageId: 'apex',
          version: req.version,
          namespace: existingDocument?.namespace,
        };
        yield* Effect.promise(() =>
          svc.storageManager.getStorage().setDocument(req.uri, doc as never),
        );
        armReadiness(req.uri, req.version);
        return { accepted: true };
      }),
  ),

  DispatchDocumentClose: dataOwnerDocHandler(
    'DispatchDocumentClose',
    (svc, req) =>
      Effect.gen(function* () {
        // Record the close epoch FIRST so any mutation from the ended session
        // that is still in flight is rejected (W-23631139).
        DocumentLifecycleState.getInstance().markClosed(
          req.uri,
          req.sessionEpoch,
        );
        const closeDoc: WorkerDocument = {
          uri: req.uri,
          getText: () => '',
          languageId: 'apex',
          version: 0,
        };
        // Await inside the write queue so the storage decision (keep the
        // workspace document's last known text; drop in-memory-only buffers)
        // is applied before any later mutation for this URI runs.
        yield* Effect.promise(() =>
          svc.documentCloseProcessingService.processDocumentClose({
            document: closeDoc as never,
          }),
        );
        // Release any awaiter and drop the latch so the Map doesn't grow
        // unbounded across a long session of opens/closes.
        clearReadiness(req.uri);
        completedInteractiveCompileSnapshots.delete(req.uri);
        clearSymbolStateForUri(req.uri);
        return { accepted: true };
      }),
  ),

  // -- Workspace file operations (W-23631139) --------------------------------
  //
  // Serialized on the data-owner write queue (dataOwnerDocHandler), so each
  // operation is atomic with respect to ingests, document mutations and
  // compile commits. Idempotent; non-workspace schemes are ignored.

  DispatchFilesDeleted: dataOwnerDocHandler(
    'DispatchFilesDeleted',
    (svc, req) =>
      Effect.gen(function* () {
        const outcome = yield* Effect.promise(() =>
          dataOwnerFileLifecycle(svc).deleteFiles(req.uris),
        );
        req.uris.forEach((uri) => forgetInteractiveCompile(uri));
        yield* Effect.annotateCurrentSpan(fileOperationAttributes(outcome));
        return outcome;
      }),
  ),

  // Old URIs are evicted strictly before new URIs are admitted, inside this
  // one write. New-URI content is supplied separately (one-file
  // WorkspaceBatchIngest from the client, or a didOpen) — see the
  // DispatchFilesRenamed wire contract.
  DispatchFilesRenamed: dataOwnerDocHandler(
    'DispatchFilesRenamed',
    (svc, req) =>
      Effect.gen(function* () {
        const outcome = yield* Effect.promise(() =>
          dataOwnerFileLifecycle(svc).renameFiles(req.files),
        );
        req.files.forEach((file) => {
          forgetInteractiveCompile(file.oldUri);
          forgetInteractiveCompile(file.newUri);
        });
        yield* Effect.annotateCurrentSpan(fileOperationAttributes(outcome));
        return outcome;
      }),
  ),

  DispatchFilesCreated: dataOwnerDocHandler(
    'DispatchFilesCreated',
    (svc, req) =>
      Effect.sync(() => {
        req.uris.forEach((uri) => forgetInteractiveCompile(uri));
        return dataOwnerFileLifecycle(svc).createFiles(req.uris);
      }),
  ),

  DispatchUriSchemeEvicted: dataOwnerDocHandler(
    'DispatchUriSchemeEvicted',
    (svc, req) =>
      Effect.gen(function* () {
        const outcome = yield* Effect.promise(() =>
          dataOwnerFileLifecycle(svc).evictUriScheme(req.scheme),
        );
        outcome.evictedUris.forEach((uri) => forgetInteractiveCompile(uri));
        yield* Effect.annotateCurrentSpan(fileOperationAttributes(outcome));
        return outcome;
      }),
  ),

  // -- Interactive compilation via the data-owner-managed Effect Worker pool ---

  CompileDocument: (req) =>
    guardRole('CompileDocument').pipe(
      Effect.flatMap(() =>
        Effect.gen(function* () {
          const startTime = Date.now();
          // The lifecycle table is the data owner's canonical semantic snapshot.
          // Its default must retain method-body occurrence references for
          // graph-backed operations (references and non-local rename). `private`
          // collects member declarations but not every body occurrence, so treating
          // it as current made those operations deterministically return no result
          // on Web while hover/definition (which self-load their cursor file)
          // continued to work. Explicit canonical-detail promotions retain their
          // requested level; ordinary lifecycle compilation defaults to full.
          const requestedDetailLevel = req.detailLevel ?? 'full';
          const compilationDetailLevel =
            requestedDetailLevel === 'protected'
              ? 'private'
              : requestedDetailLevel;
          const pool = yield* CompilationWorkerPool;
          if (!pool.available) {
            return yield* new CompilationPoolUnavailable({
              message:
                'Interactive compilation requires the data-owner-managed compilation pool',
            });
          }

          // The data owner stores every lifecycle notification before scheduling
          // its deferred compilation. A newer document version may therefore
          // already be authoritative by the time this request reaches the pool.
          // Skip that obsolete parser work; retain the post-compile check below
          // because a newer notification can still arrive while this compiles.
          const services = yield* ensureDataOwnerServices;
          const storage = services.storageManager.getStorage();
          const currentDocument = yield* Effect.promise(() =>
            storage.getDocument(req.uri),
          );
          const staleSession = isSessionBlockedCompile(req, currentDocument);
          if (
            staleSession ||
            !currentDocument ||
            currentDocument.version !== req.version
          ) {
            if (!staleSession) {
              resolveReadiness(req.uri, req.version);
            }
            yield* Effect.annotateCurrentSpan({
              'interactive.compile_outcome': staleSession
                ? 'skipped-stale-session'
                : !currentDocument
                  ? 'skipped-document-missing'
                  : 'skipped-version-mismatch',
              'interactive.compile.trigger': req.trigger ?? 'unknown',
              'document.current_version': currentDocument?.version ?? -1,
              ...symbolStateAttributes(() => ({
                phase: 'interactive.compile.skip',
                uri: req.uri,
                workerId,
                workerRole: assignedRole ?? 'unassigned',
                documentVersion: req.version,
                ownerVersion: currentDocument?.version,
                content: req.content,
                outcome: staleSession
                  ? 'skipped-stale-session'
                  : !currentDocument
                    ? 'skipped-document-missing'
                    : 'skipped-version-mismatch',
              })),
            });
            yield* Effect.logDebug(
              `[DATA-OWNER] Skipping obsolete CompileDocument for ${req.uri} ` +
                `(requested=${req.version}, current=${currentDocument?.version ?? 'missing'})`,
            );
            return { compiledCount: 0, elapsedMs: Date.now() - startTime };
          }

          const snapshot = completedInteractiveCompileSnapshots.get(req.uri);
          const existingTable = yield* Effect.promise(() =>
            services.symbolManager.getSymbolTableForFile(req.uri),
          );
          const existingDetailLevel = existingTable?.getDetailLevel();
          const lastCompiledFingerprint =
            lastInteractiveCompileSourceFingerprints.get(req.uri);
          const hasCurrentCanonicalDetail =
            existingTable?.getMetadata().documentVersion === req.version &&
            existingDetailLevel !== null &&
            existingDetailLevel !== undefined &&
            !shouldEnrich(existingDetailLevel, requestedDetailLevel) &&
            (lastCompiledFingerprint === undefined ||
              lastCompiledFingerprint === textFingerprint(req.content));
          if (
            (snapshot?.key ===
              interactiveCompileSnapshotKey(
                req.version,
                req.sessionEpoch,
                req.content,
              ) &&
              !shouldEnrich(snapshot.detailLevel, requestedDetailLevel)) ||
            hasCurrentCanonicalDetail
          ) {
            yield* Effect.sync(() => {
              getDocumentStateCache().merge(req.uri, {
                documentVersion: req.version,
                symbolCollectionLevel:
                  existingDetailLevel ??
                  snapshot?.detailLevel ??
                  requestedDetailLevel,
                timestamp: Date.now(),
              });
              resolveReadiness(req.uri, req.version);
            });
            yield* Effect.annotateCurrentSpan({
              'interactive.compile_outcome': 'skipped-already-current',
              'interactive.compile.trigger': req.trigger ?? 'unknown',
              'document.current_version': currentDocument.version,
              ...symbolStateAttributes(() => ({
                phase: 'interactive.compile.skip',
                uri: req.uri,
                workerId,
                workerRole: assignedRole ?? 'unassigned',
                documentVersion: req.version,
                ownerVersion: currentDocument.version,
                content: req.content,
                outcome: 'skipped-already-current',
              })),
            });
            return { compiledCount: 0, elapsedMs: Date.now() - startTime };
          }

          const compiled = yield* pool.execute(
            new CompileApexFile({
              uri: req.uri,
              content: req.content,
              languageId: req.languageId,
              version: req.version,
              detailLevel: compilationDetailLevel,
              collectReferences: true,
              traceContext: req.traceContext,
            }),
            req.priority,
          );

          const compiledCount = yield* dataOwnerWrite(
            Effect.gen(function* () {
              const svc = yield* ensureDataOwnerServices;
              const storage = svc.storageManager.getStorage();
              const currentDocument = yield* Effect.promise(() =>
                storage.getDocument(req.uri),
              );
              const contentMatches = currentDocument?.getText() === req.content;
              const staleSession = isSessionBlockedCompile(
                req,
                currentDocument,
              );
              if (
                staleSession ||
                !currentDocument ||
                currentDocument.version !== req.version ||
                !contentMatches
              ) {
                if (!staleSession) {
                  resolveReadiness(req.uri, req.version);
                }
                yield* Effect.annotateCurrentSpan({
                  'interactive.compile_outcome': staleSession
                    ? 'rejected-stale-session'
                    : !currentDocument
                      ? 'rejected-document-missing'
                      : !contentMatches
                        ? 'rejected-content-mismatch'
                        : 'rejected-version-mismatch',
                  'interactive.compile.trigger': req.trigger ?? 'unknown',
                  'document.current_version': currentDocument?.version ?? -1,
                  ...symbolStateAttributes(() => ({
                    phase: 'interactive.compile.reject',
                    uri: req.uri,
                    workerId,
                    workerRole: assignedRole ?? 'unassigned',
                    documentVersion: req.version,
                    ownerVersion: currentDocument?.version,
                    content: req.content,
                    outcome: staleSession
                      ? 'rejected-stale-session'
                      : !currentDocument
                        ? 'rejected-document-missing'
                        : !contentMatches
                          ? 'rejected-content-mismatch'
                          : 'rejected-version-mismatch',
                  })),
                });
                return 0;
              }

              // The open/changed text is authoritative. Replace (rather than
              // merge into) a table that is newer by version or that predates
              // workspace text still waiting for its commit.
              const existingTable = yield* Effect.promise(() =>
                svc.symbolManager.getSymbolTableForFile(req.uri),
              );
              const existingTableVersion =
                existingTable?.getMetadata().documentVersion;
              const supersede =
                ingestPendingSession(req.uri) !== undefined ||
                req.trigger === 'didOpen' ||
                (existingTableVersion !== undefined &&
                  existingTableVersion > req.version);

              const symbolTable = yield* Effect.withSpan(
                'interactive.compile.deserialize',
                { attributes: { 'document.uri': req.uri } },
              )(Effect.sync(() => reconstructCompiledSymbolTable(compiled)));

              yield* Effect.withSpan('interactive.compile.addSymbolTable', {
                attributes: {
                  'document.uri': req.uri,
                  'symbol.count': compiled.metrics.symbolCount,
                  'reference.count': compiled.metrics.referenceCount,
                },
              })(
                svc.symbolManager.addSymbolTable(
                  symbolTable,
                  req.uri,
                  req.version,
                  compiled.parserDiagnostics.length > 0,
                  { supersede },
                ),
              );
              clearIngestPending(req.uri);

              const workspaceLoadSessionActive =
                svc.symbolManager.isWorkspaceLoadSessionActive();
              if (!workspaceLoadSessionActive) {
                yield* Effect.withSpan('interactive.compile.resolveCrossFile', {
                  attributes: {
                    'document.uri': req.uri,
                    'reference.count': compiled.metrics.referenceCount,
                  },
                })(
                  svc.symbolManager.resolveCrossFileReferencesForFile(req.uri),
                );
                lastInteractiveCompileSourceFingerprints.set(
                  req.uri,
                  textFingerprint(req.content),
                );
                completedInteractiveCompileSnapshots.set(req.uri, {
                  key: interactiveCompileSnapshotKey(
                    req.version,
                    req.sessionEpoch,
                    req.content,
                  ),
                  detailLevel: requestedDetailLevel,
                });
              }
              yield* Effect.withSpan('interactive.compile.finalize')(
                Effect.sync(() => {
                  getDocumentStateCache().merge(req.uri, {
                    documentVersion: req.version,
                    symbolCollectionLevel: requestedDetailLevel,
                    timestamp: Date.now(),
                  });
                  resolveReadiness(req.uri, req.version);
                }),
              );
              yield* Effect.annotateCurrentSpan({
                'interactive.compile_outcome': 'compiled',
                'interactive.compile.trigger': req.trigger ?? 'unknown',
                'interactive.cross_file_resolution_skipped':
                  workspaceLoadSessionActive,
                'interactive.compile_ms': compiled.metrics.compileMs,
                'interactive.serialize_ms': compiled.metrics.serializeMs,
                'interactive.payload_size_bytes':
                  compiled.metrics.payloadSizeBytes,
                'symbol.count': compiled.metrics.symbolCount,
                'reference.count': compiled.metrics.referenceCount,
                ...symbolStateAttributes((detail) => ({
                  phase: 'interactive.compile.commit',
                  uri: req.uri,
                  workerId,
                  workerRole: assignedRole ?? 'unassigned',
                  documentVersion: req.version,
                  ownerVersion: req.version,
                  tableVersion: symbolTable.getMetadata().documentVersion,
                  parseCompleteness:
                    symbolTable.getMetadata().parseCompleteness,
                  content: req.content,
                  detailLevel: symbolTable.getDetailLevel(),
                  ...(detail === 'full'
                    ? {
                        symbols: symbolTable
                          .getAllSymbols()
                          .map(compactSymbolForState),
                        references: symbolTable
                          .getAllReferences()
                          .map(compactReferenceForState),
                      }
                    : {
                        symbolCount: compiled.metrics.symbolCount,
                        referenceCount: compiled.metrics.referenceCount,
                      }),
                  outcome: 'accepted',
                })),
              });
              return 1;
            }),
            {
              spanName: 'interactive.compile.commit',
              attributes: {
                'document.uri': req.uri,
                'document.version': req.version,
                'interactive.priority': req.priority,
              },
            },
          );
          const elapsedMs = Date.now() - startTime;
          yield* Effect.logDebug(
            `[DATA-OWNER] CompileDocument via persistent pool: ${req.uri} (v${req.version}, ` +
              `priority=${req.priority}, ${elapsedMs}ms)`,
          );
          return { compiledCount, elapsedMs };
        }).pipe(
          Effect.tapError(() =>
            dataOwnerWrite(
              Effect.sync(() => resolveReadiness(req.uri, req.version)),
            ),
          ),
          Effect.mapError((error) => ({
            _tag: 'CompileDocumentError' as const,
            message: error instanceof Error ? error.message : String(error),
          })),
        ),
      ),
    ),

  // -- Enrichment/search pool handlers (Step 11) ----------------------------
  //
  // All enrichment handlers follow the same pattern: guard role, bootstrap
  // services, call the service method, clone the result for postMessage.
  // The `requestHandler` factory eliminates the repetition.

  ...requestHandlers,

  // Request-pool eviction after a workspace delete/rename (W-23631139),
  // broadcast by the coordinator to every pool worker.
  EvictFiles: (req) =>
    guardRole('EvictFiles').pipe(
      Effect.flatMap(() =>
        Effect.gen(function* () {
          const svc = yield* ensureRequestServices;
          const evicted = yield* Effect.promise(() =>
            evictFilesFromRequestWorker(svc, req.uris),
          );
          yield* Effect.annotateCurrentSpan(
            'file_operation.evicted_count',
            evicted,
          );
          return { evicted };
        }),
      ),
    ),

  DispatchGenericLspRequest: (req) =>
    guardRole('DispatchGenericLspRequest').pipe(
      Effect.flatMap(() =>
        Effect.gen(function* () {
          yield* Effect.logWarning(
            `[ENRICHMENT] GenericLspRequest: unhandled type=${req.requestType}`,
          );
          return { result: null };
        }),
      ),
    ),

  // -- Resource-loader handlers (Step 9) -------------------------------------

  ResourceLoaderGetSymbolTable: (req) =>
    guardRole('ResourceLoaderGetSymbolTable').pipe(
      Effect.flatMap(() =>
        Effect.gen(function* () {
          const { ResourceLoader } = yield* Effect.promise(
            () => import('@salesforce/apex-lsp-parser-ast'),
          );
          const st = yield* Effect.promise(() =>
            ResourceLoader.getInstance().getSymbolTable(req.classPath),
          );
          if (!st) return { found: false };
          return { found: true, symbolTable: symbolTableForWire(st) };
        }),
      ),
    ),

  ResourceLoaderGetSymbolTables: (req) =>
    guardRole('ResourceLoaderGetSymbolTables').pipe(
      Effect.flatMap(() =>
        Effect.gen(function* () {
          const { ResourceLoader } = yield* Effect.promise(
            () => import('@salesforce/apex-lsp-parser-ast'),
          );
          const loader = ResourceLoader.getInstance();
          const entries: Record<string, unknown> = {};
          for (const classPath of req.classPaths) {
            const symbolTable = yield* Effect.promise(() =>
              loader.getSymbolTable(classPath),
            );
            if (symbolTable) {
              entries[classPath] = symbolTableForWire(symbolTable);
            }
          }
          return { entries };
        }),
      ),
    ),

  ResourceLoaderGetFile: (req) =>
    guardRole('ResourceLoaderGetFile').pipe(
      Effect.flatMap(() =>
        Effect.gen(function* () {
          const { ResourceLoader } = yield* Effect.promise(
            () => import('@salesforce/apex-lsp-parser-ast'),
          );
          const content = yield* Effect.promise(() =>
            ResourceLoader.getInstance().getFile(req.path),
          );
          return content !== undefined
            ? { found: true, content }
            : { found: false };
        }),
      ),
    ),

  ResourceLoaderResolveClass: (req) =>
    guardRole('ResourceLoaderResolveClass').pipe(
      Effect.flatMap(() =>
        Effect.gen(function* () {
          const { ResourceLoader } = yield* Effect.promise(
            () => import('@salesforce/apex-lsp-parser-ast'),
          );
          const fqn = ResourceLoader.getInstance().resolveStandardClassFqn(
            req.className,
          );
          return fqn !== null ? { found: true, fqn } : { found: false };
        }),
      ),
    ),

  ResourceLoaderGetStandardNamespaces: () =>
    guardRole('ResourceLoaderGetStandardNamespaces').pipe(
      Effect.flatMap(() =>
        Effect.gen(function* () {
          const { ResourceLoader } = yield* Effect.promise(
            () => import('@salesforce/apex-lsp-parser-ast'),
          );
          const raw = ResourceLoader.getInstance().getStandardNamespaces();
          const namespaces: Record<string, string[]> = {};
          for (const [k, v] of raw) {
            namespaces[k] = v.map((cis) =>
              typeof cis === 'string' ? cis : (cis as { value: string }).value,
            );
          }
          return { namespaces };
        }),
      ),
    ),
} satisfies WorkerHandlers;

/** Concrete handler surface owned by the authoritative workspace graph role. */
export const dataOwnerWorkerHandlers = {
  WorkerRemoteStdlibWarmup: workerHandlers.WorkerRemoteStdlibWarmup,
  DataOwnerPreloadStandardNamespaces:
    workerHandlers.DataOwnerPreloadStandardNamespaces,
  QuerySymbolSubset: workerHandlers.QuerySymbolSubset,
  AwaitSymbolReadiness: workerHandlers.AwaitSymbolReadiness,
  UpdateSymbolSubset: workerHandlers.UpdateSymbolSubset,
  InstallSObjectArtifacts: workerHandlers.InstallSObjectArtifacts,
  ResolveDepUris: workerHandlers.ResolveDepUris,
  ResolveDependentUris: workerHandlers.ResolveDependentUris,
  WorkspaceBatchIngest: workerHandlers.WorkspaceBatchIngest,
  WorkspaceBatchCompileOnDataOwner:
    workerHandlers.WorkspaceBatchCompileOnDataOwner,
  BeginWorkspaceLoadSession: workerHandlers.BeginWorkspaceLoadSession,
  DrainDeferredReferences: workerHandlers.DrainDeferredReferences,
  QueryGraphData: workerHandlers.QueryGraphData,
  QueryDebuggerMetadata: workerHandlers.QueryDebuggerMetadata,
  DataOwnerQuerySymbolByName: workerHandlers.DataOwnerQuerySymbolByName,
  CheckMemberConflicts: workerHandlers.CheckMemberConflicts,
  FindOccurrenceCandidates: workerHandlers.FindOccurrenceCandidates,
  FindReferenceOccurrences: workerHandlers.FindReferenceOccurrences,
  ResolveMethodRenameFamily: workerHandlers.ResolveMethodRenameFamily,
  CompileDocument: workerHandlers.CompileDocument,
  DispatchDocumentOpen: workerHandlers.DispatchDocumentOpen,
  DispatchDocumentChange: workerHandlers.DispatchDocumentChange,
  DispatchDocumentSave: workerHandlers.DispatchDocumentSave,
  DispatchDocumentClose: workerHandlers.DispatchDocumentClose,
  DispatchFilesDeleted: workerHandlers.DispatchFilesDeleted,
  DispatchFilesRenamed: workerHandlers.DispatchFilesRenamed,
  DispatchFilesCreated: workerHandlers.DispatchFilesCreated,
  DispatchUriSchemeEvicted: workerHandlers.DispatchUriSchemeEvicted,
};

/** Concrete handler surface owned by stateless LSP request workers. */
export const requestPoolWorkerHandlers = {
  PingWorker: workerHandlers.PingWorker,
  WorkerRemoteStdlibWarmup: workerHandlers.WorkerRemoteStdlibWarmup,
  DispatchHover: workerHandlers.DispatchHover,
  DispatchDefinition: workerHandlers.DispatchDefinition,
  DispatchCompletion: workerHandlers.DispatchCompletion,
  DispatchSignatureHelp: workerHandlers.DispatchSignatureHelp,
  DispatchCodeAction: workerHandlers.DispatchCodeAction,
  DispatchReferences: workerHandlers.DispatchReferences,
  DispatchRename: workerHandlers.DispatchRename,
  DispatchPrepareRename: workerHandlers.DispatchPrepareRename,
  DispatchImplementation: workerHandlers.DispatchImplementation,
  DispatchDocumentSymbol: workerHandlers.DispatchDocumentSymbol,
  DispatchSemanticTokens: workerHandlers.DispatchSemanticTokens,
  DispatchFoldingRange: workerHandlers.DispatchFoldingRange,
  DispatchCodeLens: workerHandlers.DispatchCodeLens,
  DispatchDiagnostic: workerHandlers.DispatchDiagnostic,
  DispatchCrossFileEnrichment: workerHandlers.DispatchCrossFileEnrichment,
  DispatchGenericLspRequest: workerHandlers.DispatchGenericLspRequest,
  EvictFiles: workerHandlers.EvictFiles,
};

/** Initialization is shared by the data-owner and request-pool role servers. */
export const initializeWorker = workerHandlers.WorkerInit;

/**
 * Wrap every decoded coordinator request served by this shared table once so
 * its roles use the same parent-context contract. Role-specific handlers
 * outside this table use the same tracing helper at their own boundary.
 */
export const handlers = Object.fromEntries(
  Object.entries(workerHandlers).map(([tag, untypedHandler]) => {
    const handler = untypedHandler as unknown as UntypedWorkerHandler;
    return [
      tag,
      (request: unknown) =>
        withWorkerRequestTracing(
          tag,
          request as { readonly traceContext?: string },
          handler(request as never),
        ),
    ];
  }),
) as unknown as WorkerHandlers;
