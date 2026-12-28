/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

export * from './notification';
export * from './types';
export * from './storage/StorageInterface';
export * from './utils/Environment';
export * from './utils/ErrorUtils';
export * from './utils/Logging';
export * from './communication/Interfaces';
export * from './server/ApexLanguageServerSettings';

export * from './enumUtils';

export {
  defineOptimizedEnum,
  getOptimizedEnumKeys,
  getOptimizedEnumValues,
  getOptimizedEnumEntries,
  isValidOptimizedEnumKey,
  isValidOptimizedEnumValue,
  calculateOptimizedEnumSavings,
  compareEnumMemoryUsage,
} from './optimizedEnumUtils';

export * from './logger';

// Export smaller numeric types for memory optimization
export * from './smallNumericTypes';
export * from './semanticTokenLegend';

// Export capabilities management
export * from './capabilities/ApexCapabilitiesManager';
export * from './capabilities/ApexLanguageServerCapabilities';

// Export settings management
export * from './settings/ApexSettingsUtilities';
export * from './settings/ApexSettingsManager';
export * from './settings/LSPConfigurationManager';
export {
  generateStartupSummary,
  generateChangeSummary,
  generateCapabilitiesSummary,
} from './settings/ConfigurationSummary';

// Export client capabilities
export * from './client/ApexClientCapabilities';

// Export canonical apex/* method registry
export * from './methods/ApexCustomMethods';

// Standard LSP command contracts used by Apex debugger clients.
export * from './commands/ApexDebuggerCommands';

// Export priority types
export * from './types/priority';

// Export document selector utilities
export * from './document/DocumentSelectorUtils';

export {
  DEFAULT_TELEMETRY_SETTINGS,
  enableTracing,
  isTracingEnabled,
  disableTracing,
  runWithSpan,
  runSyncWithSpan,
  runWithCapturedContext,
  captureActiveTraceContext,
  withTracing,
  LSP_SPAN_NAMES,
  type LspSpanAttributes,
  type TelemetrySettings,
  CommandPerformanceAggregator,
  collectStartupSnapshot,
  generateSessionId,
  type StartupSnapshotParams,
  type TelemetryEventType,
  type StartupSnapshotEvent,
  type CommandSummary,
  type CommandPerformanceEvent,
  type TelemetryEvent,
} from './observability';
export {
  getActiveWorkerTraceContextEffect,
  withExtractedTraceContext,
} from './observability/workerTracing';

// Experimental protocol: Missing Artifact Resolution
export type RequestKind =
  | 'definition'
  | 'typeDefinition'
  | 'implementation'
  | 'hover'
  | 'references'
  | 'completion'
  | 'signatureHelp';

/**
 * The operation that initiated artifact discovery. `mode` independently
 * describes whether that operation waits for the result.
 */
export type ArtifactRequestKind =
  | RequestKind
  | import('./workerWireSchemas').LSPRequestType
  | 'workspace-load'
  | 'file-open-single';

// ReferenceContext enum values for type-safe context checking
export enum ReferenceContext {
  METHOD_CALL = 0,
  CLASS_REFERENCE = 1,
  TYPE_DECLARATION = 2,
  FIELD_ACCESS = 3,
  CONSTRUCTOR_CALL = 4,
  VARIABLE_USAGE = 5,
  PARAMETER_TYPE = 6,
  VARIABLE_DECLARATION = 7,
  TRIGGER_TARGET_SOBJECT = 20,
}

// Enhanced search hints for client-side artifact resolution
export interface SearchHint {
  readonly searchPatterns: string[];
  readonly priority: 'exact' | 'high' | 'medium' | 'low';
  readonly reasoning: string;
  readonly expectedFileType: 'class' | 'trigger';
  readonly namespace?: string;
  readonly fallbackPatterns?: string[];
  readonly confidence: number; // 0.0 to 1.0
}

