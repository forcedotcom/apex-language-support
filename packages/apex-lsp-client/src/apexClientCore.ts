/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { Effect, Exit, Option, Ref, Scope, Semaphore } from 'effect';
import {
  DEFAULT_APEX_SETTINGS,
  getClientCapabilitiesForMode,
  type ApexLanguageServerSettings,
  APEX_DEBUGGER_COMMANDS,
  APEX_LANGUAGE_SERVER_COMMANDS,
  type Disposable,
  type EvictableUriScheme,
  type ExceptionBreakpointInfo,
  type FindMissingArtifactParams,
  type FindMissingArtifactResult,
  type InitializeParams,
  type InitializeResult,
  type LineBreakpointInfo,
  type PingResponse,
  type ProcessWorkspaceBatchesParams,
  type ProcessWorkspaceBatchesResult,
  type QueueStateChangedParams,
  type QueueStateParams,
  type QueueStateResult,
  type RequestWorkspaceLoadParams,
  type DocumentSemanticStateParams,
  type SendWorkspaceBatchParams,
  type SendWorkspaceBatchResult,
  type WorkspaceIngestionCompleteParams,
  type WorkspaceLoadCompleteParams,
  type WorkspaceLoadFailedParams,
} from '@salesforce/apex-lsp-shared';
import {
  getServerFeatureState,
  type ApexServerFeatureState,
  type ApexServerFeatureStates,
} from './serverFeatureState';
import type { RpcConnection } from './rpcConnection';
import type { ApexClientMiddleware } from './apexClientMiddleware';
import {
  logMiddlewareEvent,
  loggingMiddleware,
} from './middleware/loggingMiddleware';
import { EffectLspLoggerLive } from './logging/effectLspLoggerLayer';
import type {
  CompletionItem,
  CompletionList,
  CompletionParams,
  Definition,
  DefinitionParams,
  DocumentSymbol,
  DocumentSymbolParams,
  Hover,
  HoverParams,
  LocationLink,
  SemanticTokens,
  SemanticTokensOptions,
  SemanticTokensParams,
  SymbolInformation,
} from './lspPassThroughs';
import {
  decodeSemanticTokens,
  type DecodedSemanticToken,
} from './semanticTokens';
import {
  composeRequestChain,
  composeNotificationChain,
} from './middleware/composeMiddleware';
import { createApexMethodSurface } from './apexMethods';
import type { ApexStandardLspClient } from './apexClient';

/**
 * Caller-supplied `initialize` params. `initializationOptions` is intentionally
 * omitted: it is always populated from `settings` by the core (see
 * {@link ApexClientCore.initialize}), so accepting it here would be a footgun —
 * the value would be silently discarded.
 */
export type ApexClientInitializeParams = Omit<
  Partial<InitializeParams>,
  'initializationOptions'
>;

/**
 * Error thrown when a lifecycle method is invoked after {@link
 * ApexClientCore.dispose} has run. The transport has already been torn down, so
 * the call fast-fails rather than sending on a dead connection.
 */
export class ApexClientDisposedError extends Error {
  constructor(operation: string) {
    super(`Cannot ${operation}: ApexClientCore has been disposed`);
    this.name = 'ApexClientDisposedError';
  }
}

function getSemanticTokensProvider(
  result: InitializeResult | undefined,
): SemanticTokensOptions | undefined {
  const provider = result?.capabilities.semanticTokensProvider;
  if (provider === undefined || provider === null) {
    return undefined;
  }
  if (
    typeof provider !== 'object' ||
    provider.legend === undefined ||
    provider.legend === null ||
    typeof provider.legend !== 'object' ||
    !Array.isArray(provider.legend.tokenTypes) ||
    !Array.isArray(provider.legend.tokenModifiers) ||
    !provider.legend.tokenTypes.every(
      (tokenType) => typeof tokenType === 'string',
    ) ||
    !provider.legend.tokenModifiers.every(
      (modifier) => typeof modifier === 'string',
    ) ||
    (provider.full !== undefined &&
      provider.full !== true &&
      provider.full !== false &&
      (typeof provider.full !== 'object' || provider.full === null))
  ) {
    throw new Error('Invalid semantic tokens provider in initialize result');
  }
  return provider;
}

/**
 * Options for constructing an {@link ApexClientCore}.
 */
export interface ApexClientCoreOptions {
  /**
   * Additional middlewares to register at construction, after the default
   * logging middleware (which is always registered first).
   */
  readonly middlewares?: ReadonlyArray<ApexClientMiddleware>;
}

/**
 * Internal handle captured by the public class. Holds the closures the public
 * methods delegate to plus the function that closes the construction scope
 * (= dispose). No mutable lifecycle state lives on the class — it all lives in
 * `Ref`s + the `Scope` inside {@link makeCore}.
 */
