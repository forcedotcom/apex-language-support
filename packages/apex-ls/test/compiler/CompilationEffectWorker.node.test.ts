/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import * as path from 'node:path';
import {
  MessageChannel,
  Worker as NodeWorkerThread,
} from 'node:worker_threads';
import * as NodeWorker from '@effect/platform-node/NodeWorker';
import * as RpcClient from 'effect/rpc/RpcClient';
import * as RpcWorker from 'effect/rpc/RpcWorker';
import { Cause, Effect, Exit, Fiber } from 'effect';
import {
  CompileApexFile,
  InitializeCompilationWorker,
} from '@salesforce/apex-lsp-shared';
import { reconstructCompiledSymbolTable } from '../../src/compiler/CompilationWorkerHandler';
import { CompilationWorkerRpcGroup } from '../../src/compiler/CompilationWorkerRpc';
import {
  fromCompilationWorkerRpcClient,
  withCompilationWorkerStartupTimeout,
} from '../../src/compiler/CompilationWorkerPool';
import { runWorkspaceCompilationPipeline } from '../../src/compiler/WorkspaceCompilationPipeline';

const WORKER_ENTRY = path.resolve(__dirname, '../../dist/worker.platform.js');
const LIFECYCLE_WORKER_ENTRY = path.resolve(
  __dirname,
  '../fixtures/compilerLifecycleWorker.js',
);

const compileRequest = (content: string, version = 1) =>
  new CompileApexFile({
    uri: 'file:///workspace/LifecycleFixture.cls',
    content,
    languageId: 'apex',
    version,
    detailLevel: 'public-api',
    collectReferences: true,
  });

const spawnCompilerWorker = (): NodeWorkerThread => {
  const assist = new MessageChannel();
  assist.port1.on('message', () => undefined);
  const worker = new NodeWorkerThread(WORKER_ENTRY, {
    workerData: { role: 'compiler', assistPort: assist.port2 },
    transferList: [assist.port2],
  });
  worker.once('exit', () => assist.port1.close());
  return worker;
};

const makeCompilerRpcClient = (size = 1, concurrency = 1) =>
  Effect.gen(function* () {
    const protocol = yield* RpcClient.makeProtocolWorker({
      size,
      concurrency,
    }).pipe(
      Effect.provide(
        RpcWorker.layerInitialMessage(
          InitializeCompilationWorker,
          Effect.succeed(
            new InitializeCompilationWorker({ logLevel: 'error' }),
          ),
        ),
      ),
    );
    const client = yield* RpcClient.make(CompilationWorkerRpcGroup).pipe(
      Effect.provideService(RpcClient.Protocol, protocol),
    );
    yield* Effect.forEach(
      Array.from({ length: size }),
      () => client.InitializeCompilationWorker({ logLevel: 'error' }),
      { concurrency: 'unbounded' },
    );
    return client;
  });

