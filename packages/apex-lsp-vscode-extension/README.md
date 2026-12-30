# Salesforce Apex Language Server Extension

A Visual Studio Code extension providing comprehensive Apex language support powered by a modern TypeScript-based language server.

## Features

### Core Language Support

- **Syntax Highlighting**: Full Apex, SOQL, and Anonymous Apex syntax highlighting
- **Real-time Diagnostics**: Instant error detection and validation as you type (development mode)
- **Code Intelligence**: Hover information, go-to-definition, find references, and more
- **Document Symbols**: Quick navigation through class members and methods
- **Code Lens**: Browser and desktop CodeLens support for anonymous Apex and Apex test commands
- **Folding Ranges**: Smart code folding based on structure and comments
- **Auto-completion**: Context-aware code completion (development mode)

### Advanced Features

- **Missing Artifact Resolution**: Automatically finds and loads referenced types when needed
- **Workspace Loading**: Batch loading of Apex files for comprehensive cross-file analysis
- **Active-File Analysis Status**: When the initialized server confirms `documentSemanticStateProvider.enabled`, shows the current file's parser-owned semantic analysis state in the editor language status, separately from workspace loading readiness
- **Queue-Based Processing**: Priority-based request handling for responsive editing
- **Performance Profiling**: Built-in CPU and heap profiling for performance analysis (desktop only)

### Platform Support

- **Desktop**: Full Node.js-based language server
- **Web**: Browser-based language server for vscode.dev and github.dev

## Installation

1. Install from the VS Code Marketplace or Extensions view
2. Open a workspace containing Apex files (`.cls`, `.trigger`, `.apex`)
3. The language server starts automatically

## Extension API

Debugger extensions can consume the activated language-server extension rather
than issue LSP requests themselves. Declare the extension dependency, retrieve
its exported `ApexExtensionApi`, and call its materialized `client`:

```json
{
  "extensionDependencies": ["salesforce.apex-language-server-extension"]
}
```

```typescript
import * as vscode from 'vscode';
import {
  hasApexClientCapabilities,
  isApexExtensionApi,
} from '@salesforce/apex-language-server-extension-api';

const apexExtension = vscode.extensions.getExtension(
  'salesforce.apex-language-server-extension',
);
if (!apexExtension) {
  throw new Error('Salesforce Apex Language Server extension is unavailable');
}

const apex = await apexExtension.activate();
if (
  !isApexExtensionApi(apex) ||
  !hasApexClientCapabilities(apex.client, [
    'lineBreakpointInfo',
    'exceptionBreakpointInfo',
  ])
) {
  throw new Error('Apex Language Server debugger APIs are unavailable');
}
const uri = 'file:///workspace/force-app/main/default/classes/Example.cls';

const lineBreakpoints = await apex.client.getLineBreakpointInfo(uri);
const exceptionBreakpoints = await apex.client.getExceptionBreakpointInfo(uri);
```

The activated API is defined by the
`@salesforce/apex-language-server-extension-api` contract package. Its stable `client`
facade supports breakpoint metadata, feature-state checks, and standard LSP
hover, completion, definition, document-symbol, and semantic-token requests.
The facade remains valid after the language server restarts; callers do not
receive or manage the concrete runtime client.

The URI must identify a document loaded by the language server. Line results use
1-based source lines and opaque debugger `typeref` values; exception results add
a display label and optional source URI. Treat `typeref` as opaque and pass it
through unchanged. The client translates these calls to the language server's
standard command transport, so consumers should not send LSP commands directly.

### CodeLens Callback Registration

The extension exposes the host-neutral `CodeLensCallbackRegistry<vscode.CodeLens>` from
`@salesforce/apex-lsp-client` through `ApexExtensionApi.codeLens`. Companion
extensions should register on this activated registry rather than construct a
separate one. This allows browser and desktop hosts to render server-declared
CodeLens anchors while companion extensions supply their own commands.

Register a callback after activating the language-server extension. Callbacks
receive the server anchor and return a lens with their command, or `null` to
suppress that anchor. Register each server descriptor command ID the companion
extension handles. The extension preserves the server-provided range, so callbacks
own command and presentation details but not CodeLens placement. There is one
callback for each descriptor; a later registration for the same descriptor
replaces the earlier one. Callback failures are logged to the "Apex
Language Server Extension (Client)" output channel and suppress that lens.

