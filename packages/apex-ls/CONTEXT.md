# Apex LS Worker Topology

The multi-worker runtime behind the Apex language server. Requests are dispatched
across role-specialized workers over a message-port protocol.

## Language

**Request-pool worker**:
The stateless worker that receives a dispatched LSP request (e.g. references),
assembles a partial local symbol graph, and computes the result. Log prefix
`apex-worker-lspRequest`; dispatch target `requestPool`.
_Avoid_: enrichment worker, pool worker, lspRequest worker

**Data-owner worker**:
The single stateful worker that owns the authoritative workspace graph at
full detail for lifecycle-compiled documents, plus raw file content, and never
evicts. Full lifecycle tables retain member declarations and method-body
occurrences needed by graph-backed queries. Serves symbol-fetch requests,
find-references occurrences (`dataOwner:FindReferenceOccurrences`), rename candidates
(`dataOwner:FindOccurrenceCandidates`), rename checks (`CheckMemberConflicts`,
`ResolveMethodRenameFamily`), and graph-walk dependent discovery
(`dataOwner:ResolveDependentUris`). All its work runs on one serial fiber
(reads drained, then one write), so heavy compute must not run here. Log prefix
`apex-worker-dataOwner`; assistance namespace `dataOwner:`.
_Avoid_: graph owner, symbol store

**Serial fiber**:
The data-owner's single processing loop that handles queued read/write items one
at a time. Any operation blocking it stalls every other data-owner request.

**Lifecycle storage acknowledgment**:
For `didOpen`, `didChange`, and `didSave`, the coordinator first dispatches the
live buffer and version to the data owner and returns after that storage is
accepted. It starts the existing version-bound `CompileDocument` work in the
background, so large-file compilation and cross-file resolution do not hold the
lifecycle queue hostage. The readiness latch resolves only when that compile
commits; semantic requests that need the current version wait on it. Identical
in-flight URI/version pairs share one compile after each notification is stored.
Before parser work begins, the data owner checks that the stored document still
has the requested version; missing or superseded work is skipped and resolves
its readiness latch without compiling.

**Code Lens pending state**:
Code Lens loads the currently committed local symbol subset and never starts a
fallback full-detail compile for the request's live buffer. It can therefore
return no temporary lenses for a cold or newly changed large file while the
normal lifecycle compile is pending. A later editor refresh obtains lenses once
the semantic state has committed.

**Coordinator**:
The language server's main thread (`LCSAdapter`, `LSPQueueManager`, the
worker dispatcher, `CoordinatorAssistanceMediator`, `ResourceLoaderProxy`). It
owns the LSP connection and request queue (priority + timeout), dispatches LSP
requests to workers over the wire, and mediates assistance calls between
workers and the LSP client. On desktop it is the main thread of the server's
own Node child process (launched over stdio by the extension); on web it is the
server Web Worker. It never runs in the VS Code extension host.
_Avoid_: host, dispatcher, mediator

**Web nested-worker URL**:
The web client declares `apex.environment.runtimePlatform: 'web'` and injects
the extension asset URL as `workerPlatformWebUrl`. The coordinator must use
that canonical URL to fetch the extension asset, then construct the data
owner, request pool, and compiler workers from its path on the server worker's
virtual origin. Constructing them from the injected origin is cross-origin;
deriving their path from the server bundle loses the extension asset path.

**Worker boundary**:
The thread split between the coordinator (the server's main thread) and the
workers (each on its own thread), crossed by message-port wire protocol.
Requests go coordinator→worker; assistance calls go worker→coordinator.

**Log reachability (worker → output channel)**:
Effect logs (`Effect.logInfo` etc.) run under the replaced `workerLogger` layer
(`worker.platform.ts` / `worker.platform.web.ts`) post a `WorkerLogMessage` over
the assistance port, which the coordinator forwards to the output channel. Other
log paths (plain `getLogger()`, ad-hoc `Effect.runPromise` with the default
logger) are not wired to the port here; reachability is unverified.

**Worker logic location**:
Rename and find-references logic lives in `lsp-compliant-services`
(`RenameProcessingService`, `ReferencesProcessingService`), reaching the
data-owner through the typed `WorkerAssistancePort` that apex-ls injects in
`ensureRequestServices`. `apex-ls/src/worker/` keeps only worker glue
(`runtimeContext`, `dataOwnerQueue`, `requestTypes`, `crossFileResolution`).

## Dependent discovery

**In-body caller**:
A file that calls the target symbol only inside a method body. Lifecycle tables
compile at full detail and retain member declarations plus method-body
occurrences, stored apart from the table's main references
(`getOccurrenceReferences`) so they never enter the reverse index. So in-body
callers are found from stored tables.

**Stored-table discovery**:
Find-references runs `findOccurrencesInFile` on the data-owner over stored
symbol tables (`FindReferenceOccurrences` / `ReferenceOccurrenceService`). No
source text is read. Stale/missing tables are awaited ~2s, then the result is
reported partial. Partial is telemetry plus a warn log only (LSP has no
incomplete marker); it also covers degraded tables (parse errors), an active
workspace load, a cursor file that parsed with errors, and any coordinator-side
reason (`workspaceIncompleteReasons` on `DispatchReferences`, snapshotted by the
coordinator after its bounded load wait: not loaded, load in flight/failed,
ingestion pending/failed, wait timeout/skipped/cancelled; absent means no
signal). The sweep is one
`dataOwnerRead` item on the serial fiber: `Effect.yieldNow` does not free the
lane, so edit merges wait the whole sweep (under ~250ms at 2000 tables).
Chunking is deferred: a document added between chunks could be missed
unreported.

**Candidate discovery (rename)**:
`FindOccurrenceCandidates` returns ALL stored docs, unfiltered. Rename-only: a
false negative would dangle a reference, so no prefilter.

**Graph-walk discovery**:
Finding callers via `findReferencesTo` over the reverse index. The index holds
same-file body edges, eager supertype edges, and cross-file edges resolved on
demand; body occurrences from public-api compiles are kept out of it
(`resolveDependentUris`, served as `dataOwner:ResolveDependentUris`). Not used by
find-references or rename; still used by go-to-implementation
(`loadDependentsForReferences`) to load implementor and subtype tables into the
request-pool worker.

## Reference resolution

**Reference resolution**:
The final step (`ReferencesProcessingService.resolveReferences`): map cursor
position → target symbol, then collect occurrences with `findOccurrencesInFile`
over the cursor file's table and the data owner's stored tables (not the reverse
index). Runs after stored-table discovery.

**Ingest-pending marker**:
Per-URI data-owner record that workspace text was stored by a batch session
whose compile commit has not landed. The client stamps workspace text version 1
on workspace load, so version alone cannot prove a table is current; a marked
file is pending (awaitable while its compile runs, incomplete once its session
failed or ended). Trusted commits (batch commit, `CompileDocument`) pass
`supersede` so their table replaces a higher-versioned leftover.

**Stale table**:
A table whose document version differs from the stored text's version. The
find-references scan drops its ranges and counts the file as incomplete, so the
result is partial rather than wrong.

**Self reference**:
The declaration site of the target symbol. Included as a location when
`context.includeDeclaration` is set, so N genuine call-site references return as
N+1 locations (e.g. 3 references to `geocodeAddresses` → 4 locations).
