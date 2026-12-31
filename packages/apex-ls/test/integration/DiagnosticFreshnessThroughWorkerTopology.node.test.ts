/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

/**
 * Pull-diagnostic freshness across an edit, through the live worker topology
 * (W-25384945 follow-up).
 *
 *   - A pull that arrives before the data owner commits the new version's
 *     compile must not validate the new text against the previous version's
 *     table (no semantic errors that belong to the old text).
 *   - When that compile commits, the coordinator asks the client to re-pull.
 *   - A request-worker write-back that carries the previous version's
 *     declarations must never overwrite the owner's table for the new version.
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
  getLogger,
  enableConsoleLogging,
  setLogLevel,
  type WorkerRole,
} from '@salesforce/apex-lsp-shared';
import {
  DiagnosticRefreshService,
  DocumentLifecycleState,
  getDiagnosticRefreshService,
  withDocumentSessionEpoch,
} from '@salesforce/apex-lsp-compliant-services';
import { Effect, Exit, Scope } from 'effect';

const WORKER_ENTRY = path.resolve(__dirname, '../../dist/worker.platform.js');
const LOG_LEVEL = 'error';
const COMPILATION_POOL_SIZE = 2;
const workerLayerFactory = (role: WorkerRole) =>
  makeNodeWorkerLayer(WORKER_ENTRY, {
    workerData: {
      role,
      compilationPoolSize: COMPILATION_POOL_SIZE,
      compilationConcurrency: 1,
    },
  });

const VOID_RETURN = 'Void method must not return a value';

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

const docEvent = (uri: string, version: number, text: string) => ({
  document: { uri, languageId: 'apex', version, getText: () => text },
  textDocument: { uri, version },
  text,
  contentChanges: [{ text }],
});

/** A class whose first member is `method`, padded with `padding` methods. */
const classSource = (name: string, method: string, padding: number) =>
  [
    `public class ${name} {`,
    `  ${method}`,
    ...Array.from(
      { length: padding },
      (_, i) => `  public void p${i}() { Integer z${i} = ${i}; }`,
    ),
    '}',
  ].join('\n');

const VOID_EMPTY = 'public void m() { }';
const VOID_RETURNING = 'public void m() { Integer q = 1; return q; }';
const INTEGER_RETURNING = 'public Integer m() { Integer q = 1; return q; }';

interface ObservedEvent {
  readonly kind: 'invalidate' | 'refresh';
  readonly uri?: string;
  readonly documentVersion?: number;
  readonly reason?: string;
}