```typescript
import * as vscode from 'vscode';
import type { ApexExtensionApi } from '@salesforce/apex-language-server-extension-api';

const apexExtension = vscode.extensions.getExtension<
  ApexExtensionApi<vscode.CodeLens>
>('salesforce.apex-language-server-extension');
if (!apexExtension) {
  throw new Error('Salesforce Apex Language Server extension is unavailable');
}

const apex = await apexExtension.activate();
if (!apex.codeLens) {
  throw new Error('Apex Language Server CodeLens API is unavailable');
}

context.subscriptions.push(
  apex.codeLens.register('sf.apex.test.method.run.delegate', (anchor) => ({
    ...anchor,
    command: {
      command: 'salesforcedx-vscode-apex.runTestMethod',
      title: 'Run Test',
      arguments: ['ExampleTest.exampleMethod'],
    },
  })),
);
```

If no callback is registered for a descriptor, or its callback returns `null`,
the corresponding server delegate lens is not shown. Providers should use
`ApexExtensionApi.codeLens` rather than registering language-server command IDs
directly.

## Configuration

All settings use the `apex.*` prefix. Configure in VS Code Settings (UI or JSON).

### Quick Start: Recommended Settings

```json
{
  "apex.environment.serverMode": "development",
  "apex.commentCollection.enableCommentCollection": true,
  "apex.performance.documentChangeDebounceMs": 300,
  "apex.logLevel": "info"
}
```

---

## Settings Reference

### Server Mode

Control the language server's operational mode and feature set.

#### `apex.environment.serverMode`

**Type**: `"production"` | `"development"`  
**Default**: `"production"`

Sets the server's operational mode:

- **`production`**: Optimized for performance with released features
  - Enabled on desktop: document symbols, semantic tokens, CodeLens, and debugger command metadata
  - Enabled on web: the desktop set plus hover, go-to-definition, folding ranges, and find references
  - Disabled: completion, diagnostics, code actions, rename, and will-save notifications
  - Full document sync for reliability
- **`development`**: Full feature set with enhanced diagnostics
  - Enabled: all features including hover, completion, diagnostics, references, rename, and code actions
  - Full document sync (same as production)

**Override**: Set `APEX_LS_MODE` environment variable to force a specific mode.

The extension resolves server mode when it starts the language server and keeps
that resolved value for the lifetime of the server, including later
configuration updates. Restart the language server after changing this setting
or `APEX_LS_MODE`.

---

#### `apex.environment.symbolStateRecorderDetail`

**Type**: `"off"` | `"summary"` | `"full"`
**Default**: `"off"` in production; `"summary"` in development when no value
is explicitly configured

Controls diagnostic recording of parser-owned semantic-state transitions:

- **`off`**: No symbol-state recorder events or recorder attributes.
- **`summary`**: Retains cheap transition facts, including symbol and reference
  counts.
- **`full`**: Also retains compact whole-table snapshots for forensic analysis.

Use `full` only for a short, targeted diagnostic capture because whole-table
snapshots add runtime and memory overhead. The detail setting is sent to the
server and its Node workers when they start, so restart the Apex language server
after changing it.

---

### Comment Collection

Configure how comments are parsed and processed during compilation.

#### `apex.commentCollection.enableCommentCollection`

**Type**: `boolean`  
**Default**: `true`

Master switch for comment collection. When disabled, no comments are collected.

#### `apex.commentCollection.includeSingleLineComments`

**Type**: `boolean`  
**Default**: `false`

Include single-line (`//`) comments in addition to block comments (`/* */`).

#### `apex.commentCollection.associateCommentsWithSymbols`

**Type**: `boolean`  
**Default**: `true`

Associate comments with nearby symbols for enhanced features like hover documentation.  
⚠️ **Performance Impact**: May affect large files.

#### `apex.commentCollection.enableForDocumentChanges`

**Type**: `boolean`  
**Default**: `true`

Enable comment collection when documents are modified.

#### `apex.commentCollection.enableForDocumentOpen`

**Type**: `boolean`  
**Default**: `true`

