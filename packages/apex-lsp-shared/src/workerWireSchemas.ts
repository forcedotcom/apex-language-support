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
 * All types use Schema.TaggedRequest with a `_tag` discriminant so
 * workers can decode, route, and reject messages at the schema level.
 *
 * Evolution strategy: add new tags or additive fields; bump
 * `protocolVersion` in WorkerInit for breaking changes; never retcon
 * existing tags.
 */

import { Schema } from 'effect';
import { MissingArtifactPayloadSchema } from './wireSchemas';

// ---------------------------------------------------------------------------
// Worker roles
// ---------------------------------------------------------------------------

export const WorkerRole = Schema.Literal(
  'dataOwner',
  'lspRequest',
  'resourceLoader',
  'compiler',
);
export type WorkerRole = Schema.Schema.Type<typeof WorkerRole>;

// ---------------------------------------------------------------------------
// WorkerInit — sent once after spawn to assign role + negotiate version
// ---------------------------------------------------------------------------

/** Matches `apex.environment.serverMode` — forwarded so workers mirror coordinator mode (e.g. dev hover metrics). */
export const WorkerServerMode = Schema.Literal('production', 'development');
export type WorkerServerMode = Schema.Schema.Type<typeof WorkerServerMode>;

export class WorkerInit extends Schema.TaggedRequest<WorkerInit>()(
  'WorkerInit',
  {
    success: Schema.Struct({ ready: Schema.Boolean }),
    failure: Schema.Never,
    payload: {
      role: WorkerRole,
      protocolVersion: Schema.Number,
      logLevel: Schema.optional(Schema.String),
      serverMode: Schema.optional(WorkerServerMode),
      spanCollectorUrl: Schema.optional(Schema.String),
    },
  },
) {}

export type WorkerInitSuccess = Schema.Schema.Type<
  (typeof WorkerInit)['success']
>;

// ---------------------------------------------------------------------------
// PingWorker — proves round-trip encoding/decoding (vertical slice)
// ---------------------------------------------------------------------------

export class PingWorker extends Schema.TaggedRequest<PingWorker>()(
  'PingWorker',
  {
    success: Schema.Struct({ echo: Schema.String }),
    failure: Schema.Never,
    payload: {
      echo: Schema.String,
    },
  },
) {}

export type PingWorkerSuccess = Schema.Schema.Type<
  (typeof PingWorker)['success']
>;

// ---------------------------------------------------------------------------
// WorkerRemoteStdlibWarmup — coordinator asks DO/enrichment workers to
// await-fill remote stdlib namespace cache after assistance mediation is live
// ---------------------------------------------------------------------------

export class WorkerRemoteStdlibWarmup extends Schema.TaggedRequest<WorkerRemoteStdlibWarmup>()(
  'WorkerRemoteStdlibWarmup',
  {
    success: Schema.Struct({ ok: Schema.Literal(true) }),
    failure: Schema.Struct({
      _tag: Schema.Literal('WorkerRemoteStdlibWarmupError'),
      message: Schema.String,
    }),
    payload: {},
  },
) {}

// ---------------------------------------------------------------------------
// DataOwnerPreloadStandardNamespaces — populate the authoritative symbol graph
// with configured stdlib namespaces after the remote namespace cache is warm
// ---------------------------------------------------------------------------

export class DataOwnerPreloadStandardNamespaces extends Schema.TaggedRequest<DataOwnerPreloadStandardNamespaces>()(
  'DataOwnerPreloadStandardNamespaces',
  {
    success: Schema.Struct({
      namespaces: Schema.Array(Schema.String),
      loadedClasses: Schema.Number,
      totalClasses: Schema.Number,
      missingNamespaces: Schema.Array(Schema.String),
      failedClasses: Schema.Array(Schema.String),
    }),
    failure: Schema.Struct({
      _tag: Schema.Literal('DataOwnerPreloadStandardNamespacesError'),
      message: Schema.String,
    }),
    payload: {
      namespaces: Schema.Array(Schema.String),
    },
  },
) {}

// ---------------------------------------------------------------------------
// QuerySymbolSubset — enrichment worker asks data-owner for symbol tables
// ---------------------------------------------------------------------------

