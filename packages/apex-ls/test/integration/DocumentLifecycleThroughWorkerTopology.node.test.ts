/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

/**
 * Document lifecycle (didClose) through the live worker topology
 * (W-23631139).
 *
 *   - A close ends the editor session, not the file: a workspace document keeps
 *     its stored text on the data owner, so stored-document scans
 *     (FindOccurrenceCandidates → rename) still see it.
 *     In-memory-only buffers (untitled:) are dropped.
 *   - A change queued before a close cannot resurrect the URI afterwards:
 *     the debounced change is cancelled, and a change already in flight is
 *     rejected by the data owner's session-epoch guard (and not compiled).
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
import {
  DocumentChangeBatcher,
  DocumentLifecycleState,
  LSPQueueManager,
  dispatchProcessOnChangeDocument,
  dispatchProcessOnCloseDocument,
  dispatchProcessOnOpenDocument,
  withDocumentSessionEpoch,
} from '@salesforce/apex-lsp-compliant-services';
import { TextDocument } from 'vscode-languageserver-textdocument';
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

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

function docEvent(uri: string, version: number, text: string) {
  return {
    document: {
      uri,
      languageId: 'apex',
      version,
      getText: () => text,
    },
    textDocument: { uri },
    text,
  };
}

describe('document lifecycle through the worker topology (W-23631139)', () => {
  let logger: LoggerInterface;
  let scope: Scope.Closeable | undefined;
  let dispatcher: Dispatcher;

  const storedContent = async (
    uri: string,
    symbolName: string,
  ): Promise<string | undefined> => {
    const res = (await dispatcher.queryDataOwner('FindOccurrenceCandidates', {
      symbolName,
    })) as { candidates: Array<{ uri: string; content: string }> };
    return res.candidates.find((c) => c.uri === uri)?.content;
  };

  const ownerVersion = async (uri: string): Promise<number | undefined> => {
    const res = (await dispatcher.queryDataOwner('QuerySymbolSubset', {
      uris: [uri],
      includeEntries: false,
    })) as { versions: Record<string, number> };
    return res.versions[uri];
  };

  // Mirrors dispatchProcessOnCloseDocument (lsp-compliant-services index):
  // bump the coordinator-side epoch, cancel the debounced change, dispatch.
  const closeLikeTheServer = (uri: string, batcher?: DocumentChangeBatcher) => {
    const sessionEpoch = DocumentLifecycleState.getInstance().markClosed(uri);
    batcher?.cancel(uri);
    return dispatcher.dispatch('documentClose', {
      document: { uri },
      textDocument: { uri },
      sessionEpoch,
    } as never);
  };

  beforeAll(async () => {
    enableConsoleLogging();
    setLogLevel(LOG_LEVEL);
    logger = getLogger();
    DocumentLifecycleState.resetInstance();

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
      const d = makeWorkerDispatcher(topology, logger);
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
  }, 120_000);

  afterAll(async () => {
    if (scope) {
      await Effect.runPromise(Scope.close(scope, Exit.void));
      scope = undefined;
    }
    clearRawWorkers();
    DocumentLifecycleState.resetInstance();
  }, 30_000);

  it('keeps an opened-then-closed workspace file visible to FindOccurrenceCandidates', async () => {
    const uri = 'file:///lifecycle/KeptConsumer.cls';
    const src = `public class KeptConsumer {
    public void run() { KeptTarget.go(); }
}`;
    await dispatcher.dispatch('documentOpen', docEvent(uri, 1, src) as never);
    expect(await storedContent(uri, 'KeptTarget')).toBe(src);

    await closeLikeTheServer(uri);

    // The stored text survives the close (old behaviour: deleted).
    expect(await storedContent(uri, 'KeptTarget')).toBe(src);
  }, 60_000);

  it('drops an untitled (in-memory-only) buffer on close', async () => {
    const uri = 'untitled:Untitled-Lifecycle';
    const src = 'public class UntitledScratch {}';
    await dispatcher.dispatch('documentOpen', docEvent(uri, 1, src) as never);
    expect(await storedContent(uri, 'UntitledScratch')).toBe(src);

    await closeLikeTheServer(uri);

    expect(await storedContent(uri, 'UntitledScratch')).toBeUndefined();
  }, 60_000);

  it('keeps an ingested workspace document on a non-filesystem scheme', async () => {
    const uri = 'custom-ws:/lifecycle/Ingested.cls';
    const src = 'public class IngestedOnly {}';
    await dispatcher.createBatchIngestionDispatcher()('lifecycle-session', [
      { uri, content: src, languageId: 'apex', version: 1 },
    ]);
    await dispatcher.dispatch('documentOpen', docEvent(uri, 2, src) as never);

    await closeLikeTheServer(uri);

    expect(await storedContent(uri, 'IngestedOnly')).toBe(src);
  }, 60_000);

  it('change → close: the debounced change never resurrects the URI (>200 ms later)', async () => {
    const uri = 'file:///lifecycle/Debounced.cls';
    const original = 'public class Debounced {}';
    const edited = 'public class Debounced { public Integer resurrected; }';
    await dispatcher.dispatch(
      'documentOpen',
      withDocumentSessionEpoch(docEvent(uri, 1, original)) as never,
    );
    expect(await ownerVersion(uri)).toBe(1);

    // Same wiring as dispatchProcessOnChangeDocument: 150 ms debounce whose
    // flush dispatches the change through the topology.
    const flushed: number[] = [];
    const batcher = new DocumentChangeBatcher(logger, async (ev) => {
      flushed.push(ev.document.version);
      await dispatcher.dispatch('documentChange', ev as never);
    });
    try {
      void batcher.enqueue(
        withDocumentSessionEpoch(docEvent(uri, 2, edited)) as never,
      );
      await closeLikeTheServer(uri, batcher);

      await sleep(300);

      expect(flushed).toEqual([]);
      expect(await storedContent(uri, 'Debounced')).toBe(original);
      expect(await ownerVersion(uri)).toBe(1);
    } finally {
      batcher.dispose();
    }
  }, 60_000);

  it('change → close through the real server dispatch path: nothing resurrected after 300 ms', async () => {
    const uri = 'file:///lifecycle/RealPath.cls';
    const original = 'public class RealPath {}';
    const edited = 'public class RealPath { public Integer resurrected; }';
    const queueManager = LSPQueueManager.getInstance();
    queueManager.setWorkerDispatcher(dispatcher);
    try {
      await dispatchProcessOnOpenDocument({
        document: TextDocument.create(uri, 'apex', 1, original),
      });
      expect(await ownerVersion(uri)).toBe(1);

      // Typing then closing inside the 150 ms debounce window.
      const change = dispatchProcessOnChangeDocument({
        document: TextDocument.create(uri, 'apex', 2, edited),
      });
      await dispatchProcessOnCloseDocument({
        document: TextDocument.create(uri, 'apex', 2, edited),
      });
      await change;
      await sleep(300);

      expect(await storedContent(uri, 'RealPath')).toBe(original);
      expect(await ownerVersion(uri)).toBe(1);
    } finally {
      queueManager.setWorkerDispatcher(null);
    }
  }, 60_000);

  it('rejects an in-flight change stamped before the close, and does not compile it', async () => {
    const uri = 'file:///lifecycle/InFlight.cls';
    const original = 'public class InFlight {}';
    const edited = 'public class InFlight { public Integer resurrected; }';
    await dispatcher.dispatch(
      'documentOpen',
      withDocumentSessionEpoch(docEvent(uri, 1, original)) as never,
    );
    // Stamped (received) BEFORE the close but delivered AFTER it — the queue
    // runs documentClose (Immediate) ahead of documentChange (Normal).
    const lateChange = withDocumentSessionEpoch(docEvent(uri, 7, edited));
    await closeLikeTheServer(uri);

    const result = (await dispatcher.dispatch(
      'documentChange',
      lateChange as never,
    )) as { accepted?: boolean } | undefined;
    await sleep(250);

    expect(result?.accepted).toBe(false);
    expect(await storedContent(uri, 'InFlight')).toBe(original);
    expect(await ownerVersion(uri)).toBe(1);

    // A reopen starts a new session: its own changes apply, while the
    // pre-close change is still rejected if it shows up again.
    const reopened = 'public class InFlight { public Integer reopened; }';
    await dispatcher.dispatch(
      'documentOpen',
      withDocumentSessionEpoch(docEvent(uri, 1, original)) as never,
    );
    await dispatcher.dispatch(
      'documentChange',
      withDocumentSessionEpoch(docEvent(uri, 2, reopened)) as never,
    );
    const replay = (await dispatcher.dispatch(
      'documentChange',
      lateChange as never,
    )) as { accepted?: boolean } | undefined;
    expect(replay?.accepted).toBe(false);
    expect(await storedContent(uri, 'InFlight')).toBe(reopened);
    expect(await ownerVersion(uri)).toBe(2);
  }, 60_000);

  // One-file workspace ingest + compile, stamped the way WorkspaceBatchHandler
  // stamps decoded entries (the coordinator's session epoch for the URI).
  const ingestFromDisk = async (
    uri: string,
    content: string,
    sessionId: string,
  ): Promise<{ compiledCount: number }> => {
    const entry = {
      uri,
      content,
      languageId: 'apex',
      version: 1,
      sessionEpoch:
        DocumentLifecycleState.getInstance().currentSessionEpoch(uri),
    };
    await dispatcher.createBatchIngestionDispatcher()(sessionId, [entry]);
    return dispatcher.createDataOwnerCompileDispatcher()({
      sessionId,
      entries: [entry],
    });
  };

  it('a workspace ingest never replaces an open editor buffer (content or symbols)', async () => {
    const uri = 'file:///lifecycle/OpenWins.cls';
    // VS Code versions start at 1, the same version the client stamps on a
    // disk read — the version check alone cannot protect the buffer.
    const buffer = 'public class OpenWins { public Integer fromBuffer; }';
    const disk = 'public class OpenWins { public Integer fromDisk; }';
    await dispatcher.dispatch(
      'documentOpen',
      withDocumentSessionEpoch(docEvent(uri, 1, buffer)) as never,
    );
    expect(await storedContent(uri, 'OpenWins')).toBe(buffer);

    const compiled = await ingestFromDisk(uri, disk, 'open-wins-session');

    expect(compiled.compiledCount).toBe(0);
    expect(await storedContent(uri, 'OpenWins')).toBe(buffer);
    expect(await ownerVersion(uri)).toBe(1);
  }, 60_000);

  it('a workspace ingest after close replaces prior editor text with on-disk text', async () => {
    const uri = 'file:///lifecycle/Discarded.cls';
    const disk = 'public class Discarded { public Integer onDisk; }';
    const unsaved = 'public class Discarded { public Integer unsaved; }';
    await dispatcher.dispatch(
      'documentOpen',
      withDocumentSessionEpoch(docEvent(uri, 1, disk)) as never,
    );
    await dispatcher.dispatch(
      'documentChange',
      withDocumentSessionEpoch(docEvent(uri, 2, unsaved)) as never,
    );
    expect(await storedContent(uri, 'Discarded')).toBe(unsaved);

    await closeLikeTheServer(uri);
    // A direct workspace ingest remains authoritative after close.
    expect(await storedContent(uri, 'Discarded')).toBe(unsaved);

    const compiled = await ingestFromDisk(uri, disk, 'discard-session');

    expect(compiled.compiledCount).toBe(1);
    expect(await storedContent(uri, 'Discarded')).toBe(disk);
    expect(await ownerVersion(uri)).toBe(1);
    // The table must follow the stored text, not just the stored version.
    const table = await tableOf(uri);
    expect(table?.metadata.documentVersion).toBe(1);
    const names = table?.symbols.map((symbol) => symbol.name) ?? [];
    expect(names).toContain('onDisk');
    expect(names).not.toContain('unsaved');
  }, 60_000);

  it('accepts undo and redo as newer versions even when source text repeats', async () => {
    const uri = 'file:///lifecycle/UndoRedo.cls';
    const original = 'public class UndoRedo { public Integer original; }';
    const edited = 'public class UndoRedo { public Integer edited; }';
    await dispatcher.dispatch(
      'documentOpen',
      withDocumentSessionEpoch(docEvent(uri, 1, original)) as never,
    );
    await dispatcher.dispatch(
      'documentChange',
      withDocumentSessionEpoch(docEvent(uri, 2, edited)) as never,
    );
    await dispatcher.dispatch(
      'documentChange',
      withDocumentSessionEpoch(docEvent(uri, 3, original)) as never,
    );
    await dispatcher.dispatch(
      'documentChange',
      withDocumentSessionEpoch(docEvent(uri, 4, edited)) as never,
    );

    expect(await ownerVersion(uri)).toBe(4);
    expect(await storedContent(uri, 'UndoRedo')).toBe(edited);
  }, 60_000);

  it('recompiles a reopened version when its content changed', async () => {
    const uri = 'file:///lifecycle/Reopen.cls';
    const oldSource = 'public class Reopen { public Integer alphaOld; }';
    const newSource = 'public class Reopen { public Integer betaNew; }';
    await dispatcher.dispatch(
      'documentOpen',
      withDocumentSessionEpoch(docEvent(uri, 1, oldSource)) as never,
    );

    await closeLikeTheServer(uri);
    await dispatcher.dispatch(
      'documentOpen',
      withDocumentSessionEpoch(docEvent(uri, 1, newSource)) as never,
    );

    expect(await ownerVersion(uri)).toBe(1);
    expect(await storedContent(uri, 'Reopen')).toBe(newSource);
    await expect
      .poll(async () =>
        (await tableOf(uri))?.symbols.map((symbol) => symbol.name),
      )
      .toContain('betaNew');
  }, 60_000);

  it('compiles the stored text of a document closed before its open compile committed', async () => {
    // The open compile runs after storage is acknowledged, so a quick close
    // can land first. The kept workspace text must still get a matching
    // table; otherwise find-references reports the file pending forever.
    const uri = 'file:///lifecycle/QuickClose.cls';
    const src = 'public class QuickClose { public Integer epsilonKept; }';
    await dispatcher.dispatch(
      'documentOpen',
      withDocumentSessionEpoch(docEvent(uri, 1, src)) as never,
    );
    await closeLikeTheServer(uri);

    expect(await storedContent(uri, 'QuickClose')).toBe(src);
    await expect
      .poll(async () =>
        (await tableOf(uri))?.symbols.map((symbol) => symbol.name),
      )
      .toContain('epsilonKept');
  }, 60_000);

  it('recompiles same-version different content within one editor session', async () => {
    // No close in between, so the session epoch is unchanged: only the text
    // identity distinguishes the second snapshot from the completed first one.
    const uri = 'file:///lifecycle/SameEpoch.cls';
    const first = 'public class SameEpoch { public Integer gammaFirst; }';
    const second = 'public class SameEpoch { public Integer deltaSecond; }';
    await dispatcher.dispatch(
      'documentOpen',
      withDocumentSessionEpoch(docEvent(uri, 1, first)) as never,
    );
    await expect
      .poll(async () =>
        (await tableOf(uri))?.symbols.map((symbol) => symbol.name),
      )
      .toContain('gammaFirst');

    await dispatcher.dispatch(
      'documentChange',
      withDocumentSessionEpoch(docEvent(uri, 1, second)) as never,
    );

    expect(await storedContent(uri, 'SameEpoch')).toBe(second);
    await expect
      .poll(async () =>
        (await tableOf(uri))?.symbols.map((symbol) => symbol.name),
      )
      .toContain('deltaSecond');
  }, 60_000);

  const tableOf = async (uri: string) => {
    const res = (await dispatcher.queryDataOwner('QuerySymbolSubset', {
      uris: [uri],
      includeEntries: true,
    })) as {
      entries: Record<
        string,
        {
          metadata: { documentVersion?: number };
          symbols: Array<{ name: string }>;
        } | null
      >;
    };
    return res.entries[uri];
  };

  const occurrenceLines = async (
    uri: string,
    symbolName: string,
    readinessBudgetMs = 2000,
    symbolKind = 'method',
  ) => {
    const res = (await dispatcher.queryDataOwner('FindReferenceOccurrences', {
      symbolName,
      symbolKind,
      excludeUris: [],
      readinessBudgetMs,
    })) as {
      occurrences: Array<{
        uri: string;
        identifierRange: { startLine: number };
      }>;
      incompleteCount: number;
    };
    return {
      incompleteCount: res.incompleteCount,
      lines: res.occurrences
        .filter((o) => o.uri === uri)
        .map((o) => o.identifierRange.startLine)
        .sort((a, b) => a - b),
    };
  };

  const callerSource = (callLine: number) =>
    [
      'public class RefReset {',
      ...Array.from({ length: callLine - 2 }, () => '  // pad'),
      '  public void run() { Target.compute(); }',
      '}',
    ].join('\n');

  it('a workspace ingest after close serves on-disk call sites, not prior editor text', async () => {
    const uri = 'file:///lifecycle/RefReset.cls';
    const disk = callerSource(2);
    const unsaved = callerSource(5);
    await dispatcher.dispatch(
      'documentOpen',
      withDocumentSessionEpoch(docEvent(uri, 1, disk)) as never,
    );
    await dispatcher.dispatch(
      'documentChange',
      withDocumentSessionEpoch(docEvent(uri, 2, unsaved)) as never,
    );
    const edited = await occurrenceLines(uri, 'compute');
    expect(edited.incompleteCount).toBe(0);
    expect(edited.lines).toHaveLength(1);

    await closeLikeTheServer(uri);
    const compiled = await ingestFromDisk(uri, disk, 'ref-reset-session');
    expect(compiled.compiledCount).toBe(1);

    // The committed table must be the v1 disk table (the v2 table must not
    // survive a commit that reports `compiled`)...
    const table = await tableOf(uri);
    expect(table?.metadata.documentVersion).toBe(1);
    // ...and find-references must read the disk ranges.
    const after = await occurrenceLines(uri, 'compute');
    expect(after.incompleteCount).toBe(0);
    expect(after.lines).toHaveLength(1);
    expect(after.lines[0]).toBeLessThan(edited.lines[0]!);
  }, 60_000);

  it('indexes same-file field occurrences from an open document', async () => {
    const uri = 'file:///lifecycle/FieldOccurrences.cls';
    const source = [
      'public class FieldOccurrences {',
      '  private List<Account> accounts;',
      '  public void first() { accounts = new List<Account>(); }',
      '  public void second() { System.debug(accounts); }',
      '}',
    ].join('\n');

    await dispatcher.dispatch(
      'documentOpen',
      withDocumentSessionEpoch(docEvent(uri, 1, source)) as never,
    );

    await expect
      .poll(() => occurrenceLines(uri, 'accounts', 2000, 'field'), {
        timeout: 10_000,
      })
      .toMatchObject({ lines: [3, 4] });
  }, 60_000);

  it('a saved file ingested at v1 after close returns its current call site and is complete, not pending', async () => {
    const uri = 'file:///lifecycle/RefSaved.cls';
    const original = callerSource(2).replace('RefReset', 'RefSaved');
    const saved = callerSource(5).replace('RefReset', 'RefSaved');
    await dispatcher.dispatch(
      'documentOpen',
      withDocumentSessionEpoch(docEvent(uri, 1, original)) as never,
    );
    await dispatcher.dispatch(
      'documentChange',
      withDocumentSessionEpoch(docEvent(uri, 2, saved)) as never,
    );
    await dispatcher.dispatch(
      'documentSave',
      withDocumentSessionEpoch(docEvent(uri, 2, saved)) as never,
    );
    await closeLikeTheServer(uri);
    await ingestFromDisk(uri, saved, 'ref-saved-session');

    const after = await occurrenceLines(uri, 'compute');
    expect(after.incompleteCount).toBe(0);
    expect(after.lines).toHaveLength(1);
    // The call sits on line 5 of the saved text (line 2 of the original).
    expect(after.lines[0]).toBeGreaterThan(3);
  }, 60_000);

  it('an older ingest session cannot commit over a newer session that re-stored the file', async () => {
    const uri = 'file:///lifecycle/TwoSessions.cls';
    const older = callerSource(2).replace('RefReset', 'TwoSessions');
    const newer = callerSource(5).replace('RefReset', 'TwoSessions');
    const entry = (content: string) => ({
      uri,
      content,
      languageId: 'apex',
      version: 1,
      sessionEpoch:
        DocumentLifecycleState.getInstance().currentSessionEpoch(uri),
    });
    const ingest = dispatcher.createBatchIngestionDispatcher();
    const compile = dispatcher.createDataOwnerCompileDispatcher();
    await ingest('two-sessions-a', [entry(older)]);
    await ingest('two-sessions-b', [entry(newer)]);

    const stale = await compile({
      sessionId: 'two-sessions-a',
      entries: [entry(older)],
    });
    expect(stale.compiledCount).toBe(0);
    expect(await storedContent(uri, 'TwoSessions')).toBe(newer);

    const fresh = await compile({
      sessionId: 'two-sessions-b',
      entries: [entry(newer)],
    });
    expect(fresh.compiledCount).toBe(1);
    const after = await occurrenceLines(uri, 'compute');
    expect(after.incompleteCount).toBe(0);
    expect(after.lines[0]).toBeGreaterThan(3);
  }, 60_000);

  it('a workspace ingest that overtakes its in-flight close still applies disk text', async () => {
    const uri = 'file:///lifecycle/Overtaken.cls';
    const disk = 'public class Overtaken { public Integer onDisk; }';
    const unsaved = 'public class Overtaken { public Integer unsaved; }';
    await dispatcher.dispatch(
      'documentOpen',
      withDocumentSessionEpoch(docEvent(uri, 1, disk)) as never,
    );
    await dispatcher.dispatch(
      'documentChange',
      withDocumentSessionEpoch(docEvent(uri, 2, unsaved)) as never,
    );

    // The coordinator received the close (epoch bumped) but the data owner
    // has not applied it yet when the workspace ingest arrives.
    const sessionEpoch = DocumentLifecycleState.getInstance().markClosed(uri);
    const compiled = await ingestFromDisk(uri, disk, 'overtaken-session');
    await dispatcher.dispatch('documentClose', {
      document: { uri },
      textDocument: { uri },
      sessionEpoch,
    } as never);

    expect(compiled.compiledCount).toBe(1);
    expect(await storedContent(uri, 'Overtaken')).toBe(disk);
  }, 60_000);
});