interface CoreHandle {
  readonly initialize: (
    settings: ApexLanguageServerSettings,
    params?: ApexClientInitializeParams,
  ) => Promise<InitializeResult>;
  readonly shutdown: () => Promise<void>;
  readonly use: (mw: ApexClientMiddleware) => Disposable;
  readonly request: <R>(method: string, params?: unknown) => Promise<R>;
  readonly notify: (method: string, params?: unknown) => void;
  readonly ping: () => Promise<PingResponse>;
  readonly isDisposed: () => boolean;
  readonly dispose: () => Promise<void>;
  readonly getFeatureState: (feature: string) => ApexServerFeatureState;
  readonly setFeatureStatesFromInitializeResult: (
    result: InitializeResult | undefined,
  ) => void;
  readonly getSemanticTokensProvider: () => SemanticTokensProviderState;

  // --- Typed debugger command senders ---
  readonly getLineBreakpointInfo: (
    uri: string,
  ) => Promise<LineBreakpointInfo[]>;
  readonly getExceptionBreakpointInfo: (
    uri: string,
  ) => Promise<ExceptionBreakpointInfo[]>;
  readonly evictUriScheme: (scheme: EvictableUriScheme) => Promise<void>;

  // --- Typed apex/* senders (9 clientToServer) ---
  readonly sendWorkspaceBatch: (
    params: SendWorkspaceBatchParams,
  ) => Promise<SendWorkspaceBatchResult>;
  readonly processWorkspaceBatches: (
    params: ProcessWorkspaceBatchesParams,
  ) => Promise<ProcessWorkspaceBatchesResult>;
  readonly workspaceLoadComplete: (params: WorkspaceLoadCompleteParams) => void;
  readonly workspaceLoadFailed: (params: WorkspaceLoadFailedParams) => void;
  readonly queueState: (params: QueueStateParams) => Promise<QueueStateResult>;

  // --- Typed apex/* handler registrations (4 serverToClient) ---
  readonly onFindMissingArtifact: (
    handler: (
      params: FindMissingArtifactParams,
    ) => FindMissingArtifactResult | Promise<FindMissingArtifactResult>,
  ) => Disposable;
  readonly onRequestWorkspaceLoad: (
    handler: (params: RequestWorkspaceLoadParams) => void,
  ) => Disposable;
  readonly onWorkspaceIngestionComplete: (
    handler: (params: WorkspaceIngestionCompleteParams) => void,
  ) => Disposable;
  readonly onDocumentSemanticState: (
    handler: (params: DocumentSemanticStateParams) => void,
  ) => Disposable;
  readonly onQueueStateChanged: (
    handler: (params: QueueStateChangedParams) => void,
  ) => Disposable;
}

type SemanticTokensProviderState = {
  readonly provider: SemanticTokensOptions | undefined;
  readonly revision: number;
};

function nextSemanticTokensProviderState(
  state: SemanticTokensProviderState,
  provider: SemanticTokensOptions | undefined,
): SemanticTokensProviderState {
  return {
    provider,
    revision: state.revision + 1,
  };
}

/**
 * Build a fully-wired core over an {@link RpcConnection}. Returns an Effect that
 * requires a `Scope`; finalizers registered here run when that scope closes
 * (= {@link ApexClientCore.dispose}).
 *
 * Finalizer ordering is load-bearing. Finalizers run LIFO, so we register
 * `connection.dispose()` FIRST (it must run LAST — transport teardown) and the
 * handler/middleware cleanup LAST (it must run FIRST, so a final log flush /
 * `onRequest` unsubscribe never hits an already-closed transport).
 *
 * Default handlers are registered during construction, BEFORE any message
 * flows. The passed `connection` MUST NOT be started/listening yet (see the
 * precondition on {@link ApexClientCore.create}).
 */