Enable comment collection when documents are opened.

#### `apex.commentCollection.enableForDocumentSymbols`

**Type**: `boolean`  
**Default**: `false`

Enable comment collection for document symbol requests.  
⚠️ **Performance Impact**: May affect responsiveness.

#### `apex.commentCollection.enableForFoldingRanges`

**Type**: `boolean`  
**Default**: `true`

Enable comment collection for folding range requests.  
⚠️ **Performance Impact**: May affect responsiveness.

---

### Performance Settings

Optimize language server performance for your environment.

#### `apex.performance.commentCollectionMaxFileSize`

**Type**: `number` (bytes)  
**Default**: `102400` (100KB)

Maximum file size for comment collection. Files larger than this skip comment collection.

#### `apex.performance.useAsyncCommentProcessing`

**Type**: `boolean`  
**Default**: `true`

Use asynchronous comment processing to improve UI responsiveness.

#### `apex.performance.documentChangeDebounceMs`

**Type**: `number` (milliseconds)  
**Default**: `300`

Debounce delay for document change processing. Higher values reduce processing frequency.

---

### Logging Settings

Control logging verbosity and output.

#### `apex.logLevel`

**Type**: `"error"` | `"warning"` | `"info"` | `"log"` | `"debug"`  
**Default**: `"error"`

Extension log level for the main extension process and all worker processes.

#### `apex.worker.enablePerformanceLogs`

**Type**: `boolean`  
**Default**: `false`

Enable detailed performance logging for request processing.

#### `apex.worker.logCategories`

**Type**: `string[]`  
**Default**: `["STARTUP", "LSP", "SYMBOLS", "COMPLETION", "DIAGNOSTICS"]`  
**Options**: `"STARTUP"`, `"LSP"`, `"SYMBOLS"`, `"COMPLETION"`, `"DIAGNOSTICS"`, `"PERFORMANCE"`

Filter log output by category.

---

### Environment Settings

Configure runtime environment and profiling.

#### `apex.environment.profilingMode`

**Type**: `"none"` | `"full"` | `"interactive"`  
**Default**: `"none"`  
**Desktop Only**

Profiling mode for performance analysis:

- **`none`**: Profiling disabled
- **`full`**: Continuous profiling from startup (best for test suites)
- **`interactive`**: Manual start/stop via commands (best for specific events)

#### `apex.environment.profilingType`

**Type**: `"cpu"` | `"heap"` | `"both"`  
**Default**: `"cpu"`  
**Desktop Only**

Type of profiling data to collect when profiling is enabled.

#### `apex.environment.profilingTag`

**Type**: `string`  
**Default**: `""`  
**Desktop Only**

Optional tag appended to profile filenames for organization.

#### `apex.environment.jsHeapSizeGB`

**Type**: `number` (0.1-32 GB)  
**Default**: Host runtime default
**Desktop request only; unsupported in web**

Requests a JavaScript heap size from a desktop host. Example: `4` requests
4 GB. Changing this setting automatically restarts the desktop language client
because V8 heap limits are selected when the server and workers start.

This setting is not a portable capacity control. VS Code desktop runs language
servers with its bundled Electron runtime. Electron can retain the requested
`--max-old-space-size` argument while keeping its own effective V8 heap cap,
and it may not enforce per-worker Node `resourceLimits`. Browser workers do
not support configuring their V8 heap.

The **Apex Language Server Extension (Worker/Server)** Output channel records
the effective worker V8 cap at startup. Treat the request as applied only when
that cap matches the intended limit. If it does not, increasing this setting
cannot expand the language-server heap in that host.

Large-workspace scalability is therefore provided by bounded semantic work and
avoiding duplicate semantic graphs, not by this setting. A project whose
required canonical semantic state exceeds a host isolate's heap cap needs a
future partitioned or remote-server solution; this setting is not an escape
hatch.

#### `apex.environment.additionalDocumentSchemes`

**Type**: `Array<{ scheme: string, excludeCapabilities?: string[] }>`  
**Default**: `[]`

Add custom URI schemes for language server support beyond the required default
schemes (`file`, `apexlib`, `vscode-test-web`, `memfs`, `reefs`, and
`sf-org-metadata`). `sf-org-metadata` is reserved for Org Catalog Apex source
artifacts and is always included; it cannot be added, removed, or excluded
through this setting.