describe('dedicated Effect compilation worker', () => {
  it('fails pool acquisition when a backing worker cannot start', async () => {
    const missingWorkerEntry = path.resolve(
      __dirname,
      '../../dist/compiler.worker.missing.js',
    );
    const program = Effect.scoped(
      withCompilationWorkerStartupTimeout(
        makeCompilerRpcClient(),
        () => 0,
        1,
        '100 millis',
      ),
    ).pipe(
      Effect.provide(
        NodeWorker.layer(() => new NodeWorkerThread(missingWorkerEntry)),
      ),
    );

    await expect(Effect.runPromise(program)).rejects.toThrow();
  }, 10_000);

  it('warms every configured worker and terminates them with the pool scope', async () => {
    const workers: NodeWorkerThread[] = [];
    const program = Effect.scoped(
      makeCompilerRpcClient(2).pipe(Effect.as(2)),
    ).pipe(
      Effect.provide(
        NodeWorker.layer(() => {
          const worker = spawnCompilerWorker();
          workers.push(worker);
          return worker;
        }),
      ),
    );

    await expect(Effect.runPromise(program)).resolves.toBe(2);
    expect(workers).toHaveLength(2);
    expect(workers.every((worker) => worker.threadId === -1)).toBe(true);
  }, 30_000);

  it('fails an in-flight request when its backing worker crashes', async () => {
    const workers: NodeWorkerThread[] = [];
    const program = Effect.scoped(
      Effect.gen(function* () {
        const client = yield* makeCompilerRpcClient();
        const requestFiber = yield* client
          .CompileApexFile(compileRequest('__hang__'))
          .pipe(Effect.forkChild);
        yield* Effect.sleep('50 millis');
        yield* Effect.promise(() => workers[0].terminate());
        return yield* Fiber.await(requestFiber);
      }),
    ).pipe(
      Effect.provide(
        NodeWorker.layer(() => {
          const worker = new NodeWorkerThread(LIFECYCLE_WORKER_ENTRY);
          workers.push(worker);
          return worker;
        }),
      ),
    );

    const requestExit = await Effect.runPromise(program);
    expect(Exit.isFailure(requestExit)).toBe(true);
  }, 30_000);

  it('releases the pool lease after interrupting an in-flight request', async () => {
    const program = Effect.scoped(
      Effect.gen(function* () {
        const client = yield* makeCompilerRpcClient();
        const requestFiber = yield* client
          .CompileApexFile(compileRequest('__hang__'))
          .pipe(Effect.forkChild);
        yield* Effect.sleep('50 millis');
        yield* Fiber.interrupt(requestFiber);
        const interrupted = yield* Fiber.await(requestFiber);
        const nextResult = yield* client.CompileApexFile(
          compileRequest(
            'public class LifecycleFixture { public void ready() {} }',
            2,
          ),
        );
        return { interrupted, nextResult };
      }),
    ).pipe(
      Effect.provide(
        NodeWorker.layer(() => new NodeWorkerThread(LIFECYCLE_WORKER_ENTRY)),
      ),
    );

    const { interrupted, nextResult } = await Effect.runPromise(program);
    expect(Exit.isFailure(interrupted)).toBe(true);
    if (Exit.isFailure(interrupted)) {
      expect(Cause.hasInterruptsOnly(interrupted.cause)).toBe(true);
    }
    expect(nextResult.version).toBe(2);
    expect(nextResult.metrics.symbolCount).toBeGreaterThan(0);
  }, 10_000);

  it('lets an interactive request take the next lease before unscheduled workspace work', async () => {
    const completionOrder: number[] = [];
    const source = 'public class LifecycleFixture { public void ready() {} }';
    const program = Effect.scoped(
      Effect.gen(function* () {
        const client = yield* makeCompilerRpcClient();
        const compilationPool = fromCompilationWorkerRpcClient(client, 1, 1);
        const workspace = yield* runWorkspaceCompilationPipeline({
          entries: [
            compileRequest(`__delay__${source}`, 1),
            compileRequest(source, 2),
          ],
          // The production workspace pipeline admits no more work than there
          // are backing workers. Its second request therefore cannot queue in
          // front of an interactive request while the first is running.
          parallelism: 1,
          bufferCapacity: 1,
          compile: (request) =>
            compilationPool
              .execute(request, 'low')
              .pipe(
                Effect.tap((result) =>
                  Effect.sync(() => completionOrder.push(result.version)),
                ),
              ),
          commit: (compiled) => Effect.succeed(compiled.version),
        }).pipe(Effect.forkChild);

        yield* Effect.sleep('25 millis');
        const interactive = yield* compilationPool
          .execute(compileRequest(source, 3), 'high')
          .pipe(
            Effect.tap((result) =>
              Effect.sync(() => completionOrder.push(result.version)),
            ),
            Effect.forkChild,
          );

        yield* Fiber.join(interactive);
        yield* Fiber.join(workspace);
      }),
    ).pipe(
      Effect.provide(
        NodeWorker.layer(() => new NodeWorkerThread(LIFECYCLE_WORKER_ENTRY)),
      ),
    );

    await Effect.runPromise(program);
    expect(completionOrder).toEqual([1, 3, 2]);
  }, 10_000);

  it('removes an interrupted request from the priority admission queue', async () => {
    const source = 'public class LifecycleFixture { public void ready() {} }';
    const program = Effect.scoped(
      Effect.gen(function* () {
        const client = yield* makeCompilerRpcClient();
        const compilationPool = fromCompilationWorkerRpcClient(client, 1, 1);
        const blocker = yield* compilationPool
          .execute(compileRequest('__hang__'), 'low')
          .pipe(Effect.forkChild);
        yield* Effect.sleep('50 millis');
        const queued = yield* compilationPool
          .execute(compileRequest(source, 2), 'high')
          .pipe(Effect.forkChild);
        yield* Effect.sleep('25 millis');

        yield* Fiber.interrupt(queued);
        const queuedExit = yield* Fiber.await(queued);
        yield* Fiber.interrupt(blocker);
        const nextResult = yield* compilationPool.execute(
          compileRequest(source, 3),
          'low',
        );
        return { queuedExit, nextResult };
      }),
    ).pipe(
      Effect.provide(
        NodeWorker.layer(() => new NodeWorkerThread(LIFECYCLE_WORKER_ENTRY)),
      ),
    );

    const { queuedExit, nextResult } = await Effect.runPromise(program);
    expect(Exit.isFailure(queuedExit)).toBe(true);
    if (Exit.isFailure(queuedExit)) {
      expect(Cause.hasInterruptsOnly(queuedExit.cause)).toBe(true);
    }
    expect(nextResult.version).toBe(3);
  }, 10_000);

  it('compiles and reconstructs a file across a real Node worker boundary', async () => {
    const program = Effect.scoped(
      Effect.gen(function* () {
        const client = yield* makeCompilerRpcClient();
        return yield* client.CompileApexFile(
          new CompileApexFile({
            uri: 'file:///workspace/EffectWorkerFixture.cls',
            content:
              'public class EffectWorkerFixture { public void execute() {} }',
            languageId: 'apex',
            version: 9,
            detailLevel: 'public-api',
            collectReferences: true,
          }),
        );
      }),
    ).pipe(Effect.provide(NodeWorker.layer(spawnCompilerWorker)));

    const result = await Effect.runPromise(program);
    const table = reconstructCompiledSymbolTable(result);

    expect(result.version).toBe(9);
    expect(result.metrics.symbolCount).toBeGreaterThan(0);
    expect(table.getAllSymbols().map((symbol) => symbol.name)).toContain(
      'EffectWorkerFixture',
    );
  }, 30_000);
});
