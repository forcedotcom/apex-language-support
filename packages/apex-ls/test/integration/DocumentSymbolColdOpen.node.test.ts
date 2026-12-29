/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

/**
 * REGRESSION (W-23006798): documentSymbol on a COLD-OPENED file returns EMPTY.
 *
 * Reproduces the live-log sequence for a freshly opened Apex file:
 *   1. documentOpen is dispatched to the data-owner worker, which stores the
 *      document TEXT and triggers a compile that writes symbols back. The
 *      data-owner ends up holding the file's symbols (e.g. "4 symbols merged at
 *      public-api").
 *   2. documentSymbol is dispatched to the request-pool worker. On the pool
 *      worker, DefaultApexDocumentSymbolProvider.provideDocumentSymbols reads
 *      the document TEXT from storage.getDocument(uri).getText() and RE-COMPILES
 *      it (with FullSymbolCollectorListener, for a complete hierarchy) — it
 *      never consults the loaded symbol graph. The regression:
 *      WorkerCoordinator.buildLspRequestMessage built DispatchDocumentSymbol
 *      with ONLY the URI and NO `content` (unlike hover/completion, which thread
 *      `content: getDocumentContent(uri)`), so the pool worker's storage had no
 *      document, getDocument returned null, and the provider returned an empty
 *      outline.
 *
 * The fix threads the live text into the DispatchDocumentSymbol payload (and the
 * pool handler stores it before re-compiling). This test drives the real
 * dispatch path (dispatcher.dispatch('documentSymbol', ...) -> buildLspRequestMessage)
 * and asserts the outline is NON-EMPTY — the content assertion the
 * EnrichmentRoundTrip round-trip tests omit, which is why they missed this.
 */

import * as path from 'path';
import {
  initializeTopology,
  makeNodeWorkerLayer,
  makeWorkerDispatcher,
  getRawWorkers,
  getAssistancePorts,
  getWorkerNames,
  clearRawWorkers,
  runRemoteStdlibWarmupPhase,
  type WorkerTopology,
} from '../../src/server/WorkerCoordinator';
import { CoordinatorAssistanceMediator } from '../../src/server/CoordinatorAssistanceMediator';
import { createPrimaryAssistanceHandler } from '../../src/server/CoordinatorPrimaryAssistanceHandler';
import { ResourceLoaderProxy } from '../../src/server/ResourceLoaderProxy';
import {
  DiagnosticRefreshService,
  getDiagnosticRefreshService,
} from '@salesforce/apex-lsp-compliant-services';
import {
  getLogger,
  enableConsoleLogging,
  setLogLevel,
  type WorkerRole,
  type DocumentSemanticStateParams,
} from '@salesforce/apex-lsp-shared';
import { Effect } from 'effect';
import { vi } from 'vitest';

const WORKER_ENTRY = path.resolve(__dirname, '../../dist/worker.platform.js');
const LOG_LEVEL = 'debug';
const COMPILATION_POOL_SIZE = 2;
const workerLayerFactory = (role: WorkerRole) =>
  makeNodeWorkerLayer(WORKER_ENTRY, {
    workerData: {
      role,
      compilationPoolSize: COMPILATION_POOL_SIZE,
      compilationConcurrency: 1,
    },
  });

// A simple, self-contained interface: trivial to compile and outline. Mirrors
// the live-log file (MyInterface.cls) whose cold-open documentSymbol returned
// empty.
const SAMPLE = `public interface MyInterface {
    String getName();
    void setValue(Integer value);
    Boolean isActive();
}`;

const TEST_CLASS = `@isTest
private class ColdOpenTest {
    @isTest
    static void example() {
        System.assertEquals(1, 1);
    }
}`;

const URI = 'file:///test/MyInterface.cls';

/**
 * Wire the assistance bus exactly as LCSAdapter / EnrichmentRoundTrip does.
 */
