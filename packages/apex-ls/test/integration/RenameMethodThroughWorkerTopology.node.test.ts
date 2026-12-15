/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

/**
 * renameMethod worker-topology tests (W-23631132 / WI 5.2, slice 4).
 *
 * Exercises resolveMethodRename end-to-end across the worker boundary:
 *   dispatch('rename') → request-pool `DispatchRename` handler →
 *   data-owner assist `dataOwner:ResolveMethodRenameFamily` (family cone +
 *   override declaration sites) → per-candidate `findMethodOccurrences` scan →
 *   multi-file WorkspaceEdit (declaration + all calls + every override decl).
 *
 * The KEY proof is the cross-file OVERRIDE case: renaming a base method must
 * also rewrite each subclass/implementor override DECLARATION, which is only
 * discoverable from the data-owner's COMPLETE inheritance cone. That cone only
 * exists after a full workspace load (Begin → ingest → compile → Drain) — plain
 * documentOpen does NOT resolve cross-file override edges — so this suite copies
 * CheckMemberConflicts' SUITE-LEVEL setup: one Scope-owned topology + one
 * ingested/compiled/drained workspace built in `beforeAll`. Each test then
 * dispatches a single pool rename via the production mediator (required so the
 * pool's requestCoordinatorAssistance reaches the data-owner assist).
 *
 * Every fixture uses a unique type name and a unique target method name so all
 * fixtures coexist in ONE workspace without cross-contamination.
 */

import * as path from 'node:path';
import { Effect, Exit, Scope } from 'effect';
import {
  getLogger,
  setLogLevel,
  type LoggerInterface,
  type WorkerRole,
} from '@salesforce/apex-lsp-shared';
import {
  clearRawWorkers,
  initializeTopology,
  makeNodeWorkerLayer,
  makeWorkerDispatcher,
  getRawWorkers,
  getAssistancePorts,
  getWorkerNames,
  runRemoteStdlibWarmupPhase,
  type WorkerTopology,
} from '../../src/server/WorkerCoordinator';
import { CoordinatorAssistanceMediator } from '../../src/server/CoordinatorAssistanceMediator';
import { createPrimaryAssistanceHandler } from '../../src/server/CoordinatorPrimaryAssistanceHandler';
import { ResourceLoaderProxy } from '../../src/server/ResourceLoaderProxy';

const WORKER_ENTRY = path.resolve(__dirname, '../../dist/worker.platform.js');
const COMPILATION_POOL_SIZE = 2;
const SESSION_ID = 'rename-method-shared-session';

const workerLayerFactory = (role: WorkerRole) =>
  makeNodeWorkerLayer(WORKER_ENTRY, {
    name: `test-${role}`,
    workerData: {
      role,
      compilationPoolSize: COMPILATION_POOL_SIZE,
      compilationConcurrency: 1,
    },
  });

// --- Fixtures ---------------------------------------------------------------
// Cursor positions are LSP 0-based {line, character}, placed INSIDE the method-
// name token (columns computed against the raw source below).

// Case 1: cross-file override. RmBase.run() is overridden by RmChild.run().
const RM_BASE_URI = 'file:///test/RmBase.cls';
const RM_BASE_SRC = `public virtual class RmBase {
    public virtual void run() { }
}`;
const RM_CHILD_URI = 'file:///test/RmChild.cls';
const RM_CHILD_SRC = `public class RmChild extends RmBase {
    public override void run() { }
}`;

// Case 2: interface implementer. RmGreeter implements RmIGreeter.greet().
const RM_IGREETER_URI = 'file:///test/RmIGreeter.cls';
const RM_IGREETER_SRC = `public interface RmIGreeter {
    void greet();
}`;
const RM_GREETER_URI = 'file:///test/RmGreeter.cls';
const RM_GREETER_SRC = `public class RmGreeter implements RmIGreeter {
    public void greet() { }
}`;

