# Apex Language Server

A web worker-based language server that can run in both browser and Node.js environments, consolidating functionality from multiple packages into a single solution.

## Overview

This package provides an Apex Language Server with a single shared codebase and two thin entry points: a Node.js server (`server.node.ts`, launched by the desktop extension as a child process over stdio) and a browser Web Worker server (`server.ts`). It provides:

- Full language server capabilities in both browser and Node.js environments
- Web worker-based architecture for optimal performance
- Platform-agnostic implementation that works in any JavaScript runtime

## Architecture

### Web Worker Foundation

The language server is built around a web worker architecture that provides:

- **Platform Independence**: Shared server logic runs on Node.js (`worker_threads` via `@effect/platform-node`) and in the browser (nested Web Workers via `@effect/platform-browser`)
- **Non-blocking Operations**: Language server operations don't block the main thread
- **Isolated Context**: Server runs in its own isolated context for better security and performance
- **Message-based Communication**: Uses standardized message passing for client-server communication

### Internal Worker Topology

When worker dispatch is enabled, the coordinator owns routing and the LSP
connection. It communicates with role-scoped Effect RPC clients; workers only
receive the operations their role owns:

- **Data owner (one worker):** authoritative workspace and faux-SObject symbol
  graph. It processes document lifecycle events, workspace ingestion, symbol
  queries, and symbol write-backs. Lifecycle dispatch first stores the exact
  live buffer and version, then acknowledges the notification. The
  version-bound compilation and graph commit continue asynchronously; requests
  that require current semantic data wait for that commit through coordinator
  readiness rather than blocking the lifecycle queue. Identical in-flight
  lifecycle snapshots (URI, version, editor-session epoch, and content) share
  compilation while each notification is still stored. The extra identity is
  required because LSP versions restart after a close. Before parser work
  begins, the owner skips a request whose version or editor session is no
  longer current. Lifecycle compiles commit full-detail canonical tables, so
  graph-backed references and non-local rename retain method-body occurrences
  from open documents.
- **Request pool (one or more workers):** parallel, request-scoped LSP work
  such as hover, completion, definition, diagnostics, folding ranges,
  references, and rename. Parser-only live-buffer requests, including folding
  ranges, carry the current document content and version to the worker. These
  workers fetch workspace symbols from the data owner rather than owning a
  complete graph. An unchanged local cursor table may be reused only when it
  has no unresolved cross-file references; otherwise the worker refreshes from
  the authoritative data-owner graph. For a live cursor request that needs a
  higher detail level, the request worker first asks the data owner to promote
  the exact URI, version, and content snapshot through its compilation pool.
  The coordinator coalesces matching promotions; the request worker reloads the
  canonical table and compiles locally only if it remains insufficient. The
  coordinator coalesces concurrent
  parser-only document-symbol, semantic-token, and folding-range requests for
  the same current document version. It retains up to 64 completed results, clears
  them for document lifecycle and file mutations, and keys semantic-token
  results by the negotiated token legend as well as the document version.
- **Resource loader (one worker, when configured):** read-only standard Apex
  library access. Other workers reach it through coordinator-mediated RPC. The
  coordinator also handles `apexlib/resolve` as a coordinator-only request,
  reading virtual standard-library document content directly from this worker
  before the editor renders a definition target.
- **Compilation pool (owned by the data owner):** compiler-only workers used
  for bounded parallel compilation. Their RPC contract accepts initialization
  and compilation operations only.

Code Lens is a low-priority editor decoration. It reads the currently committed
local symbol subset and does not trigger a separate full-detail compilation for
an open or changed buffer. Consequently, a cold or newly changed large file can
briefly have no lenses until its normal asynchronous compilation commits and the
editor requests lenses again.

The coordinator must not transform symbol data: mutations and reconciliation
remain with the data owner, request-result processing remains in the request
pool, and standard-library data remains with the resource loader. Large
parser-owned RPC payloads use native structured clone rather than JSON round
trips. Boundaries send plain-data symbol-table views; a receiving worker restores
local runtime helpers, such as `TypeInfo` namespace accessors, when it rehydrates
a view as a `SymbolTable`.

