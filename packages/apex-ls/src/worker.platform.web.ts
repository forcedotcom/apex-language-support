/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

/**
 * Browser worker entry point — mirror of worker.platform.ts.
 *
 * Bootstrapped via a WorkerPortsInit message on `self` (posted by the
 * coordinator before Effect starts). Two MessagePorts are received:
 *   effectPort — Effect protocol channel (BrowserWorkerRunner.layerMessagePort)
 *   assistPort — side-channel for logs and assistance RPC
 * Effect never touches `self`, so no message-collision risk.
 * Polyfills match webWorkerServer.ts (process, Buffer, global).
 *
 * Platform-neutral request/handler logic lives in worker.platform.shared.ts,
 * imported below with an explicit .ts extension (required for tsx-in-worker
 * resolution in integration tests). esbuild bundles it independently into
 * this entry, so the two esbuild outputs (Node CJS / Web IIFE) remain
 * fully self-contained with no cross-entry resolution at runtime.
 */

// Polyfills — must execute before any library code
import process from 'process';
import { Buffer } from 'buffer';

(globalThis as any).process = process;
(globalThis as any).Buffer = Buffer;
(globalThis as any).global = globalThis;

import * as BrowserWorker from '@effect/platform-browser/BrowserWorker';
import * as BrowserWorkerRunner from '@effect/platform-browser/BrowserWorkerRunner';
import * as RpcClient from 'effect/rpc/RpcClient';
import * as RpcServer from 'effect/rpc/RpcServer';
import * as RpcWorker from 'effect/rpc/RpcWorker';
import { Effect, Layer, Logger, LogLevel, References, Schema } from 'effect';
import {
  InitializeCompilationWorker,
  WorkerInit,
  isAssistanceResponse,
  type WorkerLogMessage,
  type WorkerLogLevel,
} from '@salesforce/apex-lsp-shared';
import { getActiveWorkerTraceContext } from '@salesforce/apex-lsp-shared/observability/workerTracing.browser';

import {
  initializeResourceLoaderWorker,
  initializeWorker,
  setAssistanceTransport,
  setAssignedRole,
  setWorkerId,
  setResourceLoaderLayerFactory,
  setWarmRemoteStdlibNamespaceCache,
  currentWorkerLogLevel,
  // @ts-ignore - .ts extension required for tsx-in-worker resolution in integration tests
} from './worker.platform.shared.ts';
import { ResourceLoaderWorkerRpcHandlers } from './resourceLoaderWorkerRpc';
import {
  DataOwnerWorkerRpcGroup,
  RequestPoolWorkerRpcGroup,
  ResourceLoaderWorkerRpcGroup,
} from './workerRpcContract';
import { DataOwnerWorkerRpcHandlers } from './dataOwnerWorkerRpc';
import { RequestPoolWorkerRpcHandlers } from './requestPoolWorkerRpc';
import {
  CompilationWorkerPool,
  fromCompilationWorkerRpcClient,
  unavailableCompilationWorkerPool,
  withCompilationWorkerStartupTimeout,
} from './compiler/CompilationWorkerPool';
import {
  CompilationWorkerRpcGroup,
  makeCompilationWorkerRpcHandlers,
} from './compiler/CompilationWorkerRpc';

// ---------------------------------------------------------------------------
// Worker ID (no process.pid in browser)
// ---------------------------------------------------------------------------

let workerIdCounter = 0;
const workerId = `worker-web-${Date.now()}-${++workerIdCounter}`;

// ---------------------------------------------------------------------------
// Worker→coordinator assistance proxy (browser variant)
//
// Uses a dedicated MessagePort (port2Assist) received via WorkerPortsInit.
// All assistance requests and responses travel on this side-channel port,
// keeping the Effect protocol channel (port2Effect) clean.
// ---------------------------------------------------------------------------

let assistPort: MessagePort | null = null;

const pendingAssistanceCallbacks = new Map<
  string,
  { resolve: (value: unknown) => void; reject: (error: Error) => void }
>();
let assistanceListenerAttached = false;
let assistanceIdCounter = 0;

function ensureAssistanceListener(): void {
  if (assistanceListenerAttached || !assistPort) return;
  assistanceListenerAttached = true;

  assistPort.addEventListener('message', (event: MessageEvent) => {
    const data = event.data;
    if (!isAssistanceResponse(data)) return;

    const pending = pendingAssistanceCallbacks.get(data.correlationId);
    if (!pending) return;
    pendingAssistanceCallbacks.delete(data.correlationId);

    if (data.error) {
      pending.reject(new Error(data.error));
    } else {
      pending.resolve(data.result);
    }
  });
  // assistPort.start() already called in the WorkerPortsInit bootstrap below
}