export class QuerySymbolSubset extends Schema.TaggedRequest<QuerySymbolSubset>()(
  'QuerySymbolSubset',
  {
    success: Schema.Struct({
      /** JSON-encoded symbol table entries keyed by URI */
      entries: Schema.Record({ key: Schema.String, value: Schema.Unknown }),
      /** Document version for each URI (for write-back validation) */
      versions: Schema.Record({ key: Schema.String, value: Schema.Number }),
      /** Current detail level for each URI */
      detailLevels: Schema.Record({
        key: Schema.String,
        value: Schema.Literal('public-api', 'protected', 'private', 'full'),
      }),
    }),
    failure: Schema.Struct({
      _tag: Schema.Literal('QuerySymbolSubsetError'),
      message: Schema.String,
    }),
    payload: {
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
  },
) {}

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

export class AwaitSymbolReadiness extends Schema.TaggedRequest<AwaitSymbolReadiness>()(
  'AwaitSymbolReadiness',
  {
    success: Schema.Struct({
      /** Whether symbols for the URI are present (now, or after the wait). */
      ready: Schema.Boolean,
      /** Why not ready, when ready is false. Absent when ready. */
      reason: Schema.optional(
        Schema.Literal('no-compile-pending', 'timeout', 'stale-version'),
      ),
      /** Elapsed handler time on the data-owner worker, excluding wire delivery. */
      handlerElapsedMs: Schema.optional(Schema.Number),
      /** Coordinator-clock-compatible timestamp when the worker began handling. */
      handlerStartedAtMs: Schema.optional(Schema.Number),
      /** Timestamp when the worker had constructed the response for delivery. */
      responseReadyAtMs: Schema.optional(Schema.Number),
    }),
    failure: Schema.Struct({
      _tag: Schema.Literal('AwaitSymbolReadinessError'),
      message: Schema.String,
    }),
    payload: {
      uri: Schema.String,
      /** Editor version the caller wants symbols for; matches the latch. */
      version: Schema.Number,
      /** Backstop wait in ms; the latch resolves earlier on the happy path. */
      timeoutMs: Schema.Number,
      /** W3C traceparent for distributed tracing (optional) */
      traceContext: Schema.optional(Schema.String),
    },
  },
) {}

export type AwaitSymbolReadinessSuccess = Schema.Schema.Type<
  (typeof AwaitSymbolReadiness)['success']
>;

// ---------------------------------------------------------------------------
// WorkerAssistanceRequest — worker asks coordinator for client RPC
// (e.g. apex/findMissingArtifact)
// ---------------------------------------------------------------------------

export class WorkerAssistanceRequest extends Schema.TaggedRequest<WorkerAssistanceRequest>()(
  'WorkerAssistanceRequest',
  {
    success: Schema.Struct({
      correlationId: Schema.String,
      result: Schema.Unknown,
    }),
    failure: Schema.Struct({
      _tag: Schema.Literal('WorkerAssistanceError'),
      correlationId: Schema.String,
      message: Schema.String,
    }),
    payload: {
      correlationId: Schema.String,
      method: Schema.String,
      params: Schema.Unknown,
      blocking: Schema.Boolean,
    },
  },
) {}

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

export class WorkspaceBatchIngest extends Schema.TaggedRequest<WorkspaceBatchIngest>()(
  'WorkspaceBatchIngest',
  {
    success: Schema.Struct({
      processedCount: Schema.Number,
    }),
    failure: Schema.Struct({
      _tag: Schema.Literal('WorkspaceBatchIngestError'),
      message: Schema.String,
    }),
    payload: {
      sessionId: Schema.String,
      /** Base64-encoded batch data (ZIP contents already decompressed on coordinator) */
      entries: Schema.Array(
        Schema.Struct({
          uri: Schema.String,
          content: Schema.String,
          languageId: Schema.String,
          version: Schema.Number,
          namespace: Schema.optional(Schema.String),
          /**
           * Coordinator editor-session epoch for `uri` when the batch was
           * decoded (W-23631139). The data owner skips the CONTENT of an entry
           * whose URI is open in an editor session the coordinator had not
           * closed by then — the open buffer is authoritative — but applies it
           * when this epoch is newer than the data owner's (the client closed
           * the editor; the close is still in flight). Absent ⇒ an open
           * document always wins.
           */
          sessionEpoch: Schema.optional(Schema.Number),
        }),
      ),
      /** W3C traceparent for distributed tracing (optional) */
      traceContext: Schema.optional(Schema.String),
    },
  },
) {}

export type WorkspaceBatchIngestSuccess = Schema.Schema.Type<
  (typeof WorkspaceBatchIngest)['success']
>;

// ---------------------------------------------------------------------------
// CompileDocument — coordinator asks the data owner to compile one interactive
// document through its persistent compiler pool and commit the result locally
// ---------------------------------------------------------------------------

export class CompileDocument extends Schema.TaggedRequest<CompileDocument>()(
  'CompileDocument',
  {
    success: Schema.Struct({
      compiledCount: Schema.Number,
      elapsedMs: Schema.Number,
    }),
    failure: Schema.Struct({
      _tag: Schema.Literal('CompileDocumentError'),
      message: Schema.String,
    }),
    payload: {
      uri: Schema.String,
      content: Schema.String,
      languageId: Schema.String,
      version: Schema.Number,
      priority: Schema.Literal('high', 'low'),
      /** W3C traceparent for distributed tracing (optional) */
      traceContext: Schema.optional(Schema.String),
    },
  },
) {}

// ---------------------------------------------------------------------------
// WorkspaceBatchCompileOnDataOwner — during workspace load session, compile
// files through the data-owner-managed Effect Worker pool, then commit results
// directly to the authoritative symbol manager.
// ---------------------------------------------------------------------------

export class WorkspaceBatchCompileOnDataOwner extends Schema.TaggedRequest<WorkspaceBatchCompileOnDataOwner>()(
  'WorkspaceBatchCompileOnDataOwner',
  {
    success: Schema.Struct({
      compiledCount: Schema.Number,
      errorCount: Schema.Number,
      elapsedMs: Schema.Number,
      workerCount: Schema.Number,
    }),
    failure: Schema.Struct({
      _tag: Schema.Literal('WorkspaceBatchCompileOnDataOwnerError'),
      message: Schema.String,
    }),
    payload: {
      sessionId: Schema.String,
      entries: Schema.Array(
        Schema.Struct({
          uri: Schema.String,
          content: Schema.String,
          languageId: Schema.String,
          version: Schema.Number,
          /** See WorkspaceBatchIngest entries (W-23631139). */
          sessionEpoch: Schema.optional(Schema.Number),
        }),
      ),
      /** W3C traceparent for distributed tracing (optional) */
      traceContext: Schema.optional(Schema.String),
    },
  },
) {}

// ---------------------------------------------------------------------------
// ResourceLoaderGetSymbolTable — pool/coordinator queries resource-loader
// ---------------------------------------------------------------------------

export class ResourceLoaderGetSymbolTable extends Schema.TaggedRequest<ResourceLoaderGetSymbolTable>()(
  'ResourceLoaderGetSymbolTable',
  {
    success: Schema.Struct({
      found: Schema.Boolean,
      /** JSON-encoded symbol table, or undefined if not found */
      symbolTable: Schema.optional(Schema.Unknown),
    }),
    failure: Schema.Struct({
      _tag: Schema.Literal('ResourceLoaderError'),
      message: Schema.String,
    }),
    payload: {
      classPath: Schema.String,
      /** W3C traceparent for distributed tracing (optional) */
      traceContext: Schema.optional(Schema.String),
    },
  },
) {}

export type ResourceLoaderGetSymbolTableSuccess = Schema.Schema.Type<
  (typeof ResourceLoaderGetSymbolTable)['success']
>;

// ---------------------------------------------------------------------------
// ResourceLoaderGetSymbolTables — bulk stdlib symbol-table lookup
// ---------------------------------------------------------------------------

export class ResourceLoaderGetSymbolTables extends Schema.TaggedRequest<ResourceLoaderGetSymbolTables>()(
  'ResourceLoaderGetSymbolTables',
  {
    success: Schema.Struct({
      /** Class path to JSON-encoded symbol table; missing paths are omitted. */
      entries: Schema.Record({
        key: Schema.String,
        value: Schema.Unknown,
      }),
    }),
    failure: Schema.Struct({
      _tag: Schema.Literal('ResourceLoaderError'),
      message: Schema.String,
    }),
    payload: {
      classPaths: Schema.Array(Schema.String),
      /** W3C traceparent for distributed tracing (optional) */
      traceContext: Schema.optional(Schema.String),
    },
  },
) {}

// ---------------------------------------------------------------------------
// ResourceLoaderGetFile — source code for goto-definition
// ---------------------------------------------------------------------------

export class ResourceLoaderGetFile extends Schema.TaggedRequest<ResourceLoaderGetFile>()(
  'ResourceLoaderGetFile',
  {
    success: Schema.Struct({
      found: Schema.Boolean,
      content: Schema.optional(Schema.String),
    }),
    failure: Schema.Struct({
      _tag: Schema.Literal('ResourceLoaderError'),
      message: Schema.String,
    }),
    payload: {
      path: Schema.String,
      /** W3C traceparent for distributed tracing (optional) */
      traceContext: Schema.optional(Schema.String),
    },
  },
) {}

// ---------------------------------------------------------------------------
// ResourceLoaderResolveClass — resolve class name to canonical FQN
// ---------------------------------------------------------------------------

export class ResourceLoaderResolveClass extends Schema.TaggedRequest<ResourceLoaderResolveClass>()(
  'ResourceLoaderResolveClass',
  {
    success: Schema.Struct({
      found: Schema.Boolean,
      fqn: Schema.optional(Schema.String),
    }),
    failure: Schema.Struct({
      _tag: Schema.Literal('ResourceLoaderError'),
      message: Schema.String,
    }),
    payload: {
      className: Schema.String,
      /** W3C traceparent for distributed tracing (optional) */
      traceContext: Schema.optional(Schema.String),
    },
  },
) {}

// ---------------------------------------------------------------------------
// ResourceLoaderGetStandardNamespaces — fetch the full namespace→classFiles map
// ---------------------------------------------------------------------------

export class ResourceLoaderGetStandardNamespaces extends Schema.TaggedRequest<ResourceLoaderGetStandardNamespaces>()(
  'ResourceLoaderGetStandardNamespaces',
  {
    success: Schema.Struct({
      namespaces: Schema.Record({
        key: Schema.String,
        value: Schema.Array(Schema.String),
      }),
    }),
    failure: Schema.Struct({
      _tag: Schema.Literal('ResourceLoaderError'),
      message: Schema.String,
    }),
    payload: {
      /** W3C traceparent for distributed tracing (optional) */
      traceContext: Schema.optional(Schema.String),
    },
  },
) {}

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
  // Workspace file operations (W-23631139): workspace/didDeleteFiles,
  // workspace/didRenameFiles, workspace/didCreateFiles.
  'filesDeleted',
  'filesRenamed',
  'filesCreated',
] as const;

