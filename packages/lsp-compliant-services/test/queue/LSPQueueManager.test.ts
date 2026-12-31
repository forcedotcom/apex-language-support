/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import type { Mock, Mocked } from 'vitest';
import { vi } from 'vitest';
import {
  getLogger,
  ApexSettingsManager,
  Priority,
} from '@salesforce/apex-lsp-shared';
import {
  ISymbolManager,
  ApexSymbolProcessingManager,
  SchedulerInitializationService,
} from '@salesforce/apex-lsp-parser-ast';
import {
  LSPQueueManager,
  LSPRequestType,
  RequestCancelledError,
} from '../../src/queue';
import { ServiceRegistry } from '../../src/registry';
import * as requestPolicy from '../../src/config/lspRequestPolicy';
import { BackgroundProcessingInitializationService } from '../../src/services/BackgroundProcessingInitializationService'; // eslint-disable-line max-len

// Mock the logger and settings manager, but keep Priority from actual module
vi.mock('@salesforce/apex-lsp-shared', async () => {
  const actual = await vi.importActual('@salesforce/apex-lsp-shared');
  return {
    ...actual,
    getLogger: vi.fn(),
    ApexSettingsManager: {
      getInstance: vi.fn(),
    },
  };
});

// Mock BackgroundProcessingInitializationService
vi.mock('../../src/services/BackgroundProcessingInitializationService', () => ({
  BackgroundProcessingInitializationService: {
    getInstance: vi.fn(),
    reset: vi.fn(),
  },
}));

// Mock ApexSymbolProcessingManager (but not LSPQueueManager - we want to test the real one)
vi.mock('@salesforce/apex-lsp-parser-ast', async () => {
  const actual = await vi.importActual('@salesforce/apex-lsp-parser-ast');
  return {
    ...actual,
    ISymbolManager: {},
    ApexSymbolProcessingManager: {
      getInstance: vi.fn(),
    },
  };
});

// Mock ServiceFactory and related dependencies
vi.mock('../../src/factories/ServiceFactory', () => ({
  ServiceFactory: vi.fn().mockImplementation(() => ({
    createHoverService: vi.fn(),
    createCompletionService: vi.fn(),
    createDefinitionService: vi.fn(),
    createDocumentSymbolService: vi.fn(),
    createWorkspaceSymbolService: vi.fn(),
    createDiagnosticService: vi.fn(),
    createCodeActionService: vi.fn(),
    createSignatureHelpService: vi.fn(),
    createRenameService: vi.fn(),
    createDocumentProcessingService: vi.fn(),
    createMissingArtifactService: vi.fn(),
  })),
}));

vi.mock('../../src/storage/ApexStorageManager', () => ({
  ApexStorageManager: {
    getInstance: vi.fn().mockReturnValue({
      getStorage: vi.fn(),
    }),
  },
}));

vi.mock('../../src/config/ServiceConfiguration', () => ({
  DEFAULT_SERVICE_CONFIG: [],
}));

