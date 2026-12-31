/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

/**
 * Coordinator that spawns and manages internal worker threads.
 *
 * Step 3 — vertical slice: spawn one worker, ping, shut down.
 * Step 4 — pool topology: data-owner x1, enrichment pool xM,
 *          optional resource-loader x0-1.
 */

import * as Worker from 'effect/workers/Worker';
import { WorkerError } from 'effect/workers/WorkerError';
import * as RpcClient from 'effect/rpc/RpcClient';
import * as RpcWorker from 'effect/rpc/RpcWorker';
import { Duration, Effect, Layer, Match, Scope } from 'effect';
import {
  APEX_ORG_ARTIFACT_SCHEME,
  WorkerInit,
  PingWorker,
  WorkerRemoteStdlibWarmup,
  DataOwnerPreloadStandardNamespaces,
  QuerySymbolSubset,
  AwaitSymbolReadiness,
  UpdateSymbolSubset,
  InstallSObjectArtifacts,
  ResolveDepUris,
  ResolveDependentUris,
  CheckMemberConflicts,
  FindOccurrenceCandidates,
  FindReferenceOccurrences,
  ResolveMethodRenameFamily,
  WIRE_PROTOCOL_VERSION,
  WorkspaceBatchIngest,
  WorkspaceBatchCompileOnDataOwner,
  BeginWorkspaceLoadSession,
  DrainDeferredReferences,
  QueryGraphData,
  QueryDebuggerMetadata,
  DataOwnerQuerySymbolByName,
  CompileDocument,
  DispatchHover,
  DispatchDefinition,
  DispatchCompletion,
  DispatchSignatureHelp,
  DispatchCodeAction,
  DispatchReferences,
  DispatchRename,
  DispatchPrepareRename,
  DispatchImplementation,
  DispatchDocumentSymbol,
  DispatchSemanticTokens,
  DispatchFoldingRange,
  DispatchCodeLens,
  DispatchDiagnostic,
  DispatchCrossFileEnrichment,
  DispatchDocumentOpen,
  DispatchDocumentChange,
  DispatchDocumentSave,
  DispatchDocumentClose,
  DispatchFilesCreated,
  DispatchUriSchemeEvicted,
  DispatchFilesDeleted,
  DispatchFilesRenamed,
  EvictFiles,
  DispatchGenericLspRequest,
  type LSPRequestType,
  type LoggerInterface,
  type DataOwnerRequest,
  type LspRequestMessage,
  type WorkerRole,
  type MissingArtifactPayload,
  type WorkspaceIncompleteReason,
  LSPConfigurationManager,
} from '@salesforce/apex-lsp-shared';
import type { SymbolCollectionLevel } from '@salesforce/apex-lsp-parser-ast';
import {
  extractWorkspaceEditCapabilities,
  getDiagnosticRefreshService,
  type SemanticDiagnosticInvalidation,
  type WorkerDispatchStrategy,
  type WorkerTopologyStatus,
  type WorkerTopologyTransport,
  type WorkerHandle,
  type PoolHandle,
  type WorkerDispatchArgs,
  type WorkerDispatchResult,
} from '@salesforce/apex-lsp-compliant-services';
import { injectTraceContextFromOtelSpan } from './traceContextInjection';
import {
  DataOwnerWorkerRpcGroup,
  RequestPoolWorkerRpcGroup,
  ResourceLoaderWorkerRpcGroup,
} from '../workerRpcContract';

// ---------------------------------------------------------------------------
// Worker Layer factory (Node.js — dynamically imported to avoid bundling
// node:worker_threads into the browser IIFE)
// ---------------------------------------------------------------------------

// Use `any` for Node types so the browser tsconfig doesn't need the node lib.
const rawWorkers: any[] = [];
const assistancePorts: any[] = [];
const workerNames: string[] = [];

/**
 * Create a Node.js worker layer. All node-specific imports are dynamic so
 * they are never evaluated in the browser bundle.
 */
export const makeNodeWorkerLayer = (
  workerScript: string,
  workerOptions?: {
    name?: string;
    execArgv?: string[];
    resourceLimits?: { maxOldGenerationSizeMb?: number };
    workerData?: unknown;
    transferList?: any[];
    stdout?: boolean;
    stderr?: boolean;
    onWorkerCreated?: (worker: {
      readonly resourceLimits?: { readonly maxOldGenerationSizeMb?: number };
    }) => void;
  },
) => {
  // Lazily resolve NodeWorker at call time (Node.js path only).
  const NodeWorker =
    require('@effect/platform-node/NodeWorker') as typeof import('@effect/platform-node/NodeWorker');
  const WT =
    require('node:worker_threads') as typeof import('node:worker_threads');

  return NodeWorker.layer((_id: number) => {
    const assistChannel = new WT.MessageChannel();
    const { onWorkerCreated, ...nodeWorkerOptions } = workerOptions ?? {};
    const w = new WT.Worker(workerScript, {
      // Prevent worker stdout/stderr from leaking into the LSP stdio
      // transport, which corrupts the Content-Length framed protocol.
      stdout: true,
      stderr: true,
      ...nodeWorkerOptions,
      workerData: {
        ...(workerOptions?.workerData as object | undefined),
        workerScript,
        assistPort: assistChannel.port1,
      },
      transferList: [
        assistChannel.port1,
        ...(workerOptions?.transferList ?? []),
      ],
    });
    onWorkerCreated?.(w);
    rawWorkers.push(w);
    assistancePorts.push(assistChannel.port2);
    workerNames.push(workerOptions?.name ?? '');
    return w;
  });
};

/**
 * Returns raw Worker handles captured during topology initialization.
 * Used by CoordinatorAssistanceMediator to attach log-forwarding listeners.
 */
export function getRawWorkers(): any[] {
  return [...rawWorkers];
}

/**
 * Returns dedicated assistance MessagePorts created during topology init.
 * Each port corresponds to a worker in getRawWorkers() by index.
 */
export function getAssistancePorts(): any[] {
  return [...assistancePorts];
}

export function getWorkerNames(): string[] {
  return [...workerNames];
}

export function clearRawWorkers(): void {
  rawWorkers.length = 0;
  assistancePorts.length = 0;
  workerNames.length = 0;
}

// ---------------------------------------------------------------------------
// Browser Worker Layer factory (Step 10)
// ---------------------------------------------------------------------------

/**
 * Minimal browser Worker interface — avoids DOM lib dependency in Node tsconfig.
 * Only the methods used by the coordinator and Effect's BrowserWorker.layer.
 */
export interface BrowserWorkerLike {
  postMessage(data: unknown, transfer?: unknown[]): void;
  addEventListener(
    type: 'error',
    listener: (event: {
      message?: string;
      error?: unknown;
      filename?: string;
      lineno?: number;
      colno?: number;
    }) => void,
  ): void;
}

const describeWorkerProtocolFailure = (value: unknown): string => {
  if (value instanceof Error) {
    return value.stack ?? `${value.name}: ${value.message}`;
  }
  if (Array.isArray(value)) {
    return `[${value.map(describeWorkerProtocolFailure).join(', ')}]`;
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    return `{${entries
      .map(([key, entry]) => `${key}: ${describeWorkerProtocolFailure(entry)}`)
      .join(', ')}}`;
  }
  return String(value);
};

/**
 * Minimal MessagePort interface — avoids DOM lib dependency in Node tsconfig.
 * Only the methods used by CoordinatorAssistanceMediator for side-channel IPC.
 */
export interface BrowserMessagePort {
  postMessage(data: unknown): void;
  addEventListener(
    type: 'message',
    listener: (event: { data: unknown }) => void,
  ): void;
  start(): void;
}

/**
 * Dedicated side-channel ports for browser workers.
 * port1 stays on the coordinator; port2 is transferred to the worker via
 * WorkerPortsInit. Mirrors the Node `assistancePorts` pattern exactly.
 */
const browserAssistancePorts: BrowserMessagePort[] = [];
const browserAssistancePortListeners = new Set<
  (port: BrowserMessagePort, index: number) => void
>();

/**
 * Subscribe to browser assistance ports: the listener runs for every port that
 * already exists and for every port registered later.
 *
 * Effect v4 spawns pooled workers lazily, on the first request, so ports can be
 * registered after topology initialization has returned. Attaching only to the
 * ports that exist at that moment would leave later workers with no mediator.
 */
export function onBrowserAssistancePort(
  listener: (port: BrowserMessagePort, index: number) => void,
): () => void {
  browserAssistancePorts.forEach((port, index) => listener(port, index));
  browserAssistancePortListeners.add(listener);
  return () => {
    browserAssistancePortListeners.delete(listener);
  };
}

export interface BrowserWorkerBootstrapOptions {
  readonly role?: WorkerRole;
  readonly compilationPoolSize?: number;
  readonly compilationConcurrency?: number;
  readonly workerPlatformUrl?: string;
  readonly logLevel?: string;
  readonly symbolStateRecorderDetail?: 'off' | 'summary' | 'full';
  readonly logger?: LoggerInterface;
}

