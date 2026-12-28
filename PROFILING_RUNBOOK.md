# W-23448544: Workspace Load Performance Profiling — Runbook

## Quick Start

### 1. Clear Old Spans

```bash
rm -rf ~/.sf/vscode-spans/*.jsonl
```

### 2. Launch Extension Development Host

From this workspace (`/Users/peter.hale/git/apex-ls-perf-workspace-load`):

- Press **F5** (or use "Run Extension" launch config)
- Wait for Extension Development Host window to open

### 3. Open Test Project

In the Extension Development Host window:

- File → Open Folder → `/Users/peter.hale/git/dreamhouse-lwc`
- (Or use `~/git/apex-recipes` or `~/git/apex-perf-project`)

### 4. Monitor Workspace Load

Watch the status bar (bottom right):

- Should show: "Apex: Loading workspace..."
- Wait for: "Apex: Ready"

Typical load times:

- dreamhouse-lwc: ~30-60 seconds (anecdotal: "minutes" reported in WI)
- apex-recipes: ~2-5 minutes
- apex-perf-project: varies

### 5. (Optional) Trigger Find-All-References During Load

To test the contention scenario:

- Wait 10-20 seconds after load starts
- Open a `.cls` file
- Right-click a symbol → "Find All References"
- Observe latency (should be elevated if pool is saturated)

### 6. Verify Spans Collected

```bash
ls -lh ~/.sf/vscode-spans/*.jsonl
cat ~/.sf/vscode-spans/*.jsonl | wc -l
```

Expected files:

- `extension-*.jsonl` - Coordinator spans
- `worker-*-*.jsonl` - Worker spans (one per worker)

### 7. Analyze with trace-debugger

```bash
# From any Claude Code session:
Can you analyze the workspace load traces in ~/.sf/vscode-spans/ and report:
1. Total workspace.load.total duration
2. Critical path breakdown
3. Top 10 slowest span types
4. Per-file compile outliers
5. Evidence of contention (coldReadGate.wait spans)
```

## Manual CLI Analysis

### Basic Stats

```bash
# Total spans collected
cat ~/.sf/vscode-spans/*.jsonl | wc -l

# Workspace-specific spans
cat ~/.sf/vscode-spans/*.jsonl | jq -r 'select(.name | test("workspace")) | {name, duration_ms: (.duration / 1000000)}' | jq -s .

# Top 20 span types by count
cat ~/.sf/vscode-spans/*.jsonl | jq -r '.name' | sort | uniq -c | sort -rn | head -20
```

### Critical Metrics

#### Workspace Load Total

```bash
cat ~/.sf/vscode-spans/*.jsonl | jq 'select(.name == "workspace.load.total") | {duration_ms: (((.endTimeUnixNano | tonumber) - (.startTimeUnixNano | tonumber)) / 1000000), start: .startTimeUnixNano}'
```

#### Per-Phase Breakdown

```bash
# Decode phase
cat ~/.sf/vscode-spans/*.jsonl | jq 'select(.name == "workspace.batch.decode") | ((.endTimeUnixNano | tonumber) - (.startTimeUnixNano | tonumber)) / 1000000' | jq -s 'add'

# Ingest phase (data-owner)
cat ~/.sf/vscode-spans/*.jsonl | jq 'select(.name == "workspace.batch.ingestChunk") | ((.endTimeUnixNano | tonumber) - (.startTimeUnixNano | tonumber)) / 1000000' | jq -s 'add'

# Compile phase
cat ~/.sf/vscode-spans/*.jsonl | jq 'select(.name == "workspace.batch.compileChunk") | ((.endTimeUnixNano | tonumber) - (.startTimeUnixNano | tonumber)) / 1000000' | jq -s 'add'

# Enrichment phase
cat ~/.sf/vscode-spans/*.jsonl | jq 'select(.name == "workspace.crossFileEnrichment") | ((.endTimeUnixNano | tonumber) - (.startTimeUnixNano | tonumber)) / 1000000' | jq -s 'add'
```

#### Per-File Compile Costs (Top 10 Slowest)