// Case 3: static method (no family cone) + an in-class call.
const RM_UTIL_URI = 'file:///test/RmUtil.cls';
const RM_UTIL_SRC = `public class RmUtil {
    public static Integer compute() { return 1; }
    public static Integer caller() { return compute(); }
}`;

// Case 4: overload disambiguation — rename the 0-arg m() only.
const RM_OVERLOAD_URI = 'file:///test/RmOverload.cls';
const RM_OVERLOAD_SRC = `public class RmOverload {
    public void m() { }
    public void m(Integer x) { }
    public void caller() { m(); }
}`;

// Case 5: unsafe method-result receiver → decline.
const RM_PRODUCT_URI = 'file:///test/RmProduct.cls';
const RM_PRODUCT_SRC = `public class RmProduct {
    public void ship() { }
}`;
const RM_FACTORY_URI = 'file:///test/RmFactory.cls';
const RM_FACTORY_SRC = `public class RmFactory {
    public RmProduct build() { return new RmProduct(); }
    public void go() { build().ship(); }
}`;

// Case 6 (review P1): cross-file SAME-ARITY overloads. Renaming pick(Integer)
// must decline because a caller's untyped same-arity call pick('hi') could bind
// the OTHER overload, and argumentTypes are never populated to disambiguate.
const RM_SVC_URI = 'file:///test/RmSvc.cls';
const RM_SVC_SRC = `public class RmSvc {
    public void pick(Integer a) { }
    public void pick(String a) { }
}`;
const RM_SVCCALLER_URI = 'file:///test/RmSvcCaller.cls';
const RM_SVCCALLER_SRC = `public class RmSvcCaller {
    public void run(RmSvc s) { s.pick('hi'); }
}`;

// Case 7 (review P2): SIBLING override with no calls. Renaming from the mid-cone
// override RmCircle.draw must also rename the sibling RmSquare.draw declaration
// (both override RmShape.draw), not silently leave it behind.
const RM_SHAPE_URI = 'file:///test/RmShape.cls';
const RM_SHAPE_SRC = `public virtual class RmShape {
    public virtual void draw() { }
}`;
const RM_CIRCLE_URI = 'file:///test/RmCircle.cls';
const RM_CIRCLE_SRC = `public class RmCircle extends RmShape {
    public override void draw() { }
}`;
const RM_SQUARE_URI = 'file:///test/RmSquare.cls';
const RM_SQUARE_SRC = `public class RmSquare extends RmShape {
    public override void draw() { }
}`;

// Case 8 (re-review 5.2): STATIC method inherited by a subclass. Statics are
// inherited/callable in Apex, so renaming the base static must also rename the
// subclass's inherited call (`RmStatChild` does NOT redeclare `tally`).
const RM_STATBASE_URI = 'file:///test/RmStatBase.cls';
const RM_STATBASE_SRC = `public virtual class RmStatBase {
    public static Integer tally() { return 1; }
}`;
const RM_STATCHILD_URI = 'file:///test/RmStatChild.cls';
const RM_STATCHILD_SRC = `public class RmStatChild extends RmStatBase {
    public Integer use() { return tally(); }
}`;

// Case 9 (re-review 5.2): static method HIDING. `RmStatHideChild` redeclares a
// same-name static (a DISTINCT method), so renaming the base static must NOT
// rename the child's declaration or its call — the child's call cannot be proven
// unrelated standalone, so the rename fail-closes (declines) rather than corrupt.
const RM_STATHIDEBASE_URI = 'file:///test/RmStatHideBase.cls';
const RM_STATHIDEBASE_SRC = `public virtual class RmStatHideBase {
    public static Integer score() { return 1; }
}`;
const RM_STATHIDECHILD_URI = 'file:///test/RmStatHideChild.cls';
const RM_STATHIDECHILD_SRC = `public class RmStatHideChild extends RmStatHideBase {
    public static Integer score() { return 2; }
    public Integer use() { return score(); }
}`;

