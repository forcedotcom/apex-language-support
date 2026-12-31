/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

/**
 * Effect.Schema definitions for the internal worker wire contract (Option B).
 *
 * These schemas define the exact plain-data shapes that cross the
 * postMessage / worker_threads boundary between the LSP coordinator
 * and internal workers (data-owner, enrichment pool, resource-loader).
 *
 * All types use Schema.TaggedClass with a `_tag` discriminant so
 * workers can decode, route, and reject messages at the schema level.
 *
 * Evolution strategy: add new tags or additive fields; bump
 * `protocolVersion` in WorkerInit for breaking changes; never retcon
 * existing tags.
 */

import { Schema } from 'effect';
import * as Transferable from 'effect/workers/Transferable';
import { MissingArtifactPayloadSchema } from './wireSchemas';

/**
 * A worker-RPC field transported with native structured clone rather than
 * Effect's default JSON codec. Parser DTOs and LSP results legitimately retain
 * `undefined` fields which structured clone preserves but canonical JSON
 * rejects.
 */
const StructuredClonePayload = Transferable.schema(Schema.Any, () => []);

// ---------------------------------------------------------------------------
// Worker roles
// ---------------------------------------------------------------------------

export const WorkerRole = Schema.Literals([
  'dataOwner',
  'lspRequest',
  'resourceLoader',
  'compiler',
]);
export type WorkerRole = Schema.Schema.Type<typeof WorkerRole>;

// ---------------------------------------------------------------------------
// WorkerInit — sent once after spawn to assign role + negotiate version
// ---------------------------------------------------------------------------

/** Matches `apex.environment.serverMode` — forwarded so workers mirror coordinator mode (e.g. dev hover metrics). */
export const WorkerServerMode = Schema.Literals(['production', 'development']);
export type WorkerServerMode = Schema.Schema.Type<typeof WorkerServerMode>;

export const SymbolStateRecorderDetail = Schema.Literals([
  'off',
  'summary',
  'full',
]);
export type SymbolStateRecorderDetail = Schema.Schema.Type<
  typeof SymbolStateRecorderDetail
>;

export class WorkerInit extends Schema.TaggedClass<WorkerInit>()('WorkerInit', {
  role: WorkerRole,
  protocolVersion: Schema.Number,
  logLevel: Schema.optional(Schema.String),
  serverMode: Schema.optional(WorkerServerMode),
  symbolStateRecorderDetail: Schema.optional(SymbolStateRecorderDetail),
  spanCollectorUrl: Schema.optional(Schema.String),
}) {
  static readonly success = Schema.Struct({ ready: Schema.Boolean });
  static readonly failure = Schema.Never;
}

export type WorkerInitSuccess = Schema.Schema.Type<
  (typeof WorkerInit)['success']
>;

// ---------------------------------------------------------------------------
// PingWorker — proves round-trip encoding/decoding (vertical slice)
// ---------------------------------------------------------------------------

export class PingWorker extends Schema.TaggedClass<PingWorker>()('PingWorker', {
  echo: Schema.String,
}) {
  static readonly success = Schema.Struct({ echo: Schema.String });
  static readonly failure = Schema.Never;
}

export type PingWorkerSuccess = Schema.Schema.Type<
  (typeof PingWorker)['success']
>;

// ---------------------------------------------------------------------------
// WorkerRemoteStdlibWarmup — coordinator asks DO/enrichment workers to
// await-fill remote stdlib namespace cache after assistance mediation is live
// ---------------------------------------------------------------------------

export class WorkerRemoteStdlibWarmup extends Schema.TaggedClass<WorkerRemoteStdlibWarmup>()(
  'WorkerRemoteStdlibWarmup',
  {},
) {
  static readonly success = Schema.Struct({ ok: Schema.Literal(true) });
  static readonly failure = Schema.Struct({
    _tag: Schema.Literal('WorkerRemoteStdlibWarmupError'),
    message: Schema.String,
  });
}

// ---------------------------------------------------------------------------
// DataOwnerPreloadStandardNamespaces — populate the authoritative symbol graph
// with configured stdlib namespaces after the remote namespace cache is warm
// ---------------------------------------------------------------------------

export class DataOwnerPreloadStandardNamespaces extends Schema.TaggedClass<DataOwnerPreloadStandardNamespaces>()(
  'DataOwnerPreloadStandardNamespaces',
  {
    namespaces: Schema.Array(Schema.String),
  },
) {
  static readonly success = Schema.Struct({
    namespaces: Schema.Array(Schema.String),
    loadedClasses: Schema.Number,
    totalClasses: Schema.Number,
    missingNamespaces: Schema.Array(Schema.String),
    failedClasses: Schema.Array(Schema.String),
  });
  static readonly failure = Schema.Struct({
    _tag: Schema.Literal('DataOwnerPreloadStandardNamespacesError'),
    message: Schema.String,
  });
}

// ---------------------------------------------------------------------------
// QuerySymbolSubset — enrichment worker asks data-owner for symbol tables
// ---------------------------------------------------------------------------