const makeCore = Effect.fn('ApexClientCore.make')(function* (
  connection: RpcConnection,
  options: ApexClientCoreOptions,
) {
  // Capture the surrounding context (carries the provided logger Layer + Scope)
  // so boundary closures run their child effects with the same services.
  const context = yield* Effect.context();

  // --- mutable state lives here, never as class fields ---
  const disposedRef = yield* Ref.make(false);
  // Default logging middleware is always first; caller middlewares follow.
  const middlewareRef = yield* Ref.make<ReadonlyArray<ApexClientMiddleware>>([
    loggingMiddleware,
    ...(options.middlewares ?? []),
  ]);
  // Disposables to tear down when the scope closes (handler registrations,
  // and the Disposable each `use()` hands back removes that entry).
  const cleanupRef = yield* Ref.make<ReadonlyArray<Disposable>>([]);

  // Register transport teardown FIRST so LIFO runs it LAST.
  yield* Effect.addFinalizer(() =>
    Effect.promise(async () => {
      await connection.dispose();
    }),
  );

  // --- Middleware-composed send/receive helpers ---

  /**
   * Send a request through the outgoing middleware chain. Terminal function is
   * `connection.sendRequest`. Reads `middlewareRef` at invocation time (late-bound).
   */
  const sendRequestThroughChain = <R>(
    method: string,
    params?: unknown,
  ): Promise<R> => {
    const middlewares = Effect.runSyncWith(context)(Ref.get(middlewareRef));
    return composeRequestChain<unknown, R>(
      middlewares,
      (p) => connection.sendRequest<R>(method, p),
      'outgoing',
      method,
      params,
    );
  };

  /**
   * Send a notification through the outgoing middleware chain (synchronous per D2).
   * Terminal function is `connection.sendNotification`.
   */
  const sendNotificationThroughChain = (
    method: string,
    params?: unknown,
  ): void => {
    const middlewares = Effect.runSyncWith(context)(Ref.get(middlewareRef));
    composeNotificationChain<unknown>(
      middlewares,
      (p) => {
        connection.sendNotification(method, p);
      },
      'outgoing',
      method,
      params,
    );
  };

  /**
   * Register an incoming request handler that flows through the middleware chain.
   * The composed handler reads `middlewareRef` at call time (late-bound per D1).
   */
  const registerIncomingRequest = (
    method: string,
    rawHandler: (params: unknown) => unknown | Promise<unknown>,
  ): Disposable =>
    connection.onRequest(method, (params: unknown) => {
      const middlewares = Effect.runSyncWith(context)(Ref.get(middlewareRef));
      return composeRequestChain<unknown, unknown>(
        middlewares,
        (p) => Promise.resolve(rawHandler(p)),
        'incoming',
        method,
        params,
      );
    });

  /**
   * Register an incoming notification handler that flows through the middleware
   * chain. Synchronous per D2. Late-bound middlewareRef per D1.
   *
   * Not currently wired to a public method or CoreHandle — available for future
   * incoming notification handlers (e.g. typed `apex/*` surface in 3.1).
   */
  const _registerIncomingNotification = (
    method: string,
    rawHandler: (params: unknown) => void,
  ): Disposable =>
    connection.onNotification(method, (params: unknown) => {
      const middlewares = Effect.runSyncWith(context)(Ref.get(middlewareRef));
      composeNotificationChain<unknown>(
        middlewares,
        (p) => rawHandler(p),
        'incoming',
        method,
        params,
      );
    });

  // --- Guarded send helpers for the typed surface ---
  // These wrap the raw chain closures with the same disposed-check that
  // `request()` / `notify()` use, so typed senders fail fast after dispose.
  const guardedSendRequest = <R>(
    method: string,
    params?: unknown,
  ): Promise<R> => {
    if (Effect.runSyncWith(context)(Ref.get(disposedRef))) {
      return Promise.reject(new ApexClientDisposedError('request'));
    }
    return sendRequestThroughChain<R>(method, params);
  };

  const guardedSendNotification = (method: string, params?: unknown): void => {
    if (Effect.runSyncWith(context)(Ref.get(disposedRef))) {
      throw new ApexClientDisposedError('notify');
    }
    sendNotificationThroughChain(method, params);
  };

  // Create the typed apex/* method surface. This registers the default
  // findMissingArtifact responder ({ notFound: true }) and exposes typed
  // senders + on* handler registrations. Replaces the inline registration.
  const apexSurface = createApexMethodSurface({
    sendRequest: guardedSendRequest,
    sendNotification: guardedSendNotification,
    registerIncomingRequest,
    registerIncomingNotification: _registerIncomingNotification,
    cleanupRef,
    disposedRef,
    context,
  });

  // Register handler/middleware cleanup LAST so LIFO runs it FIRST (before the
  // transport is torn down).
  yield* Effect.addFinalizer(() =>
    Effect.gen(function* () {
      yield* logMiddlewareEvent('dispose', 'outgoing');
      const cleanups = yield* Ref.get(cleanupRef);
      // Dispose in reverse registration order for symmetry with LIFO teardown.
      for (const d of [...cleanups].reverse()) {
        d.dispose();
      }
    }),
  );

  // Guard that fast-fails a lifecycle call once the core has been disposed (the
  // transport is gone, so we must not run the handshake against a dead
  // connection — see use-after-dispose).
  const ensureNotDisposed = (operation: string) =>
    Effect.gen(function* () {
      const disposed = yield* Ref.get(disposedRef);
      if (disposed) {
        return yield* Effect.fail(new ApexClientDisposedError(operation));
      }
    });

  // Idempotent initialize. Memoizes the SUCCESS only — a transient failure does
  // NOT poison the instance, so a later call re-attempts the handshake (unlike
  // `Effect.cached`, which memoizes failures too). A mutex serializes
  // first-time computation so concurrent first calls observe first-wins
  // semantics: the winner's args are captured inside the critical section and
  // later callers see the memoized result.
  const initResultRef = yield* Ref.make<Option.Option<InitializeResult>>(
    Option.none(),
  );
  const initFailureRef = yield* Ref.make<Option.Option<Error>>(Option.none());
  const featureStatesRef = yield* Ref.make<ApexServerFeatureStates | undefined>(
    undefined,
  );
  const semanticTokensProviderRef =
    yield* Ref.make<SemanticTokensProviderState>({
      provider: undefined,
      revision: 0,
    });
  const initMutex = yield* Semaphore.make(1);

  const runInitialize = (
    settings: ApexLanguageServerSettings,
    params?: ApexClientInitializeParams,
  ) =>
    initMutex
      .withPermits(1)(
        Effect.gen(function* () {
          // First writer inside the critical section wins; if a prior call
          // already succeeded, return its result without re-sending.
          const existing = yield* Ref.get(initResultRef);
          if (Option.isSome(existing)) {
            return existing.value;
          }
          const initializationFailure = yield* Ref.get(initFailureRef);
          if (Option.isSome(initializationFailure)) {
            return yield* Effect.fail(initializationFailure.value);
          }
          // Determine mode from settings for capability advertisement.
          const mode = settings.apex.environment.serverMode ?? 'production';
          const modeCapabilities = getClientCapabilitiesForMode(mode);
          const experimentalCaps = modeCapabilities.experimental ?? {};
          const textDocumentCaps = modeCapabilities.textDocument ?? {};

          const initParams: InitializeParams = {
            processId:
              typeof process !== 'undefined' && process.pid
                ? process.pid
                : null,
            rootUri: null,
            ...params,
            capabilities: {
              ...params?.capabilities,
              textDocument: {
                ...params?.capabilities?.textDocument,
                ...textDocumentCaps,
                semanticTokens:
                  params?.capabilities?.textDocument?.semanticTokens ??
                  textDocumentCaps.semanticTokens,
              },
              experimental: {
                ...params?.capabilities?.experimental,
                ...experimentalCaps,
              },
            },
            initializationOptions: settings,
          };
          // Strict LSP order: the `initialized` notification is sent ONLY after
          // the `initialize` response resolves — never fire-and-forget/parallel.
          const result = yield* Effect.promise(() =>
            connection.sendRequest<InitializeResult>('initialize', initParams),
          );
          let semanticTokensProvider: SemanticTokensOptions | undefined;
          let semanticTokensProviderError: Error | undefined;
          try {
            semanticTokensProvider = getSemanticTokensProvider(result);
          } catch (error) {
            semanticTokensProviderError = error as Error;
          }
          if (semanticTokensProviderError !== undefined) {
            yield* Ref.set(
              initFailureRef,
              Option.some(semanticTokensProviderError),
            );
          }
          yield* Effect.promise(async () => {
            await connection.sendNotification('initialized', {});
          });
          if (semanticTokensProviderError !== undefined) {
            return yield* Effect.fail(semanticTokensProviderError);
          }
          // Record success only — failures above never reach here, so they are
          // not memoized and a later call can retry.
          yield* Ref.set(initResultRef, Option.some(result));
          const featureStates = (
            result.capabilities.experimental as
              | {
                  featureStateProvider?: ApexServerFeatureStates;
                }
              | undefined
          )?.featureStateProvider;
          yield* Ref.set(featureStatesRef, featureStates);
          yield* Ref.set(
            semanticTokensProviderRef,
            nextSemanticTokensProviderState(
              yield* Ref.get(semanticTokensProviderRef),
              semanticTokensProvider,
            ),
          );
          return result;
        }),
      )
      .pipe(Effect.withSpan('ApexClientCore.initialize'));

  const initialize = (
    settings: ApexLanguageServerSettings,
    params?: ApexClientInitializeParams,
  ): Promise<InitializeResult> =>
    Effect.runPromiseWith(context)(
      ensureNotDisposed('initialize').pipe(
        Effect.andThen(runInitialize(settings, params)),
      ),
    );

  const getFeatureState = (feature: string): ApexServerFeatureState =>
    getServerFeatureState(
      Effect.runSyncWith(context)(Ref.get(featureStatesRef)),
      feature,
    );

  const setFeatureStatesFromInitializeResult = (
    result: InitializeResult | undefined,
  ): void => {
    const semanticTokensProvider = getSemanticTokensProvider(result);
    const featureStates = (
      result?.capabilities.experimental as
        | {
            featureStateProvider?: ApexServerFeatureStates;
          }
        | undefined
    )?.featureStateProvider;
    Effect.runSyncWith(context)(Ref.set(featureStatesRef, featureStates));
    Effect.runSyncWith(context)(
      Ref.update(semanticTokensProviderRef, (state) =>
        nextSemanticTokensProviderState(state, semanticTokensProvider),
      ),
    );
  };

  const getNegotiatedSemanticTokensProvider = (): SemanticTokensProviderState =>
    Effect.runSyncWith(context)(Ref.get(semanticTokensProviderRef));

  // Idempotent shutdown: shutdown request then exit notification, sequentially.
  // Memoizes success only (same rationale as initialize) and serializes via a
  // mutex.
  const shutdownDoneRef = yield* Ref.make(false);
  const shutdownMutex = yield* Semaphore.make(1);

  const runShutdown = shutdownMutex
    .withPermits(1)(
      Effect.gen(function* () {
        if (yield* Ref.get(shutdownDoneRef)) {
          return;
        }
        yield* Effect.promise(() => connection.sendRequest<void>('shutdown'));
        yield* Effect.promise(async () => {
          await connection.sendNotification('exit');
        });
        yield* Ref.set(shutdownDoneRef, true);
      }),
    )
    .pipe(Effect.withSpan('ApexClientCore.shutdown'));

  const shutdown = (): Promise<void> =>
    Effect.runPromiseWith(context)(
      ensureNotDisposed('shutdown').pipe(Effect.andThen(runShutdown)),
    );

  const use = (mw: ApexClientMiddleware): Disposable => {
    if (Effect.runSyncWith(context)(Ref.get(disposedRef))) {
      throw new ApexClientDisposedError('register middleware');
    }
    Effect.runSyncWith(context)(Ref.update(middlewareRef, (ms) => [...ms, mw]));
    return {
      dispose: () => {
        Effect.runSyncWith(context)(
          Ref.update(middlewareRef, (ms) => ms.filter((m) => m !== mw)),
        );
      },
    };
  };

  /**
   * Generic request escape hatch: sends method+params through the outgoing
   * middleware chain. Guards against use-after-dispose.
   */
  const request = <R>(method: string, params?: unknown): Promise<R> => {
    if (Effect.runSyncWith(context)(Ref.get(disposedRef))) {
      return Promise.reject(new ApexClientDisposedError('request'));
    }
    return sendRequestThroughChain<R>(method, params);
  };

  /**
   * Generic notification pass-through: sends method+params through the outgoing
   * middleware chain (synchronous per D2). Guards against use-after-dispose.
   */
  const notify = (method: string, params?: unknown): void => {
    if (Effect.runSyncWith(context)(Ref.get(disposedRef))) {
      throw new ApexClientDisposedError('notify');
    }
    sendNotificationThroughChain(method, params);
  };

  /**
   * Send `$/ping` health check request. Returns a promise that resolves with
   * server status. This is a functional liveness probe that verifies the server
   * process is responsive. Guards against use-after-dispose.
   */
  const ping = (): Promise<PingResponse> => {
    if (Effect.runSyncWith(context)(Ref.get(disposedRef))) {
      return Promise.reject(new ApexClientDisposedError('ping'));
    }
    return sendRequestThroughChain<PingResponse>('$/ping', undefined);
  };

  const getLineBreakpointInfo = (uri: string): Promise<LineBreakpointInfo[]> =>
    guardedSendRequest<LineBreakpointInfo[]>('workspace/executeCommand', {
      command: APEX_DEBUGGER_COMMANDS.lineBreakpoints,
      arguments: [uri],
    });

  const getExceptionBreakpointInfo = (
    uri: string,
  ): Promise<ExceptionBreakpointInfo[]> =>
    guardedSendRequest<ExceptionBreakpointInfo[]>('workspace/executeCommand', {
      command: APEX_DEBUGGER_COMMANDS.exceptionBreakpoints,
      arguments: [uri],
    });

  const evictUriScheme = (scheme: EvictableUriScheme): Promise<void> =>
    guardedSendRequest<void>('workspace/executeCommand', {
      command: APEX_LANGUAGE_SERVER_COMMANDS.evictUriScheme,
      arguments: [scheme],
    });

  // `Ref.get` is synchronous, so the disposed state can be read at the boundary
  // with `Effect.runSyncWith` — `isDisposed()` stays a plain `boolean` (matching
  // the shared `ClientInterface` contract) while the state still lives in a Ref.
  const isDisposed = (): boolean =>
    Effect.runSyncWith(context)(Ref.get(disposedRef));

  return {
    initialize,
    shutdown,
    use,
    request,
    notify,
    ping,
    getFeatureState,
    setFeatureStatesFromInitializeResult,
    getNegotiatedSemanticTokensProvider,
    getLineBreakpointInfo,
    getExceptionBreakpointInfo,
    evictUriScheme,
    isDisposed,
    disposedRef,
    apexSurface,
  };
});