### Desktop Tracing

On desktop, the VS Code extension owns an ephemeral loopback OTLP/HTTP
collector. It supplies the collector URL during server initialization, and the
coordinator and Node workers export completed spans to `POST /v1/traces`.
The extension replays those spans through its configured Salesforce SDK sinks.
Spans are not transported over LSP; selected LSP request payloads carry only
W3C trace context for parentage. Browser workers do not use the collector.
Compilation workers emit nested `compiler.compile` and
`compiler.serializeSymbols` spans. The lifecycle owner records their aggregate
compilation and serialization durations on `interactive.compile.commit`.
Lifecycle spans include the document URI, version, editor-session epoch, and
`didOpen`/`didChange`/`didSave`/`didClose` event. Interactive compile spans
record their scheduling trigger and distinguish `compiled` from skips for a
missing, stale, or already-current version.
Workspace ingestion and compilation chunk spans include the file URI, version,
when the chunk contains exactly one file.

Diagnostic request spans distinguish a newly started calculation from a request
that joined an identical in-flight calculation. They record the report kind and
diagnostic item count, semantic lifecycle stage, and outstanding prerequisite
count. The detached `diagnostic.prerequisiteEnrichment` child span records the
document URI, version, requested detail level, and whether prerequisite work
changed state or attempted and accepted a data-owner write-back. A refresh is
requested only after that version-checked write-back is accepted; a rejected
attempt invalidates the completed prerequisite entry so a later pull can retry.
The data owner rejects a write-back whose table was built from another version
or from text other than its stored text. The coordinator also requests a
refresh when the data owner commits the lifecycle compile for the document's
live version, since a pull that ran before that commit returned parser
diagnostics only.
Each prerequisite execution is additionally traced as
`diagnostic.prerequisite.run`, with the document URI and version. Detached
prerequisite work captures the active W3C Effect trace context and threads it
through `DiagnosticProcessingService` and
`PrerequisiteOrchestrationService` to `LayerEnrichmentService`. When layer
enrichment runs its internal Effect, it reapplies that context through worker
tracing. Its spans therefore remain descendants of
`diagnostic.prerequisite.run`, rather than becoming a separate trace. This is
coarse-grained instrumentation only; it does not record document contents or
semantic identifiers. Browser tracing hooks remain no-ops, so this propagation
does not add browser tracing or exporter behavior.

For detached diagnostic prerequisite runs, `PrerequisiteOrchestrationService`
further splits the work into
`prerequisiteOrchestration.inspectState`, `prerequisiteOrchestration.enrichFiles`,
`prerequisiteOrchestration.resolveCrossFile`, and
`prerequisiteOrchestration.stabilizeRevision`. These spans identify only the
URI, request type, revision-loop iteration, and requested detail level where
applicable.

Layered enrichment records coarse child spans for its table preparation,
compilation, symbol-table write, and cache update:
`layerEnrichment.prepareTable`, `layerEnrichment.compileLayered`,
`layerEnrichment.addSymbolTable`, and `layerEnrichment.updateCache`.
They identify the document URI and version. The compilation span also records
the layer count, target detail level, and whether it reused a cached parse
tree; the symbol-table write records aggregate symbol and reference counts.
`layerEnrichment.compileLayered` additionally records these rounded aggregate
parser/listener measurements:

