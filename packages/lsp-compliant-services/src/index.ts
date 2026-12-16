/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import {
  TextDocumentChangeEvent,
  CreateFilesParams,
  DeleteFilesParams,
  RenameFilesParams,
  Connection,
} from 'vscode-languageserver';
import { TextDocument } from 'vscode-languageserver-textdocument';

import { ApexSettingsManager, getLogger } from '@salesforce/apex-lsp-shared';
import { HandlerFactory } from './factories/HandlerFactory';
import { dispatchProcessOnResolve } from './handlers/ApexLibResolveHandler';
import { ISymbolManager } from '@salesforce/apex-lsp-parser-ast';
import { LSPQueueManager, LSPQueueManagerDependencies } from './queue';
import { ServiceFactory } from './factories/ServiceFactory';
import { DEFAULT_SERVICE_CONFIG } from './config/ServiceConfiguration';
import { ApexStorageManager } from './storage/ApexStorageManager';
import { DocumentChangeBatcher } from './services/DocumentChangeBatcher';
import {
  DocumentLifecycleState,
  isWorkspaceFileOperationUri,
  uriIsWithin,
  withDocumentSessionEpoch,
} from './services/DocumentLifecycleState';
import { DocumentDeleteProcessingService } from './services/DocumentDeleteProcessingService';
import { getDiagnosticRefreshService } from './services/DiagnosticRefreshService';
import { Effect } from 'effect';

// Export storage interfaces and classes
export * from './storage/ApexStorageBase';
export * from './storage/ApexStorage';
export * from './storage/ApexStorageManager';

// Export document symbol provider
export * from './documentSymbol/ApexDocumentSymbolProvider';

// Export folding range provider
export * from './foldingRange/ApexFoldingRangeProvider';

// Export semantic-token contracts and encoding utilities.
export * from './types/semanticTokens';
export * from './utils/semanticTokenLegend';
export * from './utils/semanticTokenEncoder';
export * from './utils/semanticTokenMapper';
export * from './services/SemanticTokensProcessingService';

// Export LSP handlers
export * from './handlers/DidOpenDocumentHandler';
export * from './handlers/DidChangeDocumentHandler';
export * from './handlers/DidSaveDocumentHandler';
export * from './handlers/DidCloseDocumentHandler';
export * from './handlers/DidDeleteDocumentHandler';
export * from './handlers/ApexLibResolveHandler';
export * from './handlers/LogNotificationHandler';
export * from './handlers/QueueStateHandler';
export * from './handlers/GraphDataHandler';
export * from './handlers/WorkspaceSymbolHandler';