/**
 * The transport-agnostic Apex LSP client core.
 *
 * `ApexClientCore` is a thin imperative shell over an Effect service body. It
 * holds a single immutable handle (closures + the construction `Scope`); all
 * lifecycle state (`disposed`, registered middleware, cleanup) lives in `Ref`s
 * and the `Scope` inside the Effect — never as mutable class fields. Public
 * methods return `Promise`/plain types and run the inner Effect at the boundary
 * (providing the logger Layer); no exported signature references an Effect type.
 *
 * Concern 1 (lifecycle): `initialize` sends LSP `initialize` then `initialized`
 * (strictly sequential; idempotent on success, with the first concurrent
 * caller's args winning), `shutdown` sends `shutdown` then `exit` (idempotent
 * on success), and `dispose` closes the construction scope (finalizers run
 * LIFO: handler/middleware cleanup first, transport teardown last). After
 * `dispose`, lifecycle calls fast-fail with {@link ApexClientDisposedError}.
 *
 * Adapter delegation (4.1): when the embedded host lets `vscode-languageclient`
 * own the `initialize`/`shutdown` handshake, the adapter delegates lifecycle to
 * it instead of re-sending — wiring lands in 4.1.
 */
export class ApexClientCore implements ApexStandardLspClient {
  private readonly handle: CoreHandle;
  private readonly closeScope: () => Promise<void>;

