# Verification Steps for Workspace Load Tracing

## Status: Implementation Complete ✅

All tests pass with the Effect tracing instrumentation in place:

**Node tests:**

```
Test Suites: 1 skipped, 32 passed, 32 of 33 total
Tests:       1 skipped, 224 passed, 225 total
Time:        133.678 s
```

**Web tests:**

```
Test Suites: 14 passed, 14 total
Tests:       12 skipped, 106 passed, 118 total
Time:        2.626 s
```

## Next Step: Live Verification

The tracing instrumentation is now in place and all tests pass. To verify that workspace load spans reach a configured Salesforce SDK sink:

### Prerequisites

1. **Enable a Salesforce SDK tracing sink:**
   - File traces, console traces, or local traces are suitable.
   - The extension owns the sink configuration.

2. **VSCode setting must be enabled:**
   - Setting: `salesforcedx-vscode-salesforcedx.enableLocalTraces`
   - Value: `true`
   - The extension-owned collector binds an OS-assigned loopback port.

### Verify the Salesforce SDK filesystem sink

To validate that extension, coordinator, and worker spans all use the SDK
exporters without requiring an externally running OTLP collector, use these settings:

```json
"salesforcedx-vscode-salesforcedx.enableFileTraces": true,
"salesforcedx-vscode-salesforcedx.enableConsoleTraces": false,
"salesforcedx-vscode-salesforcedx.enableLocalTraces": false
```

Reload the Extension Development Host, reproduce a workspace load and an LSP
request, then inspect the newest file under `~/.sf/vscode-spans/*.jsonl`.
The filesystem sink is reached through the extension-owned loopback collector
and SDK replay. The file should contain resource service names for the extension, coordinator,
and worker roles, including `apex-language-server-extension`,
`apex-ls-coordinator`, and `apex-ls-worker-*`. SDK replay intentionally creates
new span IDs; parent IDs in the file must reference those new IDs, with no
missing parents inside the captured server/worker subtree.

### Verification Steps

1. **Build the extension with tracing changes:**

   ```bash
   cd /Users/peter.hale/git/apex-language-support-my-work/.claude/worktrees/workspace-load-investigation
   pnpm --filter @salesforce/apex-ls run compile
   ```

2. **Launch VSCode with the extension:**
   - Use VSCode Extension Development Host or installed extension
   - Open an Apex project (e.g., `/Users/peter.hale/git/dreamhouse-lwc`)
   - Watch for workspace batch processing in Output panel (Apex Language Server)

3. **Expected log messages:**

   ```
   [coordinatorTracing] Initialized OTEL tracing for apex-ls-coordinator -> http://127.0.0.1:<port>
   [BATCH-PROCESSING] Processing N stored batches for session workspace-load-...
   [BATCH-PROCESSING] Completed session workspace-load-...: N batches, ~X files in Yms
   ```

4. **Inspect the configured SDK sink for workspace load spans:**

   ```bash
    jq 'select(.name | contains("workspace"))' ~/.sf/vscode-spans/*.jsonl

   # Expected span names:
   # - workspace.load.total (root span)
   #   - workspace.batch.decode (per batch)
   #   - workspace.batch.ingest (dispatch to workers)
   #   - workspace.batch.compile (compilation phase)
   #   - workspace.enrichment (cross-file references)
   ```

5. **Inspect a specific trace:**
   ```bash
   # Get trace ID from search results
   TRACE_ID="<trace-id-from-search>"

   # Fetch full trace details
   curl -s "http://localhost:3200/api/traces/${TRACE_ID}" | jq '.'
   ```

### Expected Span Attributes

- **workspace.load.total:**
  - `workspace.session_id`: Unique session identifier
  - `workspace.batch_count`: Number of batches processed
  - `workspace.total_files`: Total files across all batches

- **workspace.batch.decode:**
  - `workspace.batch_index`: Current batch index (0-based)
  - `workspace.batch_total`: Total number of batches
  - `workspace.file_count`: Files in this batch