// TypeReference from apex-parser-ast (avoiding import to keep shared package lightweight)
export interface TypeReference {
  readonly name: string;
  readonly location: {
    readonly symbolRange: {
      readonly startLine: number;
      readonly startColumn: number;
      readonly endLine: number;
      readonly endColumn: number;
    };
    readonly identifierRange: {
      readonly startLine: number;
      readonly startColumn: number;
      readonly endLine: number;
      readonly endColumn: number;
    };
  };
  readonly context: string | number; // ReferenceContext enum value
  readonly qualifier?: string;
  readonly qualifierLocation?: {
    readonly symbolRange: {
      readonly startLine: number;
      readonly startColumn: number;
      readonly endLine: number;
      readonly endColumn: number;
    };
    readonly identifierRange: {
      readonly startLine: number;
      readonly startColumn: number;
      readonly endLine: number;
      readonly endColumn: number;
    };
  };
  readonly memberLocation?: {
    readonly symbolRange: {
      readonly startLine: number;
      readonly startColumn: number;
      readonly endLine: number;
      readonly endColumn: number;
    };
    readonly identifierRange: {
      readonly startLine: number;
      readonly startColumn: number;
      readonly endLine: number;
      readonly endColumn: number;
    };
  };
  readonly parentContext?: string;
  readonly isResolved?: boolean;
  readonly access?: 'read' | 'write' | 'readwrite';
}

/** Per-identifier hints for find missing artifact resolution */
export interface SemanticArtifactProvenance {
  /** URI of the semantic snapshot that produced this identifier. */
  readonly sourceUri: string;
  /** Document version represented by the symbol table, when known. */
  readonly documentVersion?: number;
  /** Exact parser-owned identifier range. */
  readonly referenceRange: {
    readonly startLine: number;
    readonly startColumn: number;
    readonly endLine: number;
    readonly endColumn: number;
  };
  /** Stable identity derived from reference IDs/context and its exact range. */
  readonly referenceIdentity: string;
  readonly resolvedSymbolId?: string;
  readonly resolvedTypeId?: string;
  readonly parseCompleteness: 'complete' | 'incomplete' | 'unknown';
}

export type MissingArtifactIdentifierType =
  'sobject' | 'apex-class' | 'trigger';

export interface DefinitionTarget {
  readonly uri: string;
  readonly range?: {
    readonly start: { readonly line: number; readonly character: number };
    readonly end: { readonly line: number; readonly character: number };
  };
}

export interface SObjectDescribeField {
  readonly name: string;
  readonly label?: string;
  readonly type: string;
  readonly referenceTo?: readonly string[];
  readonly relationshipName?: string;
  readonly nillable?: boolean;
  readonly createable?: boolean;
  readonly updateable?: boolean;
  readonly calculated?: boolean;
  readonly length?: number;
  readonly precision?: number;
  readonly scale?: number;
  readonly definitionTarget: DefinitionTarget;
}

export interface SObjectDescribe {
  readonly name: string;
  readonly label?: string;
  readonly labelPlural?: string;
  readonly custom: boolean;
  readonly queryable?: boolean;
  readonly createable?: boolean;
  readonly updateable?: boolean;
  readonly deletable?: boolean;
  readonly fields: readonly SObjectDescribeField[];
  readonly definitionTarget: DefinitionTarget;
}

export interface MissingArtifactPayload {
  readonly identifierType: 'sobject';
  readonly name: string;
  readonly describe: SObjectDescribe;
}

export interface IdentifierSpec {
  readonly name: string;
  readonly provenance: SemanticArtifactProvenance;
  readonly identifierType?: MissingArtifactIdentifierType;
  /** Whether an sObject lookup may install a temporary symbol-table placeholder. */
  readonly allowSObjectPlaceholder?: boolean;
  readonly typeReference?: TypeReference;
  readonly searchHints?: SearchHint[];
  readonly resolvedQualifier?: {
    readonly type: 'class' | 'interface' | 'enum' | 'variable' | 'unknown';
    readonly name: string;
    readonly namespace?: string;
    readonly isStatic: boolean;
    readonly filePath?: string;
  };
  readonly parentContext?: {
    readonly containingType?: any;
    readonly ancestorChain?: any[];
    readonly parentSymbol?: any;
    readonly contextualHierarchy?: string;
  };
}

/**
 * Lightweight summary of an ApexSymbol, used to avoid coupling the shared
 * package to the full ApexSymbol type from the parser.
 */
export interface SymbolSummary {
  readonly name: string;
  readonly kind: string;
}

export interface FindMissingArtifactParams {
  readonly identifiers: IdentifierSpec[];
  readonly origin: {
    readonly uri: string;
    readonly position?: { line: number; character: number };
    readonly requestKind: ArtifactRequestKind;
  };
  readonly mode: 'blocking' | 'background';
  readonly maxCandidates?: number;
  readonly maxCandidatesToOpen?: number;
  readonly timeoutMsHint?: number;
  readonly workDoneToken?: unknown;
  readonly correlationId?: string;
}