  private constructor(handle: CoreHandle, closeScope: () => Promise<void>) {
    this.handle = handle;
    this.closeScope = closeScope;
  }

  /**
   * Construct a core over the given connection. Default handlers (logging
   * middleware + `findMissingArtifact` responder) are registered during
   * construction, before any message flows.
   *
   * Precondition (load-bearing): the passed `connection` MUST NOT be
   * started/listening yet. Handlers are registered here so they are in place
   * before `initialize()` runs and before the server can send
   * `apex/findMissingArtifact`. Adapter responsibility (2.3/4.1): create
   * connection → build the core (handlers register) → THEN start the connection.
   * This mirrors `language-server.ts`, which registers handlers before
   * `client.start()`. If an adapter passes a live connection, registration
   * races the initialize handshake.
   */
  static async create(
    connection: RpcConnection,
    options: ApexClientCoreOptions = {},
  ): Promise<ApexClientCore> {
    // Enforce precondition: connection must not be listening yet.
    if (connection.isListening?.() === true) {
      throw new Error(
        'ApexClientCore.create: connection is already listening. ' +
          'Handlers must be registered before traffic flows. ' +
          'Pass a not-yet-started connection and call listen() after core creation.',
      );
    }

    const scope = await Effect.runPromise(Scope.make());
    const built = await Effect.runPromise(
      makeCore(connection, options).pipe(
        Effect.provideService(Scope.Scope, scope),
        Effect.provide(EffectLspLoggerLive),
      ),
    );

    const closeScope = (): Promise<void> =>
      Effect.runPromise(
        Effect.gen(function* () {
          const already = yield* Ref.get(built.disposedRef);
          if (already) return;
          yield* Ref.set(built.disposedRef, true);
          yield* Scope.close(scope, Exit.void);
        }).pipe(Effect.provide(EffectLspLoggerLive)),
      );

    const handle: CoreHandle = {
      initialize: built.initialize,
      shutdown: built.shutdown,
      use: built.use,
      request: built.request,
      notify: built.notify,
      ping: built.ping,
      isDisposed: built.isDisposed,
      dispose: closeScope,
      getFeatureState: built.getFeatureState,
      setFeatureStatesFromInitializeResult:
        built.setFeatureStatesFromInitializeResult,
      getSemanticTokensProvider: built.getNegotiatedSemanticTokensProvider,
      getLineBreakpointInfo: built.getLineBreakpointInfo,
      getExceptionBreakpointInfo: built.getExceptionBreakpointInfo,
      evictUriScheme: built.evictUriScheme,
      // Typed apex/* senders
      sendWorkspaceBatch: built.apexSurface.sendWorkspaceBatch,
      processWorkspaceBatches: built.apexSurface.processWorkspaceBatches,
      workspaceLoadComplete: built.apexSurface.workspaceLoadComplete,
      workspaceLoadFailed: built.apexSurface.workspaceLoadFailed,
      queueState: built.apexSurface.queueState,
      // Typed apex/* handler registrations
      onFindMissingArtifact: built.apexSurface.onFindMissingArtifact,
      onRequestWorkspaceLoad: built.apexSurface.onRequestWorkspaceLoad,
      onWorkspaceIngestionComplete:
        built.apexSurface.onWorkspaceIngestionComplete,
      onDocumentSemanticState: built.apexSurface.onDocumentSemanticState,
      onQueueStateChanged: built.apexSurface.onQueueStateChanged,
    };
    return new ApexClientCore(handle, closeScope);
  }

