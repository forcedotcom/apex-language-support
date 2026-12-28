/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

/**
 * find-references through the live worker topology (W-22692429 / 6.13).
 *
 * EnrichmentRoundTrip.node.test.ts proves the references round-trip COMPLETES
 * (a result comes back rather than hanging on an unsettled assistance call).
 * This test goes one step further — the 6.13 deliverable — and asserts the
 * RESULT COUNT: dispatch find-references on a method with known cross-file call
 * sites and verify every call site comes back, across the worker boundary.
 *
 * The path under test is the production one: a request-pool worker handles
 * `references`, reaches OUT over the assistance bus to the coordinator for the
 * symbol subset (dataOwner:QuerySymbolSubset), the cross-file dependents
 * (dataOwner:ResolveDependentUris), and stdlib (resourceLoader:*), then returns
 * the LSP Location[]. The assistance bus is wired exactly as LCSAdapter wires it
 * in production.
 */

import * as path from 'path';
import * as http from 'node:http';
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
  LoggerInterface,
  type WorkerRole,
  type WorkspaceIncompleteReason,
} from '@salesforce/apex-lsp-shared';
import { Effect } from 'effect';
import { vi } from 'vitest';
import { CompilerService } from '@salesforce/apex-lsp-parser-ast';
import { resolveOccurrencesForCursor } from '../../src/worker.platform.shared';
import type { RequestServices } from '@salesforce/apex-lsp-compliant-services';
import {
  initCoordinatorTracing,
  shutdownCoordinatorTracing,
} from '../../src/server/coordinatorTracing';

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

// A utility class whose instance method `greet` is called from TWO other files,
// twice in one of them — three cross-file call sites in total. Self-contained
// except for String, which the resource loader serves. Instance calls (vs
// static `RefUtil.greet()`) resolve through the cross-file reverse index; the
// qualified-static call site is a separate, narrower resolution path.
const UTIL_URI = 'file:///test/RefUtil.cls';
const UTIL_SRC = `public class RefUtil {
    public String greet(String input) {
        return input;
    }
}`;

const CALLER_A_URI = 'file:///test/RefCallerA.cls';
const CALLER_A_SRC = `public class RefCallerA {
    public String run() {
        RefUtil u = new RefUtil();
        return u.greet('a');
    }
}`;

const CALLER_B_URI = 'file:///test/RefCallerB.cls';
const CALLER_B_SRC = `public class RefCallerB {
    public void run() {
        RefUtil u = new RefUtil();
        String x = u.greet('b');
        String y = u.greet('c');
    }
}`;

const ALL_ENTRIES = [
  { uri: UTIL_URI, content: UTIL_SRC, languageId: 'apex', version: 1 },
  { uri: CALLER_A_URI, content: CALLER_A_SRC, languageId: 'apex', version: 1 },
  { uri: CALLER_B_URI, content: CALLER_B_SRC, languageId: 'apex', version: 1 },
];

const SOURCES: Record<string, string> = {
  [UTIL_URI]: UTIL_SRC,
  [CALLER_A_URI]: CALLER_A_SRC,
  [CALLER_B_URI]: CALLER_B_SRC,
};

/**
 * Minimal LSP connection stub for the primary handler's catch-all. The
 * self-contained fixture fires no client RPCs; if one does, resolve it benignly
 * so nothing hangs.
 */
const stubConnection = {
  sendRequest: async () => null,
  sendNotification: async () => undefined,
};

/**
 * Wire the assistance bus exactly as LCSAdapter does: real primary handler
 * (coordinator/* + resourceLoader/* via the proxy + catch-all) plus a
 * dataOwnerHandler routing dataOwner:* to the data-owner worker.
 */
function wireProductionMediator(
  topology: WorkerTopology,
  dispatcher: ReturnType<typeof makeWorkerDispatcher>,
  logger: ReturnType<typeof getLogger>,
): CoordinatorAssistanceMediator {
  const resourceLoaderProxy = topology.resourceLoader
    ? new ResourceLoaderProxy(topology.resourceLoader, logger)
    : undefined;
  const mediator = new CoordinatorAssistanceMediator(
    createPrimaryAssistanceHandler({
      connection: stubConnection,
      logger,
      getResourceLoaderProxy: () => resourceLoaderProxy,
    }),
    logger,
    (method, params) => dispatcher.queryDataOwner(method, params),
  );
  mediator.attachToWorkers(
    getRawWorkers(),
    getAssistancePorts(),
    getWorkerNames(),
  );
  return mediator;
}

const toLocations = (
  result: unknown,
): Array<{ uri?: string; targetUri?: string }> =>
  (Array.isArray(result) ? result : result ? [result] : []) as Array<{
    uri?: string;
    targetUri?: string;
  }>;

function makeDelayedParentCollector<T extends { name: string }>(
  spans: T[],
  parentNames: string[],
) {
  const pendingParents: T[] = [];
  let parentExport: ReturnType<typeof setTimeout> | undefined;
  let parentsReleased = false;
  return {
    collect(batch: T[]) {
      for (const span of batch) {
        if (parentNames.includes(span.name) && !parentsReleased)
          pendingParents.push(span);
        else spans.push(span);
      }
      // Reproduce independent exporter ordering: parent batches can arrive
      // after every aggregate child has already reached the collector.
      if (
        !parentExport &&
        spans.filter(
          (span) =>
            span.name.startsWith('references.') ||
            span.name === 'dataOwner.references.occurrences',
        ).length === 6
      ) {
        parentExport = setTimeout(() => {
          parentsReleased = true;
          spans.push(...pendingParents);
        }, 300);
      }
    },
    dispose() {
      if (parentExport) clearTimeout(parentExport);
    },
  };
}