function wireProductionMediator(
  topology: WorkerTopology,
  dispatcher: ReturnType<typeof makeWorkerDispatcher>,
  logger: ReturnType<typeof getLogger>,
  connection = {
    sendRequest: async () => null,
    sendNotification: async () => undefined,
  },
  signalDiagnosticRefresh?: () => Promise<void>,
  publishDocumentSemanticState?: (state: DocumentSemanticStateParams) => void,
  handleDataOwnerRequest?: (
    method: string,
    params: unknown,
  ) => Promise<unknown>,
): CoordinatorAssistanceMediator {
  const resourceLoaderProxy = topology.resourceLoader
    ? new ResourceLoaderProxy(topology.resourceLoader, logger)
    : undefined;
  const mediator = new CoordinatorAssistanceMediator(
    createPrimaryAssistanceHandler({
      connection,
      logger,
      getResourceLoaderProxy: () => resourceLoaderProxy,
      signalDiagnosticRefresh,
      publishDocumentSemanticState,
    }),
    logger,
    (method, params) =>
      handleDataOwnerRequest?.(method, params) ??
      dispatcher.queryDataOwner(method, params),
  );
  mediator.attachToWorkers(
    getRawWorkers(),
    getAssistancePorts(),
    getWorkerNames(),
  );
  return mediator;
}

