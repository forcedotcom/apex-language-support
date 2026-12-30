/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { vi } from 'vitest';
import { Effect } from 'effect';
import {
  ResolveDependentUris,
  ResolveDepUris,
  QuerySymbolSubset,
  DataOwnerQuerySymbolByName,
  DrainDeferredReferences,
  DispatchDiagnostic,
  DispatchDocumentSymbol,
  DispatchSemanticTokens,
  DispatchFoldingRange,
  DispatchHover,
  DispatchImplementation,
  WorkspaceBatchCompileOnDataOwner,
  WorkspaceBatchIngest,
  InstallSObjectArtifacts,
  UpdateSymbolSubset,
  DispatchDocumentOpen,
  CompileDocument,
} from '@salesforce/apex-lsp-shared';
import { makeWorkerDispatcher } from '../../src/server/WorkerCoordinator';
import type { WorkerTopology } from '../../src/server/WorkerCoordinator';
import type { LoggerInterface } from '@salesforce/apex-lsp-shared';

vi.mock('../../src/server/traceContextInjection', () => ({
  injectTraceContextFromOtelSpan: vi.fn((payload: Record<string, unknown>) => ({
    ...payload,
    traceContext: '00-0123456789abcdef0123456789abcdef-0123456789abcdef-01',
  })),
}));

function createSpyLogger(): LoggerInterface {
  const noop = () => {};
  return {
    info: noop,
    debug: noop,
    warn: noop,
    error: noop,
    log: noop,
    alwaysLog: noop,
  } as unknown as LoggerInterface;
}

function makeFakeTopology(
  dataOwnerResult: (message: unknown) => unknown = () => ({ entries: {} }),
) {
  const sent: unknown[] = [];
  const pooled: unknown[] = [];
  const topology: WorkerTopology = {
    dataOwner: new Proxy(
      {},
      {
        get: () => (message: unknown) => {
          sent.push(message);
          return Effect.succeed(dataOwnerResult(message));
        },
      },
    ) as WorkerTopology['dataOwner'],
    requestPool: new Proxy(
      {},
      {
        get: () => (message: unknown) => {
          pooled.push(message);
          return Effect.succeed({ result: null });
        },
      },
    ) as WorkerTopology['requestPool'],
    resourceLoader: null,
    compilationPoolSize: 2,
    compilationConcurrency: 1,
  } as unknown as WorkerTopology;
  return { topology, sent, pooled };
}