class AssistanceError {
  readonly _tag = 'AssistanceError' as const;
  readonly message: string;
  constructor(message: string) {
    this.message = message;
  }
}

export function requestCoordinatorAssistance(
  method: string,
  params: unknown,
  blocking: boolean,
): Effect.Effect<unknown, AssistanceError> {
  // Capture synchronously while the caller's Effect span is still active.
  // The Promise adapter below starts a separate Effect runtime.
  const traceContext = getActiveWorkerTraceContext();

  return Effect.gen(function* () {
    ensureAssistanceListener();

    // Include workerId: the counter + Date.now() are per-worker, so two
    // different workers issuing their Nth assist in the same millisecond would
    // otherwise collide on the same correlationId and the coordinator mediator
    // would dedup them as one call (dropping one worker's request). workerId is
    // globally unique, so this makes correlationIds unique across all workers.
    const correlationId = `assist-${workerId}-${++assistanceIdCounter}-${Date.now()}`;

    return yield* Effect.callback<unknown, AssistanceError>((resume) => {
      pendingAssistanceCallbacks.set(correlationId, {
        resolve: (value) => resume(Effect.succeed(value)),
        reject: (error) =>
          resume(Effect.fail(new AssistanceError(error.message))),
      });

      assistPort!.postMessage({
        _tag: 'WorkerAssistanceRequest',
        correlationId,
        method,
        params,
        blocking,
        ...(traceContext ? { traceContext } : {}),
      });
    });
  });
}

export function requestCoordinatorAssistancePromise(
  method: string,
  params: unknown,
  blocking: boolean,
): Promise<unknown> {
  return Effect.runPromise(
    requestCoordinatorAssistance(method, params, blocking),
  );
}

// ---------------------------------------------------------------------------
// Remote stdlib provider (browser variant — same as node, uses IPC)
// ---------------------------------------------------------------------------

let remoteStdlibNamespaceMap: Map<string, Set<string>> | null = null;

async function warmRemoteStdlibNamespaceCache(): Promise<void> {
  try {
    const raw = (await requestCoordinatorAssistancePromise(
      'resourceLoader:getStandardNamespaces',
      {},
      true,
    )) as Record<string, string[]> | null;
    if (!raw || typeof raw !== 'object') return;
    if (!remoteStdlibNamespaceMap) {
      remoteStdlibNamespaceMap = new Map();
    }
    for (const [ns, classes] of Object.entries(raw)) {
      remoteStdlibNamespaceMap.set(
        ns.toLowerCase(),
        new Set(classes.map((c) => c.toLowerCase())),
      );
    }
  } catch {
    // Best-effort; stdlib warmup failures are non-fatal.
  }
}

