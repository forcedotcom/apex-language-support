/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

/**
 * Schema-preserving Effect RPC definitions for every coordinator-to-worker
 * request. Each definition reuses the existing tagged request payload and its
 * declared success and failure schemas; no worker message is widened to unknown.
 */

import { Rpc, RpcGroup } from 'effect/rpc';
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
  InitializeCompilationWorker,
  CompileApexFile,
} from '@salesforce/apex-lsp-shared';

export const WorkerInitRpc = Rpc.make('WorkerInit', {
  payload: WorkerInit,
  success: WorkerInit.success,
  error: WorkerInit.failure,
});

export const PingWorkerRpc = Rpc.make('PingWorker', {
  payload: PingWorker,
  success: PingWorker.success,
  error: PingWorker.failure,
});

export const DispatchFilesDeletedRpc = Rpc.make('DispatchFilesDeleted', {
  payload: DispatchFilesDeleted,
  success: DispatchFilesDeleted.success,
  error: DispatchFilesDeleted.failure,
});

export const DispatchFilesRenamedRpc = Rpc.make('DispatchFilesRenamed', {
  payload: DispatchFilesRenamed,
  success: DispatchFilesRenamed.success,
  error: DispatchFilesRenamed.failure,
});

export const DispatchFilesCreatedRpc = Rpc.make('DispatchFilesCreated', {
  payload: DispatchFilesCreated,
  success: DispatchFilesCreated.success,
  error: DispatchFilesCreated.failure,
});

export const DispatchUriSchemeEvictedRpc = Rpc.make(
  'DispatchUriSchemeEvicted',
  {
    payload: DispatchUriSchemeEvicted,
    success: DispatchUriSchemeEvicted.success,
    error: DispatchUriSchemeEvicted.failure,
  },
);

export const EvictFilesRpc = Rpc.make('EvictFiles', {
  payload: EvictFiles,
  success: EvictFiles.success,
  error: EvictFiles.failure,
});

export const WorkerRemoteStdlibWarmupRpc = Rpc.make(
  'WorkerRemoteStdlibWarmup',
  {
    payload: WorkerRemoteStdlibWarmup,
    success: WorkerRemoteStdlibWarmup.success,
    error: WorkerRemoteStdlibWarmup.failure,
  },
);

export const DataOwnerPreloadStandardNamespacesRpc = Rpc.make(
  'DataOwnerPreloadStandardNamespaces',
  {
    payload: DataOwnerPreloadStandardNamespaces,
    success: DataOwnerPreloadStandardNamespaces.success,
    error: DataOwnerPreloadStandardNamespaces.failure,
  },
);

export const QuerySymbolSubsetRpc = Rpc.make('QuerySymbolSubset', {
  payload: QuerySymbolSubset,
  success: QuerySymbolSubset.success,
  error: QuerySymbolSubset.failure,
});

export const AwaitSymbolReadinessRpc = Rpc.make('AwaitSymbolReadiness', {
  payload: AwaitSymbolReadiness,
  success: AwaitSymbolReadiness.success,
  error: AwaitSymbolReadiness.failure,
});

export const UpdateSymbolSubsetRpc = Rpc.make('UpdateSymbolSubset', {
  payload: UpdateSymbolSubset,
  success: UpdateSymbolSubset.success,
  error: UpdateSymbolSubset.failure,
});

export const InstallSObjectArtifactsRpc = Rpc.make('InstallSObjectArtifacts', {
  payload: InstallSObjectArtifacts,
  success: InstallSObjectArtifacts.success,
  error: InstallSObjectArtifacts.failure,
});

export const ResolveDepUrisRpc = Rpc.make('ResolveDepUris', {
  payload: ResolveDepUris,
  success: ResolveDepUris.success,
  error: ResolveDepUris.failure,
});

export const ResolveDependentUrisRpc = Rpc.make('ResolveDependentUris', {
  payload: ResolveDependentUris,
  success: ResolveDependentUris.success,
  error: ResolveDependentUris.failure,
});

export const WorkspaceBatchIngestRpc = Rpc.make('WorkspaceBatchIngest', {
  payload: WorkspaceBatchIngest,
  success: WorkspaceBatchIngest.success,
  error: WorkspaceBatchIngest.failure,
});

export const WorkspaceBatchCompileOnDataOwnerRpc = Rpc.make(
  'WorkspaceBatchCompileOnDataOwner',
  {
    payload: WorkspaceBatchCompileOnDataOwner,
    success: WorkspaceBatchCompileOnDataOwner.success,
    error: WorkspaceBatchCompileOnDataOwner.failure,
  },
);

