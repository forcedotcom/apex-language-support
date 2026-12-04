/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

/**
 * Workspace file operations (workspace/didDeleteFiles, didRenameFiles,
 * didCreateFiles) through the live worker topology (W-23631139).
 *
 * The coordinator routes each operation to the data owner, which evicts the
 * URIs from the authoritative store and graph on its write queue and reports
 * the evicted list; the coordinator then broadcasts EvictFiles to every
 * request-pool worker so none keeps resolving against the deleted file.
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
  LoggerInterface,
  type WorkerRole,
} from '@salesforce/apex-lsp-shared';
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

const stubConnection = {
  sendRequest: async () => null,
  sendNotification: async () => undefined,
};

type Dispatcher = ReturnType<typeof makeWorkerDispatcher>;
type Entry = {
  uri: string;
  content: string;
  languageId: string;
  version: number;
};

const UTIL_URI = 'file:///ws/classes/FoUtil.cls';
const UTIL_SRC = `public class FoUtil {
    public String greet(String input) {
        return input;
    }
}`;
const CALLER_A_URI = 'file:///ws/classes/FoCallerA.cls';
const CALLER_A_SRC = `public class FoCallerA {
    public String run() {
        FoUtil u = new FoUtil();
        return u.greet('a');
    }
}`;
const CALLER_B_URI = 'file:///ws/classes/FoCallerB.cls';
const CALLER_B_SRC = `public class FoCallerB {
    public void run() {
        FoUtil u = new FoUtil();
        String x = u.greet('b');
    }
}`;

const entry = (uri: string, content: string, version = 1): Entry => ({
  uri,
  content,
  languageId: 'apex',
  version,
});

const ENTRIES: Entry[] = [
  entry(UTIL_URI, UTIL_SRC),
  entry(CALLER_A_URI, CALLER_A_SRC),
  entry(CALLER_B_URI, CALLER_B_SRC),
];

const SOURCES: Record<string, string> = Object.fromEntries(
  ENTRIES.map((e) => [e.uri, e.content]),
);

const locationUris = (result: unknown): string[] =>
  (Array.isArray(result) ? result : result ? [result] : []).map(
    (loc: { uri?: string; targetUri?: string }) =>
      loc.uri ?? loc.targetUri ?? '',
  );

async function withTopology<T>(
  logger: LoggerInterface,
  body: (dispatcher: Dispatcher) => Promise<T>,
): Promise<T> {
  const scope = Effect.runSync(Scope.make());
  try {
    const dispatcher = await Effect.runPromise(
      Effect.provideService(
        Effect.gen(function* () {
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
            (uri) => SOURCES[uri],
          );
          const resourceLoaderProxy = topology.resourceLoader
            ? new ResourceLoaderProxy(topology.resourceLoader, logger)
            : undefined;
          new CoordinatorAssistanceMediator(
            createPrimaryAssistanceHandler({
              connection: stubConnection,
              logger,
              getResourceLoaderProxy: () => resourceLoaderProxy,
            }),
            logger,
            (method, params) => d.queryDataOwner(method, params),
          ).attachToWorkers(
            getRawWorkers(),
            getAssistancePorts(),
            getWorkerNames(),
          );
          yield* runRemoteStdlibWarmupPhase(topology, 1);
          return d;
        }),
        Scope.Scope,
        scope,
      ),
    );
    return await body(dispatcher);
  } finally {
    await Effect.runPromise(Scope.close(scope, Exit.void));
    clearRawWorkers();
  }
}

async function loadWorkspace(
  dispatcher: Dispatcher,
  sessionId: string,
  entries: Entry[],
): Promise<void> {
  await dispatcher.createBatchIngestionDispatcher()(sessionId, entries);
  await dispatcher.createDataOwnerCompileDispatcher()({ sessionId, entries });
}

async function candidateUris(
  dispatcher: Dispatcher,
  symbolName: string,
): Promise<string[]> {
  const res = (await dispatcher.queryDataOwner('FindOccurrenceCandidates', {
    symbolName,
    skipTextFilter: true,
  })) as { candidates: Array<{ uri: string }> };
  return res.candidates.map((c) => c.uri);
}

async function ownerEntries(
  dispatcher: Dispatcher,
  uris: string[],
): Promise<Record<string, unknown>> {
  const res = (await dispatcher.queryDataOwner('QuerySymbolSubset', {
    uris,
    includeEntries: true,
  })) as { entries: Record<string, unknown> };
  return res.entries;
}

describe('workspace file operations through the worker topology (W-23631139)', () => {
  let logger: LoggerInterface;

  beforeAll(() => {
    enableConsoleLogging();
    setLogLevel(LOG_LEVEL);
    logger = getLogger();
  });

  afterEach(() => {
    clearRawWorkers();
  });

  it('load → delete: FindOccurrenceCandidates and references exclude the deleted file', async () => {
    await withTopology(logger, async (dispatcher) => {
      await loadWorkspace(dispatcher, 'fo-delete', ENTRIES);
      const references = () =>
        dispatcher.dispatch('references', {
          textDocument: { uri: CALLER_A_URI },
          position: { line: 2, character: 8 }, // on `FoUtil` usage
          context: { includeDeclaration: true },
        } as never);

      expect(await candidateUris(dispatcher, 'FoUtil')).toContain(CALLER_B_URI);
      expect(locationUris(await references())).toContain(CALLER_B_URI);

      const outcome = await dispatcher.dispatch('filesDeleted', {
        files: [{ uri: CALLER_B_URI }],
      });

      expect(outcome.evictedUris).toEqual([CALLER_B_URI]);
      expect(await candidateUris(dispatcher, 'FoUtil')).not.toContain(
        CALLER_B_URI,
      );
      expect(
        (await ownerEntries(dispatcher, [CALLER_B_URI]))[CALLER_B_URI],
      ).toBeFalsy();
      const after = locationUris(await references());
      expect(after).not.toContain(CALLER_B_URI);
      expect(after).toContain(CALLER_A_URI);

      // Idempotent: deleting it again (and an unknown URI) is a no-op.
      await expect(
        dispatcher.dispatch('filesDeleted', {
          files: [{ uri: CALLER_B_URI }, { uri: 'file:///ws/Nope.cls' }],
        }),
      ).resolves.toBeDefined();
    });
  }, 120_000);

  it('query the pool, delete, query again: the pool graph keeps no stale symbols', async () => {
    await withTopology(logger, async (dispatcher) => {
      await loadWorkspace(dispatcher, 'fo-pool', ENTRIES);
      const definition = () =>
        dispatcher.dispatch('definition', {
          textDocument: { uri: CALLER_A_URI },
          position: { line: 2, character: 8 }, // on `FoUtil` usage
        } as never);

      // The pool worker ingests FoUtil's table into its local graph to answer.
      expect(locationUris(await definition())).toContain(UTIL_URI);

      await dispatcher.dispatch('filesDeleted', { files: [{ uri: UTIL_URI }] });

      // Without the EvictFiles relay the pool's persistent local graph would
      // still resolve FoUtil to the deleted file.
      expect(locationUris(await definition())).not.toContain(UTIL_URI);
    });
  }, 120_000);

  it('rename old → new evicts the old URI before the new URI is admitted', async () => {
    await withTopology(logger, async (dispatcher) => {
      await loadWorkspace(dispatcher, 'fo-rename', ENTRIES);
      const renamedUri = 'file:///ws/classes/moved/FoCallerB.cls';

      const outcome = await dispatcher.dispatch('filesRenamed', {
        files: [{ oldUri: CALLER_B_URI, newUri: renamedUri }],
      });

      expect(outcome.evictedUris).toEqual([CALLER_B_URI]);
      expect(outcome.admittedUris).toEqual([renamedUri]);
      expect(await candidateUris(dispatcher, 'FoUtil')).not.toContain(
        CALLER_B_URI,
      );

      // Contract: the new URI's content arrives as a one-file ingest + compile.
      await loadWorkspace(dispatcher, 'fo-rename-new', [
        entry(renamedUri, CALLER_B_SRC),
      ]);
      expect(await candidateUris(dispatcher, 'FoUtil')).toContain(renamedUri);
      expect(await ownerEntries(dispatcher, [renamedUri])).toHaveProperty(
        renamedUri,
      );
    });
  }, 120_000);

  it('a field rename after a file rename edits the consumer at its new URI only', async () => {
    const MODEL_URI = 'file:///ws/classes/FoModel.cls';
    const MODEL_SRC = `public class FoModel {
    public Integer weight = 0;
}`;
    const CONSUMER_URI = 'file:///ws/classes/FoConsumer.cls';
    const MOVED_URI = 'file:///ws/classes/FoConsumerMoved.cls';
    const CONSUMER_SRC = `public class FoConsumer {
    public Integer read() {
        FoModel model = new FoModel();
        return model.weight;
    }
}`;
    await withTopology(logger, async (dispatcher) => {
      // Never opened: both files come from workspace ingestion only.
      await loadWorkspace(dispatcher, 'fo-field-load', [
        entry(MODEL_URI, MODEL_SRC),
        entry(CONSUMER_URI, CONSUMER_SRC),
      ]);
      await dispatcher.dispatch('filesRenamed', {
        files: [{ oldUri: CONSUMER_URI, newUri: MOVED_URI }],
      });
      // The client's post-rename push of the new URI's disk text.
      await loadWorkspace(dispatcher, 'fo-field-push', [
        entry(MOVED_URI, CONSUMER_SRC),
      ]);
      await dispatcher.dispatch('documentOpen', {
        document: {
          uri: MODEL_URI,
          languageId: 'apex',
          version: 1,
          getText: () => MODEL_SRC,
        },
        textDocument: { uri: MODEL_URI },
        text: MODEL_SRC,
      } as never);

      const edit = (await dispatcher.dispatch('rename', {
        textDocument: { uri: MODEL_URI },
        position: { line: 1, character: 20 }, // on `weight`
        newName: 'mass',
        content: MODEL_SRC,
      } as never)) as {
        changes?: Record<string, Array<{ newText: string }>>;
      } | null;

      expect(edit?.changes?.[MODEL_URI]?.length).toBeGreaterThan(0);
      expect(edit?.changes?.[MOVED_URI]?.length).toBe(1);
      expect(edit?.changes?.[CONSUMER_URI]).toBeUndefined();
    });
  }, 120_000);

  it('case-only rename keeps the new URI', async () => {
    await withTopology(logger, async (dispatcher) => {
      await loadWorkspace(dispatcher, 'fo-case', ENTRIES);
      const lowerUri = 'file:///ws/classes/focallerb.cls';

      await dispatcher.dispatch('filesRenamed', {
        files: [{ oldUri: CALLER_B_URI, newUri: lowerUri }],
      });
      await loadWorkspace(dispatcher, 'fo-case-new', [
        entry(lowerUri, CALLER_B_SRC),
      ]);

      const uris = await candidateUris(dispatcher, 'FoUtil');
      expect(uris).toContain(lowerUri);
      expect(uris).not.toContain(CALLER_B_URI);
    });
  }, 120_000);

  it('folder delete evicts every stored URI under the folder, and only those', async () => {
    await withTopology(logger, async (dispatcher) => {
      const inFolder = 'file:///ws/feature/FoInFolder.cls';
      const nested = 'file:///ws/feature/sub/FoNested.cls';
      const sibling = 'file:///ws/feature2/FoSibling.cls';
      await loadWorkspace(dispatcher, 'fo-folder', [
        entry(inFolder, 'public class FoInFolder { FoUtil u; }'),
        entry(nested, 'public class FoNested { FoUtil u; }'),
        entry(sibling, 'public class FoSibling { FoUtil u; }'),
        entry(UTIL_URI, UTIL_SRC),
      ]);

      const outcome = await dispatcher.dispatch('filesDeleted', {
        files: [{ uri: 'file:///ws/feature' }],
      });

      expect([...outcome.evictedUris].sort()).toEqual(
        ['file:///ws/feature', inFolder, nested].sort(),
      );
      const uris = await candidateUris(dispatcher, 'FoUtil');
      expect(uris).not.toContain(inFolder);
      expect(uris).not.toContain(nested);
      expect(uris).toContain(sibling);
      const folderEntries = await ownerEntries(dispatcher, [inFolder, nested]);
      expect(folderEntries[inFolder]).toBeFalsy();
      expect(folderEntries[nested]).toBeFalsy();
    });
  }, 120_000);

  it('tombstones: a late ingest or change cannot resurrect a deleted file until it is re-created', async () => {
    await withTopology(logger, async (dispatcher) => {
      await loadWorkspace(dispatcher, 'fo-tomb', ENTRIES);
      await dispatcher.dispatch('filesDeleted', {
        files: [{ uri: CALLER_B_URI }],
      });

      // A workspace-load batch read before the delete lands afterwards.
      await loadWorkspace(dispatcher, 'fo-tomb-late', [
        entry(CALLER_B_URI, CALLER_B_SRC),
      ]);
      expect(await candidateUris(dispatcher, 'FoUtil')).not.toContain(
        CALLER_B_URI,
      );

      // A debounced / in-flight change for the deleted file is declined.
      const change = (await dispatcher.dispatch('documentChange', {
        document: {
          uri: CALLER_B_URI,
          languageId: 'apex',
          version: 9,
          getText: () => CALLER_B_SRC,
        },
      } as never)) as { accepted?: boolean };
      expect(change.accepted).toBe(false);
      expect(await candidateUris(dispatcher, 'FoUtil')).not.toContain(
        CALLER_B_URI,
      );

      // Re-created: the following ingest is accepted again.
      const created = await dispatcher.dispatch('filesCreated', {
        files: [{ uri: CALLER_B_URI }],
      });
      expect(created.admittedUris).toEqual([CALLER_B_URI]);
      await loadWorkspace(dispatcher, 'fo-tomb-recreated', [
        entry(CALLER_B_URI, CALLER_B_SRC, 2),
      ]);
      expect(await candidateUris(dispatcher, 'FoUtil')).toContain(CALLER_B_URI);
    });
  }, 120_000);

  it('ignores file operations on non-workspace schemes', async () => {
    await withTopology(logger, async (dispatcher) => {
      const outcome = await dispatcher.dispatch('filesDeleted', {
        files: [
          { uri: 'apexlib://resources/StandardApexLibrary/System/String.cls' },
          { uri: 'apex-sobject://Account.cls' },
          { uri: 'sf-org-metadata:/org/classes/Foo.cls' },
        ],
      });
      expect(outcome.evictedUris).toEqual([]);
    });
  }, 120_000);
});