async function makeResourceLoaderRemoteLayer() {
  const { ResourceLoaderService } =
    await import('@salesforce/apex-lsp-parser-ast');
  const L = await import('effect/Layer');

  // Load FQN index from embedded artifact for local stdlib class resolution
  let fqnIndex: Map<string, string> | null = null;
  try {
    const { getEmbeddedFqnIndexDataUrl, loadFqnIndexFromGzip } =
      await import('@salesforce/apex-lsp-parser-ast');
    const dataUrl = getEmbeddedFqnIndexDataUrl();
    if (dataUrl) {
      const base64 = dataUrl.split(',')[1];
      const buffer = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      fqnIndex = loadFqnIndexFromGzip(buffer);
    }
  } catch {
    // Expected in unbundled/dev builds; fall through to IPC
  }

  const impl = {
    isStdApexNamespace(ns: string): boolean {
      if (!remoteStdlibNamespaceMap) return false;
      return remoteStdlibNamespaceMap.has(ns.toLowerCase());
    },
    hasClass(className: string): boolean {
      if (!remoteStdlibNamespaceMap) return false;
      for (const classes of remoteStdlibNamespaceMap.values()) {
        if (classes.has(className.toLowerCase())) return true;
      }
      return false;
    },
    findNamespaceForClass(className: string): Set<string> {
      const result = new Set<string>();
      if (!remoteStdlibNamespaceMap) return result;
      const lower = className.toLowerCase();
      for (const [ns, classes] of remoteStdlibNamespaceMap) {
        if (classes.has(lower)) result.add(ns);
      }
      return result;
    },
    getStandardNamespaces(): Map<string, string[]> {
      if (!remoteStdlibNamespaceMap) return new Map();
      const result = new Map<string, string[]>();
      for (const [ns, classes] of remoteStdlibNamespaceMap) {
        result.set(ns, [...classes]);
      }
      return result;
    },
    async resolveClassFqn(className: string): Promise<string | null> {
      // Local resolution from embedded FQN index (zero IPC)
      if (fqnIndex) {
        const normalizedInput = className.replace(/\.cls$/i, '');
        const pathParts = normalizedInput.split(/[/.\\]/).filter(Boolean);

        // Qualified input (namespace.class): try qualified key only
        if (pathParts.length >= 2) {
          const qualifiedKey = pathParts.join('.').toLowerCase();
          const fqn = fqnIndex.get(qualifiedKey);
          // If user specified a namespace explicitly, respect it — don't fall
          // through to unqualified. Return fqn or null (miss = wrong namespace).
          if (fqn) return fqn;
          // Miss: the specified namespace doesn't have this class (or non-stdlib)
          // Fall through to IPC for non-stdlib user types or edge cases
        } else {
          // Unqualified input: try unqualified key
          const unqualifiedKey = pathParts[0].toLowerCase();
          const fqn = fqnIndex.get(unqualifiedKey);
          if (fqn) return fqn;
          // Miss: unknown class, fall through to IPC
        }
      }

      // Fallback: IPC to resourceLoader worker (unbundled/dev, or unknown class)
      try {
        return (await requestCoordinatorAssistancePromise(
          'resourceLoader:resolveClass',
          { name: className },
          true,
        )) as string | null;
      } catch {
        return null;
      }
    },
    async getSymbolTable(
      classPath: string,
    ): Promise<import('@salesforce/apex-lsp-parser-ast').SymbolTable | null> {
      try {
        const raw = await requestCoordinatorAssistancePromise(
          'resourceLoader:getSymbolTable',
          { classPath },
          true,
        );
        if (!raw || typeof raw !== 'object') return null;
        const { SymbolTable: ST } =
          await import('@salesforce/apex-lsp-parser-ast');
        return ST.fromJSON(raw);
      } catch {
        return null;
      }
    },
    async getFile(path: string): Promise<string | undefined> {
      try {
        return (await requestCoordinatorAssistancePromise(
          'resourceLoader:getFile',
          { path },
          true,
        )) as string | undefined;
      } catch {
        return undefined;
      }
    },
  };

  return L.succeed(ResourceLoaderService, impl);
}

setWorkerId(workerId);
setAssistanceTransport(requestCoordinatorAssistancePromise);
setResourceLoaderLayerFactory(makeResourceLoaderRemoteLayer);
setWarmRemoteStdlibNamespaceCache(warmRemoteStdlibNamespaceCache);

// ---------------------------------------------------------------------------
// Worker→coordinator log transport (browser variant)
//
// Posts WorkerLogMessage to the dedicated assistPort side-channel.
// Logs emitted before WorkerPortsInit arrives are buffered and flushed
// once the port is set in the bootstrap listener below.
// ---------------------------------------------------------------------------

const LOG_LEVEL_PRIORITY: Record<WorkerLogLevel, number> = {
  debug: 0,
  info: 1,
  warning: 2,
  error: 3,
};

function effectLogLevelToWire(level: LogLevel.LogLevel): WorkerLogLevel | null {
  if (LogLevel.isGreaterThanOrEqualTo(level, 'Error')) return 'error';
  if (LogLevel.isGreaterThanOrEqualTo(level, 'Warn')) return 'warning';
  if (LogLevel.isGreaterThanOrEqualTo(level, 'Info')) return 'info';
  if (LogLevel.isGreaterThanOrEqualTo(level, 'Debug')) return 'debug';
  return null;
}

// Buffer for log messages emitted before assistPort is set.
const preAssistBuffer: WorkerLogMessage[] = [];

const workerLogger = Logger.make(({ logLevel, message }) => {
  const wireLevel = effectLogLevelToWire(logLevel);
  if (!wireLevel) return;
  if (LOG_LEVEL_PRIORITY[wireLevel] < LOG_LEVEL_PRIORITY[currentWorkerLogLevel])
    return;

  const msg: WorkerLogMessage = {
    _tag: 'WorkerLogMessage',
    level: wireLevel,
    message: typeof message === 'string' ? message : String(message),
  };
  if (assistPort) {
    assistPort.postMessage(msg);
  } else {
    preAssistBuffer.push(msg);
  }
});