describe('WorkerCoordinator.queryDataOwner — switch coverage', () => {
  it('carries live document version for cursor dispatch', async () => {
    const logger = createSpyLogger();
    const { topology, pooled } = makeFakeTopology();
    const dispatcher = makeWorkerDispatcher(
      topology,
      logger,
      () => 'public class LiveBuffer {}',
      () => 7,
      () => 7,
    );

    await dispatcher.dispatch('hover', {
      textDocument: { uri: 'file:///workspace/LiveBuffer.cls' },
      position: { line: 0, character: 0 },
    });

    expect(pooled).toHaveLength(1);
    expect(pooled[0]).toBeInstanceOf(DispatchHover);
  });

  it('coalesces canonical detail promotion for one live snapshot', async () => {
    const logger = createSpyLogger();
    let resolveCompile: (() => void) | undefined;
    const compileStarted = new Promise<void>((resolve) => {
      resolveCompile = resolve;
    });
    const { topology, sent } = makeFakeTopology((message) => {
      if (message instanceof CompileDocument) {
        return compileStarted.then(() => ({ compiledCount: 1, elapsedMs: 1 }));
      }
      return { entries: {} };
    });
    const dispatcher = makeWorkerDispatcher(
      topology,
      logger,
      () => 'public class LiveBuffer {}',
      () => 7,
    );

    const detail = {
      uri: 'file:///workspace/LiveBuffer.cls',
      content: 'public class LiveBuffer {}',
      documentVersion: 7,
      requiredDetailLevel: 'full' as const,
    };
    const first = dispatcher.queryDataOwner('EnsureSymbolDetail', detail);
    const second = dispatcher.queryDataOwner('EnsureSymbolDetail', detail);
    resolveCompile?.();
    await Promise.all([first, second]);

    const compiles = sent.filter(
      (message) => message instanceof CompileDocument,
    ) as CompileDocument[];
    expect(compiles).toHaveLength(1);
    expect(compiles[0]).toMatchObject({
      uri: detail.uri,
      content: detail.content,
      version: detail.documentVersion,
      detailLevel: 'full',
      priority: 'high',
    });
  });

  it.each([
    ['implementation', DispatchImplementation],
    ['diagnostics', DispatchDiagnostic],
  ] as const)('carries live content for %s dispatch', async (type, Message) => {
    const logger = createSpyLogger();
    const { topology, pooled } = makeFakeTopology();
    const dispatcher = makeWorkerDispatcher(
      topology,
      logger,
      () => 'public class LiveBuffer {}',
      () => 7,
    );

    await dispatcher.dispatch(type, {
      textDocument: { uri: 'file:///workspace/LiveBuffer.cls' },
      position: { line: 0, character: 0 },
    });

    expect(pooled).toHaveLength(1);
    expect(pooled[0]).toBeInstanceOf(Message);
    expect((pooled[0] as { content?: string }).content).toBe(
      'public class LiveBuffer {}',
    );
  });

  it('carries live content and the negotiated legend for semantic-token dispatch', async () => {
    const logger = createSpyLogger();
    const { topology, pooled } = makeFakeTopology();
    const dispatcher = makeWorkerDispatcher(
      topology,
      logger,
      () => 'public class LiveBuffer {}',
      () => 7,
    );
    const semanticTokenLegend = {
      tokenTypes: ['class'],
      tokenModifiers: ['declaration'],
    };

    await dispatcher.dispatch('semanticTokens', {
      textDocument: { uri: 'file:///workspace/LiveBuffer.cls' },
      semanticTokenLegend,
    });

    expect(pooled).toHaveLength(1);
    expect(pooled[0]).toBeInstanceOf(DispatchSemanticTokens);
    expect((pooled[0] as { content?: string }).content).toBe(
      'public class LiveBuffer {}',
    );
    expect(
      (pooled[0] as { semanticTokenLegend?: unknown }).semanticTokenLegend,
    ).toEqual(semanticTokenLegend);
    expect((pooled[0] as { documentVersion?: number }).documentVersion).toBe(7);
  });

  it('carries live content and version for document-symbol dispatch', async () => {
    const logger = createSpyLogger();
    const { topology, pooled } = makeFakeTopology();
    const dispatcher = makeWorkerDispatcher(
      topology,
      logger,
      () => 'public class LiveBuffer {}',
      () => 7,
    );

    await dispatcher.dispatch('documentSymbol', {
      textDocument: { uri: 'file:///workspace/LiveBuffer.cls' },
    });

    expect(pooled).toHaveLength(1);
    expect(pooled[0]).toBeInstanceOf(DispatchDocumentSymbol);
    expect((pooled[0] as { content?: string }).content).toBe(
      'public class LiveBuffer {}',
    );
    expect((pooled[0] as { documentVersion?: number }).documentVersion).toBe(7);
  });

  it('carries live content for parser-only folding-range dispatch', async () => {
    const logger = createSpyLogger();
    const { topology, pooled } = makeFakeTopology();
    const dispatcher = makeWorkerDispatcher(
      topology,
      logger,
      () => 'public class LiveBuffer {}',
      () => 7,
    );

    await dispatcher.dispatch('foldingRange', {
      textDocument: { uri: 'file:///workspace/LiveBuffer.cls' },
    });

    expect(pooled).toHaveLength(1);
    expect(pooled[0]).toBeInstanceOf(DispatchFoldingRange);
    expect((pooled[0] as { content?: string }).content).toBe(
      'public class LiveBuffer {}',
    );
    expect((pooled[0] as { documentVersion?: number }).documentVersion).toBe(7);
  });

  it('coalesces parser-only requests for the same live document version', async () => {
    const logger = createSpyLogger();
    const { topology, pooled } = makeFakeTopology();
    const dispatcher = makeWorkerDispatcher(
      topology,
      logger,
      () => 'public class LiveBuffer {}',
      () => 7,
    );
    const legend = {
      tokenTypes: ['class'],
      tokenModifiers: ['declaration'],
    };

    await Promise.all([
      dispatcher.dispatch('documentSymbol', {
        textDocument: { uri: 'file:///workspace/LiveBuffer.cls' },
      }),
      dispatcher.dispatch('documentSymbol', {
        textDocument: { uri: 'file:///workspace/LiveBuffer.cls' },
      }),
      dispatcher.dispatch('semanticTokens', {
        textDocument: { uri: 'file:///workspace/LiveBuffer.cls' },
        semanticTokenLegend: legend,
      }),
      dispatcher.dispatch('semanticTokens', {
        textDocument: { uri: 'file:///workspace/LiveBuffer.cls' },
        semanticTokenLegend: legend,
      }),
      dispatcher.dispatch('foldingRange', {
        textDocument: { uri: 'file:///workspace/LiveBuffer.cls' },
      }),
      dispatcher.dispatch('foldingRange', {
        textDocument: { uri: 'file:///workspace/LiveBuffer.cls' },
      }),
    ]);

    expect(
      pooled.filter((message) => message instanceof DispatchDocumentSymbol),
    ).toHaveLength(1);
    expect(
      pooled.filter((message) => message instanceof DispatchSemanticTokens),
    ).toHaveLength(1);
    expect(
      pooled.filter((message) => message instanceof DispatchFoldingRange),
    ).toHaveLength(1);

    await dispatcher.dispatch('documentSymbol', {
      textDocument: { uri: 'file:///workspace/LiveBuffer.cls' },
    });
    expect(
      pooled.filter((message) => message instanceof DispatchDocumentSymbol),
    ).toHaveLength(1);
  });

  it('does not share semantic-token results across legends or document versions', async () => {
    const logger = createSpyLogger();
    const { topology, pooled } = makeFakeTopology();
    let version = 7;
    const dispatcher = makeWorkerDispatcher(
      topology,
      logger,
      () => 'public class LiveBuffer {}',
      () => version,
    );

    await dispatcher.dispatch('semanticTokens', {
      textDocument: { uri: 'file:///workspace/LiveBuffer.cls' },
      semanticTokenLegend: { tokenTypes: ['class'], tokenModifiers: [] },
    });
    await dispatcher.dispatch('semanticTokens', {
      textDocument: { uri: 'file:///workspace/LiveBuffer.cls' },
      semanticTokenLegend: { tokenTypes: ['method'], tokenModifiers: [] },
    });
    version = 8;
    await dispatcher.dispatch('semanticTokens', {
      textDocument: { uri: 'file:///workspace/LiveBuffer.cls' },
      semanticTokenLegend: { tokenTypes: ['class'], tokenModifiers: [] },
    });

    expect(
      pooled.filter((message) => message instanceof DispatchSemanticTokens),
    ).toHaveLength(3);
  });

  it('invalidates parser-only result cache on a document change', async () => {
    const logger = createSpyLogger();
    const { topology, pooled } = makeFakeTopology(() => ({ accepted: true }));
    const dispatcher = makeWorkerDispatcher(
      topology,
      logger,
      () => 'public class LiveBuffer {}',
      () => 7,
    );

    await dispatcher.dispatch('foldingRange', {
      textDocument: { uri: 'file:///workspace/LiveBuffer.cls' },
    });
    await dispatcher.dispatch('documentChange', {
      document: {
        uri: 'file:///workspace/LiveBuffer.cls',
        languageId: 'apex',
        version: 8,
        getText: () => 'public class LiveBuffer { void changed() {} }',
      },
      textDocument: { uri: 'file:///workspace/LiveBuffer.cls', version: 8 },
      text: 'public class LiveBuffer { void changed() {} }',
    });
    await dispatcher.dispatch('foldingRange', {
      textDocument: { uri: 'file:///workspace/LiveBuffer.cls' },
    });

    expect(
      pooled.filter((message) => message instanceof DispatchFoldingRange),
    ).toHaveLength(2);
  });

  it('forwards ResolveDependentUris with uri + symbolName as a typed schema instance', async () => {
    const logger = createSpyLogger();
    const { topology, sent } = makeFakeTopology();
    const dispatcher = makeWorkerDispatcher(topology, logger);

    await dispatcher.queryDataOwner('ResolveDependentUris', {
      uri: 'file:///workspace/A.cls',
      symbolName: 'Foo',
    });

    expect(sent).toHaveLength(1);
    expect(sent[0]).toBeInstanceOf(ResolveDependentUris);
    expect((sent[0] as ResolveDependentUris).uri).toBe(
      'file:///workspace/A.cls',
    );
    expect((sent[0] as ResolveDependentUris).symbolName).toBe('Foo');
  });

  it('forwards validated sObject artifacts to the data owner', async () => {
    const logger = createSpyLogger();
    const { topology, sent } = makeFakeTopology();
    const dispatcher = makeWorkerDispatcher(topology, logger);
    const artifacts = [
      {
        identifierType: 'sobject' as const,
        name: 'Property__c',
        describe: {
          name: 'Property__c',
          custom: true,
          fields: [],
          definitionTarget: { uri: 'org://Property__c' },
        },
      },
    ];

    await dispatcher.queryDataOwner('InstallSObjectArtifacts', {
      artifacts,
      originUri: 'file:///Consumer.cls',
    });

    expect(sent).toHaveLength(1);
    expect(sent[0]).toBeInstanceOf(InstallSObjectArtifacts);
    expect((sent[0] as InstallSObjectArtifacts).artifacts).toEqual(artifacts);
    expect((sent[0] as InstallSObjectArtifacts).originUri).toBe(
      'file:///Consumer.cls',
    );
  });

  it('invalidates diagnostics after accepted symbol write-back, but not rejected write-back', async () => {
    const logger = createSpyLogger();
    const invalidate = vi.fn();
    const { topology, sent } = makeFakeTopology((message) =>
      message instanceof UpdateSymbolSubset
        ? { accepted: true, merged: 1, versionMismatch: false }
        : { entries: {} },
    );
    const dispatcher = makeWorkerDispatcher(
      topology,
      logger,
      undefined,
      undefined,
      invalidate,
    );

    await dispatcher.queryDataOwner('UpdateSymbolSubset', {
      uri: 'file:///workspace/Consumer.cls',
      documentVersion: 4,
      enrichedSymbolTable: {},
      enrichedDetailLevel: 'full',
      semanticEnrichment: true,
      sourceWorkerId: 'test-worker',
    });
    expect(sent[0]).toMatchObject({
      semanticEnrichment: true,
    });
    expect(invalidate).toHaveBeenCalledWith({
      uri: 'file:///workspace/Consumer.cls',
      documentVersion: 4,
      reason: 'symbol-write-back',
    });

    invalidate.mockClear();
    const rejected = makeFakeTopology((message) =>
      message instanceof UpdateSymbolSubset
        ? { accepted: false, merged: 0, versionMismatch: true }
        : { entries: {} },
    );
    const rejectedDispatcher = makeWorkerDispatcher(
      rejected.topology,
      logger,
      undefined,
      undefined,
      invalidate,
    );
    await rejectedDispatcher.queryDataOwner('UpdateSymbolSubset', {
      uri: 'file:///workspace/Consumer.cls',
      documentVersion: 5,
      enrichedSymbolTable: {},
      enrichedDetailLevel: 'full',
      sourceWorkerId: 'test-worker',
    });
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('invalidates the workspace after an accepted Apex org-artifact compile', async () => {
    const logger = createSpyLogger();
    const invalidate = vi.fn();
    const { topology } = makeFakeTopology((message) => {
      if (message instanceof DispatchDocumentOpen) return { accepted: true };
      if (message instanceof CompileDocument) return { compiledCount: 1 };
      return { entries: {} };
    });
    const dispatcher = makeWorkerDispatcher(
      topology,
      logger,
      undefined,
      undefined,
      invalidate,
    );

    const result = await dispatcher.dispatch('documentOpen', {
      document: {
        uri: 'apex-org-artifact:/apex-class/remoteservice.cls',
        languageId: 'apex',
        version: 1,
        getText: () => 'global class RemoteService {}',
      },
    });

    expect(result).toEqual({ accepted: true });
    await vi.waitFor(() =>
      expect(invalidate).toHaveBeenCalledWith({
        uri: 'apex://workspace-semantic-graph',
        documentVersion: -1,
        reason: 'artifact-installation',
      }),
    );
  });

  it('acknowledges lifecycle storage without waiting for the background compile', async () => {
    const logger = createSpyLogger();
    let releaseCompile:
      ((result: { compiledCount: number }) => void) | undefined;
    const compilePending = new Promise<{ compiledCount: number }>((resolve) => {
      releaseCompile = resolve;
    });
    const { topology, sent } = makeFakeTopology((message) => {
      if (message instanceof DispatchDocumentOpen) return { accepted: true };
      if (message instanceof CompileDocument) return compilePending;
      return { entries: {} };
    });
    const dispatcher = makeWorkerDispatcher(topology, logger);

    await expect(
      dispatcher.dispatch('documentOpen', {
        document: {
          uri: 'file:///workspace/HugeService.cls',
          languageId: 'apex',
          version: 1,
          getText: () => 'public class HugeService {}',
        },
      }),
    ).resolves.toEqual({ accepted: true });

    expect(
      sent.filter((message) => message instanceof DispatchDocumentOpen),
    ).toHaveLength(1);
    expect(
      sent.filter((message) => message instanceof CompileDocument),
    ).toHaveLength(1);
    releaseCompile?.({ compiledCount: 1 });
  });

  it('coalesces the didOpen/didChange compile during the editor startup request wave', async () => {
    const logger = createSpyLogger();
    let releaseCompile:
      ((result: { compiledCount: number }) => void) | undefined;
    const compilePending = new Promise<{ compiledCount: number }>((resolve) => {
      releaseCompile = resolve;
    });
    const { topology, sent } = makeFakeTopology((message) => {
      if (
        message instanceof DispatchDocumentOpen ||
        (message as { _tag?: string })._tag === 'DispatchDocumentChange'
      ) {
        return { accepted: true };
      }
      if (message instanceof CompileDocument) return compilePending;
      return { entries: {} };
    });
    const dispatcher = makeWorkerDispatcher(topology, logger);
    const document = {
      uri: 'file:///workspace/HugeService.cls',
      languageId: 'apex',
      version: 1,
      getText: () => 'public class HugeService {}',
    };

    await Promise.all([
      dispatcher.dispatch('documentOpen', { document }),
      dispatcher.dispatch('documentChange', {
        document,
        textDocument: { uri: document.uri, version: document.version },
        text: document.getText(),
      }),
      // Mirror VS Code's immediate post-open peppering. These requests must be
      // independently dispatched while the lifecycle compilation is pending;
      // they must not cause another compile of this exact source/version.
      dispatcher.dispatch('documentSymbol', {
        textDocument: { uri: document.uri },
      }),
      dispatcher.dispatch('semanticTokens', {
        textDocument: { uri: document.uri },
        semanticTokenLegend: { tokenTypes: ['class'], tokenModifiers: [] },
      }),
      dispatcher.dispatch('foldingRange', {
        textDocument: { uri: document.uri },
      }),
      dispatcher.dispatch('codeLens', {
        textDocument: { uri: document.uri },
      }),
      dispatcher.dispatch('codeAction', {
        textDocument: { uri: document.uri },
        range: {
          start: { line: 0, character: 0 },
          end: { line: 0, character: 0 },
        },
        context: { diagnostics: [] },
      }),
      dispatcher.dispatch('diagnostics', {
        textDocument: { uri: document.uri },
      }),
    ]);

    expect(
      sent.filter(
        (message) =>
          message instanceof DispatchDocumentOpen ||
          (message as { _tag?: string })._tag === 'DispatchDocumentChange',
      ),
    ).toHaveLength(2);
    expect(
      sent.filter((message) => message instanceof CompileDocument),
    ).toHaveLength(1);
    expect(
      sent.find((message) => message instanceof CompileDocument),
    ).toMatchObject({ trigger: 'didOpen' });

    releaseCompile?.({ compiledCount: 1 });
  });

  it('does not coalesce same-version lifecycle compiles with different content', async () => {
    const logger = createSpyLogger();
    const { topology, sent } = makeFakeTopology((message) => {
      if (
        message instanceof DispatchDocumentOpen ||
        (message as { _tag?: string })._tag === 'DispatchDocumentChange'
      ) {
        return { accepted: true };
      }
      if (message instanceof CompileDocument) {
        return new Promise(() => {});
      }
      return { entries: {} };
    });
    const dispatcher = makeWorkerDispatcher(topology, logger);
    const uri = 'file:///workspace/HugeService.cls';

    await Promise.all([
      dispatcher.dispatch('documentOpen', {
        document: {
          uri,
          languageId: 'apex',
          version: 1,
          getText: () => 'public class HugeService {}',
        },
      }),
      dispatcher.dispatch('documentChange', {
        document: {
          uri,
          languageId: 'apex',
          version: 1,
          getText: () => 'public class HugeService { void changed() {} }',
        },
      }),
    ]);

    expect(
      sent.filter((message) => message instanceof CompileDocument),
    ).toHaveLength(2);
  });

  it('coalesces same-version lifecycle compiles with identical content', async () => {
    const logger = createSpyLogger();
    const { topology, sent } = makeFakeTopology((message) => {
      if (message instanceof DispatchDocumentOpen) return { accepted: true };
      if ((message as { _tag?: string })._tag === 'DispatchDocumentChange') {
        return { accepted: true };
      }
      if (message instanceof CompileDocument) return new Promise(() => {});
      return { entries: {} };
    });
    const dispatcher = makeWorkerDispatcher(topology, logger);
    const document = {
      uri: 'file:///workspace/HugeService.cls',
      languageId: 'apex',
      version: 1,
      getText: () => 'public class HugeService {}',
    };

    await Promise.all([
      dispatcher.dispatch('documentOpen', { document }),
      dispatcher.dispatch('documentChange', { document }),
    ]);

    expect(
      sent.filter((message) => message instanceof CompileDocument),
    ).toHaveLength(1);
  });

  it('allows a later identical lifecycle event to retry after a compile failure', async () => {
    const logger = {
      ...createSpyLogger(),
      warn: vi.fn(),
    } as LoggerInterface;
    let compileAttempts = 0;
    const { topology, sent } = makeFakeTopology((message) => {
      if (message instanceof DispatchDocumentOpen) return { accepted: true };
      if (message instanceof CompileDocument) {
        compileAttempts++;
        if (compileAttempts === 1) {
          return Promise.reject(new Error('compiler unavailable'));
        }
        return { compiledCount: 1 };
      }
      return { entries: {} };
    });
    const dispatcher = makeWorkerDispatcher(topology, logger);
    const event = {
      document: {
        uri: 'file:///workspace/HugeService.cls',
        languageId: 'apex',
        version: 1,
        getText: () => 'public class HugeService {}',
      },
    };

    await dispatcher.dispatch('documentOpen', event);
    await vi.waitFor(() => expect(logger.warn).toHaveBeenCalledTimes(1));
    await dispatcher.dispatch('documentOpen', event);
    await vi.waitFor(() => expect(compileAttempts).toBe(2));
    expect(
      sent.filter((message) => message instanceof CompileDocument),
    ).toHaveLength(2);
  });

  it('invalidates the workspace after deferred references drain or shared sObject installation', async () => {
    const logger = createSpyLogger();
    const invalidate = vi.fn();
    const { topology } = makeFakeTopology((message) => {
      if (message instanceof DrainDeferredReferences) {
        return { resolved: 2, processedCount: 0 };
      }
      if (message instanceof InstallSObjectArtifacts) {
        return { installed: 1 };
      }
      return { entries: {} };
    });
    const dispatcher = makeWorkerDispatcher(
      topology,
      logger,
      undefined,
      undefined,
      invalidate,
    );

    await dispatcher.createWorkspaceLoadSessionDispatcher()({
      _tag: 'DrainDeferredReferences',
    });
    await dispatcher.queryDataOwner('InstallSObjectArtifacts', {
      artifacts: [],
      originUri: 'file:///workspace/Consumer.cls',
    });
    expect(invalidate).toHaveBeenNthCalledWith(1, {
      uri: 'apex://workspace-semantic-graph',
      documentVersion: -1,
      reason: 'deferred-reference-drain',
    });
    expect(invalidate).toHaveBeenNthCalledWith(2, {
      uri: 'apex://workspace-semantic-graph',
      documentVersion: -1,
      reason: 'artifact-installation',
    });
  });

  it('does not invalidate when deferred references or sObject installation change nothing', async () => {
    const logger = createSpyLogger();
    const invalidate = vi.fn();
    const { topology } = makeFakeTopology((message) => {
      if (message instanceof DrainDeferredReferences) {
        return { resolved: 0, processedCount: 0 };
      }
      if (message instanceof InstallSObjectArtifacts) {
        return { installed: 0 };
      }
      return { entries: {} };
    });
    const dispatcher = makeWorkerDispatcher(
      topology,
      logger,
      undefined,
      undefined,
      invalidate,
    );

    await dispatcher.createWorkspaceLoadSessionDispatcher()({
      _tag: 'DrainDeferredReferences',
    });
    await dispatcher.queryDataOwner('InstallSObjectArtifacts', {
      artifacts: [],
      originUri: 'file:///workspace/Consumer.cls',
    });

    expect(invalidate).not.toHaveBeenCalled();
  });

  it('forwards ResolveDependentUris with omitted symbolName (any-symbol mode)', async () => {
    const logger = createSpyLogger();
    const { topology, sent } = makeFakeTopology();
    const dispatcher = makeWorkerDispatcher(topology, logger);

    await dispatcher.queryDataOwner('ResolveDependentUris', {
      uri: 'file:///workspace/A.cls',
    });

    expect(sent).toHaveLength(1);
    expect(sent[0]).toBeInstanceOf(ResolveDependentUris);
    expect((sent[0] as ResolveDependentUris).symbolName).toBeUndefined();
  });

  it('still forwards the existing ResolveDepUris and QuerySymbolSubset cases', async () => {
    const logger = createSpyLogger();
    const { topology, sent } = makeFakeTopology();
    const dispatcher = makeWorkerDispatcher(topology, logger);

    await dispatcher.queryDataOwner('ResolveDepUris', {
      classNames: ['Foo', 'Bar'],
    });
    await dispatcher.queryDataOwner('QuerySymbolSubset', {
      uris: ['file:///A.cls'],
      includeEntries: false,
    });

    expect(sent[0]).toBeInstanceOf(ResolveDepUris);
    expect(sent[1]).toBeInstanceOf(QuerySymbolSubset);
    expect((sent[0] as ResolveDepUris).traceContext).toBe(
      '00-0123456789abcdef0123456789abcdef-0123456789abcdef-01',
    );
    expect((sent[1] as QuerySymbolSubset).traceContext).toBe(
      '00-0123456789abcdef0123456789abcdef-0123456789abcdef-01',
    );
    expect((sent[1] as QuerySymbolSubset).includeEntries).toBe(false);
  });

  it('forwards QuerySymbolByName with name + optional namespace as a typed schema instance', async () => {
    const logger = createSpyLogger();
    const { topology, sent } = makeFakeTopology();
    const dispatcher = makeWorkerDispatcher(topology, logger);

    await dispatcher.queryDataOwner('QuerySymbolByName', {
      name: 'CrossWorkerTarget',
      namespace: 'MyNs',
    });

    expect(sent).toHaveLength(1);
    expect(sent[0]).toBeInstanceOf(DataOwnerQuerySymbolByName);
    expect((sent[0] as DataOwnerQuerySymbolByName).name).toBe(
      'CrossWorkerTarget',
    );
    expect((sent[0] as DataOwnerQuerySymbolByName).namespace).toBe('MyNs');
  });

  it('forwards QuerySymbolByName with a batched names[] payload', async () => {
    const logger = createSpyLogger();
    const { topology, sent } = makeFakeTopology();
    const dispatcher = makeWorkerDispatcher(topology, logger);

    await dispatcher.queryDataOwner('QuerySymbolByName', {
      names: ['MissA', 'MissB'],
    });

    expect(sent).toHaveLength(1);
    expect(sent[0]).toBeInstanceOf(DataOwnerQuerySymbolByName);
    expect((sent[0] as DataOwnerQuerySymbolByName).names).toEqual([
      'MissA',
      'MissB',
    ]);
    expect((sent[0] as DataOwnerQuerySymbolByName).name).toBeUndefined();
  });

  it('forwards QuerySymbolByName with omitted namespace', async () => {
    const logger = createSpyLogger();
    const { topology, sent } = makeFakeTopology();
    const dispatcher = makeWorkerDispatcher(topology, logger);

    await dispatcher.queryDataOwner('QuerySymbolByName', {
      name: 'CrossWorkerTarget',
    });

    expect(sent).toHaveLength(1);
    expect(sent[0]).toBeInstanceOf(DataOwnerQuerySymbolByName);
    expect((sent[0] as DataOwnerQuerySymbolByName).namespace).toBeUndefined();
  });

  it('forwards DrainDeferredReferences to the data owner as a typed schema instance', async () => {
    // The coordinator relays the post-batch drain request to the single-writer
    // data owner; it must not transform anything (the request carries no payload)
    // and must route to the data owner, not the request pool.
    const logger = createSpyLogger();
    const { topology, sent } = makeFakeTopology();
    const dispatcher = makeWorkerDispatcher(topology, logger);

    await dispatcher.queryDataOwner('DrainDeferredReferences', {});

    expect(sent).toHaveLength(1);
    expect(sent[0]).toBeInstanceOf(DrainDeferredReferences);
  });

  it('propagates trace context through workspace batch dispatchers', async () => {
    const logger = createSpyLogger();
    const { topology, sent } = makeFakeTopology();
    const dispatcher = makeWorkerDispatcher(topology, logger);
    const entries = [
      {
        uri: 'file:///workspace/A.cls',
        content: 'class A {}',
        languageId: 'apex',
        version: 1,
      },
    ];

    await dispatcher.createBatchIngestionDispatcher()('session-1', entries);
    await dispatcher.createDataOwnerCompileDispatcher()({
      sessionId: 'session-1',
      entries,
    });

    expect(sent[0]).toBeInstanceOf(WorkspaceBatchIngest);
    expect(sent[1]).toBeInstanceOf(WorkspaceBatchCompileOnDataOwner);
    expect((sent[0] as WorkspaceBatchIngest).traceContext).toBe(
      '00-0123456789abcdef0123456789abcdef-0123456789abcdef-01',
    );
    expect((sent[1] as WorkspaceBatchCompileOnDataOwner).traceContext).toBe(
      '00-0123456789abcdef0123456789abcdef-0123456789abcdef-01',
    );
  });

  it('propagates trace context through cross-file enrichment dispatch', async () => {
    const logger = createSpyLogger();
    const { topology, pooled } = makeFakeTopology();
    const dispatcher = makeWorkerDispatcher(topology, logger);

    const result = await dispatcher.createCrossFileEnrichmentDispatcher()([
      'file:///workspace/A.cls',
    ]);

    expect(result).toEqual({ resolved: 1, failed: 0 });
    expect(pooled).toHaveLength(1);
    expect((pooled[0] as Record<string, unknown>).traceContext).toBe(
      '00-0123456789abcdef0123456789abcdef-0123456789abcdef-01',
    );
  });

  it('throws a descriptive error for unknown methods (regression guard)', async () => {
    const logger = createSpyLogger();
    const { topology } = makeFakeTopology();
    const dispatcher = makeWorkerDispatcher(topology, logger);

    await expect(
      dispatcher.queryDataOwner('NotARealMethod', {}),
    ).rejects.toThrow(/Unknown data-owner query method: NotARealMethod/);
  });
});