describe('documentSymbol on a cold-opened file (live assistance bus)', () => {
  let logger: ReturnType<typeof getLogger>;

  beforeAll(() => {
    enableConsoleLogging();
    setLogLevel(LOG_LEVEL);
    logger = getLogger();
  });

  afterEach(() => {
    clearRawWorkers();
    DiagnosticRefreshService.reset();
  });

  it('returns a NON-EMPTY outline for a cold-opened class', async () => {
    const program = Effect.gen(function* () {
      const topology = yield* initializeTopology({
        poolSize: 1,
        enableResourceLoader: true,
        logger,
        logLevel: LOG_LEVEL,
        compilationPoolSize: COMPILATION_POOL_SIZE,
        compilationConcurrency: 1,
        workerLayerFactory,
      });
      const dispatcher = makeWorkerDispatcher(topology, logger, () => SAMPLE);
      wireProductionMediator(topology, dispatcher, logger);
      yield* runRemoteStdlibWarmupPhase(topology, 1);

      // Cold open: the data-owner stores the text + compiles + holds symbols.
      yield* Effect.promise(() =>
        dispatcher.dispatch('documentOpen', {
          document: {
            uri: URI,
            languageId: 'apex',
            version: 1,
            getText: () => SAMPLE,
          },
          textDocument: { uri: URI },
          text: SAMPLE,
        }),
      );

      // documentSymbol via the real dispatch path: dispatch('documentSymbol')
      // routes through WorkerCoordinator.buildLspRequestMessage, which threads
      // the live document text (getDocumentContent) into the DispatchDocumentSymbol
      // payload. The pool worker stores that text and re-compiles the outline
      // directly. It deliberately does not load/index the data-owner's complete
      // graph first: document symbols do not consume it, and the redundant work
      // can push a large file past VS Code's request deadline.
      const result = yield* Effect.promise(() =>
        dispatcher.dispatch('documentSymbol', { textDocument: { uri: URI } }),
      );

      return { result };
    }).pipe(Effect.scoped);

    const response = await Effect.runPromise(program);
    const symbols = response.result as unknown[] | null;

    logger.debug(
      `[cold-open:documentSymbol] result=${JSON.stringify(symbols)}`,
    );

    // The outline must contain the interface (and ideally its members). With the
    // regression, `symbols` is null/empty because the pool worker has no
    // document text to re-compile.
    expect(Array.isArray(symbols)).toBe(true);
    expect((symbols as unknown[]).length).toBeGreaterThan(0);
  }, 120_000);

  it('returns no temporary CodeLens descriptors when the owner document is unavailable', async () => {
    const program = Effect.gen(function* () {
      const topology = yield* initializeTopology({
        poolSize: 1,
        enableResourceLoader: true,
        logger,
        logLevel: LOG_LEVEL,
        compilationPoolSize: COMPILATION_POOL_SIZE,
        compilationConcurrency: 1,
        workerLayerFactory,
      });
      const dispatcher = makeWorkerDispatcher(
        topology,
        logger,
        () => TEST_CLASS,
      );
      wireProductionMediator(topology, dispatcher, logger);
      yield* runRemoteStdlibWarmupPhase(topology, 1);

      // Deliberately skip documentOpen. Code Lens must not compile the live
      // editor buffer itself while lifecycle compilation is unavailable.
      return yield* Effect.promise(() =>
        dispatcher.dispatch('codeLens', { textDocument: { uri: URI } }),
      );
    }).pipe(Effect.scoped);

    const lenses = (await Effect.runPromise(program)) as Array<{
      command?: { command?: string };
    }>;

    expect(lenses).toEqual([]);
  }, 120_000);

  it('returns parser diagnostics first, then re-pulls current diagnostics after accepted enrichment', async () => {
    let resolveRefresh!: () => void;
    let refreshTimeout: ReturnType<typeof setTimeout>;
    const refreshReceived = new Promise<void>((resolve, reject) => {
      resolveRefresh = () => {
        clearTimeout(refreshTimeout);
        resolve();
      };
      refreshTimeout = setTimeout(
        () =>
          reject(
            new Error(
              'Timed out waiting for diagnostic enrichment to signal a refresh',
            ),
          ),
        10_000,
      );
    });
    const signalDiagnosticRefresh = vi.fn(() => {
      resolveRefresh();
      return Promise.resolve();
    });
    const semanticStates: DocumentSemanticStateParams[] = [];
    const connection = {
      sendRequest: async () => null,
      sendNotification: async () => undefined,
    };

    const program = Effect.gen(function* () {
      const topology = yield* initializeTopology({
        poolSize: 1,
        enableResourceLoader: true,
        logger,
        logLevel: LOG_LEVEL,
        compilationPoolSize: COMPILATION_POOL_SIZE,
        compilationConcurrency: 1,
        workerLayerFactory,
      });
      const dispatcher = makeWorkerDispatcher(topology, logger, () => SAMPLE);
      wireProductionMediator(
        topology,
        dispatcher,
        logger,
        connection,
        signalDiagnosticRefresh,
        (state) => semanticStates.push(state),
      );
      yield* runRemoteStdlibWarmupPhase(topology, 1);
      yield* Effect.promise(() =>
        dispatcher.dispatch('documentOpen', {
          document: {
            uri: URI,
            languageId: 'apex',
            version: 1,
            getText: () => SAMPLE,
          },
          textDocument: { uri: URI },
          text: SAMPLE,
        }),
      );

      const initialDiagnostics = yield* Effect.promise(() =>
        dispatcher.dispatch('diagnostics', { textDocument: { uri: URI } }),
      );
      // Keep the live topology scoped until the worker's fire-and-forget
      // enrichment has called back through coordinator assistance.
      yield* Effect.promise(() => refreshReceived);

      // Model the client's pull after workspace/diagnostic/refresh. The request
      // must observe the owner-accepted enriched graph rather than reusing the
      // parser-only snapshot returned by the initial pull.
      const refreshedDiagnostics = yield* Effect.promise(() =>
        dispatcher.dispatch('diagnostics', { textDocument: { uri: URI } }),
      );

      return { initialDiagnostics, refreshedDiagnostics };
    }).pipe(Effect.scoped);

    const { initialDiagnostics, refreshedDiagnostics } =
      await Effect.runPromise(program);

    expect(signalDiagnosticRefresh).toHaveBeenCalledTimes(1);
    expect(initialDiagnostics).toEqual(expect.any(Array));
    expect(refreshedDiagnostics).toEqual(expect.any(Array));
    expect(semanticStates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          uri: URI,
          documentVersion: 1,
          lifecycleStage: 'parser-current',
          unresolvedPrerequisites: ['symbol-enrichment'],
        }),
        expect.objectContaining({
          uri: URI,
          documentVersion: 1,
          lifecycleStage: 'semantically-current',
          unresolvedPrerequisites: [],
        }),
      ]),
    );
  }, 120_000);

  it('rejects a superseded enrichment write-back and only settles the current source version', async () => {
    let resolveV1WriteBackStarted!: () => void;
    let resolveV1WriteBack!: () => void;
    let resolveV1WriteBackCompleted!: () => void;
    const v1WriteBackStarted = new Promise<void>((resolve) => {
      resolveV1WriteBackStarted = resolve;
    });
    const allowV1WriteBack = new Promise<void>((resolve) => {
      resolveV1WriteBack = resolve;
    });
    const v1WriteBackCompleted = new Promise<void>((resolve) => {
      resolveV1WriteBackCompleted = resolve;
    });
    const signalDiagnosticRefresh = vi.fn(() => Promise.resolve());
    const semanticStates: DocumentSemanticStateParams[] = [];
    const versionTwoSource = `${SAMPLE}\n// Version two`;
    let currentSource = SAMPLE;

    const program = Effect.gen(function* () {
      const topology = yield* initializeTopology({
        poolSize: 1,
        enableResourceLoader: true,
        logger,
        logLevel: LOG_LEVEL,
        compilationPoolSize: COMPILATION_POOL_SIZE,
        compilationConcurrency: 1,
        workerLayerFactory,
      });
      const dispatcher = makeWorkerDispatcher(
        topology,
        logger,
        () => currentSource,
      );
      wireProductionMediator(
        topology,
        dispatcher,
        logger,
        undefined,
        signalDiagnosticRefresh,
        (state) => semanticStates.push(state),
        async (method, params) => {
          if (
            method === 'UpdateSymbolSubset' &&
            (params as { documentVersion?: number }).documentVersion === 1
          ) {
            resolveV1WriteBackStarted();
            await allowV1WriteBack;
            const result = await dispatcher.queryDataOwner(method, params);
            resolveV1WriteBackCompleted();
            return result;
          }
          return dispatcher.queryDataOwner(method, params);
        },
      );
      yield* runRemoteStdlibWarmupPhase(topology, 1);
      yield* Effect.promise(() =>
        dispatcher.dispatch('documentOpen', {
          document: {
            uri: URI,
            languageId: 'apex',
            version: 1,
            getText: () => SAMPLE,
          },
          textDocument: { uri: URI },
          text: SAMPLE,
        }),
      );

      const versionOneDiagnostics = yield* Effect.promise(() =>
        dispatcher.dispatch('diagnostics', { textDocument: { uri: URI } }),
      );
      yield* Effect.promise(() => v1WriteBackStarted);
      const statesBeforeVersionTwo = semanticStates.length;

      yield* Effect.promise(() =>
        dispatcher.dispatch('documentChange', {
          document: {
            uri: URI,
            languageId: 'apex',
            version: 2,
            getText: () => versionTwoSource,
          },
          textDocument: { uri: URI },
          text: versionTwoSource,
        }),
      );
      resolveV1WriteBack();
      // Let the rejected v1 write-back complete before observing the current
      // document. Its result must not become current or request a refresh.
      yield* Effect.promise(() => v1WriteBackCompleted);
      const refreshCallsAfterV1WriteBack =
        signalDiagnosticRefresh.mock.calls.length;
      currentSource = versionTwoSource;

      const versionTwoDiagnostics = yield* Effect.promise(() =>
        dispatcher.dispatch('diagnostics', { textDocument: { uri: URI } }),
      );
      const currentSymbols = (yield* Effect.promise(() =>
        dispatcher.queryDataOwner('QuerySymbolSubset', { uris: [URI] }),
      )) as { versions: Record<string, number> };

      return {
        versionOneDiagnostics,
        versionTwoDiagnostics,
        currentSymbols,
        refreshCallsAfterV1WriteBack,
        statesAfterVersionTwoStarted: semanticStates.slice(
          statesBeforeVersionTwo,
        ),
      };
    }).pipe(Effect.scoped);

    const {
      versionOneDiagnostics,
      versionTwoDiagnostics,
      currentSymbols,
      refreshCallsAfterV1WriteBack,
      statesAfterVersionTwoStarted,
    } = await Effect.runPromise(program);

    expect(versionOneDiagnostics).toEqual(expect.any(Array));
    expect(versionTwoDiagnostics).toEqual(expect.any(Array));
    expect(currentSymbols.versions[URI]).toBe(2);
    expect(refreshCallsAfterV1WriteBack).toBe(0);
    expect(semanticStates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          uri: URI,
          documentVersion: 1,
          lifecycleStage: 'parser-current',
        }),
        expect.objectContaining({
          uri: URI,
          documentVersion: 2,
          lifecycleStage: 'parser-current',
        }),
      ]),
    );
    expect(statesAfterVersionTwoStarted).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          uri: URI,
          documentVersion: 1,
          lifecycleStage: 'semantically-current',
        }),
      ]),
    );
  }, 120_000);

  it('refreshes and re-pulls diagnostics after shared sObject artifact installation', async () => {
    let resolveRefresh!: () => void;
    let refreshTimeout: ReturnType<typeof setTimeout>;
    const refreshReceived = new Promise<void>((resolve, reject) => {
      resolveRefresh = () => {
        clearTimeout(refreshTimeout);
        resolve();
      };
      refreshTimeout = setTimeout(
        () => reject(new Error('Timed out waiting for artifact refresh')),
        10_000,
      );
    });
    const refresh = vi.fn(() => {
      resolveRefresh();
      return Promise.resolve();
    });
    const source = [
      'public class PropertyConsumer {',
      '  void run() {',
      '    Property__c property;',
      '    property.Beds__c = 1;',
      '  }',
      '}',
    ].join('\n');
    const uri = 'file:///test/PropertyConsumer.cls';

    const program = Effect.gen(function* () {
      const diagnosticRefresh = getDiagnosticRefreshService();
      diagnosticRefresh.setConnection({
        languages: { diagnostics: { refresh } },
      } as never);
      diagnosticRefresh.setDiagnosticsEnabled(true);
      diagnosticRefresh.setClientSupportsRefresh(true);
      diagnosticRefresh.markDocumentOpen(uri);

      const topology = yield* initializeTopology({
        poolSize: 1,
        enableResourceLoader: true,
        logger,
        logLevel: LOG_LEVEL,
        compilationPoolSize: COMPILATION_POOL_SIZE,
        compilationConcurrency: 1,
        workerLayerFactory,
      });
      const dispatcher = makeWorkerDispatcher(topology, logger, () => source);
      wireProductionMediator(topology, dispatcher, logger);
      yield* runRemoteStdlibWarmupPhase(topology, 1);
      yield* Effect.promise(() =>
        dispatcher.dispatch('documentOpen', {
          document: {
            uri,
            languageId: 'apex',
            version: 1,
            getText: () => source,
          },
          textDocument: { uri },
          text: source,
        }),
      );

      const installation = (yield* Effect.promise(() =>
        dispatcher.queryDataOwner('InstallSObjectArtifacts', {
          artifacts: [
            {
              identifierType: 'sobject',
              name: 'Property__c',
              describe: {
                name: 'Property__c',
                custom: true,
                fields: [
                  {
                    name: 'Beds__c',
                    type: 'double',
                    definitionTarget: {
                      uri: 'file:///objects/Property__c/fields/Beds__c.field-meta.xml',
                    },
                  },
                ],
                definitionTarget: {
                  uri: 'file:///objects/Property__c/Property__c.object-meta.xml',
                },
              },
            },
          ],
          originUri: uri,
        }),
      )) as { installed: number };
      yield* Effect.promise(() => refreshReceived);
      const pendingInvalidations = diagnosticRefresh.getPendingInvalidations();
      const refreshedDiagnostics = yield* Effect.promise(() =>
        dispatcher.dispatch('diagnostics', { textDocument: { uri } }),
      );

      return { installation, pendingInvalidations, refreshedDiagnostics };
    }).pipe(Effect.scoped);

    const { installation, pendingInvalidations, refreshedDiagnostics } =
      await Effect.runPromise(program);

    expect(installation.installed).toBe(1);
    expect(pendingInvalidations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ reason: 'artifact-installation' }),
      ]),
    );
    expect(refresh).toHaveBeenCalled();
    expect(refreshedDiagnostics).toEqual(expect.any(Array));
  }, 120_000);

  it('refreshes observed diagnostics after a workspace deferred-reference drain', async () => {
    let resolveRefresh!: () => void;
    let refreshTimeout: ReturnType<typeof setTimeout>;
    const refreshReceived = new Promise<void>((resolve, reject) => {
      resolveRefresh = () => {
        clearTimeout(refreshTimeout);
        resolve();
      };
      refreshTimeout = setTimeout(
        () =>
          reject(new Error('Timed out waiting for deferred-reference refresh')),
        10_000,
      );
    });
    const refresh = vi.fn(() => {
      resolveRefresh();
      return Promise.resolve();
    });
    const observedSource = 'public class ObservedDiagnostics {}';
    const observedUri = 'file:///test/ObservedDiagnostics.cls';
    const batchEntries = [
      {
        uri: 'file:///workspace/DeferredInterface.cls',
        content: 'public interface DeferredInterface { void run(); }',
        languageId: 'apex',
        version: 1,
      },
      {
        uri: 'file:///workspace/DeferredImplementation.cls',
        content:
          'public class DeferredImplementation implements DeferredInterface { public void run() {} }',
        languageId: 'apex',
        version: 1,
      },
    ];

    const program = Effect.gen(function* () {
      const diagnosticRefresh = getDiagnosticRefreshService();
      diagnosticRefresh.setConnection({
        languages: { diagnostics: { refresh } },
      } as never);
      diagnosticRefresh.setDiagnosticsEnabled(true);
      diagnosticRefresh.setClientSupportsRefresh(true);
      diagnosticRefresh.markDocumentOpen(observedUri);

      const topology = yield* initializeTopology({
        poolSize: 1,
        enableResourceLoader: true,
        logger,
        logLevel: LOG_LEVEL,
        compilationPoolSize: COMPILATION_POOL_SIZE,
        compilationConcurrency: 1,
        workerLayerFactory,
      });
      const dispatcher = makeWorkerDispatcher(
        topology,
        logger,
        () => observedSource,
      );
      wireProductionMediator(topology, dispatcher, logger);
      yield* runRemoteStdlibWarmupPhase(topology, 1);
      yield* Effect.promise(() =>
        dispatcher.dispatch('documentOpen', {
          document: {
            uri: observedUri,
            languageId: 'apex',
            version: 1,
            getText: () => observedSource,
          },
          textDocument: { uri: observedUri },
          text: observedSource,
        }),
      );

      const workspaceSession =
        dispatcher.createWorkspaceLoadSessionDispatcher();
      const ingest = dispatcher.createBatchIngestionDispatcher();
      const compile = dispatcher.createDataOwnerCompileDispatcher();
      const sessionId = 'diagnostic-freshness-deferred-references';
      yield* Effect.promise(() =>
        workspaceSession({ _tag: 'BeginWorkspaceLoadSession', sessionId }),
      );
      yield* Effect.promise(() => ingest(sessionId, batchEntries));
      yield* Effect.promise(() =>
        compile({ sessionId, entries: batchEntries }),
      );
      const drain = (yield* Effect.promise(() =>
        workspaceSession({ _tag: 'DrainDeferredReferences', sessionId }),
      )) as { resolved: number; processedCount: number };
      const pendingInvalidations = diagnosticRefresh.getPendingInvalidations();
      yield* Effect.promise(() => refreshReceived);
      const refreshedDiagnostics = yield* Effect.promise(() =>
        dispatcher.dispatch('diagnostics', {
          textDocument: { uri: observedUri },
        }),
      );

      return { drain, pendingInvalidations, refreshedDiagnostics };
    }).pipe(Effect.scoped);

    const { drain, pendingInvalidations, refreshedDiagnostics } =
      await Effect.runPromise(program);

    expect(drain.resolved + drain.processedCount).toBeGreaterThan(0);
    expect(pendingInvalidations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ reason: 'deferred-reference-drain' }),
      ]),
    );
    expect(refresh).toHaveBeenCalled();
    expect(refreshedDiagnostics).toEqual(expect.any(Array));
  }, 120_000);

  it('coalesces consecutive shared-artifact mutations into one diagnostic refresh', async () => {
    const refresh = vi.fn(() => Promise.resolve());
    const program = Effect.gen(function* () {
      const diagnosticRefresh = getDiagnosticRefreshService();
      diagnosticRefresh.setConnection({
        languages: { diagnostics: { refresh } },
      } as never);
      diagnosticRefresh.setDiagnosticsEnabled(true);
      diagnosticRefresh.setClientSupportsRefresh(true);
      diagnosticRefresh.markDocumentOpen(URI);

      const topology = yield* initializeTopology({
        poolSize: 1,
        enableResourceLoader: true,
        logger,
        logLevel: LOG_LEVEL,
        compilationPoolSize: COMPILATION_POOL_SIZE,
        compilationConcurrency: 1,
        workerLayerFactory,
      });
      const dispatcher = makeWorkerDispatcher(topology, logger, () => SAMPLE);
      wireProductionMediator(topology, dispatcher, logger);
      yield* runRemoteStdlibWarmupPhase(topology, 1);

      yield* Effect.promise(() =>
        Promise.all([
          dispatcher.queryDataOwner('InstallSObjectArtifacts', {
            artifacts: [
              {
                identifierType: 'sobject',
                name: 'First__c',
                describe: {
                  name: 'First__c',
                  custom: true,
                  fields: [],
                  definitionTarget: {
                    uri: 'file:///objects/First__c/First__c.object-meta.xml',
                  },
                },
              },
            ],
            originUri: URI,
          }),
          dispatcher.queryDataOwner('InstallSObjectArtifacts', {
            artifacts: [
              {
                identifierType: 'sobject',
                name: 'Second__c',
                describe: {
                  name: 'Second__c',
                  custom: true,
                  fields: [],
                  definitionTarget: {
                    uri: 'file:///objects/Second__c/Second__c.object-meta.xml',
                  },
                },
              },
            ],
            originUri: URI,
          }),
        ]),
      );
      yield* Effect.promise(() =>
        vi.waitFor(() => expect(refresh).toHaveBeenCalledTimes(1)),
      );
      yield* Effect.promise(
        () => new Promise<void>((resolve) => setTimeout(resolve, 300)),
      );
    }).pipe(Effect.scoped);

    await Effect.runPromise(program);
    expect(refresh).toHaveBeenCalledTimes(1);
  }, 120_000);

  it('refreshes dependent diagnostics after an Apex org artifact is installed', async () => {
    let resolveRefresh!: () => void;
    let refreshTimeout: ReturnType<typeof setTimeout>;
    const refreshReceived = new Promise<void>((resolve, reject) => {
      resolveRefresh = () => {
        clearTimeout(refreshTimeout);
        resolve();
      };
      refreshTimeout = setTimeout(
        () => reject(new Error('Timed out waiting for Apex artifact refresh')),
        10_000,
      );
    });
    const refresh = vi.fn(() => {
      resolveRefresh();
      return Promise.resolve();
    });
    const consumerUri = 'file:///test/RemoteServiceConsumer.cls';
    const consumerSource = [
      'public class RemoteServiceConsumer {',
      '  RemoteService service;',
      '}',
    ].join('\n');
    const artifactUri = 'apex-org-artifact:/apex-class/remoteservice.cls';
    const artifactSource = 'global class RemoteService {}';

    const program = Effect.gen(function* () {
      const topology = yield* initializeTopology({
        poolSize: 1,
        enableResourceLoader: true,
        logger,
        logLevel: LOG_LEVEL,
        compilationPoolSize: COMPILATION_POOL_SIZE,
        compilationConcurrency: 1,
        workerLayerFactory,
      });
      const dispatcher = makeWorkerDispatcher(topology, logger, (uri) =>
        uri === consumerUri ? consumerSource : artifactSource,
      );
      wireProductionMediator(topology, dispatcher, logger);
      yield* runRemoteStdlibWarmupPhase(topology, 1);
      yield* Effect.promise(() =>
        dispatcher.dispatch('documentOpen', {
          document: {
            uri: consumerUri,
            languageId: 'apex',
            version: 1,
            getText: () => consumerSource,
          },
          textDocument: { uri: consumerUri },
          text: consumerSource,
        }),
      );

      const diagnosticRefresh = getDiagnosticRefreshService();
      diagnosticRefresh.setConnection({
        languages: { diagnostics: { refresh } },
      } as never);
      diagnosticRefresh.setDiagnosticsEnabled(true);
      diagnosticRefresh.setClientSupportsRefresh(true);
      diagnosticRefresh.markDocumentOpen(consumerUri);
      yield* Effect.promise(() =>
        dispatcher.dispatch('documentOpen', {
          document: {
            uri: artifactUri,
            languageId: 'apex',
            version: 1,
            getText: () => artifactSource,
          },
          textDocument: { uri: artifactUri },
          text: artifactSource,
        }),
      );
      const artifactReady = yield* Effect.promise(() =>
        dispatcher.awaitSymbolDataReady!(artifactUri, 1, 10_000),
      );
      expect(artifactReady.ready).toBe(true);
      yield* Effect.promise(() =>
        vi.waitFor(() =>
          expect(diagnosticRefresh.getPendingInvalidations()).toEqual(
            expect.arrayContaining([
              expect.objectContaining({ reason: 'artifact-installation' }),
            ]),
          ),
        ),
      );
      const pendingInvalidations = diagnosticRefresh.getPendingInvalidations();
      yield* Effect.promise(() => refreshReceived);
      const refreshedDiagnostics = yield* Effect.promise(() =>
        dispatcher.dispatch('diagnostics', {
          textDocument: { uri: consumerUri },
        }),
      );

      return { pendingInvalidations, refreshedDiagnostics };
    }).pipe(Effect.scoped);

    const { pendingInvalidations, refreshedDiagnostics } =
      await Effect.runPromise(program);

    expect(pendingInvalidations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ reason: 'artifact-installation' }),
      ]),
    );
    expect(refresh).toHaveBeenCalled();
    expect(refreshedDiagnostics).toEqual(expect.any(Array));
  }, 120_000);
});