**Example**:

```json
{
  "apex.environment.additionalDocumentSchemes": [
    { "scheme": "orgtest" },
    {
      "scheme": "custom",
      "excludeCapabilities": ["codeLens", "hover"]
    }
  ]
}
```

---

### Missing Artifact Resolution

Configure automatic discovery and loading of missing type definitions.

#### `apex.findMissingArtifact.enabled`

**Type**: `boolean`  
**Default**: `true`

Enable automatic finding and loading of missing artifacts when go-to-definition or hover encounters an unknown type.

Resolution checks the workspace first. If no workspace artifact matches, the
desktop extension uses the Salesforce services extension API v2
`OrgMetadataCatalog` to find Apex classes, triggers, and sObjects in the active
default org. Apex classes and triggers use read-only `sf-org-metadata:` URIs
and are not written into the workspace.

For sObjects, the language server consumes the catalog describe payload and
builds a native symbol table. It does not compile generated faux `.cls` files.
When a matching `CustomObject` component exists, object navigation targets its
component document. A matching, recorded `CustomField` child is used for field
navigation; otherwise the field targets the object document. A REST describe
may include standard fields without retrievable metadata source, so a described
field alone does not create a catalog field-document target. For a described
sObject with no `CustomObject` component, the extension instead stages a
read-only `apex-org-artifact:/sobject/{name}.sobject.json` virtual JSON
document. Object and field navigation target ranges in that document. It is an
extension-owned content provider, is not synchronized to the language server as
Apex source, and does not modify the Org Metadata Catalog.

If there is no active default org, authorization fails, source is protected, or
the services extension or its v2 catalog is unavailable, resolution degrades to
the existing suppressed/not-found behavior without retrying in a loop. A
`TargetOrgRef` change to a different org ID evicts `sf-org-metadata` and
`apex-org-artifact` language-server state and clears the staged describe-only
documents; a username-only change does not. Eviction uses the language server's
validated `workspace/executeCommand` URI-scheme eviction command, then refreshes
diagnostics; it does not restart the language server. A serialized sObject
describe larger than 5 MiB is rejected before it crosses the worker boundary.

The catalog adapter isolates the services API from the wire payload and native
parser symbol-table boundary. Pulling a resolved org class into the workspace is
intentionally left as a separate future feature.

#### `apex.findMissingArtifact.blockingWaitTimeoutMs`

**Type**: `number` (milliseconds)  
**Default**: `2000`

Maximum time to wait for artifact loading before returning partial results.

#### `apex.findMissingArtifact.indexingBarrierPollMs`

**Type**: `number` (milliseconds)  
**Default**: `100`

Polling interval while waiting for workspace indexing to complete.

#### `apex.findMissingArtifact.maxCandidatesToOpen`

**Type**: `number`  
**Default**: `3`

Maximum number of candidate files to open when searching for a missing type.

#### `apex.findMissingArtifact.timeoutMsHint`

**Type**: `number` (milliseconds)  
**Default**: `1500`

Timeout hint for background artifact searches.

#### `apex.findMissingArtifact.enablePerfMarks`

**Type**: `boolean`  
**Default**: `false`

Enable performance marks for artifact resolution timing analysis.

---

### Workspace Loading

Configure batch loading of workspace files.

#### `apex.loadWorkspace.enabled`

**Type**: `boolean`  
**Default**: `true`

Enable workspace-wide file loading for comprehensive cross-file analysis.

#### `apex.loadWorkspace.maxConcurrency`

**Type**: `number`  
**Default**: `50`

Maximum number of files to process concurrently during workspace load.

#### `apex.loadWorkspace.yieldInterval`

**Type**: `number`  
**Default**: `50`

Number of files to process before yielding control to other tasks.

#### `apex.loadWorkspace.yieldDelayMs`

**Type**: `number` (milliseconds)  
**Default**: `25`

Delay after yielding to prevent blocking the event loop.

#### `apex.loadWorkspace.batchSize`

**Type**: `number`  
**Default**: `100`

Number of files per batch when loading workspace.

