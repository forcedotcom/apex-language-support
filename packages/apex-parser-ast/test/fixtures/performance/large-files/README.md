# Large-file fixtures

Copied from `perfExamples` on 2026-12-18.

| File | LOC | State |
| --- | ---: | --- |
| `SmallService.cls` | 407 | Clean baseline |
| `MediumService.cls` | 2,006 | Clean |
| `BrokenMediumService.cls` | 2,010 | Syntax-incomplete |
| `LargeService.cls` | 5,022 | Clean |
| `HugeService.cls` | 10,014 | Clean |
| `BrokenHugeService.cls` | 10,018 | Syntax-incomplete |
| `GiantService.cls` | 20,008 | Clean stress case |

Use for parser, same-file reference resolution, enrichment, and large-file
performance regressions. Do not use wall-clock thresholds in unit tests.

Excluded `.cls-meta.xml` files: identical metadata, unused by parser tests.