```bash
cat ~/.sf/vscode-spans/*.jsonl | jq 'select(.name == "worker.compilation.batchCompile.file") | {file: .attributes.file, duration_ms: (((.endTimeUnixNano | tonumber) - (.startTimeUnixNano | tonumber)) / 1000000)}' | jq -s 'sort_by(.duration_ms) | reverse | .[:10]'
```

#### Symbol-Table Graph Ingestion

`symbolManager.addSymbolTable.insertSymbols` reports aggregate timing for
manager ingestion of one parser-produced symbol table. Its attributes distinguish
manager identity preparation, existing-graph lookup, and table duplicate checks
from graph registration, table addition, identity indexing, FQN calculation,
parent lookup, FQN/name/file indexing, lookup-cache clearing, and deferred-queue
checks. Registration attributes split new versus existing table registrations by
count and time; identify accepted replace, merge, and incomplete-parse fallback
merge decisions; and time metadata normalization. They also time symbol,
reference, and occurrence-reference reconciliation, with counts for preserved or
enriched symbols and merged references. Parent-lookup attributes report ID hits
and name-fallback attempts and hits.

All attributes are aggregate tracing metrics only. They do not identify source
symbols, alter semantic behavior, or change symbol ownership.

```bash
cat ~/.sf/vscode-spans/*.jsonl | jq '
  select(.name == "symbolManager.addSymbolTable.insertSymbols") |
  {
    symbol_count: .attributes["symbol.count"],
    manager_add_ms: .attributes["symbol.manager_add_ms"],
    identity_preparation_ms: .attributes["symbol.manager_identity_preparation_ms"],
    existing_graph_lookup_ms: .attributes["symbol.manager_existing_graph_lookup_ms"],
    table_duplicate_check_ms: .attributes["symbol.manager_table_duplicate_check_ms"],
    graph_registration_ms: .attributes["symbol.graph_registration_ms"],
    registration_uri_normalization_ms: .attributes["symbol.graph_registration_uri_normalization_ms"],
    registration_metadata_read_ms: .attributes["symbol.graph_registration_metadata_read_ms"],
    registration_new_table_ms: .attributes["symbol.graph_registration_new_table_ms"],
    registration_new_table_count: .attributes["symbol.graph_registration_new_table_count"],
    registration_existing_table_ms: .attributes["symbol.graph_registration_existing_table_ms"],
    registration_existing_table_count: .attributes["symbol.graph_registration_existing_table_count"],
    registration_same_instance_ms: .attributes["symbol.graph_registration_same_instance_ms"],
    registration_same_instance_count: .attributes["symbol.graph_registration_same_instance_count"],
    registration_stale_rejection_ms: .attributes["symbol.graph_registration_stale_rejection_ms"],
    registration_stale_rejection_count: .attributes["symbol.graph_registration_stale_rejection_count"],
    registration_merge_or_replace_ms: .attributes["symbol.graph_registration_merge_or_replace_ms"],
    registration_merge_or_replace_count: .attributes["symbol.graph_registration_merge_or_replace_count"],
    registration_accepted_replace_count: .attributes["symbol.graph_registration_accepted_replace_count"],
    registration_accepted_merge_count: .attributes["symbol.graph_registration_accepted_merge_count"],
    registration_accepted_fallback_merge_count: .attributes["symbol.graph_registration_accepted_fallback_merge_count"],
    registration_metadata_set_ms: .attributes["symbol.graph_registration_metadata_set_ms"],
    symbol_reconciliation_ms: .attributes["symbol.graph_registration_symbol_reconciliation_ms"],
    symbols_preserved_count: .attributes["symbol.graph_registration_symbols_preserved_count"],
    symbols_enriched_count: .attributes["symbol.graph_registration_symbols_enriched_count"],
    reference_reconciliation_ms: .attributes["symbol.graph_registration_reference_reconciliation_ms"],
    references_merged_count: .attributes["symbol.graph_registration_references_merged_count"],
    occurrence_reconciliation_ms: .attributes["symbol.graph_registration_occurrence_reconciliation_ms"],
    occurrence_references_merged_count: .attributes["symbol.graph_registration_occurrence_references_merged_count"],
    graph_table_add_ms: .attributes["symbol.graph_table_add_ms"],
    graph_identity_index_ms: .attributes["symbol.graph_identity_index_ms"],
    graph_fqn_calculation_ms: .attributes["symbol.graph_fqn_calculation_ms"],
    graph_parent_lookup_ms: .attributes["symbol.graph_parent_lookup_ms"],
    graph_parent_lookup_count: .attributes["symbol.graph_parent_lookup_count"],
    graph_parent_id_hit_count: .attributes["symbol.graph_parent_id_hit_count"],
    graph_parent_name_fallback_count: .attributes["symbol.graph_parent_name_fallback_count"],
    graph_parent_name_fallback_hit_count: .attributes["symbol.graph_parent_name_fallback_hit_count"],
    graph_fqn_index_ms: .attributes["symbol.graph_fqn_index_ms"],
    graph_name_index_ms: .attributes["symbol.graph_name_index_ms"],
    graph_file_index_ms: .attributes["symbol.graph_file_index_ms"],
    graph_lookup_cache_clear_ms: .attributes["symbol.graph_lookup_cache_clear_ms"],
    graph_deferred_queue_check_ms: .attributes["symbol.graph_deferred_queue_check_ms"]
  }' | jq -s .
```