  /**
   * Send LSP `initialize` (with `initializationOptions = settings`, default
   * {@link DEFAULT_APEX_SETTINGS}) and, only after its result resolves,
   * `initialized`. The `initializationOptions` field is always sourced from
   * `settings`, so it is not accepted on `params` (see {@link
   * ApexClientInitializeParams}).
   *
   * Idempotent on success: repeated calls return the memoized result and do not
   * re-send. A failed handshake is NOT memoized — a later call re-attempts.
   * Concurrent first-time calls are serialized; the first caller's args win.
   * Rejects with {@link ApexClientDisposedError} if called after `dispose()`.
   */
  initialize(
    settings: ApexLanguageServerSettings = DEFAULT_APEX_SETTINGS,
    params?: ApexClientInitializeParams,
  ): Promise<InitializeResult> {
    return this.handle.initialize(settings, params);
  }

  /**
   * Return server-declared support and current enabled state for `feature`.
   * Unknown names and calls before initialize return `{ supported: false,
   * enabled: false }`.
   */
  getFeatureState(feature: string): ApexServerFeatureState {
    return this.handle.getFeatureState(feature);
  }

  /**
   * Record feature states from an initialization handshake owned by an embedded
   * host such as `vscode-languageclient`, without sending another handshake.
   */
  setFeatureStatesFromInitializeResult(
    result: InitializeResult | undefined,
  ): void {
    this.handle.setFeatureStatesFromInitializeResult(result);
  }