describe('delayed-parent span collector', () => {
  it('releases a parent arriving after the initial delayed release', () => {
    vi.useFakeTimers();
    const spans: Array<{ name: string }> = [];
    const parentNames = [
      'worker.lspRequest.DispatchReferences',
      'worker.dataOwner.FindReferenceOccurrences',
    ];
    const children = [
      'references.cursor.compile',
      'references.cursor.prerequisites',
      'references.cursor.occurrences',
      'references.workspace.query',
      'references.response.assemble',
      'dataOwner.references.occurrences',
    ].map((name) => ({ name }));
    const parents = parentNames.map((name) => ({ name }));
    const collector = makeDelayedParentCollector(spans, parentNames);
    const required = [...children, ...parents];
    const allSpansArrived = () =>
      required.every(({ name }) => spans.some((span) => span.name === name));
    try {
      collector.collect([...children, parents[0]]);
      vi.advanceTimersByTime(299);
      expect(spans).toEqual(children);
      expect(allSpansArrived()).toBe(false);
      vi.advanceTimersByTime(1);
      expect(spans).toEqual([...children, parents[0]]);
      expect(allSpansArrived()).toBe(false);

      collector.collect([parents[1]]);
      expect(allSpansArrived()).toBe(true);
      expect(spans).toEqual(required);
    } finally {
      collector.dispose();
      vi.useRealTimers();
    }
  });
});

describe('references cursor flow', () => {
  afterEach(() => vi.restoreAllMocks());

  it('preserves the exported async cursor flow no-text early return', async () => {
    const compile = vi.spyOn(CompilerService.prototype, 'compile');
    expect(
      await resolveOccurrencesForCursor({} as RequestServices, {
        textDocument: { uri: CALLER_A_URI },
        position: { line: 2, character: 8 },
      }),
    ).toBeNull();
    expect(compile).not.toHaveBeenCalled();
  });
});