- **workspace.batch.ingest:**
  - `workspace.session_id`: Session identifier
  - `workspace.total_files`: Total files being ingested
  - `workspace.chunk_size`: Parallel processing chunk size

- **workspace.batch.compile:**
  - `workspace.session_id`: Session identifier
  - `workspace.total_files`: Total files being compiled

- **workspace.enrichment:**
  - `workspace.session_id`: Session identifier
  - `workspace.file_count`: Files being enriched with cross-file references

## Known Limitations

### Root span (`workspace.load.total`) may not appear in a configured sink

**Symptom**: Child spans (decode, ingest, compile) are present, but the root `workspace.load.total` span is missing.

**Cause**: The workspace load processing runs in a daemon fiber (`Effect.forkDaemon`). When the daemon completes, the root span created by `Effect.withSpan('workspace.load.total')` may not be fully exported before the fiber terminates, even though `SimpleSpanProcessor` exports synchronously.

**Child spans work**: The child spans (decode, ingest, compile) are shorter-lived and complete while the parent Effect is still active, so they export successfully.

**Workaround**: The root span timing information can be reconstructed from the child spans:

- Start time: earliest child span start time
- End time: latest child span end time
- Duration: end time - start time

**Impact**: The span hierarchy is still correct (child spans have proper `parentSpanId`), and all timing data is present. Only the root span wrapper is missing from the sink's view.

## Troubleshooting

### No coordinator spans in the configured sink

1. **Check if tracing is enabled:**

   ```bash
   # Look for coordinator tracing init message in logs
   tail -1000 ~/.sf/vscode-spans/coordinator-*.log | rg "Initialized OTEL"
   ```

2. **Check VSCode setting:**

   ```bash
   # Verify enableLocalTraces is true
   code --list-extensions --show-versions | rg salesforce
   ```

3. **Check the extension-owned span collector:**
    ```bash
    # Find the OS-assigned loopback port in the extension output log.
    rg "Span collector started on http://127.0.0.1:" <extension-output-log>
   ```

### Spans present but missing attributes

- Check Effect tracing layer is being provided via `provideCoordinatorTracing()`
- Verify `isTracingEnabled()` returns true when span collector URL is set
- Check that `enableTracing()` is called in `coordinatorTracing.ts`

### Worker spans forwarded but not linked to coordinator spans

- First identify the worker boundary. Worker-local spans should retain their
  local parentage even when they have a different trace ID from coordinator or
  another worker's spans.
- The request-pool to data-owner assistance route currently does not preserve a
  single trace ID. In particular, `references.*` spans and
  `dataOwner.references.discovery` must be correlated by request timing and
  aggregate attributes, not a parent/child relationship.
- For routes expected to preserve W3C context, verify the coordinator trace ID
  and parent span ID, then verify that workers receive and propagate trace
  context headers. These headers establish parentage; they do not transport
  completed spans over LSP.

## Files Modified

- [packages/apex-ls/src/server/WorkspaceBatchHandler.ts](packages/apex-ls/src/server/WorkspaceBatchHandler.ts) - Added Effect tracing spans
- [packages/apex-lsp-shared/src/observability/coordinatorEffectTracing.ts](packages/apex-lsp-shared/src/observability/coordinatorEffectTracing.ts) - Effect tracing layer utilities
- [packages/apex-ls/src/server/coordinatorTracing.ts](packages/apex-ls/src/server/coordinatorTracing.ts) - OTEL coordinator initialization

## Implementation Details

The tracing instrumentation uses Effect's `withSpan()` to create OpenTelemetry spans that are bridged to the existing Node.js OTEL tracer provider. The `provideCoordinatorTracing()` function provides the Effect tracing layer that:

1. Returns undefined if tracing is disabled (test environment)
2. Provides `@effect/opentelemetry/OtelTracer.layerGlobal` when tracing is enabled
3. Binds Effect spans to the global `NodeTracerProvider` set up in `coordinatorTracing.ts`

This approach keeps the tracing as a no-op in tests while enabling full distributed tracing in production.