function browserWorkerLayer(
  workerUrl: string,
  bootstrap: BrowserWorkerBootstrapOptions,
  BrowserWorker: typeof import('@effect/platform-browser/BrowserWorker'),
  W: new (url: string | URL) => BrowserWorkerLike,
  MC: new () => { port1: BrowserMessagePort; port2: BrowserMessagePort },
): Layer.Layer<Worker.WorkerPlatform | Worker.Spawner> {
  return BrowserWorker.layer((_id: number) => {
    const { logger, ...workerBootstrap } = bootstrap;
    let rawWorker: BrowserWorkerLike;
    try {
      rawWorker = new W(workerUrl);
    } catch (error) {
      logger?.error(
        `[WorkerCoordinator] Browser ${bootstrap.role ?? 'unknown'} worker construction failed: ` +
          describeWorkerProtocolFailure(error),
      );
      throw error;
    }
    rawWorker.addEventListener('error', (event) => {
      // Effect routes worker protocol failures through the MessagePort, but a
      // browser syntax/load failure happens before that channel is available.
      // Surface it in the coordinator worker's console so extension hosts and
      // Web E2E runs expose the actual startup fault.
      logger?.error(
        `[WorkerCoordinator] Browser ${bootstrap.role ?? 'unknown'} worker failed: ` +
          (event.message ?? String(event.error ?? 'unknown error')) +
          ` (${event.filename ?? 'unknown source'}:${event.lineno ?? 0}:${event.colno ?? 0})`,
      );
    });
    const mcEffect = new MC();
    const mcAssist = new MC();
    mcAssist.port1.start();
    mcEffect.port1.start();

    try {
      rawWorker.postMessage(
        {
          _tag: 'WorkerPortsInit',
          effectPort: mcEffect.port2,
          assistPort: mcAssist.port2,
          ...workerBootstrap,
        },
        [mcEffect.port2, mcAssist.port2],
      );
    } catch (error) {
      logger?.error(
        `[WorkerCoordinator] Browser ${bootstrap.role ?? 'unknown'} WorkerPortsInit transfer failed: ` +
          describeWorkerProtocolFailure(error),
      );
      throw error;
    }
    browserAssistancePorts.push(mcAssist.port1);
    const portIndex = browserAssistancePorts.length - 1;
    for (const listener of browserAssistancePortListeners) {
      listener(mcAssist.port1, portIndex);
    }

    return mcEffect.port1 as never;
  });
}

function rebaseWorkerUrlToCoordinatorOrigin(workerScriptUrl: string): string {
  const coordinatorOrigin = (globalThis as any).location?.origin as
    string | undefined;
  if (!coordinatorOrigin || coordinatorOrigin === 'null') {
    return workerScriptUrl;
  }

  const extensionUrl = new URL(workerScriptUrl);
  return new URL(
    `${extensionUrl.pathname}${extensionUrl.search}${extensionUrl.hash}`,
    coordinatorOrigin,
  ).href;
}

/**
 * Create a browser worker layer using native Web Worker API.
 *
 * Each spawned worker gets two dedicated `MessagePort` pairs via a
 * `WorkerPortsInit` message posted to the worker's `self`:
 *   - `mcEffect`: carries only Effect protocol arrays (coordinator port1,
 *     worker port2). Effect never touches `self`, so no message-collision risk.
 *   - `mcAssist`: side-channel for logs and assistance RPC (coordinator port1
 *     stored in `browserAssistancePorts`, worker port2 used for all side-channel
 *     traffic). Mirrors the Node `assistPort`-via-`workerData` pattern.
 */
export async function makeBrowserWorkerLayer(
  workerScriptUrl: string,
  bootstrap: BrowserWorkerBootstrapOptions = {},
): Promise<Layer.Layer<Worker.WorkerPlatform | Worker.Spawner>> {
  const BrowserWorker = await import('@effect/platform-browser/BrowserWorker');

  // Validate that the extension asset is reachable before spawning a worker.
  const response = await fetch(workerScriptUrl);
  if (!response.ok) {
    throw new Error(
      `Unable to load browser worker bundle ${workerScriptUrl}: ${response.status} ${response.statusText}`,
    );
  }
  await response.text();

  const W = (globalThis as any).Worker as new (
    url: string | URL,
  ) => BrowserWorkerLike;
  // MessageChannel is a DOM API — use globalThis to avoid Node tsconfig errors.
  const MC = (globalThis as any).MessageChannel as new () => {
    port1: BrowserMessagePort;
    port2: BrowserMessagePort;
  };
  return browserWorkerLayer(
    rebaseWorkerUrlToCoordinatorOrigin(workerScriptUrl),
    bootstrap,
    BrowserWorker,
    W,
    MC,
  );
}

export async function makeBrowserWorkerLayerFactory(
  workerScriptUrl: string,
  options: {
    readonly compilationPoolSize: number;
    readonly compilationConcurrency: number;
    readonly logLevel?: string;
    readonly symbolStateRecorderDetail?: 'off' | 'summary' | 'full';
    readonly logger?: LoggerInterface;
  },
): Promise<
  (role: WorkerRole) => Layer.Layer<Worker.WorkerPlatform | Worker.Spawner>
> {
  const BrowserWorker = await import('@effect/platform-browser/BrowserWorker');
  const workerResponse = await fetch(workerScriptUrl);
  if (!workerResponse.ok) {
    throw new Error(
      `Unable to load browser worker bundle ${workerScriptUrl}: ${workerResponse.status} ${workerResponse.statusText}`,
    );
  }

  // Keep the fetch as an early reachability check. VS Code Web runs the
  // coordinator under a virtual `v--…localhost` origin but injects extension
  // asset URLs under plain `localhost`; direct construction from the injected
  // URL is therefore cross-origin. A blob worker is rejected by the host's
  // worker isolation policy. Rebase the extension asset path onto the
  // coordinator's own virtual origin so the child is same-origin without a
  // blob indirection.
  await workerResponse.text();
  const sameOriginWorkerUrl =
    rebaseWorkerUrlToCoordinatorOrigin(workerScriptUrl);
  const W = (globalThis as any).Worker as new (
    url: string | URL,
  ) => BrowserWorkerLike;
  const MC = (globalThis as any).MessageChannel as new () => {
    port1: BrowserMessagePort;
    port2: BrowserMessagePort;
  };

  return (role) =>
    browserWorkerLayer(
      sameOriginWorkerUrl,
      {
        role,
        compilationPoolSize: options.compilationPoolSize,
        compilationConcurrency: options.compilationConcurrency,
        logLevel: options.logLevel,
        symbolStateRecorderDetail: options.symbolStateRecorderDetail,
        logger: options.logger,
        ...(role === 'dataOwner'
          ? { workerPlatformUrl: sameOriginWorkerUrl }
          : {}),
      },
      BrowserWorker,
      W,
      MC,
    );
}

export function getBrowserAssistancePorts(): BrowserMessagePort[] {
  return [...browserAssistancePorts];
}

export function clearBrowserAssistancePorts(): void {
  browserAssistancePorts.length = 0;
}

// __dirname is only defined in Node CJS bundles; browser bundles leave it
// undefined (runVerticalSlice is Node-only so the default is never used there).
const DEFAULT_WORKER_SCRIPT =
  typeof __dirname !== 'undefined' ? __dirname + '/worker.platform.js' : '';

// ---------------------------------------------------------------------------
// Pool topology (Step 4)
// ---------------------------------------------------------------------------

export interface WorkerTopology {
  readonly dataOwner: RpcClient.FromGroup<typeof DataOwnerWorkerRpcGroup>;
  readonly requestPool: RpcClient.FromGroup<typeof RequestPoolWorkerRpcGroup>;
  readonly requestPoolSize: number;
  readonly resourceLoader: RpcClient.FromGroup<
    typeof ResourceLoaderWorkerRpcGroup
  > | null;
  readonly compilationPoolSize: number;
  readonly compilationConcurrency: number;
}

/**
 * Compatibility boundary for the serialized request/response protocol owned by
 * this server. Effect v4 supplies low-level worker ports; the protocol adapter
 * is intentionally kept behind this narrow interface.
 */
export interface SerializedWorkerPool<Request> {
  readonly executeEffect: <Response>(
    request: Request,
  ) => Effect.Effect<Response, WorkerError>;
}

export interface TopologyConfig {
  readonly poolSize: number;
  readonly enableResourceLoader: boolean;
  readonly logger: LoggerInterface;
  readonly logLevel?: string;
  /** Mirrors LSP `apex.environment.serverMode` for worker-side capabilities (e.g. dev hover metrics). */
  readonly serverMode?: 'production' | 'development';
  /** Semantic-state diagnostic capture detail for all worker roles. */
  readonly symbolStateRecorderDetail?: 'off' | 'summary' | 'full';
  /** Span collector URL for worker tracing (desktop only, if provided by extension). */
  readonly spanCollectorUrl?: string;
  /** Per-role worker layer factory. When provided, each worker spawn uses a role-specific layer
   *  (e.g. with custom execArgv for profiling/debug). When omitted, the caller must provide
   *  Worker.WorkerPlatform | Worker.Spawner externally (existing behavior). */
  readonly workerLayerFactory?: (
    role: WorkerRole,
  ) => Layer.Layer<Worker.WorkerPlatform | Worker.Spawner>;
  /** Maximum concurrent requests to the dataOwner worker. Default: 10.
   *  Higher values allow more UpdateSymbolSubset calls to dispatch concurrently,
   *  reducing IPC serialization overhead during workspace load. */
  readonly dataOwnerConcurrency?: number;
  /** Concurrent Effect Worker requests admitted per backing compiler worker. */
  readonly compilationConcurrency?: number;
  /** Number of backing compiler workers owned by the data owner. */
  readonly compilationPoolSize?: number;
}

const makeInitMessage = (
  role: WorkerRole,
  logLevel?: string,
  serverMode: 'production' | 'development' = 'production',
  symbolStateRecorderDetail: 'off' | 'summary' | 'full' = 'off',
  spanCollectorUrl?: string,
) =>
  new WorkerInit({
    role,
    protocolVersion: WIRE_PROTOCOL_VERSION,
    logLevel,
    serverMode,
    symbolStateRecorderDetail,
    spanCollectorUrl,
  });

export function clampPoolSize(requested: number): number {
  let cpuCount = 4; // reasonable default for browser or when os is unavailable
  try {
    const os = require('node:os') as typeof import('node:os');
    cpuCount = os.cpus().length;
  } catch {
    // browser environment — use default
  }
  const max = Math.max(1, cpuCount - 2);
  return Math.max(1, Math.min(requested, max));
}

// ---------------------------------------------------------------------------
// Trace context injection helpers
// ---------------------------------------------------------------------------

/**
 * Inject trace context into a message payload using OTEL's global active span.
 * Mutates the message object by adding a traceContext field if a span is active.
 *
 * This must be called synchronously within the same call stack as runWithSpan(),
 * otherwise the OTEL context will be lost.
 */
