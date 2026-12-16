# Test Fixtures

This directory contains test fixtures used for accuracy, integration, and performance testing of the LSP implementation.

## Files

### ls-sample-trace.log.json

This file contains captured LSP communication traces between client and server. The data is used to:

1. Generate snapshot tests for accuracy verification
2. Provide realistic LSP requests for performance benchmarking

The JSON is an object keyed by entry ID. Each entry has the following format:
```typescript
interface LSPLogEntry {
  type: string;          // 'request' or 'notification'
  method: string;        // LSP method name
  id: number;            // Entry ID (matches the object key)
  params?: any;          // Request/notification parameters
  result?: any;          // Response result (requests only)
  performance?: any;     // Timing data (requests only)
  direction?: string;    // 'send' or 'receive' (notifications only)
}
```

### Apex class fixtures

- `SimpleLoggingTest.cls`, `ComplexLoggingTest.cls` - used by the logging-protocol and span-collection integration tests
- `DebuggerCommandTest.cls` - used by the debugger-commands integration test

### i-have-problems/

A small SFDX project used by the semantic-error accuracy tests. Its `force-app/main/default/classes/` content is synced from `packages/apex-parser-ast/test/fixtures/validation/` by `npm run sync:fixtures` (run automatically before `npm test`); see `i-have-problems/README.md`.

### eda/ (not checked in)

The EDA workspace benchmarks clone `https://github.com/mshanemc/EDA.git` here on first run.

## Usage

- Accuracy tests use the trace data to create Vitest snapshots of request/response pairs
- Performance tests use this data to benchmark LSP method handling with realistic payloads
- New trace files can be added here to expand test coverage