export type LSPRequestType = (typeof LSP_REQUEST_TYPES)[number];

// ---------------------------------------------------------------------------
// LSP request dispatch — coordinator sends queued work to workers
// ---------------------------------------------------------------------------

export const WireLspRequestType = Schema.Literal(...LSP_REQUEST_TYPES);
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

export class DispatchDocumentOpen extends Schema.TaggedRequest<DispatchDocumentOpen>()(
  'DispatchDocumentOpen',
  {
    success: Schema.Struct({ accepted: Schema.Boolean }),
    failure: DispatchError,
    payload: {
      uri: Schema.String,
      languageId: Schema.String,
      version: Schema.Number,
      content: Schema.String,
      /**
       * Editor-session epoch stamped by the coordinator at notification
       * receipt (W-23631139). The data owner drops the mutation when a close
       * for a later epoch has already been applied, so a reordered or
       * debounced notification from an ended session cannot resurrect the
       * URI. Absent ⇒ never rejected.
       */
      sessionEpoch: Schema.optional(Schema.Number),
      /** W3C traceparent for distributed tracing (optional) */
      traceContext: Schema.optional(Schema.String),
    },
  },
) {}

export class DispatchDocumentChange extends Schema.TaggedRequest<DispatchDocumentChange>()(
  'DispatchDocumentChange',
  {
    success: Schema.Struct({ accepted: Schema.Boolean }),
    failure: DispatchError,
    payload: {
      uri: Schema.String,
      version: Schema.Number,
      // Full document text after the change. The LS negotiates full-text sync
      // (TextDocumentSyncKind.Full), so each change carries the entire updated
      // document. The data-owner stores this as the file's authoritative text
      // (used by e.g. the find-references lexical prefilter); storing a blank
      // placeholder here silently drops the file out of any text-based scan
      // until the next full workspace ingest (W-23272674).
      content: Schema.String,
      /**
       * Editor-session epoch stamped by the coordinator at notification
       * receipt (W-23631139). The data owner drops the mutation when a close
       * for a later epoch has already been applied, so a reordered or
       * debounced notification from an ended session cannot resurrect the
       * URI. Absent ⇒ never rejected.
       */
      sessionEpoch: Schema.optional(Schema.Number),
      /** W3C traceparent for distributed tracing (optional) */
      traceContext: Schema.optional(Schema.String),
    },
  },
) {}