#### `apex.loadWorkspace.includeSfdxToolsCustomObjects`

**Type**: `boolean`  
**Default**: `false`

Include `.sfdx/tools/sobjects/customObjects` stubs in the workspace scan.

#### `apex.loadWorkspace.maxFileCount`

**Type**: `number`  
**Default**: (no limit)

Maximum number of files to discover during workspace load. Applied only in development mode.

---

### Queue Processing

Fine-tune the LSP request queue for your workload.

#### `apex.queueProcessing.maxConcurrency`

**Type**: `object`

Maximum concurrent requests per priority level:

- `CRITICAL`: `100` (reserved for internal system tasks)
- `IMMEDIATE`: `50` (hover, completion, signature help, document close)
- `HIGH`: `50` (document open, definition, document symbols, semantic tokens)
- `NORMAL`: `25` (document changes and saves, diagnostics, references)
- `LOW`: `10` (code actions, rename, CodeLens, folding ranges)
- `BACKGROUND`: `5` (background enrichment)

**Example**:

```json
{
  "apex.queueProcessing.maxConcurrency": {
    "IMMEDIATE": 100,
    "HIGH": 50,
    "NORMAL": 25
  }
}
```

#### `apex.queueProcessing.maxTotalConcurrency`

**Type**: `number`  
**Default**: `9` on desktop, `4` on web

Global limit on total concurrent requests across all priorities. When exceeded, only `NORMAL`, `LOW`, and `BACKGROUND` requests are held back.

#### `apex.queueProcessing.yieldInterval`

**Type**: `number`  
**Default**: `50`

Number of requests to process before yielding.

#### `apex.queueProcessing.yieldDelayMs`

**Type**: `number` (milliseconds)  
**Default**: `25`

Delay after yielding to prevent event loop blocking.

---

### Scheduler Settings

Configure queue scheduler behavior.

#### `apex.scheduler.queueCapacity`

**Type**: `object`

Maximum queue size per priority level (all default to `200`).

#### `apex.scheduler.maxHighPriorityStreak`

**Type**: `number`  
**Default**: `50`

Maximum consecutive high-priority requests before processing lower priorities (prevents starvation).

#### `apex.scheduler.idleSleepMs`

**Type**: `number` (milliseconds)  
**Default**: `1`

Sleep duration when queue is idle.

#### `apex.scheduler.queueStateNotificationIntervalMs`

**Type**: `number` (milliseconds)  
**Default**: `200`

Interval for queue state notifications (visible in status bar and queue viewer).

---

### Deferred Reference Processing

Configure background processing of type references.

#### `apex.deferredReferenceProcessing.deferredBatchSize`

**Type**: `number`  
**Default**: `50`

Number of deferred references to process per batch.

#### `apex.deferredReferenceProcessing.initialReferenceBatchSize`

**Type**: `number`  
**Default**: `50`

Number of references to process synchronously before deferring.

#### `apex.deferredReferenceProcessing.enableCrossFileDeferral`

**Type**: `boolean`  
**Default**: `false`

Enqueue cross-file type references for background resolution during workspace load instead of skipping them.

---

### Symbol Graph Pre-population

#### `apex.symbolGraph.enabled`

**Type**: `boolean`  
**Default**: `true`

Load the namespaces in `apex.symbolGraph.preloadNamespaces` into the symbol graph at server startup to reduce the first-file compilation penalty.

#### `apex.symbolGraph.preloadNamespaces`

**Type**: `string[]`  
**Default**: `["Database", "System"]`

Standard Apex namespaces to pre-populate. Use `"*"` to load all namespaces.

---

### Worker Threads (Experimental)

Settings under `apex.experimental.workers` take effect on server restart.

#### `apex.experimental.workers.enabled`

**Type**: `boolean`  
**Default**: `true`

Run LSP processing on internal worker threads. When `false`, all processing happens on the language server's main thread.

#### `apex.experimental.workers.lspRequest.poolSize`

**Type**: `number` (1-14)  
**Default**: `3`

Number of LSP request workers. Clamped to the available CPUs minus 2 (2 on web).

#### `apex.experimental.workers.dataOwner.concurrency`

**Type**: `number` (1-50)  
**Default**: `10`