export const BeginWorkspaceLoadSessionRpc = Rpc.make(
  'BeginWorkspaceLoadSession',
  {
    payload: BeginWorkspaceLoadSession,
    success: BeginWorkspaceLoadSession.success,
    error: BeginWorkspaceLoadSession.failure,
  },
);

export const DrainDeferredReferencesRpc = Rpc.make('DrainDeferredReferences', {
  payload: DrainDeferredReferences,
  success: DrainDeferredReferences.success,
  error: DrainDeferredReferences.failure,
});

export const QueryGraphDataRpc = Rpc.make('QueryGraphData', {
  payload: QueryGraphData,
  success: QueryGraphData.success,
  error: QueryGraphData.failure,
});

export const QueryDebuggerMetadataRpc = Rpc.make('QueryDebuggerMetadata', {
  payload: QueryDebuggerMetadata,
  success: QueryDebuggerMetadata.success,
  error: QueryDebuggerMetadata.failure,
});

export const DataOwnerQuerySymbolByNameRpc = Rpc.make(
  'DataOwnerQuerySymbolByName',
  {
    payload: DataOwnerQuerySymbolByName,
    success: DataOwnerQuerySymbolByName.success,
    error: DataOwnerQuerySymbolByName.failure,
  },
);

export const CheckMemberConflictsRpc = Rpc.make('CheckMemberConflicts', {
  payload: CheckMemberConflicts,
  success: CheckMemberConflicts.success,
  error: CheckMemberConflicts.failure,
});

export const FindOccurrenceCandidatesRpc = Rpc.make(
  'FindOccurrenceCandidates',
  {
    payload: FindOccurrenceCandidates,
    success: FindOccurrenceCandidates.success,
    error: FindOccurrenceCandidates.failure,
  },
);

export const FindReferenceOccurrencesRpc = Rpc.make(
  'FindReferenceOccurrences',
  {
    payload: FindReferenceOccurrences,
    success: FindReferenceOccurrences.success,
    error: FindReferenceOccurrences.failure,
  },
);

export const ResolveMethodRenameFamilyRpc = Rpc.make(
  'ResolveMethodRenameFamily',
  {
    payload: ResolveMethodRenameFamily,
    success: ResolveMethodRenameFamily.success,
    error: ResolveMethodRenameFamily.failure,
  },
);

export const CompileDocumentRpc = Rpc.make('CompileDocument', {
  payload: CompileDocument,
  success: CompileDocument.success,
  error: CompileDocument.failure,
});

export const ResourceLoaderGetSymbolTableRpc = Rpc.make(
  'ResourceLoaderGetSymbolTable',
  {
    payload: ResourceLoaderGetSymbolTable,
    success: ResourceLoaderGetSymbolTable.success,
    error: ResourceLoaderGetSymbolTable.failure,
  },
);

export const ResourceLoaderGetSymbolTablesRpc = Rpc.make(
  'ResourceLoaderGetSymbolTables',
  {
    payload: ResourceLoaderGetSymbolTables,
    success: ResourceLoaderGetSymbolTables.success,
    error: ResourceLoaderGetSymbolTables.failure,
  },
);

export const ResourceLoaderGetFileRpc = Rpc.make('ResourceLoaderGetFile', {
  payload: ResourceLoaderGetFile,
  success: ResourceLoaderGetFile.success,
  error: ResourceLoaderGetFile.failure,
});

export const ResourceLoaderResolveClassRpc = Rpc.make(
  'ResourceLoaderResolveClass',
  {
    payload: ResourceLoaderResolveClass,
    success: ResourceLoaderResolveClass.success,
    error: ResourceLoaderResolveClass.failure,
  },
);

export const ResourceLoaderGetStandardNamespacesRpc = Rpc.make(
  'ResourceLoaderGetStandardNamespaces',
  {
    payload: ResourceLoaderGetStandardNamespaces,
    success: ResourceLoaderGetStandardNamespaces.success,
    error: ResourceLoaderGetStandardNamespaces.failure,
  },
);

export const DispatchDocumentOpenRpc = Rpc.make('DispatchDocumentOpen', {
  payload: DispatchDocumentOpen,
  success: DispatchDocumentOpen.success,
  error: DispatchDocumentOpen.failure,
});

export const DispatchDocumentChangeRpc = Rpc.make('DispatchDocumentChange', {
  payload: DispatchDocumentChange,
  success: DispatchDocumentChange.success,
  error: DispatchDocumentChange.failure,
});

export const DispatchDocumentSaveRpc = Rpc.make('DispatchDocumentSave', {
  payload: DispatchDocumentSave,
  success: DispatchDocumentSave.success,
  error: DispatchDocumentSave.failure,
});

