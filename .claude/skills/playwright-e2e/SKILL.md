---
name: playwright-e2e
description: writing, running, and debugging Playwright tests. working with their output from github actions
---

# Playwright E2E Tests

Guidelines for writing and iterating on Playwright tests for VS Code extensions.

## Required Reading

**Read ALL before responding:**

- `references/coding-playwright-tests.md` - Writing tests
- `references/iterating-playwright-tests.md` - Iterating on tests (lines 34-37: "Things to ignore")
- `references/analyze-e2e.md` - Analyzing E2E test results from CI

# Use shared utilities

Shared code (helpers, locators, configuration) for tests lives in `e2e-tests/shared/`.

## Span files (when debugging traces)

- Output: `~/.sf/vscode-spans/{ISO-timestamp}.jsonl` (written by the services SDK layer)
- Not enabled by e2e setup: `e2e-tests/utils/setup.ts` does not set `salesforcedx-vscode-salesforcedx.enableFileTraces`, and the `e2e-tests.yml` workflow does not collect span files (it uploads `e2e-tests/test-results/` and `playwright-report/`)
- Latest: `ls -lt ~/.sf/vscode-spans/`
- Clear before run for fresh output: `rm -rf ~/.sf/vscode-spans/`
- Format: JSONL; parse each line with `JSON.parse`; records are `kind: "span"` or `kind: "log"`
- Span fields: `name`, `traceId`, `spanId`, `parentSpanId`, `startTimeUnixNano`, `endTimeUnixNano`, `status`, `attributes`, `resource`

See `.claude/skills/span-file-export/SKILL.md` for enable/OTLP vs file.

## Running tests (AI behavior)

When running Playwright tests (`npm run test:e2e:web`, `npm run test:e2e:desktop`, etc.), never block >30s. Use `run_in_background: true` so tests run while the AI continues. Check terminal output or the output file later.

## References

- https://playwright.dev/docs - Playwright docs