// Export services
export * from './services/DocumentProcessingService';
// DocumentOpenBatcher exports are handled via DocumentProcessingService
// to avoid duplicate exports
export * from './services/DocumentLoadProcessingService';
export * from './services/DocumentSaveProcessingService';
export * from './services/DocumentChangeBatcher';
export * from './services/DocumentLifecycleState';
export * from './services/FileLifecycleService';
export * from './services/DocumentStateCache';
export * from './services/DocumentCloseProcessingService';
export * from './services/DocumentDeleteProcessingService';
export * from './services/DocumentSymbolProcessingService';
export * from './services/DefinitionProcessingService';
export * from './services/DiagnosticProcessingService';
export * from './services/HoverProcessingService';
export * from './services/BackgroundProcessingInitializationService';
export * from './services/CompletionProcessingService';
export * from './services/strategies';
export * from './services/WorkspaceSymbolProcessingService';
export * from './services/WorkspaceLoadCoordinator';
export {
  createWorkerAssistancePort,
  type WorkerAssistancePort,
  type FindOccurrenceCandidatesResult,
  type FindReferenceOccurrencesParams,
  type FindReferenceOccurrencesResult,
  type CheckMemberConflictsParams,
  type CheckMemberConflictsResult,
  type ResolveMethodRenameFamilyParams,
  type ResolveMethodRenameFamilyResult,
} from './services/assistance/WorkerAssistancePort';
export {
  referenceIdentity,
  exactCursorReference,
  resolveCursorSymbol,
  declaringFileForCursorSymbol,
  targetSymbolForCursor,
  declarationLocationForCursor,
  fieldDeclarationRangeFromParse,
  fieldRenameDeclarationDecision,
  methodDeclarationRangeFromParse,
  type SymbolManagerHost,
  type OccurrenceRange,
  type CursorOccurrence,
} from './services/cursor/cursorResolution';
export {
  resolveMissingNamesViaDataOwner as resolveMissingNamesViaAssistance,
  hasCompleteLocalSymbolTable,
  hasCompleteLocalSObjectTable,
  recompileCursorFileAtFullDetail,
  loadReferencedTypesForFile as loadReferencedTypesViaAssistance,
} from './services/cursor/crossFileResolution';
export { fullDetailCursorBySymbolManager } from './services/cursor/fullDetailCursorCache';
export {
  ReferencesProcessingService,
  type IReferencesProcessor,
} from './services/ReferencesProcessingService';
export {
  resolveOccurrencesForCursor,
  resolveOccurrencesForCursorEffect,
  classifyReferencesOutcome,
  type CursorOccurrenceResolution,
} from './services/references/occurrenceResolution';
export {
  extractWorkspaceEditCapabilities,
  supportsRenameFile,
  selectTypeRenameStrategy,
  type WorkspaceEditCapabilities,
  type TypeRenameStrategy,
} from './services/rename/renameFileCapability';
export { RenameAssistService } from './services/dataOwner/RenameAssistService';
export { OccurrenceCandidateService } from './services/dataOwner/OccurrenceCandidateService';
export {
  ReferenceOccurrenceService,
  type ReferenceOccurrenceScan,
  type ReferenceReadiness,
} from './services/dataOwner/ReferenceOccurrenceService';
export type {
  PositionReq,
  RefsReq,
  RenameReq,
} from './services/cursor/requestTypes';
export * from './services/DiagnosticRefreshService';
export * from './services/MissingArtifactResolutionService';
export * from './services/SObjectEnrichmentService';
export * from './services/IndexingObserver';
export * from './services/SymbolManagerExtensions';
export * from './services/CodeLensProcessingService';
export * from './services/QueueStateProcessingService';
// Explicit named re-export (not `export *`): consumers import these symbols
// through dynamic `import('@salesforce/apex-lsp-compliant-services')` in the
// worker, and an explicit binding resolves reliably under incremental
// `tsc --build` where a star re-export can be dropped from the namespace type.
export {
  GraphDataProcessingService,
  type GraphDataParams,
  type GraphDataResponse,
  type IGraphDataProcessor,
} from './services/GraphDataProcessingService';
export * from './services/DiagnosticGraphCorrelationService';
export * from './services/DiagnosticAnalysisService';
export * from './services/LspRequestPrerequisiteMapping';
export {
  getLspRequestPolicy,
  type LspRequestPolicy,
  type EnrichmentRequirement,
} from './config/lspRequestPolicy';
export * from './services/LspRequestPreparationPolicy';
export * from './services/PrerequisiteRequirements';

// Export diagnostic graph types
export * from './types/diagnosticGraph';
export * from './services/DebuggerMetadataService';

// Export factories
export * from './factories/HandlerFactory';

// Export storage interfaces and types
export * from './storage/ApexStorageInterface';

// Settings and capabilities management are now exported from @salesforce/apex-lsp-shared

// Export ApexLib
export * from './apexlib';

// Export LSP queue system
export * from './queue';

// Export registry components
export * from './registry';

// Export new folding range processing service (queue-compatible)
export * from './services/FoldingRangeProcessingService';

// Type-only re-exports of worker topology interfaces (W-22201098).
// These are dead code today; concrete adapters live in apex-ls and
// land in a later story. Re-exported here so consumers depend on the
// abstract interfaces, not the platform-specific implementations.
export type {
  WorkerTransport,
  WorkerPoolTransport,
  WorkerTopologyTransport,
  WorkerHandle,
  PoolHandle,
} from './workers/WorkerTransport';
export {
  TransportSpawnError,
  TransportSendError,
} from './workers/WorkerTransport';
export type {
  WorkerDispatchStrategy,
  WorkerTopologyStatus,
} from './queue/WorkerDispatchStrategy';
export type {
  LSPDispatchRequest,
  LSPDispatchParams,
  LSPDispatchResult,
  WorkerDispatchArgs,
  WorkerDispatchResult,
  WorkerDispatchType,
} from './queue/LSPDispatchContract';