describe('pull-diagnostic freshness through the worker topology', () => {
  let scope: Scope.Closeable | undefined;
  let dispatcher: ReturnType<typeof makeWorkerDispatcher>;
  const liveContent = new Map<string, string>();
  const liveVersions = new Map<string, number>();
  const events: ObservedEvent[] = [];

  beforeAll(async () => {
    enableConsoleLogging();
    setLogLevel(LOG_LEVEL);
    DocumentLifecycleState.resetInstance();
    DiagnosticRefreshService.reset();
    const logger = getLogger();
    const s = Effect.runSync(Scope.make());
    scope = s;
    const setup = Effect.gen(function* () {
      const topology: WorkerTopology = yield* initializeTopology({
        poolSize: 1,
        enableResourceLoader: true,
        logger,
        logLevel: LOG_LEVEL,
        compilationPoolSize: COMPILATION_POOL_SIZE,
        compilationConcurrency: 1,
        workerLayerFactory,
      });
      const d = makeWorkerDispatcher(
        topology,
        logger,
        (uri) => liveContent.get(uri),
        (uri) => liveVersions.get(uri),
        (event) => {
          events.push({ kind: 'invalidate', ...event });
          void Effect.runPromise(
            getDiagnosticRefreshService().invalidateSemanticDiagnostics({
              ...event,
              canAffectDiagnostics: true,
            }),
          );
        },
      );
      const resourceLoaderProxy = topology.resourceLoader
        ? new ResourceLoaderProxy(topology.resourceLoader, logger)
        : undefined;
      const mediator = new CoordinatorAssistanceMediator(
        createPrimaryAssistanceHandler({
          connection: {
            sendRequest: async () => null,
            sendNotification: async () => undefined,
          },
          logger,
          getResourceLoaderProxy: () => resourceLoaderProxy,
        }),
        logger,
        (method, params) => d.queryDataOwner(method, params),
      );
      mediator.attachToWorkers(
        getRawWorkers(),
        getAssistancePorts(),
        getWorkerNames(),
      );
      yield* runRemoteStdlibWarmupPhase(topology, 1);
      return d;
    });
    try {
      dispatcher = await Effect.runPromise(
        Effect.provideService(setup, Scope.Scope, s),
      );
    } catch (error) {
      await Effect.runPromise(Scope.close(s, Exit.void));
      scope = undefined;
      clearRawWorkers();
      throw error;
    }
    const refreshService = getDiagnosticRefreshService();
    refreshService.setConnection({
      languages: {
        diagnostics: {
          refresh: () => {
            events.push({ kind: 'refresh' });
          },
        },
      },
    } as never);
    refreshService.setDiagnosticsEnabled(true);
    refreshService.setClientSupportsRefresh(true);
  }, 180_000);

  afterAll(async () => {
    if (scope) {
      await Effect.runPromise(Scope.close(scope, Exit.void));
      scope = undefined;
    }
    clearRawWorkers();
    DiagnosticRefreshService.reset();
    DocumentLifecycleState.resetInstance();
  }, 60_000);

  const open = async (uri: string, version: number, text: string) => {
    liveContent.set(uri, text);
    liveVersions.set(uri, version);
    getDiagnosticRefreshService().markDocumentOpen(uri);
    await dispatcher.dispatch(
      'documentOpen',
      withDocumentSessionEpoch(docEvent(uri, version, text)) as never,
    );
  };

  const change = async (uri: string, version: number, text: string) => {
    liveContent.set(uri, text);
    liveVersions.set(uri, version);
    await dispatcher.dispatch(
      'documentChange',
      withDocumentSessionEpoch(docEvent(uri, version, text)) as never,
    );
  };

  const pullMessages = async (uri: string): Promise<string[]> => {
    getDiagnosticRefreshService().markDiagnosticRequested(uri);
    const result = (await dispatcher.dispatch('diagnostics', {
      textDocument: { uri },
    } as never)) as
      Array<{ message: string }> | { items?: Array<{ message: string }> };
    const items = Array.isArray(result) ? result : (result?.items ?? []);
    return items.map((item) => item.message);
  };

  const ownerTable = async (uri: string) => {
    const res = (await dispatcher.queryDataOwner('QuerySymbolSubset', {
      uris: [uri],
      includeEntries: true,
    })) as {
      entries: Record<
        string,
        {
          metadata?: { documentVersion?: number };
          symbols: Array<{
            name: string;
            kind: string;
            returnType?: { name?: string };
          }>;
        } | null
      >;
    };
    const entry = res.entries?.[uri];
    return {
      version: entry?.metadata?.documentVersion,
      returnType: entry?.symbols.find(
        (symbol) => symbol.kind === 'method' && symbol.name === 'm',
      )?.returnType?.name,
    };
  };

  const waitForOwnerVersion = (uri: string, version: number) =>
    expect
      .poll(async () => (await ownerTable(uri)).version, {
        timeout: 60_000,
        interval: 100,
      })
      .toBe(version);

  /** Open v1, pull it, and let its background enrichment settle. */
  const openSettled = async (uri: string, text: string) => {
    await open(uri, 1, text);
    await waitForOwnerVersion(uri, 1);
    await pullMessages(uri);
    await sleep(1500);
  };

  it('an immediate pull after an edit does not report errors from the previous version', async () => {
    const uri = 'file:///freshness/StaleClean.cls';
    await openSettled(uri, classSource('StaleClean', VOID_EMPTY, 10));

    await change(uri, 2, classSource('StaleClean', INTEGER_RETURNING, 10));

    expect(await pullMessages(uri)).not.toContain(VOID_RETURN);
  }, 120_000);

  it('an immediate pull after fixing an error does not keep the fixed error', async () => {
    const uri = 'file:///freshness/StaleFixed.cls';
    await openSettled(uri, classSource('StaleFixed', VOID_RETURNING, 10));
    expect(await pullMessages(uri)).toContain(VOID_RETURN);

    await change(uri, 2, classSource('StaleFixed', INTEGER_RETURNING, 10));

    expect(await pullMessages(uri)).not.toContain(VOID_RETURN);
  }, 120_000);

  it('asks the client to re-pull when the edited version compile commits', async () => {
    const uri = 'file:///freshness/CompileRefresh.cls';
    await openSettled(uri, classSource('CompileRefresh', VOID_EMPTY, 10));
    const sinceChange = events.length;

    await change(uri, 2, classSource('CompileRefresh', INTEGER_RETURNING, 10));
    await waitForOwnerVersion(uri, 2);

    await expect
      .poll(() => events.slice(sinceChange), { timeout: 10_000 })
      .toEqual(
        expect.arrayContaining([
          {
            kind: 'invalidate',
            uri,
            documentVersion: 2,
            reason: 'lifecycle-compile',
          },
          { kind: 'refresh' },
        ]),
      );
  }, 120_000);

  it('a request-worker write-back never replaces the new version with the previous version declarations', async () => {
    // Large enough that the owner's v2 compile is still in flight when the
    // request worker loads the owner's (full-detail, v1) table for the pull.
    const uri = 'file:///freshness/StaleWriteBack.cls';
    await openSettled(uri, classSource('StaleWriteBack', VOID_EMPTY, 3000));

    await change(
      uri,
      2,
      classSource('StaleWriteBack', INTEGER_RETURNING, 3000),
    );
    expect(await pullMessages(uri)).not.toContain(VOID_RETURN);
    await waitForOwnerVersion(uri, 2);
    // Give the pull's background enrichment time to attempt its write-back.
    await sleep(5000);

    await expect(ownerTable(uri)).resolves.toEqual({
      version: 2,
      returnType: 'Integer',
    });
    expect(await pullMessages(uri)).not.toContain(VOID_RETURN);
  }, 180_000);
});
