# Diagnostic Freshness and File Accuracy Assessment

> **Status (2026-12-14):** Partially implemented. Done: queued-enrichment refresh (W-25023964, `PrerequisiteEnrichmentService.ts`), central invalidation for accepted `UpdateSymbolSubset` write-backs, deferred-reference drains and SObject installs (W-25023963, `WorkerCoordinator.ts` `sendTracedToDataOwner` → `DiagnosticRefreshService.invalidateSemanticDiagnostics`), `diagnosticState` freshness (W-25023968), graph analysis removed from Problems (W-25023967), and the `apex/documentSemanticState` active-file status (Recommendation 6, W-25023965). Interactive (lifecycle) compile commits of an observed document now invalidate with reason `lifecycle-compile`. Not done: non-SObject Apex artifact install and validation config changes (the `validation-configuration-change` reason is declared but never emitted). Recommendation 4 is partly covered by the `LSPQueueManager` cold-read gate. For open files it awaits `AwaitSymbolReadiness` at the latest version before pool dispatch, and falls back to the local handler when that fails.

## Purpose

Assess how the Apex VS Code extension can:

- keep document diagnostics accurate and low-noise as language-server state changes;
- communicate how accurate the language server's semantic understanding is for the active file.

The language server intentionally loads and enriches workspace state lazily. That is compatible with accurate diagnostics, but only if a later graph mutation reliably invalidates the diagnostic result produced from the earlier, incomplete state.

## Summary

The server already has the foundations needed for this work:

- pull diagnostics through the LSP diagnostic provider;
- per-document source-version tracking;
- data-owner readiness latches for document symbol state;
- debounced `workspace/diagnostic/refresh` support;
- asynchronous enrichment, dependency resolution, and artifact loading.

Symbol readiness and diagnostic freshness remain separate concepts, but semantic graph commits now cross a centralized invalidation boundary. The coordinator assigns a monotonic invalidation revision after accepted data-owner commits, retains mutations for observed documents, and requests one debounced refresh. W-25023968 adds per-document diagnostic freshness metadata so a cached semantic result is reusable only when its source and semantic graph revisions still match.

The most immediate defect is that queued prerequisite enrichment creates, but does not execute, the Effect that emits `workspace/diagnostic/refresh`. Diagnostics can therefore remain preliminary after that asynchronous enrichment completes. _(Outdated: fixed in W-25023964; `PrerequisiteEnrichmentService.processPrerequisiteEnrichment` now runs `signalEnrichmentComplete()` when diagnostic prerequisites changed state, see `packages/lsp-compliant-services/src/services/PrerequisiteEnrichmentService.ts`.)_

## Current Flow

```mermaid
sequenceDiagram
    participant E as VS Code Extension
    participant C as Coordinator
    participant D as Data Owner
    participant P as Request Worker

    E->>C: didChange version N
    C->>D: Store document and arm readiness N
    D->>D: Compile and merge symbols
    D-->>C: Resolve readiness N
    E->>P: Pull diagnostics
    P->>D: Read current symbol state
    P-->>E: Parser or partial semantic diagnostics
    D->>D: Enrich, resolve refs, or load artifacts
    Note over D,E: Refresh is emitted only on selected paths today
    D-->>E: workspace/diagnostic/refresh
    E->>P: Re-pull diagnostics
```

## Findings

### 1. Queued prerequisite enrichment does not execute the refresh Effect

`LCSAdapter` reads `workspace.diagnostics.refreshSupport` during initialization and configures the refresh service with that value. The refresh service correctly refuses to send `workspace/diagnostic/refresh` unless the client advertised support. The VS Code `LanguageClient` advertises this standard capability at runtime.

Relevant implementation:

- `packages/apex-ls/src/server/LCSAdapter.ts:1698-1705`
- `packages/lsp-compliant-services/src/services/DiagnosticRefreshService.ts:94-109`

`PrerequisiteEnrichmentService` previously created the Effect returned by `signalEnrichmentComplete()` without running it. The queue now executes that Effect only when diagnostic-originated prerequisites changed semantic state; already-satisfied work remains a no-op to prevent a refresh/re-pull loop.

- `packages/lsp-compliant-services/src/services/PrerequisiteEnrichmentService.ts:39-48`
- `packages/lsp-compliant-services/src/services/DiagnosticRefreshService.ts:94-139`
- `packages/apex-lsp-vscode-extension/src/language-server.ts:195-222`

