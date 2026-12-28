# Semantic accuracy during lazy discovery

**Decision:** [ADR 0001](../adr/0001-semantic-accuracy-lazy-loading.md)
**Epic:** Apex LS Semantic Hardening

## Context

The language server intentionally discovers workspace symbols, org SObject
describes, and cross-file dependencies lazily. A request can therefore run
against a parser-current document while semantic dependencies are pending,
unavailable, stale, or represented only by an incomplete placeholder.

That is compatible with accurate diagnostics only when uncertainty remains
explicit. A missing semantic fact is not evidence that customer Apex is
incorrect.

The `ContentVersion` false positives illustrate the failure mode:

```apex
WHERE Id = :contentVersion.Id
link.ContentDocumentId = contentVersion.ContentDocumentId;
```

The server had complete SObject metadata and parser-owned partial receiver
evidence, but did not connect that evidence to the field leaves. It emitted
`field.access.receiver.unresolved`, a visible warning users could not fix.

Related documents:

- [Diagnostic Freshness and File Accuracy Assessment](diagnostic-freshness-and-file-accuracy-assessment.md)
- [Org artifact resolution](org-artifact-resolution.md)
- [Parser-Owned Semantic Resolution Plan](../plans/2026-07-31-parser-owned-semantic-resolution.md)

## Design guidance

### 1. Report only proven semantic defects

Every semantic check has 1 of 3 outcomes:

```ts
type SemanticValidationOutcome =
  | { readonly kind: 'valid' }
  | { readonly kind: 'invalid'; readonly diagnostic: ValidationErrorInfo }
  | {
      readonly kind: 'incomplete';
      readonly reason: IncompleteSemanticReason;
      readonly prerequisites: readonly SemanticPrerequisite[];
    };
```

Names may vary with existing validation APIs; the distinction is mandatory.

| Outcome | Meaning | Normal editor diagnostic |
| --- | --- | --- |
| `valid` | Required facts prove source is valid | None |
| `invalid` | Required facts prove a specific rule violation | Emit the precise diagnostic |
| `incomplete` | Required fact is absent, stale, pending, unavailable, or structurally unlinked | None; retain internal state and schedule/retry only with provenance |

Warnings must be actionable code-quality findings, not a rendering of server
uncertainty. Generic unresolved-receiver/member warnings are internal
observability signals unless an explicit diagnostic-debug mode is introduced.

### 2. Diagnostics are proof-carrying

An `invalid` outcome must retain sufficient parser-owned proof for its class:

| Diagnostic class | Minimum proof |
| --- | --- |
| Missing field | Receiver identity; resolved receiver type; complete member data; field absence |
| Missing method | Receiver/type; applicable hierarchy/candidates; invocation facts sufficient to reject all candidates |
| Inaccessible member | Resolved declaration; access context; hierarchy/modifier/annotation facts |
| Incompatible assignment | Resolved source and target types, including required collection/generic shapes |
| Unresolved type | Exact type reference; authoritative workspace/org/stdlib lookup result when visible reporting is allowed |

If proof is incomplete, return `incomplete`. Do not downgrade an unproved error
to a warning, guess a target, or cascade derivative diagnostics from it.

### 3. Semantic facts remain parser-owned

Semantic identity, scope, receiver chains, types, members, dependencies, and
missing-artifact identifiers must originate from:

- Apex lexer/parser tokens and grammar contexts;
- parser-owned `SymbolReference` and semantic context/ranges;
- symbol tables, lexical scope lookup, resolved references, and xref data;
- stable semantic snapshots produced by those systems.

Raw document text remains valid for parser input, transport, and
position/range mechanics only. Do not use regular expressions, line scans,
`getText()` reconstruction, or other text heuristics as a semantic fallback.

When a parser link is missing but adjacent parser-owned range/reference evidence
exists, bridge it only with an exact structural/range match. The bridge must
resolve through existing lexical and symbol-table APIs. It must never infer a
receiver from text.

### 4. Treat discovery completeness as an explicit state

SObject and artifact state must distinguish at least:

```ts
type SObjectDiscoveryState =
  | { readonly kind: 'unrequested' }
  | { readonly kind: 'pending'; readonly requestedAtRevision: number }
  | { readonly kind: 'placeholder'; readonly version: number }
  | { readonly kind: 'complete'; readonly version: number; readonly ownerUri: string }
  | { readonly kind: 'not-found'; readonly retryAfter: number }
  | { readonly kind: 'unavailable'; readonly reason: 'no-org' | 'auth' | 'catalog' };
```

Equivalent existing representations may remain while this state is introduced.
The observable distinctions are mandatory:

- A placeholder proves an object name is being resolved, never field absence.
- Only complete describe-backed data proves native SObject field membership.
- `not-found` is authoritative only after the configured provider search.
- `unavailable` is not `not-found` and must not become a source diagnostic.
- A same-named standard-library class cannot suppress required org-SObject
  discovery.

### 5. Bind results to a semantic snapshot

Semantic diagnostics are current only for their source and graph state:

```ts
type SemanticSnapshotKey = {
  readonly uri: string;
  readonly sourceVersion: number;
  readonly graphRevision: number;
};
```

For a diagnostic result to be complete:

1. its source version equals the current document version;
2. its graph revision is current for relevant dependencies;
3. no known prerequisite capable of changing the result remains outstanding.

Otherwise represent the result as parser-only, partial, blocked, or incomplete;
never label it complete. A relevant graph mutation invalidates older semantic
results and triggers the existing debounced diagnostic refresh/re-pull flow.
Newer source or graph state always wins over late background work.

### 6. Discovery requests require exact provenance