describe('LSPQueueManager - New Effect-TS Implementation', () => {
  let mockLogger: any;
  let mockSymbolManager: Mocked<ISymbolManager>;
  let mockSettingsManager: Mocked<typeof ApexSettingsManager>;
  let mockSymbolProcessingManager: Mocked<typeof ApexSymbolProcessingManager>;
  let mockBackgroundService: Mocked<
    typeof BackgroundProcessingInitializationService
  >;

  beforeEach(() => {
    vi.clearAllMocks();

    mockLogger = {
      debug: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
      log: vi.fn(),
      alwaysLog: vi.fn(),
    };
    (getLogger as Mock).mockReturnValue(mockLogger);

    mockSymbolManager = {
      addSymbol: vi.fn(),
      getSymbol: vi.fn(),
      findSymbolByName: vi.fn(),
      findSymbolByFQN: vi.fn(),
      findSymbolsByPrefix: vi.fn(),
      find: vi.fn(),
      findScalarKeywordType: vi.fn(),
      findSObjectType: vi.fn(),
      findExternalType: vi.fn(),
      findInDefaultNamespaceOrder: vi.fn(),
      findInImplicitFileNamespaceSlot: vi.fn(),
      findInExplicitNamespace: vi.fn(),
      isBuiltInNamespace: vi.fn(),
      isSObjectContainerNamespace: vi.fn(),
      findSymbolsInFile: vi.fn(),
      getVisibleSymbolsAtPosition: vi.fn(),
      getIncompleteMemberAccessAtPosition: vi.fn(),
      findFilesForSymbol: vi.fn(),
      resolveCrossFileReferencesForFile: vi.fn(),
      resolveSymbol: vi.fn(),
      getAllReferencesInFile: vi.fn(),
      getAllSymbolsForCompletion: vi.fn(),
      findReferencesTo: vi.fn(),
      findReferencesFrom: vi.fn(),
      findRelatedSymbols: vi.fn(),
      analyzeDependencies: vi.fn(),
      detectCircularDependencies: vi.fn(),
      getStats: vi.fn(),
      clear: vi.fn(),
      removeFile: vi.fn(),
      addSymbolTable: vi.fn(),
      registerSymbolTableForFile: vi.fn(),
      getSymbolTableForFile: vi.fn(),
      optimizeMemory: vi.fn(),
      createResolutionContext: vi.fn(),
      constructFQN: vi.fn(),
      getContainingType: vi.fn(),
      getAncestorChain: vi.fn(),
      setCommentAssociations: vi.fn(),
      getBlockCommentsForSymbol: vi.fn(),
      getReferencesAtPosition: vi.fn(),
      getSymbolAtPosition: vi.fn(),
      getSymbolAtPositionWithinScope: vi.fn(),
      createResolutionContextWithRequestType: vi.fn(),
      getGraphData: vi.fn(),
      getGraphDataForFile: vi.fn(),
      getGraphDataByType: vi.fn(),
      findFQNForStandardClass: vi.fn(),
      getDetailLevelForFile: vi.fn(),
      enrichToLevel: vi.fn(),
      resolveWithEnrichment: vi.fn(),
      isStandardLibraryType: vi.fn(),
      drainAllDeferredReferences: vi.fn(),
      findSubtypes: vi.fn(),
      findSupertypes: vi.fn(),
      beginWorkspaceLoadSession: vi.fn(),
      endWorkspaceLoadSession: vi.fn(),
      isWorkspaceLoadSessionActive: vi.fn(),
    } as unknown as Mocked<ISymbolManager>;

    // Mock ApexSettingsManager
    mockSettingsManager = ApexSettingsManager as Mocked<
      typeof ApexSettingsManager
    >;
    mockSettingsManager.getInstance.mockReturnValue({
      getSettings: vi.fn().mockReturnValue({
        apex: {
          queueProcessing: {
            maxConcurrency: {
              IMMEDIATE: 50,
              HIGH: 50,
              NORMAL: 25,
              LOW: 10,
            },
            yieldInterval: 50,
            yieldDelayMs: 25,
          },
          scheduler: {
            queueCapacity: 100,
            maxHighPriorityStreak: 50,
            idleSleepMs: 1,
          },
        },
      }),
    } as any);

    // Mock ApexSymbolProcessingManager
    mockSymbolProcessingManager = ApexSymbolProcessingManager as Mocked<
      typeof ApexSymbolProcessingManager
    >;
    mockSymbolProcessingManager.getInstance.mockReturnValue({
      getSymbolManager: vi.fn().mockReturnValue(mockSymbolManager),
    } as any);

    // Mock BackgroundProcessingInitializationService
    mockBackgroundService = BackgroundProcessingInitializationService as Mocked<
      typeof BackgroundProcessingInitializationService
    >;
    mockBackgroundService.getInstance.mockReturnValue({
      isBackgroundProcessingInitialized: vi.fn().mockReturnValue(true),
    } as any);

    // Reset singleton instances
    LSPQueueManager.reset();
    SchedulerInitializationService.resetInstance();
  });

  afterEach(async () => {
    // Shutdown any existing singleton instance to prevent hanging intervals
    try {
      const instance = LSPQueueManager.getInstance();
      if (instance && !instance.isShutdownState()) {
        await instance.shutdown();
      }
    } catch (_error) {
      // Ignore shutdown errors
    }
    // Reset singleton instances
    LSPQueueManager.reset();
    SchedulerInitializationService.resetInstance();
  });

  describe('Request policy wiring', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it.each([
      ['hover', 'submitHoverRequest'],
      ['completion', 'submitCompletionRequest'],
      ['definition', 'submitDefinitionRequest'],
      ['references', 'submitReferencesRequest'],
      ['implementation', 'submitImplementationRequest'],
      ['foldingRange', 'submitFoldingRangeRequest'],
      ['codeLens', 'submitCodeLensRequest'],
      ['findMissingArtifact', 'submitFindMissingArtifactRequest'],
      ['documentSymbol', 'submitDocumentSymbolRequest'],
      ['semanticTokens', 'submitSemanticTokensRequest'],
      ['workspaceSymbol', 'submitWorkspaceSymbolRequest'],
      ['diagnostics', 'submitDiagnosticsRequest'],
      ['codeAction', 'submitCodeActionRequest'],
      ['rename', 'submitRenameRequest'],
      ['prepareRename', 'submitPrepareRenameRequest'],
    ] as const)(
      'derives the %s wrapper priority from policy',
      async (requestType, method) => {
        const manager = LSPQueueManager.getInstance();
        const policy = vi
          .spyOn(requestPolicy, 'getLspRequestPolicy')
          .mockReturnValue({
            priority: Priority.Background,
            enrichmentRequirement: 'none',
          });
        const submit = vi
          .spyOn(manager, 'submitRequest')
          .mockResolvedValue(null);

        await manager[method]({});

        expect(policy).toHaveBeenCalledWith(requestType);
        expect(submit).toHaveBeenCalledWith(
          requestType,
          {},
          expect.objectContaining({
            priority: Priority.Background,
          }),
        );
      },
    );

    it.each([
      ['documentOpen', 'submitDocumentOpenNotification'],
      ['documentSave', 'submitDocumentSaveNotification'],
      ['documentChange', 'submitDocumentChangeNotification'],
      ['documentClose', 'submitDocumentCloseNotification'],
    ] as const)(
      'derives the %s lifecycle priority from policy',
      async (requestType, method) => {
        const manager = LSPQueueManager.getInstance();
        const policy = vi
          .spyOn(requestPolicy, 'getLspRequestPolicy')
          .mockReturnValue({
            priority: Priority.Background,
            enrichmentRequirement: 'none',
          });
        const submit = vi
          .spyOn(manager, 'submitNotification')
          .mockResolvedValue(undefined);

        await manager[method]({});

        expect(policy).toHaveBeenCalledWith(requestType);
        expect(submit).toHaveBeenCalledWith(
          requestType,
          {},
          {
            priority: Priority.Background,
          },
        );
      },
    );
  });

  describe('Singleton Pattern', () => {
    it('should return the same instance on multiple calls', () => {
      const instance1 = LSPQueueManager.getInstance();
      const instance2 = LSPQueueManager.getInstance();

      expect(instance1).toBe(instance2);
    });

    it('should initialize with default settings', () => {
      const manager = LSPQueueManager.getInstance();
      expect(manager).toBeDefined();
    });

    it('should allow reinitialization after shutdown', async () => {
      const manager1 = LSPQueueManager.getInstance();
      await manager1.shutdown();

      // Get a new instance after shutdown
      const manager2 = LSPQueueManager.getInstance();
      expect(manager2).toBeDefined();
      expect(manager2).not.toBe(manager1);
    });
  });

  describe('Request Submission Methods', () => {
    beforeEach(() => {
      // Register mock handlers for all request types
      const serviceRegistry = (LSPQueueManager.getInstance() as any)
        .serviceRegistry as ServiceRegistry;

      const mockHandler = {
        requestType: 'hover' as LSPRequestType,
        priority: Priority.Immediate,
        timeout: 100,
        maxRetries: 0,
        process: vi.fn().mockResolvedValue({ result: 'test' }),
      };

      // Register handlers for all request types
      [
        'hover',
        'completion',
        'definition',
        'implementation',
        'references',
        'documentSymbol',
        'workspaceSymbol',
        'diagnostics',
        'codeAction',
        'signatureHelp',
        'rename',
        'foldingRange',
        'codeLens',
        'documentOpen',
        'documentSave',
        'documentChange',
        'documentClose',
        'findMissingArtifact',
      ].forEach((type) => {
        serviceRegistry.register({
          ...mockHandler,
          requestType: type as LSPRequestType,
        });
      });
    });

    it('should submit hover request', async () => {
      const manager = LSPQueueManager.getInstance();
      const result = await manager.submitHoverRequest({
        textDocument: { uri: 'test' },
        position: { line: 0, character: 0 },
      });

      expect(result).toEqual({ result: 'test' });
    });

    it('should submit completion request', async () => {
      const manager = LSPQueueManager.getInstance();
      const result = await manager.submitCompletionRequest({
        textDocument: { uri: 'test' },
        position: { line: 0, character: 0 },
      });

      expect(result).toEqual({ result: 'test' });
    });

    it('should submit definition request', async () => {
      const manager = LSPQueueManager.getInstance();
      const result = await manager.submitDefinitionRequest({
        textDocument: { uri: 'test' },
        position: { line: 0, character: 0 },
      });

      expect(result).toEqual({ result: 'test' });
    });

    it('should submit references request', async () => {
      const manager = LSPQueueManager.getInstance();
      const result = await manager.submitReferencesRequest({
        textDocument: { uri: 'test' },
        position: { line: 0, character: 0 },
      });

      expect(result).toEqual({ result: 'test' });
    });

    describe('cancellation', () => {
      // Minimal CancellationToken stub. `fire()` flips the flag and notifies
      // any registered listener, mimicking the real LSP token.
      const makeToken = (alreadyCancelled = false) => {
        let cancelled = alreadyCancelled;
        const listeners = new Set<() => void>();
        return {
          token: {
            get isCancellationRequested() {
              return cancelled;
            },
            onCancellationRequested(listener: () => void) {
              listeners.add(listener);
              return { dispose: () => listeners.delete(listener) };
            },
          },
          fire() {
            cancelled = true;
            for (const l of listeners) l();
          },
        };
      };

      it('skips a references request cancelled before dispatch', async () => {
        const manager = LSPQueueManager.getInstance();
        const serviceRegistry = (manager as any)
          .serviceRegistry as ServiceRegistry;
        const process = vi.fn().mockResolvedValue([]);
        serviceRegistry.register({
          requestType: 'references' as LSPRequestType,
          priority: Priority.Normal,
          timeout: 100,
          maxRetries: 0,
          process,
        });

        const { token } = makeToken(true);

        await expect(
          manager.submitReferencesRequest(
            {
              textDocument: { uri: 'test' },
              position: { line: 0, character: 0 },
            },
            token,
          ),
        ).rejects.toThrow(RequestCancelledError);

        // Never reached the handler since it was cancelled pre-dispatch.
        expect(process).not.toHaveBeenCalled();
      });

      it('skips a hover request cancelled before dispatch', async () => {
        const manager = LSPQueueManager.getInstance();
        const serviceRegistry = (manager as any)
          .serviceRegistry as ServiceRegistry;
        const process = vi.fn().mockResolvedValue(null);
        serviceRegistry.register({
          requestType: 'hover' as LSPRequestType,
          priority: Priority.Immediate,
          timeout: 100,
          maxRetries: 0,
          process,
        });
        const { token } = makeToken(true);

        await expect(
          manager.submitHoverRequest(
            {
              textDocument: { uri: 'test' },
              position: { line: 0, character: 0 },
            },
            token,
          ),
        ).rejects.toThrow(RequestCancelledError);
        expect(process).not.toHaveBeenCalled();
      });

      it('interrupts an in-flight references request when cancelled', async () => {
        const manager = LSPQueueManager.getInstance();
        const serviceRegistry = (manager as any)
          .serviceRegistry as ServiceRegistry;
        // A handler that never resolves on its own — only cancellation ends it.
        serviceRegistry.register({
          requestType: 'references' as LSPRequestType,
          priority: Priority.Normal,
          timeout: 5000,
          maxRetries: 0,
          process: () => new Promise<never>(() => {}),
        });

        const { token, fire } = makeToken();
        const pending = manager.submitReferencesRequest(
          {
            textDocument: { uri: 'test' },
            position: { line: 0, character: 0 },
          },
          token,
        );

        // Let the request reach the in-flight await, then cancel it.
        await new Promise((resolve) => setTimeout(resolve, 20));
        fire();

        await expect(pending).rejects.toThrow(RequestCancelledError);
      });

      it('does not log a cancelled in-flight request as an error', async () => {
        const manager = LSPQueueManager.getInstance();
        const serviceRegistry = (manager as any)
          .serviceRegistry as ServiceRegistry;
        // Never resolves on its own — only cancellation ends it.
        serviceRegistry.register({
          requestType: 'references' as LSPRequestType,
          priority: Priority.Normal,
          timeout: 5000,
          maxRetries: 0,
          process: () => new Promise<never>(() => {}),
        });

        const { token, fire } = makeToken();
        const pending = manager.submitReferencesRequest(
          {
            textDocument: { uri: 'test' },
            position: { line: 0, character: 0 },
          },
          token,
        );

        await new Promise((resolve) => setTimeout(resolve, 20));
        fire();

        await expect(pending).rejects.toThrow(RequestCancelledError);
        // Cancellation is expected control flow, not a processing failure.
        expect(mockLogger.error).not.toHaveBeenCalled();
      });

      it('completes normally when the token is never cancelled', async () => {
        const manager = LSPQueueManager.getInstance();
        const { token } = makeToken();
        const result = await manager.submitReferencesRequest(
          {
            textDocument: { uri: 'test' },
            position: { line: 0, character: 0 },
          },
          token,
        );
        expect(result).toEqual({ result: 'test' });
      });

      // W-23006798 Phase 4: implementation threads the cancellation token the
      // same way references does (a superseded go-to-implementation drops at the
      // queue instead of running a stale search).
      it('skips an implementation request cancelled before dispatch', async () => {
        const manager = LSPQueueManager.getInstance();
        const serviceRegistry = (manager as any)
          .serviceRegistry as ServiceRegistry;
        const process = vi.fn().mockResolvedValue([]);
        serviceRegistry.register({
          requestType: 'implementation' as LSPRequestType,
          priority: Priority.High,
          timeout: 100,
          maxRetries: 0,
          process,
        });

        const { token } = makeToken(true);

        await expect(
          manager.submitImplementationRequest(
            {
              textDocument: { uri: 'test' },
              position: { line: 0, character: 0 },
            },
            token,
          ),
        ).rejects.toThrow(RequestCancelledError);

        expect(process).not.toHaveBeenCalled();
      });

      it('interrupts an in-flight implementation request when cancelled', async () => {
        const manager = LSPQueueManager.getInstance();
        const serviceRegistry = (manager as any)
          .serviceRegistry as ServiceRegistry;
        serviceRegistry.register({
          requestType: 'implementation' as LSPRequestType,
          priority: Priority.High,
          timeout: 5000,
          maxRetries: 0,
          process: () => new Promise<never>(() => {}),
        });

        const { token, fire } = makeToken();
        const pending = manager.submitImplementationRequest(
          {
            textDocument: { uri: 'test' },
            position: { line: 0, character: 0 },
          },
          token,
        );

        await new Promise((resolve) => setTimeout(resolve, 20));
        fire();

        await expect(pending).rejects.toThrow(RequestCancelledError);
      });
    });

    // VS Code re-requests textDocument/codeAction on nearly every cursor move,
    // so a single interaction fires a burst for one URI. Each request forces a
    // full-detail recompile on a shared worker slot and runs to completion even
    // after the client supersedes it (the LSP token never crosses into the
    // worker), starving latency-critical reads. submitCodeActionRequest coalesces
    // per URI over a short debounce window so only the latest request dispatches.
    describe('codeAction coalescing', () => {
      // Same minimal CancellationToken stub as the cancellation block above.
      const makeToken = (alreadyCancelled = false) => {
        let cancelled = alreadyCancelled;
        const listeners = new Set<() => void>();
        return {
          token: {
            get isCancellationRequested() {
              return cancelled;
            },
            onCancellationRequested(listener: () => void) {
              listeners.add(listener);
              return { dispose: () => listeners.delete(listener) };
            },
          },
          fire() {
            cancelled = true;
            for (const l of listeners) l();
          },
        };
      };

      const codeActionParams = (uri: string) => ({
        textDocument: { uri },
        range: {
          start: { line: 0, character: 0 },
          end: { line: 0, character: 0 },
        },
        context: { diagnostics: [] },
      });

      // Replace the codeAction handler with a spy so we can assert how many
      // requests actually reached the pool/handler after coalescing.
      const installCodeActionSpy = () => {
        const manager = LSPQueueManager.getInstance();
        const serviceRegistry = (manager as any)
          .serviceRegistry as ServiceRegistry;
        const process = vi.fn().mockResolvedValue([]);
        serviceRegistry.register({
          requestType: 'codeAction' as LSPRequestType,
          priority: Priority.Low,
          timeout: 1000,
          maxRetries: 0,
          process,
        });
        return { manager, process };
      };

      it('collapses a burst of requests for one URI to a single dispatch', async () => {
        const { manager, process } = installCodeActionSpy();

        // Fire three requests for the same URI in the same tick; the first two
        // are superseded before their debounce window elapses.
        const uri = 'file:///Burst.cls';
        const first = manager.submitCodeActionRequest(codeActionParams(uri));
        const second = manager.submitCodeActionRequest(codeActionParams(uri));
        const third = manager.submitCodeActionRequest(codeActionParams(uri));

        await expect(first).rejects.toThrow(RequestCancelledError);
        await expect(second).rejects.toThrow(RequestCancelledError);
        await expect(third).resolves.toEqual([]);

        // Only the surviving (latest) request did real work.
        expect(process).toHaveBeenCalledTimes(1);
      });

      it('does not coalesce requests for different URIs', async () => {
        const { manager, process } = installCodeActionSpy();

        const a = manager.submitCodeActionRequest(
          codeActionParams('file:///A.cls'),
        );
        const b = manager.submitCodeActionRequest(
          codeActionParams('file:///B.cls'),
        );

        await expect(a).resolves.toEqual([]);
        await expect(b).resolves.toEqual([]);
        expect(process).toHaveBeenCalledTimes(2);
      });

      it('a lone request survives the debounce window and dispatches', async () => {
        const { manager, process } = installCodeActionSpy();

        await expect(
          manager.submitCodeActionRequest(codeActionParams('file:///Solo.cls')),
        ).resolves.toEqual([]);
        expect(process).toHaveBeenCalledTimes(1);
      });

      it('drops a request cancelled during the debounce window before dispatch', async () => {
        const { manager, process } = installCodeActionSpy();
        const { token, fire } = makeToken();

        const pending = manager.submitCodeActionRequest(
          codeActionParams('file:///Cancelled.cls'),
          token,
        );
        // Cancel before the debounce window elapses.
        fire();

        await expect(pending).rejects.toThrow(RequestCancelledError);
        expect(process).not.toHaveBeenCalled();
      });

      it('drops a request whose token is already cancelled without dispatching', async () => {
        const { manager, process } = installCodeActionSpy();
        const { token } = makeToken(true);

        await expect(
          manager.submitCodeActionRequest(
            codeActionParams('file:///Pre.cls'),
            token,
          ),
        ).rejects.toThrow(RequestCancelledError);
        expect(process).not.toHaveBeenCalled();
      });

      it('drains requests still in the debounce window on shutdown', async () => {
        const { manager, process } = installCodeActionSpy();

        // A request that is still waiting in its debounce window when shutdown
        // is called must be rejected (not left to fire its timer later) and
        // must never dispatch.
        const pending = manager.submitCodeActionRequest(
          codeActionParams('file:///Draining.cls'),
        );

        await manager.shutdown();

        await expect(pending).rejects.toThrow(RequestCancelledError);
        expect(process).not.toHaveBeenCalled();
      });
    });

    describe('worker dispatcher consultation', () => {
      // getInstance() returns a shared singleton, so an unreset dispatcher could
      // leak into a later test. Each test below sets its own, but clearing here
      // guards against cross-test bleed regardless of run order.
      afterEach(() => {
        LSPQueueManager.getInstance().setWorkerDispatcher(null);
      });

      it('dispatches to the worker when available and the type routes to the pool', async () => {
        const manager = LSPQueueManager.getInstance();
        const dispatch = vi.fn().mockResolvedValue({ result: 'from-worker' });
        manager.setWorkerDispatcher({
          isAvailable: () => true,
          canDispatch: () => true,
          dispatchesToPool: () => true,
          dispatch,
        });

        const result = await manager.submitReferencesRequest({
          textDocument: { uri: 'test' },
          position: { line: 0, character: 0 },
        });

        expect(dispatch).toHaveBeenCalledWith(
          'references',
          expect.objectContaining({ textDocument: { uri: 'test' } }),
        );
        expect(result).toEqual({ result: 'from-worker' });
      });

      it('falls through to the local handler when the type does not route to the pool', async () => {
        const manager = LSPQueueManager.getInstance();
        const dispatch = vi.fn();
        manager.setWorkerDispatcher({
          isAvailable: () => true,
          canDispatch: () => true,
          dispatchesToPool: () => false,
          dispatch,
        });

        const result = await manager.submitReferencesRequest({
          textDocument: { uri: 'test' },
          position: { line: 0, character: 0 },
        });

        expect(dispatch).not.toHaveBeenCalled();
        expect(result).toEqual({ result: 'test' });
      });

      it('falls through to the local handler when the dispatcher is unavailable', async () => {
        const manager = LSPQueueManager.getInstance();
        const dispatch = vi.fn();
        manager.setWorkerDispatcher({
          isAvailable: () => false,
          canDispatch: () => true,
          dispatchesToPool: () => true,
          dispatch,
        });

        const result = await manager.submitReferencesRequest({
          textDocument: { uri: 'test' },
          position: { line: 0, character: 0 },
        });

        expect(dispatch).not.toHaveBeenCalled();
        expect(result).toEqual({ result: 'test' });
      });

      it('falls back to the local handler when worker dispatch fails', async () => {
        // W-23006798: a failed pool dispatch is non-fatal — the request is
        // retried on the coordinator-local handler rather than surfaced as a
        // rejection, so a flaky worker degrades gracefully.
        const manager = LSPQueueManager.getInstance();
        const dispatch = vi
          .fn()
          .mockRejectedValue(new Error('Worker dispatch failed'));
        manager.setWorkerDispatcher({
          isAvailable: () => true,
          canDispatch: () => true,
          dispatchesToPool: () => true,
          dispatch,
        });

        const result = await manager.submitReferencesRequest({
          textDocument: { uri: 'test' },
          position: { line: 0, character: 0 },
        });

        expect(dispatch).toHaveBeenCalledTimes(1);
        expect(result).toEqual({ result: 'test' });
      });
    });

    describe('cold-read gate', () => {
      // W-23006798: a request-pool READ for an OPEN file races the compile that
      // its didOpen triggered. The coordinator-side gate awaits the dataOwner's
      // readiness latch (resolved the instant the write-back merges) before
      // dispatching. The await runs on the coordinator (free-threaded) and the
      // latch is awaited off the dataOwner's serial runner, so it can't deadlock
      // that runner the way a worker-side barrier would.
      afterEach(() => {
        LSPQueueManager.getInstance().setWorkerDispatcher(null);
      });

      it('dispatches references to the worker when symbols are not ready (self-loading)', async () => {
        const manager = LSPQueueManager.getInstance();
        const dispatch = vi.fn().mockResolvedValue({ result: 'from-worker' });
        const awaitSymbolDataReady = vi
          .fn()
          .mockResolvedValue({ ready: false, reason: 'timeout' });
        manager.setWorkerDispatcher({
          isAvailable: () => true,
          canDispatch: () => true,
          dispatchesToPool: () => true,
          isFileOpen: () => true,
          awaitSymbolDataReady,
          dispatch,
        });

        const result = await manager.submitReferencesRequest({
          textDocument: { uri: 'warm-file' },
          position: { line: 0, character: 0 },
        });

        // References recompiles the live cursor document in the pool worker, so
        // it must not fall through to the coordinator-local no-assistance stub.
        expect(awaitSymbolDataReady).not.toHaveBeenCalled();
        expect(dispatch).toHaveBeenCalledTimes(1);
        expect(dispatch).toHaveBeenCalledWith(
          'references',
          expect.objectContaining({ textDocument: { uri: 'warm-file' } }),
        );
        expect(result).toEqual({ result: 'from-worker' });
      });

      it('skips the gate when the file is not open (no compile coming)', async () => {
        const manager = LSPQueueManager.getInstance();
        const dispatch = vi.fn().mockResolvedValue({ result: 'unopened' });
        const awaitSymbolDataReady = vi
          .fn()
          .mockResolvedValue({ ready: false, reason: 'no-compile-pending' });
        manager.setWorkerDispatcher({
          isAvailable: () => true,
          canDispatch: () => true,
          dispatchesToPool: () => true,
          isFileOpen: () => false,
          awaitSymbolDataReady,
          dispatch,
        });

        const result = await manager.submitReferencesRequest({
          textDocument: { uri: 'unopened-file' },
          position: { line: 0, character: 0 },
        });

        // Not open ⇒ gate skipped entirely; never awaited, dispatched at once.
        expect(awaitSymbolDataReady).not.toHaveBeenCalled();
        expect(dispatch).toHaveBeenCalledTimes(1);
        expect(result).toEqual({ result: 'unopened' });
      });

      it('falls back to the local handler on timeout instead of hanging (deadlock regression)', async () => {
        // Regression guard for the removed worker-side barrier deadlock: even if
        // a write-back never arrives, the read must NOT hang — the dataOwner's
        // latch wait is bounded and returns { ready: false, reason: 'timeout' }.
        // On a not-ready verdict we do NOT dispatch a doomed empty read; we fall
        // back to the local handler, which has the open file's symbols. (This
        // mirrors the dev-host case where a documentOpen handled locally during
        // startup was never replayed to the dataOwner, so no write-back is ever
        // coming.)
        const manager = LSPQueueManager.getInstance();
        const dispatch = vi.fn().mockResolvedValue({ result: 'from-worker' });
        const awaitSymbolDataReady = vi
          .fn()
          .mockResolvedValue({ ready: false, reason: 'timeout' });
        manager.setWorkerDispatcher({
          isAvailable: () => true,
          canDispatch: () => true,
          dispatchesToPool: () => true,
          isFileOpen: () => true,
          awaitSymbolDataReady,
          dispatch,
        });

        const result = await manager.submitImplementationRequest({
          textDocument: { uri: 'never-ready-file' },
          position: { line: 0, character: 0 },
        });

        // Awaited once, came back not-ready; the worker was NOT dispatched —
        // the local handler answered instead (default mock result).
        expect(awaitSymbolDataReady).toHaveBeenCalledTimes(1);
        expect(dispatch).not.toHaveBeenCalled();
        expect(result).toEqual({ result: 'test' });
      });

      it('falls back to the local handler when no compile is pending', async () => {
        const manager = LSPQueueManager.getInstance();
        const dispatch = vi.fn().mockResolvedValue({ result: 'from-worker' });
        const awaitSymbolDataReady = vi
          .fn()
          .mockResolvedValue({ ready: false, reason: 'no-compile-pending' });
        manager.setWorkerDispatcher({
          isAvailable: () => true,
          canDispatch: () => true,
          dispatchesToPool: () => true,
          isFileOpen: () => true,
          awaitSymbolDataReady,
          dispatch,
        });

        const result = await manager.submitImplementationRequest({
          textDocument: { uri: 'no-pending-file' },
          position: { line: 0, character: 0 },
        });

        expect(awaitSymbolDataReady).toHaveBeenCalledTimes(1);
        expect(dispatch).not.toHaveBeenCalled();
        expect(result).toEqual({ result: 'test' });
      });

      it('skips the gate for non-pool (data-owner-routed) request types', async () => {
        // The gate keys on dispatchesToPool — a type that routes to the
        // data-owner (a write) but not the pool must never await readiness, even
        // for an open file. (References stands in for any such type here; the
        // dispatch branch still fires via dispatchesToDataOwner.)
        const manager = LSPQueueManager.getInstance();
        const dispatch = vi.fn().mockResolvedValue({ result: 'data-owner' });
        const awaitSymbolDataReady = vi
          .fn()
          .mockResolvedValue({ ready: false });
        manager.setWorkerDispatcher({
          isAvailable: () => true,
          canDispatch: () => true,
          dispatchesToPool: () => false,
          dispatchesToDataOwner: () => true,
          isFileOpen: () => true,
          awaitSymbolDataReady,
          dispatch,
        });

        const result = await manager.submitReferencesRequest({
          textDocument: { uri: 'data-owner-file' },
          position: { line: 0, character: 0 },
        });

        expect(awaitSymbolDataReady).not.toHaveBeenCalled();
        expect(dispatch).toHaveBeenCalledTimes(1);
        expect(result).toEqual({ result: 'data-owner' });
      });

      it('skips the gate when the dispatcher does not expose the readiness predicates', async () => {
        const manager = LSPQueueManager.getInstance();
        const dispatch = vi.fn().mockResolvedValue({ result: 'no-predicates' });
        // No isFileOpen / awaitSymbolDataReady — optional, so the gate is
        // skipped.
        manager.setWorkerDispatcher({
          isAvailable: () => true,
          canDispatch: () => true,
          dispatchesToPool: () => true,
          dispatch,
        });

        const result = await manager.submitReferencesRequest({
          textDocument: { uri: 'legacy-dispatcher-file' },
          position: { line: 0, character: 0 },
        });

        expect(dispatch).toHaveBeenCalledTimes(1);
        expect(result).toEqual({ result: 'no-predicates' });
      });

      it('dispatches rename to the worker even when symbols are not ready (self-loading, W-23631077)', async () => {
        // Regression (W-23631077): renameLocal recompiles the cursor file
        // STANDALONE from req.content in the pool worker, so it must be in
        // SELF_LOADING_REQUEST_TYPES and SKIP the cold-read gate. Before the fix
        // `rename` was gated like a graph reader: on an open file with a
        // not-ready verdict the request fell through to the coordinator-local
        // RenameProcessingService — a `null`-returning stub — so the client
        // silently applied no edit (deterministic on web cold-open). This asserts
        // the gate is bypassed: awaitSymbolDataReady is NEVER awaited and the
        // worker IS dispatched, even though it reports not-ready. The existing
        // implementation tests above prove a NON-self-loading type in the same
        // not-ready scenario does the opposite (awaits, then falls back), so this
        // pins the self-loading classification specifically.
        const manager = LSPQueueManager.getInstance();
        const dispatch = vi
          .fn()
          .mockResolvedValue({ changes: { 'file:///R.cls': [] } });
        const awaitSymbolDataReady = vi
          .fn()
          .mockResolvedValue({ ready: false, reason: 'timeout' });
        manager.setWorkerDispatcher({
          isAvailable: () => true,
          canDispatch: () => true,
          dispatchesToPool: () => true,
          isFileOpen: () => true,
          awaitSymbolDataReady,
          dispatch,
        });

        const result = await manager.submitRenameRequest({
          textDocument: { uri: 'file:///R.cls' },
          position: { line: 0, character: 0 },
          newName: 'renamed',
        });

        // Self-loading ⇒ gate never consulted, worker dispatched despite
        // not-ready — the client gets the worker's WorkspaceEdit, not the null
        // stub.
        expect(awaitSymbolDataReady).not.toHaveBeenCalled();
        expect(dispatch).toHaveBeenCalledTimes(1);
        expect(dispatch).toHaveBeenCalledWith(
          'rename',
          expect.objectContaining({ newName: 'renamed' }),
        );
        expect(result).toEqual({ changes: { 'file:///R.cls': [] } });
      });

      it('dispatches prepareRename to the worker when symbols not ready (self-loading, W-23631080)', async () => {
        // Regression (W-23631080): prepareRename recompiles the cursor file
        // STANDALONE from req.content in the pool worker
        // (resolvePrepareRenameForLocal), so like rename it must be in
        // SELF_LOADING_REQUEST_TYPES and SKIP the cold-read gate. VS Code fires
        // prepareRename BEFORE the rename UI opens (prepareProvider advertised),
        // so on a not-ready verdict a gated prepareRename would fall to the
        // coordinator-local registry — which has NO prepareRename handler — and
        // surface "No handler registered for request type: prepareRename",
        // making F2 fail on cold-open. This asserts the gate is bypassed:
        // awaitSymbolDataReady is NEVER awaited and the worker IS dispatched,
        // even though it reports not-ready.
        const manager = LSPQueueManager.getInstance();
        const dispatch = vi
          .fn()
          .mockResolvedValue({ range: {}, placeholder: 'total' });
        const awaitSymbolDataReady = vi
          .fn()
          .mockResolvedValue({ ready: false, reason: 'timeout' });
        manager.setWorkerDispatcher({
          isAvailable: () => true,
          canDispatch: () => true,
          dispatchesToPool: () => true,
          isFileOpen: () => true,
          awaitSymbolDataReady,
          dispatch,
        });

        const result = await manager.submitPrepareRenameRequest({
          textDocument: { uri: 'file:///R.cls' },
          position: { line: 0, character: 0 },
        });

        // Self-loading ⇒ gate never consulted, worker dispatched despite
        // not-ready — the client gets the worker's prepare info, not the
        // "No handler registered" failure from the coordinator-local registry.
        expect(awaitSymbolDataReady).not.toHaveBeenCalled();
        expect(dispatch).toHaveBeenCalledTimes(1);
        expect(dispatch).toHaveBeenCalledWith(
          'prepareRename',
          expect.objectContaining({
            textDocument: { uri: 'file:///R.cls' },
          }),
        );
        expect(result).toEqual({ range: {}, placeholder: 'total' });
      });

      it('dispatches semantic tokens without waiting for data-owner readiness', async () => {
        const manager = LSPQueueManager.getInstance();
        const dispatch = vi.fn().mockResolvedValue({ data: [0, 0, 6, 0, 0] });
        const awaitSymbolDataReady = vi
          .fn()
          .mockResolvedValue({ ready: false, reason: 'timeout' });
        manager.setWorkerDispatcher({
          isAvailable: () => true,
          canDispatch: () => true,
          dispatchesToPool: () => true,
          isFileOpen: () => true,
          awaitSymbolDataReady,
          dispatch,
        });

        const result = await manager.submitSemanticTokensRequest({
          textDocument: { uri: 'file:///Tokens.cls' },
        });

        expect(awaitSymbolDataReady).not.toHaveBeenCalled();
        expect(dispatch).toHaveBeenCalledWith(
          'semanticTokens',
          expect.objectContaining({
            textDocument: { uri: 'file:///Tokens.cls' },
          }),
        );
        expect(result).toEqual({ data: [0, 0, 6, 0, 0] });
      });

      it('dispatches diagnostics for a pending open file to return a staged report', async () => {
        const manager = LSPQueueManager.getInstance();
        const dispatch = vi.fn().mockResolvedValue({ items: [], kind: 'full' });
        const awaitSymbolDataReady = vi
          .fn()
          .mockResolvedValue({ ready: false, reason: 'timeout' });
        manager.setWorkerDispatcher({
          isAvailable: () => true,
          canDispatch: () => true,
          dispatchesToPool: () => true,
          isFileOpen: () => true,
          awaitSymbolDataReady,
          dispatch,
        });

        const result = await manager.submitDiagnosticsRequest({
          textDocument: { uri: 'file:///Pending.cls' },
        });

        // Diagnostics handles an incomplete owner graph in its request worker
        // by publishing parser/current findings and semantic-pending state.
        // Falling back locally would run full validation before that report.
        expect(awaitSymbolDataReady).not.toHaveBeenCalled();
        expect(dispatch).toHaveBeenCalledWith(
          'diagnostics',
          expect.objectContaining({
            textDocument: { uri: 'file:///Pending.cls' },
          }),
        );
        expect(result).toEqual({ items: [], kind: 'full' });
      });
    });

    it('should submit document symbol request', async () => {
      const manager = LSPQueueManager.getInstance();
      const result = await manager.submitDocumentSymbolRequest({
        textDocument: { uri: 'test' },
      });

      expect(result).toEqual({ result: 'test' });
    });

    it('should submit workspace symbol request', async () => {
      const manager = LSPQueueManager.getInstance();
      const result = await manager.submitWorkspaceSymbolRequest({
        query: 'test',
      });

      expect(result).toEqual({ result: 'test' });
    });

    it('should submit diagnostics request', async () => {
      const manager = LSPQueueManager.getInstance();
      const result = await manager.submitDiagnosticsRequest({
        textDocument: { uri: 'test' },
      });

      expect(result).toEqual({ result: 'test' });
    });

    it('should submit code action request', async () => {
      const manager = LSPQueueManager.getInstance();
      const result = await manager.submitCodeActionRequest({
        textDocument: { uri: 'test' },
        range: {
          start: { line: 0, character: 0 },
          end: { line: 0, character: 0 },
        },
        context: { diagnostics: [] },
      });

      expect(result).toEqual({ result: 'test' });
    });

    it('should submit rename request', async () => {
      const manager = LSPQueueManager.getInstance();
      const result = await manager.submitRenameRequest({
        textDocument: { uri: 'test' },
        position: { line: 0, character: 0 },
        newName: 'newName',
      });

      expect(result).toEqual({ result: 'test' });
    });

    it('should submit implementation request', async () => {
      const manager = LSPQueueManager.getInstance();
      const result = await manager.submitImplementationRequest({
        textDocument: { uri: 'test' },
        position: { line: 0, character: 0 },
      });

      expect(result).toEqual({ result: 'test' });
    });

    it('should submit folding range request', async () => {
      const manager = LSPQueueManager.getInstance();
      const result = await manager.submitFoldingRangeRequest({
        textDocument: { uri: 'test' },
      });

      expect(result).toEqual({ result: 'test' });
    });

    it('should submit code lens request', async () => {
      const manager = LSPQueueManager.getInstance();
      const result = await manager.submitCodeLensRequest({
        textDocument: { uri: 'test' },
      });

      expect(result).toEqual({ result: 'test' });
    });

    it('should submit find missing artifact request', async () => {
      const manager = LSPQueueManager.getInstance();
      const result = await manager.submitFindMissingArtifactRequest({
        identifiers: [
          {
            name: 'TestClass',
            provenance: {
              sourceUri: 'test',
              referenceRange: {
                startLine: 1,
                startColumn: 0,
                endLine: 1,
                endColumn: 9,
              },
              referenceIdentity: 'ref:TestClass:1:0:1:9',
              parseCompleteness: 'complete',
            },
          },
        ],
        origin: { uri: 'test', requestKind: 'hover' },
        mode: 'standard',
      });

      expect(result).toEqual({ result: 'test' });
    });

    it('keeps the notification promise pending until queued work completes', async () => {
      const manager = LSPQueueManager.getInstance();
      const serviceRegistry = (manager as any)
        .serviceRegistry as ServiceRegistry;

      let markStarted!: () => void;
      let releaseProcessing!: () => void;
      const started = new Promise<void>((resolve) => {
        markStarted = resolve;
      });
      const processingGate = new Promise<void>((resolve) => {
        releaseProcessing = resolve;
      });

      serviceRegistry.register({
        requestType: 'documentOpen' as LSPRequestType,
        priority: Priority.High,
        timeout: 1_000,
        maxRetries: 0,
        process: vi.fn().mockImplementation(async () => {
          markStarted();
          await processingGate;
          return undefined;
        }),
      });

      const notification = manager.submitDocumentOpenNotification({
        textDocument: { uri: 'test', text: 'content' },
      });

      await started;
      let settled = false;
      void notification.then(() => {
        settled = true;
      });
      await Promise.resolve();
      expect(settled).toBe(false);

      releaseProcessing();
      await notification;
      expect(settled).toBe(true);
    });

    it('should submit document save notification', () => {
      const manager = LSPQueueManager.getInstance();
      // Notifications are fire-and-forget, return void
      manager.submitDocumentSaveNotification({
        textDocument: { uri: 'test' },
      });

      expect(manager).toBeDefined();
    });

    it('should submit document change notification', () => {
      const manager = LSPQueueManager.getInstance();
      // Notifications are fire-and-forget, return void
      manager.submitDocumentChangeNotification({
        textDocument: { uri: 'test', version: 1 },
        contentChanges: [],
      });

      expect(manager).toBeDefined();
    });

    it('should submit document close notification', () => {
      const manager = LSPQueueManager.getInstance();
      // Notifications are fire-and-forget, return void
      manager.submitDocumentCloseNotification({
        textDocument: { uri: 'test' },
      });

      expect(manager).toBeDefined();
    });

    it('should set and get worker dispatcher', () => {
      const manager = LSPQueueManager.getInstance();
      expect(manager.getWorkerDispatcher()).toBeNull();

      const mockDispatcher = {
        dispatch: vi.fn(),
        isAvailable: () => true,
        canDispatch: () => true,
      };
      manager.setWorkerDispatcher(mockDispatcher);
      expect(manager.getWorkerDispatcher()).toBe(mockDispatcher);

      manager.setWorkerDispatcher(null);
      expect(manager.getWorkerDispatcher()).toBeNull();
    });
  });

  describe('Worker dispatch routing', () => {
    let serviceRegistry: ServiceRegistry;
    let localProcess: Mock;

    beforeEach(() => {
      serviceRegistry = (LSPQueueManager.getInstance() as any)
        .serviceRegistry as ServiceRegistry;
      localProcess = vi.fn().mockResolvedValue({ from: 'local' });
      serviceRegistry.register({
        requestType: 'implementation' as LSPRequestType,
        priority: Priority.High,
        timeout: 100,
        maxRetries: 0,
        process: localProcess,
      });
    });

    afterEach(() => {
      LSPQueueManager.getInstance().setWorkerDispatcher(null);
    });

    it('dispatches pool-routed requests to the worker, not the local handler', async () => {
      const manager = LSPQueueManager.getInstance();
      const dispatch = vi.fn().mockResolvedValue({ from: 'worker' });
      manager.setWorkerDispatcher({
        isAvailable: () => true,
        canDispatch: () => true,
        dispatchesToPool: (t: LSPRequestType) => t === 'implementation',
        dispatch,
      });

      const result = await manager.submitImplementationRequest({
        textDocument: { uri: 'test' },
        position: { line: 0, character: 0 },
      });

      expect(result).toEqual({ from: 'worker' });
      expect(dispatch).toHaveBeenCalledTimes(1);
      expect(dispatch).toHaveBeenCalledWith(
        'implementation',
        expect.any(Object),
      );
      expect(localProcess).not.toHaveBeenCalled();
    });

    it('uses the local handler when the type is not pool-routed', async () => {
      const manager = LSPQueueManager.getInstance();
      const dispatch = vi.fn().mockResolvedValue({ from: 'worker' });
      manager.setWorkerDispatcher({
        isAvailable: () => true,
        canDispatch: () => true,
        dispatchesToPool: () => false,
        dispatch,
      });

      const result = await manager.submitImplementationRequest({
        textDocument: { uri: 'test' },
        position: { line: 0, character: 0 },
      });

      expect(result).toEqual({ from: 'local' });
      expect(dispatch).not.toHaveBeenCalled();
      expect(localProcess).toHaveBeenCalledTimes(1);
    });

    it('falls back to the local handler when worker dispatch throws', async () => {
      const manager = LSPQueueManager.getInstance();
      const dispatch = vi.fn().mockRejectedValue(new Error('worker down'));
      manager.setWorkerDispatcher({
        isAvailable: () => true,
        canDispatch: () => true,
        dispatchesToPool: () => true,
        dispatch,
      });

      const result = await manager.submitImplementationRequest({
        textDocument: { uri: 'test' },
        position: { line: 0, character: 0 },
      });

      expect(dispatch).toHaveBeenCalledTimes(1);
      expect(result).toEqual({ from: 'local' });
      expect(localProcess).toHaveBeenCalledTimes(1);
    });

    it('uses the local handler when the dispatcher is unavailable', async () => {
      const manager = LSPQueueManager.getInstance();
      const dispatch = vi.fn().mockResolvedValue({ from: 'worker' });
      manager.setWorkerDispatcher({
        isAvailable: () => false,
        canDispatch: () => true,
        dispatchesToPool: () => true,
        dispatch,
      });

      const result = await manager.submitImplementationRequest({
        textDocument: { uri: 'test' },
        position: { line: 0, character: 0 },
      });

      expect(result).toEqual({ from: 'local' });
      expect(dispatch).not.toHaveBeenCalled();
      expect(localProcess).toHaveBeenCalledTimes(1);
    });
  });

  // W-23631076 (Phase 0): the rename pipe is wired end-to-end but both legs are
  // deliberate no-ops that return `null` (LSP "nothing to rename"). This block
  // is the queue-level half of the Phase-0 deliverable: `submitRenameRequest`
  // (exactly what LCSAdapter.onRenameRequest calls) drives the SAME `null`
  // round-trip through BOTH dispatch legs of submitRequest —
  //   1. the LIVE production path: pool-routed → the request-pool worker's
  //      DispatchRename no-op handler;
  //   2. the local fallback: dispatcher absent/not-routing → the in-process
  //      GenericRequestHandler → RenameProcessingService.processRename stub.
  // The worker-topology integration test (RenameThroughWorkerTopology) covers
  // the pool leg from the dispatcher down; this covers the queue entry above it
  // and pins that the fallback leg returns `null` too.
  describe('rename Phase-0 no-op round-trip (W-23631076)', () => {
    const renameParams = {
      textDocument: { uri: 'file:///Rename.cls' },
      position: { line: 0, character: 0 },
      newName: 'newName',
    };

    afterEach(() => {
      LSPQueueManager.getInstance().setWorkerDispatcher(null);
    });

    it('leg 1 (live path): dispatches rename to the pool and returns null', async () => {
      const manager = LSPQueueManager.getInstance();
      // The Phase-0 DispatchRename handler is a no-op returning null; model it
      // as the dispatcher resolving null for a pool-routed rename.
      const dispatch = vi.fn().mockResolvedValue(null);
      const localProcess = vi.fn().mockResolvedValue({ from: 'local' });
      const serviceRegistry = (manager as any)
        .serviceRegistry as ServiceRegistry;
      serviceRegistry.register({
        requestType: 'rename' as LSPRequestType,
        priority: Priority.Low,
        timeout: 100,
        maxRetries: 0,
        process: localProcess,
      });
      manager.setWorkerDispatcher({
        isAvailable: () => true,
        canDispatch: (t: LSPRequestType) => t === 'rename',
        dispatchesToPool: (t: LSPRequestType) => t === 'rename',
        dispatch,
      });

      const result = await manager.submitRenameRequest(renameParams);

      // The request crossed to the pool (not the local handler) and settled null.
      expect(dispatch).toHaveBeenCalledTimes(1);
      expect(dispatch).toHaveBeenCalledWith(
        'rename',
        expect.objectContaining({ newName: 'newName' }),
      );
      expect(localProcess).not.toHaveBeenCalled();
      expect(result).toBeNull();
    });

    it('leg 2 (local fallback): routes rename to the in-process handler and returns null', async () => {
      const manager = LSPQueueManager.getInstance();
      // No worker dispatcher → submitRequest falls through to the registered
      // local handler, which stands in for the RenameProcessingService stub.
      const localProcess = vi.fn().mockResolvedValue(null);
      const serviceRegistry = (manager as any)
        .serviceRegistry as ServiceRegistry;
      serviceRegistry.register({
        requestType: 'rename' as LSPRequestType,
        priority: Priority.Low,
        timeout: 100,
        maxRetries: 0,
        process: localProcess,
      });

      const result = await manager.submitRenameRequest(renameParams);

      expect(localProcess).toHaveBeenCalledTimes(1);
      expect(result).toBeNull();
    });
  });

  describe('Statistics', () => {
    it('should get queue statistics', async () => {
      const manager = LSPQueueManager.getInstance();
      const stats = await manager.getStats();

      expect(stats).toHaveProperty('totalProcessed');
      expect(stats).toHaveProperty('totalFailed');
      expect(stats).toHaveProperty('averageProcessingTime');
      expect(stats).toHaveProperty('activeWorkers');
      expect(stats).toHaveProperty('immediateQueueSize');
      expect(stats).toHaveProperty('highPriorityQueueSize');
      expect(stats).toHaveProperty('normalPriorityQueueSize');
      expect(stats).toHaveProperty('lowPriorityQueueSize');
    });
  });

  describe('Shutdown', () => {
    it('should shutdown gracefully', async () => {
      const manager = LSPQueueManager.getInstance();
      await manager.shutdown();

      // Shutdown should complete without errors
      expect(manager).toBeDefined();
    });

    it('should handle shutdown when already shutdown', async () => {
      const manager = LSPQueueManager.getInstance();
      await manager.shutdown();
      await manager.shutdown(); // Second shutdown should not throw

      expect(manager).toBeDefined();
    });
  });

  describe('Error Handling', () => {
    it('exposes a tagged cancellation error that remains an Error', () => {
      const error = new RequestCancelledError('hover');

      expect(error).toBeInstanceOf(Error);
      expect(error).toBeInstanceOf(RequestCancelledError);
      expect(error).toMatchObject({
        _tag: 'RequestCancelledError',
        message: 'LSP hover request cancelled',
        name: 'RequestCancelledError',
      });
    });

    it('preserves the native timeout error from a queued request', async () => {
      const serviceRegistry = (LSPQueueManager.getInstance() as any)
        .serviceRegistry as ServiceRegistry;
      serviceRegistry.register({
        requestType: 'hover' as LSPRequestType,
        priority: Priority.Immediate,
        timeout: 10,
        maxRetries: 0,
        process: () => new Promise<never>(() => {}),
      });

      await expect(
        LSPQueueManager.getInstance().submitHoverRequest({
          textDocument: { uri: 'test' },
          position: { line: 0, character: 0 },
        }),
      ).rejects.toMatchObject({ _tag: 'TimeoutError' });
    });

    it('should handle errors during request submission', async () => {
      const serviceRegistry = (LSPQueueManager.getInstance() as any)
        .serviceRegistry as ServiceRegistry;

      const errorHandler = {
        requestType: 'hover' as LSPRequestType,
        priority: Priority.Immediate,
        timeout: 100,
        maxRetries: 0,
        process: vi.fn().mockRejectedValue(new Error('Handler error')),
      };

      serviceRegistry.register(errorHandler);

      const manager = LSPQueueManager.getInstance();
      await expect(
        manager.submitHoverRequest({
          textDocument: { uri: 'test' },
          position: { line: 0, character: 0 },
        }),
      ).rejects.toThrow('Handler error');
    });
  });
});