| Phase | Attributes |
| --- | --- |
| Parse and table preparation | `layerEnrichment.parse_tree_ms`, `layerEnrichment.clear_references_ms`, `layerEnrichment.structure_walk_ms` |
| Layer listeners | `layerEnrichment.listener_public_api_ms`, `layerEnrichment.listener_protected_ms`, `layerEnrichment.listener_private_ms`, `layerEnrichment.listener_full_ms` |
| Full-detail and table maintenance | `layerEnrichment.block_content_walk_ms`, `layerEnrichment.method_block_rebind_ms`, `layerEnrichment.detail_level_update_ms` |
| References and namespaces | `layerEnrichment.reference_collection_ms`, `layerEnrichment.same_file_resolution_ms`, `layerEnrichment.occurrence_collection_ms`, `layerEnrichment.namespace_resolution_ms` |
| Full-listener parser-table mutations | `layerEnrichment.full_listener_symbol_table_add_ms`, `layerEnrichment.full_listener_semantic_symbol_add_count`, `layerEnrichment.full_listener_block_symbol_add_count`, `layerEnrichment.full_listener_reference_add_ms`, `layerEnrichment.full_listener_reference_add_count` |
| Full-listener callback profiles | `layerEnrichment.full_listener_callback_profile`, `layerEnrichment.full_listener_dominant_callback_profile`, `layerEnrichment.full_listener_type_expression_callback_profile` |
| Full-listener type references | `layerEnrichment.type_ref_callback_ms`, `layerEnrichment.type_ref_callback_count`, `layerEnrichment.type_ref_name_and_location_extraction_ms`, `layerEnrichment.type_ref_context_classification_ms`, `layerEnrichment.type_ref_generic_argument_classification_ms`, `layerEnrichment.type_ref_type_declaration_classification_ms`, `layerEnrichment.type_ref_method_return_type_classification_ms`, `layerEnrichment.type_ref_reference_context_determination_ms`, `layerEnrichment.type_ref_reference_context_ancestor_traversal_ms`, `layerEnrichment.type_ref_reference_context_method_resolution_ms`, `layerEnrichment.type_ref_reference_context_type_resolution_ms`, `layerEnrichment.type_ref_reference_context_fallback_method_resolution_ms`, `layerEnrichment.type_ref_reference_context_fallback_type_resolution_ms`, `layerEnrichment.type_ref_current_method_direct_lookup_ms`, `layerEnrichment.type_ref_current_method_scope_fallback_lookup_ms`, `layerEnrichment.type_ref_class_extends_classification_ms`, `layerEnrichment.type_ref_precise_location_construction_ms`, `layerEnrichment.type_ref_reference_construction_ms`, `layerEnrichment.type_ref_local_variable_association_ms`, `layerEnrichment.type_ref_reference_insertion_ms` |
| Full-listener local variables | `layerEnrichment.local_variable_callback_ms`, `layerEnrichment.local_variable_callback_count`, `layerEnrichment.local_variable_parent_context_ms`, `layerEnrichment.local_variable_type_info_ms`, `layerEnrichment.local_variable_statement_duplicate_check_ms`, `layerEnrichment.local_variable_scope_duplicate_check_ms`, `layerEnrichment.local_variable_symbol_creation_ms`, `layerEnrichment.local_variable_annotation_reset_ms` |
| Local-variable symbol creation | `layerEnrichment.local_variable_symbol_creation_validation_ms`, `layerEnrichment.local_variable_symbol_creation_construction_ms`, `layerEnrichment.local_variable_symbol_creation_initializer_inference_ms`, `layerEnrichment.local_variable_symbol_creation_table_insertion_ms`, `layerEnrichment.local_variable_symbol_creation_declaration_reference_ms` |
| Local-variable initializer inference | `layerEnrichment.local_variable_initializer_inference_direct_type_ms`, `layerEnrichment.local_variable_initializer_inference_fallback_reference_scan_ms`, `layerEnrichment.local_variable_initializer_inference_fallback_reference_snapshot_ms`, `layerEnrichment.local_variable_initializer_inference_fallback_chain_filter_ms`, `layerEnrichment.local_variable_initializer_inference_fallback_chain_overlap_ms`, `layerEnrichment.local_variable_initializer_inference_reference_link_ms`, `layerEnrichment.local_variable_initializer_inference_reference_link_lookup_ms`, `layerEnrichment.local_variable_initializer_inference_reference_link_selection_ms` |
| Full-listener expression lists | `layerEnrichment.expression_list_callback_ms`, `layerEnrichment.expression_list_callback_count`, `layerEnrichment.expression_list_call_classification_ms`, `layerEnrichment.expression_list_call_classification_count`, `layerEnrichment.expression_list_active_chain_finalization_ms`, `layerEnrichment.expression_list_active_chain_finalization_count` |
| Full-listener chain finalization | `layerEnrichment.chain_finalization_callback_ms`, `layerEnrichment.chain_finalization_callback_count`, `layerEnrichment.chain_finalization_this_chain_ms`, `layerEnrichment.chain_finalization_this_chain_count`, `layerEnrichment.chain_finalization_base_location_ms`, `layerEnrichment.chain_finalization_right_to_left_analysis_ms`, `layerEnrichment.chain_finalization_final_reference_construction_ms`, `layerEnrichment.chain_finalization_final_reference_insertion_ms`, `layerEnrichment.chain_finalization_method_parameter_attachment_ms`, `layerEnrichment.chain_finalization_base_reference_construction_and_insertion_ms` |
| Chain finalization right-to-left analysis | `layerEnrichment.chain_finalization_right_to_left_node_count`, `layerEnrichment.chain_finalization_right_to_left_node_copy_ms`, `layerEnrichment.chain_finalization_right_to_left_context_narrowing_ms`, `layerEnrichment.chain_finalization_right_to_left_standard_library_check_ms`, `layerEnrichment.chain_finalization_right_to_left_standard_library_check_count`, `layerEnrichment.chain_finalization_right_to_left_variable_scope_check_ms`, `layerEnrichment.chain_finalization_right_to_left_variable_scope_check_count` |
| `BlockContentListener` parser-table mutations | `layerEnrichment.block_content_symbol_table_add_ms`, `layerEnrichment.block_content_semantic_symbol_add_count`, `layerEnrichment.block_content_block_symbol_add_count`, `layerEnrichment.block_content_reference_add_ms`, `layerEnrichment.block_content_reference_add_count` |