export type FindMissingArtifactResult =
  | { opened: string[] }
  | { artifacts: MissingArtifactPayload[]; opened?: string[] }
  | { notFound: true }
  | { accepted: true };

export type ProgressToken = number | string;

/**
 * @deprecated Use RequestWorkspaceLoadParams and notification-based pattern instead
 */
export interface LoadWorkspaceParams {
  readonly workDoneToken?: ProgressToken;
  readonly queryOnly?: boolean; // NEW: Query state without triggering load
}

/**
 * @deprecated Use WorkspaceLoadCompleteParams notification instead
 */
export type LoadWorkspaceResult =
  | {
      accepted: true;
      alreadyLoaded?: boolean;
      inProgress?: boolean;
      retryable?: boolean;
    }
  | { loaded: true } // NEW: For queryOnly responses
  | { loading: true } // NEW: For queryOnly responses
  | { failed: true } // NEW: For queryOnly responses
  | { loaded: false } // NEW: For queryOnly responses when not loaded and not loading
  | { error: string };

/**
 * Why a workspace load was triggered. Lets the client show an action-tailored
 * status message (e.g. "Searching workspace for implementations…") instead of
 * the generic load text, so a feature that triggers a cold workspace load can
 * tell the user what it is doing right now.
 *
 * 'startup' is the default (explicit workspace load / no specific feature).
 * Feature reasons are added as features adopt the pattern (implementation is
 * first; references will follow).
 */
export type WorkspaceLoadReason = 'startup' | 'implementation' | 'references';

/**
 * User-facing status-bar message for each workspace-load reason. The client
 * shows this (with a busy spinner) at load start and reverts on
 * apex/workspaceIngestionComplete. Centralized here so server (which sends the
 * reason) and client (which renders it) stay in agreement, and so new features
 * adopt the pattern by adding one entry.
 */
export const WORKSPACE_LOAD_REASON_MESSAGE: Record<
  WorkspaceLoadReason,
  string
> = {
  startup: 'Loading Apex workspace…',
  implementation: 'Searching workspace for implementations…',
  references: 'Searching workspace for references…',
};

/**
 * Parameters for server-to-client workspace load request notification
 */
export interface RequestWorkspaceLoadParams {
  readonly workDoneToken?: ProgressToken;
  /**
   * Why the load was requested. The client maps this to an action-tailored
   * busy status message. Omitted/unknown → treated as 'startup'.
   */
  readonly reason?: WorkspaceLoadReason;
}

/**
 * Parameters for client-to-server workspace load completion notification
 */
export interface WorkspaceLoadCompleteParams {
  readonly success: boolean;
  readonly error?: string;
}

/**
 * File metadata for workspace batch loading
 */
export interface WorkspaceFileMetadata {
  readonly uri: string;
  readonly version: number;
  /** Namespace declared by the file's workspace project manifest. */
  readonly namespace?: string;
}

/**
 * Workspace file batch containing files and metadata
 */
export interface WorkspaceFileBatch {
  readonly batchIndex: number;
  readonly totalBatches: number;
  readonly isLastBatch: boolean;
  readonly fileMetadata: readonly WorkspaceFileMetadata[];
  readonly files: Array<{
    readonly uri: string;
    readonly version: number;
    readonly content: string;
    readonly namespace?: string;
  }>;
}

/**
 * Parameters for client-to-server workspace batch request
 */
export interface SendWorkspaceBatchParams {
  /** Client-generated identifier shared by every batch in one workspace load. */
  readonly sessionId: string;
  readonly batchIndex: number;
  readonly totalBatches: number;
  readonly isLastBatch: boolean;
  readonly compressedData: string; // Base64-encoded ZIP file
  readonly fileMetadata: readonly WorkspaceFileMetadata[];
  /** W3C traceparent for extension-to-server workspace-load tracing. */
  readonly traceContext?: string;
}

/**
 * Result for server-to-client workspace batch response
 */
export interface SendWorkspaceBatchResult {
  readonly success: boolean;
  readonly enqueuedCount: number;
  readonly stored?: boolean; // Indicates batch was stored (not processed yet)
  readonly receivedCount?: number; // Number of batches received so far
  readonly totalBatches?: number; // Total batches expected
  readonly error?: string;
}

/**
 * Parameters for processing stored workspace batches
 */
export interface ProcessWorkspaceBatchesParams {
  /** Client-generated identifier of the workspace load to process. */
  readonly sessionId: string;
  readonly totalBatches: number;
  /** W3C traceparent for the detached server-processing span. */
  readonly traceContext?: string;
}

