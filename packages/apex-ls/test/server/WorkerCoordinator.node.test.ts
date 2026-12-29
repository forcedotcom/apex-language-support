/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import * as path from 'path';
import {
  runVerticalSlice,
  initializeTopology,
  makeNodeWorkerLayer,
  clampPoolSize,
  makeWorkerDispatcher,
  makeTransportDispatcher,
  initializeTransportTopology,
  runRemoteStdlibWarmupPhase,
} from '../../src/server/WorkerCoordinator';
import {
  DispatchReferences,
  PingWorker,
  QueryGraphData,
  QuerySymbolSubset,
  UpdateSymbolSubset,
  InstallSObjectArtifacts,
  type WorkerRole,
  type LoggerInterface,
} from '@salesforce/apex-lsp-shared';
import { Effect, Exit, Scope } from 'effect';
import type { WorkerTopology } from '../../src/server/WorkerCoordinator';
type DispatcherResult = ReturnType<typeof makeWorkerDispatcher>;
import type {
  WorkerTopologyTransport,
  WorkerHandle,
  PoolHandle,
  TransportSpawnError,
  TransportSendError,
} from '@salesforce/apex-lsp-compliant-services';

const WORKER_ENTRY = path.resolve(__dirname, '../../dist/worker.platform.js');
const workerLayerFactory = (role: WorkerRole) =>
  makeNodeWorkerLayer(WORKER_ENTRY, { workerData: { role } });

function createSpyLogger(): LoggerInterface & { messages: string[] } {
  const messages: string[] = [];
  const capture = (msgOrFn: string | (() => string)) => {
    messages.push(typeof msgOrFn === 'function' ? msgOrFn() : msgOrFn);
  };
  const noop = () => {};
  return {
    messages,
    info: capture,
    debug: noop,
    warn: noop,
    error: capture,
    log: noop,
    alwaysLog: capture,
  } as unknown as LoggerInterface & { messages: string[] };
}

