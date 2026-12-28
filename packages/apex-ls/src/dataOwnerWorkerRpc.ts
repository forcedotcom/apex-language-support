/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

/** Typed RPC bindings for the authoritative data-owner worker role. */

import { Effect, Schema } from 'effect';
import {
  AwaitSymbolReadiness,
  BeginWorkspaceLoadSession,
  CheckMemberConflicts,
  CompileDocument,
  DataOwnerPreloadStandardNamespaces,
  DataOwnerQuerySymbolByName,
  DispatchDocumentChange,
  DispatchDocumentClose,
  DispatchDocumentOpen,
  DispatchDocumentSave,
  DispatchFilesCreated,
  DispatchUriSchemeEvicted,
  DispatchFilesDeleted,
  DispatchFilesRenamed,
  DrainDeferredReferences,
  FindOccurrenceCandidates,
  FindReferenceOccurrences,
  InstallSObjectArtifacts,
  QueryDebuggerMetadata,
  QueryGraphData,
  QuerySymbolSubset,
  ResolveDependentUris,
  ResolveDepUris,
  ResolveMethodRenameFamily,
  UpdateSymbolSubset,
  WorkerRemoteStdlibWarmup,
  WorkspaceBatchCompileOnDataOwner,
  WorkspaceBatchIngest,
} from '@salesforce/apex-lsp-shared';
import { DataOwnerWorkerRpcGroup } from './workerRpcContract';
import {
  dataOwnerWorkerHandlers,
  withWorkerRequestTracing,
} from './worker.platform.shared.ts';

/**
 * The retired serialized runner erased its response types. Validate its values
 * against the operation's existing wire schemas before Effect RPC serializes a
 * reply, retaining the schema boundary rather than widening it to unknown.
 */