export const DispatchDocumentCloseRpc = Rpc.make('DispatchDocumentClose', {
  payload: DispatchDocumentClose,
  success: DispatchDocumentClose.success,
  error: DispatchDocumentClose.failure,
});

export const DispatchHoverRpc = Rpc.make('DispatchHover', {
  payload: DispatchHover,
  success: DispatchHover.success,
  error: DispatchHover.failure,
});

export const DispatchDefinitionRpc = Rpc.make('DispatchDefinition', {
  payload: DispatchDefinition,
  success: DispatchDefinition.success,
  error: DispatchDefinition.failure,
});

export const DispatchCompletionRpc = Rpc.make('DispatchCompletion', {
  payload: DispatchCompletion,
  success: DispatchCompletion.success,
  error: DispatchCompletion.failure,
});

export const DispatchSignatureHelpRpc = Rpc.make('DispatchSignatureHelp', {
  payload: DispatchSignatureHelp,
  success: DispatchSignatureHelp.success,
  error: DispatchSignatureHelp.failure,
});

export const DispatchCodeActionRpc = Rpc.make('DispatchCodeAction', {
  payload: DispatchCodeAction,
  success: DispatchCodeAction.success,
  error: DispatchCodeAction.failure,
});

export const DispatchReferencesRpc = Rpc.make('DispatchReferences', {
  payload: DispatchReferences,
  success: DispatchReferences.success,
  error: DispatchReferences.failure,
});

export const DispatchRenameRpc = Rpc.make('DispatchRename', {
  payload: DispatchRename,
  success: DispatchRename.success,
  error: DispatchRename.failure,
});

export const DispatchPrepareRenameRpc = Rpc.make('DispatchPrepareRename', {
  payload: DispatchPrepareRename,
  success: DispatchPrepareRename.success,
  error: DispatchPrepareRename.failure,
});

export const DispatchImplementationRpc = Rpc.make('DispatchImplementation', {
  payload: DispatchImplementation,
  success: DispatchImplementation.success,
  error: DispatchImplementation.failure,
});

export const DispatchDocumentSymbolRpc = Rpc.make('DispatchDocumentSymbol', {
  payload: DispatchDocumentSymbol,
  success: DispatchDocumentSymbol.success,
  error: DispatchDocumentSymbol.failure,
});

export const DispatchSemanticTokensRpc = Rpc.make('DispatchSemanticTokens', {
  payload: DispatchSemanticTokens,
  success: DispatchSemanticTokens.success,
  error: DispatchSemanticTokens.failure,
});

export const DispatchFoldingRangeRpc = Rpc.make('DispatchFoldingRange', {
  payload: DispatchFoldingRange,
  success: DispatchFoldingRange.success,
  error: DispatchFoldingRange.failure,
});

export const DispatchCodeLensRpc = Rpc.make('DispatchCodeLens', {
  payload: DispatchCodeLens,
  success: DispatchCodeLens.success,
  error: DispatchCodeLens.failure,
});

export const DispatchDiagnosticRpc = Rpc.make('DispatchDiagnostic', {
  payload: DispatchDiagnostic,
  success: DispatchDiagnostic.success,
  error: DispatchDiagnostic.failure,
});

export const DispatchCrossFileEnrichmentRpc = Rpc.make(
  'DispatchCrossFileEnrichment',
  {
    payload: DispatchCrossFileEnrichment,
    success: DispatchCrossFileEnrichment.success,
    error: DispatchCrossFileEnrichment.failure,
  },
);

export const DispatchGenericLspRequestRpc = Rpc.make(
  'DispatchGenericLspRequest',
  {
    payload: DispatchGenericLspRequest,
    success: DispatchGenericLspRequest.success,
    error: DispatchGenericLspRequest.failure,
  },
);

export const InitializeCompilationWorkerRpc = Rpc.make(
  'InitializeCompilationWorker',
  {
    payload: InitializeCompilationWorker,
    success: InitializeCompilationWorker.success,
    error: InitializeCompilationWorker.failure,
  },
);

export const CompileApexFileRpc = Rpc.make('CompileApexFile', {
  payload: CompileApexFile,
  success: CompileApexFile.success,
  error: CompileApexFile.failure,
});

/** RPC surface owned exclusively by the read-only stdlib worker. */
export const ResourceLoaderWorkerRpcGroup = RpcGroup.make(
  WorkerRemoteStdlibWarmupRpc,
  ResourceLoaderGetSymbolTableRpc,
  ResourceLoaderGetSymbolTablesRpc,
  ResourceLoaderGetFileRpc,
  ResourceLoaderResolveClassRpc,
  ResourceLoaderGetStandardNamespacesRpc,
);