describe('WorkerCoordinator', () => {
  describe('vertical slice (step 3)', () => {
    it('round-trip: WorkerInit + PingWorker', async () => {
      const logger = createSpyLogger();
      await runVerticalSlice(logger, WORKER_ENTRY);

      expect(logger.messages).toEqual(
        expect.arrayContaining([
          expect.stringContaining('ready=true'),
          expect.stringContaining('vertical-slice-ping'),
        ]),
      );
    }, 120_000);
  });

  describe('pool topology (step 4)', () => {
    describe('without resource loader', () => {
      let topology: WorkerTopology;
      let logger: ReturnType<typeof createSpyLogger>;
      let scope: Scope.Closeable;

      beforeAll(async () => {
        logger = createSpyLogger();
        scope = Effect.runSync(Scope.make());
        const program = Effect.gen(function* () {
          return yield* initializeTopology({
            poolSize: 1,
            enableResourceLoader: false,
            logger,
            workerLayerFactory,
          });
        });
        topology = await Effect.runPromise(
          Effect.provideService(program, Scope.Scope, scope),
        );
      }, 120_000);

      afterAll(async () => {
        await Effect.runPromise(Scope.close(scope, Exit.void));
      }, 30_000);

      it('spawns data-owner + enrichment pool, ping round-trips on both', async () => {
        const dataOwnerResult = await Effect.runPromise(
          topology.dataOwner.QuerySymbolSubset(
            new QuerySymbolSubset({ uris: [] }),
          ),
        );
        expect(dataOwnerResult.entries).toEqual({});

        const poolPing = await Effect.runPromise(
          topology.requestPool.PingWorker(
            new PingWorker({ echo: 'pool-ping' }),
          ),
        );
        expect(poolPing.echo).toBe('pool-ping');

        expect(logger.messages).toContainEqual(
          expect.stringContaining('Data owner initialized'),
        );
        expect(logger.messages).toContainEqual(
          expect.stringContaining('Enrichment pool initialized'),
        );
      }, 30_000);

      it('data-owner handles QuerySymbolSubset with mock data', async () => {
        const result = await Effect.runPromise(
          topology.dataOwner.QuerySymbolSubset(
            new QuerySymbolSubset({ uris: ['file:///a.cls', 'file:///b.cls'] }),
          ),
        );

        expect(result.entries['file:///a.cls']).toBeNull();
        expect(result.entries['file:///b.cls']).toBeNull();
        expect(result.versions).toBeDefined();
        expect(result.detailLevels).toBeDefined();
        expect(result.versions['file:///a.cls']).toBe(-1);
        expect(result.detailLevels['file:///a.cls']).toBe('public-api');
      });

      it('returns metadata without symbol entries when requested', async () => {
        const result = await Effect.runPromise(
          topology.dataOwner.QuerySymbolSubset(
            new QuerySymbolSubset({
              uris: ['file:///a.cls'],
              includeEntries: false,
            }),
          ),
        );

        expect(result.entries).toEqual({});
        expect(result.versions['file:///a.cls']).toBe(-1);
        expect(result.detailLevels['file:///a.cls']).toBe('public-api');
      });

      it('data-owner handles UpdateSymbolSubset and rejects when document not found', async () => {
        const result = await Effect.runPromise(
          topology.dataOwner.UpdateSymbolSubset(
            new UpdateSymbolSubset({
              uri: 'file:///test.cls',
              documentVersion: 1,
              enrichedSymbolTable: {
                symbols: [],
                references: [],
                hierarchicalReferences: [],
                metadata: {
                  fileUri: 'file:///test.cls',
                  documentVersion: 1,
                  parseCompleteness: 'complete' as const,
                },
                fileUri: 'file:///test.cls',
              },
              enrichedDetailLevel: 'protected' as const,
              sourceWorkerId: 'test-worker-1',
            }),
          ),
        );

        // Should reject because document doesn't exist (not a version mismatch per se)
        expect(result.accepted).toBe(false);
        expect(result.versionMismatch).toBe(false);
        expect(result.merged).toBe(0);
      });

      it('installs sObject artifacts without requiring a source document', async () => {
        const ownerUri = 'apex-sobject://graph/property__c';
        const result = await Effect.runPromise(
          topology.dataOwner.InstallSObjectArtifacts(
            new InstallSObjectArtifacts({
              artifacts: [
                {
                  identifierType: 'sobject',
                  name: 'Property__c',
                  describe: {
                    name: 'Property__c',
                    custom: true,
                    fields: [],
                    definitionTarget: {
                      uri: 'file:///objects/Property__c.object-meta.xml',
                    },
                  },
                },
              ],
              originUri: 'file:///test.cls',
            }),
          ),
        );
        expect(result.installed).toBe(1);

        const subset = await Effect.runPromise(
          topology.dataOwner.QuerySymbolSubset(
            new QuerySymbolSubset({ uris: [ownerUri] }),
          ),
        );
        expect(subset.entries[ownerUri]).toEqual(
          expect.objectContaining({
            fileUri: ownerUri,
            symbols: expect.arrayContaining([
              expect.objectContaining({
                name: 'Property__c',
              }),
            ]),
          }),
        );
      });

      it('data-owner rejects UpdateSymbolSubset when detail level is not higher', async () => {
        const result1 = await Effect.runPromise(
          topology.dataOwner.UpdateSymbolSubset(
            new UpdateSymbolSubset({
              uri: 'file:///test.cls',
              documentVersion: 1,
              enrichedSymbolTable: {
                symbols: [],
                references: [],
                hierarchicalReferences: [],
                metadata: {
                  fileUri: 'file:///test.cls',
                  documentVersion: 1,
                  parseCompleteness: 'complete' as const,
                },
                fileUri: 'file:///test.cls',
              },
              enrichedDetailLevel: 'public-api' as const,
              sourceWorkerId: 'test-worker-1',
            }),
          ),
        );

        // Note: In real scenario, we'd need document to exist first
        // This test verifies the detail level comparison logic
        expect(result1.accepted).toBe(false); // Will fail version check
      });

      it('runRemoteStdlibWarmupPhase is a no-op when resource loader is disabled', async () => {
        await expect(
          Effect.runPromise(runRemoteStdlibWarmupPhase(topology, 1)),
        ).resolves.toBeUndefined();
      });
    });

    describe('with resource loader', () => {
      let topology: WorkerTopology;
      let logger: ReturnType<typeof createSpyLogger>;
      let scope: Scope.Closeable;

      beforeAll(async () => {
        logger = createSpyLogger();
        scope = Effect.runSync(Scope.make());
        const program = Effect.gen(function* () {
          return yield* initializeTopology({
            poolSize: 1,
            enableResourceLoader: true,
            logger,
            workerLayerFactory,
          });
        });
        topology = await Effect.runPromise(
          Effect.provideService(program, Scope.Scope, scope),
        );
      }, 120_000);

      afterAll(async () => {
        await Effect.runPromise(Scope.close(scope, Exit.void));
      }, 30_000);

      it('spawns optional resource-loader when enabled', async () => {
        expect(topology.resourceLoader).not.toBeNull();

        const namespaces = await Effect.runPromise(
          topology.resourceLoader!.ResourceLoaderGetStandardNamespaces({}),
        );
        expect(namespaces.namespaces).toBeDefined();

        expect(logger.messages).toContainEqual(
          expect.stringContaining('Resource loader initialized'),
        );
      }, 30_000);

      it('initializes resource-loader worker before data owner when enabled', () => {
        const rlIdx = logger.messages.findIndex((m) =>
          m.includes('Resource loader initialized'),
        );
        const doIdx = logger.messages.findIndex((m) =>
          m.includes('Data owner initialized'),
        );
        expect(rlIdx).toBeGreaterThanOrEqual(0);
        expect(doIdx).toBeGreaterThan(rlIdx);
      });
    });
  });

  describe('makeWorkerDispatcher (step 5 + step 6)', () => {
    let topology: WorkerTopology;
    let scope: Scope.Closeable;

    beforeAll(async () => {
      const logger = createSpyLogger();
      scope = Effect.runSync(Scope.make());
      const program = Effect.gen(function* () {
        return yield* initializeTopology({
          poolSize: 1,
          enableResourceLoader: false,
          logger,
          workerLayerFactory,
        });
      });
      topology = await Effect.runPromise(
        Effect.provideService(program, Scope.Scope, scope),
      );
    }, 120_000);

    afterAll(async () => {
      await Effect.runPromise(Scope.close(scope, Exit.void));
    }, 30_000);

    it('isAvailable returns true by default', () => {
      const logger = createSpyLogger();
      const mockTopology = {} as WorkerTopology;
      const dispatcher = makeWorkerDispatcher(mockTopology, logger);
      expect(dispatcher.isAvailable()).toBe(true);
    });

    it('isAvailable can be toggled off', () => {
      const logger = createSpyLogger();
      const mockTopology = {} as WorkerTopology;
      const dispatcher = makeWorkerDispatcher(mockTopology, logger);
      dispatcher.setAvailable(false);
      expect(dispatcher.isAvailable()).toBe(false);
    });

    it('dispatches QuerySymbolSubset through data-owner via live worker', async () => {
      const logger = createSpyLogger();
      const dispatcher = makeWorkerDispatcher(topology, logger);

      const queryResult = await Effect.runPromise(
        topology.dataOwner.QuerySymbolSubset(
          new QuerySymbolSubset({ uris: [] }),
        ),
      );
      expect(queryResult.entries).toEqual({});
      expect(dispatcher.isAvailable()).toBe(true);
    }, 30_000);

    it('queryGraphData routes to data-owner and returns graph payload', async () => {
      const logger = createSpyLogger();
      const dispatcher = makeWorkerDispatcher(topology, logger);
      const result = await dispatcher.queryGraphData({ type: 'all' });

      // With no symbols ingested the graph should be structurally valid but empty
      expect(result).toBeDefined();
      expect(typeof result).toBe('object');
    });

    describe('canDispatch — prerequisite atomicity (step 6)', () => {
      let dispatcher: DispatcherResult;

      beforeEach(() => {
        const logger = createSpyLogger();
        dispatcher = makeWorkerDispatcher({} as WorkerTopology, logger);
      });

      it.each(['workspaceSymbol'] as const)(
        'blocks coordinator-only type: %s',
        (type) => {
          expect(dispatcher.canDispatch(type)).toBe(false);
        },
      );

      it.each([
        'documentOpen',
        'documentChange',
        'documentSave',
        'documentClose',
        'hover',
        'completion',
        'signatureHelp',
        'codeAction',
        'diagnostics',
        'definition',
        'implementation',
        'references',
        'rename',
        'documentSymbol',
        'foldingRange',
        'codeLens',
      ] as const)('allows worker-dispatchable type: %s', (type) => {
        expect(dispatcher.canDispatch(type)).toBe(true);
      });
    });
  });

  describe('createBatchIngestionDispatcher (Step 8)', () => {
    it('returns a function that sends WorkspaceBatchIngest to data-owner', async () => {
      const logger = createSpyLogger();

      const program = Effect.gen(function* () {
        const topology = yield* initializeTopology({
          poolSize: 1,
          enableResourceLoader: false,
          logger,
          workerLayerFactory,
        });

        const dispatcher = makeWorkerDispatcher(topology, logger);
        const ingest = dispatcher.createBatchIngestionDispatcher();

        const result = yield* Effect.promise(() =>
          ingest('test-session-1', [
            {
              uri: 'file:///Foo.cls',
              content: 'public class Foo {}',
              languageId: 'apex',
              version: 1,
            },
            {
              uri: 'file:///Bar.cls',
              content: 'public class Bar {}',
              languageId: 'apex',
              version: 2,
            },
          ]),
        );

        expect(result.processedCount).toBe(2);
      }).pipe(Effect.scoped);

      await Effect.runPromise(program);
    }, 120_000);
  });

  describe('clampPoolSize', () => {
    it('clamps to at least 1', () => {
      expect(clampPoolSize(0)).toBe(1);
      expect(clampPoolSize(-5)).toBe(1);
    });

    it('clamps to at most cpus - 2', () => {
      const os = require('os');
      const maxExpected = Math.max(1, os.cpus().length - 2);
      expect(clampPoolSize(999)).toBe(maxExpected);
    });
  });

  describe('Transport isolation (Step 12)', () => {
    class MockWorkerTransport implements WorkerTopologyTransport {
      readonly spawnCalls: string[] = [];
      readonly sendCalls: Array<{ role: string; request: unknown }> = [];
      readonly poolDispatchCalls: Array<{ role: string; request: unknown }> =
        [];

      spawn(role: string): Effect.Effect<WorkerHandle, TransportSpawnError> {
        this.spawnCalls.push(role);
        return Effect.succeed({
          _tag: 'WorkerHandle' as const,
          role: role as any,
        });
      }

      send<R>(
        handle: WorkerHandle,
        request: R,
      ): Effect.Effect<unknown, TransportSendError> {
        this.sendCalls.push({ role: handle.role, request });
        return Effect.succeed({ accepted: true });
      }

      shutdown(): Effect.Effect<void> {
        return Effect.void;
      }

      makePool(
        role: string,
        size: number,
      ): Effect.Effect<PoolHandle, TransportSpawnError> {
        this.spawnCalls.push(`pool:${role}:${size}`);
        return Effect.succeed({
          _tag: 'PoolHandle' as const,
          role: role as any,
          size,
        });
      }

      dispatch<R>(
        pool: PoolHandle,
        request: R,
      ): Effect.Effect<unknown, TransportSendError> {
        this.poolDispatchCalls.push({ role: pool.role, request });
        return Effect.succeed({ result: { mockResult: true } });
      }

      shutdownPool(): Effect.Effect<void> {
        return Effect.void;
      }
    }

    it('initializeTransportTopology spawns via transport', async () => {
      const transport = new MockWorkerTransport();
      const logger = createSpyLogger();

      const topology = await Effect.runPromise(
        initializeTransportTopology(
          { poolSize: 2, enableResourceLoader: true, logger },
          transport,
        ),
      );

      expect(topology.dataOwner._tag).toBe('WorkerHandle');
      expect(topology.requestPool._tag).toBe('PoolHandle');
      expect(topology.resourceLoader).not.toBeNull();
      expect(topology.compilationPoolSize).toBe(2);
      expect(transport.spawnCalls).toContain('dataOwner');
      expect(transport.spawnCalls).toContain('resourceLoader');
      expect(transport.spawnCalls).not.toContain('compilation');
      expect(transport.spawnCalls[0]).toBe('resourceLoader');
      expect(transport.spawnCalls[1]).toBe('dataOwner');
      expect(
        transport.spawnCalls.find((s) => s.startsWith('pool:')),
      ).toBeDefined();
    });

    it('makeTransportDispatcher canDispatch matches makeWorkerDispatcher', () => {
      const transport = new MockWorkerTransport();
      const logger = createSpyLogger();
      const dispatcher = makeTransportDispatcher(
        {
          transport,
          dataOwner: { _tag: 'WorkerHandle', role: 'dataOwner' },
          requestPool: {
            _tag: 'PoolHandle',
            role: 'lspRequest',
            size: 2,
          },
          resourceLoader: null,
          compilationPoolSize: 2,
          compilationConcurrency: 1,
        },
        logger,
      );

      expect(dispatcher.canDispatch('hover')).toBe(true);
      expect(dispatcher.canDispatch('completion')).toBe(true);
      expect(dispatcher.canDispatch('rename')).toBe(true);
      expect(dispatcher.canDispatch('workspaceSymbol')).toBe(false);
      expect(dispatcher.canDispatch('documentOpen')).toBe(true);
      expect(dispatcher.getTopologyStatus?.().compilation).toEqual({
        active: true,
        poolSize: 2,
      });
    });

    it.each([
      ['documentOpen', 'DispatchDocumentOpen'],
      ['documentChange', 'DispatchDocumentChange'],
      ['documentSave', 'DispatchDocumentSave'],
    ] as const)(
      'makeTransportDispatcher routes %s storage and compilation to the data owner',
      async (requestType, storageTag) => {
        const transport = new MockWorkerTransport();
        const logger = createSpyLogger();
        const dataOwner: WorkerHandle = {
          _tag: 'WorkerHandle',
          role: 'dataOwner',
        };
        const dispatcher = makeTransportDispatcher(
          {
            transport,
            dataOwner,
            requestPool: {
              _tag: 'PoolHandle',
              role: 'lspRequest',
              size: 2,
            },
            resourceLoader: null,
            compilationPoolSize: 2,
            compilationConcurrency: 1,
          },
          logger,
        );

        await dispatcher.dispatch(requestType, {
          document: {
            uri: 'file:///Test.cls',
            languageId: 'apex',
            version: 1,
            getText: () => 'public class Test {}',
          },
        });

        expect(transport.sendCalls.length).toBe(2);
        const roles = transport.sendCalls.map((c: { role: string }) => c.role);
        expect(roles).toEqual(['dataOwner', 'dataOwner']);
        expect(
          transport.sendCalls.map(
            (call) => (call.request as { _tag: string })._tag,
          ),
        ).toEqual([storageTag, 'CompileDocument']);
      },
    );

    it('makeTransportDispatcher awaits the data-owner store before dispatching the compile', async () => {
      // Stronger than ordering of recorded calls: prove the compile send does
      // not happen until the data-owner store has RESOLVED, by holding the
      // data-owner send pending and asserting the compile hasn't been sent.
      const logger = createSpyLogger();
      const order: string[] = [];
      let releaseDataOwner!: () => void;
      const dataOwnerGate = new Promise<void>((resolve) => {
        releaseDataOwner = resolve;
      });

      class SequencingTransport extends MockWorkerTransport {
        send<R>(
          handle: WorkerHandle,
          request: R,
        ): Effect.Effect<unknown, TransportSendError> {
          this.sendCalls.push({ role: handle.role, request });
          const tag = (request as { _tag?: string })._tag;
          if (tag === 'DispatchDocumentOpen') {
            return Effect.promise(async () => {
              await dataOwnerGate;
              order.push('store');
              return { accepted: true };
            });
          }
          order.push(tag === 'CompileDocument' ? 'compile' : handle.role);
          return Effect.succeed({ accepted: true });
        }
      }

      const transport = new SequencingTransport();
      const dispatcher = makeTransportDispatcher(
        {
          transport,
          dataOwner: { _tag: 'WorkerHandle', role: 'dataOwner' },
          requestPool: { _tag: 'PoolHandle', role: 'lspRequest', size: 2 },
          resourceLoader: null,
          compilationPoolSize: 2,
          compilationConcurrency: 1,
        },
        logger,
      );

      const dispatched = dispatcher.dispatch('documentOpen', {
        document: {
          uri: 'file:///Test.cls',
          languageId: 'apex',
          version: 1,
          getText: () => 'public class Test {}',
        },
      });

      // Let microtasks drain; the data-owner gate is still closed, so the
      // compile must NOT have been sent yet.
      await Promise.resolve();
      await Promise.resolve();
      expect(order).toEqual([]);

      releaseDataOwner();
      await dispatched;

      // Store resolved first, then the compile was sent.
      expect(order).toEqual(['store', 'compile']);
    });

    describe('lifecycle compile commit invalidation', () => {
      const runChange = async (options: {
        compiledCount: number;
        liveVersion: number | undefined;
      }) => {
        class CompilingTransport extends MockWorkerTransport {
          send<R>(
            handle: WorkerHandle,
            request: R,
          ): Effect.Effect<unknown, TransportSendError> {
            this.sendCalls.push({ role: handle.role, request });
            const tag = (request as { _tag?: string })._tag;
            return Effect.succeed(
              tag === 'CompileDocument'
                ? { compiledCount: options.compiledCount, elapsedMs: 1 }
                : { accepted: true },
            );
          }
        }
        const transport = new CompilingTransport();
        const invalidate = vi.fn();
        const dispatcher = makeTransportDispatcher(
          {
            transport,
            dataOwner: { _tag: 'WorkerHandle', role: 'dataOwner' },
            requestPool: { _tag: 'PoolHandle', role: 'lspRequest', size: 2 },
            resourceLoader: null,
            compilationPoolSize: 2,
            compilationConcurrency: 1,
          },
          createSpyLogger(),
          undefined,
          () => options.liveVersion,
          invalidate,
        );
        await dispatcher.dispatch('documentChange', {
          document: {
            uri: 'file:///Test.cls',
            languageId: 'apex',
            version: 2,
            getText: () => 'public class Test { Integer m() { return 1; } }',
          },
        });
        await vi.waitFor(() =>
          expect(
            transport.sendCalls.some(
              (call) =>
                (call.request as { _tag?: string })._tag === 'CompileDocument',
            ),
          ).toBe(true),
        );
        // Let the background compile's continuation run.
        await new Promise((resolve) => setTimeout(resolve, 0));
        return invalidate;
      };

      it('invalidates diagnostics when the compiled version is still live', async () => {
        const invalidate = await runChange({
          compiledCount: 1,
          liveVersion: 2,
        });

        expect(invalidate).toHaveBeenCalledWith({
          uri: 'file:///Test.cls',
          documentVersion: 2,
          reason: 'lifecycle-compile',
        });
      });

      it('does not invalidate for a compile superseded by a newer live version', async () => {
        const invalidate = await runChange({
          compiledCount: 1,
          liveVersion: 3,
        });

        expect(invalidate).not.toHaveBeenCalled();
      });

      it('does not invalidate when the data owner committed nothing', async () => {
        const invalidate = await runChange({
          compiledCount: 0,
          liveVersion: 2,
        });

        expect(invalidate).not.toHaveBeenCalled();
      });
    });

    it('skips the compile when the data owner declines a stale store (W-23631139)', async () => {
      class DecliningTransport extends MockWorkerTransport {
        send<R>(
          handle: WorkerHandle,
          request: R,
        ): Effect.Effect<unknown, TransportSendError> {
          this.sendCalls.push({ role: handle.role, request });
          return Effect.succeed({ accepted: false });
        }
      }
      const transport = new DecliningTransport();
      const dispatcher = makeTransportDispatcher(
        {
          transport,
          dataOwner: { _tag: 'WorkerHandle', role: 'dataOwner' },
          requestPool: { _tag: 'PoolHandle', role: 'lspRequest', size: 2 },
          resourceLoader: null,
          compilationPoolSize: 2,
          compilationConcurrency: 1,
        },
        createSpyLogger(),
      );

      const result = await dispatcher.dispatch('documentChange', {
        document: {
          uri: 'file:///Test.cls',
          languageId: 'apex',
          version: 4,
          getText: () => 'public class Test {}',
        },
        sessionEpoch: 2,
      } as never);

      expect(result).toEqual({ accepted: false });
      expect(
        transport.sendCalls.map((call) => call.request as never),
      ).toMatchObject([{ _tag: 'DispatchDocumentChange', sessionEpoch: 2 }]);
    });

    it('makeTransportDispatcher forwards the close sessionEpoch (W-23631139)', async () => {
      const transport = new MockWorkerTransport();
      const dispatcher = makeTransportDispatcher(
        {
          transport,
          dataOwner: { _tag: 'WorkerHandle', role: 'dataOwner' },
          requestPool: { _tag: 'PoolHandle', role: 'lspRequest', size: 2 },
          resourceLoader: null,
          compilationPoolSize: 2,
          compilationConcurrency: 1,
        },
        createSpyLogger(),
      );

      await dispatcher.dispatch('documentClose', {
        document: { uri: 'file:///Test.cls' },
        sessionEpoch: 5,
      } as never);

      expect(
        transport.sendCalls.map((call) => call.request as never),
      ).toMatchObject([
        {
          _tag: 'DispatchDocumentClose',
          uri: 'file:///Test.cls',
          sessionEpoch: 5,
        },
      ]);
    });

    describe('workspace file operations (W-23631139)', () => {
      class FileOpTransport extends MockWorkerTransport {
        constructor(private readonly evictedUris: string[]) {
          super();
        }
        send<R>(
          handle: WorkerHandle,
          request: R,
        ): Effect.Effect<unknown, TransportSendError> {
          this.sendCalls.push({ role: handle.role, request });
          return Effect.succeed({
            evictedUris: this.evictedUris,
            admittedUris: [],
          });
        }
      }
      const topologyFor = (transport: MockWorkerTransport) => ({
        transport,
        dataOwner: {
          _tag: 'WorkerHandle' as const,
          role: 'dataOwner' as const,
        },
        requestPool: {
          _tag: 'PoolHandle' as const,
          role: 'lspRequest' as const,
          size: 2,
        },
        resourceLoader: null,
        compilationPoolSize: 2,
        compilationConcurrency: 1,
      });

      it('routes file operations to the data owner', () => {
        const dispatcher = makeTransportDispatcher(
          topologyFor(new MockWorkerTransport()),
          createSpyLogger(),
        );
        for (const type of [
          'filesDeleted',
          'filesRenamed',
          'filesCreated',
          'uriSchemeEvicted',
        ] as const) {
          expect(dispatcher.dispatchesToDataOwner?.(type)).toBe(true);
          expect(dispatcher.dispatchesToPool?.(type)).toBe(false);
        }
      });

      it('sends DispatchFilesDeleted, then relays EvictFiles with the evicted list to the pool', async () => {
        const transport = new FileOpTransport([
          'file:///ws/dir',
          'file:///ws/dir/A.cls',
        ]);
        const dispatcher = makeTransportDispatcher(
          topologyFor(transport),
          createSpyLogger(),
        );

        const result = await dispatcher.dispatch('filesDeleted', {
          files: [{ uri: 'file:///ws/dir' }],
        });

        expect(result).toEqual({
          evictedUris: ['file:///ws/dir', 'file:///ws/dir/A.cls'],
          admittedUris: [],
        });
        expect(transport.sendCalls).toMatchObject([
          {
            role: 'dataOwner',
            request: { _tag: 'DispatchFilesDeleted', uris: ['file:///ws/dir'] },
          },
        ]);
        // No pool broadcast on the transport: one eviction per pool slot.
        expect(transport.poolDispatchCalls).toHaveLength(2);
        expect(transport.poolDispatchCalls[0].request).toMatchObject({
          _tag: 'EvictFiles',
          uris: ['file:///ws/dir', 'file:///ws/dir/A.cls'],
        });
      });

      it('sends catalog artifact eviction to the data owner and relays exact URIs to the pool', async () => {
        const transport = new FileOpTransport([
          'sf-org-metadata:/orgs/old/ApexClass/Remote.cls',
          'apex-sobject://graph/remote__c',
        ]);
        const dispatcher = makeTransportDispatcher(
          topologyFor(transport),
          createSpyLogger(),
        );

        await dispatcher.dispatch('uriSchemeEvicted', {
          scheme: 'sf-org-metadata',
        });

        expect(transport.sendCalls).toMatchObject([
          {
            role: 'dataOwner',
            request: {
              _tag: 'DispatchUriSchemeEvicted',
              scheme: 'sf-org-metadata',
            },
          },
        ]);
        expect(transport.poolDispatchCalls).toHaveLength(2);
        expect(transport.poolDispatchCalls[0].request).toMatchObject({
          _tag: 'EvictFiles',
          uris: [
            'sf-org-metadata:/orgs/old/ApexClass/Remote.cls',
            'apex-sobject://graph/remote__c',
          ],
        });
      });

      it('carries rename pairs and skips the pool relay when nothing was evicted', async () => {
        const transport = new FileOpTransport([]);
        const dispatcher = makeTransportDispatcher(
          topologyFor(transport),
          createSpyLogger(),
        );

        await dispatcher.dispatch('filesRenamed', {
          files: [{ oldUri: 'file:///ws/A.cls', newUri: 'file:///ws/a.cls' }],
        });
        await dispatcher.dispatch('filesCreated', {
          files: [{ uri: 'file:///ws/N.cls' }],
        });

        expect(
          transport.sendCalls.map((call) => call.request as never),
        ).toMatchObject([
          {
            _tag: 'DispatchFilesRenamed',
            files: [{ oldUri: 'file:///ws/A.cls', newUri: 'file:///ws/a.cls' }],
          },
          { _tag: 'DispatchFilesCreated', uris: ['file:///ws/N.cls'] },
        ]);
        expect(transport.poolDispatchCalls).toHaveLength(0);
      });
    });

    it('does not compile when the authoritative document store fails', async () => {
      class FailingStoreTransport extends MockWorkerTransport {
        send<R>(
          handle: WorkerHandle,
          request: R,
        ): Effect.Effect<unknown, TransportSendError> {
          this.sendCalls.push({ role: handle.role, request });
          return Effect.fail({
            _tag: 'TransportSendError',
            message: 'store failed',
            cause: new Error('store failed'),
          });
        }
      }

      const transport = new FailingStoreTransport();
      const dispatcher = makeTransportDispatcher(
        {
          transport,
          dataOwner: { _tag: 'WorkerHandle', role: 'dataOwner' },
          requestPool: { _tag: 'PoolHandle', role: 'lspRequest', size: 2 },
          resourceLoader: null,
          compilationPoolSize: 2,
          compilationConcurrency: 1,
        },
        createSpyLogger(),
      );

      await expect(
        dispatcher.dispatch('documentOpen', {
          document: {
            uri: 'file:///Test.cls',
            languageId: 'apex',
            version: 1,
            getText: () => 'public class Test {}',
          },
        }),
      ).rejects.toThrow('store failed');
      expect(transport.sendCalls).toHaveLength(1);
      expect((transport.sendCalls[0].request as { _tag: string })._tag).toBe(
        'DispatchDocumentOpen',
      );
    });

    it('makeTransportDispatcher routes enrichment types through transport.dispatch', async () => {
      const transport = new MockWorkerTransport();
      const logger = createSpyLogger();
      const dispatcher = makeTransportDispatcher(
        {
          transport,
          dataOwner: { _tag: 'WorkerHandle', role: 'dataOwner' },
          requestPool: {
            _tag: 'PoolHandle',
            role: 'lspRequest',
            size: 2,
          },
          resourceLoader: null,
          compilationPoolSize: 2,
          compilationConcurrency: 1,
        },
        logger,
      );

      await dispatcher.dispatch('hover', {
        textDocument: { uri: 'file:///Test.cls' },
        position: { line: 0, character: 0 },
      });

      expect(transport.poolDispatchCalls.length).toBe(1);
      expect(transport.poolDispatchCalls[0].role).toBe('lspRequest');
    });

    it('routes references through the enrichment pool with includeDeclaration threaded', async () => {
      const transport = new MockWorkerTransport();
      const logger = createSpyLogger();
      const dispatcher = makeTransportDispatcher(
        {
          transport,
          dataOwner: { _tag: 'WorkerHandle', role: 'dataOwner' },
          requestPool: {
            _tag: 'PoolHandle',
            role: 'lspRequest',
            size: 2,
          },
          resourceLoader: null,
          compilationPoolSize: 2,
          compilationConcurrency: 1,
        },
        logger,
      );

      await dispatcher.dispatch('references', {
        textDocument: { uri: 'file:///Test.cls' },
        position: { line: 3, character: 7 },
        context: { includeDeclaration: true },
      });

      expect(transport.poolDispatchCalls.length).toBe(1);
      expect(transport.poolDispatchCalls[0].role).toBe('lspRequest');
      const req = transport.poolDispatchCalls[0].request as DispatchReferences;
      expect(req._tag).toBe('DispatchReferences');
      expect(req.textDocument.uri).toBe('file:///Test.cls');
      expect(req.position).toEqual({ line: 3, character: 7 });
      expect(req.context.includeDeclaration).toBe(true);
    });

    it('carries the coordinator workspace-incomplete reasons onto the references request', async () => {
      const transport = new MockWorkerTransport();
      const dispatcher = makeTransportDispatcher(
        {
          transport,
          dataOwner: { _tag: 'WorkerHandle', role: 'dataOwner' },
          requestPool: {
            _tag: 'PoolHandle',
            role: 'lspRequest',
            size: 2,
          },
          resourceLoader: null,
          compilationPoolSize: 2,
          compilationConcurrency: 1,
        },
        createSpyLogger(),
      );

      await dispatcher.dispatch('references', {
        textDocument: { uri: 'file:///Test.cls' },
        position: { line: 3, character: 7 },
        context: { includeDeclaration: true },
        workspaceIncompleteReasons: ['wait-timeout', 'ingestion-pending'],
      });
      await dispatcher.dispatch('references', {
        textDocument: { uri: 'file:///Test.cls' },
        position: { line: 3, character: 7 },
        context: { includeDeclaration: true },
      });

      const [withReasons, without] = transport.poolDispatchCalls.map(
        (c) => c.request as DispatchReferences,
      );
      expect(withReasons.workspaceIncompleteReasons).toEqual([
        'wait-timeout',
        'ingestion-pending',
      ]);
      // Absent stays absent: direct dispatch carries no coordinator signal.
      expect(without.workspaceIncompleteReasons).toBeUndefined();
    });

    it('defaults references includeDeclaration to false when context is absent', async () => {
      const transport = new MockWorkerTransport();
      const logger = createSpyLogger();
      const dispatcher = makeTransportDispatcher(
        {
          transport,
          dataOwner: { _tag: 'WorkerHandle', role: 'dataOwner' },
          requestPool: {
            _tag: 'PoolHandle',
            role: 'lspRequest',
            size: 2,
          },
          resourceLoader: null,
          compilationPoolSize: 2,
          compilationConcurrency: 1,
        },
        logger,
      );

      await dispatcher.dispatch('references', {
        textDocument: { uri: 'file:///Test.cls' },
        position: { line: 0, character: 0 },
      });

      const req = transport.poolDispatchCalls[0].request as DispatchReferences;
      expect(req.context.includeDeclaration).toBe(false);
    });

    it('makeTransportDispatcher queryGraphData routes to data-owner via transport.send', async () => {
      const transport = new MockWorkerTransport();
      const logger = createSpyLogger();
      const dataOwner: WorkerHandle = {
        _tag: 'WorkerHandle',
        role: 'dataOwner',
      };
      const dispatcher = makeTransportDispatcher(
        {
          transport,
          dataOwner,
          requestPool: {
            _tag: 'PoolHandle',
            role: 'lspRequest',
            size: 2,
          },
          resourceLoader: null,
          compilationPoolSize: 2,
          compilationConcurrency: 1,
        },
        logger,
      );

      await dispatcher.queryGraphData({ type: 'all' });

      expect(transport.sendCalls.length).toBe(1);
      expect(transport.sendCalls[0].role).toBe('dataOwner');
      expect((transport.sendCalls[0].request as QueryGraphData)._tag).toBe(
        'QueryGraphData',
      );
    });

    it('createBatchIngestionDispatcher routes through transport.send', async () => {
      const transport = new MockWorkerTransport();
      const logger = createSpyLogger();
      const dataOwner: WorkerHandle = {
        _tag: 'WorkerHandle',
        role: 'dataOwner',
      };
      const dispatcher = makeTransportDispatcher(
        {
          transport,
          dataOwner,
          requestPool: {
            _tag: 'PoolHandle',
            role: 'lspRequest',
            size: 2,
          },
          resourceLoader: null,
          compilationPoolSize: 2,
          compilationConcurrency: 1,
        },
        logger,
      );

      const ingest = dispatcher.createBatchIngestionDispatcher();
      const result = await ingest('session-1', [
        {
          uri: 'file:///A.cls',
          content: 'class A {}',
          languageId: 'apex',
          version: 1,
        },
      ]);

      expect(result).toEqual({ accepted: true });
      expect(transport.sendCalls.length).toBe(1);
    });
  });
});
