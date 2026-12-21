/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

/** Typed RPC bindings for LSP request-pool workers. */

import { Effect, Schema } from 'effect';
import {
  DispatchCodeAction,
  DispatchCodeLens,
  DispatchCompletion,
  DispatchCrossFileEnrichment,
  DispatchDefinition,
  DispatchDiagnostic,
  DispatchDocumentSymbol,
  DispatchFoldingRange,
  EvictFiles,
  DispatchGenericLspRequest,
  DispatchHover,
  DispatchImplementation,
  DispatchPrepareRename,
  DispatchReferences,
  DispatchRename,
  DispatchSemanticTokens,
  DispatchSignatureHelp,
  PingWorker,
  WorkerRemoteStdlibWarmup,
} from '@salesforce/apex-lsp-shared';
import { RequestPoolWorkerRpcGroup } from './workerRpcContract';
import { requestPoolWorkerHandlers } from './worker.platform.shared.ts';

export const RequestPoolWorkerRpcHandlers = RequestPoolWorkerRpcGroup.toLayer({
  PingWorker: (request) =>
    requestPoolWorkerHandlers.PingWorker(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(PingWorker.success)(result).pipe(
          Effect.orDie,
        ),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(PingWorker.failure)(error).pipe(
          Effect.orDie,
          Effect.flatMap(Effect.fail),
        ),
      ),
    ),
  WorkerRemoteStdlibWarmup: (request) =>
    requestPoolWorkerHandlers.WorkerRemoteStdlibWarmup(request).pipe(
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
  DispatchHover: (request) =>
    requestPoolWorkerHandlers.DispatchHover(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(DispatchHover.success)(result).pipe(
          Effect.orDie,
        ),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(DispatchHover.failure)(error).pipe(
          Effect.orDie,
          Effect.flatMap(Effect.fail),
        ),
      ),
    ),
  DispatchDefinition: (request) =>
    requestPoolWorkerHandlers.DispatchDefinition(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(DispatchDefinition.success)(result).pipe(
          Effect.orDie,
        ),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(DispatchDefinition.failure)(error).pipe(
          Effect.orDie,
          Effect.flatMap(Effect.fail),
        ),
      ),
    ),
  DispatchCompletion: (request) =>
    requestPoolWorkerHandlers.DispatchCompletion(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(DispatchCompletion.success)(result).pipe(
          Effect.orDie,
        ),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(DispatchCompletion.failure)(error).pipe(
          Effect.orDie,
          Effect.flatMap(Effect.fail),
        ),
      ),
    ),
  DispatchSignatureHelp: (request) =>
    requestPoolWorkerHandlers.DispatchSignatureHelp(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(DispatchSignatureHelp.success)(result).pipe(
          Effect.orDie,
        ),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(DispatchSignatureHelp.failure)(error).pipe(
          Effect.orDie,
          Effect.flatMap(Effect.fail),
        ),
      ),
    ),
  DispatchCodeAction: (request) =>
    requestPoolWorkerHandlers.DispatchCodeAction(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(DispatchCodeAction.success)(result).pipe(
          Effect.orDie,
        ),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(DispatchCodeAction.failure)(error).pipe(
          Effect.orDie,
          Effect.flatMap(Effect.fail),
        ),
      ),
    ),
  DispatchReferences: (request) =>
    requestPoolWorkerHandlers.DispatchReferences(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(DispatchReferences.success)(result).pipe(
          Effect.orDie,
        ),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(DispatchReferences.failure)(error).pipe(
          Effect.orDie,
          Effect.flatMap(Effect.fail),
        ),
      ),
    ),
  DispatchRename: (request) =>
    requestPoolWorkerHandlers.DispatchRename(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(DispatchRename.success)(result).pipe(
          Effect.orDie,
        ),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(DispatchRename.failure)(error).pipe(
          Effect.orDie,
          Effect.flatMap(Effect.fail),
        ),
      ),
    ),
  DispatchPrepareRename: (request) =>
    requestPoolWorkerHandlers.DispatchPrepareRename(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(DispatchPrepareRename.success)(result).pipe(
          Effect.orDie,
        ),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(DispatchPrepareRename.failure)(error).pipe(
          Effect.orDie,
          Effect.flatMap(Effect.fail),
        ),
      ),
    ),
  DispatchImplementation: (request) =>
    requestPoolWorkerHandlers.DispatchImplementation(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(DispatchImplementation.success)(result).pipe(
          Effect.orDie,
        ),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(DispatchImplementation.failure)(error).pipe(
          Effect.orDie,
          Effect.flatMap(Effect.fail),
        ),
      ),
    ),
  DispatchDocumentSymbol: (request) =>
    requestPoolWorkerHandlers.DispatchDocumentSymbol(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(DispatchDocumentSymbol.success)(result).pipe(
          Effect.orDie,
        ),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(DispatchDocumentSymbol.failure)(error).pipe(
          Effect.orDie,
          Effect.flatMap(Effect.fail),
        ),
      ),
    ),
  DispatchSemanticTokens: (request) =>
    requestPoolWorkerHandlers.DispatchSemanticTokens(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(DispatchSemanticTokens.success)(result).pipe(
          Effect.orDie,
        ),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(DispatchSemanticTokens.failure)(error).pipe(
          Effect.orDie,
          Effect.flatMap(Effect.fail),
        ),
      ),
    ),
  DispatchFoldingRange: (request) =>
    requestPoolWorkerHandlers.DispatchFoldingRange(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(DispatchFoldingRange.success)(result).pipe(
          Effect.orDie,
        ),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(DispatchFoldingRange.failure)(error).pipe(
          Effect.orDie,
          Effect.flatMap(Effect.fail),
        ),
      ),
    ),
  DispatchCodeLens: (request) =>
    requestPoolWorkerHandlers.DispatchCodeLens(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(DispatchCodeLens.success)(result).pipe(
          Effect.orDie,
        ),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(DispatchCodeLens.failure)(error).pipe(
          Effect.orDie,
          Effect.flatMap(Effect.fail),
        ),
      ),
    ),
  DispatchDiagnostic: (request) =>
    requestPoolWorkerHandlers.DispatchDiagnostic(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(DispatchDiagnostic.success)(result).pipe(
          Effect.orDie,
        ),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(DispatchDiagnostic.failure)(error).pipe(
          Effect.orDie,
          Effect.flatMap(Effect.fail),
        ),
      ),
    ),
  DispatchCrossFileEnrichment: (request) =>
    requestPoolWorkerHandlers.DispatchCrossFileEnrichment(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(DispatchCrossFileEnrichment.success)(
          result,
        ).pipe(Effect.orDie),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(DispatchCrossFileEnrichment.failure)(
          error,
        ).pipe(Effect.orDie, Effect.flatMap(Effect.fail)),
      ),
    ),
  DispatchGenericLspRequest: (request) =>
    requestPoolWorkerHandlers.DispatchGenericLspRequest(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(DispatchGenericLspRequest.success)(
          result,
        ).pipe(Effect.orDie),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(DispatchGenericLspRequest.failure)(
          error,
        ).pipe(Effect.orDie, Effect.flatMap(Effect.fail)),
      ),
    ),
  EvictFiles: (request) =>
    requestPoolWorkerHandlers.EvictFiles(request).pipe(
      Effect.flatMap((result) =>
        Schema.decodeUnknownEffect(EvictFiles.success)(result).pipe(
          Effect.orDie,
        ),
      ),
      Effect.catch((error) =>
        Schema.decodeUnknownEffect(EvictFiles.failure)(error).pipe(
          Effect.orDie,
          Effect.flatMap(Effect.fail),
        ),
      ),
    ),
});