/** RPC surface owned by the authoritative workspace symbol-graph worker. */
export const DataOwnerWorkerRpcGroup = RpcGroup.make(
  WorkerRemoteStdlibWarmupRpc,
  DataOwnerPreloadStandardNamespacesRpc,
  QuerySymbolSubsetRpc,
  AwaitSymbolReadinessRpc,
  UpdateSymbolSubsetRpc,
  InstallSObjectArtifactsRpc,
  ResolveDepUrisRpc,
  ResolveDependentUrisRpc,
  WorkspaceBatchIngestRpc,
  WorkspaceBatchCompileOnDataOwnerRpc,
  BeginWorkspaceLoadSessionRpc,
  DrainDeferredReferencesRpc,
  QueryGraphDataRpc,
  QueryDebuggerMetadataRpc,
  DataOwnerQuerySymbolByNameRpc,
  CheckMemberConflictsRpc,
  FindOccurrenceCandidatesRpc,
  FindReferenceOccurrencesRpc,
  ResolveMethodRenameFamilyRpc,
  CompileDocumentRpc,
  DispatchDocumentOpenRpc,
  DispatchDocumentChangeRpc,
  DispatchDocumentSaveRpc,
  DispatchDocumentCloseRpc,
  DispatchFilesDeletedRpc,
  DispatchFilesRenamedRpc,
  DispatchFilesCreatedRpc,
  DispatchUriSchemeEvictedRpc,
);

/** RPC surface for stateless LSP request-pool workers. */
export const RequestPoolWorkerRpcGroup = RpcGroup.make(
  PingWorkerRpc,
  WorkerRemoteStdlibWarmupRpc,
  DispatchHoverRpc,
  DispatchDefinitionRpc,
  DispatchCompletionRpc,
  DispatchSignatureHelpRpc,
  DispatchCodeActionRpc,
  DispatchReferencesRpc,
  DispatchRenameRpc,
  DispatchPrepareRenameRpc,
  DispatchImplementationRpc,
  DispatchDocumentSymbolRpc,
  DispatchSemanticTokensRpc,
  DispatchFoldingRangeRpc,
  DispatchCodeLensRpc,
  DispatchDiagnosticRpc,
  DispatchCrossFileEnrichmentRpc,
  DispatchGenericLspRequestRpc,
  EvictFilesRpc,
);

export const WorkerRpcGroup = RpcGroup.make(
  WorkerInitRpc,
  PingWorkerRpc,
  WorkerRemoteStdlibWarmupRpc,
  DataOwnerPreloadStandardNamespacesRpc,
  QuerySymbolSubsetRpc,
  AwaitSymbolReadinessRpc,
  UpdateSymbolSubsetRpc,
  InstallSObjectArtifactsRpc,
  ResolveDepUrisRpc,
  ResolveDependentUrisRpc,
  WorkspaceBatchIngestRpc,
  WorkspaceBatchCompileOnDataOwnerRpc,
  BeginWorkspaceLoadSessionRpc,
  DrainDeferredReferencesRpc,
  QueryGraphDataRpc,
  QueryDebuggerMetadataRpc,
  DataOwnerQuerySymbolByNameRpc,
  CheckMemberConflictsRpc,
  FindOccurrenceCandidatesRpc,
  FindReferenceOccurrencesRpc,
  ResolveMethodRenameFamilyRpc,
  CompileDocumentRpc,
  ResourceLoaderGetSymbolTableRpc,
  ResourceLoaderGetSymbolTablesRpc,
  ResourceLoaderGetFileRpc,
  ResourceLoaderResolveClassRpc,
  ResourceLoaderGetStandardNamespacesRpc,
  DispatchDocumentOpenRpc,
  DispatchDocumentChangeRpc,
  DispatchDocumentSaveRpc,
  DispatchDocumentCloseRpc,
  DispatchFilesDeletedRpc,
  DispatchFilesRenamedRpc,
  DispatchFilesCreatedRpc,
  DispatchUriSchemeEvictedRpc,
  DispatchHoverRpc,
  DispatchDefinitionRpc,
  DispatchCompletionRpc,
  DispatchSignatureHelpRpc,
  DispatchCodeActionRpc,
  DispatchReferencesRpc,
  DispatchRenameRpc,
  DispatchPrepareRenameRpc,
  DispatchImplementationRpc,
  DispatchDocumentSymbolRpc,
  DispatchSemanticTokensRpc,
  DispatchFoldingRangeRpc,
  DispatchCodeLensRpc,
  DispatchDiagnosticRpc,
  DispatchCrossFileEnrichmentRpc,
  DispatchGenericLspRequestRpc,
  EvictFilesRpc,
  InitializeCompilationWorkerRpc,
  CompileApexFileRpc,
);