function injectTraceContextIntoMessage(message: Record<string, unknown>): void {
  const enriched = injectTraceContextFromOtelSpan(message);
  if ('traceContext' in enriched) {
    (message as Record<string, unknown>).traceContext = enriched.traceContext;
  }
}

// ---------------------------------------------------------------------------
// Topology initialization
// ---------------------------------------------------------------------------

/** Workers registered so far, across the Node and browser registries. */
const registeredWorkerCount = (): number =>
  rawWorkers.length + browserAssistancePorts.length;

const WORKER_REGISTRATION_TIMEOUT_MS = 5_000;

/**
 * Wait until `expected` workers have been registered since `before`.
 *
 * Layers that do not register workers (for example test doubles) never reach
 * the target, so the wait is bounded and only logs when it gives up.
 */
const waitForWorkersRegistered = (
  before: number,
  expected: number,
  logger: LoggerInterface,
) =>
  Effect.gen(function* () {
    const deadline = Date.now() + WORKER_REGISTRATION_TIMEOUT_MS;
    while (registeredWorkerCount() - before < expected) {
      if (Date.now() >= deadline) {
        logger.debug(
          () =>
            `[WorkerCoordinator] ${registeredWorkerCount() - before}/${expected} ` +
            'workers registered before the startup wait expired',
        );
        return;
      }
      yield* Effect.sleep(5);
    }
  });

/**
 * Spawn the full worker topology and return handles.
 *
 * The caller owns the `Scope` — workers stay alive until it closes.
 *
 * When `config.workerLayerFactory` is provided, each worker spawn uses a
 * role-specific layer (e.g. with per-role `execArgv` for profiling/debug).
 * Otherwise the caller must provide `Worker.WorkerPlatform | Worker.Spawner` externally
 * via `makeNodeWorkerLayer(workerScript)`.
 */
export function initializeTopology(
  config: TopologyConfig & {
    workerLayerFactory: NonNullable<TopologyConfig['workerLayerFactory']>;
  },
): Effect.Effect<WorkerTopology, WorkerError, Scope.Scope>;
export function initializeTopology(
  config: TopologyConfig,
): Effect.Effect<
  WorkerTopology,
  WorkerError,
  Worker.WorkerPlatform | Worker.Spawner | Scope.Scope
>;
export function initializeTopology(
  config: TopologyConfig,
): Effect.Effect<
  WorkerTopology,
  WorkerError,
  Worker.WorkerPlatform | Worker.Spawner | Scope.Scope
> {
  return Effect.gen(function* () {
    const { logger, logLevel, spanCollectorUrl, symbolStateRecorderDetail } =
      config;
    const serverMode = config.serverMode ?? 'production';
    const poolSize = clampPoolSize(config.poolSize);

    const withRoleLayer = <A, E>(
      eff: Effect.Effect<
        A,
        E,
        Worker.WorkerPlatform | Worker.Spawner | Scope.Scope
      >,
      role: WorkerRole,
    ): Effect.Effect<
      A,
      E,
      Worker.WorkerPlatform | Worker.Spawner | Scope.Scope
    > =>
      config.workerLayerFactory
        ? ((process.env.APEX_LS_DISABLE_WORKER_TOPOLOGY_EXIT === '1'
            ? eff.pipe(
                Effect.provide(config.workerLayerFactory(role)),
                Effect.provideService(
                  Worker.CloseTimeout,
                  Duration.millis(100),
                ),
              )
            : eff.pipe(
                Effect.provide(config.workerLayerFactory(role)),
              )) as Effect.Effect<
            A,
            E,
            Worker.WorkerPlatform | Worker.Spawner | Scope.Scope
          >)
        : eff;

    const spawnedBefore = registeredWorkerCount();

    // Spawn all workers in parallel for faster initialization
    const [resourceLoader, dataOwner, requestPool] = yield* Effect.all(
      [
        config.enableResourceLoader
          ? withRoleLayer(
              RpcClient.makeProtocolWorker({ size: 1, concurrency: 1 }).pipe(
                Effect.provide(
                  RpcWorker.layerInitialMessage(
                    WorkerInit,
                    Effect.succeed(
                      makeInitMessage(
                        'resourceLoader',
                        logLevel,
                        serverMode,
                        symbolStateRecorderDetail,
                        spanCollectorUrl,
                      ),
                    ),
                  ),
                ),
                Effect.flatMap((protocol) =>
                  RpcClient.make(ResourceLoaderWorkerRpcGroup).pipe(
                    Effect.provideService(RpcClient.Protocol, protocol),
                  ),
                ),
              ),
              'resourceLoader',
            )
          : Effect.succeed(null),
        withRoleLayer(
          RpcClient.makeProtocolWorker({
            size: 1,
            concurrency: config.dataOwnerConcurrency ?? 10,
          }).pipe(
            Effect.provide(
              RpcWorker.layerInitialMessage(
                WorkerInit,
                Effect.succeed(
                  makeInitMessage(
                    'dataOwner',
                    logLevel,
                    serverMode,
                    symbolStateRecorderDetail,
                    spanCollectorUrl,
                  ),
                ),
              ),
            ),
            Effect.flatMap((protocol) =>
              RpcClient.make(DataOwnerWorkerRpcGroup).pipe(
                Effect.provideService(RpcClient.Protocol, protocol),
              ),
            ),
          ),
          'dataOwner',
        ),
        withRoleLayer(
          RpcClient.makeProtocolWorker({ size: poolSize }).pipe(
            Effect.provide(
              RpcWorker.layerInitialMessage(
                WorkerInit,
                Effect.succeed(
                  makeInitMessage(
                    'lspRequest',
                    logLevel,
                    serverMode,
                    symbolStateRecorderDetail,
                    spanCollectorUrl,
                  ),
                ),
              ),
            ),
            Effect.flatMap((protocol) =>
              RpcClient.make(RequestPoolWorkerRpcGroup).pipe(
                Effect.provideService(RpcClient.Protocol, protocol),
              ),
            ),
          ),
          'lspRequest',
        ),
      ],
      { concurrency: 'unbounded' },
    );

    // Effect v4 pools fill in the background, so the clients above can exist
    // before their workers do. Callers attach the assistance mediator right
    // after this returns, so wait until every worker is spawned and registered
    // (the guarantee `Worker.makePoolSerialized` gave implicitly).
    yield* waitForWorkersRegistered(
      spawnedBefore,
      (config.enableResourceLoader ? 1 : 0) + 1 + poolSize,
      logger,
    );

    // Log after all are initialized
    if (resourceLoader) {
      logger.alwaysLog('[WorkerCoordinator] Resource loader initialized');
    }
    logger.alwaysLog('[WorkerCoordinator] Data owner initialized');
    logger.alwaysLog(
      () =>
        '[WorkerCoordinator] Compilation pool initialized ' +
        `(owner=dataOwner, size=${config.compilationPoolSize ?? 2}, ` +
        `concurrencyPerWorker=${config.compilationConcurrency ?? 1})`,
    );
    logger.alwaysLog(
      () =>
        `[WorkerCoordinator] Enrichment pool initialized (size=${poolSize})`,
    );

    return {
      dataOwner,
      requestPool,
      requestPoolSize: poolSize,
      resourceLoader,
      compilationPoolSize: config.compilationPoolSize ?? 2,
      compilationConcurrency: config.compilationConcurrency ?? 1,
    } as WorkerTopology;
  });
}

// ---------------------------------------------------------------------------
// Vertical slice (Step 3 — kept for backward compat + simple testing)
// ---------------------------------------------------------------------------

/**
 * Spawn one worker, init it, ping it, log results, shut down.
 */
export function runVerticalSlice(
  logger: LoggerInterface,
  workerScript = DEFAULT_WORKER_SCRIPT,
  workerOptions?: { execArgv?: string[]; workerData?: unknown },
): Promise<void> {
  const program = Effect.gen(function* () {
    const protocol = yield* RpcClient.makeProtocolWorker({ size: 1 }).pipe(
      Effect.provide(
        RpcWorker.layerInitialMessage(
          WorkerInit,
          Effect.succeed(
            new WorkerInit({
              role: 'lspRequest',
              protocolVersion: WIRE_PROTOCOL_VERSION,
            }),
          ),
        ),
      ),
    );
    const worker = yield* RpcClient.make(RequestPoolWorkerRpcGroup).pipe(
      Effect.provideService(RpcClient.Protocol, protocol),
    );
    logger.info(() => '[WorkerCoordinator] Worker init: ready=true');

    const pingResult = yield* worker.PingWorker(
      new PingWorker({ echo: 'vertical-slice-ping' }),
    );
    logger.info(
      () => `[WorkerCoordinator] Ping round-trip OK: echo="${pingResult.echo}"`,
    );
  }).pipe(
    Effect.scoped,
    Effect.provide(makeNodeWorkerLayer(workerScript, workerOptions)),
  );

  return Effect.runPromise(program);
}

// ---------------------------------------------------------------------------
// Transport-isolated topology (Step 12)
// ---------------------------------------------------------------------------

/**
 * Transport-agnostic topology — holds opaque handles instead of
 * @effect/platform Worker refs. Consumers interact via the transport.
 */
export interface TransportTopology {
  readonly transport: WorkerTopologyTransport;
  readonly dataOwner: WorkerHandle;
  readonly requestPool: PoolHandle;
  readonly resourceLoader: WorkerHandle | null;
  readonly compilationPoolSize: number;
  readonly compilationConcurrency: number;
}

/**
 * Initialize a topology via the transport-agnostic interface.
 * Replaces direct @effect/platform Worker calls with transport.spawn/makePool.
 */