Maximum concurrent symbol update requests handled by the data owner worker.

#### `apex.experimental.workers.compilation.poolSize`

**Type**: `number` (1-14)  
**Default**: `2`

Number of compilation workers.

#### `apex.experimental.workers.compilation.concurrency`

**Type**: `number` (1-20)  
**Default**: `1`

Concurrent requests admitted per compilation worker. This does not add parsing threads; use `poolSize` for CPU parallelism.

#### `apex.experimental.workers.resourceLoader.enabled`

**Type**: `boolean`  
**Default**: `true`

Spawn a dedicated resource-loader worker for standard library loading.

---

### Debug Settings

Configure Node.js debugging (desktop only).

#### `apex.debug`

**Type**: `"off"` | `"inspect"` | `"inspect-brk"`  
**Default**: `"off"`  
**Desktop Only**

Enable Node.js debugging:

- **`off`**: No debugging
- **`inspect`**: Enable debugging without breaking on startup
- **`inspect-brk`**: Enable debugging with break on startup

#### `apex.debugPort`

**Type**: `number`  
**Default**: `6009`  
**Desktop Only**

Port for Node.js debugger.

---

### Capability Overrides

#### `apex.custom`

**Type**: `object`

**Default**: `{}`

Override individual server capabilities after the selected server mode is
applied. For example, disable semantic error reporting while retaining the
other development-mode capabilities:

```json
{
  "apex.custom": {
    "publishDiagnostics": false,
    "diagnosticProvider": false
  }
}
```

Restart the Apex language server after changing capability overrides so the
client and server renegotiate their capabilities.

---

### Legacy Settings

#### `apex.enable`

**Type**: `boolean`  
**Default**: `true`

Enable/disable the extension.

#### `apex.trace.server`

**Type**: `"off"` | `"messages"` | `"verbose"`  
**Default**: `"off"`

LSP message tracing for debugging (logs to the "Apex Language Server Extension (Worker/Server)" output channel).

## Commands