/**
 * Result for processing workspace batches request
 */
export interface ProcessWorkspaceBatchesResult {
  readonly success: boolean;
  readonly error?: string;
}

/**
 * LSP Work Done Progress interfaces
 */
export interface WorkDoneProgressBegin {
  kind: 'begin';
  title: string;
  cancellable?: boolean;
  message?: string;
  percentage?: number;
}

export interface WorkDoneProgressReport {
  kind: 'report';
  cancellable?: boolean;
  message?: string;
  percentage?: number;
}

export interface WorkDoneProgressEnd {
  kind: 'end';
  message?: string;
}

export type WorkDoneProgress =
  WorkDoneProgressBegin | WorkDoneProgressReport | WorkDoneProgressEnd;

// Wire schemas for IdentifierSpec — safe for postMessage / structured clone
export {
  DefinitionTargetSchema,
  SObjectDescribeFieldSchema,
  SObjectDescribeSchema,
  MissingArtifactPayloadSchema,
  FindMissingArtifactResultSchema,
  WireTypeReferenceSchema,
  WireSearchHintSchema,
  WireResolvedQualifierSchema,
  WireParentContextSchema,
  WireSemanticArtifactProvenanceSchema,
  WireIdentifierSpecSchema,
  MAX_SOBJECT_WIRE_BYTES,
  isWithinSObjectWireLimit,
} from './wireSchemas';
export type {
  WireDefinitionTarget,
  WireSObjectDescribeField,
  WireSObjectDescribe,
  WireMissingArtifactPayload,
  WireFindMissingArtifactResult,
  WireTypeReference,
  WireSearchHint,
  WireResolvedQualifier,
  WireParentContext,
  WireSemanticArtifactProvenance,
  WireIdentifierSpec,
} from './wireSchemas';
export {
  createApexOrgArtifactUri,
  APEX_ORG_ARTIFACT_SCHEME,
  type ApexOrgArtifactKind,
} from './utils/ApexOrgArtifactUri';
export { workspaceIdentifierKey } from './utils/WorkspaceIdentifierKey';

// Worker wire schemas — internal worker IPC contract (Option B)
export {
  LSP_REQUEST_TYPES,
  WorkerRole,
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
  CheckMemberConflicts,
  FindOccurrenceCandidates,
  FindReferenceOccurrences,
  ResolveMethodRenameFamily,
  EnsureWorkspaceLoaded,
  WorkspaceBatchIngest,
  CompileDocument,
  ResourceLoaderGetSymbolTable,
  ResourceLoaderGetSymbolTables,
  ResourceLoaderGetFile,
  ResourceLoaderResolveClass,
  ResourceLoaderGetStandardNamespaces,
  WorkerAssistanceRequest,
  isAssistanceRequest,
  isAssistanceResponse,
  WireLspRequestType,
  WirePosition,
  WireRange,
  DispatchDocumentOpen,
  DispatchDocumentChange,
  DispatchDocumentSave,
  DispatchDocumentClose,
  DispatchFilesDeleted,
  DispatchFilesRenamed,
  DispatchFilesCreated,
  DispatchUriSchemeEvicted,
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
  WorkspaceBatchCompileOnDataOwner,
  BeginWorkspaceLoadSession,
  DrainDeferredReferences,
  QueryGraphData,
  QueryDebuggerMetadata,
  DataOwnerQuerySymbolByName,
  DataOwnerTags,
  LspRequestTags,
  ResourceLoaderTags,
  AllWorkerTags,
  WIRE_PROTOCOL_VERSION,
  INCOMPLETE_URI_SAMPLE_LIMIT,
  sampleIncompleteUris,
  WORKSPACE_INCOMPLETE_REASONS,
  type WorkspaceIncompleteReason,
  isAllowedTag,
} from './workerWireSchemas';

// Dedicated, platform-neutral compilation worker protocol.
export {
  CompilationDetailLevel,
  SerializedParserDiagnostic,
  SerializedCompilationSymbolTable,
  CompilationMetrics,
  CompileApexFileSuccess,
  CompileApexFileFailure,
  InitializeCompilationWorker,
  CompileApexFile,
  CompilationWorkerRequests,
} from './compilationWorkerWireSchemas';
export type { CompilationWorkerRequest } from './compilationWorkerWireSchemas';
export type {
  LSPRequestType,
  AssistanceRequestPayload,
  AssistanceResponsePayload,
  WorkerInitSuccess,
  PingWorkerSuccess,
  QuerySymbolSubsetSuccess,
  AwaitSymbolReadinessSuccess,
  UpdateSymbolSubsetSuccess,
  InstallSObjectArtifactsSuccess,
  WorkerAssistanceSuccess,
  WorkspaceBatchIngestSuccess,
  ResourceLoaderGetSymbolTableSuccess,
  DataOwnerTag,
  LspRequestTag,
  ResourceLoaderTag,
  WorkerTag,
  DataOwnerRequest,
  LspRequestMessage,
  ResourceLoaderRequest,
  WorkerLogMessage,
  WorkerLogLevel,
} from './workerWireSchemas';

