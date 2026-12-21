# Large-file resolution: performance discussion

## Purpose

Record the PR #925 trade-off before further optimization. The PR improves
large-file processing, but its initial resolver changes altered bindings needed
by language features. Follow-up work must preserve established parser/symbol
semantics and measure comparable workloads.

## Revisions compared

| Revision       | Meaning                                |
| -------------- | -------------------------------------- |
| `main`         | Baseline before PR #925                |
| Original PR    | PR head `7f95c0ad` before review fixes |
| Corrected tree | Original PR plus Kyle's review fixes   |

## Measured workload

Fixture: `packages/apex-parser-ast/test/fixtures/performance/large-files/HugeService.cls`.

Measured path:

1. `VisibilitySymbolListener('public-api')` compilation
2. reference collection
3. `ApexReferenceResolver.resolveSameFileReferences`

This approximates the document-open/public-symbol path. It does **not** measure
cross-file graph resolution, missing-artifact loading, diagnostics, or a full
LSP request.

The benchmark currently runs in Vitest's module runner. Vitest reports module
export-getter overhead, so use relative results only; do not treat the absolute
numbers as release-performance claims.

## Before/after result

| Revision       |        Mean | Samples |            Relative to `main` |
| -------------- | ----------: | ------: | ----------------------------: |
| `main`         | 1,108.50 ms |       6 |                      baseline |
| Original PR    |   893.94 ms |       7 | 19.4% faster; 214.56 ms saved |
| Corrected tree | 1,004.62 ms |       6 |  9.4% faster; 103.88 ms saved |

The correction costs about 110.68 ms/file relative to the original PR result.
It retains about 48% of the original latency reduction relative to `main`.

The separate full-compilation benchmark had only 2 expensive samples per
revision and high relative error. It is not suitable for a before/after claim.

## Why `parser-play` appears faster

`~/parser-play` is not an equivalent semantic workload:

- parses each file into a serializable CST
- extracts declarations and `typeRef` nodes
- resolves a type with a case-insensitive workspace `Map` lookup
- leaves stdlib, SObjects, lexical values, member chains, overloads, inherited
  members, diagnostics, document versions, and cache coordination out of scope

This repository maintains parser-owned symbol/reference tables and supports
editor operations. Its cross-file path also resolves graph edges, chained
members, inherited methods, loaded type tables, and potentially missing
artifacts.

`parser-play` is useful as a possible workspace declaration-index baseline. It
is not a correctness or performance baseline for LSP semantic resolution.

## Correctness constraints restored after review

The original PR made these behavior changes; the corrected tree restores them.

### Chain-head lookup

`Helper.run()` and similar chains must retain `SymbolTable.lookup` semantics.
The original replacement used a case-insensitive variable resolver with a
file-wide field/property fallback. It could bind a type-looking chain head to
an unrelated value:

```apex
class A { Integer helper; }
class Helper { static void run() {} }
// Helper.run() must bind Helper to the class, not A.helper.
```

The same issue could bind `System.debug()` to a later local `system` variable.

### Qualified same-file variable types

The original PR excluded variable types with a namespace field. That prevented
same-file qualified types from resolving their members:

```apex
Outer.Inner value = new Outer.Inner();
value.go();
```

`value.go()` must resolve when `Outer.Inner` is a same-file type.

### Scope hierarchy

Index-backed scope lookup must retain `SymbolTable.getScopeHierarchy`
parent traversal. A range-only sorted scope list differs on parser-recovered
trees and is not an acceptable unannounced resolution-policy change.

### Diagnostic freshness

An incomplete symbol table blocks semantic diagnostic prerequisites only when:

- request type is `diagnostics`; and
- table metadata version equals the current cached document version.

Other editor features may enrich recovered declarations. A stale incomplete v1
table must not block a clean v2 parser snapshot.

## Current cost model: hypotheses, not CPU attribution