#### Cross-File Resolver

`symbolManager.resolveCrossFile.buildResolutionIndex` isolates index construction
from reference processing. Its `symbol.count` and `reference.count` attributes
size the input for each invocation.

The parent `symbolManager.resolveCrossFileReferencesForFile` span includes
`reference.cross_file_operation_profile`: a JSON array of `{ operation, count,
elapsedMs }` aggregates. Local candidate classification reports separate lookup
and selection entries:

- `classification.local-qualified-candidate-lookup`
- `classification.local-qualified-candidate-selection`
- `classification.local-unqualified-candidate-lookup`
- `classification.local-unqualified-candidate-selection`

When a `CrossFileReferenceResolutionIndex` is supplied, these classifications
consult only its parser-derived, case-insensitive name bucket. A missing bucket
means that the current parser table has no local symbol with that name; it is
not recovered by scanning every symbol in the table. This removes repeated
full-table scans while retaining parser-only semantic resolution. Callers that
do not supply the index retain the compatibility path, which scans the symbol
table and preserves the established first-match behavior.

For an indexed pass, expect lookup time to remain small as a file's total
symbol count grows. Selection time still scales with the matching name bucket,
not with all symbols in the file. Compare indexed and compatibility-path traces
only for equivalent parser-produced tables and reference workloads.

```bash
# Index-build duration and input sizes.
cat ~/.sf/vscode-spans/*.jsonl | jq '
  select(.name == "symbolManager.resolveCrossFile.buildResolutionIndex") |
  {
    symbol_count: .attributes["symbol.count"],
    reference_count: .attributes["reference.count"],
    duration_ms: (((.endTimeUnixNano | tonumber) - (.startTimeUnixNano | tonumber)) / 1000000)
  }' | jq -s .

# Local candidate lookup/selection aggregate time and call count per file.
cat ~/.sf/vscode-spans/*.jsonl | jq '
  select(.name == "symbolManager.resolveCrossFileReferencesForFile") |
  {
    document: .attributes["document.normalized_uri"],
    operations: (
      (.attributes["reference.cross_file_operation_profile"] | fromjson) |
      map(select(.operation | startswith("classification.local-")))
    )
  }' | jq -s .
```

#### Contention Evidence