An attribute is `0` when its corresponding optional phase does not run. These
measurements are invocation-local aggregates: the two parser-table mutation
groups cover only mutations made by their respective listener during that
`compileLayered` call. Timing attributes are rounded milliseconds. Mutation
count attributes are mutation totals; listener subphase count attributes are
callback or action invocation totals. They do not emit per-symbol,
per-reference, or source-content attributes, and add no compilation behavior.

`layerEnrichment.full_listener_callback_profile` is parser-only, invocation-
local JSON telemetry for the full listener. It is an array of `{ family,
elapsedMs, count }` entries, ordered by descending `elapsedMs`. `family` is one
of `walker`, `declaration`, `scope`, `type`, `call`, `expression`,
`query_dml`, or `other`; `elapsedMs` is rounded aggregate callback-body time,
and `count` is the aggregate callback invocation count. The profile is measured
through a full-listener callback proxy, so it attributes direct callback-body
execution only. It excludes ANTLR traversal dispatch and child traversal that
occurs outside callback bodies.

`layerEnrichment.full_listener_dominant_callback_profile` is a complementary
parser-only, invocation-local JSON profile with the same `{ family, elapsedMs,
count }` entry shape and ordering. It aggregates direct full-listener callbacks
for these dominant subfamilies: `declaration.type`,
`declaration.method_constructor`, `declaration.parameter`,
`declaration.field_property`, `declaration.local_variable`, `query_dml.query`,
`query_dml.from`, and `query_dml.dml`. As with the family profile, `elapsedMs`
is rounded aggregate callback-body time and `count` is the aggregate callback
invocation count; traversal dispatch and traversal outside callback bodies are
excluded.

`layerEnrichment.full_listener_type_expression_callback_profile` is a
parser-only, invocation-local JSON array of `{ callback, elapsedMs, count }`
entries, ordered by descending `elapsedMs`. It contains direct full-listener
callbacks classified in the broad `type` or `expression` families, such as
`enterTypeRef`, `enterTypeArguments`, `enterTypeList`, `enterIdPrimary`,
`enterAssignExpression`, `enterArrayExpression`, `enterCastExpression`, and
`enterExpressionList`. `elapsedMs` is rounded aggregate callback-body time and
`count` is the aggregate callback invocation count. As with the other callback
profiles, it excludes ANTLR traversal dispatch and child traversal outside the
direct callback body.