No CPU profile has attributed exact milliseconds. Likely costs:

| Area                   | Work                                                            | Discussion point                                          |
| ---------------------- | --------------------------------------------------------------- | --------------------------------------------------------- |
| Parse + tree walks     | ANTLR lex/parse; structure/symbol/reference walks               | Baseline cost before resolution                           |
| Symbol/reference model | symbols, scopes, locations, IDs, chain nodes                    | Required by editor features; not present in `parser-play` |
| Index build            | IDs, names, parents, declaration lines, references by line      | Setup cost traded for faster repeated lookup              |
| Scope index            | each block added to every source line in its range              | Possible time/memory hotspot for broad nested scopes      |
| Same-file resolution   | each reference; sometimes each chain node                       | Context correction, lexical lookup, type/member binding   |
| Exact lookup           | lexical ancestry, root fallback, child fallback                 | Must match prior `SymbolTable.lookup` behavior            |
| Cross-file resolution  | graph edges, chain members, inherited methods, artifact loading | Separate workload; not included in the table above        |

## Initial walk profile: `HugeService`

One local, instrumented document-open/public-symbol sample, run 3 times with
reference resolution disabled. It times ANTLR walker calls, not parsing,
listener construction, resolver work, or symbol-table work outside callbacks.
Use it for prioritization only, not as a stable benchmark.

| Pass                                  | Root walks |             Nested walks | Inclusive total | Exclusive total | Mean exclusive/root walk |
| ------------------------------------- | ---------: | -----------------------: | --------------: | --------------: | -----------------------: |
| Structure listener                    |          3 |                        0 |        84.17 ms |        84.17 ms |                 28.06 ms |
| Visibility listener                   |          3 | 4,038 reference subtrees |       386.07 ms |       346.14 ms |                115.38 ms |
| Reference collector                   |          3 |                        0 |       225.33 ms |       225.33 ms |                 75.11 ms |
| References-only block content         |          3 | 8,367 reference subtrees |       280.34 ms |       154.52 ms |                 51.51 ms |
| Nested references under visibility    |          0 |                    4,038 |        39.92 ms |        39.92 ms |                        — |
| Nested references under block content |          0 |                    8,367 |       125.81 ms |       125.81 ms |                        — |

Observed walk total: about 325.1 ms/root compilation, excluding parse and
same-file resolution. Visibility is the largest full walk; block-content nested
reference walks are the clearest avoidable traversal overhead.

### Walk sequence

`CompilerService.compile()` with a `VisibilitySymbolListener`, references, and
default body occurrences runs:

1. `StructureListener`: block hierarchy
2. `VisibilitySymbolListener`: declaration symbols
3. `ApexReferenceCollectorListener`: declaration/body references
4. references-only `BlockContentListener`: body occurrence references into a
   scratch table
5. `ApexReferenceResolver`: same-file resolution; not a parse-tree walk

Comments add an optional full-tree walk.

### Consolidation assessment

| Candidate                                           | Likely value                                           | Constraint / risk                                                                                                                                                                                                                                                    |
| --------------------------------------------------- | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Structure + visibility                              | Medium: removes ~28 ms/root walk                       | Visibility needs stable blocks for ownership. A composite listener can call structure hooks before visibility hooks on enter and reverse order on exit; preserve ordering and recovered-tree behavior.                                                               |
| Visibility + top-level reference collector          | Medium: removes ~75 ms/root walk                       | Visibility currently performs 4,038 type-reference subtree walks, then the collector revisits those nodes. A composite listener could own one reference collector and set parent context from active declaration scope. Prevent duplicates; preserve ranges/context. |
| Reference collector + references-only block content | Medium: removes ~52 ms/root walk and nested traversals | They overlap but differ: block content captures occurrence-only body call sites into a scratch table. A combined traversal needs a separate occurrence sink and explicit ownership rules.                                                                            |
| Remove nested reference subtree walks               | High-confidence first target: ~55 ms/root sample       | Visibility and block content instantiate reference collectors and walk subtrees for type refs. Replace with a shared collector active during parent traversal, or direct parser-context extraction. Require duplicate/parity snapshots.                              |
| Full collector internal passes                      | Separate path                                          | `FullSymbolCollectorListener` performs structure, full symbols, and block content itself. Profile it before consolidation.                                                                                                                                           |