```bash
# Cold-read gate: distinguish dispatch, handler, and response delivery time
cat ~/.sf/vscode-spans/*.jsonl | jq 'select(.name == "coldReadGate.wait") | {outcome: .attributes["cold_read_gate.outcome"], ready: .attributes["cold_read_gate.ready"], wait_ms: .attributes["cold_read_gate.wait_ms"], data_owner_round_trip_ms: .attributes["cold_read_gate.data_owner_round_trip_ms"], data_owner_dispatch_ms: .attributes["cold_read_gate.data_owner_dispatch_ms"], data_owner_handler_ms: .attributes["cold_read_gate.data_owner_handler_ms"], data_owner_response_delivery_ms: .attributes["cold_read_gate.data_owner_response_delivery_ms"], traceId, spanId}'

# Cold-read gate waits grouped by outcome
cat ~/.sf/vscode-spans/*.jsonl | jq -s '[.[] | select(.name == "coldReadGate.wait") | {outcome: (.attributes["cold_read_gate.outcome"] // "unknown"), wait_ms: .attributes["cold_read_gate.wait_ms"]}] | group_by(.outcome) | map({outcome: .[0].outcome, count: length, total_wait_ms: (map(.wait_ms) | add)})'

# Data-owner queue contention grouped by lane and operation
cat ~/.sf/vscode-spans/*.jsonl | jq -s '[.[] | select(.attributes["data_owner.queue_lane"] != null) | {lane: .attributes["data_owner.queue_lane"], operation: .attributes["data_owner.queue_operation"], wait_ms: .attributes["data_owner.queue_wait_ms"], depth: .attributes["data_owner.queue_depth"]}] | group_by([.lane, .operation]) | map({lane: .[0].lane, operation: .[0].operation, count: length, total_wait_ms: (map(.wait_ms) | add), max_queue_depth: (map(.depth) | max)})'
```

#### Find-All-References Latency (if triggered during load)

Find-references reads occurrences from parser-built symbol tables: the cursor
file's own full-detail table (`references.cursor.occurrences`) and, for every
other workspace file, the data owner's stored tables
(`references.workspace.query` on the request side, `dataOwner.references.occurrences`
and `dataOwner.references.occurrences.retry` on the data-owner side). No source
text is scanned and nothing is re-parsed.

```bash
# Stage latency and attributes for each find-references stage.
cat ~/.sf/vscode-spans/*.jsonl | jq 'select(.name == "references.cursor.compile" or .name == "references.cursor.prerequisites" or .name == "references.cursor.occurrences" or .name == "references.workspace.query" or .name == "references.response.assemble") | {name, duration_ms: (((.endTimeUnixNano | tonumber) - (.startTimeUnixNano | tonumber)) / 1000000), attributes}' | jq -s .

# Workspace query completeness. `partial` is telemetry only (LSP has no
# incomplete marker): it means unready files (incomplete_count), tables from a
# parse with errors (degraded_count), a workspace load still running, a cursor
# file that parsed with errors (cursor_degraded), or any coordinator-side reason
# (coordinator_reasons: comma-separated not-loaded, load-in-flight, load-failed,
# ingestion-pending, ingestion-failed, wait-timeout, wait-skipped, wait-cancelled,
# or `none`; the same list is on the request span as
# references.workspace_incomplete_reasons).
# A table is scanned only when its document version equals the stored text's
# version and no ingest or open/change compile is pending. Mismatches are
# withheld and counted in incomplete_count; the data-owner span attribute
# references.stale_table_count says how many of those had a table that did not
# match the stored text.
cat ~/.sf/vscode-spans/*.jsonl | jq 'select(.name == "references.workspace.query") | {occurrences: .attributes["references.occurrence_count"], incomplete: .attributes["references.incomplete_count"], degraded: .attributes["references.degraded_count"], cursor_degraded: .attributes["references.cursor_degraded"], coordinator_reasons: .attributes["references.coordinator_incomplete_reasons"], outcome: .attributes["references.outcome"]}' | jq -s .

# Cursor-file scan: occurrences found in its own table and whether it parsed cleanly.
cat ~/.sf/vscode-spans/*.jsonl | jq 'select(.name == "references.cursor.occurrences") | {occurrences: .attributes["references.occurrence_count"], cursor_degraded: .attributes["references.cursor_degraded"], outcome: .attributes["references.outcome"]}' | jq -s .

# Data-owner sweep over stored tables. The sweep is one serial-lane item, so use
# queue_wait_ms / queue_depth to see how long edit merges waited behind it.
cat ~/.sf/vscode-spans/*.jsonl | jq 'select(.name == "dataOwner.references.occurrences" or .name == "dataOwner.references.occurrences.retry") | {name, documents: .attributes["references.document_count"], scanned: .attributes["references.scanned_table_count"], pending: .attributes["references.pending_count"], degraded: .attributes["references.degraded_count"], stale: .attributes["references.stale_table_count"], scan_ms: .attributes["references.scan_ms"], queue_wait_ms: .attributes["data_owner.queue_wait_ms"], queue_depth: .attributes["data_owner.queue_depth"]}' | jq -s .

# Cold-workspace trigger and wait on the coordinator request span.
cat ~/.sf/vscode-spans/*.jsonl | jq 'select(.attributes["references.workspace_load_trigger"] != null) | {trigger: .attributes["references.workspace_load_trigger"], wait: .attributes["references.workspace_load_wait"], duration_ms: (((.endTimeUnixNano | tonumber) - (.startTimeUnixNano | tonumber)) / 1000000)}' | jq -s .

# Go-to-implementation dependent payload (data owner -> request pool).
cat ~/.sf/vscode-spans/*.jsonl | jq 'select(.name == "worker.implementation.loadDependents") | {dependents: .attributes["implementation.dependent_count"], references: .attributes["implementation.dependent_reference_count"], payload_bytes: .attributes["implementation.dependent_payload_bytes"]}' | jq -s .
```