The local-variable attributes are parser-only, invocation-local aggregates from
the full listener's local-variable declarator callback. They include callback
time and count, plus its parent-context lookup, type construction,
statement- and scope-duplicate checks, symbol creation, and annotation-reset
costs. They exclude fields, parser traversal dispatch, and work outside that
direct callback body.

Symbol-creation attributes break that aggregate into identifier validation,
symbol construction, initializer inference, table insertion, and declaration
reference creation. Initializer-inference attributes separately cover direct
type extraction; the fallback lookup, chained-reference snapshot, and overlap
work; and linking a known type to a reference, including its exact-start lookup
and context selection. A compatibility range query may run after an exact-start
miss, but it is included in the reference-link aggregate rather than emitted as
a source-level identifier measurement. These are parser-only aggregates and
record neither source text nor individual identifiers.

The type-reference attributes are parser-only, invocation-local aggregates from
the full listener's `enterTypeRef` callback. They include callback time and
count, plus time spent extracting the type name and location, classifying the
reference context, constructing a precise location and reference, associating a
local variable when applicable, and inserting the reference. The context
classification aggregate is additionally split around its corresponding parser
helpers: generic-argument classification, type-declaration classification,
method-return-type classification, reference-context determination, and
class-extends classification. Reference-context determination is further split
into parse-tree ancestor traversal; method or type resolution after a matching
ancestor; and fallback method or type resolution when no matching ancestor is
found. Method resolution also separately records its direct current-method
lookup and scope-hierarchy fallback lookup. They exclude ANTLR traversal
dispatch and work outside that direct callback body.

The expression-list attributes are parser-only, invocation-local aggregates
from the full listener's `enterExpressionList` callback. They include its total
callback time and count, time and count for classifying the list through
`isInMethodOrConstructorCall`, and the optional active-chain finalization time
and count. Finalization is recorded only when a method or constructor call has
an active chain scope; the other expression-list measurements are recorded for
every callback invocation. They exclude parser traversal dispatch and work
outside the direct callback body.

The chain-finalization attributes are parser-owned, invocation-local aggregates
from the full listener's `finalizeChainScope` callback. They record total
callback time and count; the time and count for the `this`-chain path; and the
time spent creating the base location, analyzing the chain right-to-left,
constructing and inserting the final reference, attaching that reference as a
method parameter, and constructing and inserting the base reference. The
subphase timings apply only to the paths that execute them. As with the other
parser/listener measurements, they exclude ANTLR traversal dispatch, do not
include semantic identifiers or source content, and add no compilation
behavior.

The right-to-left analysis attributes further break down
`analyzeChainWithRightToLeftNarrowing` and
`narrowContextBasedOnNextNode`. `right_to_left_node_count` counts analyzed
chain nodes; `node_copy_ms` records construction of each narrowed node; and
`context_narrowing_ms` records narrowing the node against the following node.
The standard-library and variable-scope metrics record the elapsed time and
invocation count of their respective checks while narrowing a non-rightmost
node. A standard-library match returns before the variable-scope check, so the
variable-scope count can be lower than the standard-library count. These remain
parser-owned, invocation-local aggregates for `compileLayered`.

Semantic validation re-enters the worker tracing runtime at the asynchronous
diagnostic-service boundary. Each eligible validator then emits a
`diagnostic.validator` child span with its identity, tier, parser-owned
prerequisites, result validity, and error and warning counts. Validators whose
prerequisites are absent are deferred and do not emit a validation span.

`apex.environment.symbolStateRecorderDetail` controls semantic-state diagnostic
capture: `off` disables it, `summary` records cheap transition facts, and
`full` additionally captures whole-table forensic state. Production defaults to
`off`; development defaults to `summary` unless explicitly configured.
Use `full` only for a short, targeted capture because it retains whole-table
state. The configured detail is propagated to all Node worker roles, including
the compilation pool. A running worker topology receives this value during
initialization, so restart the language server after changing it.