  /**
   * Send LSP `shutdown` then `exit`, sequentially. Idempotent on success.
   * Rejects with {@link ApexClientDisposedError} if called after `dispose()`.
   */
  shutdown(): Promise<void> {
    return this.handle.shutdown();
  }

  /**
   * Register a middleware over the defaults; the returned `Disposable` removes
   * it from the registered set.
   */
  use(mw: ApexClientMiddleware): Disposable {
    return this.handle.use(mw);
  }

  /**
   * Generic request escape hatch: sends `method` + `params` through the
   * registered middleware chain to `connection.sendRequest`. Rejects with
   * {@link ApexClientDisposedError} if called after `dispose()`.
   */
  request<R>(method: string, params?: unknown): Promise<R> {
    return this.handle.request<R>(method, params);
  }

  /**
   * Generic notification pass-through: sends `method` + `params` through the
   * registered middleware chain (synchronous per D2). Throws
   * {@link ApexClientDisposedError} if called after `dispose()`.
   */
  notify(method: string, params?: unknown): void {
    this.handle.notify(method, params);
  }

  /**
   * Send `$/ping` health check request to verify server responsiveness.
   * Returns a promise that resolves with server status information.
   * Rejects with {@link ApexClientDisposedError} if called after `dispose()`.
   */
  ping(): Promise<PingResponse> {
    return this.handle.ping();
  }

  /** Get valid debugger breakpoint metadata for one canonical Apex document URI. */
  getLineBreakpointInfo(uri: string): Promise<LineBreakpointInfo[]> {
    return this.handle.getLineBreakpointInfo(uri);
  }

  /** Get debugger exception metadata for one canonical Apex document URI. */
  getExceptionBreakpointInfo(uri: string): Promise<ExceptionBreakpointInfo[]> {
    return this.handle.getExceptionBreakpointInfo(uri);
  }

  /** Evict language-server state derived from a registered URI scheme. */
  evictUriScheme(scheme: EvictableUriScheme): Promise<void> {
    return this.handle.evictUriScheme(scheme);
  }

  /**
   * Send `textDocument/hover` through the middleware chain.
   */
  hover(params: HoverParams): Promise<Hover | null> {
    return this.request<Hover | null>('textDocument/hover', params);
  }

  /**
   * Send `textDocument/completion` through the middleware chain.
   */
  completion(
    params: CompletionParams,
  ): Promise<CompletionList | CompletionItem[] | null> {
    return this.request<CompletionList | CompletionItem[] | null>(
      'textDocument/completion',
      params,
    );
  }

  /**
   * Send `textDocument/definition` through the middleware chain.
   */
  definition(
    params: DefinitionParams,
  ): Promise<Definition | LocationLink[] | null> {
    return this.request<Definition | LocationLink[] | null>(
      'textDocument/definition',
      params,
    );
  }