## Troubleshooting

### No span files generated

Check:

1. Is tracing enabled in test project `.vscode/settings.json`?
   ```json
   {
     "apex.performance.enableWorkspaceLoadOnStartup": true,
     "apex.trace.server": "verbose"
   }
   ```
2. Did the extension actually load? (Check "Output" → "Apex Language Server" in Extension Development Host)
3. Did workspace load trigger? (Check status bar for "Apex: Loading workspace...")

### Span files empty or incomplete

- Workspace load may not have completed — wait longer
- Extension may have crashed — check "Output" → "Apex Language Server" for errors
- Span exporter may not have flushed — close the Extension Development Host to force flush

### Can't find workspace.load.total span

- Workspace load on startup may not have triggered
- Try manually triggering: Command Palette → "Apex: Load Workspace"
- Check that `apex.performance.enableWorkspaceLoadOnStartup` is actually set in the test project (not globally)

### Extension doesn't load in Extension Development Host

- Ensure `pnpm run compile` completed successfully
- Check that `packages/apex-lsp-vscode-extension/out/` exists
- Try "Run Extension (Production Mode)" launch config instead

## Expected Findings Template

```markdown
## Workspace Load Performance — dreamhouse-lwc

### Total Load Time

- workspace.load.total: XXX ms (X.XX seconds)

### Phase Breakdown

- Decode: XX ms (XX%)
- Ingest: XX ms (XX%)
- Compile: XX ms (XX%)
- Enrichment: XX ms (XX%)

### Top 10 Slowest Files

1. File1.cls: XX ms
2. File2.cls: XX ms
   ...

### Contention Evidence

- coldReadGate.wait: XX spans; outcomes: ready XX, timeout XX, no-compile-pending XX, stale-version XX
- coldReadGate.wait totals by outcome: ready XX ms, timeout XX ms, no-compile-pending XX ms, stale-version XX ms
- Data-owner queue: [read/write] [operation] waited XX ms across XX spans; maximum queue depth XX
- Find-all-references latency: XX ms (vs. XX ms baseline)

### Critical Path

1. workspace.load.total (XX ms)
2. workspace.batch.compileChunk (XX ms)
3.     worker.compilation.batchCompile.file (XX ms)

...

### Bottleneck Ranking

1. [Phase/Operation]: XX ms, YY% of total
2. ...

### Candidate Optimizations

1. Isolate batch compilation from interactive requests
   - Current: Both use request pool
   - Proposed: Dedicated batch-compile worker or priority queue
2. Tune send concurrency
   - Current: Clamped to 2
   - Proposed: Scale with worker count (4-6)
3. Cache compilation results
   - Current: References recompiles files already compiled during batch
   - Proposed: Shared symbol table cache
```

## Next Steps After Data Collection

1. Run trace-debugger analysis (automated)
2. Fill in findings template (manual)
3. Post summary to W-23448544 with span evidence
4. Propose follow-up WIs for top-ranked optimizations