export class QuerySymbolSubset extends Schema.TaggedClass<QuerySymbolSubset>()(
  'QuerySymbolSubset',
  {
    uris: Schema.Array(Schema.String),
    /**
     * Whether serialized symbol-table entries should be returned. Defaults
     * to true for compatibility. Live cursor requests can request metadata
     * only because they compile their current source locally.
     */
    includeEntries: Schema.optional(Schema.Boolean),
    /** W3C traceparent for distributed tracing (optional) */
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = Schema.Struct({
    /** Parser-owned symbol-table entries keyed by URI. */
    entries: Schema.Record(Schema.String, StructuredClonePayload),
    /** Document version for each URI (for write-back validation) */
    versions: Schema.Record(Schema.String, Schema.Number),
    /** Current detail level for each URI */
    detailLevels: Schema.Record(
      Schema.String,
      Schema.Literals(['public-api', 'protected', 'private', 'full']),
    ),
    /** Authoritative data-owner graph revision for each returned URI. */
    graphRevisions: Schema.optional(
      Schema.Record(Schema.String, Schema.Number),
    ),
  });
  static readonly failure = Schema.Struct({
    _tag: Schema.Literal('QuerySymbolSubsetError'),
    message: Schema.String,
  });
}

export type QuerySymbolSubsetSuccess = Schema.Schema.Type<
  (typeof QuerySymbolSubset)['success']
>;

// ---------------------------------------------------------------------------
// AwaitSymbolReadiness — deterministic (not poll-based) readiness wait.
// Resolves the instant a write-back for the URI merges into the data-owner graph, via a
// per-URI latch the document-open/change handlers arm and UpdateSymbolSubset
// resolves. The data-owner side never blocks its serial runner on the latch:
// it returns the latch handle/immediate-ready synchronously, and the awaiting
// happens off-runner. `reason` lets the coordinator distinguish a genuine
// "no compile is pending" (replay gap) from a "timed out waiting" failure,
// instead of the old null-means-everything snapshot.
// ---------------------------------------------------------------------------

export class AwaitSymbolReadiness extends Schema.TaggedClass<AwaitSymbolReadiness>()(
  'AwaitSymbolReadiness',
  {
    uri: Schema.String,
    /** Editor version the caller wants symbols for; matches the latch. */
    version: Schema.Number,
    /** Backstop wait in ms; the latch resolves earlier on the happy path. */
    timeoutMs: Schema.Number,
    /** W3C traceparent for distributed tracing (optional) */
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = Schema.Struct({
    /** Whether symbols for the URI are present (now, or after the wait). */
    ready: Schema.Boolean,
    /** Why not ready, when ready is false. Absent when ready. */
    reason: Schema.optional(
      Schema.Literals(['no-compile-pending', 'timeout', 'stale-version']),
    ),
    /** Elapsed handler time on the data-owner worker, excluding wire delivery. */
    handlerElapsedMs: Schema.optional(Schema.Number),
    /** Coordinator-clock-compatible timestamp when the worker began handling. */
    handlerStartedAtMs: Schema.optional(Schema.Number),
    /** Timestamp when the worker had constructed the response for delivery. */
    responseReadyAtMs: Schema.optional(Schema.Number),
  });
  static readonly failure = Schema.Struct({
    _tag: Schema.Literal('AwaitSymbolReadinessError'),
    message: Schema.String,
  });
}

export type AwaitSymbolReadinessSuccess = Schema.Schema.Type<
  (typeof AwaitSymbolReadiness)['success']
>;

// ---------------------------------------------------------------------------
// WorkerAssistanceRequest — worker asks coordinator for client RPC
// (e.g. apex/findMissingArtifact)
// ---------------------------------------------------------------------------

export class WorkerAssistanceRequest extends Schema.TaggedClass<WorkerAssistanceRequest>()(
  'WorkerAssistanceRequest',
  {
    correlationId: Schema.String,
    method: Schema.String,
    params: Schema.Unknown,
    blocking: Schema.Boolean,
  },
) {
  static readonly success = Schema.Struct({
    correlationId: Schema.String,
    result: Schema.Unknown,
  });
  static readonly failure = Schema.Struct({
    _tag: Schema.Literal('WorkerAssistanceError'),
    correlationId: Schema.String,
    message: Schema.String,
  });
}

export type WorkerAssistanceSuccess = Schema.Schema.Type<
  (typeof WorkerAssistanceRequest)['success']
>;

/**
 * Plain-object shapes for assistance messages exchanged over the
 * worker MessagePort side-channel. These are NOT Schema-decoded —
 * they flow as raw postMessage objects alongside the @effect/platform
 * protocol.
 */
export interface AssistanceRequestPayload {
  readonly _tag: 'WorkerAssistanceRequest';
  readonly correlationId: string;
  readonly method: string;
  readonly params: unknown;
  readonly blocking: boolean;
  /** W3C traceparent for distributed tracing (optional) */
  readonly traceContext?: string;
}

export interface AssistanceResponsePayload {
  readonly _tag: 'WorkerAssistanceResponse';
  readonly correlationId: string;
  readonly result?: unknown;
  readonly error?: string;
}

export function isAssistanceRequest(
  data: unknown,
): data is AssistanceRequestPayload {
  return (
    typeof data === 'object' &&
    data !== null &&
    (data as Record<string, unknown>)._tag === 'WorkerAssistanceRequest'
  );
}

export function isAssistanceResponse(
  data: unknown,
): data is AssistanceResponsePayload {
  return (
    typeof data === 'object' &&
    data !== null &&
    (data as Record<string, unknown>)._tag === 'WorkerAssistanceResponse'
  );
}

// ---------------------------------------------------------------------------
// WorkspaceBatchIngest — coordinator forwards decoded batch to data-owner
// ---------------------------------------------------------------------------

export class WorkspaceBatchIngest extends Schema.TaggedClass<WorkspaceBatchIngest>()(
  'WorkspaceBatchIngest',
  {
    sessionId: Schema.String,
    /** Base64-encoded batch data (ZIP contents already decompressed on coordinator) */
    entries: Schema.Array(
      Schema.Struct({
        uri: Schema.String,
        content: Schema.String,
        languageId: Schema.String,
        version: Schema.Number,
        namespace: Schema.optional(Schema.String),
        /** Coordinator editor-session epoch when this batch was decoded. */
        sessionEpoch: Schema.optional(Schema.Number),
      }),
    ),
    /** W3C traceparent for distributed tracing (optional) */
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = Schema.Struct({
    processedCount: Schema.Number,
  });
  static readonly failure = Schema.Struct({
    _tag: Schema.Literal('WorkspaceBatchIngestError'),
    message: Schema.String,
  });
}

export type WorkspaceBatchIngestSuccess = Schema.Schema.Type<
  (typeof WorkspaceBatchIngest)['success']
>;

// ---------------------------------------------------------------------------
// CompileDocument — coordinator asks the data owner to compile one interactive
// document through its persistent compiler pool and commit the result locally
// ---------------------------------------------------------------------------

export class CompileDocument extends Schema.TaggedClass<CompileDocument>()(
  'CompileDocument',
  {
    uri: Schema.String,
    content: Schema.String,
    languageId: Schema.String,
    version: Schema.Number,
    priority: Schema.Literals(['high', 'low']),
    /** Lifecycle compilation defaults to private; semantic requests may promote the current snapshot to full. */
    detailLevel: Schema.optional(
      Schema.Literals(['public-api', 'protected', 'private', 'full']),
    ),
    /** Editor-session epoch captured with the lifecycle notification. */
    sessionEpoch: Schema.optional(Schema.Number),
    /** Lifecycle notification that scheduled this interactive compilation. */
    trigger: Schema.optional(
      Schema.Literals(['didOpen', 'didChange', 'didSave']),
    ),
    /** W3C traceparent for distributed tracing (optional) */
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = Schema.Struct({
    compiledCount: Schema.Number,
    elapsedMs: Schema.Number,
  });
  static readonly failure = Schema.Struct({
    _tag: Schema.Literal('CompileDocumentError'),
    message: Schema.String,
  });
}

// ---------------------------------------------------------------------------
// WorkspaceBatchCompileOnDataOwner — during workspace load session, compile
// files through the data-owner-managed Effect Worker pool, then commit results
// directly to the authoritative symbol manager.
// ---------------------------------------------------------------------------

export class WorkspaceBatchCompileOnDataOwner extends Schema.TaggedClass<WorkspaceBatchCompileOnDataOwner>()(
  'WorkspaceBatchCompileOnDataOwner',
  {
    sessionId: Schema.String,
    entries: Schema.Array(
      Schema.Struct({
        uri: Schema.String,
        content: Schema.String,
        languageId: Schema.String,
        version: Schema.Number,
        sessionEpoch: Schema.optional(Schema.Number),
      }),
    ),
    /** W3C traceparent for distributed tracing (optional) */
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = Schema.Struct({
    compiledCount: Schema.Number,
    errorCount: Schema.Number,
    elapsedMs: Schema.Number,
    workerCount: Schema.Number,
  });
  static readonly failure = Schema.Struct({
    _tag: Schema.Literal('WorkspaceBatchCompileOnDataOwnerError'),
    message: Schema.String,
  });
}

// ---------------------------------------------------------------------------
// ResourceLoaderGetSymbolTable — pool/coordinator queries resource-loader
// ---------------------------------------------------------------------------

export class ResourceLoaderGetSymbolTable extends Schema.TaggedClass<ResourceLoaderGetSymbolTable>()(
  'ResourceLoaderGetSymbolTable',
  {
    classPath: Schema.String,
    /** W3C traceparent for distributed tracing (optional) */
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = Schema.Struct({
    found: Schema.Boolean,
    /** Parser-owned symbol-table DTO, absent if not found. */
    symbolTable: Schema.optional(StructuredClonePayload),
  });
  static readonly failure = Schema.Struct({
    _tag: Schema.Literal('ResourceLoaderError'),
    message: Schema.String,
  });
}

export type ResourceLoaderGetSymbolTableSuccess = Schema.Schema.Type<
  (typeof ResourceLoaderGetSymbolTable)['success']
>;

// ---------------------------------------------------------------------------
// ResourceLoaderGetSymbolTables — bulk stdlib symbol-table lookup
// ---------------------------------------------------------------------------

export class ResourceLoaderGetSymbolTables extends Schema.TaggedClass<ResourceLoaderGetSymbolTables>()(
  'ResourceLoaderGetSymbolTables',
  {
    classPaths: Schema.Array(Schema.String),
    /** W3C traceparent for distributed tracing (optional) */
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = Schema.Struct({
    /** Class path to parser-owned symbol-table DTO; missing paths are omitted. */
    entries: Schema.Record(Schema.String, StructuredClonePayload),
  });
  static readonly failure = Schema.Struct({
    _tag: Schema.Literal('ResourceLoaderError'),
    message: Schema.String,
  });
}

// ---------------------------------------------------------------------------
// ResourceLoaderGetFile — source code for goto-definition
// ---------------------------------------------------------------------------

export class ResourceLoaderGetFile extends Schema.TaggedClass<ResourceLoaderGetFile>()(
  'ResourceLoaderGetFile',
  {
    path: Schema.String,
    /** W3C traceparent for distributed tracing (optional) */
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = Schema.Struct({
    found: Schema.Boolean,
    content: Schema.optional(Schema.String),
  });
  static readonly failure = Schema.Struct({
    _tag: Schema.Literal('ResourceLoaderError'),
    message: Schema.String,
  });
}

// ---------------------------------------------------------------------------
// ResourceLoaderResolveClass — resolve class name to canonical FQN
// ---------------------------------------------------------------------------

export class ResourceLoaderResolveClass extends Schema.TaggedClass<ResourceLoaderResolveClass>()(
  'ResourceLoaderResolveClass',
  {
    className: Schema.String,
    /** W3C traceparent for distributed tracing (optional) */
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = Schema.Struct({
    found: Schema.Boolean,
    fqn: Schema.optional(Schema.String),
  });
  static readonly failure = Schema.Struct({
    _tag: Schema.Literal('ResourceLoaderError'),
    message: Schema.String,
  });
}

// ---------------------------------------------------------------------------
// ResourceLoaderGetStandardNamespaces — fetch the full namespace→classFiles map
// ---------------------------------------------------------------------------

export class ResourceLoaderGetStandardNamespaces extends Schema.TaggedClass<ResourceLoaderGetStandardNamespaces>()(
  'ResourceLoaderGetStandardNamespaces',
  {
    /** W3C traceparent for distributed tracing (optional) */
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = Schema.Struct({
    namespaces: Schema.Record(Schema.String, Schema.Array(Schema.String)),
  });
  static readonly failure = Schema.Struct({
    _tag: Schema.Literal('ResourceLoaderError'),
    message: Schema.String,
  });
}

// ---------------------------------------------------------------------------
// Canonical LSP request type list — single source of truth
//
// Both the plain TS union (LSPRequestType) and the Effect Schema literal
// (WireLspRequestType) are derived from this array, guaranteeing they
// stay in sync.
// ---------------------------------------------------------------------------

export const LSP_REQUEST_TYPES = [
  'hover',
  'completion',
  'definition',
  'implementation',
  'references',
  'documentSymbol',
  'semanticTokens',
  'workspaceSymbol',
  'diagnostics',
  'codeAction',
  'signatureHelp',
  'rename',
  'prepareRename',
  'codeLens',
  'foldingRange',
  'documentOpen',
  'documentSave',
  'documentChange',
  'documentClose',
  'documentLoad',
  'findMissingArtifact',
  'executeCommand',
  'prerequisiteEnrichment',
  'resolve',
  'crossFileEnrichment',
  'filesDeleted',
  'filesRenamed',
  'filesCreated',
  'uriSchemeEvicted',
] as const;

export type LSPRequestType = (typeof LSP_REQUEST_TYPES)[number];

// ---------------------------------------------------------------------------
// LSP request dispatch — coordinator sends queued work to workers
// ---------------------------------------------------------------------------

export const WireLspRequestType = Schema.Literals(LSP_REQUEST_TYPES);
export type WireLspRequestType = Schema.Schema.Type<typeof WireLspRequestType>;

const DispatchError = Schema.Struct({
  _tag: Schema.Literal('DispatchError'),
  message: Schema.String,
  requestType: Schema.String,
});

/**
 * Position within a text document (mirrors LSP Position).
 * Shared sub-schema for position-based requests.
 */
export const WirePosition = Schema.Struct({
  line: Schema.Number,
  character: Schema.Number,
});

/** LSP Range — start/end positions. */
export const WireRange = Schema.Struct({
  start: WirePosition,
  end: WirePosition,
});

/**
 * Text document identifier (mirrors LSP TextDocumentIdentifier).
 */
const WireTextDocumentId = Schema.Struct({ uri: Schema.String });

// -- Data-owner dispatch (document mutations) --------------------------------

export class DispatchDocumentOpen extends Schema.TaggedClass<DispatchDocumentOpen>()(
  'DispatchDocumentOpen',
  {
    uri: Schema.String,
    languageId: Schema.String,
    version: Schema.Number,
    content: Schema.String,
    sessionEpoch: Schema.optional(Schema.Number),
    /** W3C traceparent for distributed tracing (optional) */
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = Schema.Struct({ accepted: Schema.Boolean });
  static readonly failure = DispatchError;
}

export class DispatchDocumentChange extends Schema.TaggedClass<DispatchDocumentChange>()(
  'DispatchDocumentChange',
  {
    uri: Schema.String,
    version: Schema.Number,
    // Full document text after the change. The LS negotiates full-text sync
    // (TextDocumentSyncKind.Full), so each change carries the entire updated
    // document. The data-owner stores this as the file's authoritative text
    // (served to rename candidate discovery); storing a blank
    // placeholder here silently drops the file out of that scan until the next full workspace ingest (W-23272674).
    content: Schema.String,
    sessionEpoch: Schema.optional(Schema.Number),
    /** W3C traceparent for distributed tracing (optional) */
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = Schema.Struct({ accepted: Schema.Boolean });
  static readonly failure = DispatchError;
}

export class DispatchDocumentSave extends Schema.TaggedClass<DispatchDocumentSave>()(
  'DispatchDocumentSave',
  {
    uri: Schema.String,
    version: Schema.Number,
    // Full saved document text — see DispatchDocumentChange.content.
    content: Schema.String,
    sessionEpoch: Schema.optional(Schema.Number),
    /** W3C traceparent for distributed tracing (optional) */
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = Schema.Struct({ accepted: Schema.Boolean });
  static readonly failure = DispatchError;
}

export class DispatchDocumentClose extends Schema.TaggedClass<DispatchDocumentClose>()(
  'DispatchDocumentClose',
  {
    uri: Schema.String,
    sessionEpoch: Schema.optional(Schema.Number),
    /** W3C traceparent for distributed tracing (optional) */
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = Schema.Struct({ accepted: Schema.Boolean });
  static readonly failure = DispatchError;
}

const WireFileOperationResult = Schema.Struct({
  evictedUris: Schema.Array(Schema.String),
  admittedUris: Schema.Array(Schema.String),
});

export class DispatchFilesDeleted extends Schema.TaggedClass<DispatchFilesDeleted>()(
  'DispatchFilesDeleted',
  {
    uris: Schema.Array(Schema.String),
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = WireFileOperationResult;
  static readonly failure = DispatchError;
}

export class DispatchFilesRenamed extends Schema.TaggedClass<DispatchFilesRenamed>()(
  'DispatchFilesRenamed',
  {
    files: Schema.Array(
      Schema.Struct({ oldUri: Schema.String, newUri: Schema.String }),
    ),
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = WireFileOperationResult;
  static readonly failure = DispatchError;
}

export class DispatchFilesCreated extends Schema.TaggedClass<DispatchFilesCreated>()(
  'DispatchFilesCreated',
  {
    uris: Schema.Array(Schema.String),
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = WireFileOperationResult;
  static readonly failure = DispatchError;
}

/** Evict artifacts supplied by the current default-org metadata catalog. */
export class DispatchUriSchemeEvicted extends Schema.TaggedClass<DispatchUriSchemeEvicted>()(
  'DispatchUriSchemeEvicted',
  {
    scheme: Schema.String,
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = WireFileOperationResult;
  static readonly failure = DispatchError;
}

export class EvictFiles extends Schema.TaggedClass<EvictFiles>()('EvictFiles', {
  uris: Schema.Array(Schema.String),
  traceContext: Schema.optional(Schema.String),
}) {
  static readonly success = Schema.Struct({ evicted: Schema.Number });
  static readonly failure = DispatchError;
}

// -- Enrichment/search dispatch (position-based queries) ---------------------

export class DispatchHover extends Schema.TaggedClass<DispatchHover>()(
  'DispatchHover',
  {
    textDocument: WireTextDocumentId,
    position: WirePosition,
    content: Schema.optional(Schema.String),
    documentVersion: Schema.optional(Schema.Number),
    /** W3C traceparent for distributed tracing (optional) */
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = Schema.Struct({ result: StructuredClonePayload });
  static readonly failure = DispatchError;
}

export class DispatchDefinition extends Schema.TaggedClass<DispatchDefinition>()(
  'DispatchDefinition',
  {
    textDocument: WireTextDocumentId,
    position: WirePosition,
    // Live (possibly unsaved) document text. The request worker recompiles it
    // at full detail so member-level symbols (fields, locals, private members)
    // — which the dataOwner only stores at public-api detail — exist for
    // position→declaration resolution. Mirrors DispatchHover.
    content: Schema.optional(Schema.String),
    documentVersion: Schema.optional(Schema.Number),
    /** W3C traceparent for distributed tracing (optional) */
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = Schema.Struct({ result: StructuredClonePayload });
  static readonly failure = DispatchError;
}

export class DispatchCompletion extends Schema.TaggedClass<DispatchCompletion>()(
  'DispatchCompletion',
  {
    textDocument: WireTextDocumentId,
    position: WirePosition,
    // Live (possibly unsaved) document text — completion runs on in-flight
    // edits, so the request worker compiles this rather than the dataOwner's
    // last-stored version.
    content: Schema.optional(Schema.String),
    documentVersion: Schema.optional(Schema.Number),
    // CompletionContext: triggerKind (1=Invoked, 2=TriggerCharacter,
    // 3=TriggerForIncompleteCompletions) + optional triggerCharacter.
    context: Schema.optional(
      Schema.Struct({
        triggerKind: Schema.Number,
        triggerCharacter: Schema.optional(Schema.String),
      }),
    ),
    /** W3C traceparent for distributed tracing (optional) */
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = Schema.Struct({ result: StructuredClonePayload });
  static readonly failure = DispatchError;
}

export class DispatchSignatureHelp extends Schema.TaggedClass<DispatchSignatureHelp>()(
  'DispatchSignatureHelp',
  {
    textDocument: WireTextDocumentId,
    position: WirePosition,
    // Live (possibly unsaved) document text — signature help runs on in-flight
    // edits while typing call arguments.
    content: Schema.optional(Schema.String),
    documentVersion: Schema.optional(Schema.Number),
    // SignatureHelpContext is opaque to the wire layer; the service narrows.
    context: Schema.optional(Schema.Unknown),
    /** W3C traceparent for distributed tracing (optional) */
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = Schema.Struct({ result: StructuredClonePayload });
  static readonly failure = DispatchError;
}

export class DispatchCodeAction extends Schema.TaggedClass<DispatchCodeAction>()(
  'DispatchCodeAction',
  {
    textDocument: WireTextDocumentId,
    range: WireRange,
    // Live (possibly unsaved) document text.
    content: Schema.optional(Schema.String),
    // CodeActionContext (diagnostics + only/triggerKind) is opaque to the
    // wire layer; the service narrows.
    context: Schema.optional(Schema.Unknown),
    /** W3C traceparent for distributed tracing (optional) */
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = Schema.Struct({ result: StructuredClonePayload });
  static readonly failure = DispatchError;
}

/**
 * Why the coordinator knew the workspace could be missing files when it
 * dispatched find-references (its view of load, ingestion and the bounded
 * wait). The data owner cannot see this, so a result that is otherwise clean
 * is still classified partial when any reason is present.
 */
export const WORKSPACE_INCOMPLETE_REASONS = [
  'not-loaded',
  'load-in-flight',
  'load-failed',
  'ingestion-pending',
  'ingestion-failed',
  'wait-timeout',
  'wait-skipped',
  'wait-cancelled',
] as const;

export type WorkspaceIncompleteReason =
  (typeof WORKSPACE_INCOMPLETE_REASONS)[number];

export class DispatchReferences extends Schema.TaggedClass<DispatchReferences>()(
  'DispatchReferences',
  {
    textDocument: WireTextDocumentId,
    position: WirePosition,
    context: Schema.Struct({
      includeDeclaration: Schema.Boolean,
    }),
    // Live (possibly unsaved) document text. The worker's DispatchReferences
    // handler reads the document from the worker's local storage to map the
    // cursor position to a symbol; the stateless request-pool worker has no
    // document unless we thread the text in (same as DispatchDocumentSymbol).
    // Without it the pool worker's storage misses and find-references returns
    // [] for every cursor — including cross-file usages.
    content: Schema.optional(Schema.String),
    /**
     * Coordinator snapshot taken after its bounded workspace-load wait and
     * before queueing. Absent (direct dispatch) means no coordinator signal.
     */
    workspaceIncompleteReasons: Schema.optional(
      Schema.Array(Schema.Literals(WORKSPACE_INCOMPLETE_REASONS)),
    ),
    /** W3C traceparent for distributed tracing (optional) */
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = Schema.Struct({ result: StructuredClonePayload });
  static readonly failure = DispatchError;
}

export class DispatchRename extends Schema.TaggedClass<DispatchRename>()(
  'DispatchRename',
  {
    textDocument: WireTextDocumentId,
    position: WirePosition,
    newName: Schema.String,
    workspaceEditCapabilities: Schema.optional(
      Schema.Struct({
        documentChanges: Schema.optional(Schema.Boolean),
        resourceOperations: Schema.optional(Schema.Array(Schema.String)),
      }),
    ),
    // Live (possibly unsaved) document text, threaded in for the same reason
    // as DispatchReferences: the stateless request-pool worker has no document
    // in local storage unless we pass the text, so cursor→symbol resolution
    // (and therefore the whole rename) would otherwise miss.
    content: Schema.optional(Schema.String),
    /** W3C traceparent for distributed tracing (optional) */
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = Schema.Struct({ result: StructuredClonePayload });
  static readonly failure = DispatchError;
}

export class DispatchPrepareRename extends Schema.TaggedClass<DispatchPrepareRename>()(
  'DispatchPrepareRename',
  {
    textDocument: WireTextDocumentId,
    position: WirePosition,
    // Live (possibly unsaved) document text for the same reason as DispatchRename.
    content: Schema.optional(Schema.String),
    /** W3C traceparent for distributed tracing (optional) */
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = Schema.Struct({ result: StructuredClonePayload });
  static readonly failure = DispatchError;
}

export class DispatchImplementation extends Schema.TaggedClass<DispatchImplementation>()(
  'DispatchImplementation',
  {
    textDocument: WireTextDocumentId,
    position: WirePosition,
    // Live text is required when implementation is requested on a symbol in
    // a method body; the public-API workspace table omits that cursor data.
    content: Schema.optional(Schema.String),
    /** W3C traceparent for distributed tracing (optional) */
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = Schema.Struct({ result: StructuredClonePayload });
  static readonly failure = DispatchError;
}

export class DispatchDocumentSymbol extends Schema.TaggedClass<DispatchDocumentSymbol>()(
  'DispatchDocumentSymbol',
  {
    textDocument: WireTextDocumentId,
    // Live (possibly unsaved) document text. documentSymbol re-compiles the
    // file from text (DefaultApexDocumentSymbolProvider parses with
    // FullSymbolCollectorListener for a complete hierarchy) rather than
    // reading the dataOwner symbol graph — so the request-pool worker needs
    // the text. Without it the pool worker's storage has no document and the
    // provider returns an empty outline (the cold-open regression).
    content: Schema.optional(Schema.String),
    /** Exact editor-buffer version for version-bound request-pool caching. */
    documentVersion: Schema.Number,
    /** W3C traceparent for distributed tracing (optional) */
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = Schema.Struct({ result: StructuredClonePayload });
  static readonly failure = DispatchError;
}

/** Parser-only semantic tokens for the current, possibly unsaved document buffer. */
export class DispatchSemanticTokens extends Schema.TaggedClass<DispatchSemanticTokens>()(
  'DispatchSemanticTokens',
  {
    textDocument: WireTextDocumentId,
    content: Schema.String,
    /** Exact editor-buffer version for version-bound request-pool caching. */
    documentVersion: Schema.Number,
    semanticTokenLegend: Schema.Struct({
      tokenTypes: Schema.Array(Schema.String),
      tokenModifiers: Schema.Array(Schema.String),
    }),
    /** W3C traceparent for distributed tracing (optional) */
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = Schema.Struct({ result: StructuredClonePayload });
  static readonly failure = DispatchError;
}

/** Parser-only folding ranges for the current, possibly unsaved document buffer. */
export class DispatchFoldingRange extends Schema.TaggedClass<DispatchFoldingRange>()(
  'DispatchFoldingRange',
  {
    textDocument: WireTextDocumentId,
    content: Schema.String,
    documentVersion: Schema.Number,
    /** W3C traceparent for distributed tracing (optional) */
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = Schema.Struct({ result: StructuredClonePayload });
  static readonly failure = DispatchError;
}

export class DispatchCodeLens extends Schema.TaggedClass<DispatchCodeLens>()(
  'DispatchCodeLens',
  {
    textDocument: WireTextDocumentId,
    // CodeLens must read the current editor buffer even when documentOpen has
    // not yet reached the data owner.
    content: Schema.optional(Schema.String),
    /** W3C traceparent for distributed tracing (optional) */
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = Schema.Struct({ result: StructuredClonePayload });
  static readonly failure = DispatchError;
}

export class DispatchDiagnostic extends Schema.TaggedClass<DispatchDiagnostic>()(
  'DispatchDiagnostic',
  {
    textDocument: WireTextDocumentId,
    // Diagnostics must validate the current editor buffer, not a potentially
    // older data-owner snapshot.
    content: Schema.optional(Schema.String),
    /** W3C traceparent for distributed tracing (optional) */
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = Schema.Struct({ result: StructuredClonePayload });
  static readonly failure = DispatchError;
}

export class DispatchCrossFileEnrichment extends Schema.TaggedClass<DispatchCrossFileEnrichment>()(
  'DispatchCrossFileEnrichment',
  {
    textDocument: WireTextDocumentId,
    /** W3C traceparent for distributed tracing (optional) */
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = Schema.Struct({ result: Schema.Unknown });
  static readonly failure = DispatchError;
}

/**
 * Catch-all for less common LSP requests that don't warrant a dedicated
 * schema yet. Params and result are opaque — both are already
 * JSON-serializable since they originate from LSP JSON-RPC.
 */
export class DispatchGenericLspRequest extends Schema.TaggedClass<DispatchGenericLspRequest>()(
  'DispatchGenericLspRequest',
  {
    requestType: WireLspRequestType,
    params: Schema.Unknown,
    /** W3C traceparent for distributed tracing (optional) */
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = Schema.Struct({ result: Schema.Unknown });
  static readonly failure = DispatchError;
}

// ---------------------------------------------------------------------------
// UpdateSymbolSubset — enrichment worker writes back enriched symbols
// ---------------------------------------------------------------------------

export class UpdateSymbolSubset extends Schema.TaggedClass<UpdateSymbolSubset>()(
  'UpdateSymbolSubset',
  {
    uri: Schema.String,
    documentVersion: Schema.Number, // Version this enrichment is based on
    /** Parser-owned DTO transported by native worker structured clone. */
    enrichedSymbolTable: StructuredClonePayload,
    enrichedDetailLevel: Schema.Literals([
      'public-api',
      'protected',
      'private',
      'full',
    ]),
    /** The table adds semantic resolution at the same structural detail level. */
    semanticEnrichment: Schema.optional(Schema.Boolean),
    sourceWorkerId: Schema.String, // For debugging/metrics
    /**
     * `textFingerprint` of the text the table was compiled from. When present,
     * the data owner rejects the write-back unless it matches its stored text.
     */
    sourceContentFingerprint: Schema.optional(Schema.String),
    /** W3C traceparent for distributed tracing (optional) */
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = Schema.Struct({
    accepted: Schema.Boolean,
    merged: Schema.Number, // Count of symbols merged
    versionMismatch: Schema.Boolean, // Rejected due to stale version
  });
  static readonly failure = Schema.Struct({
    _tag: Schema.Literal('UpdateSymbolSubsetError'),
    message: Schema.String,
  });
}

export type UpdateSymbolSubsetSuccess = Schema.Schema.Type<
  (typeof UpdateSymbolSubset)['success']
>;

// ---------------------------------------------------------------------------
// InstallSObjectArtifacts — coordinator commits validated org metadata to the
// authoritative data-owner graph.
// ---------------------------------------------------------------------------

export class InstallSObjectArtifacts extends Schema.TaggedClass<InstallSObjectArtifacts>()(
  'InstallSObjectArtifacts',
  {
    artifacts: Schema.Array(MissingArtifactPayloadSchema),
    originUri: Schema.optional(Schema.String),
    /** W3C traceparent for distributed tracing (optional) */
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = Schema.Struct({
    installed: Schema.Number,
  });
  static readonly failure = Schema.Struct({
    _tag: Schema.Literal('InstallSObjectArtifactsError'),
    message: Schema.String,
  });
}

export type InstallSObjectArtifactsSuccess = Schema.Schema.Type<
  (typeof InstallSObjectArtifacts)['success']
>;

// ---------------------------------------------------------------------------
// ResolveDepUris — enrichment worker asks data-owner to resolve class names
// to file URIs and return the corresponding symbol tables in one round trip
// ---------------------------------------------------------------------------

export class ResolveDepUris extends Schema.TaggedClass<ResolveDepUris>()(
  'ResolveDepUris',
  {
    classNames: Schema.Array(Schema.String),
    /** W3C traceparent for distributed tracing (optional) */
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = Schema.Struct({
    entries: Schema.Record(Schema.String, StructuredClonePayload),
  });
  static readonly failure = Schema.Struct({
    _tag: Schema.Literal('ResolveDepUrisError'),
    message: Schema.String,
  });
}

// ---------------------------------------------------------------------------
// ResolveDependentUris — enrichment worker asks data-owner to return symbol
// tables for every file whose declared symbols reference any symbol declared
// in `uri`. Inverse of ResolveDepUris (which resolves a class name's *deps*);
// this resolves a URI's *dependents*. Used by Find References to load
// caller-side symbol tables before the algorithm runs on the worker.
// ---------------------------------------------------------------------------

export class ResolveDependentUris extends Schema.TaggedClass<ResolveDependentUris>()(
  'ResolveDependentUris',
  {
    uri: Schema.String,
    // Optional: narrow to dependents that reference a specific symbol
    // declared in `uri`. When omitted, dependents of *any* symbol in `uri`
    // are returned. Accepted now to avoid a wire-schema break later.
    symbolName: Schema.optional(Schema.String),
    /** W3C traceparent for distributed tracing (optional) */
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = Schema.Struct({
    entries: Schema.Record(Schema.String, StructuredClonePayload),
  });
  static readonly failure = Schema.Struct({
    _tag: Schema.Literal('ResolveDependentUrisError'),
    message: Schema.String,
  });
}

// ---------------------------------------------------------------------------
// FindOccurrenceCandidates — rename asks the data-owner for ALL stored
// workspace documents as candidate {uri, content} pairs. Candidate discovery
// for the correctness-critical rename path must not depend on any prefilter (a
// false negative would silently drop a file and leave a dangling reference
// after the declaration renames), so every stored document is returned and the
// caller parses each one, declining on any unprovable reference.
// ---------------------------------------------------------------------------

export class FindOccurrenceCandidates extends Schema.TaggedClass<FindOccurrenceCandidates>()(
  'FindOccurrenceCandidates',
  {},
) {
  static readonly success = Schema.Struct({
    candidates: Schema.Array(
      Schema.Struct({ uri: Schema.String, content: Schema.String }),
    ),
  });
  static readonly failure = Schema.Struct({
    _tag: Schema.Literal('FindOccurrenceCandidatesError'),
    message: Schema.String,
  });
}

// ---------------------------------------------------------------------------
// FindReferenceOccurrences — find-references asks the data-owner for the
// identifier ranges of genuine references to a target symbol in every stored
// workspace document. The data owner already holds a parser-built symbol table
// (with collected references) per document, so occurrences are read from those
// tables: no source text crosses the wire and nothing is re-parsed. Documents
// whose table is missing or stale (an edit not yet reflected) are awaited up to
// `readinessBudgetMs`; any still unready are counted in `incompleteCount` (with a
// capped sample of URIs) so the caller can mark the result partial rather than
// invent state.
// ---------------------------------------------------------------------------

/** Max URIs of unready documents carried back as a diagnostic sample. */
export const INCOMPLETE_URI_SAMPLE_LIMIT = 10;

/** The capped diagnostic sample of unready document URIs sent on the wire. */
export const sampleIncompleteUris = (uris: ReadonlyArray<string>): string[] =>
  uris.slice(0, INCOMPLETE_URI_SAMPLE_LIMIT);

export class FindReferenceOccurrences extends Schema.TaggedClass<FindReferenceOccurrences>()(
  'FindReferenceOccurrences',
  {
    symbolName: Schema.String,
    symbolKind: Schema.optional(Schema.String),
    /** Documents the caller already scanned locally (e.g. the cursor file). */
    excludeUris: Schema.Array(Schema.String),
    /** Max time to wait for stale/missing tables to become current. */
    readinessBudgetMs: Schema.optional(Schema.Number),
    /** W3C traceparent for distributed tracing (optional) */
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = Schema.Struct({
    occurrences: Schema.Array(
      Schema.Struct({
        uri: Schema.String,
        identifierRange: Schema.Struct({
          startLine: Schema.Number,
          startColumn: Schema.Number,
          endLine: Schema.Number,
          endColumn: Schema.Number,
        }),
      }),
    ),
    /** Documents whose table was not current when the budget ran out. */
    incompleteCount: Schema.Number,
    /** At most {@link INCOMPLETE_URI_SAMPLE_LIMIT} of those URIs, for logs. */
    incompleteSampleUris: Schema.Array(Schema.String),
    documentCount: Schema.Number,
    scannedTableCount: Schema.Number,
    degradedTableCount: Schema.Number,
    workspaceLoadActive: Schema.Boolean,
  });
  static readonly failure = Schema.Struct({
    _tag: Schema.Literal('FindReferenceOccurrencesError'),
    message: Schema.String,
  });
}

// ---------------------------------------------------------------------------
// CheckMemberConflicts — data-owner hierarchy-aware member-name conflict check
// for rename validation. Given a defining type FQN and a new name, walks the
// type family (same-type, ancestors, descendants) and returns a verdict on
// whether the rename would conflict with an existing member per jorje rules.
// ---------------------------------------------------------------------------

export class CheckMemberConflicts extends Schema.TaggedClass<CheckMemberConflicts>()(
  'CheckMemberConflicts',
  {
    definingTypeFqn: Schema.String,
    newName: Schema.String,
    memberKind: Schema.Union([
      Schema.Literal('field'),
      Schema.Literal('method'),
    ]),
    isRenamedMemberPrivate: Schema.Boolean,
    // The current (pre-rename) name of the member being renamed. When present,
    // a no-op or case-only rename (newName equals currentName ignoring case) is
    // short-circuited to conflict:false so the member never conflicts with
    // itself in the same-type lookup. Optional for backward compatibility.
    currentName: Schema.optional(Schema.String),
    // The renamed METHOD's parameter-type signature. Methods overload on
    // signature, so a same-named method is a conflict only when its signature
    // ALSO matches (WI 5.3) — `foo(Integer)`→`bar` does not collide with an
    // existing `bar(String)`. Absent (or memberKind 'field') → name-only match.
    signature: Schema.optional(Schema.Array(Schema.String)),
    // Whether the renamed method is static. Static methods are NOT polymorphic:
    // a same-name static in an ancestor/descendant is legal method HIDING, a
    // distinct member — not a conflict. When true, only the same-type check
    // applies (the ancestor/descendant walk is skipped). Optional; absent means
    // instance (walk the hierarchy), preserving the field/legacy behavior.
    isStatic: Schema.optional(Schema.Boolean),
  },
) {
  static readonly success = Schema.Struct({
    conflict: Schema.Boolean,
    conflictingTypeFqn: Schema.optional(Schema.String),
    reason: Schema.optional(
      Schema.Union([
        Schema.Literal('same-type'),
        Schema.Literal('ancestor'),
        Schema.Literal('descendant'),
      ]),
    ),
  });
  static readonly failure = Schema.Struct({
    _tag: Schema.Literal('CheckMemberConflictsError'),
    message: Schema.String,
  });
}

// ---------------------------------------------------------------------------
// ResolveMethodRenameFamily — data-owner method-rename edit-target discovery
// (WI 5.2). Given a defining type FQN + method name/signature, walks the type
// family on the COMPLETE graph and returns (a) `familyFqns` — every type in the
// cone (self + ancestors + descendants, folding in interfaces + implementors)
// whose calls the pool must accept as occurrences, and (b) `overrideSites` — the
// {typeFqn, fileUri} of each family type that DECLARES a signature-matching
// method (the declarations the rename must rewrite), plus `unrelatedTypeFqns`
// (types proven to bind the name outside the family). Static methods have no
// cone beyond non-hiding descendants. The pool cannot compute this: its
// request-subset graph never fetches unloaded subtypes/implementors.
// ---------------------------------------------------------------------------

export class ResolveMethodRenameFamily extends Schema.TaggedClass<ResolveMethodRenameFamily>()(
  'ResolveMethodRenameFamily',
  {
    definingTypeFqn: Schema.String,
    methodName: Schema.String,
    // Target parameter type strings, for signature-equivalence when a family
    // type declares same-named overloads. Absent → name-only match.
    signature: Schema.optional(Schema.Array(Schema.String)),
    isStatic: Schema.Boolean,
  },
) {
  static readonly success = Schema.Struct({
    familyFqns: Schema.Array(Schema.String),
    overrideSites: Schema.Array(
      Schema.Struct({
        typeFqn: Schema.String,
        fileUri: Schema.String,
        // The site's OWN raw parameter-type strings: an override may spell its
        // parameter types differently from the renamed method (`System.Integer`
        // vs `Integer`), and the pool locates the declaration token by them.
        // Optional for wire compat (absent -> the renamed method's signature).
        signature: Schema.optional(Schema.Array(Schema.String)),
      }),
    ),
    // True when the family declares ≥2 distinct overloads named the target at
    // the target arity. `argumentTypes` are never populated in this build, so a
    // caller file cannot detect same-arity overload ambiguity locally; the pool
    // must decline every UNTYPED same-arity call when this is set (else it could
    // rewrite a call that binds a DIFFERENT overload). Optional for wire compat.
    targetArityAmbiguous: Schema.optional(Schema.Boolean),
    // Types on the complete graph that PROVABLY bind a same-named method outside
    // the family (a distinct method of their own, or a static that hides the
    // target), so the pool may skip rather than decline a call whose receiver is
    // one of them. Omitted when not proven (e.g. too many same-named declarers).
    unrelatedTypeFqns: Schema.optional(Schema.Array(Schema.String)),
  });
  static readonly failure = Schema.Struct({
    _tag: Schema.Literal('ResolveMethodRenameFamilyError'),
    message: Schema.String,
  });
}

// ---------------------------------------------------------------------------
// EnsureWorkspaceLoaded — worker → coordinator (over the assistance bus) to
// ask the coordinator to send a workspace-load notification to the LSP
// client. Fire-and-forget at the LSP layer (the notification carries no
// result), but blocking at the assistance layer so the worker can await the
// notification *send* before continuing. Used by Find References on the
// enrichment worker, which has no LSP Connection of its own.
// ---------------------------------------------------------------------------

export class EnsureWorkspaceLoaded extends Schema.TaggedClass<EnsureWorkspaceLoaded>()(
  'EnsureWorkspaceLoaded',
  {
    workDoneToken: Schema.optional(
      Schema.Union([Schema.String, Schema.Number]),
    ),
  },
) {
  static readonly success = Schema.Void;
  static readonly failure = Schema.Struct({
    _tag: Schema.Literal('EnsureWorkspaceLoadedError'),
    message: Schema.String,
  });
}

// ---------------------------------------------------------------------------
// BeginWorkspaceLoadSession — coordinator asks the data-owner to begin a workspace
// load session. This activates deferred cross-file resolution mode for all
// subsequent UpdateSymbolSubset write-backs until DrainDeferredReferences ends
// the session. Sent once before the first workspace batch ingest chunk.
// ---------------------------------------------------------------------------

export class BeginWorkspaceLoadSession extends Schema.TaggedClass<BeginWorkspaceLoadSession>()(
  'BeginWorkspaceLoadSession',
  {
    sessionId: Schema.String,
  },
) {
  static readonly success = Schema.Struct({ ok: Schema.Literal(true) });
  static readonly failure = Schema.Never;
}

// ---------------------------------------------------------------------------
// DrainDeferredReferences — coordinator asks the data-owner to synchronously
// drain its deferred cross-file references into graph edges. Sent once after a
// batch compile/ingest completes so cross-file incoming edges are fully
// populated for Find References. Carries no payload.
// ---------------------------------------------------------------------------

export class DrainDeferredReferences extends Schema.TaggedClass<DrainDeferredReferences>()(
  'DrainDeferredReferences',
  {
    /** Session ID for workspace load (optional for backward compatibility) */
    sessionId: Schema.optional(Schema.String),
    /** W3C traceparent for distributed tracing (optional) */
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = Schema.Struct({
    resolved: Schema.Number, // Count of deferred references turned into edges
    processedCount: Schema.Number, // Count of files resolved (from endWorkspaceSession)
  });
  static readonly failure = Schema.Struct({
    _tag: Schema.Literal('DrainDeferredReferencesError'),
    message: Schema.String,
  });
}

// ---------------------------------------------------------------------------
// QueryGraphData — coordinator asks data-owner to compute graph data
// using the data-owner's own symbol manager (which holds all workspace symbols
// after compilation and enrichment write-backs).
// ---------------------------------------------------------------------------

export class QueryGraphData extends Schema.TaggedClass<QueryGraphData>()(
  'QueryGraphData',
  {
    type: Schema.Literals(['all', 'file', 'type']),
    fileUri: Schema.optional(Schema.String),
    symbolType: Schema.optional(Schema.String),
    includeMetadata: Schema.optional(Schema.Boolean),
    includeDiagnostics: Schema.optional(Schema.Boolean),
    /** W3C traceparent for distributed tracing (optional) */
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = StructuredClonePayload;
  static readonly failure = Schema.Struct({
    _tag: Schema.Literal('QueryGraphDataError'),
    message: Schema.String,
  });
}

/** Coordinator request for parser-backed debugger metadata owned by one document. */
export class QueryDebuggerMetadata extends Schema.TaggedClass<QueryDebuggerMetadata>()(
  'QueryDebuggerMetadata',
  {
    uri: Schema.String,
    kind: Schema.Literals(['lineBreakpoints', 'exceptionBreakpoints']),
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = StructuredClonePayload;
  static readonly failure = Schema.TaggedStruct('QueryDebuggerMetadataError', {
    message: Schema.String,
  });
}

// ---------------------------------------------------------------------------
// DataOwnerQuerySymbolByName — enrichment worker asks the data-owner (which
// holds ALL workspace symbols) to resolve one or more symbols by name when its
// own LOCAL name index misses. Returns the matching symbol(s) with their owning
// file URI(s) plus the owning files' serialized symbol tables so the worker can
// ingest them and finish resolving the reference. Modeled on ResolveDepUris.
//
// Accepts either a single `name` or a batch via `names` (preferred): batching
// collapses N sequential blocking round-trips — one per unresolved reference on
// a hot path like completion — into a single IPC hop.
// ---------------------------------------------------------------------------

export class DataOwnerQuerySymbolByName extends Schema.TaggedClass<DataOwnerQuerySymbolByName>()(
  'DataOwnerQuerySymbolByName',
  {
    // Single name to resolve. Optional because a batched caller sends `names`
    // instead; the handler resolves `names ?? [name]`. Kept for the
    // single-name call sites (and to avoid a wire-schema break).
    name: Schema.optional(Schema.String),
    // Batched names to resolve in one round-trip. An enrichment worker
    // accumulates every unresolved reference name and sends them together so
    // a file with N cross-file misses costs one IPC hop, not N sequential
    // blocking hops on each keystroke. When present, takes precedence over
    // `name`. The success `entries` map is keyed by owning file URI, so it
    // naturally carries the tables for all matched names at once.
    names: Schema.optional(Schema.Array(Schema.String)),
    // Optional namespace/qualifier hint (e.g. the leading qualifier of a
    // qualified TypeReference). The data-owner uses it as a SOFT preference
    // to disambiguate same-named matches across namespaces: matches whose
    // namespace equals the hint are preferred, but if none match it falls
    // back to all matches (so an inner-class qualifier like `Outer` in
    // `Outer.Inner`, which is not a namespace, does not drop valid results).
    namespace: Schema.optional(Schema.String),
    /** W3C traceparent for distributed tracing (optional) */
    traceContext: Schema.optional(Schema.String),
  },
) {
  static readonly success = Schema.Struct({
    /** Name matches found on the data-owner (empty when nothing matched). */
    matches: Schema.Array(
      Schema.Struct({
        name: Schema.String,
        fileUri: Schema.String,
        kind: Schema.optional(Schema.String),
      }),
    ),
    /**
     * Parser-owned symbol-table DTOs keyed by owning file URI, so the worker can
     * ingest them locally (mirrors ResolveDepUris.entries).
     */
    entries: Schema.Record(Schema.String, StructuredClonePayload),
  });
  static readonly failure = Schema.Struct({
    _tag: Schema.Literal('DataOwnerQuerySymbolByNameError'),
    message: Schema.String,
  });
}

// ---------------------------------------------------------------------------
// Role-partitioned tag unions
// ---------------------------------------------------------------------------

/** Tags accepted by a data-owner worker */
export const DataOwnerTags = [
  'WorkerInit',
  'PingWorker',
  'WorkerRemoteStdlibWarmup',
  'DataOwnerPreloadStandardNamespaces',
  'QuerySymbolSubset',
  'AwaitSymbolReadiness',
  'UpdateSymbolSubset',
  'InstallSObjectArtifacts',
  'ResolveDepUris',
  'ResolveDependentUris',
  'CheckMemberConflicts',
  'FindOccurrenceCandidates',
  'FindReferenceOccurrences',
  'ResolveMethodRenameFamily',
  'WorkspaceBatchIngest',
  'WorkspaceBatchCompileOnDataOwner',
  'BeginWorkspaceLoadSession',
  'DrainDeferredReferences',
  'QueryGraphData',
  'QueryDebuggerMetadata',
  'DataOwnerQuerySymbolByName',
  'DispatchDocumentOpen',
  'DispatchDocumentChange',
  'DispatchDocumentSave',
  'DispatchDocumentClose',
  'DispatchFilesDeleted',
  'DispatchFilesRenamed',
  'DispatchFilesCreated',
  'DispatchUriSchemeEvicted',
  'CompileDocument',
] as const;
export type DataOwnerTag = (typeof DataOwnerTags)[number];

/** Tags accepted by an LSP-request pool worker */
export const LspRequestTags = [
  'WorkerInit',
  'PingWorker',
  'WorkerRemoteStdlibWarmup',
  'DispatchHover',
  'DispatchDefinition',
  'DispatchCompletion',
  'DispatchSignatureHelp',
  'DispatchCodeAction',
  'DispatchReferences',
  'DispatchRename',
  'DispatchPrepareRename',
  'DispatchImplementation',
  'DispatchDocumentSymbol',
  'DispatchSemanticTokens',
  'DispatchFoldingRange',
  'DispatchCodeLens',
  'DispatchDiagnostic',
  'DispatchCrossFileEnrichment',
  'DispatchGenericLspRequest',
  'EvictFiles',
] as const;
export type LspRequestTag = (typeof LspRequestTags)[number];

/** Tags accepted by a resource-loader worker */
export const ResourceLoaderTags = [
  'WorkerInit',
  'PingWorker',
  'WorkerRemoteStdlibWarmup',
  'ResourceLoaderGetSymbolTable',
  'ResourceLoaderGetSymbolTables',
  'ResourceLoaderGetFile',
  'ResourceLoaderResolveClass',
  'ResourceLoaderGetStandardNamespaces',
] as const;
export type ResourceLoaderTag = (typeof ResourceLoaderTags)[number];

/** Tags accepted by a compiler worker */
export const CompilerTags = [
  'InitializeCompilationWorker',
  'CompileApexFile',
] as const;
export type CompilerTag = (typeof CompilerTags)[number];

/** All known worker request tags */
export const AllWorkerTags = [
  ...new Set([
    ...DataOwnerTags,
    ...LspRequestTags,
    ...ResourceLoaderTags,
    ...CompilerTags,
  ]),
] as const;
export type WorkerTag = (typeof AllWorkerTags)[number];

// ---------------------------------------------------------------------------
// Role-specific request union types (coordinator-side type safety)
// ---------------------------------------------------------------------------

/** Request types the coordinator may send to a data-owner worker */
export type DataOwnerRequest =
  | WorkerRemoteStdlibWarmup
  | DataOwnerPreloadStandardNamespaces
  | QuerySymbolSubset
  | AwaitSymbolReadiness
  | UpdateSymbolSubset
  | InstallSObjectArtifacts
  | ResolveDepUris
  | ResolveDependentUris
  | CheckMemberConflicts
  | FindOccurrenceCandidates
  | FindReferenceOccurrences
  | ResolveMethodRenameFamily
  | WorkspaceBatchIngest
  | WorkspaceBatchCompileOnDataOwner
  | BeginWorkspaceLoadSession
  | DrainDeferredReferences
  | QueryGraphData
  | QueryDebuggerMetadata
  | DataOwnerQuerySymbolByName
  | DispatchDocumentOpen
  | DispatchDocumentChange
  | DispatchDocumentSave
  | DispatchDocumentClose
  | DispatchFilesDeleted
  | DispatchFilesRenamed
  | DispatchFilesCreated
  | DispatchUriSchemeEvicted
  | CompileDocument;

/** Request types the coordinator may send to an LSP-request pool worker */
export type LspRequestMessage =
  | WorkerRemoteStdlibWarmup
  | DispatchHover
  | DispatchDefinition
  | DispatchCompletion
  | DispatchSignatureHelp
  | DispatchCodeAction
  | DispatchReferences
  | DispatchRename
  | DispatchPrepareRename
  | DispatchImplementation
  | DispatchDocumentSymbol
  | DispatchSemanticTokens
  | DispatchFoldingRange
  | DispatchCodeLens
  | DispatchDiagnostic
  | DispatchCrossFileEnrichment
  | DispatchGenericLspRequest
  | EvictFiles;

/** Request types the coordinator may send to a resource-loader worker */
export type ResourceLoaderRequest =
  | WorkerInit
  | PingWorker
  | WorkerRemoteStdlibWarmup
  | ResourceLoaderGetSymbolTable
  | ResourceLoaderGetSymbolTables
  | ResourceLoaderGetFile
  | ResourceLoaderResolveClass
  | ResourceLoaderGetStandardNamespaces;

/** Current wire protocol version — bump on breaking schema changes */
export const WIRE_PROTOCOL_VERSION = 2;

// ---------------------------------------------------------------------------
// Side-channel messages (plain objects via postMessage, not Schema requests)
// ---------------------------------------------------------------------------

/** Fire-and-forget log message from worker to coordinator. */
export interface WorkerLogMessage {
  readonly _tag: 'WorkerLogMessage';
  readonly level: 'debug' | 'info' | 'warning' | 'error';
  readonly message: string;
}

export type WorkerLogLevel = WorkerLogMessage['level'];

// ---------------------------------------------------------------------------
// Guards
// ---------------------------------------------------------------------------

export function isAllowedTag(role: WorkerRole, tag: string): boolean {
  switch (role) {
    case 'dataOwner':
      return (DataOwnerTags as readonly string[]).includes(tag);
    case 'lspRequest':
      return (LspRequestTags as readonly string[]).includes(tag);
    case 'resourceLoader':
      return (ResourceLoaderTags as readonly string[]).includes(tag);
    case 'compiler':
      return (CompilerTags as readonly string[]).includes(tag);
  }
}
