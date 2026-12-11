---
name: language-server-architecture
description: Apex Language Server data architecture — type sources, worker topology, and data ownership. Use when working on type resolution, worker communication, resource loading, hover, definition, diagnostics, or any code in apex-ls/src/server/ or apex-parser-ast/src/symbols/.
---

# Language Server Architecture

## Hard Rule: No Raw-Text Semantic Fallbacks

Language features must never scan raw Apex source with regular expressions or
other text heuristics to infer symbols, declarations, types, references,
scopes, members, completion candidates, definitions, or dependency and
missing-artifact names. Semantic results must come from the Apex lexer/parser,
grammar-derived tree walkers, symbol tables, resolved references/xref data, or
a prior stable semantic snapshot.

Raw text may be passed to the parser and used for document transport or
position/range mechanics only. When semantic state is incomplete or stale,
wait, retry, or return an incomplete result; do not invent semantic state from
source text.

## Three Sources of Apex Types

The language server works with three distinct sources of Apex type artifacts:

### 1. Workspace (customer code)
- `.cls`, `.trigger`, `.apex` files authored by the user
- Managed by the **data owner worker** via didOpen/didChange/didSave
- Compiled on-demand by the parser; symbols registered in the symbol graph

### 2. Faux SObject classes
- Files representing fields found in SObjects (Account, Contact, Property__c, etc.)
- Produced by an **external process outside this repository** at the user's request
- Placed at a well-known path in the workspace (`.sfdx/tools/`)
- Presented to the language server using the same document operations as customer code
- Their URI comes from a path the language server controls
- **NOT part of the standard Apex library** — do not confuse with stdlib

### 3. Standard Apex Library (stdlib)
- System.String, System.Assert, Database.QueryLocator, ConnectApi.*, etc.
- Owned exclusively by the **resource loader worker**
- Backed by three read-only precompiled artifacts in `apex-parser-ast/resources/`:
  - `apex-type-registry.pb.gz` — protobuf metadata about stdlib symbols (6112 types, 59 namespaces)
  - `apex-stdlib.pb.gz` — precompiled symbol data
  - `StandardApexLibrary.zip` — source `.cls` files for stdlib classes
- All access to these artifacts MUST go through the resource loader worker

## Worker Topology

```
Coordinator (main thread)
├── Data owner worker      — owns symbol tables for workspace + faux SObject files
├── Request-pool workers (2+) — handle dispatched LSP requests
└── Resource loader worker — owns standard Apex library (read-only)
```

### Data owner worker
- Single worker, source of truth for customer code and faux SObject class symbols
- Receives document lifecycle events (open, change, save, close)
- Serves symbol data to request-pool workers via QuerySymbolSubset
- Accepts write-backs of enriched symbols from request-pool workers

### Request-pool workers
- Pool of workers for parallel LSP request processing
- Get file symbols from data owner, process requests, write back enriched data
- Access stdlib via remote ResourceLoaderService layer (assistance channel → coordinator → resource loader worker)
- Do NOT have local copies of protobuf caches, stdlib ZIP, or GlobalTypeRegistry
- The sync namespace cache (populated during stdlib warmup) is the only local stdlib state
- Cursor-target dependency loading must use parser-owned reference and chain ranges.
  When a member is selected in a multi-node chain, preserve the matching
  enclosing chain as well as the narrowest leaf reference so the chain head's
  owning table can be fetched before missing-artifact resolution. Do not infer
  the receiver from raw source text.

### Resource loader worker
- Single worker, owns all standard Apex library data
- Loads and serves stdlib symbol tables, resolves class FQNs, provides namespace index
- All stdlib access from other workers routes through this worker

### Data-owner compilation pool
- The data owner owns a bounded pool of compiler-only workers for parallel
  compilation.
- Compiler workers do not serve general LSP or symbol-graph requests. Their
  RPC surface contains only initialization and file-compilation operations.

## Worker RPC Contracts

Coordinator-to-worker calls use separate Effect RPC groups, not one broad
message union. Keep each operation in the group for the role that owns its
data and behavior:

- `DataOwnerWorkerRpcGroup` owns workspace graph reads and writes, workspace
  ingestion, document lifecycle operations, and data-owner-only graph queries.
- `RequestPoolWorkerRpcGroup` owns dispatched LSP requests and request-pool
  warmup/ping operations. It must not receive workspace graph mutations.
- `ResourceLoaderWorkerRpcGroup` owns read-only standard-library operations.
- `CompilationWorkerRpcGroup` owns only compiler initialization and
  `CompileApexFile`.

Define an endpoint with `Rpc.make`, reusing the tagged wire request and its
existing success and failure schemas. Register only that role's group with
`RpcServer.make`, and create the coordinator client from the same group with
`RpcClient.make`. Do not add an operation to the catch-all `WorkerRpcGroup`
as a routing shortcut, and do not widen a response to `unknown`; validate
legacy handler results against the endpoint's declared schemas at the RPC
boundary.

## Desktop Tracing Boundary

The desktop VS Code extension owns tracing sinks. When tracing is enabled, it
starts an ephemeral loopback-only OTLP/HTTP collector and passes its URL in
server initialization. The coordinator and Node workers export completed spans
directly to that collector's `POST /v1/traces` endpoint; the extension replays
the received spans through its configured Salesforce SDK sinks.

Never send completed spans, OTLP export payloads, or sink configuration over
LSP. LSP and coordinator-to-worker request payloads may carry only W3C
`traceparent` context, so spans created in another runtime retain parentage.
The collector, replay, exporter selection, and sink lifecycle remain
extension/client-owned. Browser workers do not use the desktop loopback
collector.

## GlobalTypeRegistry