Every artifact/enrichment request must carry parser-owned provenance:

```ts
type SemanticPrerequisite = {
  readonly kind: 'type' | 'sobject-describe' | 'cross-file' | 'receiver-link';
  readonly reference: SymbolReference;
  readonly origin: {
    readonly uri: string;
    readonly sourceVersion?: number;
  };
  readonly receiverChain?: readonly SymbolReference[];
};
```

Names alone are insufficient. Reject validator-generated, name-only requests.
Deduplication must retain all dependent origins. A resolved, not-found,
unavailable, timeout, or superseded result updates semantic completeness and
allows the affected validation to re-run.

### 7. Preserve worker ownership

- **Coordinator:** route requests, relay results, own LSP refresh; no parsing,
  symbol transformation, or graph mutation.
- **Data owner:** authoritative workspace and SObject graph mutation, merge,
  revision, and write-back ownership.
- **Request-pool workers:** request processing and local transformations over
  fetched snapshots; return/commit enriched results through the data owner.
- **Resource-loader worker:** exclusive owner of standard-library artifacts.

Do not load stdlib caches or `StandardApexLibrary.zip` outside the resource
loader. Do not send completed spans, OTLP payloads, or tracing configuration
over LSP. Use existing worker assistance and extension-owned tracing boundaries.

### 8. New semantic state uses `data-structure-typed`

Any **new** storage for semantic snapshots, tracking, revision indexes,
prerequisites, reverse dependencies, deduplication, caches, queues, or
observability aggregation must use `data-structure-typed`.

| Need | Preferred structure |
| --- | --- |
| Keyed state/index | `HashMap<K, V>` |
| FIFO work | `Queue<E>` |
| Priority work | `PriorityQueue<E>` / `MinPriorityQueue<E>` |
| Ordered keyed traversal | `LinkedHashMap<K, V>` |

Do not introduce native JavaScript `Map` or `Set`, or `Effect.Cache`, for these
new semantic structures. Choose an explicit key, expected lookup complexity,
owner, capacity/TTL, invalidation rule, and teardown point. This decision does
not require unrelated conversion of existing collections.

### 9. Keep incomplete-state observability internal

Record incomplete validation with at least:

```ts
type IncompleteValidationEvent = {
  readonly validatorId: string;
  readonly diagnosticFamily: string;
  readonly reason: IncompleteSemanticReason;
  readonly prerequisiteKinds: readonly SemanticPrerequisite['kind'][];
  readonly uri: string;
  readonly sourceVersion: number;
  readonly graphRevision?: number;
  readonly suppressedFromEditor: boolean;
};
```

Use existing Effect logging/tracing layers in the owning runtime. Bound and
deduplicate any new aggregation store with `data-structure-typed`. Do not log
source text to compensate for missing semantic evidence.

## Decision matrix

| Situation | Editor result | Internal action |
| --- | --- | --- |
| Parser/syntax error | Immediate error | None required |
| Receiver/type/member fully resolved and valid | None | None required |
| Receiver/type fully resolved; field/member absent | Precise error | None required |
| Dependency pending or placeholder only | No semantic diagnostic | Track prerequisite; enrich; refresh |
| Provider unavailable | No speculative member diagnostic | Record unavailable state; retry only after lifecycle/input change |
| Authoritative type not found | Targeted type-reference diagnostic only when policy permits | Bound negative result; avoid derived cascades |
| Parser graph lacks required receiver/member link | No normal diagnostic | Record incomplete/parser-link event; fix parser/reference model |
| New source version or relevant graph revision | Replace stale semantic diagnostics | Cancel/reject obsolete completion; refresh current snapshot |

## Consequences

### Positive

- Problems view contains code defects the server can prove.
- Lazy loading remains responsive without misleading interim warnings.
- Parser/reference defects are measurable internally instead of blamed on users.
- Exact provenance narrows enrichment and makes failures reproducible.
- Revision-bound results prevent stale asynchronous work from surviving edits.
- Explicit data-structure choices protect hot semantic paths.

### Costs

- Validators need an incomplete-result path and proof prerequisites.
- More state transitions and revision tests are required.
- Some diagnostics arrive after enrichment rather than on the first pull.
- Targeted invalidation/revalidation needs bounded dependency tracking.

## Non-goals

- Compiler/deployment parity for every Apex rule.
- Inventing symbols, types, members, or dependencies from source text.
- Making lazy discovery synchronous or loading every org artifact eagerly.
- Publishing internal incompleteness as normal warnings.
- Replacing unrelated existing native collections solely because of this ADR.

## Implementation and verification

Implementation is sequenced in the **Apex LS Semantic Hardening** epic:

1. Define the validation completeness contract.
2. Make diagnostic freshness revision-safe and model SObject completeness.
3. Repair parser-owned receiver/member association gaps.
4. Add provenance-based enrichment and discovery-state regression harnesses.
5. Gate field diagnostics, then method/type/assignment/visibility diagnostics,
   on proof.

Each change must include focused parser/validator tests and affected integration
tests. Minimum transition coverage:

- no metadata → placeholder/pending → complete metadata;
- complete valid member → no diagnostic;
- complete absent member → precise missing-member error;
- authoritative not-found and provider-unavailable outcomes;
- edit or graph-revision change during enrichment;
- parser-link gap such as `:contentVersion.Id` and
  `contentVersion.ContentDocumentId`;
- no raw-text semantic fallback.

## Revisit

Revisit this ADR when a new semantic data source, worker role, diagnostic
transport, or artifact provider is introduced; when evidence needs to cross a
new worker boundary; or when a validator cannot express its prerequisite using
parser-owned provenance.
