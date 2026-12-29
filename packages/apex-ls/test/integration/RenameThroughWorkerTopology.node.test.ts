/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

/**
 * textDocument/rename through the live worker topology.
 *
 * Two deliverables are covered here as the epic progresses:
 *   - Phase 0 (W-23631069): the rename pipe is wired end-to-end across the
 *     worker boundary — `coordinator.dispatch('rename')` → request-pool worker
 *     `DispatchRename` handler → back to the coordinator. A cursor that doesn't
 *     resolve to a renamable local still settles with `null` (LSP "nothing to
 *     rename"), never a throw or a hang.
 *   - renameLocal (W-23631077): a cursor on a local variable / parameter comes
 *     back as a `WorkspaceEdit` whose `changes` rename the declaration and every
 *     scope-bound usage in the one file, produced on the pool via the standalone
 *     parse + scope-aware binding.
 *
 * Mirrors ReferencesThroughWorkerTopology.node.test.ts: rename routes to the
 * request pool (DISPATCH_ROUTING rename: 'requestPool').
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
  LSPConfigurationManager,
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

const UTIL_URI = 'file:///test/RenameTarget.cls';
const UTIL_SRC = `public class RenameTarget {
    public String greet(String input) {
        return input;
    }
}`;

// A class with a local variable `total` (declared + used twice) alongside a
// same-named local `total` in a SIBLING method — the shadowing trap renameLocal
// must not fall into. Renaming compute()'s `total` must leave other()'s alone.
const LOCAL_URI = 'file:///test/RenameLocal.cls';
const LOCAL_SRC = `public class RenameLocal {
    public Integer compute() {
        Integer total = 0;
        total = total + 1;
        return total;
    }
    public Integer other() {
        Integer total = 99;
        return total;
    }
}`;

const SOURCES: Record<string, string> = {
  [UTIL_URI]: UTIL_SRC,
  [LOCAL_URI]: LOCAL_SRC,
};

const stubConnection = {
  sendRequest: async () => null,
  sendNotification: async () => undefined,
};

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

// Share one topology only where every test reads the same stored documents.
// Cases that depend on an empty, partial, or different document store stay scoped
// to their individual tests below.
async function startSharedServer(
  logger: LoggerInterface,
  sources: Record<string, string>,
): Promise<{
  scope: Scope.Closeable;
  dispatcher: ReturnType<typeof makeWorkerDispatcher>;
}> {
  const scope = Effect.runSync(Scope.make());
  try {
    const setup = Effect.gen(function* () {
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

      for (const [uri, source] of Object.entries(sources)) {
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
      }
      return dispatcher;
    });
    const dispatcher = await Effect.runPromise(
      Effect.provideService(setup, Scope.Scope, scope),
    );
    return { scope, dispatcher };
  } catch (error) {
    await Effect.runPromise(Scope.close(scope, Exit.void));
    clearRawWorkers();
    throw error;
  }
}

describe('rename through the worker topology (Phase 0 no-op)', () => {
  let logger: LoggerInterface;
  let activeSharedScope: Scope.Closeable | undefined;

  beforeAll(() => {
    enableConsoleLogging();
    setLogLevel(LOG_LEVEL);
    logger = getLogger();
  });

  afterEach(() => {
    if (!activeSharedScope) {
      clearRawWorkers();
    }
  });

  describe('local rename on one shared server', () => {
    let dispatcher: ReturnType<typeof makeWorkerDispatcher>;

    beforeAll(async () => {
      const fixture = await startSharedServer(logger, SOURCES);
      activeSharedScope = fixture.scope;
      dispatcher = fixture.dispatcher;
    }, 120_000);

    afterAll(async () => {
      if (activeSharedScope) {
        await Effect.runPromise(Scope.close(activeSharedScope, Exit.void));
        activeSharedScope = undefined;
      }
      clearRawWorkers();
    }, 30_000);

    it('routes rename to the request pool and settles with null (Phase 0)', async () => {
      const program = Effect.gen(function* () {
        const canDispatch = dispatcher.canDispatch('rename');
        // Dispatch rename on the `public` modifier keyword — no rename kind
        // claims it, so every resolver returns null. We're proving the request
        // crosses the worker boundary and settles, not the edit. (Method, field
        // and type cursors now produce real WorkspaceEdits, so this uses a
        // keyword cursor to keep asserting the null-settles path.)
        const result = yield* Effect.promise(() =>
          dispatcher.dispatch('rename', {
            textDocument: { uri: UTIL_URI },
            position: { line: 0, character: 2 }, // on `public`
            newName: 'Renamed',
          }),
        );

        return { canDispatch, result };
      }).pipe(Effect.scoped);

      const { canDispatch, result } = await Effect.runPromise(program);
      logger.debug(
        `[rename-topology] canDispatch=${canDispatch} result=${JSON.stringify(result)}`,
      );

      // The pipe is live (rename is pool-dispatchable) and a cursor no rename kind
      // services returns null across the boundary — no throw, no hang.
      expect(canDispatch).toBe(true);
      expect(result).toBeNull();
    }, 120_000);

    it('renames a top-level type with RenameFile ops when the client supports them (W-23631144)', async () => {
      const manager = LSPConfigurationManager.getInstance();
      const previous = manager.getClientCapabilities();
      manager.setClientCapabilities({
        workspace: {
          workspaceEdit: {
            documentChanges: true,
            resourceOperations: ['rename'],
          },
        },
      });
      try {
        const result = (await dispatcher.dispatch('rename', {
          textDocument: { uri: LOCAL_URI },
          position: { line: 0, character: 15 }, // on `RenameLocal`
          newName: 'Renamed',
        })) as {
          documentChanges?: Array<Record<string, unknown>>;
          changes?: unknown;
        } | null;

        expect(result?.changes).toBeUndefined();
        const renames = (result?.documentChanges ?? []).filter(
          (c) => c.kind === 'rename',
        );
        expect(renames).toEqual([
          {
            kind: 'rename',
            oldUri: LOCAL_URI,
            newUri: 'file:///test/Renamed.cls',
          },
          {
            kind: 'rename',
            oldUri: `${LOCAL_URI}-meta.xml`,
            newUri: 'file:///test/Renamed.cls-meta.xml',
          },
        ]);
        const textEdits = (result?.documentChanges ?? []).filter(
          (c) => 'edits' in c,
        );
        expect(textEdits).toHaveLength(1);
      } finally {
        manager.setClientCapabilities(previous);
      }
    }, 120_000);

    it('skips the file rename for a case-only type rename (W-23631144)', async () => {
      const manager = LSPConfigurationManager.getInstance();
      const previous = manager.getClientCapabilities();
      manager.setClientCapabilities({
        workspace: {
          workspaceEdit: {
            documentChanges: true,
            resourceOperations: ['rename'],
          },
        },
      });
      try {
        const result = (await dispatcher.dispatch('rename', {
          textDocument: { uri: LOCAL_URI },
          position: { line: 0, character: 15 }, // on `RenameLocal`
          newName: 'renamelocal',
        })) as {
          documentChanges?: unknown;
          changes?: Record<string, Array<{ newText: string }>>;
        } | null;

        // Same file on a case-insensitive FS: text edits only, no RenameFile.
        expect(result?.documentChanges).toBeUndefined();
        expect(Object.keys(result?.changes ?? {})).toEqual([LOCAL_URI]);
        expect(result?.changes?.[LOCAL_URI][0].newText).toBe('renamelocal');
      } finally {
        manager.setClientCapabilities(previous);
      }
    }, 120_000);

    it('falls back to text-edits-only when the client lacks RenameFile support (W-23631144)', async () => {
      const manager = LSPConfigurationManager.getInstance();
      const previous = manager.getClientCapabilities();
      manager.setClientCapabilities({ workspace: {} });
      try {
        const result = (await dispatcher.dispatch('rename', {
          textDocument: { uri: LOCAL_URI },
          position: { line: 0, character: 15 },
          newName: 'Renamed',
        })) as {
          documentChanges?: unknown;
          changes?: Record<string, Array<{ newText: string }>>;
        } | null;

        expect(result?.documentChanges).toBeUndefined();
        expect(Object.keys(result?.changes ?? {})).toEqual([LOCAL_URI]);
        expect(result?.changes?.[LOCAL_URI][0].newText).toBe('Renamed');
      } finally {
        manager.setClientCapabilities(previous);
      }
    }, 120_000);

    it('renames a local to a WorkspaceEdit, leaving a sibling-scope local untouched (W-23631077)', async () => {
      const program = Effect.gen(function* () {
        // Cursor on compute()'s `total` usage in `return total;` (LSP line 4,
        // char 15). compute()'s `total` is declared line 2 and used on lines 3-4;
        // other()'s unrelated `total` lives on lines 7-8 and must NOT be renamed.
        const result = yield* Effect.promise(() =>
          dispatcher.dispatch('rename', {
            textDocument: { uri: LOCAL_URI },
            position: { line: 4, character: 15 },
            newName: 'renamed',
          }),
        );

        return { result };
      }).pipe(Effect.scoped);

      const { result } = await Effect.runPromise(program);
      logger.debug(`[rename-topology:local] ${JSON.stringify(result)}`);

      // A real WorkspaceEdit came back, scoped to the one file.
      const edit = result as {
        changes?: Record<
          string,
          Array<{
            range: { start: { line: number; character: number } };
            newText: string;
          }>
        >;
      } | null;
      expect(edit?.changes).toBeDefined();
      expect(Object.keys(edit!.changes!)).toEqual([LOCAL_URI]);

      const edits = edit!.changes![LOCAL_URI];
      // Declaration (line 2) + three usage tokens (line 3 twice, line 4 once).
      expect(edits.length).toBe(4);
      edits.forEach((e) => expect(e.newText).toBe('renamed'));

      const lines = edits.map((e) => e.range.start.line).sort((a, b) => a - b);
      expect(lines).toEqual([2, 3, 3, 4]);
      // The crux: other()'s same-named `total` (lines 7-8) is never touched.
      expect(edits.some((e) => e.range.start.line >= 7)).toBe(false);
    }, 120_000);

    it('rejects an invalid newName with an error result (W-23631080 validation)', async () => {
      const program = Effect.gen(function* () {
        // Cursor on compute()'s `total` usage (line 4, char 15), but try to rename
        // to a reserved word. The worker should return an error result, not null.
        const result = yield* Effect.promise(() =>
          dispatcher.dispatch('rename', {
            textDocument: { uri: LOCAL_URI },
            position: { line: 4, character: 15 },
            newName: 'class', // reserved keyword
          }),
        );

        return { result };
      }).pipe(Effect.scoped);

      const { result } = await Effect.runPromise(program);

      // W-23631080: invalid newName produces a RenameErrorResult shape, not null.
      // The LCSAdapter handler converts this to a ResponseError at the connection
      // layer, but in this direct dispatcher test we see the raw error shape.
      expect(result).not.toBeNull();
      expect(result).toHaveProperty('error');
      const errResult = result as { error: { code: number; message: string } };
      expect(errResult.error).toHaveProperty('code');
      expect(errResult.error).toHaveProperty('message');
      expect(errResult.error.message).toContain('keyword');
    }, 120_000);

    it('returns prepareRename info for a local variable (W-23631080)', async () => {
      const program = Effect.gen(function* () {
        // Cursor on compute()'s `total` USAGE (line 4, char 15). prepareRename
        // MUST return the range containing the cursor (the usage on line 4), NOT
        // the declaration — VS Code requires the returned range to contain the
        // cursor position or it rejects prepareRename.
        const result = yield* Effect.promise(() =>
          dispatcher.dispatch('prepareRename', {
            textDocument: { uri: LOCAL_URI },
            position: { line: 4, character: 15 },
          }),
        );

        return { result };
      }).pipe(Effect.scoped);

      const { result } = await Effect.runPromise(program);
      logger.debug(`[prepare-rename:local-usage] ${JSON.stringify(result)}`);

      // W-23631080 review fix: prepareRename returns the range that CONTAINS
      // THE CURSOR, not necessarily the declaration. Cursor is on line 4 usage,
      // so the range must be on line 4.
      expect(result).not.toBeNull();
      expect(result).toHaveProperty('range');
      expect(result).toHaveProperty('placeholder');
      const prepareInfo = result as {
        range: { start: { line: number; character: number } };
        placeholder: string;
      };
      expect(prepareInfo.range.start.line).toBe(4); // cursor-containing range
      expect(prepareInfo.placeholder).toBe('total');
    }, 120_000);

    it('returns cursor-containing range from prepareRename when cursor on declaration (W-23631080)', async () => {
      const program = Effect.gen(function* () {
        // Cursor on compute()'s `total` DECLARATION (line 2, char 16). prepareRename
        // should return the declaration range (which contains the cursor).
        const result = yield* Effect.promise(() =>
          dispatcher.dispatch('prepareRename', {
            textDocument: { uri: LOCAL_URI },
            position: { line: 2, character: 16 },
          }),
        );

        return { result };
      }).pipe(Effect.scoped);

      const { result } = await Effect.runPromise(program);
      logger.debug(
        `[prepare-rename:local-declaration] ${JSON.stringify(result)}`,
      );

      // Cursor on declaration → range should be the declaration's range (line 2).
      expect(result).not.toBeNull();
      expect(result).toHaveProperty('range');
      const prepareInfo = result as {
        range: { start: { line: number; character: number } };
        placeholder: string;
      };
      expect(prepareInfo.range.start.line).toBe(2);
      expect(prepareInfo.placeholder).toBe('total');
    }, 120_000);

    it('returns null from prepareRename for a non-local cursor (W-23631080)', async () => {
      const program = Effect.gen(function* () {
        // Cursor on the `public` modifier keyword (line 0, char 2). No rename kind
        // (local, field, method, type) services it, so it falls through the whole
        // dispatch chain and prepareRename returns null.
        const result = yield* Effect.promise(() =>
          dispatcher.dispatch('prepareRename', {
            textDocument: { uri: LOCAL_URI },
            position: { line: 0, character: 2 },
          }),
        );

        return { result };
      }).pipe(Effect.scoped);

      const { result } = await Effect.runPromise(program);

      // prepareRename returns null when no rename kind services the cursor.
      expect(result).toBeNull();
    }, 120_000);

    it('returns null from prepareRename when the cursor is one past the identifier end', async () => {
      const program = Effect.gen(function* () {
        // Declaration line `        Integer total = 0;` (LSP line 2): `total`
        // occupies chars 16-20, so the half-open identifier range ends at
        // exclusive column 21 (the space before `=`). A cursor at char 21 sits
        // AFTER the identifier and must NOT resolve — this is the off-by-one the
        // `endColumn > cursorChar` (not `>=`) fix guards against.
        const result = yield* Effect.promise(() =>
          dispatcher.dispatch('prepareRename', {
            textDocument: { uri: LOCAL_URI },
            position: { line: 2, character: 21 },
          }),
        );

        return { result };
      }).pipe(Effect.scoped);

      const { result } = await Effect.runPromise(program);

      expect(result).toBeNull();
    }, 120_000);
  });

  // W-23631087: prepareRename must recognize FIELDS, not just locals (else F2 on
  // a field won't open the box). Covers a declaration cursor AND a usage cursor.
  const PREP_FIELD_URI = 'file:///test/PrepareField.cls';
  const PREP_FIELD_SRC = `public class PrepareField {
    public Integer value;

    public void useIt() {
        value = 5;
        Integer x = value;
    }
}`;

  describe('field prepareRename on one shared server', () => {
    let dispatcher: ReturnType<typeof makeWorkerDispatcher>;

    beforeAll(async () => {
      const fixture = await startSharedServer(logger, {
        [PREP_FIELD_URI]: PREP_FIELD_SRC,
      });
      activeSharedScope = fixture.scope;
      dispatcher = fixture.dispatcher;
    }, 120_000);

    afterAll(async () => {
      if (activeSharedScope) {
        await Effect.runPromise(Scope.close(activeSharedScope, Exit.void));
        activeSharedScope = undefined;
      }
      clearRawWorkers();
    }, 30_000);

    it('returns prepareRename range for a field DECLARATION cursor (W-23631087)', async () => {
      const program = Effect.gen(function* () {
        // `value` DECLARATION (LSP line 1, char 23) — exercises getSymbolAtPosition.
        const result = yield* Effect.promise(() =>
          dispatcher.dispatch('prepareRename', {
            textDocument: { uri: PREP_FIELD_URI },
            position: { line: 1, character: 23 },
            content: PREP_FIELD_SRC,
          }),
        );

        return { result };
      }).pipe(Effect.scoped);

      const { result } = await Effect.runPromise(program);
      logger.debug(
        `[prepare-rename:field-declaration] ${JSON.stringify(result)}`,
      );

      expect(result).not.toBeNull();
      expect(result).toHaveProperty('range');
      const prepareInfo = result as {
        range: {
          start: { line: number; character: number };
          end: { line: number; character: number };
        };
        placeholder: string;
      };
      // On LSP line 1, and the range must contain the cursor (char 23).
      expect(prepareInfo.range.start.line).toBe(1);
      expect(prepareInfo.range.end.line).toBe(1);
      expect(prepareInfo.range.start.character).toBeLessThanOrEqual(23);
      expect(prepareInfo.range.end.character).toBeGreaterThan(23);
      expect(prepareInfo.placeholder).toBe('value');
    }, 120_000);

    it('returns null from field prepareRename at the identifier-end boundary (W-23631087 review)', async () => {
      // `value` on LSP line 1 occupies chars 19-24; the identifier range is half-open
      // [19, 24), so a cursor at char 24 sits one past the last char and must be
      // REJECTED (mirrors resolvePrepareRenameForLocal). Guards against the inclusive
      // positionInRange end check accepting a cursor immediately after the identifier.
      const program = Effect.gen(function* () {
        const result = yield* Effect.promise(() =>
          dispatcher.dispatch('prepareRename', {
            textDocument: { uri: PREP_FIELD_URI },
            position: { line: 1, character: 24 }, // one past `value`
            content: PREP_FIELD_SRC,
          }),
        );

        return { result };
      }).pipe(Effect.scoped);

      const { result } = await Effect.runPromise(program);
      logger.debug(`[prepare-rename:field-boundary] ${JSON.stringify(result)}`);

      expect(result).toBeNull();
    }, 120_000);

    it('returns prepareRename range for a field USAGE cursor (W-23631087)', async () => {
      const program = Effect.gen(function* () {
        // `value` USAGE (LSP line 4, char 10) — must return the usage range, not the
        // declaration's (exercises exactCursorReference).
        const result = yield* Effect.promise(() =>
          dispatcher.dispatch('prepareRename', {
            textDocument: { uri: PREP_FIELD_URI },
            position: { line: 4, character: 10 },
            content: PREP_FIELD_SRC,
          }),
        );

        return { result };
      }).pipe(Effect.scoped);

      const { result } = await Effect.runPromise(program);
      logger.debug(`[prepare-rename:field-usage] ${JSON.stringify(result)}`);

      expect(result).not.toBeNull();
      expect(result).toHaveProperty('range');
      const prepareInfo = result as {
        range: {
          start: { line: number; character: number };
          end: { line: number; character: number };
        };
        placeholder: string;
      };
      // The usage is on LSP line 4, and the returned range must contain the cursor.
      expect(prepareInfo.range.start.line).toBe(4);
      expect(prepareInfo.range.end.line).toBe(4);
      expect(prepareInfo.range.start.character).toBeLessThanOrEqual(10);
      expect(prepareInfo.range.end.character).toBeGreaterThan(10);
      expect(prepareInfo.placeholder).toBe('value');
    }, 120_000);
  });

  // W-23631087 re-review (P1): the provenance guard must reject STANDARD-LIBRARY
  // declarations. `apexlib://` is a synthetic read-only scheme; a field declared
  // there must never open the rename box (prepareRename → null) nor produce a
  // WorkspaceEdit (rename → null). The guard rejects the closed set of
  // server-generated read-only schemes (READONLY_SYNTHETIC_SCHEMES), which
  // includes `apexlib`.
  const STDLIB_FIELD_URI = 'apexlib://test/StdLibType.cls';
  const STDLIB_FIELD_SRC = `public class StdLibType {
    public Integer value;
}`;

  it('declines prepareRename AND rename for a standard-library (apexlib://) field (W-23631087 re-review)', async () => {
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
        uri === STDLIB_FIELD_URI ? STDLIB_FIELD_SRC : undefined,
      );
      wireProductionMediator(topology, dispatcher, logger);
      yield* runRemoteStdlibWarmupPhase(topology, 1);

      yield* Effect.promise(() =>
        dispatcher.dispatch('documentOpen', {
          document: {
            uri: STDLIB_FIELD_URI,
            languageId: 'apex',
            version: 1,
            getText: () => STDLIB_FIELD_SRC,
          },
          textDocument: { uri: STDLIB_FIELD_URI },
          text: STDLIB_FIELD_SRC,
        }),
      );

      // Cursor on `value` DECLARATION (LSP line 1, char 23).
      const prepare = yield* Effect.promise(() =>
        dispatcher.dispatch('prepareRename', {
          textDocument: { uri: STDLIB_FIELD_URI },
          position: { line: 1, character: 23 },
          content: STDLIB_FIELD_SRC,
        }),
      );
      const rename = yield* Effect.promise(() =>
        dispatcher.dispatch('rename', {
          textDocument: { uri: STDLIB_FIELD_URI },
          position: { line: 1, character: 23 },
          newName: 'amount',
          content: STDLIB_FIELD_SRC,
        }),
      );

      return { prepare, rename };
    }).pipe(Effect.scoped);

    const { prepare, rename } = await Effect.runPromise(program);
    logger.debug(
      `[rename-field:stdlib-guard] prepare=${JSON.stringify(prepare)} ` +
        `rename=${JSON.stringify(rename)}`,
    );

    // prepareRename must NOT offer the stdlib field.
    expect(prepare).toBeNull();
    // rename must NOT emit any edit for the stdlib declaration.
    const edit = rename as { changes?: Record<string, unknown> } | null;
    expect(edit?.changes).toBeUndefined();
  }, 120_000);

  // W-23631087 re-review (P2): a CONFIGURED editable scheme must remain
  // renamable. `apex.environment.additionalDocumentSchemes` lets a client serve
  // editable Apex under a custom scheme (e.g. `orgtest://`) that applies to all
  // capabilities. The provenance guard rejects only the server-generated
  // read-only schemes, so such a document must open the rename box AND produce a
  // WorkspaceEdit — matching renameLocal (which has no scheme restriction),
  // rather than declining by symbol kind. A positive allowlist wrongly declined
  // it because configured schemes are not synced to the worker.
  const ORG_FIELD_URI = 'orgtest://project/OrgField.cls';
  const ORG_FIELD_SRC = `public class OrgField {
    public Integer amount;

    public void useIt() {
        amount = 5;
    }
}`;

  it('allows prepareRename AND rename for a field on a configured custom scheme (W-23631087 re-review)', async () => {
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
        uri === ORG_FIELD_URI ? ORG_FIELD_SRC : undefined,
      );
      wireProductionMediator(topology, dispatcher, logger);
      yield* runRemoteStdlibWarmupPhase(topology, 1);

      yield* Effect.promise(() =>
        dispatcher.dispatch('documentOpen', {
          document: {
            uri: ORG_FIELD_URI,
            languageId: 'apex',
            version: 1,
            getText: () => ORG_FIELD_SRC,
          },
          textDocument: { uri: ORG_FIELD_URI },
          text: ORG_FIELD_SRC,
        }),
      );

      // Cursor on `amount` DECLARATION (LSP line 1, char 23).
      const prepare = yield* Effect.promise(() =>
        dispatcher.dispatch('prepareRename', {
          textDocument: { uri: ORG_FIELD_URI },
          position: { line: 1, character: 23 },
          content: ORG_FIELD_SRC,
        }),
      );
      const rename = yield* Effect.promise(() =>
        dispatcher.dispatch('rename', {
          textDocument: { uri: ORG_FIELD_URI },
          position: { line: 1, character: 23 },
          newName: 'total',
          content: ORG_FIELD_SRC,
        }),
      );

      return { prepare, rename };
    }).pipe(Effect.scoped);

    const { prepare, rename } = await Effect.runPromise(program);
    logger.debug(
      `[rename-field:custom-scheme] prepare=${JSON.stringify(prepare)} ` +
        `rename=${JSON.stringify(rename)}`,
    );

    // prepareRename must OFFER the field (a range containing the cursor).
    expect(prepare).not.toBeNull();
    expect(prepare).toHaveProperty('range');
    // rename must emit edits for the custom-scheme document.
    const edit = rename as {
      changes?: Record<string, Array<{ range: unknown; newText: string }>>;
    } | null;
    expect(edit?.changes).toBeDefined();
    expect(edit!.changes![ORG_FIELD_URI]).toBeDefined();
    expect(edit!.changes![ORG_FIELD_URI].length).toBeGreaterThan(0);
    edit!.changes![ORG_FIELD_URI].forEach((e) =>
      expect(e.newText).toBe('total'),
    );
  }, 120_000);

  // W-23631152: prepareRename must recognize METHODS, not just locals + fields
  // (else F2 on a method won't open the box, even though renameMethod can service
  // it). DispatchPrepareRename now dispatches local → field → method, mirroring
  // the rename RESOLVE chain. Covers a declaration cursor, a call/usage cursor,
  // the half-open identifier-end boundary, and the stdlib provenance guard.
  const PREP_METHOD_URI = 'file:///test/PrepareMethod.cls';
  const PREP_METHOD_SRC = `public class PrepareMethod {
    public Integer compute() {
        return doWork();
    }

    public Integer doWork() {
        return 5;
    }
}`;

  describe('method prepareRename on one shared server', () => {
    let dispatcher: ReturnType<typeof makeWorkerDispatcher>;

    beforeAll(async () => {
      const fixture = await startSharedServer(logger, {
        [PREP_METHOD_URI]: PREP_METHOD_SRC,
      });
      activeSharedScope = fixture.scope;
      dispatcher = fixture.dispatcher;
    }, 120_000);

    afterAll(async () => {
      if (activeSharedScope) {
        await Effect.runPromise(Scope.close(activeSharedScope, Exit.void));
        activeSharedScope = undefined;
      }
      clearRawWorkers();
    }, 30_000);

    it('returns prepareRename range for a method DECLARATION cursor (W-23631152)', async () => {
      const program = Effect.gen(function* () {
        // `compute` DECLARATION (LSP line 1, char 22) — exercises
        // getSymbolAtPosition on the method identifier.
        const result = yield* Effect.promise(() =>
          dispatcher.dispatch('prepareRename', {
            textDocument: { uri: PREP_METHOD_URI },
            position: { line: 1, character: 22 },
            content: PREP_METHOD_SRC,
          }),
        );

        return { result };
      }).pipe(Effect.scoped);

      const { result } = await Effect.runPromise(program);
      logger.debug(
        `[prepare-rename:method-declaration] ${JSON.stringify(result)}`,
      );

      expect(result).not.toBeNull();
      expect(result).toHaveProperty('range');
      const prepareInfo = result as {
        range: {
          start: { line: number; character: number };
          end: { line: number; character: number };
        };
        placeholder: string;
      };
      // On LSP line 1, and the range must CONTAIN the cursor (char 22).
      expect(prepareInfo.range.start.line).toBe(1);
      expect(prepareInfo.range.end.line).toBe(1);
      expect(prepareInfo.range.start.character).toBeLessThanOrEqual(22);
      expect(prepareInfo.range.end.character).toBeGreaterThan(22);
      expect(prepareInfo.placeholder).toBe('compute');
    }, 120_000);

    it('returns prepareRename range for a method CALL/usage cursor (W-23631152)', async () => {
      const program = Effect.gen(function* () {
        // `doWork()` CALL (LSP line 2, char 17) — must return the usage range, not
        // the declaration's (exercises exactCursorReference).
        const result = yield* Effect.promise(() =>
          dispatcher.dispatch('prepareRename', {
            textDocument: { uri: PREP_METHOD_URI },
            position: { line: 2, character: 17 },
            content: PREP_METHOD_SRC,
          }),
        );

        return { result };
      }).pipe(Effect.scoped);

      const { result } = await Effect.runPromise(program);
      logger.debug(`[prepare-rename:method-usage] ${JSON.stringify(result)}`);

      expect(result).not.toBeNull();
      expect(result).toHaveProperty('range');
      const prepareInfo = result as {
        range: {
          start: { line: number; character: number };
          end: { line: number; character: number };
        };
        placeholder: string;
      };
      // The call is on LSP line 2, and the returned range must contain the cursor.
      expect(prepareInfo.range.start.line).toBe(2);
      expect(prepareInfo.range.end.line).toBe(2);
      expect(prepareInfo.range.start.character).toBeLessThanOrEqual(17);
      expect(prepareInfo.range.end.character).toBeGreaterThan(17);
      expect(prepareInfo.placeholder).toBe('doWork');
    }, 120_000);

    it('returns null from method prepareRename at the identifier-end boundary (W-23631152)', async () => {
      // `compute` on LSP line 1 occupies chars 19-25; the identifier range is
      // half-open [19, 26), so a cursor at char 26 sits one past the last char
      // (the `(`) and must be REJECTED — matching resolvePrepareRenameForLocal/
      // Field. Guards against the inclusive positionInRange end check wrongly
      // accepting a cursor immediately after the method identifier.
      const program = Effect.gen(function* () {
        const result = yield* Effect.promise(() =>
          dispatcher.dispatch('prepareRename', {
            textDocument: { uri: PREP_METHOD_URI },
            position: { line: 1, character: 26 }, // one past `compute`
            content: PREP_METHOD_SRC,
          }),
        );

        return { result };
      }).pipe(Effect.scoped);

      const { result } = await Effect.runPromise(program);
      logger.debug(
        `[prepare-rename:method-boundary] ${JSON.stringify(result)}`,
      );

      expect(result).toBeNull();
    }, 120_000);
  });

  // W-23631152: the provenance guard must reject STANDARD-LIBRARY methods just
  // as it does stdlib fields. `apexlib://` is a synthetic read-only scheme; a
  // method declared there must never open the rename box (prepareRename → null).
  const STDLIB_METHOD_URI = 'apexlib://test/StdLibMethod.cls';
  const STDLIB_METHOD_SRC = `public class StdLibMethod {
    public Integer compute() {
        return 5;
    }
}`;

  it('declines prepareRename for a standard-library (apexlib://) method (W-23631152)', async () => {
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
        uri === STDLIB_METHOD_URI ? STDLIB_METHOD_SRC : undefined,
      );
      wireProductionMediator(topology, dispatcher, logger);
      yield* runRemoteStdlibWarmupPhase(topology, 1);

      yield* Effect.promise(() =>
        dispatcher.dispatch('documentOpen', {
          document: {
            uri: STDLIB_METHOD_URI,
            languageId: 'apex',
            version: 1,
            getText: () => STDLIB_METHOD_SRC,
          },
          textDocument: { uri: STDLIB_METHOD_URI },
          text: STDLIB_METHOD_SRC,
        }),
      );

      // Cursor on `compute` DECLARATION (LSP line 1, char 22).
      const prepare = yield* Effect.promise(() =>
        dispatcher.dispatch('prepareRename', {
          textDocument: { uri: STDLIB_METHOD_URI },
          position: { line: 1, character: 22 },
          content: STDLIB_METHOD_SRC,
        }),
      );

      return { prepare };
    }).pipe(Effect.scoped);

    const { prepare } = await Effect.runPromise(program);
    logger.debug(
      `[prepare-rename:method-stdlib-guard] ${JSON.stringify(prepare)}`,
    );

    // prepareRename must NOT offer the stdlib method.
    expect(prepare).toBeNull();
  }, 120_000);

  // W-23631084: Field rename tests (4.1)
  describe('renameField cross-file with receiver-type disambiguation (W-23631084)', () => {
    // Account.cls declares a `total` field, used in Caller.cls as `acct.total`.
    const ACCOUNT_URI = 'file:///test/Account.cls';
    const ACCOUNT_SRC = `public class Account {
    public Integer total;

    public void increment() {
        total = total + 1;
    }
}`;

    // Caller.cls uses Account.total as `acct.total`.
    const CALLER_URI = 'file:///test/Caller.cls';
    const CALLER_SRC = `public class Caller {
    public void process() {
        Account acct = new Account();
        acct.total = 10;
        Integer x = acct.total;
    }
}`;

    // Other.cls has an unrelated `total` field that should NOT be renamed.
    const OTHER_URI = 'file:///test/Other.cls';
    const OTHER_SRC = `public class Other {
    public Integer total;

    public void use() {
        Other other = new Other();
        other.total = 99;
    }
}`;

    const FIELD_SOURCES: Record<string, string> = {
      [ACCOUNT_URI]: ACCOUNT_SRC,
      [CALLER_URI]: CALLER_SRC,
      [OTHER_URI]: OTHER_SRC,
    };

    it('renames a field across files, disambiguating by receiver type', async () => {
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
          (uri) => FIELD_SOURCES[uri],
        );
        wireProductionMediator(topology, dispatcher, logger);
        yield* runRemoteStdlibWarmupPhase(topology, 1);

        // Open all files.
        for (const uri of [ACCOUNT_URI, CALLER_URI, OTHER_URI]) {
          yield* Effect.promise(() =>
            dispatcher.dispatch('documentOpen', {
              document: {
                uri,
                languageId: 'apex',
                version: 1,
                getText: () => FIELD_SOURCES[uri],
              },
              textDocument: { uri },
              text: FIELD_SOURCES[uri],
            }),
          );
        }

        // Cursor on Account.total declaration (line 1, char 23).
        const result = yield* Effect.promise(() =>
          dispatcher.dispatch('rename', {
            textDocument: { uri: ACCOUNT_URI },
            position: { line: 1, character: 23 },
            newName: 'amount',
            content: ACCOUNT_SRC,
          }),
        );

        return { result };
      }).pipe(Effect.scoped);

      const { result } = await Effect.runPromise(program);
      logger.debug(`[rename-field] ${JSON.stringify(result)}`);

      // A multi-file WorkspaceEdit came back.
      const edit = result as {
        changes?: Record<string, Array<{ range: any; newText: string }>>;
      } | null;
      expect(edit?.changes).toBeDefined();

      // Account.cls: declaration + implicit-this usages.
      const accountEdits = edit!.changes![ACCOUNT_URI];
      expect(accountEdits).toBeDefined();
      expect(accountEdits.length).toBeGreaterThan(0);
      accountEdits.forEach((e) => expect(e.newText).toBe('amount'));

      // Caller.cls: acct.total usages.
      const callerEdits = edit!.changes![CALLER_URI];
      expect(callerEdits).toBeDefined();
      expect(callerEdits.length).toBeGreaterThan(0);
      callerEdits.forEach((e) => expect(e.newText).toBe('amount'));

      // Other.cls: should NOT be renamed (different receiver type).
      const otherEdits = edit!.changes![OTHER_URI];
      expect(otherEdits).toBeUndefined();
    }, 120_000);

    it('still edits a consumer that was opened then closed before the rename (W-23631139)', async () => {
      // Reproduction: open the consumer, close it ("Close All Editors"), then
      // rename from the declaring file. didClose used to delete the consumer's
      // stored document on the data owner, so stored-document discovery
      // (FindOccurrenceCandidates) no longer saw it: the declaration was
      // renamed and the consumer left referencing the old name. A close now
      // keeps a workspace file's stored text.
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
          // Only the declaring file is still open in the editor.
          (uri) => (uri === ACCOUNT_URI ? ACCOUNT_SRC : undefined),
        );
        wireProductionMediator(topology, dispatcher, logger);
        yield* runRemoteStdlibWarmupPhase(topology, 1);

        for (const uri of [ACCOUNT_URI, CALLER_URI]) {
          yield* Effect.promise(() =>
            dispatcher.dispatch('documentOpen', {
              document: {
                uri,
                languageId: 'apex',
                version: 1,
                getText: () => FIELD_SOURCES[uri],
              },
              textDocument: { uri },
              text: FIELD_SOURCES[uri],
            }),
          );
        }
        yield* Effect.promise(() =>
          dispatcher.dispatch('documentClose', {
            document: { uri: CALLER_URI },
            textDocument: { uri: CALLER_URI },
          } as never),
        );

        const result = yield* Effect.promise(() =>
          dispatcher.dispatch('rename', {
            textDocument: { uri: ACCOUNT_URI },
            position: { line: 1, character: 23 }, // on Account.total decl
            newName: 'amount',
            content: ACCOUNT_SRC,
          }),
        );
        return { result };
      }).pipe(Effect.scoped);

      const { result } = await Effect.runPromise(program);
      const edit = result as {
        changes?: Record<string, Array<{ range: any; newText: string }>>;
        error?: unknown;
      } | null;
      expect(edit?.error).toBeUndefined();
      expect(edit!.changes![ACCOUNT_URI]?.length).toBeGreaterThan(0);
      // The closed consumer is still edited: both `acct.total` usages.
      const callerEdits = edit!.changes![CALLER_URI];
      expect(callerEdits).toHaveLength(2);
      callerEdits.forEach((e) => expect(e.newText).toBe('amount'));
    }, 120_000);

    it('renames despite an unrelated unparseable file that never mentions the field (W-23631084 review)', async () => {
      // renameField now scans EVERY stored doc (no candidate filtering). The
      // per-candidate "broken candidate → decline" guard is narrowed by a LEXER check:
      // a syntactically-broken file that does not even tokenize the field name
      // cannot reference it and must NOT block the rename. Here BrokenUnrelated
      // fails to parse and never mentions `total`, so Account.total still renames.
      const BROKEN_UNRELATED_URI = 'file:///test/BrokenUnrelated.cls';
      const BROKEN_UNRELATED_SRC = `public class BrokenUnrelated {
    public void oops() {
        Integer qty = ;
    }
}`;
      const sources: Record<string, string> = {
        [ACCOUNT_URI]: ACCOUNT_SRC,
        [BROKEN_UNRELATED_URI]: BROKEN_UNRELATED_SRC,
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
          (uri) => sources[uri],
        );
        wireProductionMediator(topology, dispatcher, logger);
        yield* runRemoteStdlibWarmupPhase(topology, 1);

        for (const uri of [ACCOUNT_URI, BROKEN_UNRELATED_URI]) {
          yield* Effect.promise(() =>
            dispatcher.dispatch('documentOpen', {
              document: {
                uri,
                languageId: 'apex',
                version: 1,
                getText: () => sources[uri],
              },
              textDocument: { uri },
              text: sources[uri],
            }),
          );
        }

        const result = yield* Effect.promise(() =>
          dispatcher.dispatch('rename', {
            textDocument: { uri: ACCOUNT_URI },
            position: { line: 1, character: 23 }, // on Account.total decl
            newName: 'amount',
            content: ACCOUNT_SRC,
          }),
        );
        return { result };
      }).pipe(Effect.scoped);

      const { result } = await Effect.runPromise(program);
      logger.debug(`[rename-field:broken-unrelated] ${JSON.stringify(result)}`);

      // The unrelated broken file did not force a decline — Account.total renamed.
      const edit = result as {
        changes?: Record<string, Array<{ range: any; newText: string }>>;
        error?: unknown;
      } | null;
      expect(edit?.error).toBeUndefined();
      expect(edit?.changes).toBeDefined();
      expect(edit!.changes![ACCOUNT_URI]).toBeDefined();
      expect(edit!.changes![BROKEN_UNRELATED_URI]).toBeUndefined();
    }, 120_000);

    it('declines while a workspace-load session is still active (W-23631084 review)', async () => {
      // During an active workspace-load session the data-owner store is only a
      // PARTIAL workspace: files referencing the field may not have arrived yet.
      // renameField must NOT treat the current store as the complete reference
      // set and edit the declaration (leaving not-yet-loaded references stale).
      // FindOccurrenceCandidates fails closed while a load
      // session is active, so the rename declines. LoadingBase is a plain final
      // class, so the local conflict fallback would otherwise proceed — this
      // proves the completeness guard, not the conflict check.
      const LOADING_BASE_URI = 'file:///test/LoadingBase.cls';
      const LOADING_BASE_SRC = `public class LoadingBase {
    public Integer total;

    public void bump() {
        total = total + 1;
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
        const dispatcher = makeWorkerDispatcher(topology, logger, (uri) =>
          uri === LOADING_BASE_URI ? LOADING_BASE_SRC : undefined,
        );
        wireProductionMediator(topology, dispatcher, logger);
        yield* runRemoteStdlibWarmupPhase(topology, 1);

        // Begin a workspace-load session and leave it ACTIVE (never drained).
        const session = dispatcher.createWorkspaceLoadSessionDispatcher();
        yield* Effect.promise(() =>
          session({
            _tag: 'BeginWorkspaceLoadSession',
            sessionId: 'active-load-rename-session',
          }),
        );

        // Rename LoadingBase.total using the live cursor buffer while the store
        // is mid-load (nothing else stored).
        const result = yield* Effect.promise(() =>
          dispatcher.dispatch('rename', {
            textDocument: { uri: LOADING_BASE_URI },
            position: { line: 1, character: 23 }, // on LoadingBase.total decl
            newName: 'amount',
            content: LOADING_BASE_SRC,
          }),
        );
        return { result };
      }).pipe(Effect.scoped);

      const { result } = await Effect.runPromise(program);
      logger.debug(`[rename-field:active-load] ${JSON.stringify(result)}`);

      // Not a WorkspaceEdit — a RenameErrorResult declining while incomplete.
      const errorResult = result as {
        error?: { code: number; message: string };
        changes?: unknown;
      } | null;
      expect(errorResult?.changes).toBeUndefined();
      expect(errorResult?.error).toBeDefined();
      // The data owner rejects the incomplete workspace candidate set. The
      // Effect RPC failure boundary preserves the safe InvalidRequest outcome
      // but not the internal tagged-error message, so assert the user-visible
      // no-partial-edit guarantee rather than a serialized implementation tag.
      expect(errorResult?.error?.code).toBe(-32600);
      expect(errorResult?.error?.message).toMatch(
        /workspace document set could not be retrieved/i,
      );
    }, 120_000);

    // A `virtual` Other can be extended, so a receiver typed `Account` (declared
    // in another file) might inherit Other.total.
    const VIRTUAL_OTHER_SRC = OTHER_SRC.replace(
      'public class Other',
      'public virtual class Other',
    );
    const VIRTUAL_SOURCES: Record<string, string> = {
      ...FIELD_SOURCES,
      [OTHER_URI]: VIRTUAL_OTHER_SRC,
    };

    it('declines on an unprovable non-local receiver of a virtual type', async () => {
      // Other is `virtual` here, so Account could extend it.
      // Renaming Other.total. Caller.cls contains `acct.total` where `acct` is
      // typed `Account` — a type NOT declared in Caller.cls. Standalone, this
      // parse cannot prove Account is outside Other's subtype cone (Account could
      // `extends Other` in Account.cls), so `acct.total` MIGHT be an inherited
      // Other.total. Renaming Other.total's declaration while dropping it would
      // emit a broken partial edit, so the whole rename must DECLINE rather than
      // silently skip the unprovable receiver. (Proving the cone needs the
      // data-owner hierarchy graph this pool path does not have.)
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
          (uri) => VIRTUAL_SOURCES[uri],
        );
        wireProductionMediator(topology, dispatcher, logger);
        yield* runRemoteStdlibWarmupPhase(topology, 1);

        for (const uri of [ACCOUNT_URI, CALLER_URI, OTHER_URI]) {
          yield* Effect.promise(() =>
            dispatcher.dispatch('documentOpen', {
              document: {
                uri,
                languageId: 'apex',
                version: 1,
                getText: () => VIRTUAL_SOURCES[uri],
              },
              textDocument: { uri },
              text: VIRTUAL_SOURCES[uri],
            }),
          );
        }

        // Rename Other.total (not Account.total).
        const result = yield* Effect.promise(() =>
          dispatcher.dispatch('rename', {
            textDocument: { uri: OTHER_URI },
            position: { line: 1, character: 23 },
            newName: 'count',
            content: VIRTUAL_OTHER_SRC,
          }),
        );

        return { result };
      }).pipe(Effect.scoped);

      const { result } = await Effect.runPromise(program);

      // Declines with an error — never a partial WorkspaceEdit that renames
      // Other.total while leaving Caller's acct.total (an unprovable receiver)
      // dangling.
      expect(result).not.toBeNull();
      expect(result).toHaveProperty('error');
      expect(result).not.toHaveProperty('changes');
      const errResult = result as { error: { code: number; message: string } };
      expect(errResult.error.message).toContain('Cannot safely rename');
    }, 120_000);

    it('renames when the declaring type cannot be extended (W-25371142)', async () => {
      // Renaming Other.total. Caller.cls contains `acct.total` where `acct` is
      // typed `Account` — a type NOT declared in Caller.cls. Standalone, this
      // parse cannot prove Account is outside Other's subtype cone (Account could
      // `extends Other` in Account.cls), so `acct.total` MIGHT be an inherited
      // Other.total. Renaming Other.total's declaration while dropping it would
      // emit a broken partial edit, so the whole rename must DECLINE rather than
      // silently skip the unprovable receiver. (Proving the cone needs the
      // data-owner hierarchy graph this pool path does not have.)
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
          (uri) => FIELD_SOURCES[uri],
        );
        wireProductionMediator(topology, dispatcher, logger);
        yield* runRemoteStdlibWarmupPhase(topology, 1);

        for (const uri of [ACCOUNT_URI, CALLER_URI, OTHER_URI]) {
          yield* Effect.promise(() =>
            dispatcher.dispatch('documentOpen', {
              document: {
                uri,
                languageId: 'apex',
                version: 1,
                getText: () => FIELD_SOURCES[uri],
              },
              textDocument: { uri },
              text: FIELD_SOURCES[uri],
            }),
          );
        }

        // Rename Other.total (not Account.total).
        const result = yield* Effect.promise(() =>
          dispatcher.dispatch('rename', {
            textDocument: { uri: OTHER_URI },
            position: { line: 1, character: 23 },
            newName: 'count',
            content: OTHER_SRC,
          }),
        );

        return { result };
      }).pipe(Effect.scoped);

      const { result } = await Effect.runPromise(program);

      // Other is neither virtual nor abstract, so Account cannot extend it:
      // `acct.total` in Caller.cls is provably NOT Other.total. The rename
      // succeeds and edits only Other.cls.
      expect(result).not.toBeNull();
      expect(result).not.toHaveProperty('error');
      const edit = result as { changes: Record<string, unknown[]> };
      expect(Object.keys(edit.changes)).toEqual([OTHER_URI]);
      expect(edit.changes[OTHER_URI]).toHaveLength(2);
    }, 120_000);

    it('handles implicit-this usage inside the declaring class', async () => {
      const IMPLICIT_URI = 'file:///test/ImplicitThis.cls';
      const IMPLICIT_SRC = `public class ImplicitThis {
    public Integer value;

    public void useIt() {
        value = 5;
        Integer x = value;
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
        const dispatcher = makeWorkerDispatcher(topology, logger, (uri) =>
          uri === IMPLICIT_URI ? IMPLICIT_SRC : FIELD_SOURCES[uri],
        );
        wireProductionMediator(topology, dispatcher, logger);
        yield* runRemoteStdlibWarmupPhase(topology, 1);

        yield* Effect.promise(() =>
          dispatcher.dispatch('documentOpen', {
            document: {
              uri: IMPLICIT_URI,
              languageId: 'apex',
              version: 1,
              getText: () => IMPLICIT_SRC,
            },
            textDocument: { uri: IMPLICIT_URI },
            text: IMPLICIT_SRC,
          }),
        );

        const result = yield* Effect.promise(() =>
          dispatcher.dispatch('rename', {
            textDocument: { uri: IMPLICIT_URI },
            position: { line: 1, character: 23 },
            newName: 'newValue',
            content: IMPLICIT_SRC,
          }),
        );

        return { result };
      }).pipe(Effect.scoped);

      const { result } = await Effect.runPromise(program);

      const edit = result as {
        changes?: Record<string, Array<{ range: any; newText: string }>>;
      } | null;
      expect(edit?.changes).toBeDefined();

      const edits = edit!.changes![IMPLICIT_URI];
      expect(edits).toBeDefined();
      // Declaration + 2 implicit-this usages.
      expect(edits.length).toBeGreaterThanOrEqual(3);
      edits.forEach((e) => expect(e.newText).toBe('newValue'));
    }, 120_000);

    it('rejects invalid newName for a field (W-23631084 validation)', async () => {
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
          (uri) => FIELD_SOURCES[uri],
        );
        wireProductionMediator(topology, dispatcher, logger);
        yield* runRemoteStdlibWarmupPhase(topology, 1);

        yield* Effect.promise(() =>
          dispatcher.dispatch('documentOpen', {
            document: {
              uri: ACCOUNT_URI,
              languageId: 'apex',
              version: 1,
              getText: () => ACCOUNT_SRC,
            },
            textDocument: { uri: ACCOUNT_URI },
            text: ACCOUNT_SRC,
          }),
        );

        const result = yield* Effect.promise(() =>
          dispatcher.dispatch('rename', {
            textDocument: { uri: ACCOUNT_URI },
            position: { line: 1, character: 23 },
            newName: 'class', // reserved keyword
            content: ACCOUNT_SRC,
          }),
        );

        return { result };
      }).pipe(Effect.scoped);

      const { result } = await Effect.runPromise(program);

      expect(result).not.toBeNull();
      expect(result).toHaveProperty('error');
      const errResult = result as { error: { code: number; message: string } };
      expect(errResult.error).toHaveProperty('message');
      expect(errResult.error.message).toContain('keyword');
    }, 120_000);

    // W-23631084 review regression: renaming a field whose subclass references it
    // via `super.field` or a bare inherited access must DECLINE (no partial edit),
    // because the single-file standalone scan cannot resolve the subclass→ancestor
    // relationship and would otherwise rename the declaration while leaving the
    // subclass references dangling.
    it('declines renaming a field referenced by a subclass via super/inherited access', async () => {
      const BASE_URI = 'file:///test/Base.cls';
      const BASE_SRC = `public class Base {
    public Integer total;
}`;
      const CHILD_URI = 'file:///test/Child.cls';
      const CHILD_SRC = `public class Child extends Base {
    public void bump() {
        super.total = 1;
        total = total + 1;
    }
}`;
      const INHERIT_SOURCES: Record<string, string> = {
        [BASE_URI]: BASE_SRC,
        [CHILD_URI]: CHILD_SRC,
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
          (uri) => INHERIT_SOURCES[uri],
        );
        wireProductionMediator(topology, dispatcher, logger);
        yield* runRemoteStdlibWarmupPhase(topology, 1);

        for (const uri of [BASE_URI, CHILD_URI]) {
          yield* Effect.promise(() =>
            dispatcher.dispatch('documentOpen', {
              document: {
                uri,
                languageId: 'apex',
                version: 1,
                getText: () => INHERIT_SOURCES[uri],
              },
              textDocument: { uri },
              text: INHERIT_SOURCES[uri],
            }),
          );
        }

        // Cursor on Base.total declaration (line 1, char 19).
        const result = yield* Effect.promise(() =>
          dispatcher.dispatch('rename', {
            textDocument: { uri: BASE_URI },
            position: { line: 1, character: 19 },
            newName: 'amount',
            content: BASE_SRC,
          }),
        );
        return { result };
      }).pipe(Effect.scoped);

      const { result } = await Effect.runPromise(program);

      // Must decline with an error — NOT a partial WorkspaceEdit that renames
      // Base.total's declaration while leaving Child's super.total / bare total
      // dangling.
      expect(result).not.toBeNull();
      expect(result).toHaveProperty('error');
      expect(result).not.toHaveProperty('changes');
      const errResult = result as { error: { code: number; message: string } };
      expect(errResult.error.message).toContain('Cannot safely rename');
    }, 120_000);

    // W-23631086 review finding #2: the declaring-type anchor must be an FQN, not
    // the short type name. Two outer classes each hold an inner `Inner` with a
    // `total` field; renaming OuterOne.Inner.total must NOT touch
    // OuterTwo.Inner.total (the short name `Inner` is identical for both).
    it('does NOT rename a same-named inner field of a DIFFERENT outer class (FQN anchor)', async () => {
      const OUTER_ONE_URI = 'file:///test/OuterOne.cls';
      const OUTER_ONE_SRC = `public class OuterOne {
    public class Inner {
        public Integer total;
        public void f() {
            total = 1;
        }
    }
}`;
      const OUTER_TWO_URI = 'file:///test/OuterTwo.cls';
      const OUTER_TWO_SRC = `public class OuterTwo {
    public class Inner {
        public Integer total;
        public void f() {
            total = 2;
        }
    }
}`;
      const NESTED_SOURCES: Record<string, string> = {
        [OUTER_ONE_URI]: OUTER_ONE_SRC,
        [OUTER_TWO_URI]: OUTER_TWO_SRC,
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
          (uri) => NESTED_SOURCES[uri],
        );
        wireProductionMediator(topology, dispatcher, logger);
        yield* runRemoteStdlibWarmupPhase(topology, 1);

        for (const uri of [OUTER_ONE_URI, OUTER_TWO_URI]) {
          yield* Effect.promise(() =>
            dispatcher.dispatch('documentOpen', {
              document: {
                uri,
                languageId: 'apex',
                version: 1,
                getText: () => NESTED_SOURCES[uri],
              },
              textDocument: { uri },
              text: NESTED_SOURCES[uri],
            }),
          );
        }

        // Cursor on OuterOne.Inner.total declaration (line 2, char 24).
        const result = yield* Effect.promise(() =>
          dispatcher.dispatch('rename', {
            textDocument: { uri: OUTER_ONE_URI },
            position: { line: 2, character: 24 },
            newName: 'amount',
            content: OUTER_ONE_SRC,
          }),
        );
        return { result };
      }).pipe(Effect.scoped);

      const { result } = await Effect.runPromise(program);
      logger.debug(`[rename-field:nested-fqn] ${JSON.stringify(result)}`);

      const edit = result as {
        changes?: Record<string, Array<{ range: any; newText: string }>>;
      } | null;
      expect(edit?.changes).toBeDefined();

      // OuterOne.cls is renamed (declaration + implicit-this usage).
      const oneEdits = edit!.changes![OUTER_ONE_URI];
      expect(oneEdits).toBeDefined();
      expect(oneEdits.length).toBeGreaterThan(0);
      // OuterTwo.cls's same-named inner field must be untouched.
      expect(edit!.changes![OUTER_TWO_URI]).toBeUndefined();
    }, 120_000);

    // W-24093717: two nested types in ONE file share both a leaf name and a
    // field name (not compilable Apex, but accepted by the parser), so their
    // members get identical symbol ids. The cursor position, not declaration
    // order, must pick the type. Run with both declaration orders and a cursor
    // in the SECOND-declared type's field, which previously resolved to the
    // first type's field.
    it("renames the cursor's same-leaf nested field, in both declaration orders (W-24093717)", async () => {
      const leafBlock = (outer: string, method: string) =>
        `    public class ${outer} {
        public class Leaf {
            public Integer total;
            public void ${method}() { total = 1; }
        }
    }`;
      const FWD_URI = 'file:///test/SameLeafFwd.cls';
      const FWD_SRC = `public class SameLeafFwd {
${leafBlock('Wrapper', 'f')}
${leafBlock('Other', 'g')}
}`;
      const REV_URI = 'file:///test/SameLeafRev.cls';
      const REV_SRC = `public class SameLeafRev {
${leafBlock('Other', 'g')}
${leafBlock('Wrapper', 'f')}
}`;
      const LEAF_SOURCES: Record<string, string> = {
        [FWD_URI]: FWD_SRC,
        [REV_URI]: REV_SRC,
      };
      // 0-based: first block `total` decl line 3 / usage 4; second block 9 / 10.
      const SECOND_LINES = [9, 10];
      const FIELD_COLUMN = 28;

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
          (uri) => LEAF_SOURCES[uri],
        );
        wireProductionMediator(topology, dispatcher, logger);
        yield* runRemoteStdlibWarmupPhase(topology, 1);

        for (const uri of [FWD_URI, REV_URI]) {
          yield* Effect.promise(() =>
            dispatcher.dispatch('documentOpen', {
              document: {
                uri,
                languageId: 'apex',
                version: 1,
                getText: () => LEAF_SOURCES[uri],
              },
              textDocument: { uri },
              text: LEAF_SOURCES[uri],
            }),
          );
        }

        const renameAt = (uri: string) =>
          Effect.promise(() =>
            dispatcher.dispatch('rename', {
              textDocument: { uri },
              position: { line: SECOND_LINES[0], character: FIELD_COLUMN },
              newName: 'amount',
              content: LEAF_SOURCES[uri],
            }),
          );
        const fwd = yield* renameAt(FWD_URI);
        const rev = yield* renameAt(REV_URI);
        return { fwd, rev };
      }).pipe(Effect.scoped);

      const { fwd, rev } = await Effect.runPromise(program);
      logger.debug(`[rename-field:same-leaf] ${JSON.stringify({ fwd, rev })}`);

      for (const [uri, result] of [
        [FWD_URI, fwd],
        [REV_URI, rev],
      ] as const) {
        const edit = result as {
          changes?: Record<string, Array<{ range: any; newText: string }>>;
          error?: { message: string };
        } | null;
        // Never a wrong edit: whatever is returned may only touch the cursor
        // type's own lines (the second-declared block).
        const lines = (edit?.changes?.[uri] ?? [])
          .map((e) => e.range.start.line)
          .sort((a, b) => a - b);
        expect(lines.every((l) => SECOND_LINES.includes(l))).toBe(true);
        // And it must actually rename that type's field (declaration + usage).
        expect(lines).toEqual(SECOND_LINES);
      }
    }, 120_000);

    // W-23631084 P1: an IN-FILE-resolvable static qualifier (`Account.total`
    // inside a NESTED class of `Account`) must be renamed end-to-end without a
    // partial/corrupt edit. The parser emits the qualifier as a CLASS_REFERENCE
    // co-located at the field token (not a VARIABLE_USAGE), which findFieldOccurrences
    // now recognizes as a static access of the declaring type. Before the fix this
    // access was dropped (classified implicit-`this` on the unrelated enclosing
    // Helper), so renaming the declaration left `Account.total` dangling.
    it('renames an inner-class access of the OUTER type static field (no partial edit)', async () => {
      const OUTER_STATIC_URI = 'file:///test/OuterStatic.cls';
      const OUTER_STATIC_SRC = `public class Account {
    public static Integer total;
    public class Helper {
        void m() {
            Account.total = 5;
        }
    }
}`;
      const sources: Record<string, string> = {
        [OUTER_STATIC_URI]: OUTER_STATIC_SRC,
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
          (uri) => sources[uri],
        );
        wireProductionMediator(topology, dispatcher, logger);
        yield* runRemoteStdlibWarmupPhase(topology, 1);

        yield* Effect.promise(() =>
          dispatcher.dispatch('documentOpen', {
            document: {
              uri: OUTER_STATIC_URI,
              languageId: 'apex',
              version: 1,
              getText: () => OUTER_STATIC_SRC,
            },
            textDocument: { uri: OUTER_STATIC_URI },
            text: OUTER_STATIC_SRC,
          }),
        );

        // Cursor on the Account.total declaration (line 1, char 26 = `total`).
        const result = yield* Effect.promise(() =>
          dispatcher.dispatch('rename', {
            textDocument: { uri: OUTER_STATIC_URI },
            position: { line: 1, character: 26 },
            newName: 'amount',
            content: OUTER_STATIC_SRC,
          }),
        );
        return { result };
      }).pipe(Effect.scoped);

      const { result } = await Effect.runPromise(program);
      logger.debug(`[rename-field:outer-static] ${JSON.stringify(result)}`);

      // A WorkspaceEdit came back (NOT a decline / error).
      const edit = result as {
        changes?: Record<string, Array<{ range: any; newText: string }>>;
        error?: unknown;
      } | null;
      expect(edit?.error).toBeUndefined();
      expect(edit?.changes).toBeDefined();

      const edits = edit!.changes![OUTER_STATIC_URI];
      expect(edits).toBeDefined();
      // Declaration (line 1) + the static `Account.total` access inside Helper
      // (line 4) are both renamed — the inner-class access is NOT dangled.
      expect(edits.length).toBeGreaterThanOrEqual(2);
      edits.forEach((e) => expect(e.newText).toBe('amount'));
      expect(edits.some((e) => e.range.start.line === 4)).toBe(true);
    }, 120_000);

    // W-23631086 review finding #5: the cursor URI must ALWAYS be scanned with
    // the live buffer, even when the data-owner does not return it as a stored
    // candidate. Rename requests the FULL stored document set (W-23631084
    // review), but the cursor file can still be ABSENT from the store —
    // an unsaved/newly-modified buffer that was never documentOpen'd. An empty (or
    // cursor-less) stored set is NOT a decline: the live cursor buffer is inserted
    // and scanned, so its implicit-this usages are still found and renamed.
    it('scans the cursor buffer even when absent from the candidate set', async () => {
      const UNOPENED_URI = 'file:///test/Unopened.cls';
      const UNOPENED_SRC = `public class Unopened {
    public Integer total;

    public void bump() {
        total = total + 1;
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
        const dispatcher = makeWorkerDispatcher(topology, logger, (uri) =>
          uri === UNOPENED_URI ? UNOPENED_SRC : FIELD_SOURCES[uri],
        );
        wireProductionMediator(topology, dispatcher, logger);
        yield* runRemoteStdlibWarmupPhase(topology, 1);

        // Deliberately do NOT documentOpen UNOPENED_URI — it is absent from the
        // data-owner store, so the document-set query cannot return it. Its
        // occurrences must still be found via the inserted live cursor buffer.
        const result = yield* Effect.promise(() =>
          dispatcher.dispatch('rename', {
            textDocument: { uri: UNOPENED_URI },
            position: { line: 1, character: 23 }, // on `total` declaration
            newName: 'amount',
            content: UNOPENED_SRC,
          }),
        );
        return { result };
      }).pipe(Effect.scoped);

      const { result } = await Effect.runPromise(program);
      logger.debug(`[rename-field:cursor-absent] ${JSON.stringify(result)}`);

      const edit = result as {
        changes?: Record<string, Array<{ range: any; newText: string }>>;
      } | null;
      expect(edit?.changes).toBeDefined();

      // The cursor file's declaration + two implicit-this usages are renamed,
      // even though the data owner never returned it as a stored candidate.
      const edits = edit!.changes![UNOPENED_URI];
      expect(edits).toBeDefined();
      expect(edits.length).toBeGreaterThanOrEqual(3);
      edits.forEach((e) => expect(e.newText).toBe('amount'));
    }, 120_000);

    // W-23631086 review finding #2: CompilerService.compile RECOVERS from
    // malformed Apex — it returns a partial SymbolTable plus a non-empty errors
    // array rather than throwing. A candidate that lexically mentions the field
    // but failed to parse cleanly may have DROPPED the occurrence we need to
    // rewrite, so its symbol table is an incomplete semantic view. The rename
    // must decline (not silently skip it and emit a partial edit) even though no
    // exception is thrown.
    it('declines when a candidate file compiles with parser errors (diagnostic path)', async () => {
      const CLEAN_URI = 'file:///test/CleanField.cls';
      const CLEAN_SRC = `public class CleanField {
    public Integer total;
}`;
      // Broken.cls lexically contains `total` but does not parse cleanly (missing
      // semicolon + malformed method), so compile returns errors and a partial
      // table in which the `total` reference may be absent.
      const BROKEN_URI = 'file:///test/Broken.cls';
      const BROKEN_SRC = `public class Broken {
    public void oops() {
        Integer total = 1
        total = total +
    }
`;
      const BROKEN_SOURCES: Record<string, string> = {
        [CLEAN_URI]: CLEAN_SRC,
        [BROKEN_URI]: BROKEN_SRC,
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
          (uri) => BROKEN_SOURCES[uri],
        );
        wireProductionMediator(topology, dispatcher, logger);
        yield* runRemoteStdlibWarmupPhase(topology, 1);

        for (const uri of [CLEAN_URI, BROKEN_URI]) {
          yield* Effect.promise(() =>
            dispatcher.dispatch('documentOpen', {
              document: {
                uri,
                languageId: 'apex',
                version: 1,
                getText: () => BROKEN_SOURCES[uri],
              },
              textDocument: { uri },
              text: BROKEN_SOURCES[uri],
            }),
          );
        }

        // Rename CleanField.total — Broken.cls is a candidate (mentions `total`)
        // but compiles with errors.
        const result = yield* Effect.promise(() =>
          dispatcher.dispatch('rename', {
            textDocument: { uri: CLEAN_URI },
            position: { line: 1, character: 19 }, // on `total` declaration
            newName: 'amount',
            content: CLEAN_SRC,
          }),
        );
        return { result };
      }).pipe(Effect.scoped);

      const { result } = await Effect.runPromise(program);
      logger.debug(`[rename-field:broken-candidate] ${JSON.stringify(result)}`);

      // Declines with an error — never a partial edit that renames the clean
      // declaration while the broken candidate's occurrences go unanalyzed.
      expect(result).not.toBeNull();
      expect(result).toHaveProperty('error');
      expect(result).not.toHaveProperty('changes');
      const errResult = result as { error: { code: number; message: string } };
      expect(errResult.error.message).toContain('Cannot safely rename');
    }, 120_000);

    it('declines when a candidate references the field via a method-result receiver (W-23631084)', async () => {
      const ACCOUNT_URI = 'file:///test/AccountMr.cls';
      const ACCOUNT_SRC = `public class AccountMr {
    public Integer total;
}`;
      // Caller reaches the field through a method RESULT (`getAccount().total`),
      // a qualified access whose receiver type cannot be proven standalone. It
      // must be classified unsafe so the whole rename declines — never a partial
      // edit that renames the declaration and leaves this reference dangling.
      const CALLER_URI = 'file:///test/CallerMr.cls';
      const CALLER_SRC = `public class CallerMr {
    public AccountMr getAccount() { return null; }
    public void use() {
        Integer x = getAccount().total;
    }
}`;
      const SOURCES: Record<string, string> = {
        [ACCOUNT_URI]: ACCOUNT_SRC,
        [CALLER_URI]: CALLER_SRC,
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
          (uri) => SOURCES[uri],
        );
        wireProductionMediator(topology, dispatcher, logger);
        yield* runRemoteStdlibWarmupPhase(topology, 1);

        for (const uri of [ACCOUNT_URI, CALLER_URI]) {
          yield* Effect.promise(() =>
            dispatcher.dispatch('documentOpen', {
              document: {
                uri,
                languageId: 'apex',
                version: 1,
                getText: () => SOURCES[uri],
              },
              textDocument: { uri },
              text: SOURCES[uri],
            }),
          );
        }

        const result = yield* Effect.promise(() =>
          dispatcher.dispatch('rename', {
            textDocument: { uri: ACCOUNT_URI },
            position: { line: 1, character: 19 }, // on `total` declaration
            newName: 'amount',
            content: ACCOUNT_SRC,
          }),
        );
        return { result };
      }).pipe(Effect.scoped);

      const { result } = await Effect.runPromise(program);
      logger.debug(`[rename-field:method-receiver] ${JSON.stringify(result)}`);

      // Declines with an error — never a partial edit that renames the
      // declaration while `getAccount().total` is left dangling.
      expect(result).not.toBeNull();
      expect(result).toHaveProperty('error');
      expect(result).not.toHaveProperty('changes');
      const errResult = result as { error: { code: number; message: string } };
      expect(errResult.error.message).toContain('Cannot safely rename');
    }, 120_000);

    it('declines when a candidate references the field via a constructor-result receiver (W-23631084)', async () => {
      const ACCOUNT_URI = 'file:///test/AccountCr.cls';
      const ACCOUNT_SRC = `public class AccountCr {
    public Integer total;
}`;
      // Caller reaches the field through a CONSTRUCTOR result
      // (`new AccountCr().total`). The parser now represents this as a multi-hop
      // chain leaf that cannot be attributed standalone, so the whole rename must
      // decline — never a declaration-only partial edit that dangles this
      // reference.
      const CALLER_URI = 'file:///test/CallerCr.cls';
      const CALLER_SRC = `public class CallerCr {
    public void use() {
        Integer x = new AccountCr().total;
    }
}`;
      const SOURCES: Record<string, string> = {
        [ACCOUNT_URI]: ACCOUNT_SRC,
        [CALLER_URI]: CALLER_SRC,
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
          (uri) => SOURCES[uri],
        );
        wireProductionMediator(topology, dispatcher, logger);
        yield* runRemoteStdlibWarmupPhase(topology, 1);

        for (const uri of [ACCOUNT_URI, CALLER_URI]) {
          yield* Effect.promise(() =>
            dispatcher.dispatch('documentOpen', {
              document: {
                uri,
                languageId: 'apex',
                version: 1,
                getText: () => SOURCES[uri],
              },
              textDocument: { uri },
              text: SOURCES[uri],
            }),
          );
        }

        const result = yield* Effect.promise(() =>
          dispatcher.dispatch('rename', {
            textDocument: { uri: ACCOUNT_URI },
            position: { line: 1, character: 19 }, // on `total` declaration
            newName: 'amount',
            content: ACCOUNT_SRC,
          }),
        );
        return { result };
      }).pipe(Effect.scoped);

      const { result } = await Effect.runPromise(program);
      logger.debug(`[rename-field:ctor-receiver] ${JSON.stringify(result)}`);

      expect(result).not.toBeNull();
      expect(result).toHaveProperty('error');
      expect(result).not.toHaveProperty('changes');
      const errResult = result as { error: { code: number; message: string } };
      expect(errResult.error.message).toContain('Cannot safely rename');
    }, 120_000);
  });

  describe('renameType reference classification (W-23631144)', () => {
    const SOURCES_TYPES: Record<string, string> = {
      'file:///t/Hue.cls': 'public enum Hue { RED, BLUE }',
      'file:///t/HueUser.cls':
        'public class HueUser {\n  public Boolean isRed(Hue c) {\n    return c == Hue.RED;\n  }\n}',
      'file:///t/Konst.cls':
        "public class Konst {\n  public static Integer CONST = 1;\n  public static String NAME = 'x';\n}",
      'file:///t/KonstUser.cls':
        'public class KonstUser {\n  Integer a = Konst.CONST;\n  Integer b = Konst.NAME.length();\n}',
      'file:///t/MySvc.cls': 'public class MySvc {\n  public void run() {}\n}',
      'file:///t/MySvcUser.cls':
        'public class MySvcUser {\n  void m() {\n    MySvc mySvc = new MySvc();\n    mySvc.run();\n  }\n}',
      'file:///t/Holder.cls':
        'public class Holder {\n  public class Inner {\n    public Inner() {}\n  }\n}',
      'file:///t/HolderUser.cls':
        'public class HolderUser {\n  Holder.Inner x = new Holder.Inner();\n}',
      'file:///t/Base.cls': 'public virtual class Base {}',
      'file:///t/Mid.cls': 'public virtual class Mid extends Base {}',
      'file:///t/Leaf.cls': 'public class Leaf extends Mid {}',
      // A genuine duplicate: two files declare the same top-level type.
      'file:///t/StaleOld.cls':
        'public class StaleNew {\n  public StaleNew() {}\n}',
      'file:///t/StaleNew.cls':
        'public class StaleNew {\n  public StaleNew() {}\n}',
      'file:///t/StaleUser.cls':
        'public class StaleUser {\n  StaleNew s = new StaleNew();\n}',
      'file:///t/FooT.cls': 'public class FooT {}',
      'file:///t/ClientT.cls':
        'public class ClientT {\n  public class Helper {}\n  FooT x;\n}',
      // New-name validation fixtures (W-23631147).
      'file:///t/PlainT.cls': 'public class PlainT {}',
      'file:///t/TakenName.cls': 'public class TakenName {}',
      'file:///t/BoomException.cls':
        'public class BoomException extends Exception {}',
      'file:///t/BaseException.cls':
        'public virtual class BaseException extends Exception {}',
      'file:///t/KidException.cls':
        'public class KidException extends BaseException {}',
      'file:///t/CaseT.cls': 'public class CaseT extends Unknown {}',
      'file:///t/OuterT.cls': 'public class OuterT {\n  public class Bar {}\n}',
      'file:///t/Elsewhere.cls': 'public class Elsewhere {\n  Integer Quux;\n}',
      'file:///t/QuuxSrc.cls': 'public class QuuxSrc {}',
      // Property types (W-19688623, salesforcedx-vscode#6555): the plain
      // properties (`propT`, `propSelf`) are spelled like the type
      // case-insensitively on purpose; the List/Map properties are not.
      'file:///t/PropT.cls': 'public class PropT {}',
      'file:///t/PropTUser.cls': [
        'public class PropTUser {',
        '  public PropT propT { get; set; }',
        '  public List<PropT> propTs { get; set; }',
        '  public Map<PropT, String> m { get; set; }',
        '  public Map<String, PropT> r { get; set; }',
        '  public PropTUser() {',
        '    this.propT = new PropT();',
        '  }',
        '}',
      ].join('\n'),
      'file:///t/PropSelf.cls': [
        'public class PropSelf {',
        '  public PropSelf propSelf { get; set; }',
        '  public List<PropSelf> items { get; set; }',
        '  public Map<PropSelf, String> m { get; set; }',
        '  public Map<String, PropSelf> r { get; set; }',
        '}',
      ].join('\n'),
      // Cold-state fixtures (W-25227672): each is used by exactly one test, so
      // the declaring file is never in the request worker's graph before the
      // consumer-cursor request, in any order. The property is spelled like the
      // type case-insensitively on purpose.
      'file:///t/ColdT.cls': 'public class ColdT {}',
      'file:///t/ColdTUser.cls': [
        'public class ColdTUser {',
        '  public ColdT coldT { get; set; }',
        '  public List<ColdT> coldTs { get; set; }',
        '}',
      ].join('\n'),
      'file:///t/ColdP.cls': 'public class ColdP {}',
      'file:///t/ColdPUser.cls': [
        'public class ColdPUser {',
        '  public ColdP coldP { get; set; }',
        '  public List<ColdP> coldPs { get; set; }',
        '}',
      ].join('\n'),
      // The #6555 repro: nested `Foo` used as property types, a constructor
      // call and a local by a sibling inner class (W-25227671).
      'file:///t/RenameBugDemo.cls': [
        'public class RenameBugDemo {',
        '  public class Foo {',
        '    public Foo() {}',
        '  }',
        '  public class Baz {',
        '    public Foo foo { get; set; }',
        '    public List<Foo> foos { get; set; }',
        '    public Map<Foo, String> byKey { get; set; }',
        '    public Map<String, Foo> byName { get; set; }',
        '    public Baz() {',
        '      Foo local = new Foo();',
        '      this.foo = local;',
        '    }',
        '  }',
        '}',
      ].join('\n'),
      'file:///t/RenameBugDemoUser.cls': [
        'public class RenameBugDemoUser {',
        '  RenameBugDemo.Foo f = new RenameBugDemo.Foo();',
        '}',
      ].join('\n'),
      // Nested-rename declines (W-25227671): a same-named inner type that an
      // inheriting file could mean, and two same-named types in one outer.
      'file:///t/NestOuter.cls':
        'public virtual class NestOuter {\n  public class Thing {}\n}',
      'file:///t/NestChild.cls':
        'public class NestChild extends NestOuter {\n  Thing t;\n}',
      'file:///t/NestDup.cls': [
        'public class NestDup {',
        '  public class Gizmo {}',
        '  public class Holder2 { public class Gizmo {} }',
        '}',
      ].join('\n'),
      'file:///t/NestBase.cls':
        'public virtual class NestBase {\n  public class Bolt {}\n}',
      'file:///t/NestSub.cls': [
        'public class NestSub {',
        '  public class Bolt {}',
        '  public class Kid extends NestBase { Bolt b; }',
        '}',
      ].join('\n'),
      'file:///t/NestSyn.cls':
        'public class NestSyn {\n  public class Widget {}\n}',
      'file:///t/NestSynUser.cls':
        'public class NestSynUser {\n  NestSyn.Widget w = ;\n}',
    };
    let dispatcher: ReturnType<typeof makeWorkerDispatcher>;

    beforeAll(async () => {
      const fixture = await startSharedServer(logger, SOURCES_TYPES);
      activeSharedScope = fixture.scope;
      dispatcher = fixture.dispatcher;
    }, 120_000);

    afterAll(async () => {
      if (activeSharedScope) {
        await Effect.runPromise(Scope.close(activeSharedScope, Exit.void));
        activeSharedScope = undefined;
      }
      clearRawWorkers();
    }, 30_000);

    type Result = {
      error?: { code: number; message: string };
      changes?: Record<
        string,
        Array<{
          range: {
            start: { line: number; character: number };
            end: { line: number; character: number };
          };
          newText: string;
        }>
      >;
    } | null;

    const rename = (
      uri: string,
      line: number,
      character: number,
      newName: string,
    ) =>
      dispatcher.dispatch('rename', {
        textDocument: { uri },
        position: { line, character },
        newName,
      }) as Promise<Result>;

    /** `line:col-endCol` of every edit for a uri, in position order. */
    const editsFor = (result: Result, uri: string): string[] =>
      (result?.changes?.[uri] ?? [])
        .map(
          (e) =>
            `${e.range.start.line}:${e.range.start.character}-${e.range.end.character}`,
        )
        .sort((a, b) => {
          const [al, ac] = a.split(/[:-]/).map(Number);
          const [bl, bc] = b.split(/[:-]/).map(Number);
          return al - bl || ac - bc;
        });

    it('renames an enum including its `Hue.RED` qualifier', async () => {
      const result = await rename('file:///t/Hue.cls', 0, 13, 'Tint');
      expect(result?.error).toBeUndefined();
      expect(editsFor(result, 'file:///t/Hue.cls')).toEqual(['0:12-15']);
      expect(editsFor(result, 'file:///t/HueUser.cls')).toEqual([
        '1:23-26',
        '2:16-19',
      ]);
    }, 120_000);

    it('renames a class used as a static qualifier without overlapping edits', async () => {
      const result = await rename('file:///t/Konst.cls', 0, 14, 'Konst2');
      expect(result?.error).toBeUndefined();
      expect(editsFor(result, 'file:///t/KonstUser.cls')).toEqual([
        '1:14-19',
        '2:14-19',
      ]);
    }, 120_000);

    it('leaves a same-named local variable and its usages untouched', async () => {
      const result = await rename('file:///t/MySvc.cls', 0, 14, 'MySvc2');
      expect(result?.error).toBeUndefined();
      expect(editsFor(result, 'file:///t/MySvcUser.cls')).toEqual([
        '2:4-9',
        '2:22-27',
      ]);
    }, 120_000);

    it('renames both `Holder` qualifiers of `Holder.Inner`', async () => {
      const result = await rename('file:///t/Holder.cls', 0, 14, 'Holder2');
      expect(result?.error).toBeUndefined();
      expect(editsFor(result, 'file:///t/HolderUser.cls')).toEqual([
        '1:2-8',
        '1:23-29',
      ]);
    }, 120_000);

    it('renames a class that extends a user class and is extended by one', async () => {
      const result = await rename('file:///t/Mid.cls', 0, 22, 'Mid2');
      expect(result?.error).toBeUndefined();
      expect(editsFor(result, 'file:///t/Leaf.cls')).toEqual(['0:26-29']);
      expect(editsFor(result, 'file:///t/Mid.cls')).toEqual(['0:21-24']);
    }, 120_000);

    // W-19688623 / salesforcedx-vscode#6555: property type references.
    it('renames property, List<> and Map<> key/value property types in a second file', async () => {
      const result = await rename('file:///t/PropT.cls', 0, 14, 'PropT2');
      expect(result?.error).toBeUndefined();
      expect(editsFor(result, 'file:///t/PropT.cls')).toEqual(['0:13-18']);
      expect(editsFor(result, 'file:///t/PropTUser.cls')).toEqual([
        '1:9-14',
        '2:14-19',
        '3:13-18',
        '4:21-26',
        '6:21-26',
      ]);
    }, 120_000);

    it('renames property types declared in the declaring file itself', async () => {
      const result = await rename('file:///t/PropSelf.cls', 0, 14, 'PropSelf2');
      expect(result?.error).toBeUndefined();
      expect(editsFor(result, 'file:///t/PropSelf.cls')).toEqual([
        '0:13-21',
        '1:9-17',
        '2:14-22',
        '3:13-21',
        '4:21-29',
      ]);
    }, 120_000);

    it('renames the type from a property type token in a second file', async () => {
      const result = await rename('file:///t/PropTUser.cls', 2, 16, 'PropT3');
      expect(result?.error).toBeUndefined();
      expect(editsFor(result, 'file:///t/PropT.cls')).toEqual(['0:13-18']);
      expect(editsFor(result, 'file:///t/PropTUser.cls')).toEqual([
        '1:9-14',
        '2:14-19',
        '3:13-18',
        '4:21-26',
        '6:21-26',
      ]);
    }, 120_000);

    it.each([
      ['a plain property type (property spelled like the type)', 1, 11],
      ['a Map<> key property type (property `m`)', 3, 15],
      ['a Map<> value property type (property `r`)', 4, 23],
    ])(
      'renames the type from the cursor on %s',
      async (_label, line, character) => {
        const result = await rename(
          'file:///t/PropTUser.cls',
          line,
          character,
          'PropT4',
        );
        expect(result?.error).toBeUndefined();
        expect(editsFor(result, 'file:///t/PropTUser.cls')).toEqual([
          '1:9-14',
          '2:14-19',
          '3:13-18',
          '4:21-26',
          '6:21-26',
        ]);
        expect(editsFor(result, 'file:///t/PropT.cls')).toEqual(['0:13-18']);
      },
      120_000,
    );

    // W-25227672: a consumer-file type cursor whose declaring file was never
    // loaded by the request worker renames the TYPE, not the same-named
    // property (`coldT`), which a case-insensitive name lookup also matches.
    it('renames the type, not a same-named property, from a cold consumer cursor', async () => {
      const result = await rename('file:///t/ColdTUser.cls', 2, 16, 'ColdT2');
      expect(result?.error).toBeUndefined();
      expect(editsFor(result, 'file:///t/ColdT.cls')).toEqual(['0:13-18']);
      expect(editsFor(result, 'file:///t/ColdTUser.cls')).toEqual([
        '1:9-14',
        '2:14-19',
      ]);
    }, 120_000);

    it('prepareRename offers the type, not a same-named property, from a cold consumer cursor', async () => {
      const result = (await dispatcher.dispatch('prepareRename', {
        textDocument: { uri: 'file:///t/ColdPUser.cls' },
        position: { line: 2, character: 16 },
      })) as {
        range: {
          start: { line: number; character: number };
          end: { line: number; character: number };
        };
        placeholder: string;
      } | null;
      expect(result).toEqual({
        range: {
          start: { line: 2, character: 14 },
          end: { line: 2, character: 19 },
        },
        placeholder: 'ColdP',
      });
    }, 120_000);

    // The W-19688623 / salesforcedx-vscode#6555 repro is a NESTED class
    // (W-25227671): the inner type, its constructor and every use in the sibling
    // inner class `Baz` and in another file are renamed; the same-spelled
    // property `foo` is not.
    const NESTED_DEMO_EDITS = [
      '1:15-18', // class Foo
      '2:11-14', // constructor Foo()
      '5:11-14', // Foo foo
      '6:16-19', // List<Foo>
      '7:15-18', // Map<Foo, String>
      '8:23-26', // Map<String, Foo>
      '10:6-9', // Foo local
      '10:22-25', // new Foo()
    ];
    const NESTED_USER_EDITS = ['1:16-19', '1:42-45'];

    it.each([
      ['the nested class name', 1, 15],
      ['its constructor', 2, 12],
      ['a sibling-class property type', 5, 12],
      ['a sibling-class `new Foo()`', 10, 23],
    ])(
      'renames a nested class and its sibling-class references from %s',
      async (_label, line, character) => {
        const result = await rename(
          'file:///t/RenameBugDemo.cls',
          line,
          character,
          'Foo2',
        );
        expect(result?.error).toBeUndefined();
        expect(editsFor(result, 'file:///t/RenameBugDemo.cls')).toEqual(
          NESTED_DEMO_EDITS,
        );
        expect(editsFor(result, 'file:///t/RenameBugDemoUser.cls')).toEqual(
          NESTED_USER_EDITS,
        );
        expect(
          Object.values(result?.changes ?? {})
            .flat()
            .every((e) => e.newText === 'Foo2'),
        ).toBe(true);
      },
      120_000,
    );

    it('renames a nested class from an `Outer.Inner` use in another file', async () => {
      const result = await rename(
        'file:///t/RenameBugDemoUser.cls',
        1,
        43,
        'Foo3',
      );
      expect(result?.error).toBeUndefined();
      expect(editsFor(result, 'file:///t/RenameBugDemo.cls')).toEqual(
        NESTED_DEMO_EDITS,
      );
      expect(editsFor(result, 'file:///t/RenameBugDemoUser.cls')).toEqual(
        NESTED_USER_EDITS,
      );
    }, 120_000);

    it('emits no RenameFile ops for a nested class even when the client supports them', async () => {
      const manager = LSPConfigurationManager.getInstance();
      const previous = manager.getClientCapabilities();
      manager.setClientCapabilities({
        workspace: {
          workspaceEdit: {
            documentChanges: true,
            resourceOperations: ['rename'],
          },
        },
      });
      try {
        const result = await rename(
          'file:///t/RenameBugDemo.cls',
          1,
          15,
          'Foo2',
        );
        expect(result?.error).toBeUndefined();
        expect(result).not.toHaveProperty('documentChanges');
        expect(editsFor(result, 'file:///t/RenameBugDemo.cls')).toEqual(
          NESTED_DEMO_EDITS,
        );
      } finally {
        manager.setClientCapabilities(previous);
      }
    }, 120_000);

    it.each([
      ['its outer type', 'RenameBugDemo'],
      ['a sibling inner type', 'Baz'],
    ])(
      'declines renaming a nested class onto the name of %s',
      async (_label, newName) => {
        const result = await rename(
          'file:///t/RenameBugDemo.cls',
          1,
          15,
          newName,
        );
        expect(result?.error?.code).toBe(-32600);
        expect(result?.error?.message).toContain('already declares');
        expect(result).not.toHaveProperty('changes');
      },
      120_000,
    );

    it('declines a nested rename when an inheriting file uses the bare name', async () => {
      const result = await rename('file:///t/NestOuter.cls', 1, 16, 'Thing2');
      expect(result?.error?.code).toBe(-32600);
      expect(result?.error?.message).toContain('reached through inheritance');
      expect(result).not.toHaveProperty('changes');
    }, 120_000);

    it('declines a nested rename when the outer declares two same-named types', async () => {
      const result = await rename('file:///t/NestDup.cls', 1, 16, 'Gizmo2');
      expect(result?.error?.code).toBe(-32600);
      expect(result?.error?.message).toContain('more than one type named');
      expect(result).not.toHaveProperty('changes');
    }, 120_000);

    it('declines a nested rename when a sibling inherits a same-named inner type', async () => {
      // Inside `Kid`, `Bolt` could be NestBase.Bolt (inherited) or NestSub.Bolt.
      const result = await rename('file:///t/NestSub.cls', 1, 16, 'Bolt2');
      expect(result?.error?.code).toBe(-32600);
      expect(result?.error?.message).toContain('could inherit');
      expect(result).not.toHaveProperty('changes');
    }, 120_000);

    it('declines a nested rename when a file mentioning it has syntax errors', async () => {
      const result = await rename('file:///t/NestSyn.cls', 1, 16, 'Widget2');
      expect(result?.error?.code).toBe(-32600);
      expect(result?.error?.message).toContain('did not parse cleanly');
      expect(result).not.toHaveProperty('changes');
    }, 120_000);

    // Standard SObject names (`Account`, …) are NOT covered: the codebase has no
    // static list of them (SObjectRegistry recognizes custom suffixes only), and
    // inventing one would be unowned semantic state. Only loaded symbols and the
    // standard Apex library are checked.
    it.each(['Database', 'Schema'])(
      'declines a rename onto the standard library type name %s',
      async (name) => {
        const result = await rename('file:///t/Konst.cls', 0, 14, name);
        expect(result?.error?.code).toBe(-32600);
        expect(result?.error?.message).toContain('standard library');
      },
      120_000,
    );

    it('declines a rename onto a name a referencing file already declares', async () => {
      const result = await rename('file:///t/FooT.cls', 0, 14, 'Helper');
      expect(result?.error?.code).toBe(-32600);
      expect(result?.error?.message).toContain('already declares');
    }, 120_000);

    it('declines a rename onto an existing type name, case-insensitively', async () => {
      const result = await rename('file:///t/PlainT.cls', 0, 14, 'takenname');
      expect(result?.error?.code).toBe(-32600);
      expect(result?.error?.message).toContain('already exists');
      expect(result).not.toHaveProperty('changes');
      expect(result).not.toHaveProperty('documentChanges');
    }, 120_000);

    it.each([
      [
        'a non-Exception class to an *Exception name',
        'PlainT',
        'PlainException',
        "cannot end in 'Exception'",
      ],
      [
        'an Exception subclass to a name without the suffix',
        'BoomException',
        'Boom',
        "must end in 'Exception'",
      ],
      [
        'a cross-file Exception subclass to a name without the suffix',
        'KidException',
        'Kid',
        "must end in 'Exception'",
      ],
    ])(
      'rejects renaming %s',
      async (_label, file, newName, message) => {
        const result = await rename(`file:///t/${file}.cls`, 0, 14, newName);
        expect(result?.error?.code).toBe(-32602);
        expect(result?.error?.message).toContain(message);
      },
      120_000,
    );

    it.each([
      ['an Exception subclass', 'BoomException', 'KaboomException'],
      ['a cross-file Exception subclass', 'KidException', 'KidTwoException'],
    ])(
      'allows renaming %s to another *Exception name',
      async (_label, file, newName) => {
        const result = await rename(`file:///t/${file}.cls`, 0, 14, newName);
        expect(result?.error).toBeUndefined();
        expect(result?.changes).toBeDefined();
      },
      120_000,
    );

    it('declines a rename onto a nested type declared in the declaring file', async () => {
      const result = await rename('file:///t/OuterT.cls', 0, 14, 'Bar');
      expect(result?.error?.code).toBe(-32600);
      expect(result?.error?.message).toContain('already declares');
    }, 120_000);

    it('skips new-name validation for a case-only rename', async () => {
      // CaseT extends an unresolvable class, which would otherwise decline the
      // Exception-rule check; changing only the case cannot affect that rule.
      const result = await rename('file:///t/CaseT.cls', 0, 14, 'caset');
      expect(result?.error).toBeUndefined();
      expect(result?.changes).toBeDefined();
    }, 120_000);

    it('does not check the new name against files the rename does not edit', async () => {
      // Elsewhere declares a field named `Quux` but never mentions QuuxSrc.
      const result = await rename('file:///t/QuuxSrc.cls', 0, 14, 'Quux');
      expect(result?.error).toBeUndefined();
      expect(result?.changes).toBeDefined();
    }, 120_000);

    it('declines when another file also declares the same top-level type', async () => {
      // StaleOld.cls and StaleNew.cls both declare `StaleNew`: a real duplicate
      // (the server evicts a moved file's old URI, so a lingering copy is not
      // expected to occur). It must decline, naming the other file.
      const result = await rename('file:///t/StaleNew.cls', 1, 10, 'StaleNext');
      expect(result?.error?.code).toBe(-32600);
      expect(result?.error?.message).toContain('also declares');
      expect(result?.error?.message).toContain('file:///t/StaleOld.cls');
      expect(result).not.toHaveProperty('changes');
      expect(result).not.toHaveProperty('documentChanges');
    }, 120_000);

    const prepare = (uri: string, line: number, character: number) =>
      dispatcher.dispatch('prepareRename', {
        textDocument: { uri },
        position: { line, character },
      }) as Promise<{
        range: {
          start: { line: number; character: number };
          end: { line: number; character: number };
        };
        placeholder: string;
      } | null>;

    it('prepareRename works from a parameter-type usage', async () => {
      const info = await prepare('file:///t/HueUser.cls', 1, 24);
      expect(info?.placeholder).toBe('Hue');
      expect(info?.range.start).toEqual({ line: 1, character: 23 });
      expect(info?.range.end).toEqual({ line: 1, character: 26 });
    }, 120_000);

    it('prepareRename works on a nested class used by a sibling inner class', async () => {
      const info = await prepare('file:///t/RenameBugDemo.cls', 5, 12);
      expect(info?.placeholder).toBe('Foo');
      expect(info?.range.start).toEqual({ line: 5, character: 11 });
      expect(info?.range.end).toEqual({ line: 5, character: 14 });
    }, 120_000);

    it('prepareRename works from an `extends` clause', async () => {
      const info = await prepare('file:///t/Mid.cls', 0, 35);
      expect(info?.placeholder).toBe('Base');
    }, 120_000);

    it('prepareRename works from a static-access qualifier and spans only the name', async () => {
      const info = await prepare('file:///t/KonstUser.cls', 1, 16);
      expect(info?.placeholder).toBe('Konst');
      expect(info?.range.start).toEqual({ line: 1, character: 14 });
      expect(info?.range.end).toEqual({ line: 1, character: 19 });
    }, 120_000);
  });

  describe('renameField hierarchy conflict detection (W-23631086)', () => {
    // A class with TWO fields: renaming one to the other's name is a same-type
    // declaration collision — CheckMemberConflicts (4.0) must reject it.
    const CONFLICT_URI = 'file:///test/ConflictSample.cls';
    const CONFLICT_SRC = `public class ConflictSample {
    public Integer total;
    public Integer amount;

    public void use() {
        total = 1;
        amount = 2;
    }
}`;

    const CONFLICT_SOURCES: Record<string, string> = {
      [CONFLICT_URI]: CONFLICT_SRC,
    };

    describe('stored conflict cases on one shared server', () => {
      let dispatcher: ReturnType<typeof makeWorkerDispatcher>;

      beforeAll(async () => {
        const fixture = await startSharedServer(logger, CONFLICT_SOURCES);
        activeSharedScope = fixture.scope;
        dispatcher = fixture.dispatcher;
      }, 120_000);

      afterAll(async () => {
        if (activeSharedScope) {
          await Effect.runPromise(Scope.close(activeSharedScope, Exit.void));
          activeSharedScope = undefined;
        }
        clearRawWorkers();
      }, 30_000);

      const runRename = (newName: string) =>
        dispatcher.dispatch('rename', {
          textDocument: { uri: CONFLICT_URI },
          position: { line: 1, character: 19 },
          newName,
          content: CONFLICT_SRC,
        });

      it('rejects a rename that collides with a same-type field', async () => {
        // Renaming `total` → `amount` collides with the sibling field `amount`.
        const result = await runRename('amount');

        expect(result).not.toBeNull();
        expect(result).toHaveProperty('error');
        const errResult = result as {
          error: { code: number; message: string };
        };
        expect(errResult.error).toHaveProperty('message');
        // The message names the colliding new name; it is NOT a WorkspaceEdit.
        expect(errResult.error.message).toContain('amount');
        expect(result).not.toHaveProperty('changes');
      }, 120_000);

      it('allows a rename to a non-colliding name', async () => {
        // `quantity` collides with nothing → a real WorkspaceEdit, no error.
        const result = await runRename('quantity');

        const edit = result as {
          changes?: Record<string, unknown>;
          error?: unknown;
        } | null;
        expect(edit).not.toBeNull();
        expect(edit?.error).toBeUndefined();
        expect(edit?.changes).toBeDefined();
        expect(Object.keys(edit!.changes!)).toContain(CONFLICT_URI);
      }, 120_000);
    });

    // W-23631086 review (P1): when CheckMemberConflicts (4.0) is UNAVAILABLE —
    // the declaring type never reached the data-owner store because it was never
    // documentOpen'd — the query FAILS CLOSED (rejects). The old catch failed
    // OPEN and proceeded, but the Stage 6 occurrence scan only classifies
    // REFERENCES, so renaming `total`→`amount` in a class that already declares
    // BOTH would have minted a duplicate `amount` declaration. The catch now runs
    // a local, parser-owned same-type check against the live cursor buffer and
    // DECLINES, so NO WorkspaceEdit is produced.
    it('declines a same-type collision when the conflict query is unavailable', async () => {
      const UNSTORED_URI = 'file:///test/UnstoredConflict.cls';
      // Plain class (not virtual/abstract, no extends/implements) declaring BOTH
      // `total` and `amount`. Deliberately NOT documentOpen'd below.
      const UNSTORED_SRC = `public class UnstoredConflict {
    public Integer total;
    public Integer amount;

    public void use() {
        total = 1;
        amount = 2;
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
        const dispatcher = makeWorkerDispatcher(topology, logger, (uri) =>
          uri === UNSTORED_URI ? UNSTORED_SRC : CONFLICT_SOURCES[uri],
        );
        wireProductionMediator(topology, dispatcher, logger);
        yield* runRemoteStdlibWarmupPhase(topology, 1);

        // Deliberately do NOT documentOpen UNSTORED_URI — it never reaches the
        // data-owner store, so CheckMemberConflicts rejects and the catch runs
        // the local parser-owned check against the live buffer below.
        const result = yield* Effect.promise(() =>
          dispatcher.dispatch('rename', {
            textDocument: { uri: UNSTORED_URI },
            position: { line: 1, character: 19 }, // on `total` declaration
            newName: 'amount',
            content: UNSTORED_SRC,
          }),
        );
        return { result };
      }).pipe(Effect.scoped);

      const { result } = await Effect.runPromise(program);
      logger.debug(
        `[rename-field:unstored-same-type-collision] ${JSON.stringify(result)}`,
      );

      // Same-type collision detected locally → RenameErrorResult, no edit.
      expect(result).not.toBeNull();
      expect(result).toHaveProperty('error');
      const errResult = result as { error: { code: number; message: string } };
      expect(errResult.error.code).toBe(-32600);
      expect(errResult.error.message).toContain('amount');
      expect(result).not.toHaveProperty('changes');
    }, 120_000);

    // W-24133328: METHOD analogue of the test above. The same-signature
    // collision must still be detected locally when the data-owner conflict
    // query is unavailable (the declaring type was never stored).
    it('declines a same-signature method collision when the conflict query is unavailable (W-24133328)', async () => {
      const UNSTORED_URI = 'file:///test/UnstoredMethodConflict.cls';
      const UNSTORED_SRC = `public class UnstoredMethodConflict {
    public void alpha(Integer a) { }
    public void beta(Integer a) { }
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
        const dispatcher = makeWorkerDispatcher(topology, logger, (uri) =>
          uri === UNSTORED_URI ? UNSTORED_SRC : CONFLICT_SOURCES[uri],
        );
        wireProductionMediator(topology, dispatcher, logger);
        yield* runRemoteStdlibWarmupPhase(topology, 1);

        // Deliberately do NOT documentOpen UNSTORED_URI (see the field test).
        const result = yield* Effect.promise(() =>
          dispatcher.dispatch('rename', {
            textDocument: { uri: UNSTORED_URI },
            position: { line: 1, character: 18 }, // inside `alpha`
            newName: 'beta',
            content: UNSTORED_SRC,
          }),
        );
        return { result };
      }).pipe(Effect.scoped);

      const { result } = await Effect.runPromise(program);
      logger.debug(
        `[rename-method:unstored-same-signature-collision] ${JSON.stringify(result)}`,
      );

      expect(result).not.toBeNull();
      expect(result).toHaveProperty('error');
      const errResult = result as { error: { code: number; message: string } };
      expect(errResult.error.code).toBe(-32600);
      expect(errResult.error.message).toContain('same signature');
      expect(result).not.toHaveProperty('changes');
    }, 120_000);
  });

  // W-23631132 (5.2): renameMethod WorkspaceEdit construction. Slice-3 smoke test
  // for the wiring (dispatch → ResolveMethodRenameFamily assist → candidate scan →
  // findMethodOccurrences → override-declaration collection → WorkspaceEdit). The
  // comprehensive cross-file override / interface / static / overload suite is 5.4.
  describe('renameMethod (W-23631132)', () => {
    it('renames an instance method declaration and its in-class calls', async () => {
      const METHOD_URI = 'file:///test/MethodSample.cls';
      const METHOD_SRC = `public class MethodSample {
    public Integer compute() {
        return helper() + this.helper();
    }

    public Integer helper() {
        return 1;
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
        const dispatcher = makeWorkerDispatcher(topology, logger, (uri) =>
          uri === METHOD_URI ? METHOD_SRC : undefined,
        );
        wireProductionMediator(topology, dispatcher, logger);
        yield* runRemoteStdlibWarmupPhase(topology, 1);

        yield* Effect.promise(() =>
          dispatcher.dispatch('documentOpen', {
            document: {
              uri: METHOD_URI,
              languageId: 'apex',
              version: 1,
              getText: () => METHOD_SRC,
            },
            textDocument: { uri: METHOD_URI },
            text: METHOD_SRC,
          }),
        );
        const readiness = yield* Effect.promise(() =>
          dispatcher.awaitSymbolDataReady!(METHOD_URI, 1, 10_000),
        );
        expect(readiness.ready).toBe(true);

        // Cursor on the `helper` DECLARATION (LSP line 5 `    public Integer
        // helper() {`, char 21 — inside `helper`).
        const result = yield* Effect.promise(() =>
          dispatcher.dispatch('rename', {
            textDocument: { uri: METHOD_URI },
            position: { line: 5, character: 21 },
            newName: 'assist',
            content: METHOD_SRC,
          }),
        );
        return { result };
      }).pipe(Effect.scoped);

      const { result } = await Effect.runPromise(program);
      logger.debug(`[rename-method:single-file] ${JSON.stringify(result)}`);

      const edit = result as {
        changes?: Record<string, Array<{ range: any; newText: string }>>;
      } | null;
      expect(edit?.changes).toBeDefined();
      const edits = edit!.changes![METHOD_URI];
      expect(edits).toBeDefined();
      // Declaration + bare `helper()` call + `this.helper()` call.
      expect(edits.length).toBeGreaterThanOrEqual(3);
      edits.forEach((e) => expect(e.newText).toBe('assist'));
      // The declaration (LSP line 5) must be among the edits.
      expect(edits.some((e) => e.range.start.line === 5)).toBe(true);
    }, 120_000);
  });
});