/**
 * Initialize LSPQueueManager with required dependencies
 * This should be called during server initialization
 */
export function initializeLSPQueueManager(
  symbolManager: ISymbolManager,
  connection?: Connection,
): LSPQueueManager {
  const logger = getLogger();
  const serviceFactory = new ServiceFactory({
    logger,
    symbolManager,
    storageManager: ApexStorageManager.getInstance(),
    settingsManager: ApexSettingsManager.getInstance(),
    connection,
  });

  const dependencies: LSPQueueManagerDependencies = {
    serviceFactory,
    serviceConfig: DEFAULT_SERVICE_CONFIG,
    storageManager: ApexStorageManager.getInstance(),
    settingsManager: ApexSettingsManager.getInstance(),
  };

  return LSPQueueManager.getInstance(dependencies);
}

/**
 * Dispatch function for document open events (LSP notification - fire-and-forget)
 * Routes through LSPQueueManager for throttled processing during workspace load
 * @param event The document open event
 */
export const dispatchProcessOnOpenDocument = (
  event: TextDocumentChangeEvent<TextDocument>,
): Promise<void> => {
  const queueManager = LSPQueueManager.getInstance();
  // An open is a positive "this file exists" signal: re-admit a URI a prior
  // delete tombstoned (W-23631139). Receipt order is the client's order.
  DocumentLifecycleState.getInstance().admit(event.document.uri);
  // Error handling is done internally in submitDocumentOpenNotification.
  // Stamp the session epoch at receipt: the queue runs documentClose ahead of
  // documentOpen, so an open whose session closed before it ran is dropped by
  // the data owner (see DocumentLifecycleState).
  return queueManager.submitDocumentOpenNotification(
    withDocumentSessionEpoch(event),
  );
};

// Singleton DocumentChangeBatcher – created lazily on first didChange event.
// Debounces per-URI so rapid typing collapses to a single parse of the latest version.
let changeBatcher: DocumentChangeBatcher | null = null;

/**
 * Dispatch function for document change events (LSP notification - fire-and-forget)
 * Routes through DocumentChangeBatcher for per-URI debounce, then submits a
 * documentChange notification to the queue manager. When the worker topology is
 * active the queue dispatches the change to the data-owner -> compilation worker
 * (recompiling the file's current content and writing its symbols back to the
 * single-writer graph); when workers are disabled it falls back to the local
 * document-processing handler. This keeps the data-owner graph current as a file
 * is edited — without it, edits to an already-open file (e.g. adding
 * `implements MyInterface` to a freshly-created class) only updated the
 * coordinator's local symbol manager, so request-pool features that read the
 * data-owner graph (go-to-implementation, references) never saw the new edges.
 *
 * The document is stored in ApexStorage immediately so that LSP requests
 * (documentSymbol, hover, etc.) that arrive before the debounce timer fires
 * can still find the latest document content.
 *
 * The LS negotiates full-text sync (TextDocumentSyncKind.Full), so each change
 * event carries the entire updated document; event.document.getText() is the
 * authoritative current content used to build the compile message.
 * @param event The document change event
 */
export const dispatchProcessOnChangeDocument = (
  receivedEvent: TextDocumentChangeEvent<TextDocument>,
): Promise<void> => {
  // Stamp the session epoch at RECEIPT time (W-23631139): the change is
  // debounced and then queued behind higher-priority work, so it may run after
  // a didClose for the same URI. The data owner drops a change whose epoch
  // predates a close it has applied, so it cannot resurrect the closed URI.
  const event = withDocumentSessionEpoch(receivedEvent);
  // The file was deleted (and not re-admitted by a create/open/save): its
  // buffer is no longer workspace content, so don't feed it back in.
  if (DocumentLifecycleState.getInstance().isDeleted(event.document.uri)) {
    return Promise.resolve();
  }
  // Store the document immediately so it is available for LSP requests
  // that arrive before the debounce timer fires.
  try {
    const storage = ApexStorageManager.getInstance().getStorage();
    // setDocument is sync or returns a promise we can ignore (fire-and-forget)
    void storage.setDocument(event.document.uri, event.document);
  } catch {
    // Storage may not be initialised yet during early startup — the batcher
    // pipeline will store the document when it fires.
  }

  if (!changeBatcher) {
    const logger = getLogger();
    changeBatcher = new DocumentChangeBatcher(logger, (ev) =>
      // Per-URI debounce has collapsed rapid typing to the latest version;
      // submit that version to the queue so the data-owner recompiles it
      // (or the local handler does, when workers are disabled).
      LSPQueueManager.getInstance().submitDocumentChangeNotification(ev),
    );
  }
  // Keep the enclosing notification span open until the retained version has
  // passed through the queue and worker topology. Superseded versions settle
  // when the batcher replaces them.
  return changeBatcher.enqueue(event);
};