Defined in `apex-parser-ast/src/services/GlobalTypeRegistryService.ts`.

GlobalTypeRegistry is an **in-process, mutable type index** — NOT just a stdlib cache. It tracks types from ALL three sources as they are compiled and registered:

- Stdlib types registered at startup via `ResourceLoader.initializeTypeRegistry()` (`isStdlib: true`)
- User types registered via `ApexSymbolManager.addSymbolTable()` (`isStdlib: false`)
- Provides O(1) cross-file type resolution via `resolveType()`

It is a **module-level singleton** (`globalRegistryInstance`). Each Node.js process gets its own instance:
- **Coordinator process**: populated with stdlib + user types as files are compiled
- **Request-pool workers**: EMPTY — request-pool workers don't compile files or load protobuf caches

When modifying resolution code in `apex-parser-ast/src/symbols/ops/`:
- Code runs on BOTH coordinator and request-pool workers
- Do not remove GlobalTypeRegistry usage — it provides cross-file resolution on the coordinator
- Ensure request-pool worker fallback paths work correctly (they bypass the empty registry)

## Separation of Concerns (Data Ownership Boundaries)

Keep data-handling logic siloed within the component whose responsibility it is. Each layer of the topology has one job:

- **Coordinator** — routing and message passing only. It dispatches requests to the right worker and relays responses. It does NOT transform, enrich, parse, or reshape symbol data; that belongs to the worker that owns the data.
- **Data owner worker** — owns the symbol graph for workspace + faux SObject files. All mutation, merging, and write-back reconciliation of those symbols lives here.
- **Request-pool workers** — process LSP requests against symbols they fetch from the data owner; transformation of request results lives here, not in the coordinator.
- **Resource loader worker** — owns all stdlib access and any reshaping of stdlib artifacts.

Rule of thumb: if you're adding data transformation logic to the coordinator, it's in the wrong place — push it down to the owning worker. A component should only manipulate data it owns.

## LSP Request Routing (DISPATCH_ROUTING)

Defined in `apex-ls/src/server/WorkerCoordinator.ts`.

| Request | Target | Notes |
|---------|--------|-------|
| documentOpen/Change/Save/Close | dataOwner | Document lifecycle |
| hover, completion, definition, diagnostics | requestPool | Cursor requests may load only parser-owned target dependencies; enrichment writes back when applicable |
| code action, code lens, document symbol, implementation, references, rename, signature help, semantic tokens | requestPool | Request-specific preparation and processing |

## Worker Profiling & Debugging

Workers inherit profiling, debug, and heap-size flags from the main process via `WorkerExecArgvBuilder`. Key behaviors:

- **Profiling** (`apex.environment.profilingMode: "full"`): Workers get `--cpu-prof` / `--heap-prof` with role-specific subdirectories (e.g. `<output>/dataOwner/`)
- **Debug** (`apex.debug: "inspect"`): Workers get `--inspect=0` (auto-assigned port). The main process keeps its fixed port (default 6009).
- **Heap size**: `--max-old-space-size` passes through unchanged.
- **Thread naming**: Workers are named `apex-worker-<role>` (visible in Chrome DevTools).
- **Stderr forwarding**: Worker stderr is line-buffered and logged with role labels. Debug port assignments appear in the Output panel.

## Worker Log Reachability

Effect logs (`Effect.logInfo`/`logDebug`/etc.) run under the worker's replaced `workerLogger` layer (`worker.platform.ts`, `worker.platform.web.ts`) post a `WorkerLogMessage` over the assistance port; the coordinator forwards them to the output channel. Reachability of plain `getLogger()` calls or Effects run under an ad-hoc `Effect.runPromise` (default logger) is unverified.

## Key Paths

- Worker entry: `packages/apex-ls/src/worker.platform.ts`
- Worker coordinator: `packages/apex-ls/src/server/WorkerCoordinator.ts`
- Worker RPC definitions: `packages/apex-ls/src/workerRpcContract.ts`
- Role RPC handler layers: `packages/apex-ls/src/{dataOwnerWorkerRpc,requestPoolWorkerRpc,resourceLoaderWorkerRpc}.ts`
- Compiler-only RPC contract: `packages/apex-ls/src/compiler/CompilationWorkerRpc.ts`
- Extension loopback collector: `packages/apex-lsp-vscode-extension/src/observability/spanCollectorService.ts`
- SDK span replay: `packages/apex-lsp-vscode-extension/src/observability/sdkSpanReplay.ts`
- Worker execArgv builder: `packages/apex-ls/src/server/WorkerExecArgvBuilder.ts`
- Assistance mediator: `packages/apex-ls/src/server/CoordinatorAssistanceMediator.ts`
- Symbol resolution ops: `packages/apex-parser-ast/src/symbols/ops/`
- GlobalTypeRegistry: `packages/apex-parser-ast/src/services/GlobalTypeRegistryService.ts`
- Resource loader: `packages/apex-parser-ast/src/utils/resourceLoader.ts`
- Enrichment bootstrap: `packages/lsp-compliant-services/src/workers/WorkerBackendBootstrap.ts`
- Rename/references logic (not in apex-ls workers): `packages/lsp-compliant-services/src/services/{RenameProcessingService,ReferencesProcessingService}.ts`, `rename/`, `cursor/`, `references/`, `dataOwner/{RenameAssistService,OccurrenceCandidateService}.ts`
- Typed `dataOwner:*` assistance port: `packages/lsp-compliant-services/src/services/assistance/WorkerAssistancePort.ts` (injected by apex-ls `ensureRequestServices`)
- Worker glue: `packages/apex-ls/src/worker/{runtimeContext,dataOwnerQueue,requestTypes,crossFileResolution}.ts`