Do not simply broadcast callbacks to merged listeners. Several maintain scope
stacks and require structure symbols before callbacks. Safest first experiment:
eliminate nested reference subtree walks while retaining top-level pass order.

## Alternative traversal model: ANTLR visitor

### Terminology

The code currently uses ANTLR's **listener + `ApexParseTreeWalker`** pattern.
The walker recursively visits every child and invokes `enterX` / `exitX` hooks.
The alternative is ANTLR's generated **visitor** pattern:

- `ApexParserBaseVisitor<Result>` is exported by `@apexdevtools/apex-parser`
- parse-tree contexts implement `accept(visitor)`
- a visitor calls `visitChildren(ctx)` only when it chooses to recurse

Both are synchronous JavaScript traversal. A visitor cannot move parser CPU
off the extension host or worker thread. Its potential value is fewer visits,
not asynchronous execution.

### Potential benefits

| Benefit                     | Relevance here                                                                                                           |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Explicit child traversal    | Skip method bodies for public/declaration-only collection rather than visiting every body node and no-oping.             |
| Natural selective traversal | Visit declaration signatures, selected expressions, or type subtrees once; avoid nested walker calls.                    |
| One orchestrating traversal | A visitor can establish block/symbol/reference state in intentional order without a generic callback multiplexer.        |
| Direct return values        | Useful for local computations such as extracted type/reference facts; avoids mutable listener state for narrow analyses. |

### Initial listener/visitor experiment

`HugeService`, one already-built parse tree, 3 warmups and 20 measured
traversals per case. This measures traversal mechanics only: no parsing,
symbol creation, reference collection, resolver work, or diagnostic handling.
It is directional, not a production benchmark.

| Traversal                                                          |      Mean | Relative to full listener |
| ------------------------------------------------------------------ | --------: | ------------------------: |
| No-op listener + `ApexParseTreeWalker`                             | 15.761 ms |                  baseline |
| No-op `ApexParserBaseVisitor` + full `visitChildren`               |  5.501 ms |               65.1% lower |
| Visitor that skips method/constructor bodies but visits signatures |  1.054 ms |               93.3% lower |

The generated visitor is materially cheaper in this runtime even when both
patterns traverse the full tree. The larger potential is selective traversal:
public-api collection has no need to visit ordinary method bodies after
recording a declaration signature.

This does **not** predict a 65–93% lower compile time. Listener callbacks,
symbol/reference allocation, required body occurrences, same-file resolution,
and parsing remain. It justifies a parity-checked public-api visitor spike.

### Constraints and risks

| Constraint                                       | Consequence                                                                                              |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| Existing listeners use enter/exit scope stacks   | Visitor methods must preserve preorder/postorder behavior with `try/finally` around child visits.        |
| Current passes are independently reusable        | Replacing all listeners with one visitor would couple compilation modes and broaden regressions.         |
| Error-recovered trees are important              | Selective traversal must retain parser-owned recovered declarations and ranges; no source-text recovery. |
| Grammar updates generate visitor methods         | Visitor implementations need the same grammar-version maintenance as listeners.                          |
| Many semantic features consume parse trees later | This change affects collection traversal only; validator walks remain a separate discussion.             |
| Visitor dispatch alone may not be faster         | Measure against listener walker. Gains come only from skipped nodes or removed duplicate traversal.      |

### Candidate designs