// Case 10 (WI 5.3): conflict detection. Renaming alpha(Integer)→beta collides
// with the SAME-signature beta(Integer); renaming alpha(Integer)→gamma does NOT
// collide with the different-signature gamma(String) (a legal overload).
const RM_CONFLICT_URI = 'file:///test/RmConflict.cls';
const RM_CONFLICT_SRC = `public class RmConflict {
    public void alpha(Integer a) { }
    public void beta(Integer a) { }
    public void gamma(String a) { }
}`;

// Case 11 (W-24842442): anonymous Apex (.apex) call sites. The script calls the
// static method on line 1 (line-1 columns must not be shifted by the synthetic
// `{` wrapper) and again on line 2.
const RM_ANONUTIL_URI = 'file:///test/RmAnonUtil.cls';
const RM_ANONUTIL_SRC = `public class RmAnonUtil {
    public static Integer anonCompute() { return 1; }
}`;
const RM_ANON_SCRIPT_URI = 'file:///test/rm-anon-script.apex';
const RM_ANON_SCRIPT_SRC = `Integer a = RmAnonUtil.anonCompute();
System.debug(RmAnonUtil.anonCompute());
Integer rmAnonLocal = 1;
rmAnonLocal = rmAnonLocal + 1;`;

const SOURCES: Record<string, string> = {
  [RM_BASE_URI]: RM_BASE_SRC,
  [RM_CHILD_URI]: RM_CHILD_SRC,
  [RM_IGREETER_URI]: RM_IGREETER_SRC,
  [RM_GREETER_URI]: RM_GREETER_SRC,
  [RM_UTIL_URI]: RM_UTIL_SRC,
  [RM_OVERLOAD_URI]: RM_OVERLOAD_SRC,
  [RM_PRODUCT_URI]: RM_PRODUCT_SRC,
  [RM_FACTORY_URI]: RM_FACTORY_SRC,
  [RM_SVC_URI]: RM_SVC_SRC,
  [RM_SVCCALLER_URI]: RM_SVCCALLER_SRC,
  [RM_SHAPE_URI]: RM_SHAPE_SRC,
  [RM_CIRCLE_URI]: RM_CIRCLE_SRC,
  [RM_SQUARE_URI]: RM_SQUARE_SRC,
  [RM_STATBASE_URI]: RM_STATBASE_SRC,
  [RM_STATCHILD_URI]: RM_STATCHILD_SRC,
  [RM_STATHIDEBASE_URI]: RM_STATHIDEBASE_SRC,
  [RM_STATHIDECHILD_URI]: RM_STATHIDECHILD_SRC,
  [RM_CONFLICT_URI]: RM_CONFLICT_SRC,
  [RM_ANONUTIL_URI]: RM_ANONUTIL_SRC,
  [RM_ANON_SCRIPT_URI]: RM_ANON_SCRIPT_SRC,
};

const WORKSPACE_ENTRIES = Object.entries(SOURCES).map(([uri, content]) => ({
  uri,
  content,
  // The client sends `apex-anon` for .apex scripts.
  languageId: uri.endsWith('.apex')
    ? ('apex-anon' as const)
    : ('apex' as const),
  version: 1,
}));

const stubConnection = {
  sendRequest: async () => null,
  sendNotification: async () => undefined,
};

