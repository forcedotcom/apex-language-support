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
public-api detail (method bodies stripped) plus all raw file content, and never
evicts. Serves symbol-fetch requests, the find-references/rename candidate
prefilter (`dataOwner:FindOccurrenceCandidates`), rename checks
(`CheckMemberConflicts`, `ResolveMethodRenameFamily`), and graph-walk dependent
discovery (`dataOwner:ResolveDependentUris`). All its work runs on one serial
fiber (reads drained, then one write), so heavy compute must not run here. Log prefix
`apex-worker-dataOwner`; assistance namespace `dataOwner:`.
_Avoid_: graph owner, symbol store

**Serial fiber**:
The data-owner's single processing loop that handles queued read/write items one
at a time. Any operation blocking it stalls every other data-owner request.

**Coordinator**:
The language server's main thread (`LCSAdapter`, `LSPQueueManager`, the
worker dispatcher, `CoordinatorAssistanceMediator`, `ResourceLoaderProxy`). It
owns the LSP connection and request queue (priority + timeout), dispatches LSP
requests to workers over the wire, and mediates assistance calls between
workers and the LSP client. On desktop it is the main thread of the server's
own Node child process (launched over stdio by the extension); on web it is the
server Web Worker. It never runs in the VS Code extension host.
_Avoid_: host, dispatcher, mediator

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
A file that calls the target symbol only inside a method body. Invisible in the
public-api graph (bodies stripped), so graph-walk discovery cannot find it;
find-references and rename find it through the candidate prefilter plus a
standalone parse.

**Graph-walk discovery**:
Finding callers via `findReferencesTo` over the public-api reverse index
(`resolveDependentUris`, served as `dataOwner:ResolveDependentUris`). Only
surfaces edges that survive body-stripping (type/supertype/signature); misses
in-body callers. No longer used by find-references or rename; still used by
go-to-implementation (`loadDependentsForReferences`) to load implementor and
subtype tables into the request-pool worker.

**Candidate prefilter**:
Phase 1 of find-references and rename. The data owner's
`FindOccurrenceCandidates` (`OccurrenceCandidateService`) tests each stored
document with `textMentionsSymbol` (a case-insensitive word-boundary match on
the target name) and returns matching `{uri, content}` candidates. It only
narrows which files to parse; it decides nothing semantic. Rename sets
`skipTextFilter` to receive every stored document; that variant fails closed
while a workspace-load session is still active.
_Avoid_: content-prefilter discovery

**Standalone candidate scan**:
Phase 2. The request-pool worker parses each candidate on its own and scans
that file's references for genuine usages of the target
(`scanCandidatesForOccurrences`). Candidates are not ingested into the shared
graph.

**Full-detail recompile**:
Recompiling the cursor file at full detail so the target under the cursor
resolves to a name and kind (the data owner serves public-api detail, bodies
stripped). Only the cursor file is recompiled; candidate files are handled by
the standalone scan.

## Reference resolution

**Reference resolution**:
The cursor-to-occurrences pipeline shared by find-references and rename
(`resolveOccurrencesForCursorEffect` in `services/references/occurrenceResolution.ts`):
full-detail recompile of the cursor file → resolve target → candidate
prefilter → standalone candidate scan. `ReferencesProcessingService.resolveReferences`
then maps the occurrences to LSP `Location[]`.

**Self reference**:
The declaration site of the target symbol. Included as a location when
`context.includeDeclaration` is set, so N genuine call-site references return as
N+1 locations (e.g. 3 references to `geocodeAddresses` → 4 locations).