export class DispatchDocumentSave extends Schema.TaggedRequest<DispatchDocumentSave>()(
  'DispatchDocumentSave',
  {
    success: Schema.Struct({ accepted: Schema.Boolean }),
    failure: DispatchError,
    payload: {
      uri: Schema.String,
      version: Schema.Number,
      // Full saved document text — see DispatchDocumentChange.content.
      content: Schema.String,
      /**
       * Editor-session epoch stamped by the coordinator at notification
       * receipt (W-23631139). The data owner drops the mutation when a close
       * for a later epoch has already been applied, so a reordered or
       * debounced notification from an ended session cannot resurrect the
       * URI. Absent ⇒ never rejected.
       */
      sessionEpoch: Schema.optional(Schema.Number),
      /** W3C traceparent for distributed tracing (optional) */
      traceContext: Schema.optional(Schema.String),
    },
  },
) {}

export class DispatchDocumentClose extends Schema.TaggedRequest<DispatchDocumentClose>()(
  'DispatchDocumentClose',
  {
    success: Schema.Struct({ accepted: Schema.Boolean }),
    failure: DispatchError,
    payload: {
      uri: Schema.String,
      /**
       * Session epoch this close starts (W-23631139). Mutations stamped with an
       * older epoch are dropped by the data owner. Absent ⇒ no epoch recorded.
       */
      sessionEpoch: Schema.optional(Schema.Number),
      /** W3C traceparent for distributed tracing (optional) */
      traceContext: Schema.optional(Schema.String),
    },
  },
) {}

// -- Data-owner dispatch (workspace file operations, W-23631139) -------------
//
// The data owner applies every file operation on its serialized write queue
// and is idempotent: an unknown or already-deleted URI is a no-op. Deleted
// targets are matched as files AND folders (a stored URI equal to the target
// or nested under `<target>/`; URI string matching only). URIs on synthetic /
// non-workspace schemes (`apexlib`, `apex-sobject`, `sf-org-metadata`) are
// ignored. Each deleted target is tombstoned so a late workspace-batch ingest
// or debounced change cannot bring it back; a didOpen/didSave, a create, or
// the new side of a rename re-admits the URI.

const WireFileOperationResult = Schema.Struct({
  /**
   * Every stored / graph URI the data owner evicted (deleted targets expanded
   * to the stored URIs nested under them). The coordinator relays exactly this
   * list to the request-pool workers via {@link EvictFiles}.
   */
  evictedUris: Schema.Array(Schema.String),
  /** URIs whose tombstones were cleared (rename targets / created files). */
  admittedUris: Schema.Array(Schema.String),
});

export class DispatchFilesDeleted extends Schema.TaggedRequest<DispatchFilesDeleted>()(
  'DispatchFilesDeleted',
  {
    success: WireFileOperationResult,
    failure: DispatchError,
    payload: {
      uris: Schema.Array(Schema.String),
      /** W3C traceparent for distributed tracing (optional) */
      traceContext: Schema.optional(Schema.String),
    },
  },
) {}

/**
 * Rename / move contract: inside ONE data-owner write, every `oldUri` is
 * evicted exactly as {@link DispatchFilesDeleted} would (strictly BEFORE any
 * ingest of a new URI — required for case-only renames, where old and new may
 * normalize to the same graph key), then every `newUri` is admitted (its
 * tombstones cleared). This message carries NO content: the renamed file's
 * text is supplied afterwards by the client as a one-file
 * `WorkspaceBatchIngest` for `newUri` (followed by the usual
 * `WorkspaceBatchCompileOnDataOwner`), or by a didOpen if the editor reopens
 * it. Until then the new URI is simply absent.
 */
export class DispatchFilesRenamed extends Schema.TaggedRequest<DispatchFilesRenamed>()(
  'DispatchFilesRenamed',
  {
    success: WireFileOperationResult,
    failure: DispatchError,
    payload: {
      files: Schema.Array(
        Schema.Struct({ oldUri: Schema.String, newUri: Schema.String }),
      ),
      /** W3C traceparent for distributed tracing (optional) */
      traceContext: Schema.optional(Schema.String),
    },
  },
) {}

/**
 * Created files/folders: re-admit the URIs (clear tombstones) so a following
 * one-file `WorkspaceBatchIngest` for them is accepted. Content is supplied by
 * that ingest; this message stores nothing.
 */
export class DispatchFilesCreated extends Schema.TaggedRequest<DispatchFilesCreated>()(
  'DispatchFilesCreated',
  {
    success: WireFileOperationResult,
    failure: DispatchError,
    payload: {
      uris: Schema.Array(Schema.String),
      /** W3C traceparent for distributed tracing (optional) */
      traceContext: Schema.optional(Schema.String),
    },
  },
) {}