### Request Processing Architecture

The language server implements a sophisticated request processing system:

- **Queue-Based Processing**: All LSP requests flow through a priority-based queue system built on Effect-TS
  - Priority levels: Immediate, High, Normal, Low, Background
  - Automatic timeout and retry handling
  - Starvation prevention for low-priority tasks

- **Layered Compilation**: Progressive symbol enrichment with three visibility layers plus a full-detail layer
  - Public API layer: Fast initial processing for immediate feedback
  - Protected layer: Adds protected members for inheritance analysis
  - Private layer: Adds private members
  - Full layer: Adds method-body locals and block contents for complete validation
  - Parse tree reuse eliminates redundant parsing during enrichment

- **Prerequisite Orchestration**: Ensures each request has required data
  - Verifies document exists in storage
  - Ensures symbol table exists and has required enrichment level
  - Automatically triggers layered enrichment when needed
  - Diagnostics return parser results from the current snapshot immediately; semantic enrichment runs in the background and requests a diagnostic refresh
  - A syntax-incomplete parse returns only parser diagnostics; it does not
    schedule enrichment, cross-file resolution, or semantic validation until
    the document is reparsed without syntax errors

- **Two-Tier Semantic Validation**: Split validation for performance
  - TIER 1 (IMMEDIATE): <500ms, same-file only, runs on every keystroke (44 validators)
  - TIER 2 (THOROUGH): 2-5s, may load artifacts, runs on save (12 validators)

### Key Components

#### 1. Server Entry Points (`server.ts`, `server.node.ts`)

- `server.ts` (web) calls `startApexWebWorker` (`server/webWorkerServer.ts`), which creates the LSP connection with `BrowserMessageReader` and `BrowserMessageWriter`
- `server.node.ts` (desktop) calls `startApexNodeServer` (`server/nodeServer.ts`), which uses `createConnection(ProposedFeatures.all)` over stdio
- Both hand the connection to `LCSAdapter`

#### 2. Worker Entry Points (`worker.platform.ts`, `worker.platform.web.ts`)

- Node (`worker_threads`) and browser entry points for the internal workers
- Share role logic through `worker.platform.shared.ts` and the role RPC handlers (`dataOwnerWorkerRpc.ts`, `requestPoolWorkerRpc.ts`, `resourceLoaderWorkerRpc.ts`)
- Coordinator-side spawning and routing live in `server/WorkerCoordinator.ts`

#### 3. Storage

- `LCSAdapter` initializes `ApexStorageManager` with the in-memory `ApexStorage` from `@salesforce/apex-lsp-compliant-services`

#### 4. LCS Adapter (`server/LCSAdapter.ts`)

- Core adapter that connects LSP protocol handlers to the processing services
- Registers all LSP request handlers (diagnostics, hover, completion, etc.)
- Routes requests through LSPQueueManager for priority-based processing
- Manages server lifecycle and capabilities negotiation

#### 5. Logging System

- Both entry points install `UniversalLoggerFactory` from `@salesforce/apex-lsp-shared` and create a logger bound to the LSP connection
- Internal workers post `WorkerLogMessage` to the coordinator, which forwards them to the LSP logger

### Request Flow

When a client sends an LSP request, it flows through the system as follows:

```
Client (Editor)
  ↓ LSP Request (e.g., textDocument/diagnostic)
LSP Connection (stdio on desktop, Web Worker messages on web)
  ↓
LCSAdapter (connection.languages.diagnostics.on)
  ↓
LSPQueueManager.submitDiagnosticsRequest() → submitRequest('diagnostics', params, {priority: Normal})
  ↓ Queue Scheduling (priority-based)
  ↓ Coordinator readiness confirms current document state before request-pool diagnostics run, so they skip duplicate document-cache polling.
ServiceRegistry → DiagnosticProcessingService
   ↓
Return parser diagnostics from the current snapshot
   ↓
For a syntax-incomplete parse, return the parser-only result. Otherwise,
enqueue prerequisite enrichment
   ├─ Verify document in storage
   ├─ Get/compile symbol table
   └─ Enrich to required detail level (if needed)
   ↓
Request workspace/diagnostic/refresh
   ↓
Client sends next textDocument/diagnostic pull
   ↓
DiagnosticProcessingService.processDiagnostic()
   ├─ TIER 1 Validation (44 validators, <500ms)
   └─ TIER 2 Validation (12 validators, 2-5s)
   ↓
Map semantic results to LSP Diagnostic[] and return to Client
```

## Features

- **Architecture**: Single codebase for browser and Node.js environments
- **Web Worker Support**: On web, runs the language server in an isolated Web Worker
- **Platform Independence**: Node.js and browser platform code isolated behind separate entry points
- **Message-based Communication**: Standardized LSP protocol over stdio (desktop) or Web Worker messages (web)
- **In-memory Storage**: In-memory document and symbol storage
- **Enhanced Logging**: Unified logging that reaches the LSP client from the server and its workers
- **Backward Compatibility**: Maintains existing browser storage functionality

## Dependencies

- `vscode-languageserver`: VSCode Language Server implementation (node and browser entry points)
- `vscode-languageserver-textdocument`: Text document handling
- `vscode-languageserver-protocol`: LSP protocol definitions (transitive; includes JSON-RPC)
- `effect`, `@effect/platform-node`, `@effect/platform-browser`: Effect runtime, worker RPC, and platform workers
- `@salesforce/apex-lsp-parser-ast`: Apex parser and AST
- `@salesforce/apex-lsp-compliant-services`: LSP compliant services
- `@salesforce/apex-lsp-shared`: Shared utilities and logging

## Usage

This is an internal workspace package; it is not published to npm. The package has no library API. It exposes two pre-bundled server entry points, which the VS Code extension copies into its own `dist/` at build time:

| Export                            | File                  | Use-case                                                        |
| --------------------------------- | --------------------- | --------------------------------------------------------------- |
| `@salesforce/apex-ls/server.node` | `dist/server.node.js` | Desktop: run as a Node process; speaks LSP over stdio           |
| `@salesforce/apex-ls/server.web`  | `dist/server.web.js`  | Web: load as a classic Web Worker; speaks LSP via `postMessage` |

### Desktop (Node.js)

Launch `dist/server.node.js` as a separate process with a stdio transport (the VS Code extension uses `TransportKind.stdio`; see `apex-lsp-vscode-extension/src/server-config.ts`).

### Web Worker

```typescript
// The worker script starts the server when loaded
const worker = new Worker(serverWebJsUrl, { type: 'classic' });
// Connect an LSP client using BrowserMessageReader/BrowserMessageWriter on `worker`
```

The server spawns its internal workers from `worker.platform.web.js` (`WEB_WORKER_SCRIPT` in `server/WebWorkerUrlResolver.ts`), so serve it alongside `server.web.js`. Send
`initializationOptions.apex.environment.runtimePlatform: 'web'` when initializing
the web server. In a web runtime, the internal worker topology is enabled unless
`apex.experimental.workers.enabled` is explicitly `false`. Send its absolute
asset URL as `apex.environment.workerPlatformWebUrl`; the server uses that URL
instead of deriving one from the parent worker's virtual location. The browser
worker factory fetches this canonical extension asset, then constructs nested
workers from its path on the parent worker's virtual origin to satisfy VS Code
Web's same-origin worker isolation.

## Development

```bash
# Compile TypeScript
npm run compile

# Produce dist/ bundles
npm run bundle

# Run tests (Node / web)
npm run test
npm run test:web
```

### Build and Runtime Modules

The desktop server (`dist/server.node.js`) and its internal Node worker
(`dist/worker.platform.js`) are CommonJS artifacts because the extension and
test harness spawn them through CommonJS. Their esbuild configurations resolve
Effect's ESM export conditions (`import`, `module`, and `default`) and bundle
the resolved modules into those CommonJS artifacts; do not remove those
conditions merely because the output format is CJS.