export const initializeTransportTopology = (
  config: TopologyConfig,
  transport: WorkerTopologyTransport,
): Effect.Effect<TransportTopology, unknown> =>
  Effect.gen(function* () {
    const { logger } = config;
    const poolSize = clampPoolSize(config.poolSize);

    let resourceLoader: WorkerHandle | null = null;
    if (config.enableResourceLoader) {
      resourceLoader = yield* transport.spawn('resourceLoader');
      logger.alwaysLog(
        '[WorkerCoordinator] Resource loader initialized (transport)',
      );
    }

    const dataOwner = yield* transport.spawn('dataOwner');
    logger.alwaysLog('[WorkerCoordinator] Data owner initialized (transport)');
    logger.alwaysLog(
      () =>
        '[WorkerCoordinator] Compilation pool configured ' +
        `(owner=dataOwner, size=${config.compilationPoolSize ?? 2}, ` +
        `concurrencyPerWorker=${config.compilationConcurrency ?? 1})`,
    );

    const requestPool = yield* transport.makePool('lspRequest', poolSize);
    logger.alwaysLog(
      () =>
        `[WorkerCoordinator] Enrichment pool initialized (transport, size=${poolSize})`,
    );

    return {
      transport,
      dataOwner,
      requestPool,
      resourceLoader,
      compilationPoolSize: config.compilationPoolSize ?? 2,
      compilationConcurrency: config.compilationConcurrency ?? 1,
    };
  });

/**
 * Phase B — after `ResourceLoaderProxy` exists and assistance mediation is
 * attached: each data-owner and enrichment worker that uses the remote
 * stdlib layer runs an awaited namespace fill (see `WorkerRemoteStdlibWarmup`).
 * No-op when the resource-loader worker was not spawned.
 */
export const runRemoteStdlibWarmupPhase = (
  topology: WorkerTopology,
  poolSize: number,
  preloadNamespaces: readonly string[] = [],
) => {
  const req = new WorkerRemoteStdlibWarmup({});
  return Effect.gen(function* () {
    if (!topology.resourceLoader) {
      return undefined;
    }
    const n = clampPoolSize(poolSize);
    // The data-owner/request workers fetch their namespace map through the
    // resource-loader worker. Initialize that source first; otherwise a remote
    // cache can permanently retain an empty map from a startup race.
    yield* topology.resourceLoader.WorkerRemoteStdlibWarmup(req);

    // Once the resource-loader index is ready, every remote cache fill is
    // independent and can proceed in parallel.
    yield* Effect.all(
      [
        topology.dataOwner.WorkerRemoteStdlibWarmup(req),
        ...Array.from({ length: n }, () =>
          topology.requestPool.WorkerRemoteStdlibWarmup(req),
        ),
      ],
      { concurrency: 'unbounded' },
    );

    if (preloadNamespaces.length === 0) {
      return undefined;
    }

    return yield* topology.dataOwner.DataOwnerPreloadStandardNamespaces(
      new DataOwnerPreloadStandardNamespaces({
        namespaces: [...preloadNamespaces],
      }),
    );
  });
};

// ---------------------------------------------------------------------------
// Dispatcher factory — bridges LSPQueueManager → worker pool
// ---------------------------------------------------------------------------

/**
 * Dispatch routing — single source of truth for where each LSP request
 * type is executed. Adding a new type here is the only change needed;
 * DATA_OWNER_TYPES and COORDINATOR_ONLY_TYPES are derived automatically.
 *
 * - dataOwner:       routed to the data-owner worker
 * - requestPool:  routed to an enrichment pool worker
 * - coordinatorOnly: runs on the coordinator thread (local handler)
 */
type DispatchTarget = 'dataOwner' | 'requestPool' | 'coordinatorOnly';

const DISPATCH_ROUTING: Record<LSPRequestType, DispatchTarget> = {
  // document lifecycle
  documentOpen: 'dataOwner',
  documentChange: 'dataOwner',
  documentSave: 'dataOwner',
  documentClose: 'dataOwner',
  documentLoad: 'coordinatorOnly',
  filesDeleted: 'dataOwner',
  filesRenamed: 'dataOwner',
  filesCreated: 'dataOwner',
  uriSchemeEvicted: 'dataOwner',
  // LSP protocol operations
  // File-scoped symbol readers run on the request pool (each loads the file's
  // subset) so the coordinator holds no symbols.
  codeAction: 'requestPool',
  codeLens: 'requestPool',
  // Completion runs on the LSP-request pool (loads the active file's subset,
  // incl. live edits, from the data-owner) so the coordinator holds no symbols.
  completion: 'requestPool',
  definition: 'requestPool',
  diagnostics: 'requestPool',
  documentSymbol: 'requestPool',
  semanticTokens: 'requestPool',
  foldingRange: 'requestPool',
  executeCommand: 'coordinatorOnly',
  findMissingArtifact: 'coordinatorOnly',
  hover: 'requestPool',
  // Implementation search must read the workspace-wide symbol graph (the
  // dataOwner's authoritative store), so it runs in the enrichment pool like
  // definition — not on the coordinator, whose local store only holds opened files.
  implementation: 'requestPool',
  prerequisiteEnrichment: 'coordinatorOnly',
  references: 'requestPool',
  // Rename reads the workspace-wide symbol graph to collect cross-file
  // occurrences (like references), so it runs on the enrichment pool — not the
  // coordinator, whose local store only holds opened files.
  rename: 'requestPool',
  // W-23631080: prepareRename runs on the request pool, like rename — it needs
  // the live document text to parse the cursor file standalone and resolve the
  // local under the cursor.
  prepareRename: 'requestPool',
  resolve: 'coordinatorOnly',
  signatureHelp: 'requestPool',
  // workspaceSymbol stays coordinator-only: it is workspace-wide, not
  // file-scoped, so the load-one-file request-pool model does not fit.
  workspaceSymbol: 'coordinatorOnly',
  crossFileEnrichment: 'requestPool',
};

const DATA_OWNER_TYPES = new Set(
  (Object.keys(DISPATCH_ROUTING) as LSPRequestType[]).filter(
    (t) => DISPATCH_ROUTING[t] === 'dataOwner',
  ),
);

const COORDINATOR_ONLY_TYPES = new Set(
  (Object.keys(DISPATCH_ROUTING) as LSPRequestType[]).filter(
    (t) => DISPATCH_ROUTING[t] === 'coordinatorOnly',
  ),
);

const REQUEST_POOL_TYPES = new Set(
  (Object.keys(DISPATCH_ROUTING) as LSPRequestType[]).filter(
    (t) => DISPATCH_ROUTING[t] === 'requestPool',
  ),
);

/** Batch ingestion entry shape. */
export interface BatchIngestEntry {
  uri: string;
  content: string;
  languageId: string;
  version: number;
  namespace?: string;
  sessionEpoch?: number;
}

/** Callbacks that parameterize the dispatcher for different transport backends. */
interface DispatcherCallbacks {
  readonly sendToDataOwner: (msg: DataOwnerRequest) => Promise<unknown>;
  readonly dispatchToPool: (msg: LspRequestMessage) => Promise<unknown>;
  readonly sendBatch: (
    msg: WorkspaceBatchIngest,
  ) => Promise<{ processedCount: number }>;
  readonly poolSize: number;
  readonly hasResourceLoader: boolean;
  readonly compilationPoolSize: number;
  readonly getDocumentContent?: (uri: string) => string | undefined;
  readonly getDocumentVersion?: (uri: string) => number | undefined;
  readonly broadcastToPool?: (msg: LspRequestMessage) => Promise<unknown>;
  readonly invalidateSemanticDiagnostics?: (
    event: Omit<
      SemanticDiagnosticInvalidation,
      'graphRevision' | 'canAffectDiagnostics'
    >,
  ) => void;
}

const FILE_OPERATION_TYPES: ReadonlySet<LSPRequestType> = new Set([
  'filesDeleted',
  'filesRenamed',
  'filesCreated',
  'uriSchemeEvicted',
]);

const PARSER_ONLY_CACHE_INVALIDATION_TYPES: ReadonlySet<LSPRequestType> =
  new Set([
    'documentOpen',
    'documentChange',
    'documentSave',
    'documentClose',
    'filesDeleted',
    'filesRenamed',
    'filesCreated',
    'uriSchemeEvicted',
  ]);

const MAX_PARSER_ONLY_RESULT_CACHE_ENTRIES = 64;

/** Builds an in-flight key for parser-only requests whose output is buffer-bound. */
function getParserOnlyRequestKey(
  type: LSPRequestType,
  params: WorkerDispatchArgs[1],
  getDocumentVersion?: (uri: string) => number | undefined,
): string | undefined {
  if (
    type !== 'documentSymbol' &&
    type !== 'semanticTokens' &&
    type !== 'foldingRange'
  ) {
    return undefined;
  }
  if (!('textDocument' in params)) {
    return undefined;
  }
  const textDocument = params.textDocument;
  if (!textDocument) {
    return undefined;
  }
  const uri = textDocument.uri;
  const version = getDocumentVersion?.(uri);
  if (version === undefined) {
    return undefined;
  }
  if (type === 'semanticTokens') {
    if (!('semanticTokenLegend' in params)) {
      return undefined;
    }
    const legend = params.semanticTokenLegend;
    return JSON.stringify({ type, uri, version, legend });
  }
  return JSON.stringify({ type, uri, version });
}

/**
 * Core factory — creates a WorkerDispatchStrategy from transport callbacks.
 * Both direct-Worker and transport-isolated dispatchers use this.
 */