// The custom logger filters by `currentWorkerLogLevel`, so let every level
// reach it. Effect's default minimum level (Info) would drop debug messages.
const WorkerLoggerLayer = Layer.merge(
  Logger.layer([workerLogger]),
  Layer.succeed(References.MinimumLogLevel, 'Debug'),
);

// ---------------------------------------------------------------------------
// Bootstrap — Browser worker runner (deferred until WorkerPortsInit)
//
// The coordinator sends WorkerPortsInit on rawWorker.postMessage (i.e. self)
// with two transferred MessagePorts:
//   effectPort — Effect protocol channel (replaces self for BrowserWorkerRunner)
//   assistPort — side-channel for logs and assistance RPC
//
// Effect is launched with BrowserWorkerRunner.layerMessagePort(effectPort) so
// it never registers listeners on self, avoiding any message collision.
// ---------------------------------------------------------------------------

type WorkerPortsInit = {
  readonly _tag: 'WorkerPortsInit';
  readonly effectPort: MessagePort;
  readonly assistPort: MessagePort;
  readonly role?: string;
  readonly compilationPoolSize?: number;
  readonly compilationConcurrency?: number;
  readonly workerPlatformUrl?: string;
  readonly logLevel?: string;
  readonly symbolStateRecorderDetail?: 'off' | 'summary' | 'full';
};

class BrowserWorkerPlatformUrlMissing extends Schema.TaggedError<BrowserWorkerPlatformUrlMissing>()(
  'BrowserWorkerPlatformUrlMissing',
  { message: Schema.String },
) {}

function makeCompilationWorkerPoolLayer(data: WorkerPortsInit) {
  if (data.role !== 'dataOwner') {
    return Layer.succeed(
      CompilationWorkerPool,
      unavailableCompilationWorkerPool,
    );
  }
  if (!data.workerPlatformUrl) {
    return Layer.effect(
      CompilationWorkerPool,
      Effect.fail(
        new BrowserWorkerPlatformUrlMissing({
          message:
            'Browser data-owner startup requires the common worker bundle URL',
        }),
      ),
    );
  }

  const requestedPoolSize = Math.max(
    1,
    Math.floor(data.compilationPoolSize ?? 2),
  );
  const hardwareConcurrency = Math.max(
    1,
    Math.floor(globalThis.navigator?.hardwareConcurrency ?? requestedPoolSize),
  );
  const poolSize = Math.min(
    requestedPoolSize,
    Math.max(1, hardwareConcurrency - 2),
  );
  const concurrency = Math.max(1, Math.floor(data.compilationConcurrency ?? 1));
  const workerPlatformUrl = data.workerPlatformUrl;
  const W = globalThis.Worker;

  const spawnCompilerWorker = () => {
    const rawWorker = new W(workerPlatformUrl);
    const effectChannel = new MessageChannel();
    const assistChannel = new MessageChannel();
    assistChannel.port1.addEventListener('message', (event: MessageEvent) => {
      assistPort?.postMessage(event.data);
    });
    assistChannel.port1.start();
    rawWorker.postMessage(
      {
        _tag: 'WorkerPortsInit',
        effectPort: effectChannel.port2,
        assistPort: assistChannel.port2,
        role: 'compiler',
        logLevel: data.logLevel,
        symbolStateRecorderDetail: data.symbolStateRecorderDetail,
      },
      [effectChannel.port2, assistChannel.port2],
    );
    return effectChannel.port1;
  };

  return Layer.effect(
    CompilationWorkerPool,
    Effect.suspend(() => {
      let initializedWorkers = 0;
      return withCompilationWorkerStartupTimeout(
        Effect.gen(function* () {
          const protocol = yield* RpcClient.makeProtocolWorker({
            size: poolSize,
            concurrency,
          }).pipe(
            Effect.provide(
              RpcWorker.layerInitialMessage(
                InitializeCompilationWorker,
                Effect.succeed(
                  new InitializeCompilationWorker({
                    logLevel: data.logLevel,
                    symbolStateRecorderDetail: data.symbolStateRecorderDetail,
                  }),
                ),
              ),
            ),
          );
          const client = yield* RpcClient.make(CompilationWorkerRpcGroup).pipe(
            Effect.provideService(RpcClient.Protocol, protocol),
          );
          yield* Effect.forEach(
            Array.from({ length: poolSize }),
            () =>
              client
                .InitializeCompilationWorker({
                  logLevel: data.logLevel,
                  symbolStateRecorderDetail: data.symbolStateRecorderDetail,
                })
                .pipe(
                  Effect.tap(() =>
                    Effect.sync(() => {
                      initializedWorkers += 1;
                    }),
                  ),
                ),
            { concurrency: 'unbounded' },
          );
          return fromCompilationWorkerRpcClient(client, poolSize, concurrency);
        }),
        () => initializedWorkers,
        poolSize,
      ).pipe(Effect.provide(BrowserWorker.layer(spawnCompilerWorker)));
    }),
  );
}