// Profiling param/result types for apex/profiling/* methods (3.1 typed surface)
// Structurally mirror the inline shapes in LCSAdapter + ProfilingService without
// importing them (shared stays adapter-free).

/**
 * Parameters for `apex/profiling/start` request.
 */
export interface ProfilingStartParams {
  readonly type?: 'cpu' | 'heap' | 'both';
}

/**
 * Result for `apex/profiling/start` request.
 */
export interface ProfilingStartResult {
  readonly success: boolean;
  readonly message: string;
  readonly type?: 'cpu' | 'heap' | 'both';
}

/**
 * Parameters for `apex/profiling/stop` request.
 */
export interface ProfilingStopParams {
  readonly tag?: string;
}

/**
 * Result for `apex/profiling/stop` request.
 */
export interface ProfilingStopResult {
  readonly success: boolean;
  readonly message: string;
  readonly files?: readonly string[];
}

/**
 * Parameters for `apex/profiling/status` request.
 */
export type ProfilingStatusParams = Record<string, never>;

/**
 * Result for `apex/profiling/status` request.
 */
export interface ProfilingStatusResult {
  readonly isProfiling: boolean;
  readonly type: 'idle' | 'cpu' | 'heap' | 'both';
  readonly available: boolean;
}

/**
 * Parameters for `apex/workspaceLoadFailed` notification (client→server).
 * Same shape as WorkspaceLoadCompleteParams — aliased for semantic clarity.
 */
export type WorkspaceLoadFailedParams = WorkspaceLoadCompleteParams;

/**
 * Parameters for `apex/queueStateChanged` notification (server→client).
 */
export interface QueueStateChangedParams {
  readonly metrics: Record<string, unknown>;
  readonly metadata: { readonly timestamp: number };
}

/**
 * Parameters for `apex/workspaceIngestionComplete` notification (server→client).
 * Empty object — no payload.
 */
export type WorkspaceIngestionCompleteParams = Record<string, never>;

/**
 * Server-owned semantic lifecycle stage for an open Apex document.
 *
 * `parser-current` deliberately does not imply that semantic prerequisites
 * have completed. Clients must render it independently of workspace readiness.
 */
export type DocumentSemanticLifecycleStage =
  | 'compiling'
  | 'parser-current'
  | 'semantic-pending'
  | 'semantically-current'
  | 'blocked'
  | 'stale';

/** Parser-owned prerequisites that can prevent complete semantic analysis. */
export type DocumentSemanticPrerequisite =
  | 'symbol-table'
  | 'symbol-enrichment'
  | 'cross-file-resolution'
  | 'artifact-loading'
  | 'workspace-loading';

/** Parameters for `apex/documentSemanticState` (server → client). */
export interface DocumentSemanticStateParams {
  readonly uri: string;
  readonly documentVersion: number;
  readonly lifecycleStage: DocumentSemanticLifecycleStage;
  readonly detailLevel: 'public-api' | 'protected' | 'private' | 'full';
  readonly currentness: 'current' | 'stale';
  readonly unresolvedPrerequisites: readonly DocumentSemanticPrerequisite[];
}

// QueueState/GraphData protocol types — shared contract for apex/queueState
// and apex/graphData custom LSP requests. Structurally model the canonical
// apex-parser-ast runtime shapes without importing them (shared stays
// parser-ast-free). Type-only.
export type {
  WorkerTopologyShape,
  SchedulerMetricsShape,
  RangeShape,
  SymbolLocationShape,
  SymbolModifiersShape,
  GraphNodeAnnotationShape,
  GraphNodeShape,
  GraphEdgeShape,
  GraphDataShape,
  FileGraphDataShape,
  TypeGraphDataShape,
  DiagnosticGraphCorrelationShape,
  QueueStateParams,
  QueueStateResult,
  GraphDataParams,
  GraphDataResult,
} from './queueStateGraphData';