/**
 * Request-pool eviction, broadcast by the coordinator to EVERY request-pool
 * worker after the data owner applied a delete / rename. Each worker drops the
 * URIs from its persistent local symbol manager, its full-detail cursor cache
 * and its local document copies. Idempotent.
 */
export class EvictFiles extends Schema.TaggedRequest<EvictFiles>()(
  'EvictFiles',
  {
    success: Schema.Struct({ evicted: Schema.Number }),
    failure: DispatchError,
    payload: {
      uris: Schema.Array(Schema.String),
      /** W3C traceparent for distributed tracing (optional) */
      traceContext: Schema.optional(Schema.String),
    },
  },
) {}

// -- Enrichment/search dispatch (position-based queries) ---------------------

export class DispatchHover extends Schema.TaggedRequest<DispatchHover>()(
  'DispatchHover',
  {
    success: Schema.Struct({ result: Schema.Unknown }),
    failure: DispatchError,
    payload: {
      textDocument: WireTextDocumentId,
      position: WirePosition,
      content: Schema.optional(Schema.String),
      documentVersion: Schema.optional(Schema.Number),
      /** W3C traceparent for distributed tracing (optional) */
      traceContext: Schema.optional(Schema.String),
    },
  },
) {}

export class DispatchDefinition extends Schema.TaggedRequest<DispatchDefinition>()(
  'DispatchDefinition',
  {
    success: Schema.Struct({ result: Schema.Unknown }),
    failure: DispatchError,
    payload: {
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
  },
) {}

export class DispatchCompletion extends Schema.TaggedRequest<DispatchCompletion>()(
  'DispatchCompletion',
  {
    success: Schema.Struct({ result: Schema.Unknown }),
    failure: DispatchError,
    payload: {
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
  },
) {}

export class DispatchSignatureHelp extends Schema.TaggedRequest<DispatchSignatureHelp>()(
  'DispatchSignatureHelp',
  {
    success: Schema.Struct({ result: Schema.Unknown }),
    failure: DispatchError,
    payload: {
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
  },
) {}

export class DispatchCodeAction extends Schema.TaggedRequest<DispatchCodeAction>()(
  'DispatchCodeAction',
  {
    success: Schema.Struct({ result: Schema.Unknown }),
    failure: DispatchError,
    payload: {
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
  },
) {}

export class DispatchReferences extends Schema.TaggedRequest<DispatchReferences>()(
  'DispatchReferences',
  {
    success: Schema.Struct({ result: Schema.Unknown }),
    failure: DispatchError,
    payload: {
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
      /** W3C traceparent for distributed tracing (optional) */
      traceContext: Schema.optional(Schema.String),
    },
  },
) {}

export class DispatchRename extends Schema.TaggedRequest<DispatchRename>()(
  'DispatchRename',
  {
    success: Schema.Struct({ result: Schema.Unknown }),
    failure: DispatchError,
    payload: {
      textDocument: WireTextDocumentId,
      position: WirePosition,
      newName: Schema.String,
      /** Client workspaceEdit capabilities; gates RenameFile ops (W-23631139). */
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
  },
) {}

export class DispatchPrepareRename extends Schema.TaggedRequest<DispatchPrepareRename>()(
  'DispatchPrepareRename',
  {
    success: Schema.Struct({ result: Schema.Unknown }),
    failure: DispatchError,
    payload: {
      textDocument: WireTextDocumentId,
      position: WirePosition,
      // Live (possibly unsaved) document text for the same reason as DispatchRename.
      content: Schema.optional(Schema.String),
      /** W3C traceparent for distributed tracing (optional) */
      traceContext: Schema.optional(Schema.String),
    },
  },
) {}

export class DispatchImplementation extends Schema.TaggedRequest<DispatchImplementation>()(
  'DispatchImplementation',
  {
    success: Schema.Struct({ result: Schema.Unknown }),
    failure: DispatchError,
    payload: {
      textDocument: WireTextDocumentId,
      position: WirePosition,
      // Live text is required when implementation is requested on a symbol in
      // a method body; the public-API workspace table omits that cursor data.
      content: Schema.optional(Schema.String),
      /** W3C traceparent for distributed tracing (optional) */
      traceContext: Schema.optional(Schema.String),
    },
  },
) {}

export class DispatchDocumentSymbol extends Schema.TaggedRequest<DispatchDocumentSymbol>()(
  'DispatchDocumentSymbol',
  {
    success: Schema.Struct({ result: Schema.Unknown }),
    failure: DispatchError,
    payload: {
      textDocument: WireTextDocumentId,
      // Live (possibly unsaved) document text. documentSymbol re-compiles the
      // file from text (DefaultApexDocumentSymbolProvider parses with
      // FullSymbolCollectorListener for a complete hierarchy) rather than
      // reading the dataOwner symbol graph — so the request-pool worker needs
      // the text. Without it the pool worker's storage has no document and the
      // provider returns an empty outline (the cold-open regression).
      content: Schema.optional(Schema.String),
      /** W3C traceparent for distributed tracing (optional) */
      traceContext: Schema.optional(Schema.String),
    },
  },
) {}

/** Parser-only semantic tokens for the current, possibly unsaved document buffer. */
export class DispatchSemanticTokens extends Schema.TaggedRequest<DispatchSemanticTokens>()(
  'DispatchSemanticTokens',
  {
    success: Schema.Struct({ result: Schema.Unknown }),
    failure: DispatchError,
    payload: {
      textDocument: WireTextDocumentId,
      content: Schema.String,
      semanticTokenLegend: Schema.Struct({
        tokenTypes: Schema.Array(Schema.String),
        tokenModifiers: Schema.Array(Schema.String),
      }),
      /** W3C traceparent for distributed tracing (optional) */
      traceContext: Schema.optional(Schema.String),
    },
  },
) {}

export class DispatchCodeLens extends Schema.TaggedRequest<DispatchCodeLens>()(
  'DispatchCodeLens',
  {
    success: Schema.Struct({ result: Schema.Unknown }),
    failure: DispatchError,
    payload: {
      textDocument: WireTextDocumentId,
      // CodeLens must read the current editor buffer even when documentOpen has
      // not yet reached the data owner.
      content: Schema.optional(Schema.String),
      /** W3C traceparent for distributed tracing (optional) */
      traceContext: Schema.optional(Schema.String),
    },
  },
) {}

export class DispatchDiagnostic extends Schema.TaggedRequest<DispatchDiagnostic>()(
  'DispatchDiagnostic',
  {
    success: Schema.Struct({ result: Schema.Unknown }),
    failure: DispatchError,
    payload: {
      textDocument: WireTextDocumentId,
      // Diagnostics must validate the current editor buffer, not a potentially
      // older data-owner snapshot.
      content: Schema.optional(Schema.String),
      /** W3C traceparent for distributed tracing (optional) */
      traceContext: Schema.optional(Schema.String),
    },
  },
) {}

export class DispatchCrossFileEnrichment extends Schema.TaggedRequest<DispatchCrossFileEnrichment>()(
  'DispatchCrossFileEnrichment',
  {
    success: Schema.Struct({ result: Schema.Unknown }),
    failure: DispatchError,
    payload: {
      textDocument: WireTextDocumentId,
      /** W3C traceparent for distributed tracing (optional) */
      traceContext: Schema.optional(Schema.String),
    },
  },
) {}

/**
 * Catch-all for less common LSP requests that don't warrant a dedicated
 * schema yet. Params and result are opaque — both are already
 * JSON-serializable since they originate from LSP JSON-RPC.
 */
export class DispatchGenericLspRequest extends Schema.TaggedRequest<DispatchGenericLspRequest>()(
  'DispatchGenericLspRequest',
  {
    success: Schema.Struct({ result: Schema.Unknown }),
    failure: DispatchError,
    payload: {
      requestType: WireLspRequestType,
      params: Schema.Unknown,
      /** W3C traceparent for distributed tracing (optional) */
      traceContext: Schema.optional(Schema.String),
    },
  },
) {}

// ---------------------------------------------------------------------------
// UpdateSymbolSubset — enrichment worker writes back enriched symbols
// ---------------------------------------------------------------------------

export class UpdateSymbolSubset extends Schema.TaggedRequest<UpdateSymbolSubset>()(
  'UpdateSymbolSubset',
  {
    success: Schema.Struct({
      accepted: Schema.Boolean,
      merged: Schema.Number, // Count of symbols merged
      versionMismatch: Schema.Boolean, // Rejected due to stale version
    }),
    failure: Schema.Struct({
      _tag: Schema.Literal('UpdateSymbolSubsetError'),
      message: Schema.String,
    }),
    payload: {
      uri: Schema.String,
      documentVersion: Schema.Number, // Version this enrichment is based on
      enrichedSymbolTable: Schema.Unknown, // Serialized SymbolTable
      enrichedDetailLevel: Schema.Literal(
        'public-api',
        'protected',
        'private',
        'full',
      ),
      sourceWorkerId: Schema.String, // For debugging/metrics
      /** W3C traceparent for distributed tracing (optional) */
      traceContext: Schema.optional(Schema.String),
    },
  },
) {}

export type UpdateSymbolSubsetSuccess = Schema.Schema.Type<
  (typeof UpdateSymbolSubset)['success']
>;

// ---------------------------------------------------------------------------
// InstallSObjectArtifacts — coordinator commits validated org metadata to the
// authoritative data-owner graph.
// ---------------------------------------------------------------------------

export class InstallSObjectArtifacts extends Schema.TaggedRequest<InstallSObjectArtifacts>()(
  'InstallSObjectArtifacts',
  {
    success: Schema.Struct({
      installed: Schema.Number,
    }),
    failure: Schema.Struct({
      _tag: Schema.Literal('InstallSObjectArtifactsError'),
      message: Schema.String,
    }),
    payload: {
      artifacts: Schema.Array(MissingArtifactPayloadSchema),
      originUri: Schema.optional(Schema.String),
      /** W3C traceparent for distributed tracing (optional) */
      traceContext: Schema.optional(Schema.String),
    },
  },
) {}

export type InstallSObjectArtifactsSuccess = Schema.Schema.Type<
  (typeof InstallSObjectArtifacts)['success']
>;

// ---------------------------------------------------------------------------
// ResolveDepUris — enrichment worker asks data-owner to resolve class names
// to file URIs and return the corresponding symbol tables in one round trip
// ---------------------------------------------------------------------------

export class ResolveDepUris extends Schema.TaggedRequest<ResolveDepUris>()(
  'ResolveDepUris',
  {
    success: Schema.Struct({
      entries: Schema.Record({ key: Schema.String, value: Schema.Unknown }),
    }),
    failure: Schema.Struct({
      _tag: Schema.Literal('ResolveDepUrisError'),
      message: Schema.String,
    }),
    payload: {
      classNames: Schema.Array(Schema.String),
      /** W3C traceparent for distributed tracing (optional) */
      traceContext: Schema.optional(Schema.String),
    },
  },
) {}

// ---------------------------------------------------------------------------
// ResolveDependentUris — enrichment worker asks data-owner to return symbol
// tables for every file whose declared symbols reference any symbol declared
// in `uri`. Inverse of ResolveDepUris (which resolves a class name's *deps*);
// this resolves a URI's *dependents*. Used by Find References to load
// caller-side symbol tables before the algorithm runs on the worker.
// ---------------------------------------------------------------------------

export class ResolveDependentUris extends Schema.TaggedRequest<ResolveDependentUris>()(
  'ResolveDependentUris',
  {
    success: Schema.Struct({
      entries: Schema.Record({ key: Schema.String, value: Schema.Unknown }),
    }),
    failure: Schema.Struct({
      _tag: Schema.Literal('ResolveDependentUrisError'),
      message: Schema.String,
    }),
    payload: {
      uri: Schema.String,
      // Optional: narrow to dependents that reference a specific symbol
      // declared in `uri`. When omitted, dependents of *any* symbol in `uri`
      // are returned. Accepted now to avoid a wire-schema break later.
      symbolName: Schema.optional(Schema.String),
      /** W3C traceparent for distributed tracing (optional) */
      traceContext: Schema.optional(Schema.String),
    },
  },
) {}

// ---------------------------------------------------------------------------
// FindOccurrenceCandidates — find-references rebuild asks the data-owner to
// lexically scan all stored workspace documents for files whose text mentions
// `symbolName` (matched on word boundaries), returning candidate
// {uri, content} pairs. This is phase-1 of find-references: a cheap textual
// pre-filter that narrows the set of files worth parsing before the precise
// symbol-resolution pass runs.
//
// `skipTextFilter` OPTS OUT of that raw-text word-boundary prefilter and returns
// ALL stored documents. renameField sets this true: for the correctness-critical
// rename path, candidate discovery must NOT depend on a raw-text regex prefilter
// (a false negative would silently drop a file and leave a dangling reference
// after the declaration renames). Phase-2 parses every returned document and
// declines on any unprovable reference, so widening to "all stored docs" is
// correct-by-construction. Default (undefined/false) preserves the existing
// filtered behavior for find-references, which intentionally keeps the prefilter.
// ---------------------------------------------------------------------------

export class FindOccurrenceCandidates extends Schema.TaggedRequest<FindOccurrenceCandidates>()(
  'FindOccurrenceCandidates',
  {
    success: Schema.Struct({
      candidates: Schema.Array(
        Schema.Struct({ uri: Schema.String, content: Schema.String }),
      ),
    }),
    failure: Schema.Struct({
      _tag: Schema.Literal('FindOccurrenceCandidatesError'),
      message: Schema.String,
    }),
    payload: {
      symbolName: Schema.String,
      skipTextFilter: Schema.optional(Schema.Boolean),
    },
  },
) {}

// ---------------------------------------------------------------------------
// CheckMemberConflicts — data-owner hierarchy-aware member-name conflict check
// for rename validation. Given a defining type FQN and a new name, walks the
// type family (same-type, ancestors, descendants) and returns a verdict on
// whether the rename would conflict with an existing member per jorje rules.
// ---------------------------------------------------------------------------

export class CheckMemberConflicts extends Schema.TaggedRequest<CheckMemberConflicts>()(
  'CheckMemberConflicts',
  {
    success: Schema.Struct({
      conflict: Schema.Boolean,
      conflictingTypeFqn: Schema.optional(Schema.String),
      reason: Schema.optional(
        Schema.Union(
          Schema.Literal('same-type'),
          Schema.Literal('ancestor'),
          Schema.Literal('descendant'),
        ),
      ),
    }),
    failure: Schema.Struct({
      _tag: Schema.Literal('CheckMemberConflictsError'),
      message: Schema.String,
    }),
    payload: {
      definingTypeFqn: Schema.String,
      newName: Schema.String,
      memberKind: Schema.Union(
        Schema.Literal('field'),
        Schema.Literal('method'),
      ),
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
  },
) {}

// ---------------------------------------------------------------------------
// ResolveMethodRenameFamily — data-owner method-rename edit-target discovery
// (WI 5.2). Given a defining type FQN + method name/signature, walks the type
// family on the COMPLETE graph and returns (a) `familyFqns` — every type in the
// cone (self + ancestors + descendants, folding in interfaces + implementors)
// whose calls the pool must accept as occurrences, and (b) `overrideSites` — the
// {typeFqn, fileUri} of each family type that DECLARES a signature-matching
// method (the declarations the rename must rewrite). Static methods have no cone
// (family = the declaring type only). The pool cannot compute this: its
// request-subset graph never fetches unloaded subtypes/implementors.
// ---------------------------------------------------------------------------

export class ResolveMethodRenameFamily extends Schema.TaggedRequest<ResolveMethodRenameFamily>()(
  'ResolveMethodRenameFamily',
  {
    success: Schema.Struct({
      familyFqns: Schema.Array(Schema.String),
      overrideSites: Schema.Array(
        Schema.Struct({ typeFqn: Schema.String, fileUri: Schema.String }),
      ),
      // True when the family declares ≥2 distinct overloads named the target at
      // the target arity. `argumentTypes` are never populated in this build, so a
      // caller file cannot detect same-arity overload ambiguity locally; the pool
      // must decline every UNTYPED same-arity call when this is set (else it could
      // rewrite a call that binds a DIFFERENT overload). Optional for wire compat.
      targetArityAmbiguous: Schema.optional(Schema.Boolean),
    }),
    failure: Schema.Struct({
      _tag: Schema.Literal('ResolveMethodRenameFamilyError'),
      message: Schema.String,
    }),
    payload: {
      definingTypeFqn: Schema.String,
      methodName: Schema.String,
      // Target parameter type strings, for signature-equivalence when a family
      // type declares same-named overloads. Absent → name-only match.
      signature: Schema.optional(Schema.Array(Schema.String)),
      isStatic: Schema.Boolean,
    },
  },
) {}

// ---------------------------------------------------------------------------
// EnsureWorkspaceLoaded — worker → coordinator (over the assistance bus) to
// ask the coordinator to send a workspace-load notification to the LSP
// client. Fire-and-forget at the LSP layer (the notification carries no
// result), but blocking at the assistance layer so the worker can await the
// notification *send* before continuing. Used by Find References on the
// enrichment worker, which has no LSP Connection of its own.
// ---------------------------------------------------------------------------

export class EnsureWorkspaceLoaded extends Schema.TaggedRequest<EnsureWorkspaceLoaded>()(
  'EnsureWorkspaceLoaded',
  {
    success: Schema.Void,
    failure: Schema.Struct({
      _tag: Schema.Literal('EnsureWorkspaceLoadedError'),
      message: Schema.String,
    }),
    payload: {
      workDoneToken: Schema.optional(
        Schema.Union(Schema.String, Schema.Number),
      ),
    },
  },
) {}

// ---------------------------------------------------------------------------
// BeginWorkspaceLoadSession — coordinator asks the data-owner to begin a workspace
// load session. This activates deferred cross-file resolution mode for all
// subsequent UpdateSymbolSubset write-backs until DrainDeferredReferences ends
// the session. Sent once before the first workspace batch ingest chunk.
// ---------------------------------------------------------------------------

export class BeginWorkspaceLoadSession extends Schema.TaggedRequest<BeginWorkspaceLoadSession>()(
  'BeginWorkspaceLoadSession',
  {
    success: Schema.Struct({ ok: Schema.Literal(true) }),
    failure: Schema.Never,
    payload: {
      sessionId: Schema.String,
    },
  },
) {}

// ---------------------------------------------------------------------------
// DrainDeferredReferences — coordinator asks the data-owner to synchronously
// drain its deferred cross-file references into graph edges. Sent once after a
// batch compile/ingest completes so cross-file incoming edges are fully
// populated for Find References. Carries no payload.
// ---------------------------------------------------------------------------

export class DrainDeferredReferences extends Schema.TaggedRequest<DrainDeferredReferences>()(
  'DrainDeferredReferences',
  {
    success: Schema.Struct({
      resolved: Schema.Number, // Count of deferred references turned into edges
      processedCount: Schema.Number, // Count of files resolved (from endWorkspaceSession)
    }),
    failure: Schema.Struct({
      _tag: Schema.Literal('DrainDeferredReferencesError'),
      message: Schema.String,
    }),
    payload: {
      /** Session ID for workspace load (optional for backward compatibility) */
      sessionId: Schema.optional(Schema.String),
      /** W3C traceparent for distributed tracing (optional) */
      traceContext: Schema.optional(Schema.String),
    },
  },
) {}

// ---------------------------------------------------------------------------
// QueryGraphData — coordinator asks data-owner to compute graph data
// using the data-owner's own symbol manager (which holds all workspace symbols
// after compilation and enrichment write-backs).
// ---------------------------------------------------------------------------

export class QueryGraphData extends Schema.TaggedRequest<QueryGraphData>()(
  'QueryGraphData',
  {
    success: Schema.Unknown,
    failure: Schema.Struct({
      _tag: Schema.Literal('QueryGraphDataError'),
      message: Schema.String,
    }),
    payload: {
      type: Schema.Literal('all', 'file', 'type'),
      fileUri: Schema.optional(Schema.String),
      symbolType: Schema.optional(Schema.String),
      includeMetadata: Schema.optional(Schema.Boolean),
      includeDiagnostics: Schema.optional(Schema.Boolean),
      /** W3C traceparent for distributed tracing (optional) */
      traceContext: Schema.optional(Schema.String),
    },
  },
) {}

/** Coordinator request for parser-backed debugger metadata owned by one document. */
export class QueryDebuggerMetadata extends Schema.TaggedRequest<QueryDebuggerMetadata>()(
  'QueryDebuggerMetadata',
  {
    success: Schema.Unknown,
    failure: Schema.TaggedStruct('QueryDebuggerMetadataError', {
      message: Schema.String,
    }),
    payload: {
      uri: Schema.String,
      kind: Schema.Literal('lineBreakpoints', 'exceptionBreakpoints'),
      traceContext: Schema.optional(Schema.String),
    },
  },
) {}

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

export class DataOwnerQuerySymbolByName extends Schema.TaggedRequest<DataOwnerQuerySymbolByName>()(
  'DataOwnerQuerySymbolByName',
  {
    success: Schema.Struct({
      /** Name matches found on the data-owner (empty when nothing matched). */
      matches: Schema.Array(
        Schema.Struct({
          name: Schema.String,
          fileUri: Schema.String,
          kind: Schema.optional(Schema.String),
        }),
      ),
      /**
       * Serialized symbol tables keyed by owning file URI, so the worker can
       * ingest them locally (mirrors ResolveDepUris.entries).
       */
      entries: Schema.Record({ key: Schema.String, value: Schema.Unknown }),
    }),
    failure: Schema.Struct({
      _tag: Schema.Literal('DataOwnerQuerySymbolByNameError'),
      message: Schema.String,
    }),
    payload: {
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
  },
) {}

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
  | WorkerInit
  | PingWorker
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
  | CompileDocument;

/** Request types the coordinator may send to an LSP-request pool worker */
export type LspRequestMessage =
  | WorkerInit
  | PingWorker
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