function createDispatcher(
  callbacks: DispatcherCallbacks,
  logger: LoggerInterface,
): WorkerDispatchStrategy & {
  setAvailable(v: boolean): void;
  createBatchIngestionDispatcher(): (
    sessionId: string,
    entries: BatchIngestEntry[],
  ) => Promise<{ processedCount: number }>;
  createCrossFileEnrichmentDispatcher(): (
    fileUris: string[],
  ) => Promise<{ resolved: number; failed: number }>;
  createWorkspaceLoadSessionDispatcher(): (msg: {
    _tag: 'BeginWorkspaceLoadSession' | 'DrainDeferredReferences';
    sessionId?: string;
  }) => Promise<unknown>;
  createDataOwnerCompileDispatcher(): (entries: {
    sessionId: string;
    entries: Array<{
      uri: string;
      content: string;
      languageId: string;
      version: number;
      namespace?: string;
    }>;
    traceContext?: string;
  }) => Promise<{
    compiledCount: number;
    errorCount: number;
    elapsedMs: number;
    workerCount: number;
  }>;
  queryDataOwner(method: string, params: unknown): Promise<unknown>;
  ensureCanonicalSymbolDetail(params: {
    uri: string;
    content: string;
    documentVersion: number;
    requiredDetailLevel: SymbolCollectionLevel;
  }): Promise<unknown>;
  queryGraphData(params: {
    type: 'all' | 'file' | 'type';
    fileUri?: string;
    symbolType?: string;
    includeMetadata?: boolean;
    includeDiagnostics?: boolean;
  }): Promise<unknown>;
  queryDebuggerMetadata(
    uri: string,
    kind: 'lineBreakpoints' | 'exceptionBreakpoints',
  ): Promise<unknown>;
} {
  const canonicalDetailCompilesInFlight = new Map<string, Promise<unknown>>();
  let available = true;
  let dispatchedCount = 0;
  const parserOnlyInFlight = new Map<string, Promise<unknown>>();
  const parserOnlyResults = new Map<string, unknown>();
  // A full-text didChange can legitimately follow didOpen with the same live
  // document version. Lifecycle storage must accept both notifications, but
  // compiling the same snapshot twice needlessly repeats parser collection and
  // data-owner graph resolution. Versions restart after a close, so content is
  // part of the short-lived compile identity.
  const lifecycleCompilesInFlight = new Map<string, Promise<void>>();
  const cacheParserOnlyResult = (key: string, response: unknown): void => {
    parserOnlyResults.delete(key);
    parserOnlyResults.set(key, response);
    if (parserOnlyResults.size > MAX_PARSER_ONLY_RESULT_CACHE_ENTRIES) {
      const oldestKey = parserOnlyResults.keys().next().value;
      if (oldestKey !== undefined) {
        parserOnlyResults.delete(oldestKey);
      }
    }
  };
  const sendTracedToDataOwner = (message: DataOwnerRequest) => {
    injectTraceContextIntoMessage(
      message as unknown as Record<string, unknown>,
    );
    return callbacks.sendToDataOwner(message).then((result) => {
      if (message._tag === 'UpdateSymbolSubset') {
        const update = result as { accepted?: boolean };
        if (update.accepted) {
          callbacks.invalidateSemanticDiagnostics?.({
            uri: message.uri,
            documentVersion: message.documentVersion,
            reason: 'symbol-write-back',
          });
        }
      } else if (message._tag === 'DrainDeferredReferences') {
        const drain = result as { resolved?: number; processedCount?: number };
        if ((drain.resolved ?? 0) > 0 || (drain.processedCount ?? 0) > 0) {
          callbacks.invalidateSemanticDiagnostics?.({
            uri: 'apex://workspace-semantic-graph',
            documentVersion: -1,
            reason: 'deferred-reference-drain',
          });
        }
      } else if (message._tag === 'InstallSObjectArtifacts') {
        const install = result as { installed?: number };
        if ((install.installed ?? 0) > 0) {
          callbacks.invalidateSemanticDiagnostics?.({
            // Installed SObject artifacts are shared workspace state. An
            // observed dependent may need new diagnostics even after the
            // originating document has closed.
            uri: 'apex://workspace-semantic-graph',
            documentVersion: -1,
            reason: 'artifact-installation',
          });
        }
      }
      return result;
    });
  };

  return {
    isAvailable: () => available,
    setAvailable: (v: boolean) => {
      available = v;
    },
    canDispatch: (type: LSPRequestType) => !COORDINATOR_ONLY_TYPES.has(type),

    dispatchesToPool: (type: LSPRequestType) => REQUEST_POOL_TYPES.has(type),

    dispatchesToDataOwner: (type: LSPRequestType) => DATA_OWNER_TYPES.has(type),

    // True when the file is open in the editor — which means a compile is (or
    // soon will be) in flight for it. The coordinator's own TextDocuments set
    // is the authoritative "compile coming" signal, sidestepping the dataOwner
    // version === -1 race. Backed by getDocumentContent (this.documents.get).
    isFileOpen: (uri: string): boolean =>
      callbacks.getDocumentContent?.(uri) !== undefined,

    // Block until the dataOwner has merged the symbol graph for {uri, version},
    // or report why it can't. A deterministic await rather than a poll: a
    // document open/change arms a per-URI latch on the dataOwner, and the
    // compile's write-back resolves it. `reason` lets the gate distinguish a
    // genuine timeout (keep waiting / fall back) from "no compile is pending"
    // (fall back immediately).
    async awaitSymbolDataReady(
      uri: string,
      version: number,
      timeoutMs: number,
    ): Promise<{
      ready: boolean;
      reason?: 'no-compile-pending' | 'timeout' | 'stale-version';
      handlerElapsedMs?: number;
      dispatchToHandlerMs?: number;
      responseDeliveryMs?: number;
      roundTripMs: number;
    }> {
      const startedAt = Date.now();
      const res = (await this.queryDataOwner('AwaitSymbolReadiness', {
        uri,
        version,
        timeoutMs,
      })) as
        | {
            ready?: boolean;
            reason?: 'no-compile-pending' | 'timeout' | 'stale-version';
            handlerElapsedMs?: number;
            handlerStartedAtMs?: number;
            responseReadyAtMs?: number;
          }
        | undefined;
      const receivedAt = Date.now();
      return {
        ready: res?.ready === true,
        reason: res?.reason,
        handlerElapsedMs: res?.handlerElapsedMs,
        dispatchToHandlerMs:
          res?.handlerStartedAtMs == null
            ? undefined
            : res.handlerStartedAtMs - startedAt,
        responseDeliveryMs:
          res?.responseReadyAtMs == null
            ? undefined
            : receivedAt - res.responseReadyAtMs,
        roundTripMs: receivedAt - startedAt,
      };
    },

    async dispatch<T extends WorkerDispatchArgs>(
      ...args: T
    ): Promise<WorkerDispatchResult<T>> {
      const [type, params] = args as WorkerDispatchArgs;
      dispatchedCount++;
      if (PARSER_ONLY_CACHE_INVALIDATION_TYPES.has(type)) {
        parserOnlyResults.clear();
      }

      if (
        type === 'documentOpen' ||
        type === 'documentChange' ||
        type === 'documentSave'
      ) {
        const dataOwnerMsg = buildDataOwnerMessage(type, params);
        const compileMsg = buildCompileMessage(type, params);

        // Inject trace context into both messages
        injectTraceContextIntoMessage(
          dataOwnerMsg as unknown as Record<string, unknown>,
        );
        injectTraceContextIntoMessage(
          compileMsg as unknown as Record<string, unknown>,
        );

        logger.debug(
          () => `[WorkerDispatch] → dataOwner store→pool compile: ${type}`,
        );
        // Store the document on the data-owner BEFORE asking it to compile and
        // commit through its persistent pool. Version validation rejects a
        // result if a newer mutation wins while compilation is in flight.
        // A failed store is terminal for this dispatch: compiling content the
        // authoritative owner did not accept cannot produce a valid commit.
        const stored = (await callbacks.sendToDataOwner(dataOwnerMsg)) as
          { accepted?: boolean } | undefined;
        if (stored?.accepted === false) {
          logger.debug(
            () =>
              `[WorkerDispatch] dataOwner declined stale ${type}; skipping compile`,
          );
          return stored as WorkerDispatchResult<T>;
        }
        const documentUri =
          (params as DocumentEventParams).document?.uri ??
          (params as DocumentEventParams).textDocument?.uri ??
          '';
        // A lifecycle notification's contract is durable storage of its exact
        // live buffer/version. Compiling that buffer, committing it to the
        // owner graph, and resolving its cross-file references can take much
        // longer for a large file. Do that existing version-bound work after
        // acknowledging storage so didOpen/didChange/didSave never hold the
        // lifecycle queue hostage. CompileDocument preserves its current
        // version checks and resolves the readiness latch when it commits.
        const compileKey = lifecycleCompileKey(compileMsg);
        const existingCompile = lifecycleCompilesInFlight.get(compileKey);
        if (existingCompile) {
          logger.debug(
            () =>
              `[WorkerDispatch] joining identical in-flight ${type} compile for ${documentUri} ` +
              `(v${compileMsg.version})`,
          );
        } else {
          let compile: Promise<void>;
          compile = callbacks
            .sendToDataOwner(compileMsg)
            .then((result) => {
              const compileResult = result as
                { compiledCount?: number } | undefined;
              if ((compileResult?.compiledCount ?? 0) === 0) {
                return;
              }
              if (documentUri.startsWith(`${APEX_ORG_ARTIFACT_SCHEME}:`)) {
                callbacks.invalidateSemanticDiagnostics?.({
                  // An installed org artifact is shared semantic graph state. Its
                  // consumers may be different observed documents, so it needs the
                  // same workspace-wide invalidation as SObject installation.
                  uri: 'apex://workspace-semantic-graph',
                  documentVersion: -1,
                  reason: 'artifact-installation',
                });
                return;
              }
              // A pull that ran before this commit could only return parser
              // diagnostics (the owner table was still the previous version).
              // Ask the client to re-pull now that the matching table exists.
              // A newer live version will signal on its own commit, so skip
              // superseded compiles; the refresh debounce coalesces typing.
              const liveVersion = callbacks.getDocumentVersion?.(documentUri);
              if (
                liveVersion === undefined ||
                liveVersion === compileMsg.version
              ) {
                callbacks.invalidateSemanticDiagnostics?.({
                  uri: documentUri,
                  documentVersion: compileMsg.version,
                  reason: 'lifecycle-compile',
                });
              }
            })
            .catch((error) => {
              logger.warn(
                () =>
                  `[WorkerDispatch] background ${type} compile failed: ${String(error)}`,
              );
            })
            .finally(() => {
              if (lifecycleCompilesInFlight.get(compileKey) === compile) {
                lifecycleCompilesInFlight.delete(compileKey);
              }
            });
          lifecycleCompilesInFlight.set(compileKey, compile);
        }
        return stored as WorkerDispatchResult<T>;
      }

      if (FILE_OPERATION_TYPES.has(type)) {
        const msg = buildDataOwnerMessage(type, params);
        injectTraceContextIntoMessage(
          msg as unknown as Record<string, unknown>,
        );
        logger.debug(() => `[WorkerDispatch] → dataOwner: ${type}`);
        const outcome = (await callbacks.sendToDataOwner(msg)) as {
          evictedUris?: readonly string[];
        };
        const evictedUris = [...(outcome?.evictedUris ?? [])];
        if (evictedUris.length > 0) {
          const evict = new EvictFiles({ uris: evictedUris });
          injectTraceContextIntoMessage(
            evict as unknown as Record<string, unknown>,
          );
          await (callbacks.broadcastToPool
            ? callbacks.broadcastToPool(evict)
            : Promise.all(
                Array.from({ length: Math.max(1, callbacks.poolSize) }, () =>
                  callbacks.dispatchToPool(evict),
                ),
              ));
        }
        return outcome as WorkerDispatchResult<T>;
      }

      if (DATA_OWNER_TYPES.has(type)) {
        const msg = buildDataOwnerMessage(type, params);
        injectTraceContextIntoMessage(
          msg as unknown as Record<string, unknown>,
        );
        logger.debug(() => `[WorkerDispatch] → dataOwner: ${type}`);
        return callbacks.sendToDataOwner(msg) as Promise<
          WorkerDispatchResult<T>
        >;
      }
      const msg = buildLspRequestMessage(
        type,
        params,
        callbacks.getDocumentContent,
        callbacks.getDocumentVersion,
      );
      injectTraceContextIntoMessage(msg as unknown as Record<string, unknown>);
      logger.debug(() => `[WorkerDispatch] → requestPool: ${type}`);
      const parserOnlyKey = getParserOnlyRequestKey(
        type,
        params,
        callbacks.getDocumentVersion,
      );
      const cached = parserOnlyKey
        ? parserOnlyResults.get(parserOnlyKey)
        : undefined;
      if (
        cached !== undefined ||
        (parserOnlyKey && parserOnlyResults.has(parserOnlyKey))
      ) {
        return (cached as { result: WorkerDispatchResult<T> }).result;
      }
      const response = await (parserOnlyKey
        ? (parserOnlyInFlight.get(parserOnlyKey) ??
          (() => {
            const request = callbacks
              .dispatchToPool(msg)
              .then((result) => {
                cacheParserOnlyResult(parserOnlyKey, result);
                return result;
              })
              .finally(() => {
                parserOnlyInFlight.delete(parserOnlyKey);
              });
            parserOnlyInFlight.set(parserOnlyKey, request);
            return request;
          })())
        : callbacks.dispatchToPool(msg));
      const result = (response as { result: WorkerDispatchResult<T> }).result;
      return result;
    },

    getTopologyStatus: (): WorkerTopologyStatus => ({
      enabled: true,
      dataOwner: { active: available },
      requestPool: { size: callbacks.poolSize, active: available },
      resourceLoader: callbacks.hasResourceLoader
        ? { active: available }
        : null,
      compilation: {
        active: available,
        poolSize: callbacks.compilationPoolSize,
      },
      dispatchedCount,
      coordinatorOnlyTypes: [...COORDINATOR_ONLY_TYPES],
    }),

    createBatchIngestionDispatcher() {
      return async (sessionId: string, entries: BatchIngestEntry[]) => {
        logger.debug(
          () =>
            '[WorkerDispatch] → dataOwner: WorkspaceBatchIngest ' +
            `(session=${sessionId}, entries=${entries.length})`,
        );
        const message = new WorkspaceBatchIngest({ sessionId, entries });
        injectTraceContextIntoMessage(
          message as unknown as Record<string, unknown>,
        );
        return callbacks.sendBatch(message);
      };
    },

    createCrossFileEnrichmentDispatcher() {
      return async (fileUris: string[]) => {
        let resolved = 0;
        let failed = 0;
        for (const uri of fileUris) {
          try {
            const msg = new DispatchCrossFileEnrichment({
              textDocument: { uri },
            });
            injectTraceContextIntoMessage(
              msg as unknown as Record<string, unknown>,
            );
            await callbacks.dispatchToPool(msg);
            resolved++;
          } catch {
            failed++;
          }
        }
        return { resolved, failed };
      };
    },

    createWorkspaceLoadSessionDispatcher() {
      return async (msg: {
        _tag: 'BeginWorkspaceLoadSession' | 'DrainDeferredReferences';
        sessionId?: string;
      }) => {
        if (msg._tag === 'BeginWorkspaceLoadSession' && msg.sessionId) {
          return sendTracedToDataOwner(
            new BeginWorkspaceLoadSession({ sessionId: msg.sessionId }),
          );
        } else if (msg._tag === 'DrainDeferredReferences') {
          return sendTracedToDataOwner(
            new DrainDeferredReferences({ sessionId: msg.sessionId }),
          );
        }
        return Promise.resolve();
      };
    },

    createDataOwnerCompileDispatcher() {
      return async (params: {
        sessionId: string;
        entries: Array<{
          uri: string;
          content: string;
          languageId: string;
          version: number;
        }>;
        traceContext?: string;
      }) => {
        const result = await sendTracedToDataOwner(
          new WorkspaceBatchCompileOnDataOwner(params),
        );
        return result as {
          compiledCount: number;
          errorCount: number;
          elapsedMs: number;
          workerCount: number;
        };
      };
    },

    ensureCanonicalSymbolDetail(params: {
      uri: string;
      content: string;
      documentVersion: number;
      requiredDetailLevel: SymbolCollectionLevel;
    }) {
      const key = JSON.stringify([
        params.uri,
        params.documentVersion,
        params.content,
        params.requiredDetailLevel,
      ]);
      const existing = canonicalDetailCompilesInFlight.get(key);
      if (existing) return existing;
      const compile = sendTracedToDataOwner(
        new CompileDocument({
          uri: params.uri,
          content: params.content,
          languageId: 'apex',
          version: params.documentVersion,
          priority: 'high',
          detailLevel: params.requiredDetailLevel,
        }),
      ).finally(() => {
        if (canonicalDetailCompilesInFlight.get(key) === compile) {
          canonicalDetailCompilesInFlight.delete(key);
        }
      });
      canonicalDetailCompilesInFlight.set(key, compile);
      return compile;
    },

    async queryDataOwner(method: string, params: unknown): Promise<unknown> {
      switch (method) {
        case 'EnsureSymbolDetail': {
          const ensure = params as {
            uri: string;
            content: string;
            documentVersion: number;
            requiredDetailLevel: SymbolCollectionLevel;
          };
          return this.ensureCanonicalSymbolDetail(ensure);
        }
        case 'QuerySymbolSubset': {
          const pqs = params as {
            uris?: string[];
            includeEntries?: boolean;
          };
          return sendTracedToDataOwner(
            new QuerySymbolSubset({
              uris: pqs.uris ?? [],
              includeEntries: pqs.includeEntries,
            }),
          );
        }
        case 'AwaitSymbolReadiness': {
          const par = params as {
            uri?: string;
            version?: number;
            timeoutMs?: number;
          };
          return sendTracedToDataOwner(
            new AwaitSymbolReadiness({
              uri: par.uri ?? '',
              version: par.version ?? 0,
              timeoutMs: par.timeoutMs ?? 0,
            }),
          );
        }
        case 'UpdateSymbolSubset': {
          const pus = params as {
            uri: string;
            documentVersion: number;
            enrichedSymbolTable: unknown;
            enrichedDetailLevel:
              'public-api' | 'protected' | 'private' | 'full';
            semanticEnrichment?: boolean;
            sourceWorkerId: string;
            sourceContentFingerprint?: string;
          };
          return sendTracedToDataOwner(
            new UpdateSymbolSubset({
              uri: pus.uri,
              documentVersion: pus.documentVersion,
              enrichedSymbolTable: pus.enrichedSymbolTable,
              enrichedDetailLevel: pus.enrichedDetailLevel,
              semanticEnrichment: pus.semanticEnrichment,
              sourceWorkerId: pus.sourceWorkerId,
              ...(pus.sourceContentFingerprint === undefined
                ? {}
                : { sourceContentFingerprint: pus.sourceContentFingerprint }),
            }),
          );
        }
        case 'InstallSObjectArtifacts': {
          const pis = params as {
            artifacts: MissingArtifactPayload[];
            originUri?: string;
          };
          return sendTracedToDataOwner(
            new InstallSObjectArtifacts({
              artifacts: pis.artifacts,
              originUri: pis.originUri,
            }),
          );
        }
        case 'ResolveDepUris': {
          const prd = params as { classNames?: string[] };
          return sendTracedToDataOwner(
            new ResolveDepUris({
              classNames: prd.classNames ?? [],
            }),
          );
        }
        case 'ResolveDependentUris': {
          const prd = params as { uri: string; symbolName?: string };
          return sendTracedToDataOwner(
            new ResolveDependentUris({
              uri: prd.uri,
              symbolName: prd.symbolName,
            }),
          );
        }
        case 'CheckMemberConflicts': {
          const cmc = params as {
            definingTypeFqn: string;
            newName: string;
            memberKind: 'field' | 'method';
            isRenamedMemberPrivate: boolean;
            currentName?: string;
            signature?: string[];
            isStatic?: boolean;
          };
          return sendTracedToDataOwner(
            new CheckMemberConflicts({
              definingTypeFqn: cmc.definingTypeFqn,
              newName: cmc.newName,
              memberKind: cmc.memberKind,
              isRenamedMemberPrivate: cmc.isRenamedMemberPrivate,
              currentName: cmc.currentName,
              signature: cmc.signature,
              isStatic: cmc.isStatic,
            }),
          );
        }
        case 'FindOccurrenceCandidates': {
          return sendTracedToDataOwner(new FindOccurrenceCandidates({}));
        }
        case 'FindReferenceOccurrences': {
          const pfr = params as {
            symbolName: string;
            symbolKind?: string;
            excludeUris: string[];
            readinessBudgetMs?: number;
          };
          return sendTracedToDataOwner(
            new FindReferenceOccurrences({
              symbolName: pfr.symbolName,
              symbolKind: pfr.symbolKind,
              excludeUris: pfr.excludeUris,
              readinessBudgetMs: pfr.readinessBudgetMs,
            }),
          );
        }
        case 'ResolveMethodRenameFamily': {
          const prm = params as {
            definingTypeFqn: string;
            methodName: string;
            signature?: string[];
            isStatic: boolean;
          };
          return sendTracedToDataOwner(
            new ResolveMethodRenameFamily({
              definingTypeFqn: prm.definingTypeFqn,
              methodName: prm.methodName,
              signature: prm.signature,
              isStatic: prm.isStatic,
            }),
          );
        }
        case 'QuerySymbolByName': {
          const pqn = params as {
            name?: string;
            names?: readonly string[];
            namespace?: string;
          };
          return sendTracedToDataOwner(
            new DataOwnerQuerySymbolByName({
              name: pqn.name,
              names: pqn.names,
              namespace: pqn.namespace,
            }),
          );
        }
        case 'DrainDeferredReferences': {
          const drainParams = params as { sessionId?: string } | undefined;
          return sendTracedToDataOwner(
            new DrainDeferredReferences({
              sessionId: drainParams?.sessionId,
            }),
          );
        }
        default:
          throw new Error(`Unknown data-owner query method: ${method}`);
      }
    },

    queryGraphData(params): Promise<unknown> {
      return sendTracedToDataOwner(
        new QueryGraphData({
          type: params.type,
          fileUri: params.fileUri,
          symbolType: params.symbolType,
          includeMetadata: params.includeMetadata,
          includeDiagnostics: params.includeDiagnostics,
        }),
      );
    },

    queryDebuggerMetadata(uri, kind): Promise<unknown> {
      return sendTracedToDataOwner(new QueryDebuggerMetadata({ uri, kind }));
    },
  };
}