Impact before the fix: queued prerequisite enrichment could update semantic state without causing the client to re-pull diagnostics.

### 2. Initial diagnostics can intentionally be incomplete

`DiagnosticProcessingService` returns cached parser diagnostics promptly. It
queues prerequisite enrichment only after it has retrieved a symbol table for
the current document version; when the table is stale or absent, it records a
pending symbol-table prerequisite and returns parser diagnostics without
semantic validation. Semantic diagnostics are expected on a later refresh pull.
The cache-miss path applies the same rule: a registered table whose
`documentVersion` differs from the document is never validated against the new
text, and no semantic result is recorded for that version. The data owner's
commit of the matching lifecycle compile (`lifecycle-compile`) or the later
accepted write-back triggers the refresh.

- `packages/lsp-compliant-services/src/services/DiagnosticProcessingService.ts:320-344`
- `packages/lsp-compliant-services/src/services/DiagnosticProcessingService.ts:544-563`

This behavior is reasonable for responsiveness. The correctness requirement is that every state transition capable of changing semantic diagnostics must invalidate the earlier result and cause a later re-pull.

### 3. Semantic graph mutations now use a central invalidation boundary

W-25023963 introduced structured invalidation events at data-owner graph commit points. Accepted symbol write-backs, lifecycle compiles of the live document version, deferred-reference drains, SObject artifact installation, and Apex org-artifact compilation assign a graph revision and route through coordinator-owned diagnostic refresh. The service retains document-specific mutations, treats shared graph mutations as workspace-wide, and suppresses refresh when no open or previously diagnosed document can be affected.

- asynchronous document-open and file-open enrichment: `packages/lsp-compliant-services/src/services/PrerequisiteOrchestrationService.ts:441-459`;
- coordinated prerequisite completion: `packages/lsp-compliant-services/src/services/PrerequisiteOrchestrationService.ts:558-565`;
- queued prerequisite enrichment: `packages/lsp-compliant-services/src/services/PrerequisiteEnrichmentService.ts:39-48`;
- background SObject enrichment: `packages/lsp-compliant-services/src/services/SObjectEnrichmentService.ts:219-237`.

The accepted symbol-table write-back remains the general state-commit point:

- `packages/apex-ls/src/worker.platform.shared.ts:3594-3663`. _(Outdated: these lines are now resource-loader init; the `UpdateSymbolSubset` handler is at `worker.platform.shared.ts` ~4059.)_

Remaining coverage to add: validation-affecting configuration changes. Shared SObject artifacts and Apex org artifacts invalidate the workspace graph because their affected consumer documents cannot be narrowed at installation time, including documents that have since closed. Dependent-URI precision can narrow graph-wide invalidations only when it can identify all affected documents.

### 4. Cached document state records semantic diagnostic freshness

`DocumentStateCache` tracks source document version, parser diagnostics, parse tree, symbol detail level, indexing state, and diagnostic freshness metadata:

- `packages/lsp-compliant-services/src/services/DocumentStateCache.ts:39-64`.

The cache stores parser diagnostics separately from thorough semantic diagnostics. Its `diagnosticState` records:

- source version and a monotonic parser-diagnostic revision;
- semantic graph revision for a complete result;
- completeness: `parser`, `partial`, `complete`, or `blocked`;
- an invalidation reason and any outstanding parser-owned prerequisites.

Semantic diagnostics are returned from cache only when both the document version and symbol-manager graph revision exactly match the recorded complete state. A newer document version clears cached parser and semantic diagnostics and their state, including when a metadata-only lifecycle merge does not carry a new diagnostic snapshot. Older document-state merges are rejected, and an older graph completion cannot overwrite a newer graph result.

This preserves immediately useful parser diagnostics while preventing them from being represented as complete semantic results. It also prevents an unchanged source from reusing a result calculated from obsolete semantic state.

A parser snapshot with syntax errors is explicitly syntax-incomplete. Although
parser recovery can retain useful symbol information for editor features, pull
diagnostics return only its parser diagnostics, record a `partial` state blocked
on semantic prerequisites, and do not queue enrichment, cross-file resolution,
or semantic validation. That uncertainty remains until an error-free reparse
replaces the snapshot.