During extension development, the bundled desktop server is the default. Set
`APEX_LS_DEBUG_USE_INDIVIDUAL_FILES=true` only to launch the individual Node
build for debugging with an ESM-aware loader; its extensionless ESM imports do
not resolve with Node's standard ESM loader.

The Node worker also forces the parser's ANTLR dependency to its CommonJS entry.
This prevents ANTLR's ESM-only `createRequire(import.meta.url)` path from being
emitted into the CommonJS worker bundle. Browser worker bundles remain IIFEs
with browser/worker export conditions.

Browser builds must also alias
`@salesforce/apex-lsp-shared/observability/workerTracing` to its `.browser`
replacement in both the web-server and nested-worker builds. The Node module
uses `@opentelemetry/context-async-hooks`, which must not enter a browser
bundle. W3C `traceparent` parsing and Effect parent-span application live in a
platform-neutral shared module, so parent context remains available to browser
worker code without enabling a collector, exporter, or Node tracing runtime.
Keep the browser bundle test's assertions that the worker source contains
neither `@opentelemetry/context-async-hooks` nor `async_hooks`.

## Server Mode and Capabilities

The language server supports two operational modes (`ServerMode = 'production' | 'development'`):

### Server Modes

- **Production Mode**: Conservative feature set
  - Separate capability sets for web and desktop (`PRODUCTION_WEB_CAPABILITIES`, `PRODUCTION_DESKTOP_CAPABILITIES`)
  - Features that are not production-ready (e.g. completion, diagnostics, rename) are not advertised

- **Development Mode**: Full feature set for development workflows
  - Adds completion, diagnostics, rename, implementation, code actions, and custom Apex capabilities

### Mode Configuration

The server mode is resolved by the VS Code extension (`apex-lsp-vscode-extension/src/utils/serverUtils.ts`) in this order and sent to the server in `initializationOptions.apex.environment.serverMode`:

1. **Environment Variable**: `APEX_LS_MODE=production` or `APEX_LS_MODE=development`
2. **Settings**: `apex.environment.serverMode`
3. **Extension mode**: Based on how VS Code launched the extension

On the server, later settings changes do not override a mode set by `APEX_LS_MODE`.

### Capabilities System

The server uses the platform-agnostic capabilities system from `@salesforce/apex-lsp-shared` (`ApexCapabilitiesManager`, `src/capabilities/ApexLanguageServerCapabilities.ts`), with per-mode capability sets and web/desktop-specific exclusions.

## Web Integration

To integrate this language server into a web-based editor:

1. Build this package (`npm run bundle`) and serve `dist/server.web.js` and `dist/worker.platform.web.js` (the package is internal to this monorepo and not published to npm)
2. Set up the proper message passing between your editor and the language server
3. Configure the editor to use the language server for Apex files
4. Configure server mode based on your application's needs

See the [Language Server Protocol](https://microsoft.github.io/language-server-protocol/) documentation for more details on LSP integration in web environments.

## Bundle Outputs

This package builds pre-bundled artifacts in `dist/` (built by `npm run bundle` from `esbuild.config.ts`); they are consumed inside this monorepo, not published to npm:

| File                     | Format        | Use-case                                        |
| ------------------------ | ------------- | ----------------------------------------------- |
| `server.node.js`         | CommonJS      | Desktop server process (`./server.node` export) |
| `worker.platform.js`     | CommonJS      | Internal Node worker (`worker_threads`)         |
| `server.web.js`          | IIFE (ES2022) | Web Worker server (`./server.web` export)       |
| `worker.platform.web.js` | IIFE (ES2022) | Nested browser worker spawned by the web server |

> **Note** `package.json` declares `"sideEffects": false`.

### Supported Browsers / ECMAScript Target

The browser bundles are transpiled to the `es2022` target. If you need to support older environments, transpile them through your own Babel/ESBuild pipeline.