/**
 * Create a dispatcher backed by @effect/platform Worker handles.
 *
 * @internal Exported for in-package use by `LCSAdapter` and for unit tests;
 * not part of the stable public API and may change without notice.
 */
export function makeWorkerDispatcher(
  topology: WorkerTopology,
  logger: LoggerInterface,
  getDocumentContent?: (uri: string) => string | undefined,
  getDocumentVersion?: (uri: string) => number | undefined,
  invalidateSemanticDiagnostics?: DispatcherCallbacks['invalidateSemanticDiagnostics'],
) {
  return createDispatcher(
    {
      sendToDataOwner: (msg) =>
        Effect.runPromise(executeDataOwnerRpc(topology.dataOwner, msg)),
      dispatchToPool: (msg) =>
        Effect.runPromise(executeRequestPoolRpc(topology.requestPool, msg)),
      sendBatch: (msg) =>
        Effect.runPromise(
          topology.dataOwner.WorkspaceBatchIngest(msg),
        ) as Promise<{ processedCount: number }>,
      poolSize: topology.requestPoolSize,
      hasResourceLoader: topology.resourceLoader !== null,
      compilationPoolSize: topology.compilationPoolSize,
      getDocumentContent,
      getDocumentVersion,
      invalidateSemanticDiagnostics:
        invalidateSemanticDiagnostics ??
        ((event) => {
          void Effect.runPromise(
            getDiagnosticRefreshService().invalidateSemanticDiagnostics({
              ...event,
              canAffectDiagnostics: true,
            }),
          );
        }),
    },
    logger,
  );
}