// Copied from RenameThroughWorkerTopology: wires the pool's assistance channel
// to the data owner so `dataOwner:ResolveMethodRenameFamily` / `...Candidates`
// requests are answered via queryDataOwner.
function wireProductionMediator(
  topology: WorkerTopology,
  dispatcher: ReturnType<typeof makeWorkerDispatcher>,
  logger: LoggerInterface,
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

type EditList = Array<{
  range: {
    start: { line: number; character: number };
    end: { line: number; character: number };
  };
  newText: string;
}>;
type RenameResult = {
  changes?: Record<string, EditList>;
  error?: { code: number; message: string };
} | null;

describe('renameMethod through the worker topology (W-23631132, slice 4)', () => {
  let logger: LoggerInterface;
  let scope: Scope.Closeable;
  let dispatcher: ReturnType<typeof makeWorkerDispatcher>;

  beforeAll(async () => {
    setLogLevel('error');
    logger = getLogger();

    // Long-lived, suite-owned scope keeps the workers alive across every test.
    scope = Effect.runSync(Scope.make());

    const setup = Effect.gen(function* () {
      const topology = yield* initializeTopology({
        poolSize: 1,
        enableResourceLoader: true,
        compilationPoolSize: COMPILATION_POOL_SIZE,
        compilationConcurrency: 1,
        logger,
        logLevel: 'error',
        workerLayerFactory,
      });
      const d = makeWorkerDispatcher(topology, logger, (uri) => SOURCES[uri]);
      wireProductionMediator(topology, d, logger);
      yield* runRemoteStdlibWarmupPhase(topology, 1);

      const session = d.createWorkspaceLoadSessionDispatcher();
      const ingest = d.createBatchIngestionDispatcher();
      const compile = d.createDataOwnerCompileDispatcher();

      // Begin → ingest → compile → Drain builds the COMPLETE inheritance cone,
      // so cross-file override / implementor edges resolve.
      yield* Effect.promise(() =>
        session({ _tag: 'BeginWorkspaceLoadSession', sessionId: SESSION_ID }),
      );
      yield* Effect.promise(() => ingest(SESSION_ID, WORKSPACE_ENTRIES));
      yield* Effect.promise(() =>
        compile({ sessionId: SESSION_ID, entries: WORKSPACE_ENTRIES }),
      );
      yield* Effect.promise(() =>
        session({ _tag: 'DrainDeferredReferences', sessionId: SESSION_ID }),
      );
      return d;
    });

    dispatcher = await Effect.runPromise(
      Effect.provideService(setup, Scope.Scope, scope),
    );
  }, 120_000);

  afterAll(async () => {
    if (scope) {
      await Effect.runPromise(Scope.close(scope, Exit.void));
    }
    clearRawWorkers();
  }, 30_000);

  // Dispatch a single pool rename with the cursor file's live buffer content.
  const rename = (
    uri: string,
    position: { line: number; character: number },
    newName: string,
  ): Promise<RenameResult> =>
    dispatcher.dispatch('rename', {
      textDocument: { uri },
      position,
      newName,
      content: SOURCES[uri],
    }) as Promise<RenameResult>;

  const range = (line: number, start: number, end: number) => ({
    start: { line, character: start },
    end: { line, character: end },
  });

  // Dispatch a single pool prepareRename with the cursor file's live buffer.
  const prepareRename = (
    uri: string,
    position: { line: number; character: number },
  ): Promise<{
    range: {
      start: { line: number; character: number };
      end: { line: number; character: number };
    };
    placeholder: string;
  } | null> =>
    dispatcher.dispatch('prepareRename', {
      textDocument: { uri },
      position,
      content: SOURCES[uri],
    }) as Promise<{
      range: {
        start: { line: number; character: number };
        end: { line: number; character: number };
      };
      placeholder: string;
    } | null>;

  // W-23631152: DispatchPrepareRename now dispatches local → field → method, so
  // F2 opens the rename box on a method cursor in a fully ingested workspace
  // (the same cone these rename tests exercise). prepareRename returns only the
  // identifier range + placeholder — it does not walk the family — so a method
  // DECLARATION cursor resolves to its own identifier range here.
  it('returns prepareRename range for a method DECLARATION cursor (W-23631152)', async () => {
    // Cursor on RmBase.run declaration (LSP line 1, char 25 — inside `run`),
    // the same position the override rename test uses.
    const result = await prepareRename(RM_BASE_URI, { line: 1, character: 25 });
    logger.debug(`[prepare-rename:method-decl] ${JSON.stringify(result)}`);

    expect(result).not.toBeNull();
    expect(result!.range.start.line).toBe(1);
    expect(result!.range.end.line).toBe(1);
    expect(result!.range.start.character).toBeLessThanOrEqual(25);
    expect(result!.range.end.character).toBeGreaterThan(25);
    expect(result!.placeholder).toBe('run');
  }, 120_000);

  it('returns the usage range for a method CALL cursor (W-23631152)', async () => {
    // Cursor on RmUtil.caller()'s in-body `compute()` CALL (LSP line 2, char
    // 47). prepareRename must return the CALL's identifier range (via
    // exactCursorReference), not the declaration on line 1.
    const result = await prepareRename(RM_UTIL_URI, { line: 2, character: 47 });
    logger.debug(`[prepare-rename:method-call] ${JSON.stringify(result)}`);

    expect(result).not.toBeNull();
    expect(result!.range.start.line).toBe(2);
    expect(result!.range.end.line).toBe(2);
    expect(result!.range.start.character).toBeLessThanOrEqual(47);
    expect(result!.range.end.character).toBeGreaterThan(47);
    expect(result!.placeholder).toBe('compute');
  }, 120_000);

  it('renames a base method AND its cross-file override declaration', async () => {
    // Cursor on RmBase.run declaration (LSP line 1, char 25 — inside `run`).
    const result = await rename(
      RM_BASE_URI,
      { line: 1, character: 25 },
      'execute',
    );
    logger.debug(`[rename-method:override] ${JSON.stringify(result)}`);

    expect(result?.error).toBeUndefined();
    expect(result?.changes).toBeDefined();
    const changes = result!.changes!;
    // BOTH the base and the child override declaration files are edited.
    expect(Object.keys(changes).sort()).toEqual(
      [RM_BASE_URI, RM_CHILD_URI].sort(),
    );

    // Base: the `run` declaration on line 1 is renamed to `execute`.
    const baseEdits = changes[RM_BASE_URI];
    expect(baseEdits.length).toBeGreaterThan(0);
    baseEdits.forEach((e) => expect(e.newText).toBe('execute'));
    expect(baseEdits.some((e) => e.range.start.line === 1)).toBe(true);

    // KEY PROOF: the child OVERRIDE DECLARATION (line 1 of RmChild) is renamed.
    const childEdits = changes[RM_CHILD_URI];
    expect(childEdits.length).toBeGreaterThan(0);
    childEdits.forEach((e) => expect(e.newText).toBe('execute'));
    expect(childEdits.some((e) => e.range.start.line === 1)).toBe(true);
  }, 120_000);

  it('renames an interface method AND its implementor declaration', async () => {
    // Cursor on RmIGreeter.greet declaration (LSP line 1, char 11).
    const result = await rename(
      RM_IGREETER_URI,
      { line: 1, character: 11 },
      'hail',
    );
    logger.debug(`[rename-method:interface] ${JSON.stringify(result)}`);

    expect(result?.error).toBeUndefined();
    expect(result?.changes).toBeDefined();
    const changes = result!.changes!;
    // Both the interface declaration and the implementor declaration renamed.
    expect(changes[RM_IGREETER_URI]).toBeDefined();
    expect(changes[RM_GREETER_URI]).toBeDefined();
    expect(changes[RM_IGREETER_URI].every((e) => e.newText === 'hail')).toBe(
      true,
    );
    expect(changes[RM_GREETER_URI].every((e) => e.newText === 'hail')).toBe(
      true,
    );
  }, 120_000);

  it('renames a static method declaration and its in-class call (no cone)', async () => {
    // Cursor on RmUtil.compute declaration (LSP line 1, char 29).
    const result = await rename(
      RM_UTIL_URI,
      { line: 1, character: 29 },
      'calc',
    );
    logger.debug(`[rename-method:static] ${JSON.stringify(result)}`);

    expect(result?.error).toBeUndefined();
    expect(result?.changes).toBeDefined();
    const changes = result!.changes!;
    // Static method: family is the declaring type alone — only RmUtil edited.
    expect(Object.keys(changes)).toEqual([RM_UTIL_URI]);
    const edits = changes[RM_UTIL_URI];
    // Declaration (line 1) + the compute() call (line 2).
    expect(edits.length).toBeGreaterThanOrEqual(2);
    edits.forEach((e) => expect(e.newText).toBe('calc'));
    expect(edits.some((e) => e.range.start.line === 1)).toBe(true);
    expect(edits.some((e) => e.range.start.line === 2)).toBe(true);
  }, 120_000);

  it('renames an inherited static call in a subclass cross-file (re-review 5.2)', async () => {
    // Cursor on RmStatBase.tally declaration (LSP line 1, char 28). Statics are
    // inherited, so RmStatChild's unqualified `tally()` call binds to this static
    // and must be renamed too — the descendant cone is now part of the occurrence
    // family for statics.
    const result = await rename(
      RM_STATBASE_URI,
      { line: 1, character: 28 },
      'count',
    );
    logger.debug(`[rename-method:static-inherited] ${JSON.stringify(result)}`);

    expect(result?.error).toBeUndefined();
    expect(result?.changes).toBeDefined();
    const changes = result!.changes!;
    // Base declaration renamed AND the subclass's inherited call renamed.
    expect(changes[RM_STATBASE_URI]).toBeDefined();
    expect(changes[RM_STATCHILD_URI]).toBeDefined();
    Object.values(changes)
      .flat()
      .forEach((e) => expect(e.newText).toBe('count'));
  }, 120_000);

  it('declines a static rename when a subclass HIDES it with its own static (re-review 5.2)', async () => {
    // Cursor on RmStatHideBase.score (LSP line 1, char 28). RmStatHideChild
    // redeclares a same-name static (method hiding — a DISTINCT method), so its
    // `score()` call cannot be proven unrelated standalone → fail closed (decline)
    // rather than rename a call that binds to the child's own static.
    const result = await rename(
      RM_STATHIDEBASE_URI,
      { line: 1, character: 28 },
      'points',
    );
    logger.debug(`[rename-method:static-hiding] ${JSON.stringify(result)}`);

    expect(result).not.toBeNull();
    expect(result).toHaveProperty('error');
    expect(result).not.toHaveProperty('changes');
    expect(result!.error!.code).toBe(-32600);
  }, 120_000);

  it('renames only the 0-arg overload, leaving m(Integer x) untouched', async () => {
    // Cursor on the 0-arg m() declaration (LSP line 1, char 16).
    const result = await rename(
      RM_OVERLOAD_URI,
      { line: 1, character: 16 },
      'run',
    );
    logger.debug(`[rename-method:overload] ${JSON.stringify(result)}`);

    expect(result?.error).toBeUndefined();
    expect(result?.changes).toBeDefined();
    const edits = result!.changes![RM_OVERLOAD_URI];
    expect(edits).toBeDefined();
    edits.forEach((e) => expect(e.newText).toBe('run'));
    // The 0-arg declaration (line 1) and its call in caller() (line 3) renamed.
    expect(edits.some((e) => e.range.start.line === 1)).toBe(true);
    expect(edits.some((e) => e.range.start.line === 3)).toBe(true);
    // The m(Integer x) declaration (line 2) is NOT renamed (arity distinguishes).
    expect(edits.some((e) => e.range.start.line === 2)).toBe(false);
  }, 120_000);

  it('declines when a candidate reaches the method via a method-result receiver', async () => {
    // Cursor on RmProduct.ship declaration (LSP line 1, char 17). RmFactory's
    // `build().ship()` is a method-result receiver that cannot be proven
    // standalone → the whole rename must decline (no partial edit).
    const result = await rename(
      RM_PRODUCT_URI,
      { line: 1, character: 17 },
      'deliver',
    );
    logger.debug(`[rename-method:decline] ${JSON.stringify(result)}`);

    expect(result).not.toBeNull();
    expect(result).toHaveProperty('error');
    expect(result).not.toHaveProperty('changes');
    expect(result!.error!.code).toBe(-32600);
    expect(typeof result!.error!.message).toBe('string');
    expect(result!.error!.message.length).toBeGreaterThan(0);
  }, 120_000);

  it('declines a cross-file untyped call to a same-arity overload (review P1)', async () => {
    // Cursor on RmSvc.pick(Integer) declaration (LSP line 1, char 18). RmSvc
    // declares two arity-1 overloads; RmSvcCaller's `s.pick('hi')` is untyped
    // (argumentTypes never populated) so it could bind pick(String). The family
    // is arity-ambiguous, so the whole rename must DECLINE — never silently
    // rewrite that call while leaving pick(String) behind.
    const result = await rename(
      RM_SVC_URI,
      { line: 1, character: 18 },
      'choose',
    );
    logger.debug(
      `[rename-method:overload-crossfile] ${JSON.stringify(result)}`,
    );

    expect(result).not.toBeNull();
    expect(result).toHaveProperty('error');
    expect(result).not.toHaveProperty('changes');
    expect(result!.error!.code).toBe(-32600);
    expect(result!.error!.message.length).toBeGreaterThan(0);
  }, 120_000);

  it('renames a SIBLING override declaration with no calls (review P2)', async () => {
    // Cursor on the mid-cone override RmCircle.draw (LSP line 1, char 27).
    // RmSquare.draw is a SIBLING override (both extend RmShape) with no call
    // sites — it must still be renamed, not silently left behind.
    const result = await rename(
      RM_CIRCLE_URI,
      { line: 1, character: 27 },
      'render',
    );
    logger.debug(`[rename-method:sibling] ${JSON.stringify(result)}`);

    expect(result?.error).toBeUndefined();
    expect(result?.changes).toBeDefined();
    const changes = result!.changes!;
    // All three override declarations renamed — including the sibling RmSquare.
    expect(changes[RM_SHAPE_URI]).toBeDefined();
    expect(changes[RM_CIRCLE_URI]).toBeDefined();
    expect(changes[RM_SQUARE_URI]).toBeDefined();
    Object.values(changes)
      .flat()
      .forEach((e) => expect(e.newText).toBe('render'));
  }, 120_000);

  it('declines a rename that collides with a SAME-signature method (WI 5.3)', async () => {
    // Cursor on RmConflict.alpha(Integer) (LSP line 1, char 18). beta(Integer)
    // already exists with the same signature → conflict → decline.
    const result = await rename(
      RM_CONFLICT_URI,
      { line: 1, character: 18 },
      'beta',
    );
    logger.debug(`[rename-method:conflict] ${JSON.stringify(result)}`);

    expect(result).not.toBeNull();
    expect(result).toHaveProperty('error');
    expect(result).not.toHaveProperty('changes');
    expect(result!.error!.code).toBe(-32600);
    expect(result!.error!.message).toMatch(/already exists/i);
  }, 120_000);

  it('allows a rename that only matches a DIFFERENT-signature overload (WI 5.3)', async () => {
    // alpha(Integer) → gamma. Only gamma(String) exists — a legal overload at a
    // different signature, so no conflict; the rename proceeds.
    const result = await rename(
      RM_CONFLICT_URI,
      { line: 1, character: 18 },
      'gamma',
    );
    logger.debug(`[rename-method:overload-ok] ${JSON.stringify(result)}`);

    expect(result?.error).toBeUndefined();
    expect(result?.changes).toBeDefined();
    const edits = result!.changes![RM_CONFLICT_URI];
    expect(edits).toBeDefined();
    // alpha's declaration (line 1) renamed to gamma.
    expect(edits.some((e) => e.range.start.line === 1)).toBe(true);
    edits.forEach((e) => expect(e.newText).toBe('gamma'));
  }, 120_000);

  it('skips the conflict check for a no-op / case-only rename (WI 5.3)', async () => {
    // alpha → Alpha (case-only): the check is skipped (it would self-conflict),
    // so the rename proceeds rather than erroring.
    const result = await rename(
      RM_CONFLICT_URI,
      { line: 1, character: 18 },
      'Alpha',
    );
    logger.debug(`[rename-method:case-only] ${JSON.stringify(result)}`);

    expect(result?.error).toBeUndefined();
    expect(result?.changes).toBeDefined();
    expect(
      result!.changes![RM_CONFLICT_URI].some((e) => e.newText === 'Alpha'),
    ).toBe(true);
  }, 120_000);

  it('rejects an invalid method newName with a validation error (WI 5.3)', async () => {
    // `2bad` is not a valid Apex identifier → validateRenameName rejects it with
    // a -32602 ResponseError before any edit or conflict query.
    const result = await rename(
      RM_CONFLICT_URI,
      { line: 1, character: 18 },
      '2bad',
    );
    logger.debug(`[rename-method:invalid-name] ${JSON.stringify(result)}`);

    expect(result).not.toBeNull();
    expect(result).toHaveProperty('error');
    expect(result).not.toHaveProperty('changes');
    expect(result!.error!.code).toBe(-32602);
    expect(result!.error!.message.length).toBeGreaterThan(0);
  }, 120_000);

  it('renames a .cls static method and its call sites in a .apex script (W-24842442)', async () => {
    // Cursor on RmAnonUtil.anonCompute declaration (LSP line 1, char 30).
    const result = await rename(
      RM_ANONUTIL_URI,
      { line: 1, character: 30 },
      'anonCalc',
    );
    logger.debug(`[rename-method:anon-from-cls] ${JSON.stringify(result)}`);

    expect(result?.error).toBeUndefined();
    const changes = result!.changes!;
    expect(Object.keys(changes).sort()).toEqual(
      [RM_ANONUTIL_URI, RM_ANON_SCRIPT_URI].sort(),
    );
    expect(changes[RM_ANONUTIL_URI].map((e) => e.range)).toEqual([
      range(1, 26, 37),
    ]);
    // Line-1 call (columns must be the raw source columns) + line-2 call.
    expect(changes[RM_ANON_SCRIPT_URI].map((e) => e.range)).toEqual([
      range(0, 23, 34),
      range(1, 24, 35),
    ]);
    Object.values(changes)
      .flat()
      .forEach((e) => expect(e.newText).toBe('anonCalc'));
  }, 120_000);

  it('renames from a call site inside a .apex script across both files (W-24842442)', async () => {
    // Cursor on the line-1 `anonCompute` call in the .apex script (char 28).
    const result = await rename(
      RM_ANON_SCRIPT_URI,
      { line: 0, character: 28 },
      'anonCalc',
    );
    logger.debug(`[rename-method:anon-from-apex] ${JSON.stringify(result)}`);

    expect(result?.error).toBeUndefined();
    const changes = result!.changes!;
    expect(Object.keys(changes).sort()).toEqual(
      [RM_ANONUTIL_URI, RM_ANON_SCRIPT_URI].sort(),
    );
    expect(changes[RM_ANONUTIL_URI].map((e) => e.range)).toEqual([
      range(1, 26, 37),
    ]);
    expect(changes[RM_ANON_SCRIPT_URI].map((e) => e.range)).toEqual([
      range(0, 23, 34),
      range(1, 24, 35),
    ]);
  }, 120_000);

  it('renames a local variable in a .apex script through the topology (W-24842442)', async () => {
    // Cursor on `rmAnonLocal` declaration (LSP line 2, char 10).
    const result = await rename(
      RM_ANON_SCRIPT_URI,
      { line: 2, character: 10 },
      'rmAnonTotal',
    );
    logger.debug(`[rename-local:anon] ${JSON.stringify(result)}`);

    expect(result?.error).toBeUndefined();
    const changes = result!.changes!;
    expect(Object.keys(changes)).toEqual([RM_ANON_SCRIPT_URI]);
    expect(changes[RM_ANON_SCRIPT_URI].map((e) => e.range)).toEqual([
      range(2, 8, 19),
      range(3, 0, 11),
      range(3, 14, 25),
    ]);
  }, 120_000);
});