/**
 * Dispatch function for document close events (LSP notification - fire-and-forget)
 * @param event The document close event
 */
export const dispatchProcessOnCloseDocument = (
  event: TextDocumentChangeEvent<TextDocument>,
): Promise<void> => {
  const uri = event.document.uri;
  // End the editor session (W-23631139): bump the URI's session epoch so any
  // open/change/save stamped before this close is rejected wherever it lands
  // later, and discard a still-debounced change outright.
  const sessionEpoch = DocumentLifecycleState.getInstance().markClosed(uri);
  changeBatcher?.cancel(uri);
  return LSPQueueManager.getInstance().submitDocumentCloseNotification({
    ...event,
    sessionEpoch,
  });
};

/**
 * Dispatch function for document save events (LSP notification - fire-and-forget)
 *
 * Submits a documentSave notification to the queue manager. When the worker
 * topology is active the queue dispatches the save to the data-owner ->
 * compilation worker so the file's saved content is recompiled into the
 * single-writer graph; when workers are disabled it falls back to the local
 * save handler. A save is the authoritative final content, so (unlike change)
 * it is submitted without debounce. The document is stored immediately so any
 * read racing the dispatch sees the saved content.
 * @param event The document save event
 */
export const dispatchProcessOnSaveDocument = (
  event: TextDocumentChangeEvent<TextDocument>,
): Promise<void> => {
  // A save writes the file to disk again: re-admit it (W-23631139).
  DocumentLifecycleState.getInstance().admit(event.document.uri);
  try {
    const storage = ApexStorageManager.getInstance().getStorage();
    void storage.setDocument(event.document.uri, event.document);
  } catch {
    // Storage may not be initialised yet during early startup.
  }
  // Stamp the session epoch at receipt (see dispatchProcessOnChangeDocument).
  return LSPQueueManager.getInstance().submitDocumentSaveNotification(
    withDocumentSessionEpoch(event),
  );
};

/**
 * Route a workspace file operation (W-23631139): to the data owner through the
 * worker dispatcher when the topology is up (the dispatcher then relays the
 * eviction to every request-pool worker), then ALWAYS to this process's own
 * state — the coordinator's document copies in worker mode, or the only
 * implementation when workers are disabled. Dispatched directly rather than
 * through the priority queue: a queued open/change/save for an affected URI
 * that runs later is refused by the tombstone / session-epoch guards.
 */
async function dispatchFileOperation(
  type: 'filesDeleted' | 'filesRenamed' | 'filesCreated' | 'uriSchemeEvicted',
  params:
    | DeleteFilesParams
    | RenameFilesParams
    | CreateFilesParams
    | Record<never, never>,
  applyLocally: () => Promise<unknown>,
): Promise<void> {
  const logger = getLogger();
  let dispatcher: ReturnType<LSPQueueManager['getWorkerDispatcher']> = null;
  try {
    dispatcher = LSPQueueManager.getInstance().getWorkerDispatcher();
  } catch {
    // Queue manager not initialised (early startup / tests): local only.
  }
  if (dispatcher?.isAvailable() && dispatcher.dispatchesToDataOwner?.(type)) {
    try {
      await dispatcher.dispatch(type as never, params as never);
    } catch (error) {
      logger.error(
        () =>
          `Worker dispatch of ${type} failed; applied locally only: ${error}`,
      );
    }
  }
  await applyLocally();
}