/** Dispatch a schema-specific data-owner request without widening its payload. */
function executeDataOwnerRpc(
  client: RpcClient.FromGroup<typeof DataOwnerWorkerRpcGroup>,
  request: DataOwnerRequest,
): Effect.Effect<unknown, unknown> {
  return Match.typeTags<DataOwnerRequest, Effect.Effect<unknown, unknown>>()({
    WorkerRemoteStdlibWarmup: client.WorkerRemoteStdlibWarmup,
    DataOwnerPreloadStandardNamespaces:
      client.DataOwnerPreloadStandardNamespaces,
    QuerySymbolSubset: client.QuerySymbolSubset,
    AwaitSymbolReadiness: client.AwaitSymbolReadiness,
    UpdateSymbolSubset: client.UpdateSymbolSubset,
    InstallSObjectArtifacts: client.InstallSObjectArtifacts,
    ResolveDepUris: client.ResolveDepUris,
    ResolveDependentUris: client.ResolveDependentUris,
    WorkspaceBatchIngest: client.WorkspaceBatchIngest,
    WorkspaceBatchCompileOnDataOwner: client.WorkspaceBatchCompileOnDataOwner,
    BeginWorkspaceLoadSession: client.BeginWorkspaceLoadSession,
    DrainDeferredReferences: client.DrainDeferredReferences,
    QueryGraphData: client.QueryGraphData,
    QueryDebuggerMetadata: client.QueryDebuggerMetadata,
    DataOwnerQuerySymbolByName: client.DataOwnerQuerySymbolByName,
    CheckMemberConflicts: client.CheckMemberConflicts,
    FindOccurrenceCandidates: client.FindOccurrenceCandidates,
    FindReferenceOccurrences: client.FindReferenceOccurrences,
    ResolveMethodRenameFamily: client.ResolveMethodRenameFamily,
    CompileDocument: client.CompileDocument,
    DispatchDocumentOpen: client.DispatchDocumentOpen,
    DispatchDocumentChange: client.DispatchDocumentChange,
    DispatchDocumentSave: client.DispatchDocumentSave,
    DispatchDocumentClose: client.DispatchDocumentClose,
    DispatchFilesDeleted: client.DispatchFilesDeleted,
    DispatchFilesRenamed: client.DispatchFilesRenamed,
    DispatchFilesCreated: client.DispatchFilesCreated,
    DispatchUriSchemeEvicted: client.DispatchUriSchemeEvicted,
  })(request);
}

/** Dispatch an LSP request through its schema-specific request-pool RPC. */
function executeRequestPoolRpc(
  client: RpcClient.FromGroup<typeof RequestPoolWorkerRpcGroup>,
  request: LspRequestMessage,
): Effect.Effect<unknown, unknown> {
  return Match.typeTags<LspRequestMessage, Effect.Effect<unknown, unknown>>()({
    WorkerRemoteStdlibWarmup: client.WorkerRemoteStdlibWarmup,
    DispatchHover: client.DispatchHover,
    DispatchDefinition: client.DispatchDefinition,
    DispatchCompletion: client.DispatchCompletion,
    DispatchSignatureHelp: client.DispatchSignatureHelp,
    DispatchCodeAction: client.DispatchCodeAction,
    DispatchReferences: client.DispatchReferences,
    DispatchRename: client.DispatchRename,
    DispatchPrepareRename: client.DispatchPrepareRename,
    DispatchImplementation: client.DispatchImplementation,
    DispatchDocumentSymbol: client.DispatchDocumentSymbol,
    DispatchSemanticTokens: client.DispatchSemanticTokens,
    DispatchFoldingRange: client.DispatchFoldingRange,
    DispatchCodeLens: client.DispatchCodeLens,
    DispatchDiagnostic: client.DispatchDiagnostic,
    DispatchCrossFileEnrichment: client.DispatchCrossFileEnrichment,
    DispatchGenericLspRequest: client.DispatchGenericLspRequest,
    EvictFiles: client.EvictFiles,
  })(request);
}

/**
 * Create a dispatcher backed by the transport-isolated interface.
 */
export function makeTransportDispatcher(
  topology: TransportTopology,
  logger: LoggerInterface,
  getDocumentContent?: (uri: string) => string | undefined,
  getDocumentVersion?: (uri: string) => number | undefined,
  invalidateSemanticDiagnostics?: DispatcherCallbacks['invalidateSemanticDiagnostics'],
) {
  return createDispatcher(
    {
      sendToDataOwner: (msg) =>
        Effect.runPromise(topology.transport.send(topology.dataOwner, msg)),
      dispatchToPool: (msg) =>
        Effect.runPromise(
          topology.transport.dispatch(topology.requestPool, msg),
        ),
      sendBatch: (msg) =>
        Effect.runPromise(
          topology.transport.send(topology.dataOwner, msg),
        ) as Promise<{ processedCount: number }>,
      poolSize: topology.requestPool.size,
      hasResourceLoader: topology.resourceLoader !== null,
      compilationPoolSize: topology.compilationPoolSize,
      getDocumentContent,
      getDocumentVersion,
      invalidateSemanticDiagnostics:
        invalidateSemanticDiagnostics ??
        ((event) => {
          void Effect.runPromise(
            getDiagnosticRefreshService().invalidateSemanticDiagnostics({
              ...event,
              canAffectDiagnostics: true,
            }),
          );
        }),
    },
    logger,
  );
}

// ---------------------------------------------------------------------------
// Typed dispatch param interfaces
// ---------------------------------------------------------------------------

/** Params shape for document mutation dispatches (open/change/save/close). */
interface DocumentEventParams {
  readonly document?: {
    readonly uri: string;
    readonly languageId?: string;
    readonly version?: number;
    readonly getText?: () => string;
  };
  readonly textDocument?: { readonly uri: string; readonly version?: number };
  readonly text?: string;
  readonly sessionEpoch?: number;
}

type SemanticTokensParams = EnrichmentParams & {
  readonly semanticTokenLegend: {
    readonly tokenTypes: readonly string[];
    readonly tokenModifiers: readonly string[];
  };
};

