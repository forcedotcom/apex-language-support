/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

/**
 * Effect RPC contract for the compiler-only worker role.
 *
 * This role is deliberately separate from the general language-server worker
 * contract: compiler workers only accept initialization and compilation
 * messages, which lets their RPC server remain schema-complete.
 */

import { Rpc, RpcGroup } from 'effect/rpc';
import {
  CompileApexFile,
  InitializeCompilationWorker,
} from '@salesforce/apex-lsp-shared';
import {
  createCompilationWorkerHandlers,
  type CompilationWorkerHandlerOptions,
} from './CompilationWorkerHandler.js';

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

export const CompilationWorkerRpcGroup = RpcGroup.make(
  InitializeCompilationWorkerRpc,
  CompileApexFileRpc,
);

/** Build handlers with one persistent CompilerService per worker instance. */
export const makeCompilationWorkerRpcHandlers = (
  options?: CompilationWorkerHandlerOptions,
) => {
  const handlers = createCompilationWorkerHandlers(options);
  return {
    handlers,
    layer: CompilationWorkerRpcGroup.toLayer(handlers),
  } as const;
};