/**
 * Dependents of a deleted / renamed-away type now carry stale diagnostics.
 * Diagnostics are pull-model, so ask the client to re-pull (debounced; a
 * no-op unless diagnostics and client refresh support are enabled).
 */
function refreshDiagnosticsAfterFileOperation(): void {
  try {
    Effect.runFork(getDiagnosticRefreshService().signalWorkspaceFilesChanged());
  } catch (error) {
    getLogger().debug(
      () => `Diagnostic refresh after file operation failed: ${error}`,
    );
  }
}

/**
 * At receipt of a delete/rename: tombstone the removed URIs in this process
 * immediately (so a change received after this point is dropped) and discard
 * their debounced changes.
 */
function retireUrisAtReceipt(uris: readonly string[]): void {
  const lifecycle = DocumentLifecycleState.getInstance();
  for (const uri of uris) {
    if (isWorkspaceFileOperationUri(uri)) {
      lifecycle.markDeleted(uri);
    }
  }
  changeBatcher?.cancelWhere((pendingUri) =>
    uris.some((uri) => uriIsWithin(pendingUri, uri)),
  );
}

/**
 * Dispatch function for file delete events (workspace/didDeleteFiles).
 * Handles files and folders; see {@link dispatchFileOperation}.
 * @param event The file delete event
 * @returns Promise resolving to void
 */
export const dispatchProcessOnDeleteDocument = async (
  event: DeleteFilesParams,
): Promise<void> => {
  retireUrisAtReceipt(event.files.map((f) => f.uri));
  await dispatchFileOperation('filesDeleted', event, () => {
    const handler = HandlerFactory.createDidDeleteDocumentHandler();
    return handler.handleDocumentDelete(event);
  });
  refreshDiagnosticsAfterFileOperation();
};

/**
 * Dispatch function for file rename/move events (workspace/didRenameFiles).
 * Old URIs are evicted strictly before new URIs are admitted (case-only
 * renames). New-URI content is NOT moved server-side: the client supplies it
 * as a one-file workspace ingest (or a didOpen) — see DispatchFilesRenamed.
 */
export const dispatchProcessOnRenameFiles = async (
  event: RenameFilesParams,
): Promise<void> => {
  retireUrisAtReceipt(event.files.map((f) => f.oldUri));
  await dispatchFileOperation('filesRenamed', event, () =>
    new DocumentDeleteProcessingService(getLogger()).renameFiles(event.files),
  );
  refreshDiagnosticsAfterFileOperation();
};

/**
 * Dispatch function for file create events (workspace/didCreateFiles):
 * re-admits the URIs so a following workspace ingest of their content is
 * accepted. Stores nothing.
 */
export const dispatchProcessOnCreateFiles = async (
  event: CreateFilesParams,
): Promise<void> => {
  await dispatchFileOperation('filesCreated', event, async () =>
    new DocumentDeleteProcessingService(getLogger()).createFiles(
      event.files.map((f) => f.uri),
    ),
  );
};

/** Remove catalog artifacts accepted for the previous default org. */
export const dispatchUriSchemeEvicted = async (
  scheme: string,
): Promise<void> => {
  await dispatchFileOperation('uriSchemeEvicted', { scheme }, async () =>
    new DocumentDeleteProcessingService(getLogger()).evictUriScheme(scheme),
  );
  refreshDiagnosticsAfterFileOperation();
};

export { dispatchProcessOnResolve };

// Export dispatch functions from handlerUtil
export { dispatchProcessOnQueueState } from './utils/handlerUtil';

// Worker bootstrap (Step 11 worker topology)
export {
  bootstrapDataOwnerServices,
  bootstrapDataOwnerServicesEffect,
  bootstrapRequestServices,
  bootstrapRequestServicesEffect,
  type DataOwnerServices,
  type RequestServices,
} from './workers/WorkerBackendBootstrap';

/**
 * Dispatch graph data processing request
 * @param params The graph data parameters
 * @returns Graph data response
 */
export const dispatchProcessOnGraphData = async (params: any): Promise<any> => {
  const handler = HandlerFactory.createGraphDataHandler();
  return await handler.handleGraphData(params);
};
