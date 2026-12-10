/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

/*
 * Browser integration harness. This worker creates the compiler workers, so
 * the test exercises the nested Web Worker topology used by the data owner.
 */

import * as BrowserWorker from '@effect/platform-browser/BrowserWorker';
import * as RpcClient from 'effect/rpc/RpcClient';
import * as RpcWorker from 'effect/rpc/RpcWorker';
import { Effect } from 'effect';
import {
  CompileApexFile,
  InitializeCompilationWorker,
} from '@salesforce/apex-lsp-shared';
import { CompilationWorkerRpcGroup } from '../../src/compiler/CompilationWorkerRpc';

self.addEventListener(
  'message',
  (event: MessageEvent<{ workerSource: string }>) => {
    const workerUrl = URL.createObjectURL(
      new Blob([event.data.workerSource], {
        type: 'application/javascript',
      }),
    );

    const spawnCompilerWorker = () => {
      const rawWorker = new globalThis.Worker(workerUrl);
      const effectChannel = new MessageChannel();
      const assistChannel = new MessageChannel();
      assistChannel.port1.addEventListener('message', () => undefined);
      assistChannel.port1.start();
      rawWorker.postMessage(
        {
          _tag: 'WorkerPortsInit',
          effectPort: effectChannel.port2,
          assistPort: assistChannel.port2,
          role: 'compiler',
        },
        [effectChannel.port2, assistChannel.port2],
      );
      return effectChannel.port1;
    };

    const program = Effect.gen(function* () {
      const protocol = yield* RpcClient.makeProtocolWorker({
        size: 2,
        concurrency: 1,
      }).pipe(
        Effect.provide(
          RpcWorker.layerInitialMessage(
            InitializeCompilationWorker,
            Effect.succeed(new InitializeCompilationWorker({})),
          ),
        ),
      );
      const client = yield* RpcClient.make(CompilationWorkerRpcGroup).pipe(
        Effect.provideService(RpcClient.Protocol, protocol),
      );
      yield* Effect.forEach(
        Array.from({ length: 2 }),
        () => client.InitializeCompilationWorker({}),
        { concurrency: 'unbounded' },
      );
      return yield* Effect.all(
        [
          new CompileApexFile({
            uri: 'file:///browser/BrowserOne.cls',
            content: 'public class BrowserOne { public void first() {} }',
            languageId: 'apex',
            version: 1,
            detailLevel: 'public-api',
            collectReferences: true,
          }),
          new CompileApexFile({
            uri: 'file:///browser/BrowserTwo.cls',
            content: 'public class BrowserTwo { public void second() {} }',
            languageId: 'apex',
            version: 1,
            detailLevel: 'public-api',
            collectReferences: true,
          }),
        ].map((request) => client.CompileApexFile(request)),
        { concurrency: 2 },
      );
    }).pipe(
      Effect.scoped,
      Effect.provide(BrowserWorker.layer(spawnCompilerWorker)),
    );

    Effect.runPromise(program).then(
      (results) => {
        URL.revokeObjectURL(workerUrl);
        self.postMessage({
          ok: true,
          results: results.map((result) => ({
            uri: result.uri,
            version: result.version,
            symbolCount: result.metrics.symbolCount,
          })),
        });
      },
      (error) => {
        URL.revokeObjectURL(workerUrl);
        self.postMessage({
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        });
      },
    );
  },
);