| Design                                             | Expected value                                                                                             | Risk                                                                                                            |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Visitor for public-api declarations only           | High potential on large method-heavy files: skip body traversal after recording method/property signatures | Medium; establish exact declaration/reference parity first                                                      |
| Visitor replacing nested reference subtree walkers | Medium, targeted                                                                                           | Lower; visit selected type/constructor/cast contexts directly instead of creating and walking child collectors  |
| Visitor as single full semantic collector          | Highest theoretical reduction in walks                                                                     | High; replaces structure, visibility/full symbols, body content, and references; too broad as a first migration |
| Visitor wrapper around existing listeners          | Little value if it still visits the entire tree and forwards each event                                    | Avoid unless it creates a deliberate pruning boundary                                                           |

### Recommended evaluation sequence

Keep the previous recommendation: first remove redundant nested reference walks.
In parallel, run a contained visitor spike for the `public-api` path only:

1. implement a visitor that collects top-level/nested declarations and signature
   type references while intentionally skipping method-body children;
2. compare its symbols, references, ranges, IDs, parse-completeness behavior,
   and errors against `StructureListener + VisibilitySymbolListener +
ApexReferenceCollectorListener` on clean and recovered fixtures;
3. benchmark parse plus collection on 5k, 10k, and 20k LOC fixtures;
4. adopt only if it preserves the semantic snapshot contract and provides a
   material end-to-end gain.

The spike should not replace the full-detail path, cross-file resolver, or
validator traversals. Those require separate contracts and measurements.

## Existing PR optimization retained

`ApexReferenceResolver` still uses per-pass indexes for:

- symbol by ID
- symbols by normalized and exact name
- symbols by parent scope
- symbols by declaration line
- scopes by line
- references by line

The correction restores lookup semantics; it does not return to repeated
whole-table scans.

## Follow-up questions

1. **Benchmark design:** What source-file and LSP request workloads define the
   performance target? Document open, diagnostics, hover, definition, and
   cross-file resolution should be separate benchmarks.
2. **Profiler:** Can we capture CPU profiles for parse, listener walks, index
   construction, same-file resolution, and cross-file resolution separately?
3. **Scope index:** Can scope containment use an interval/range index rather
   than expanding every block across every source line, while exactly preserving
   `getScopeHierarchy` behavior?
4. **Lookup index:** Can we implement an indexed exact-semantic equivalent of
   `SymbolTable.lookup`—including lexical/root/child fallback—without changing
   resolution policy?
5. **Semantic snapshots:** Which fixtures should snapshot `resolvedSymbolId`
   results before/after resolver work? Include clean files, recovered trees,
   casing collisions, chains, inner types, and later declarations.
6. **Cross-file boundary:** Which cross-file actions are required during each
   request type, and which can remain lazy without degrading correctness?
7. **Memory target:** What memory growth is acceptable for per-pass indexes on
   5k, 10k, and 20k LOC files?

## Validation requirements for future optimization

- preserve parser-owned semantic state; no raw-source semantic fallback
- add a focused semantic regression for each lookup/scope policy change
- compare resolved-reference IDs across curated fixtures before/after refactors
- report parse, same-file, and cross-file timings separately
- run the large-file clean and syntax-error fixtures
- retain document-version checks for diagnostic freshness

## Related paths

- Resolver: `packages/apex-parser-ast/src/parser/references/ApexReferenceResolver.ts`
- Compiler path: `packages/apex-parser-ast/src/parser/compilerService.ts`
- Cross-file resolver: `packages/apex-parser-ast/src/symbols/ApexSymbolManager.ts`
- Benchmark: `packages/apex-parser-ast/test/performance/largeFileReferenceResolution.perf.ts`
- Large-file corpus: `packages/apex-parser-ast/test/fixtures/performance/large-files/`
- Diagnostic gate: `packages/lsp-compliant-services/src/services/DiagnosticProcessingService.ts`
- Prerequisite gate: `packages/lsp-compliant-services/src/services/PrerequisiteOrchestrationService.ts`