// ---------------------------------------------------------------------------
// Re-export shared functions for testing
// ---------------------------------------------------------------------------

export {
  recompileCursorFileAtFullDetail,
  loadDependentsForReferences,
  resolveMissingNamesViaDataOwner,
  targetSymbolForCursor,
  declarationLocationForCursor,
  resolveOccurrencesForCursor,
  // @ts-ignore - .ts extension required for tsx-in-worker resolution in integration tests
} from './worker.platform.shared.ts';

self.addEventListener('message', (event: MessageEvent) => {
  const data = event.data as WorkerPortsInit | null;
  if (!data || data._tag !== 'WorkerPortsInit') return;

  const effectPort = data.effectPort as MessagePort;
  assistPort = data.assistPort as MessagePort;
  assistPort.start();
  if (data.role === 'compiler') {
    setAssignedRole('compiler');
  }

  // Flush any logs buffered before the port arrived
  for (const msg of preAssistBuffer) assistPort.postMessage(msg);
  preAssistBuffer.length = 0;

  const compilerWorkerProgram = Effect.gen(function* () {
    const init = yield* RpcWorker.initialMessage(InitializeCompilationWorker);
    const { handlers, layer } = makeCompilationWorkerRpcHandlers();
    yield* handlers.InitializeCompilationWorker(init);
    return yield* RpcServer.make(CompilationWorkerRpcGroup).pipe(
      Effect.provide(layer),
    );
  }).pipe(
    Effect.provide(RpcServer.layerProtocolWorkerRunner),
    Effect.provide(BrowserWorkerRunner.layerMessagePort(effectPort)),
    Effect.provide(
      Layer.succeed(CompilationWorkerPool, unavailableCompilationWorkerPool),
    ),
  );
  const resourceLoaderWorkerProgram = Effect.gen(function* () {
    const init = yield* RpcWorker.initialMessage(WorkerInit);
    yield* initializeResourceLoaderWorker(init);
    return yield* RpcServer.make(ResourceLoaderWorkerRpcGroup).pipe(
      Effect.provide(ResourceLoaderWorkerRpcHandlers),
    );
  }).pipe(
    Effect.provide(RpcServer.layerProtocolWorkerRunner),
    Effect.provide(BrowserWorkerRunner.layerMessagePort(effectPort)),
    Effect.provide(
      Layer.succeed(CompilationWorkerPool, unavailableCompilationWorkerPool),
    ),
  );
  const dataOwnerWorkerProgram = Effect.gen(function* () {
    const init = yield* RpcWorker.initialMessage(WorkerInit);
    yield* initializeWorker(init);
    return yield* RpcServer.make(DataOwnerWorkerRpcGroup).pipe(
      Effect.provide(DataOwnerWorkerRpcHandlers),
    );
  }).pipe(
    Effect.provide(RpcServer.layerProtocolWorkerRunner),
    Effect.provide(BrowserWorkerRunner.layerMessagePort(effectPort)),
    Effect.provide(makeCompilationWorkerPoolLayer(data)),
  );
  const requestPoolWorkerProgram = Effect.gen(function* () {
    const init = yield* RpcWorker.initialMessage(WorkerInit);
    yield* initializeWorker(init);
    return yield* RpcServer.make(RequestPoolWorkerRpcGroup).pipe(
      Effect.provide(RequestPoolWorkerRpcHandlers),
    );
  }).pipe(
    Effect.provide(RpcServer.layerProtocolWorkerRunner),
    Effect.provide(BrowserWorkerRunner.layerMessagePort(effectPort)),
    Effect.provide(
      Layer.succeed(CompilationWorkerPool, unavailableCompilationWorkerPool),
    ),
  );

  (data.role === 'compiler'
    ? compilerWorkerProgram
    : data.role === 'resourceLoader'
      ? resourceLoaderWorkerProgram
      : data.role === 'dataOwner'
        ? dataOwnerWorkerProgram
        : data.role === 'lspRequest'
          ? requestPoolWorkerProgram
          : requestPoolWorkerProgram
  ).pipe(Effect.provide(WorkerLoggerLayer), (program) =>
    Effect.runFork(program as Effect.Effect<never, never, never>),
  );
});