### 5. Readiness is deterministic in workers and local diagnostics await parser state by event

The data owner has per-URI, per-version readiness latches. They distinguish current, stale, timeout, and no-pending-compile outcomes:

- `packages/apex-ls/src/worker/dataOwnerQueue.ts:165-273`;
- `packages/apex-ls/src/worker.platform.shared.ts:3334-3439`. _(Outdated: the `AwaitSymbolReadiness` handler is now at `worker.platform.shared.ts` ~3960.)_

When local diagnostic processing races document open, `DocumentStateCache` now waits for the exact parser snapshot through an event-driven, URI-and-version waiter. It retains a bounded timeout, then follows the normal parser-owned compilation path if no matching snapshot arrives:

- `packages/lsp-compliant-services/src/services/DiagnosticProcessingService.ts:280-318`.

This removes cache polling while preserving parser-owned behavior on timeout. Worker requests continue to use data-owner readiness latches before dispatch.

### 6. Workspace readiness does not communicate active-file accuracy

The extension exposes only broad server states such as starting, loading, ready, stopped, and error:

- `packages/apex-lsp-vscode-extension/src/status-bar.ts:202-303`.

The server emits only a workspace-wide ingestion-complete notification:

- `packages/apex-ls/src/server/LCSAdapter.ts:1286-1298`.

The server already has finer per-file state through readiness latches, document versions, and detail levels. The extension does not receive a supported summary of that state.

Impact: a workspace-wide `Ready` state can imply more certainty than the language server has for the active document.

### 7. Graph-analysis signals are excluded from document diagnostics

Graph-derived circular-dependency warnings and high-impact informational messages are available through dependency/dependent actions and the graph surface, not pull diagnostics. `DiagnosticProcessingService` returns parser and validator results only:

- `packages/lsp-compliant-services/src/services/DiagnosticProcessingService.ts:371-739`.

This keeps the Problems view focused on source-correctness findings and avoids graph-analysis noise.

## Target Model

Track source freshness, semantic completeness, and diagnostic freshness independently.

```mermaid
stateDiagram-v2
    [*] --> TextCurrent
    TextCurrent --> Parsing: didOpen didChange didSave
    Parsing --> ParserCurrent: parser snapshot stored
    ParserCurrent --> SymbolCurrent: source version graph merged
    SymbolCurrent --> Enriching: dependencies or detail needed
    Enriching --> SemanticallyCurrent: graph revision settled
    SemanticallyCurrent --> DiagnosticsCurrent: diagnostics calculated

    Parsing --> TextCurrent: superseded edit
    SymbolCurrent --> TextCurrent: superseded edit
    Enriching --> TextCurrent: superseded edit
    DiagnosticsCurrent --> Enriching: dependency graph mutation
```

`DiagnosticsCurrent` should mean all of the following:

- diagnostic source version equals the current document version;
- diagnostics were calculated against the relevant current semantic graph revision;
- no known prerequisite that can affect this document remains outstanding;
- when those conditions cannot be satisfied, the result is explicitly marked parser-only, partial, or blocked rather than represented as complete.
- a syntax-incomplete parse is parser-only and cannot be promoted through
  semantic enrichment or validation.

This model must remain parser-owned. Source text may be transported to the parser and used for ranges, but no raw-text fallback may infer symbols, dependencies, or semantic diagnostic facts.

## Recommendations

### 1. Execute the queued-enrichment refresh Effect

Run the Effect returned by `DiagnosticRefreshService.signalEnrichmentComplete()` after queued prerequisite enrichment succeeds. Keep the server guard: it is required by the LSP protocol and supports clients that do not implement refresh.

Required verification:

- regression test proves queued enrichment results in `workspace/diagnostic/refresh` after the debounce window;
- existing service tests retain guard and debounce coverage.

### 2. Introduce a semantic diagnostic invalidation service

Evolve the current refresh service from an enrichment-specific signal into a mutation-driven invalidation boundary. It should receive structured events containing at least:

- affected URI;
- document version;
- semantic graph revision or generation;
- mutation reason;
- whether the mutation can affect document diagnostics.

Centralize notification at graph commit points rather than relying on every caller to remember to signal manually.

Initial commit points:

- accepted `UpdateSymbolSubset` write-backs;
- interactive compile commits;
- successful deferred-reference draining at workspace-load completion;
- successful missing Apex artifact installation;
- successful SObject artifact installation;
- configuration changes that affect validation.

The LSP refresh request remains workspace-scoped. The service should nevertheless track affected URIs so it can suppress refreshes that cannot affect an open or previously diagnosed document.

### 3. Track diagnostic freshness in `DocumentStateCache` — completed in W-25023968

`DocumentStateCache` now uses a compact `diagnosticState` rather than treating cached parser diagnostics as a semantic result. It records:

- source document version;
- parser diagnostic revision;
- semantic graph revision used to calculate the result;
- completeness: `parser`, `partial`, `complete`, or `blocked`;
- invalidation reason;
- outstanding prerequisite categories, if any.

It caches semantic diagnostics only when source version and graph revision match current state, and rejects stale background completions after an edit or a newer graph commit. Diagnostic processing records parser-only, partial, and blocked results while prerequisites are pending or unavailable, then records a complete result after thorough validation.

### 4. Use readiness latches for diagnostic requests

Before thorough semantic diagnostics run, use the existing deterministic `AwaitSymbolReadiness` mechanism for the requested document version.

When readiness times out or is superseded:

- return the most recent parser-owned diagnostic snapshot;
- classify the result as partial or blocked;
- rely on semantic mutation invalidation to cause a later re-pull.

Completed in W-25023968: local fallback diagnostics await the exact cache version through `DocumentStateCache.waitForDiagnostics`; the timeout path follows the normal parser-owned compilation path.

### 5. Separate correctness diagnostics from analysis output

Completed: high-impact symbol messages are outside normal document diagnostics and remain available through the graph surface and dependency/dependent actions.

Circular-dependency messages are also excluded from Problems. Reintroduce either signal only if it becomes an actionable parser- or symbol-backed language problem with a precise range.

### 6. Report active-file semantic accuracy to the extension

Completed in W-25023965: `apex/documentSemanticState` supplies server-owned
active-document lifecycle updates to a separate extension language-status item.
The item is created only after initialization confirms
`capabilities.experimental.documentSemanticStateProvider.enabled === true`.
It remains distinct from workspace ingestion readiness.

Add a server-to-client notification, for example `apex/documentSemanticState`, for active or open Apex documents. It should report server-owned facts only:

- URI and document version;
- lifecycle stage;
- current detail level;
- currentness;
- unresolved prerequisite count and category.

Use a separate active-document language-status detail from the existing workspace ingestion state:

| Server state                               | Suggested status                            |
| ------------------------------------------ | ------------------------------------------- |
| Compile pending for current source         | `Analyzing current version`                 |
| Parser complete, semantic work outstanding | `Syntax checked; semantic analysis pending` |
| Semantic graph current                     | `Semantically current`                      |
| Dependency or artifact unavailable         | `Analysis incomplete: dependency loading`   |
| Newer edit superseded work                 | `Analysis stale: newer edit pending`        |

The UI must be observational. It must not infer semantic state from document text.
Opening or editing the current version can report `compiling`; a save without a
version change must not replace a settled status with `compiling`.

For each URI, the extension retains the newest server-reported document version
and ignores a later-arriving notification for an older version. This prevents a
late lifecycle notification from regressing the active-file status from the
current document's parser or semantic state to an obsolete one. For the same
version, it also ignores a lower-progress lifecycle stage. It clears retained
state when the document closes or the language server restarts, so a reopened
document or a new server session can begin again at version 1.

## Test Plan

Add end-to-end tests for the semantic state transition contract, not only unit tests for debounce behavior.

W-25023966 adds integration coverage for parser-first diagnostics followed by
an accepted-enrichment refresh and re-pull, rejects a version-N write-back after
a version-N+1 edit, and verifies refresh/re-pull behavior after shared SObject
artifact installation, Apex org-artifact compilation, and deferred-reference
draining. Accepted Apex org artifacts invalidate the workspace graph because
their affected consumer documents cannot be narrowed at installation time.
Extension unit coverage also verifies that an older
`apex/documentSemanticState` notification cannot replace the status retained
for a newer document version.

