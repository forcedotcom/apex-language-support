# Semantic diagnostics require proof, not discovery guesses

The Apex language server loads workspace symbols, SObject describes, and
cross-file dependencies lazily. Semantic validators therefore return `valid`,
`invalid`, or `incomplete`: publish a normal diagnostic only for a proven
defect; retain incomplete state internally until parser-owned prerequisites are
resolved, unavailable, superseded, or authoritatively absent.

Semantic facts and enrichment requests must come from parser/lexer contexts,
symbol tables, resolved references, and stable semantic snapshots. Raw source
text is never a semantic fallback. Results are current only for their document
source version and relevant semantic graph revision. New semantic tracking,
snapshot, prerequisite, deduplication, cache, queue, reverse-dependency, and
observability structures use `data-structure-typed`, not native `Map`/`Set` or
`Effect.Cache`.

## Considered Options

- **Emit unresolved receiver/type warnings:** rejected. They turn normal lazy
  discovery and parser-link defects into user-visible, non-actionable noise.
- **Eagerly load all workspace and org metadata:** rejected. It harms startup,
  network, memory, and multi-org behavior; it cannot remove all parser-link
  uncertainty.
- **Treat missing facts as incomplete until proven otherwise:** accepted. It
  keeps Problems proof-backed while preserving precise provenance for targeted
  enrichment, refresh, and internal diagnosis.

## Consequences

- Missing-field/method, visibility, and assignment diagnostics need explicit
  proof prerequisites; unavailable proof produces no normal editor diagnostic.
- SObject state distinguishes placeholder/pending, complete, not-found, and
  unavailable. A placeholder never proves a field absent.
- Relevant graph changes invalidate stale semantic diagnostics and trigger a
  refresh/re-pull for the current snapshot.
- Worker ownership remains unchanged: data owner mutates workspace/SObject
  state, request workers process snapshots, resource loader owns stdlib, and
  coordinator routes plus refreshes.
- Incomplete validation is internally observable, bounded, and deduplicated;
  it is not rendered as a generic user warning.

See the [semantic accuracy design guide](../design/semantic-accuracy-lazy-discovery.md)
for state types, decision matrix, verification, and epic delivery order.
