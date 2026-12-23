# User story: responsive analysis for large Apex files

## Story

As an Apex developer editing a large class, I want the language server to keep
syntax diagnostics and language features responsive so that one file does not
stall the editor or starve other requests.

## Defect

Large files exposed 2 failures:

1. Syntax-incomplete parses entered semantic enrichment, cross-file resolution,
   and validation despite recovered symbols being incomplete.
2. Clean files repeatedly scanned complete symbol/reference collections during
   same-file resolution, producing superlinear enrichment time.

## Acceptance criteria

1. A syntax-incomplete document returns parser diagnostics without semantic
   validation, full enrichment, or cross-file resolution for that source
   version.
2. An error-free reparse resumes normal enrichment and semantic validation.
3. Clean large-file resolution uses parser-owned indexes; no raw-source
   semantic fallback.
4. Same-file resolution preserves scope, case-insensitive Apex names,
   namespace qualification, chains, and overload behavior.
5. Regression fixtures include clean and syntax-incomplete classes at small,
   medium, large, huge, and giant sizes.
6. Performance tests report full-compilation and same-file-resolution timing
   without brittle CI wall-clock assertions.

## Regression corpus

`packages/apex-parser-ast/test/fixtures/performance/large-files/`

## Baseline observed locally

| Fixture | LOC | Before parse | Before enrichment | After parse | After enrichment |
| --- | ---: | ---: | ---: | ---: | ---: |
| `HugeService.cls` | 10,014 | 5.54s | 33.93s | 0.81s | 5.57s |
| `GiantService.cls` | 20,008 | 18.47s | 114.52s | 1.75s | 18.89s |

Measurements are directional; hardware and load affect absolute timings.