1. Initialization captures the client refresh capability and configures diagnostic refresh only when the diagnostic provider is enabled.
2. A document-open enrichment triggers one debounced refresh and returns the accurate semantic result on re-pull.
3. A re-pulled diagnostic request with already-satisfied prerequisites does not schedule another refresh.
4. A version-N enrichment completing after a version-N+1 edit is rejected and cannot make stale diagnostics current.
5. A metadata-only version-N+1 document-state merge invalidates version-N parser diagnostics rather than relabeling them as current.
6. Deferred-reference draining after workspace batch ingestion invalidates diagnostics for dependent files.
7. Apex org-artifact compilation and SObject artifact installation invalidate relevant diagnostics.
8. The active-editor status distinguishes workspace ingestion completion from semantic currentness for that document.
9. Regression coverage proves graph-analysis findings do not appear in pull diagnostics or invoke dependency analysis.

## Delivery Order

1. Execute the queued document-open enrichment refresh Effect and prove that diagnostic-originated queued work does not form a refresh loop.
2. Add an integration test covering one asynchronous enrichment scenario and diagnostic re-pull.
3. Centralize semantic-mutation invalidation and refresh signaling.
4. Completed: add explicit diagnostic freshness metadata to document state (W-25023968).
5. Route diagnostic requests through deterministic readiness.
6. Completed in W-25023965: add active-file semantic status in the extension.
7. Completed: remove graph-analysis findings from pull diagnostics while retaining them on graph and dependency-analysis surfaces.

The first two items validate the dropped queued-enrichment Effect and the resulting single diagnostic re-pull. The remaining work makes diagnostics and file-accuracy reporting durable as lazy loading, artifact resolution, and cross-file analysis continue to evolve.

## Worker Topology

In the worker-enabled topology, diagnostic processing runs in a request-pool worker while `prerequisiteEnrichment` is coordinator-only. The request worker therefore does not queue the coordinator-only task. Instead, it performs diagnostic prerequisites locally, awaits an accepted version-checked data-owner write-back, then requests the coordinator-owned debounced refresh through the assistance channel. This keeps graph authority and the LSP connection on their owning processes.

The write-back is version- and source-checked. The worker only sends a table
whose own `documentVersion` is the claimed version, with a `textFingerprint` of
the text it compiled; layered enrichment never layers new text onto a table
from another version. The data owner rejects a write-back whose table version
or source fingerprint does not match its stored document, so a request worker
holding the owner's previous table cannot overwrite the new version's compile.

If the data owner rejects the write-back, the worker invalidates the completed prerequisite entry for that URI and document version. A later diagnostic pull can then rerun prerequisites and retry the authoritative commit; it does not request a refresh until a write-back is accepted.

The follow-up runs on an independent worker runtime rather than the request Effect scope, which closes when the parser-owned diagnostic response is serialized. This ensures returning the initial response cannot interrupt enrichment, the accepted write-back, or the subsequent refresh signal.

### Lifecycle tracing

Tracing makes this asynchronous hand-off observable without changing the
parser-owned response path. Lifecycle spans include the URI, document version,
editor-session epoch, and the `didOpen`, `didChange`, `didSave`, or `didClose`
event. Interactive compilation records its trigger and whether it compiled or
skipped missing, superseded, or already-current work.

Diagnostic spans mark whether a pull started or joined the in-flight work and
record the report kind, item count, diagnostic lifecycle stage, and outstanding
prerequisite count. The detached `diagnostic.prerequisiteEnrichment` span
records the document URI, version, requested detail level, whether prerequisites
changed, and whether a write-back was attempted and accepted. These attributes
distinguish an intentionally parser-first response from a failed or rejected
follow-up commit.

Each detached prerequisite run also captures its active W3C Effect trace
context. `DiagnosticProcessingService` passes it through
`PrerequisiteOrchestrationService` to `LayerEnrichmentService`, which reapplies
it when running its internal Effect through worker tracing. The resulting
`layerEnrichment.*` spans are therefore children of
`diagnostic.prerequisite.run`. Browser tracing hooks are intentionally no-ops;
this propagation adds no browser tracing or exporter behavior.

The worker tracer also creates child spans for each coordinated diagnostic
phase: `prerequisiteOrchestration.inspectState`,
`prerequisiteOrchestration.enrichFiles`,
`prerequisiteOrchestration.resolveCrossFile`, and
`prerequisiteOrchestration.stabilizeRevision`. They record only the URI,
request type, revision-loop iteration, and, for enrichment, requested detail
level.