describe('find-references through the worker topology (location count)', () => {
  let logger: LoggerInterface;

  beforeAll(() => {
    enableConsoleLogging();
    setLogLevel(LOG_LEVEL);
    logger = getLogger();
  });

  afterEach(() => {
    clearRawWorkers();
  });

  it('returns every cross-file usage of a type through the worker boundary', async () => {
    const spans: Array<{
      name: string;
      traceId: string;
      spanId: string;
      parentSpanId?: string;
      attributes: Array<{
        key: string;
        value: {
          intValue?: string;
          doubleValue?: number;
          stringValue?: string;
          boolValue?: boolean;
        };
      }>;
    }> = [];
    const parentNames = [
      'worker.lspRequest.DispatchReferences',
      'worker.dataOwner.FindReferenceOccurrences',
    ];
    const delayedParents = makeDelayedParentCollector(spans, parentNames);
    const collector = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk) => chunks.push(chunk));
      req.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        for (const resource of body.resourceSpans ?? []) {
          for (const scope of resource.scopeSpans ?? []) {
            delayedParents.collect(scope.spans ?? []);
          }
        }
        res.writeHead(200);
        res.end();
      });
    });
    await new Promise<void>((resolve) =>
      collector.listen(0, '127.0.0.1', resolve),
    );
    const address = collector.address();
    if (!address || typeof address === 'string')
      throw new Error('No collector port');
    // LCSAdapter initializes coordinator tracing in production; without its
    // propagator/context manager the assistance mediator cannot relay trace IDs.
    initCoordinatorTracing(`http://127.0.0.1:${address.port}`);
    try {
      const program = Effect.gen(function* () {
        const topology = yield* initializeTopology({
          poolSize: 1,
          enableResourceLoader: true,
          logger,
          logLevel: LOG_LEVEL,
          compilationPoolSize: COMPILATION_POOL_SIZE,
          compilationConcurrency: 1,
          workerLayerFactory,
          spanCollectorUrl: `http://127.0.0.1:${address.port}`,
        });
        const dispatcher = makeWorkerDispatcher(
          topology,
          logger,
          (uri) => SOURCES[uri],
        );
        wireProductionMediator(topology, dispatcher, logger);
        yield* runRemoteStdlibWarmupPhase(topology, 1);

        // Cold-open the declaring file (the data-owner holds RefUtil's symbols),
        // then load the workspace so the callers' cross-file method-call edges
        // enter the data-owner reverse index.
        yield* Effect.promise(() =>
          dispatcher.dispatch('documentOpen', {
            document: {
              uri: UTIL_URI,
              languageId: 'apex',
              version: 1,
              getText: () => UTIL_SRC,
            },
            textDocument: { uri: UTIL_URI },
            text: UTIL_SRC,
          }),
        );

        const ingest = dispatcher.createBatchIngestionDispatcher();
        const compile = dispatcher.createDataOwnerCompileDispatcher();
        yield* Effect.promise(() => ingest('wf-refs-count', ALL_ENTRIES));
        yield* Effect.promise(() =>
          compile({ sessionId: 'wf-refs-count', entries: ALL_ENTRIES }),
        );

        // find-references on the `RefUtil` TYPE usage in caller A — the cursor is
        // on `RefUtil` in `RefUtil u = new RefUtil()` (line 2). find-references
        // invoked from a usage resolves the cursor to the declared type, then the
        // data-owner reverse index yields every cross-file usage. The dispatch
        // threads the caller's document text so the pool worker's storage can map
        // the position to a symbol.
        const result = yield* Effect.promise(() =>
          dispatcher.dispatch('references', {
            textDocument: { uri: CALLER_A_URI },
            position: { line: 2, character: 8 }, // on `RefUtil` in `RefUtil u = ...`
            context: { includeDeclaration: true },
          }),
        );

        const expected = [
          'references.cursor.compile',
          'references.cursor.prerequisites',
          'references.cursor.occurrences',
          'references.workspace.query',
          'references.response.assemble',
          'dataOwner.references.occurrences',
        ];
        const deadline = Date.now() + 10_000;
        const required = [...expected, ...parentNames];
        while (
          !required.every((name) => spans.some((span) => span.name === name)) &&
          Date.now() < deadline
        ) {
          yield* Effect.sleep('100 millis');
        }
        expect(
          required.filter((name) => !spans.some((span) => span.name === name)),
        ).toEqual([]);
        expect(
          spans
            .filter((span) => expected.includes(span.name))
            .map((span) => span.name)
            .sort(),
        ).toEqual([...expected].sort());
        const attrs = (name: string) =>
          Object.fromEntries(
            spans
              .find((span) => span.name === name)!
              .attributes.map(({ key, value }) => [
                key,
                value.intValue !== undefined
                  ? Number(value.intValue)
                  : (value.doubleValue ?? value.stringValue ?? value.boolValue),
              ]),
          );
        // Occurrences come from parser-built tables: the cursor file's own
        // full-detail table (RefCallerA: two `RefUtil` usages) and the data
        // owner's held tables for every other file (RefCallerB: two usages).
        expect(attrs('references.cursor.occurrences')).toMatchObject({
          'references.occurrence_count': 2,
          'references.outcome': 'scanned',
        });
        expect(attrs('references.workspace.query')).toMatchObject({
          'references.occurrence_count': 2,
          'references.incomplete_count': 0,
          'references.degraded_count': 0,
          'references.outcome': 'complete',
        });
        // Find-references no longer discovers candidates by scanning text.
        expect(
          spans.some(
            (span) => span.name === 'worker.dataOwner.FindOccurrenceCandidates',
          ),
        ).toBe(false);
        expect(attrs('references.response.assemble')).toMatchObject({
          'references.location_count': 5,
          'references.duplicate_location_count': 0,
          'references.declaration_requested': true,
          'references.declaration_found': true,
          'references.declaration_outcome': 'added',
          'references.outcome': 'assembled',
        });
        expect(attrs('dataOwner.references.occurrences')).toMatchObject({
          'references.document_count': 3,
          'references.scanned_table_count': 2,
          'references.occurrence_count': 2,
          'references.scan_ms': expect.any(Number),
          'data_owner.queue_wait_ms': expect.any(Number),
          'data_owner.queue_depth': expect.any(Number),
          'data_owner.queue_lane': 'read',
        });
        const aggregate = spans.filter((span) => expected.includes(span.name));
        const requestSpan = spans.find(
          (span) => span.name === 'worker.lspRequest.DispatchReferences',
        );
        expect(requestSpan).toBeDefined();
        // Cross-worker continuity is not currently provided on this production
        // assistance path, even with coordinator tracing initialized: the
        // request-pool/data-owner traces observed during the regression were
        // 06bb09d7cd23f528aa4321f97fdef76e / af30e60ea681d021554654172dfe3ac6.
        // Assert actual worker-local ancestry below, not a false shared trace.
        for (const span of aggregate) {
          const parent =
            span.name === 'dataOwner.references.occurrences'
              ? spans.find(
                  (candidate) =>
                    candidate.name ===
                    'worker.dataOwner.FindReferenceOccurrences',
                )
              : requestSpan;
          expect(parent).toBeDefined();
          expect(span.traceId).toBe(parent!.traceId);
          expect(span.parentSpanId).toBe(parent!.spanId);
          expect(span.parentSpanId).toBeTruthy();
          for (const { key, value } of span.attributes) {
            expect(key).not.toMatch(/uri|target|error|source/);
            expect(
              Object.keys(value).every((type) =>
                [
                  'intValue',
                  'doubleValue',
                  'stringValue',
                  'boolValue',
                ].includes(type),
              ),
            ).toBe(true);
            if (value.stringValue)
              expect(value.stringValue).not.toMatch(
                /RefUtil|RefCaller|file:\/\/|public class/,
              );
          }
        }
        expect(
          spans.filter((span) => span.name.startsWith('references.')),
        ).toHaveLength(5);
        return { result };
      }).pipe(Effect.scoped);

      const { result } = await Effect.runPromise(program);
      logger.debug(`[D2] ${JSON.stringify(result)}`);

      const locations = toLocations(result);
      const uris = locations.map((l) => l.uri ?? l.targetUri ?? '');
      logger.debug(
        `[refs-topology] count=${locations.length} uris=${JSON.stringify(uris)}`,
      );

      // The crux: every cross-file usage of the RefUtil type comes back through
      // the worker boundary, not just a single collapsed result.
      //   - RefCallerA: two type usages (`RefUtil u`, `new RefUtil()`)
      //   - RefCallerB: two type usages
      //   - RefUtil:    the declaration (includeDeclaration: true)
      expect(locations.length).toBeGreaterThanOrEqual(3);
      expect(uris.some((u) => u.includes('RefCallerA'))).toBe(true);
      expect(uris.some((u) => u.includes('RefCallerB'))).toBe(true);
      expect(locations).toHaveLength(5);
    } finally {
      await shutdownCoordinatorTracing();
      delayedParents.dispose();
      await new Promise<void>((resolve) => collector.close(() => resolve()));
    }
  }, 120_000);

  it('returns the same count on a repeat request after an intervening documentChange (W-23272674)', async () => {
    // Regression: find-references was not idempotent. A documentChange used to
    // leave the edited file without a usable stored document/table (the
    // write-back merges symbols but never restored text), so any file edited
    // since the last full workspace ingest silently dropped out of the result
    // and its call sites vanished from the second request.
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
        (uri) => SOURCES[uri],
      );
      wireProductionMediator(topology, dispatcher, logger);
      yield* runRemoteStdlibWarmupPhase(topology, 1);

      yield* Effect.promise(() =>
        dispatcher.dispatch('documentOpen', {
          document: {
            uri: UTIL_URI,
            languageId: 'apex',
            version: 1,
            getText: () => UTIL_SRC,
          },
          textDocument: { uri: UTIL_URI },
          text: UTIL_SRC,
        }),
      );

      const ingest = dispatcher.createBatchIngestionDispatcher();
      const compile = dispatcher.createDataOwnerCompileDispatcher();
      yield* Effect.promise(() => ingest('wf-refs-idem', ALL_ENTRIES));
      yield* Effect.promise(() =>
        compile({ sessionId: 'wf-refs-idem', entries: ALL_ENTRIES }),
      );

      const dispatchRefs = () =>
        Effect.promise(() =>
          dispatcher.dispatch('references', {
            textDocument: { uri: CALLER_A_URI },
            position: { line: 2, character: 8 }, // on `RefUtil` usage in caller A
            context: { includeDeclaration: true },
          }),
        );

      const first = yield* dispatchRefs();

      // A caller file is edited (content unchanged, new version) — the exact
      // event that used to blank RefCallerB's stored text on the data-owner.
      yield* Effect.promise(() =>
        dispatcher.dispatch('documentChange', {
          document: {
            uri: CALLER_B_URI,
            languageId: 'apex',
            version: 2,
            getText: () => CALLER_B_SRC,
          },
          textDocument: { uri: CALLER_B_URI },
          text: CALLER_B_SRC,
        }),
      );

      const second = yield* dispatchRefs();

      return { first, second };
    }).pipe(Effect.scoped);

    const { first, second } = await Effect.runPromise(program);

    const firstUris = toLocations(first).map((l) => l.uri ?? l.targetUri ?? '');
    const secondUris = toLocations(second).map(
      (l) => l.uri ?? l.targetUri ?? '',
    );
    logger.debug(
      `[refs-topology:idempotent] first=${firstUris.length} second=${secondUris.length}`,
    );

    // The second request must return the same locations as the first — in
    // particular RefCallerB (the edited file) must still contribute its usages.
    expect(secondUris.length).toBe(firstUris.length);
    expect(secondUris.some((u) => u.includes('RefCallerB'))).toBe(true);
    expect(secondUris.some((u) => u.includes('RefCallerA'))).toBe(true);
  }, 120_000);

  it('surfaces a cross-file usage whose casing differs from the declaration (W-23631075)', async () => {
    // Apex identifiers are case-insensitive, so a caller that writes
    // `u.GREET(...)` references the same method as the `greet` declaration.
    // Occurrence matching case-folds, so the differently-cased call site must
    // come back.
    const DECL_URI = 'file:///test/CaseDeclUtil.cls';
    const DECL_SRC = `public class CaseDeclUtil {
    public String greet(String input) {
        return input;
    }
}`;
    // Caller references the method with a DIFFERENT casing (`GREET`).
    const CASE_CALLER_URI = 'file:///test/CaseCaller.cls';
    const CASE_CALLER_SRC = `public class CaseCaller {
    public String run() {
        CaseDeclUtil u = new CaseDeclUtil();
        return u.GREET('a');
    }
}`;
    const CASE_ENTRIES = [
      { uri: DECL_URI, content: DECL_SRC, languageId: 'apex', version: 1 },
      {
        uri: CASE_CALLER_URI,
        content: CASE_CALLER_SRC,
        languageId: 'apex',
        version: 1,
      },
    ];
    const CASE_SOURCES: Record<string, string> = {
      [DECL_URI]: DECL_SRC,
      [CASE_CALLER_URI]: CASE_CALLER_SRC,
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
      const dispatcher = makeWorkerDispatcher(
        topology,
        logger,
        (uri) => CASE_SOURCES[uri],
      );
      wireProductionMediator(topology, dispatcher, logger);
      yield* runRemoteStdlibWarmupPhase(topology, 1);

      yield* Effect.promise(() =>
        dispatcher.dispatch('documentOpen', {
          document: {
            uri: DECL_URI,
            languageId: 'apex',
            version: 1,
            getText: () => DECL_SRC,
          },
          textDocument: { uri: DECL_URI },
          text: DECL_SRC,
        }),
      );

      const ingest = dispatcher.createBatchIngestionDispatcher();
      const compile = dispatcher.createDataOwnerCompileDispatcher();
      yield* Effect.promise(() => ingest('wf-refs-case', CASE_ENTRIES));
      yield* Effect.promise(() =>
        compile({ sessionId: 'wf-refs-case', entries: CASE_ENTRIES }),
      );

      // Cursor on the `greet` DECLARATION (line 1, char 18). The target name
      // resolves to `greet`; the caller's table holds a call spelled `GREET`.
      const result = yield* Effect.promise(() =>
        dispatcher.dispatch('references', {
          textDocument: { uri: DECL_URI },
          position: { line: 1, character: 18 },
          context: { includeDeclaration: false },
        }),
      );

      return { result };
    }).pipe(Effect.scoped);

    const { result } = await Effect.runPromise(program);

    const locations = toLocations(result);
    const uris = locations.map((l) => l.uri ?? l.targetUri ?? '');
    logger.debug(
      `[refs-topology:case-insensitive] count=${locations.length} uris=${JSON.stringify(uris)}`,
    );

    // The differently-cased call site in CaseCaller must come back.
    expect(uris.some((u) => u.includes('CaseCaller'))).toBe(true);

    // Assert the EXACT range of the differently-cased `GREET` occurrence, not
    // just that the file is present. In CaseCaller.cls the call sits on
    //   `        return u.GREET('a');`  (LSP line 3)
    // where `GREET` begins at 0-based character 17 (8-space indent + `return ` +
    // `u.`) and spans 5 characters, ending at character 22.
    const caseCallerRefs = locations.filter((l) =>
      (l.uri ?? l.targetUri ?? '').includes('CaseCaller'),
    );
    expect(caseCallerRefs).toHaveLength(1);
    expect((caseCallerRefs[0] as { range?: unknown }).range).toMatchObject({
      start: { line: 3, character: 17 },
      end: { line: 3, character: 22 },
    });
  }, 120_000);

  it('omits the declaration when includeDeclaration is false', async () => {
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
        (uri) => SOURCES[uri],
      );
      wireProductionMediator(topology, dispatcher, logger);
      yield* runRemoteStdlibWarmupPhase(topology, 1);

      yield* Effect.promise(() =>
        dispatcher.dispatch('documentOpen', {
          document: {
            uri: UTIL_URI,
            languageId: 'apex',
            version: 1,
            getText: () => UTIL_SRC,
          },
          textDocument: { uri: UTIL_URI },
          text: UTIL_SRC,
        }),
      );

      const ingest = dispatcher.createBatchIngestionDispatcher();
      const compile = dispatcher.createDataOwnerCompileDispatcher();
      yield* Effect.promise(() => ingest('wf-refs-nodecl', ALL_ENTRIES));
      yield* Effect.promise(() =>
        compile({ sessionId: 'wf-refs-nodecl', entries: ALL_ENTRIES }),
      );

      const result = yield* Effect.promise(() =>
        dispatcher.dispatch('references', {
          textDocument: { uri: CALLER_A_URI },
          position: { line: 2, character: 8 }, // on `RefUtil` usage in caller A
          context: { includeDeclaration: false },
        }),
      );

      return { result };
    }).pipe(Effect.scoped);

    const { result } = await Effect.runPromise(program);

    const locations = toLocations(result);
    const uris = locations.map((l) => l.uri ?? l.targetUri ?? '');
    logger.debug(
      `[refs-topology:no-decl] count=${locations.length} uris=${JSON.stringify(uris)}`,
    );

    // The usages still resolve cross-file; the type declaration in RefUtil is
    // suppressed. Every returned location is a usage in a caller file.
    expect(locations.length).toBeGreaterThanOrEqual(3);
    const declHit = locations.find((l) => {
      const u = l.uri ?? l.targetUri ?? '';
      // The declaration sits on line 0 (LSP) of RefUtil.cls; a usage never does.
      const range = (l as { range?: { start?: { line?: number } } }).range;
      return u.includes('RefUtil.cls') && range?.start?.line === 0;
    });
    // includeDeclaration:false → the RefUtil type declaration line is excluded.
    expect(declHit).toBeUndefined();
  }, 120_000);

  it('ignores comments and string literals that mention the method name', async () => {
    const NOISY_URI = 'file:///test/RefNoisy.cls';
    const NOISY_SRC = `public class RefNoisy {
    // greet is only mentioned in this comment
    public String run() {
        String s = 'greet';
        return s;
    }
}`;
    const entries = [
      ...ALL_ENTRIES,
      { uri: NOISY_URI, content: NOISY_SRC, languageId: 'apex', version: 1 },
    ];
    const sources = { ...SOURCES, [NOISY_URI]: NOISY_SRC };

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
        (uri) => sources[uri],
      );
      wireProductionMediator(topology, dispatcher, logger);
      yield* runRemoteStdlibWarmupPhase(topology, 1);

      yield* Effect.promise(() =>
        dispatcher.dispatch('documentOpen', {
          document: {
            uri: UTIL_URI,
            languageId: 'apex',
            version: 1,
            getText: () => UTIL_SRC,
          },
          textDocument: { uri: UTIL_URI },
          text: UTIL_SRC,
        }),
      );
      const ingest = dispatcher.createBatchIngestionDispatcher();
      const compile = dispatcher.createDataOwnerCompileDispatcher();
      yield* Effect.promise(() => ingest('wf-refs-noise', entries));
      yield* Effect.promise(() =>
        compile({ sessionId: 'wf-refs-noise', entries }),
      );

      // Cursor on the `greet` declaration (line 1, char 18).
      return yield* Effect.promise(() =>
        dispatcher.dispatch('references', {
          textDocument: { uri: UTIL_URI },
          position: { line: 1, character: 18 },
          context: { includeDeclaration: false },
        }),
      );
    }).pipe(Effect.scoped);

    const uris = toLocations(await Effect.runPromise(program)).map(
      (l) => l.uri ?? l.targetUri ?? '',
    );
    expect(uris.filter((u) => u.includes('RefNoisy'))).toEqual([]);
    expect(uris.filter((u) => u.includes('RefCallerA'))).toHaveLength(1);
    expect(uris.filter((u) => u.includes('RefCallerB'))).toHaveLength(2);
  }, 120_000);

  it("serves an edited file's calls immediately after documentChange (readiness wait)", async () => {
    const EDITED_SRC = `public class RefCallerB {
    public void run() {
        RefUtil u = new RefUtil();
        String a = u.greet('a');
        String b = u.greet('b');
        String c = u.greet('c');
        String d = u.greet('d');
    }
}`;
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
        (uri) => SOURCES[uri],
      );
      wireProductionMediator(topology, dispatcher, logger);
      yield* runRemoteStdlibWarmupPhase(topology, 1);

      yield* Effect.promise(() =>
        dispatcher.dispatch('documentOpen', {
          document: {
            uri: UTIL_URI,
            languageId: 'apex',
            version: 1,
            getText: () => UTIL_SRC,
          },
          textDocument: { uri: UTIL_URI },
          text: UTIL_SRC,
        }),
      );
      const ingest = dispatcher.createBatchIngestionDispatcher();
      const compile = dispatcher.createDataOwnerCompileDispatcher();
      yield* Effect.promise(() => ingest('wf-refs-edit', ALL_ENTRIES));
      yield* Effect.promise(() =>
        compile({ sessionId: 'wf-refs-edit', entries: ALL_ENTRIES }),
      );

      // Edit RefCallerB (2 -> 4 `greet` calls) and ask for references with no
      // pause: the data owner must wait for the edit's table, not serve the
      // stale one.
      yield* Effect.promise(() =>
        dispatcher.dispatch('documentChange', {
          document: {
            uri: CALLER_B_URI,
            languageId: 'apex',
            version: 2,
            getText: () => EDITED_SRC,
          },
          textDocument: { uri: CALLER_B_URI },
          text: EDITED_SRC,
        }),
      );
      return yield* Effect.promise(() =>
        dispatcher.dispatch('references', {
          textDocument: { uri: UTIL_URI },
          position: { line: 1, character: 18 },
          context: { includeDeclaration: false },
        }),
      );
    }).pipe(Effect.scoped);

    const uris = toLocations(await Effect.runPromise(program)).map(
      (l) => l.uri ?? l.targetUri ?? '',
    );
    expect(uris.filter((u) => u.includes('RefCallerA'))).toHaveLength(1);
    expect(uris.filter((u) => u.includes('RefCallerB'))).toHaveLength(4);
  }, 120_000);

  it('keeps the count unchanged after a hover-triggered full-detail write-back', async () => {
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
        (uri) => SOURCES[uri],
      );
      wireProductionMediator(topology, dispatcher, logger);
      yield* runRemoteStdlibWarmupPhase(topology, 1);

      yield* Effect.promise(() =>
        dispatcher.dispatch('documentOpen', {
          document: {
            uri: UTIL_URI,
            languageId: 'apex',
            version: 1,
            getText: () => UTIL_SRC,
          },
          textDocument: { uri: UTIL_URI },
          text: UTIL_SRC,
        }),
      );
      const ingest = dispatcher.createBatchIngestionDispatcher();
      const compile = dispatcher.createDataOwnerCompileDispatcher();
      yield* Effect.promise(() => ingest('wf-refs-hover', ALL_ENTRIES));
      yield* Effect.promise(() =>
        compile({ sessionId: 'wf-refs-hover', entries: ALL_ENTRIES }),
      );

      const dispatchRefs = () =>
        Effect.promise(() =>
          dispatcher.dispatch('references', {
            textDocument: { uri: UTIL_URI },
            position: { line: 1, character: 18 }, // `greet` declaration
            context: { includeDeclaration: false },
          }),
        );
      const before = yield* dispatchRefs();

      // Hover inside RefCallerB enriches that file to full detail and writes
      // the enriched table back to the data owner.
      yield* Effect.promise(() =>
        dispatcher.dispatch('hover', {
          textDocument: { uri: CALLER_B_URI },
          position: { line: 3, character: 21 }, // `greet` in `u.greet('b')`
        }),
      );
      yield* Effect.sleep('500 millis');

      const after = yield* dispatchRefs();
      return { before, after };
    }).pipe(Effect.scoped);

    const { before, after } = await Effect.runPromise(program);
    const key = (r: unknown) =>
      toLocations(r)
        .map((l) => {
          const loc = l as { uri?: string; range?: { start: unknown } };
          return `${loc.uri}@${JSON.stringify(loc.range?.start)}`;
        })
        .sort();
    expect(key(before)).toHaveLength(3);
    expect(key(after)).toEqual(key(before));
  }, 120_000);

  it('keeps body call sites when a same-version write-back omits occurrence references', async () => {
    // Pool ingests and below-full write-backs omit occurrence references. A
    // same-version table without them must merge into the data owner's table
    // without dropping the method-body call sites find-references reads.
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
        (uri) => SOURCES[uri],
      );
      wireProductionMediator(topology, dispatcher, logger);
      yield* runRemoteStdlibWarmupPhase(topology, 1);

      yield* Effect.promise(() =>
        dispatcher.dispatch('documentOpen', {
          document: {
            uri: UTIL_URI,
            languageId: 'apex',
            version: 1,
            getText: () => UTIL_SRC,
          },
          textDocument: { uri: UTIL_URI },
          text: UTIL_SRC,
        }),
      );
      const ingest = dispatcher.createBatchIngestionDispatcher();
      const compile = dispatcher.createDataOwnerCompileDispatcher();
      yield* Effect.promise(() => ingest('wf-refs-occ-merge', ALL_ENTRIES));
      yield* Effect.promise(() =>
        compile({ sessionId: 'wf-refs-occ-merge', entries: ALL_ENTRIES }),
      );

      const callerBCount = () =>
        Effect.promise(() =>
          dispatcher.dispatch('references', {
            textDocument: { uri: UTIL_URI },
            position: { line: 1, character: 18 }, // `greet` declaration
            context: { includeDeclaration: false },
          }),
        ).pipe(
          Effect.map(
            (r) =>
              toLocations(r).filter((l) =>
                (l.uri ?? l.targetUri ?? '').includes('RefCallerB'),
              ).length,
          ),
        );
      const before = yield* callerBCount();

      const subset = (yield* Effect.promise(() =>
        dispatcher.queryDataOwner('QuerySymbolSubset', {
          uris: [CALLER_B_URI],
          includeEntries: true,
        }),
      )) as {
        entries: Record<string, Record<string, unknown>>;
        versions: Record<string, number>;
      };
      const entry = { ...subset.entries[CALLER_B_URI] };
      delete entry.occurrenceReferences;
      const update = (yield* Effect.promise(() =>
        dispatcher.queryDataOwner('UpdateSymbolSubset', {
          uri: CALLER_B_URI,
          documentVersion: subset.versions[CALLER_B_URI],
          enrichedSymbolTable: entry,
          enrichedDetailLevel: 'protected',
          sourceWorkerId: 'test',
        }),
      )) as { accepted: boolean };

      const after = yield* callerBCount();
      return { before, update, after };
    }).pipe(Effect.scoped);

    const { before, update, after } = await Effect.runPromise(program);
    expect(before).toBe(2);
    expect(update.accepted).toBe(true);
    expect(after).toBe(2);
  }, 120_000);

  it('does not serve a stale table for a re-ingested file until its recompile commits (W-23355599)', async () => {
    // A workspace reload re-stores a changed file's text before its compile
    // commits. The previous table (same client-stamped version 1, no readiness
    // latch) must not be scanned as current: its ranges are dropped and the
    // file counts as incomplete until the new table lands.
    const CHANGED_B_SRC = `public class RefCallerB {
    public void run() {
        // moved down
        // by two lines
        RefUtil u = new RefUtil();
        String x = u.greet('b');
        String y = u.greet('c');
    }
}`;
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
        (uri) => SOURCES[uri],
      );
      wireProductionMediator(topology, dispatcher, logger);
      yield* runRemoteStdlibWarmupPhase(topology, 1);

      yield* Effect.promise(() =>
        dispatcher.dispatch('documentOpen', {
          document: {
            uri: UTIL_URI,
            languageId: 'apex',
            version: 1,
            getText: () => UTIL_SRC,
          },
          textDocument: { uri: UTIL_URI },
          text: UTIL_SRC,
        }),
      );
      const ingest = dispatcher.createBatchIngestionDispatcher();
      const compile = dispatcher.createDataOwnerCompileDispatcher();
      yield* Effect.promise(() => ingest('wf-refs-stale-1', ALL_ENTRIES));
      yield* Effect.promise(() =>
        compile({ sessionId: 'wf-refs-stale-1', entries: ALL_ENTRIES }),
      );

      type Occurrences = {
        occurrences: Array<{
          uri: string;
          identifierRange: { startLine: number };
        }>;
        incompleteCount: number;
      };
      const queryB = (readinessBudgetMs: number) =>
        Effect.promise(
          () =>
            dispatcher.queryDataOwner('FindReferenceOccurrences', {
              symbolName: 'greet',
              symbolKind: 'method',
              excludeUris: [],
              readinessBudgetMs,
            }) as Promise<Occurrences>,
        ).pipe(
          Effect.map((r) => ({
            incompleteCount: r.incompleteCount,
            lines: r.occurrences
              .filter((o) => o.uri === CALLER_B_URI)
              .map((o) => o.identifierRange.startLine)
              .sort((a, b) => a - b),
          })),
        );
      const bLocationLines = () =>
        Effect.promise(() =>
          dispatcher.dispatch('references', {
            textDocument: { uri: UTIL_URI },
            position: { line: 1, character: 18 },
            context: { includeDeclaration: false },
          }),
        ).pipe(
          Effect.map((r) =>
            (
              toLocations(r) as Array<{
                uri?: string;
                range?: { start: { line: number } };
              }>
            )
              .filter((l) => (l.uri ?? '').includes('RefCallerB'))
              .map((l) => l.range!.start.line)
              .sort((a, b) => a - b),
          ),
        );

      const baseline = yield* queryB(2000);
      const baselineLocations = yield* bLocationLines();

      // Re-ingest the changed text (new session, same client version 1) but
      // do NOT compile it yet.
      const changed = [
        {
          uri: CALLER_B_URI,
          content: CHANGED_B_SRC,
          languageId: 'apex',
          version: 1,
        },
      ];
      yield* Effect.promise(() => ingest('wf-refs-stale-2', changed));
      const pending = yield* queryB(200);

      yield* Effect.promise(() =>
        compile({ sessionId: 'wf-refs-stale-2', entries: changed }),
      );
      const settled = yield* queryB(2000);
      const settledLocations = yield* bLocationLines();
      return {
        baseline,
        baselineLocations,
        pending,
        settled,
        settledLocations,
      };
    }).pipe(Effect.scoped);

    const result = await Effect.runPromise(program);
    expect(result.baseline.lines).toHaveLength(2);
    expect(result.baseline.incompleteCount).toBe(0);
    // Stale ranges are withheld and the file is reported incomplete.
    expect(result.pending.lines).toEqual([]);
    expect(result.pending.incompleteCount).toBeGreaterThanOrEqual(1);
    // After the commit only the new ranges remain (shifted down two lines).
    expect(result.settled.incompleteCount).toBe(0);
    expect(result.settled.lines).toEqual(
      result.baseline.lines.map((line) => line + 2),
    );
    expect(result.settledLocations).toEqual(
      result.baselineLocations.map((line) => line + 2),
    );
  }, 120_000);

  it('classifies a clean result partial when the coordinator reports wait-timeout', async () => {
    type SpanAttr = {
      key: string;
      value: { intValue?: string; stringValue?: string; boolValue?: boolean };
    };
    const spans: Array<{ name: string; attributes: SpanAttr[] }> = [];
    const collector = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk) => chunks.push(chunk));
      req.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        for (const resource of body.resourceSpans ?? []) {
          for (const scope of resource.scopeSpans ?? []) {
            spans.push(...(scope.spans ?? []));
          }
        }
        res.writeHead(200);
        res.end();
      });
    });
    await new Promise<void>((resolve) =>
      collector.listen(0, '127.0.0.1', resolve),
    );
    const address = collector.address();
    if (!address || typeof address === 'string')
      throw new Error('No collector port');
    initCoordinatorTracing(`http://127.0.0.1:${address.port}`);
    const queryAttrs = () => {
      const query = spans.filter(
        (span) => span.name === 'references.workspace.query',
      );
      return query.map((span) =>
        Object.fromEntries(
          span.attributes.map(({ key, value }) => [
            key,
            value.intValue !== undefined
              ? Number(value.intValue)
              : (value.stringValue ?? value.boolValue),
          ]),
        ),
      );
    };
    try {
      const program = Effect.gen(function* () {
        const topology = yield* initializeTopology({
          poolSize: 1,
          enableResourceLoader: true,
          logger,
          logLevel: LOG_LEVEL,
          compilationPoolSize: COMPILATION_POOL_SIZE,
          compilationConcurrency: 1,
          workerLayerFactory,
          spanCollectorUrl: `http://127.0.0.1:${address.port}`,
        });
        const dispatcher = makeWorkerDispatcher(
          topology,
          logger,
          (uri) => SOURCES[uri],
        );
        wireProductionMediator(topology, dispatcher, logger);
        yield* runRemoteStdlibWarmupPhase(topology, 1);
        yield* Effect.promise(() =>
          dispatcher.dispatch('documentOpen', {
            document: {
              uri: UTIL_URI,
              languageId: 'apex',
              version: 1,
              getText: () => UTIL_SRC,
            },
            textDocument: { uri: UTIL_URI },
            text: UTIL_SRC,
          }),
        );
        const ingest = dispatcher.createBatchIngestionDispatcher();
        const compile = dispatcher.createDataOwnerCompileDispatcher();
        yield* Effect.promise(() => ingest('wf-refs-reasons', ALL_ENTRIES));
        yield* Effect.promise(() =>
          compile({ sessionId: 'wf-refs-reasons', entries: ALL_ENTRIES }),
        );

        const dispatchRefs = (
          workspaceIncompleteReasons?: readonly WorkspaceIncompleteReason[],
        ) =>
          Effect.promise(() =>
            dispatcher.dispatch('references', {
              textDocument: { uri: CALLER_A_URI },
              position: { line: 2, character: 8 },
              context: { includeDeclaration: true },
              ...(workspaceIncompleteReasons
                ? { workspaceIncompleteReasons }
                : {}),
            }),
          );
        const waitForQuerySpans = (count: number) =>
          Effect.gen(function* () {
            const deadline = Date.now() + 10_000;
            while (queryAttrs().length < count && Date.now() < deadline) {
              yield* Effect.sleep('100 millis');
            }
          });

        // A workspace the data owner fully covers reports complete...
        const clean = yield* dispatchRefs();
        yield* waitForQuerySpans(1);
        // ...but the coordinator's wait-timeout alone makes it partial.
        const flagged = yield* dispatchRefs(['wait-timeout']);
        yield* waitForQuerySpans(2);
        return { clean, flagged };
      }).pipe(Effect.scoped);

      const { clean, flagged } = await Effect.runPromise(program);
      expect(toLocations(flagged)).toHaveLength(toLocations(clean).length);
      const [cleanAttrs, flaggedAttrs] = queryAttrs();
      expect(cleanAttrs).toMatchObject({
        'references.outcome': 'complete',
        'references.coordinator_incomplete_reasons': 'none',
      });
      expect(flaggedAttrs).toMatchObject({
        'references.outcome': 'partial',
        'references.coordinator_incomplete_reasons': 'wait-timeout',
        'references.incomplete_count': 0,
        'references.degraded_count': 0,
      });
    } finally {
      await shutdownCoordinatorTracing();
      await new Promise<void>((resolve) => collector.close(() => resolve()));
    }
  }, 120_000);
});