export const DataOwnerWorkerRpcHandlers = DataOwnerWorkerRpcGroup.toLayer({
  WorkerRemoteStdlibWarmup: (request) =>
    dataOwnerWorkerHandlers.WorkerRemoteStdlibWarmup(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(WorkerRemoteStdlibWarmup.success)(
          result,
        ).pipe(Effect.orDie),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(WorkerRemoteStdlibWarmup.failure)(
          error,
        ).pipe(Effect.orDie, Effect.flatMap(Effect.fail)),
      ),
    ),
  DataOwnerPreloadStandardNamespaces: (request) =>
    dataOwnerWorkerHandlers.DataOwnerPreloadStandardNamespaces(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(DataOwnerPreloadStandardNamespaces.success)(
          result,
        ).pipe(Effect.orDie),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(DataOwnerPreloadStandardNamespaces.failure)(
          error,
        ).pipe(Effect.orDie, Effect.flatMap(Effect.fail)),
      ),
    ),
  QuerySymbolSubset: (request) =>
    dataOwnerWorkerHandlers.QuerySymbolSubset(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(QuerySymbolSubset.success)(result).pipe(
          Effect.orDie,
        ),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(QuerySymbolSubset.failure)(error).pipe(
          Effect.orDie,
          Effect.flatMap(Effect.fail),
        ),
      ),
    ),
  AwaitSymbolReadiness: (request) =>
    dataOwnerWorkerHandlers.AwaitSymbolReadiness(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(AwaitSymbolReadiness.success)(result).pipe(
          Effect.orDie,
        ),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(AwaitSymbolReadiness.failure)(error).pipe(
          Effect.orDie,
          Effect.flatMap(Effect.fail),
        ),
      ),
    ),
  UpdateSymbolSubset: (request) =>
    dataOwnerWorkerHandlers.UpdateSymbolSubset(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(UpdateSymbolSubset.success)(result).pipe(
          Effect.orDie,
        ),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(UpdateSymbolSubset.failure)(error).pipe(
          Effect.orDie,
          Effect.flatMap(Effect.fail),
        ),
      ),
    ),
  InstallSObjectArtifacts: (request) =>
    dataOwnerWorkerHandlers.InstallSObjectArtifacts(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(InstallSObjectArtifacts.success)(
          result,
        ).pipe(Effect.orDie),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(InstallSObjectArtifacts.failure)(error).pipe(
          Effect.orDie,
          Effect.flatMap(Effect.fail),
        ),
      ),
    ),
  ResolveDepUris: (request) =>
    dataOwnerWorkerHandlers.ResolveDepUris(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(ResolveDepUris.success)(result).pipe(
          Effect.orDie,
        ),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(ResolveDepUris.failure)(error).pipe(
          Effect.orDie,
          Effect.flatMap(Effect.fail),
        ),
      ),
    ),
  ResolveDependentUris: (request) =>
    dataOwnerWorkerHandlers.ResolveDependentUris(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(ResolveDependentUris.success)(result).pipe(
          Effect.orDie,
        ),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(ResolveDependentUris.failure)(error).pipe(
          Effect.orDie,
          Effect.flatMap(Effect.fail),
        ),
      ),
    ),
  WorkspaceBatchIngest: (request) =>
    dataOwnerWorkerHandlers.WorkspaceBatchIngest(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(WorkspaceBatchIngest.success)(result).pipe(
          Effect.orDie,
        ),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(WorkspaceBatchIngest.failure)(error).pipe(
          Effect.orDie,
          Effect.flatMap(Effect.fail),
        ),
      ),
    ),
  WorkspaceBatchCompileOnDataOwner: (request) =>
    dataOwnerWorkerHandlers.WorkspaceBatchCompileOnDataOwner(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(WorkspaceBatchCompileOnDataOwner.success)(
          result,
        ).pipe(Effect.orDie),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(WorkspaceBatchCompileOnDataOwner.failure)(
          error,
        ).pipe(Effect.orDie, Effect.flatMap(Effect.fail)),
      ),
    ),
  BeginWorkspaceLoadSession: (request) =>
    dataOwnerWorkerHandlers.BeginWorkspaceLoadSession(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(BeginWorkspaceLoadSession.success)(
          result,
        ).pipe(Effect.orDie),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(BeginWorkspaceLoadSession.failure)(
          error,
        ).pipe(Effect.orDie, Effect.flatMap(Effect.fail)),
      ),
    ),
  DrainDeferredReferences: (request) =>
    dataOwnerWorkerHandlers.DrainDeferredReferences(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(DrainDeferredReferences.success)(
          result,
        ).pipe(Effect.orDie),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(DrainDeferredReferences.failure)(error).pipe(
          Effect.orDie,
          Effect.flatMap(Effect.fail),
        ),
      ),
    ),
  QueryGraphData: (request) =>
    dataOwnerWorkerHandlers.QueryGraphData(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(QueryGraphData.success)(result).pipe(
          Effect.orDie,
        ),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(QueryGraphData.failure)(error).pipe(
          Effect.orDie,
          Effect.flatMap(Effect.fail),
        ),
      ),
    ),
  QueryDebuggerMetadata: (request) =>
    dataOwnerWorkerHandlers.QueryDebuggerMetadata(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(QueryDebuggerMetadata.success)(result).pipe(
          Effect.orDie,
        ),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(QueryDebuggerMetadata.failure)(error).pipe(
          Effect.orDie,
          Effect.flatMap(Effect.fail),
        ),
      ),
    ),
  DataOwnerQuerySymbolByName: (request) =>
    dataOwnerWorkerHandlers.DataOwnerQuerySymbolByName(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(DataOwnerQuerySymbolByName.success)(
          result,
        ).pipe(Effect.orDie),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(DataOwnerQuerySymbolByName.failure)(
          error,
        ).pipe(Effect.orDie, Effect.flatMap(Effect.fail)),
      ),
    ),
  CheckMemberConflicts: (request) =>
    dataOwnerWorkerHandlers.CheckMemberConflicts(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(CheckMemberConflicts.success)(result).pipe(
          Effect.orDie,
        ),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(CheckMemberConflicts.failure)(error).pipe(
          Effect.orDie,
          Effect.flatMap(Effect.fail),
        ),
      ),
    ),
  FindOccurrenceCandidates: (request) =>
    withWorkerRequestTracing(
      'FindOccurrenceCandidates',
      request as { readonly traceContext?: string },
      dataOwnerWorkerHandlers.FindOccurrenceCandidates(request),
    ).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(FindOccurrenceCandidates.success)(
          result,
        ).pipe(Effect.orDie),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(FindOccurrenceCandidates.failure)(
          error,
        ).pipe(Effect.orDie, Effect.flatMap(Effect.fail)),
      ),
    ),
  FindReferenceOccurrences: (request) =>
    withWorkerRequestTracing(
      'FindReferenceOccurrences',
      request as { readonly traceContext?: string },
      dataOwnerWorkerHandlers.FindReferenceOccurrences(request),
    ).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(FindReferenceOccurrences.success)(
          result,
        ).pipe(Effect.orDie),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(FindReferenceOccurrences.failure)(
          error,
        ).pipe(Effect.orDie, Effect.flatMap(Effect.fail)),
      ),
    ),
  ResolveMethodRenameFamily: (request) =>
    dataOwnerWorkerHandlers.ResolveMethodRenameFamily(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(ResolveMethodRenameFamily.success)(
          result,
        ).pipe(Effect.orDie),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(ResolveMethodRenameFamily.failure)(
          error,
        ).pipe(Effect.orDie, Effect.flatMap(Effect.fail)),
      ),
    ),
  CompileDocument: (request) =>
    dataOwnerWorkerHandlers.CompileDocument(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(CompileDocument.success)(result).pipe(
          Effect.orDie,
        ),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(CompileDocument.failure)(error).pipe(
          Effect.orDie,
          Effect.flatMap(Effect.fail),
        ),
      ),
    ),
  DispatchDocumentOpen: (request) =>
    dataOwnerWorkerHandlers.DispatchDocumentOpen(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(DispatchDocumentOpen.success)(result).pipe(
          Effect.orDie,
        ),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(DispatchDocumentOpen.failure)(error).pipe(
          Effect.orDie,
          Effect.flatMap(Effect.fail),
        ),
      ),
    ),
  DispatchDocumentChange: (request) =>
    dataOwnerWorkerHandlers.DispatchDocumentChange(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(DispatchDocumentChange.success)(result).pipe(
          Effect.orDie,
        ),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(DispatchDocumentChange.failure)(error).pipe(
          Effect.orDie,
          Effect.flatMap(Effect.fail),
        ),
      ),
    ),
  DispatchDocumentSave: (request) =>
    dataOwnerWorkerHandlers.DispatchDocumentSave(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(DispatchDocumentSave.success)(result).pipe(
          Effect.orDie,
        ),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(DispatchDocumentSave.failure)(error).pipe(
          Effect.orDie,
          Effect.flatMap(Effect.fail),
        ),
      ),
    ),
  DispatchDocumentClose: (request) =>
    dataOwnerWorkerHandlers.DispatchDocumentClose(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(DispatchDocumentClose.success)(result).pipe(
          Effect.orDie,
        ),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(DispatchDocumentClose.failure)(error).pipe(
          Effect.orDie,
          Effect.flatMap(Effect.fail),
        ),
      ),
    ),
  DispatchFilesDeleted: (request) =>
    dataOwnerWorkerHandlers.DispatchFilesDeleted(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(DispatchFilesDeleted.success)(result).pipe(
          Effect.orDie,
        ),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(DispatchFilesDeleted.failure)(error).pipe(
          Effect.orDie,
          Effect.flatMap(Effect.fail),
        ),
      ),
    ),
  DispatchFilesRenamed: (request) =>
    dataOwnerWorkerHandlers.DispatchFilesRenamed(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(DispatchFilesRenamed.success)(result).pipe(
          Effect.orDie,
        ),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(DispatchFilesRenamed.failure)(error).pipe(
          Effect.orDie,
          Effect.flatMap(Effect.fail),
        ),
      ),
    ),
  DispatchFilesCreated: (request) =>
    dataOwnerWorkerHandlers.DispatchFilesCreated(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(DispatchFilesCreated.success)(result).pipe(
          Effect.orDie,
        ),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(DispatchFilesCreated.failure)(error).pipe(
          Effect.orDie,
          Effect.flatMap(Effect.fail),
        ),
      ),
    ),
  DispatchUriSchemeEvicted: (request) =>
    dataOwnerWorkerHandlers.DispatchUriSchemeEvicted(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(DispatchUriSchemeEvicted.success)(
          result,
        ).pipe(Effect.orDie),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(DispatchUriSchemeEvicted.failure)(
          error,
        ).pipe(Effect.orDie, Effect.flatMap(Effect.fail)),
      ),
    ),
});