Access commands via Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`).

### General Commands

- **SFDX: Restart Apex-LS-TS Language Server** (`apex-ls-ts.restart.server`)  
  Restart the language server if unresponsive. Also available by clicking the Apex server language status item.

- **SFDX: Show All Apex Logs** (`apex.showAggregatedLogs`)  
  View combined logs from extension and language server.

- **SFDX: Show Queue State Dashboard** (`apex-ls-ts.showQueueState`)  
  Display real-time queue state and processing statistics.

- **SFDX: Show Performance Settings** (`apex-ls-ts.showPerformanceSettings`)  
  View current performance configuration.

- **SFDX: Show Symbol Graph** (`apex-ls-ts.showGraph`)  
  Visualize type dependencies in the workspace.

### Log Level Commands

Quickly change log verbosity without editing settings:

- **SFDX: Set Apex-LS-TS Log Level: Error** (`apex-ls-ts.setLogLevel.error`)
- **SFDX: Set Apex-LS-TS Log Level: Warning** (`apex-ls-ts.setLogLevel.warning`)
- **SFDX: Set Apex-LS-TS Log Level: Info** (`apex-ls-ts.setLogLevel.info`)
- **SFDX: Set Apex-LS-TS Log Level: Debug** (`apex-ls-ts.setLogLevel.debug`)

### Profiling Commands (Desktop Only)

Interactive profiling control when `apex.environment.profilingMode` is `"interactive"`:

- **SFDX: Start Performance Profiling** (`apex.profiling.start`)  
  Begin collecting profiling data.

- **SFDX: Stop Performance Profiling** (`apex.profiling.stop`)  
  Stop profiling and save data to file.

- **SFDX: Show Profiling Status** (`apex.profiling.status`)  
  Check if profiling is currently active.

---

## Views

### Apex Explorer

The extension contributes an **Apex-LS-TS Explorer** view container to the Activity Bar. No views are currently registered in it.

---

## Usage Examples

### Example 1: Performance-Focused Settings

For large codebases prioritizing speed:

```json
{
  "apex.environment.serverMode": "production",
  "apex.commentCollection.associateCommentsWithSymbols": false,
  "apex.commentCollection.enableForDocumentSymbols": false,
  "apex.commentCollection.enableForFoldingRanges": false,
  "apex.performance.commentCollectionMaxFileSize": 51200,
  "apex.performance.documentChangeDebounceMs": 500,
  "apex.queueProcessing.maxConcurrency": {
    "IMMEDIATE": 100,
    "HIGH": 50,
    "NORMAL": 15
  }
}
```

### Example 2: Development-Focused Settings

For active development with full features:

```json
{
  "apex.environment.serverMode": "development",
  "apex.environment.symbolStateRecorderDetail": "summary",
  "apex.commentCollection.enableCommentCollection": true,
  "apex.commentCollection.includeSingleLineComments": true,
  "apex.commentCollection.associateCommentsWithSymbols": true,
  "apex.performance.documentChangeDebounceMs": 200,
  "apex.logLevel": "debug",
  "apex.worker.enablePerformanceLogs": true
}
```

### Example 3: Profiling for Performance Analysis (Desktop)

```json
{
  "apex.environment.profilingMode": "interactive",
  "apex.environment.profilingType": "both",
  "apex.environment.profilingTag": "my-test-suite",
  "apex.worker.enablePerformanceLogs": true,
  "apex.worker.logCategories": ["STARTUP", "LSP", "PERFORMANCE"]
}
```

Then use **Apex: Start Profiling** and **Apex: Stop Profiling** commands to capture specific scenarios.

---

## Troubleshooting

### Language Server Not Starting

1. **Check Output Panel**: View → Output → "Apex Language Server Extension (Client)" or "Apex Language Server Extension (Worker/Server)"
2. **Restart Server**: Run "SFDX: Restart Apex-LS-TS Language Server" command
3. **Verify Files**: Ensure workspace contains `.cls`, `.trigger`, or `.apex` files
4. **Check Conflicts**: Disable other Apex extensions

### Performance Issues

1. **Switch to Production Mode**: Set `"apex.environment.serverMode": "production"`
2. **Reduce Comment Collection**: Disable expensive comment features:
   ```json
   {
     "apex.commentCollection.associateCommentsWithSymbols": false,
     "apex.performance.commentCollectionMaxFileSize": 51200
   }
   ```
3. **Increase Debounce**: `"apex.performance.documentChangeDebounceMs": 500`
4. **Adjust Queue Concurrency**: Lower values for `apex.queueProcessing.maxConcurrency`
5. **Profile Performance** (desktop): Enable profiling to identify bottlenecks

### High Memory Usage

1. **Reduce Concurrency**: Lower `apex.queueProcessing.maxConcurrency` values.
2. **Profile the Workload** (desktop): Capture a profile to identify the
   request or workspace operation retaining memory.
3. **Check the Effective Heap Cap**: Inspect the **Apex Language Server
   Extension (Worker/Server)** Output channel after startup. The configured
   `apex.environment.jsHeapSizeGB` request cannot expand a cap that VS Code's
   Electron runtime does not honor.
4. **Report Reproducible Capacity Limits**: Include the project shape, active
   files, effective cap, and a profile or trace. Very large projects require
   bounded or partitioned semantic state rather than a larger extension heap.

### Settings Not Applying

1. Most settings apply without a restart; `apex.environment.serverMode`, `apex.environment.symbolStateRecorderDetail`, `apex.custom`, and `apex.experimental.workers.*` require restarting the language server. Changing `apex.environment.jsHeapSizeGB` automatically restarts the desktop language client.
2. Check for typos in `settings.json`
3. Verify JSON syntax
4. Use Command Palette: "Preferences: Open Settings (JSON)" to edit directly

### Queue Saturation

If you see queue warnings in the status bar:

1. **View Queue State**: Run "SFDX: Show Queue State Dashboard" command
2. **Increase Capacity**: Adjust `apex.scheduler.queueCapacity`
3. **Increase Concurrency**: Raise `apex.queueProcessing.maxConcurrency`
4. **Check Logs**: Enable performance logs to identify slow operations

---

## Support & Feedback

- **Issues**: [GitHub Issues](https://github.com/forcedotcom/apex-language-support/issues)
- **Repository**: [apex-language-support](https://github.com/forcedotcom/apex-language-support)

---

## License

BSD-3-Clause