/** Params shape for position-based enrichment dispatches. */
interface PositionBasedParams {
  readonly textDocument: { readonly uri: string };
  readonly position: { readonly line: number; readonly character: number };
  readonly context?: { readonly includeDeclaration: boolean };
  readonly content?: string;
  readonly workspaceIncompleteReasons?: readonly WorkspaceIncompleteReason[];
}

/** Params shape for document-only enrichment dispatches (symbols, lenses). */
interface DocumentOnlyParams {
  readonly textDocument: { readonly uri: string };
}

type EnrichmentParams = PositionBasedParams | DocumentOnlyParams;

// ---------------------------------------------------------------------------
// Shared message builders (used by both dispatcher variants)
// ---------------------------------------------------------------------------

function buildDataOwnerMessage(
  type: LSPRequestType,
  params: unknown,
): DataOwnerRequest {
  const p = params as DocumentEventParams;
  switch (type) {
    case 'documentOpen':
      return new DispatchDocumentOpen({
        uri: p.document?.uri ?? p.textDocument?.uri ?? '',
        languageId: p.document?.languageId ?? 'apex',
        version: p.document?.version ?? 0,
        content: p.document?.getText?.() ?? p.text ?? '',
        sessionEpoch: p.sessionEpoch,
      });
    case 'documentChange':
      return new DispatchDocumentChange({
        uri: p.document?.uri ?? p.textDocument?.uri ?? '',
        version: p.document?.version ?? 0,
        // Full-text sync: the change event carries the entire updated document,
        // so document.getText() is the authoritative post-change content. The
        // data-owner stores this as the file's text (served to rename
        // candidate discovery) rather than a blank placeholder (W-23272674).
        content: p.document?.getText?.() ?? p.text ?? '',
        sessionEpoch: p.sessionEpoch,
      });
    case 'documentSave':
      return new DispatchDocumentSave({
        uri: p.document?.uri ?? p.textDocument?.uri ?? '',
        version: p.document?.version ?? 0,
        content: p.document?.getText?.() ?? p.text ?? '',
        sessionEpoch: p.sessionEpoch,
      });
    case 'documentClose':
      return new DispatchDocumentClose({
        uri: p.document?.uri ?? p.textDocument?.uri ?? '',
        sessionEpoch: p.sessionEpoch,
      });
    case 'filesDeleted':
      return new DispatchFilesDeleted({ uris: fileOperationUris(params) });
    case 'filesCreated':
      return new DispatchFilesCreated({ uris: fileOperationUris(params) });
    case 'filesRenamed':
      return new DispatchFilesRenamed({
        files: (
          (params as { files?: Array<{ oldUri: string; newUri: string }> })
            .files ?? []
        ).map(({ oldUri, newUri }) => ({ oldUri, newUri })),
      });
    case 'uriSchemeEvicted':
      return new DispatchUriSchemeEvicted({
        scheme: (params as { readonly scheme: string }).scheme,
      });
    default:
      throw new Error(`No data-owner mapping for request type: ${type}`);
  }
}

function fileOperationUris(params: unknown): string[] {
  return ((params as { files?: Array<{ uri: string }> }).files ?? []).map(
    (file) => file.uri,
  );
}

function buildCompileMessage(
  type: LSPRequestType,
  params: unknown,
): CompileDocument {
  const p = params as DocumentEventParams;
  const uri = p.document?.uri ?? p.textDocument?.uri ?? '';
  const content = p.document?.getText?.() ?? p.text ?? '';
  const version = p.document?.version ?? p.textDocument?.version ?? 0;
  const languageId = p.document?.languageId ?? 'apex';
  const priority = type === 'documentOpen' ? 'high' : 'high';
  const trigger =
    type === 'documentOpen'
      ? 'didOpen'
      : type === 'documentChange'
        ? 'didChange'
        : 'didSave';
  return new CompileDocument({
    uri,
    content,
    languageId,
    version,
    priority,
    sessionEpoch: p.sessionEpoch,
    trigger,
  });
}

/**
 * Short-lived identity for a deferred lifecycle compilation.
 *
 * Versions restart after close, so URI and version alone do not identify the
 * live source snapshot. The source content is transport data but also protects
 * a reopened version from joining the ended session's in-flight compile.
 */
function lifecycleCompileKey(request: CompileDocument): string {
  return JSON.stringify([
    request.uri,
    request.version,
    request.sessionEpoch,
    request.content,
  ]);
}

function buildLspRequestMessage(
  type: LSPRequestType,
  params: unknown,
  getDocumentContent?: (uri: string) => string | undefined,
  getDocumentVersion?: (uri: string) => number | undefined,
): LspRequestMessage {
  const p = params as EnrichmentParams;
  const documentVersion = getDocumentVersion?.(p.textDocument.uri);
  switch (type) {
    case 'hover':
      return new DispatchHover({
        textDocument: { uri: p.textDocument.uri },
        position: (p as PositionBasedParams).position,
        content: getDocumentContent?.(p.textDocument.uri),
        documentVersion,
      });
    case 'completion': {
      const c = p as PositionBasedParams & {
        context?: { triggerKind: number; triggerCharacter?: string };
      };
      return new DispatchCompletion({
        textDocument: { uri: c.textDocument.uri },
        position: c.position,
        content: getDocumentContent?.(c.textDocument.uri),
        documentVersion,
        ...(c.context ? { context: c.context } : {}),
      });
    }
    case 'definition':
      return new DispatchDefinition({
        textDocument: { uri: p.textDocument.uri },
        position: (p as PositionBasedParams).position,
        content: getDocumentContent?.(p.textDocument.uri),
        documentVersion,
      });
    case 'signatureHelp': {
      const s = p as PositionBasedParams & { context?: unknown };
      return new DispatchSignatureHelp({
        textDocument: { uri: s.textDocument.uri },
        position: s.position,
        content: getDocumentContent?.(s.textDocument.uri),
        documentVersion,
        ...(s.context !== undefined ? { context: s.context } : {}),
      });
    }
    case 'codeAction': {
      const a = p as {
        textDocument: { uri: string };
        range: {
          start: { line: number; character: number };
          end: { line: number; character: number };
        };
        context?: unknown;
      };
      return new DispatchCodeAction({
        textDocument: { uri: a.textDocument.uri },
        range: a.range,
        content: getDocumentContent?.(a.textDocument.uri),
        ...(a.context !== undefined ? { context: a.context } : {}),
      });
    }
    case 'references': {
      const r = p as PositionBasedParams;
      return new DispatchReferences({
        textDocument: { uri: r.textDocument.uri },
        position: r.position,
        context: {
          includeDeclaration: r.context?.includeDeclaration ?? false,
        },
        // The pool worker's DispatchReferences handler maps the cursor to a
        // symbol via its local document; carry the live text so its storage
        // isn't empty (same as documentSymbol). Without it find-references
        // returns [] on the pool.
        content: getDocumentContent?.(r.textDocument.uri),
        ...(r.workspaceIncompleteReasons !== undefined
          ? { workspaceIncompleteReasons: r.workspaceIncompleteReasons }
          : {}),
      });
    }
    case 'rename': {
      const rn = p as PositionBasedParams & { newName: string };
      return new DispatchRename({
        textDocument: { uri: rn.textDocument.uri },
        position: rn.position,
        newName: rn.newName,
        workspaceEditCapabilities: extractWorkspaceEditCapabilities(
          LSPConfigurationManager.getInstance().getClientCapabilities(),
        ),
        // Same as DispatchReferences: the pool worker resolves the cursor to a
        // symbol via its local document, so carry the live text or the rename
        // scan finds nothing on the pool.
        content: getDocumentContent?.(rn.textDocument.uri) ?? rn.content,
      });
    }
    case 'prepareRename': {
      // W-23631080: prepareRename dispatches to the pool worker just like rename,
      // carrying the live document text so the worker can parse the cursor file
      // standalone and resolve the local under the cursor.
      const prepareRename = p as PositionBasedParams;
      return new DispatchPrepareRename({
        textDocument: { uri: prepareRename.textDocument.uri },
        position: prepareRename.position,
        content:
          getDocumentContent?.(prepareRename.textDocument.uri) ??
          prepareRename.content,
      });
    }
    case 'implementation':
      return new DispatchImplementation({
        textDocument: { uri: p.textDocument.uri },
        position: (p as PositionBasedParams).position,
        content: getDocumentContent?.(p.textDocument.uri),
      });
    case 'documentSymbol':
      return new DispatchDocumentSymbol({
        textDocument: { uri: p.textDocument.uri },
        // documentSymbol re-compiles from the document text on the pool worker
        // (it does not read the dataOwner symbol graph), so it must carry the
        // live text — same as hover/completion. Omitting it left the pool
        // worker with no document to compile and returned an empty outline on
        // cold open.
        content: getDocumentContent?.(p.textDocument.uri),
        documentVersion: documentVersion ?? 0,
      });
    case 'semanticTokens':
      const semanticTokens = p as SemanticTokensParams;
      return new DispatchSemanticTokens({
        textDocument: { uri: semanticTokens.textDocument.uri },
        content: getDocumentContent?.(semanticTokens.textDocument.uri) ?? '',
        documentVersion: documentVersion ?? 0,
        semanticTokenLegend: semanticTokens.semanticTokenLegend,
      });
    case 'foldingRange':
      return new DispatchFoldingRange({
        textDocument: { uri: p.textDocument.uri },
        content: getDocumentContent?.(p.textDocument.uri) ?? '',
        documentVersion: documentVersion ?? 0,
      });
    case 'codeLens':
      return new DispatchCodeLens({
        textDocument: { uri: p.textDocument.uri },
        content: getDocumentContent?.(p.textDocument.uri),
      });
    case 'diagnostics':
      return new DispatchDiagnostic({
        textDocument: { uri: p.textDocument.uri },
        content: getDocumentContent?.(p.textDocument.uri),
      });
    case 'crossFileEnrichment':
      return new DispatchCrossFileEnrichment({
        textDocument: { uri: p.textDocument.uri },
      });
    default:
      return new DispatchGenericLspRequest({
        requestType: type,
        params: p,
      });
  }
}