  /**
   * Send `textDocument/documentSymbol` through the middleware chain.
   */
  documentSymbol(
    params: DocumentSymbolParams,
  ): Promise<DocumentSymbol[] | SymbolInformation[] | null> {
    return this.request<DocumentSymbol[] | SymbolInformation[] | null>(
      'textDocument/documentSymbol',
      params,
    );
  }

  /** Request and decode full-document semantic tokens using the negotiated legend. */
  async semanticTokens(
    params: SemanticTokensParams,
  ): Promise<readonly DecodedSemanticToken[] | undefined> {
    const providerState = this.handle.getSemanticTokensProvider();
    const provider = providerState.provider;
    if (
      provider === undefined ||
      provider.full === undefined ||
      provider.full === false
    ) {
      if (this.isDisposed()) {
        throw new ApexClientDisposedError('request semantic tokens');
      }
      return undefined;
    }
    const { partialResultToken: _partialResultToken, ...fullParams } = params;
    const response = await this.request<SemanticTokens | null>(
      'textDocument/semanticTokens/full',
      fullParams,
    );
    if (
      this.handle.getSemanticTokensProvider().revision !==
      providerState.revision
    ) {
      return undefined;
    }
    return response === null
      ? undefined
      : decodeSemanticTokens(response, provider.legend);
  }

  // --- Typed apex/* senders (9 clientToServer) ---

  /**
   * Send `apex/sendWorkspaceBatch` through the middleware chain.
   */
  sendWorkspaceBatch(
    params: SendWorkspaceBatchParams,
  ): Promise<SendWorkspaceBatchResult> {
    return this.handle.sendWorkspaceBatch(params);
  }

  /**
   * Send `apex/processWorkspaceBatches` through the middleware chain.
   */
  processWorkspaceBatches(
    params: ProcessWorkspaceBatchesParams,
  ): Promise<ProcessWorkspaceBatchesResult> {
    return this.handle.processWorkspaceBatches(params);
  }

  /**
   * Send `apex/workspaceLoadComplete` notification through the middleware chain.
   */
  workspaceLoadComplete(params: WorkspaceLoadCompleteParams): void {
    this.handle.workspaceLoadComplete(params);
  }

  /**
   * Send `apex/workspaceLoadFailed` notification through the middleware chain.
   */
  workspaceLoadFailed(params: WorkspaceLoadFailedParams): void {
    this.handle.workspaceLoadFailed(params);
  }

  /**
   * Send `apex/queueState` through the middleware chain.
   */
  queueState(params: QueueStateParams): Promise<QueueStateResult> {
    return this.handle.queueState(params);
  }

  // --- Typed apex/* handler registrations (4 serverToClient) ---

  /**
   * Register a handler for the `apex/findMissingArtifact` server request.
   * Returns a Disposable that, when disposed, reverts to the default
   * `{ notFound: true }` fallback handler.
   */
  onFindMissingArtifact(
    handler: (
      params: FindMissingArtifactParams,
    ) => FindMissingArtifactResult | Promise<FindMissingArtifactResult>,
  ): Disposable {
    return this.handle.onFindMissingArtifact(handler);
  }

  /**
   * Register a handler for the `apex/requestWorkspaceLoad` notification.
   * Returns a Disposable that removes the handler.
   */
  onRequestWorkspaceLoad(
    handler: (params: RequestWorkspaceLoadParams) => void,
  ): Disposable {
    return this.handle.onRequestWorkspaceLoad(handler);
  }

  /**
   * Register a handler for the `apex/workspaceIngestionComplete` notification.
   * Returns a Disposable that removes the handler.
   */
  onWorkspaceIngestionComplete(
    handler: (params: WorkspaceIngestionCompleteParams) => void,
  ): Disposable {
    return this.handle.onWorkspaceIngestionComplete(handler);
  }

  /** Register a handler for `apex/documentSemanticState` notifications. */
  onDocumentSemanticState(
    handler: (params: DocumentSemanticStateParams) => void,
  ): Disposable {
    return this.handle.onDocumentSemanticState(handler);
  }

  /**
   * Register a handler for the `apex/queueStateChanged` notification.
   * Returns a Disposable that removes the handler.
   */
  onQueueStateChanged(
    handler: (params: QueueStateChangedParams) => void,
  ): Disposable {
    return this.handle.onQueueStateChanged(handler);
  }

  /**
   * Whether the core has been disposed.
   */
  isDisposed(): boolean {
    return this.handle.isDisposed();
  }

  /**
   * Tear down: close the construction scope so finalizers run LIFO
   * (handler/middleware cleanup first, transport teardown last). Idempotent.
   */
  dispose(): Promise<void> {
    return this.closeScope();
  }
}
