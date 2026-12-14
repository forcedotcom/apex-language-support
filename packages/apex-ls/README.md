# Apex Language Server

A web worker-based language server that can run in both browser and Node.js environments, consolidating functionality from multiple packages into a single solution.

## Overview

This package provides an Apex Language Server that runs in web workers, eliminating Node.js API dependencies and creating a single codebase that works consistently across all platforms. It provides:

- Full language server capabilities in both browser and Node.js environments
- Web worker-based architecture for optimal performance
- Platform-agnostic implementation that works in any JavaScript runtime

## Architecture

### Web Worker Foundation

The language server is built around a web worker architecture that provides:

- **Platform Independence**: Runs in web workers that work in both browser and Node.js environments
- **Non-blocking Operations**: Language server operations don't block the main thread
- **Isolated Context**: Server runs in its own isolated context for better security and performance
- **Message-based Communication**: Uses standardized message passing for client-server communication

### Internal Worker Topology

When worker dispatch is enabled, the coordinator owns routing and the LSP
connection. It communicates with role-scoped Effect RPC clients; workers only
receive the operations their role owns:

- **Data owner (one worker):** authoritative workspace and faux-SObject symbol
  graph. It processes document lifecycle events, workspace ingestion, symbol
  queries, and symbol write-backs.
- **Request pool (one or more workers):** parallel, request-scoped LSP work
  such as hover, completion, definition, diagnostics, references, and rename.
  These workers fetch workspace symbols from the data owner rather than owning
  a complete graph. An unchanged local cursor table may be reused only when it
  has no unresolved cross-file references; otherwise the worker refreshes from
  the authoritative data-owner graph.
- **Resource loader (one worker, when configured):** read-only standard Apex
  library access. Other workers reach it through coordinator-mediated RPC.
- **Compilation pool (owned by the data owner):** compiler-only workers used
  for bounded parallel compilation. Their RPC contract accepts initialization
  and compilation operations only.

The coordinator must not transform symbol data: mutations and reconciliation
remain with the data owner, request-result processing remains in the request
pool, and standard-library data remains with the resource loader.

### Desktop Tracing

On desktop, the VS Code extension owns an ephemeral loopback OTLP/HTTP
collector. It supplies the collector URL during server initialization, and the
coordinator and Node workers export completed spans to `POST /v1/traces`.
The extension replays those spans through its configured Salesforce SDK sinks.
Spans are not transported over LSP; selected LSP request payloads carry only
W3C trace context for parentage. Browser workers do not use the collector.

### Request Processing Architecture

The language server implements a sophisticated request processing system:

- **Queue-Based Processing**: All LSP requests flow through a priority-based queue system built on Effect-TS
  - Priority levels: Immediate, High, Normal, Low, Background
  - Automatic timeout and retry handling
  - Starvation prevention for low-priority tasks

- **Layered Compilation**: Progressive symbol enrichment with three visibility layers
  - Public API layer: Fast initial processing for immediate feedback
  - Protected layer: Adds protected members for inheritance analysis
  - Private layer: Full symbol information for complete validation
  - Parse tree reuse eliminates redundant parsing during enrichment

- **Prerequisite Orchestration**: Ensures each request has required data
  - Verifies document exists in storage
  - Ensures symbol table exists and has required enrichment level
  - Automatically triggers layered enrichment when needed
  - Diagnostics return parser results from the current snapshot immediately; semantic enrichment runs in the background and requests a diagnostic refresh

- **Two-Tier Semantic Validation**: Split validation for performance
  - TIER 1 (IMMEDIATE): <500ms, same-file only, runs on every keystroke (42 validators)
  - TIER 2 (THOROUGH): 2-5s, may load artifacts, runs on save (4 validators)

### Key Components

#### 1. Web Worker Language Server (`worker.ts`)

- Implements the LSP protocol in a web worker context
- Handles document processing, diagnostics, and language features
- Uses `BrowserMessageReader` and `BrowserMessageWriter` for communication

#### 2. Client Utilities (`client.ts`)

- Provides utilities for connecting to the web worker language server
- Includes `ApexLspClient` class for high-level client operations
- Handles message passing between main thread and worker

#### 3. Storage Implementation (`storage/WebWorkerStorage.ts`)

- In-memory storage for web worker environments
- Provides temporary storage during worker lifetime
- Includes synchronization methods for persistent storage

#### 4. LCS Adapter (`server/LCSAdapter.ts`)

- Core adapter that connects LSP protocol handlers to the processing services
- Registers all LSP request handlers (diagnostics, hover, completion, etc.)
- Routes requests through LSPQueueManager for priority-based processing
- Manages server lifecycle and capabilities negotiation

#### 5. Logging System (`utils/`)

- `WebWorkerLoggerFactory`: Creates loggers for web worker environments
- `WebWorkerLogNotificationHandler`: Handles log notifications via postMessage
- Sends logs to main thread for display or handling

### Request Flow

When a client sends an LSP request, it flows through the system as follows:

```
Client (Editor)
  ↓ LSP Request (e.g., textDocument/diagnostic)
Web Worker Message Passing
  ↓
LCSAdapter.onDiagnostic()
  ↓
LSPQueueManager.submitRequest('diagnostics', params, {priority: Normal})
  ↓ Queue Scheduling (priority-based)
  ↓ Coordinator readiness confirms current document state before request-pool diagnostics run, so they skip duplicate document-cache polling.
ServiceRegistry → DiagnosticProcessingService
   ↓
Return parser diagnostics from the current snapshot
   ↓
Enqueue prerequisite enrichment
   ├─ Verify document in storage
   ├─ Get/compile symbol table
   └─ Enrich to required detail level (if needed)
   ↓
Request workspace/diagnostic/refresh
   ↓
Client sends next textDocument/diagnostic pull
   ↓
DiagnosticProcessingService.processDiagnostic()
   ├─ TIER 1 Validation (42 validators, <500ms)
   └─ TIER 2 Validation (4 validators, 2-5s)
   ↓
Map semantic results to LSP Diagnostic[] and return to Client
```

## Features

- **Architecture**: Single codebase for browser and Node.js environments
- **Web Worker Support**: Runs language server in isolated worker context
- **Platform Independence**: No Node.js API dependencies
- **Message-based Communication**: Standardized LSP protocol over web workers
- **In-memory Storage**: Optimized storage for web worker environments
- **Enhanced Logging**: Web worker-compatible logging system
- **Backward Compatibility**: Maintains existing browser storage functionality

## Dependencies

- `vscode-languageserver`: VSCode Language Server implementation (browser version)
- `vscode-languageserver-textdocument`: Text document handling
- `vscode-languageserver-protocol`: LSP protocol definitions (transitive; includes JSON-RPC)
- `@salesforce/apex-lsp-parser-ast`: Apex parser and AST
- `@salesforce/apex-lsp-compliant-services`: LSP compliant services
- `@salesforce/apex-lsp-shared`: Shared utilities and logging

## Usage

### Basic Usage

```typescript
import { createApexLspClient, ApexLspClient } from '@salesforce/apex-ls';

// Create a worker with the language server
const worker = new Worker('/path/to/worker.js');

// Create a client
const client = new ApexLspClient(worker);

// Initialize the language server
const result = await client.initialize({
  processId: null,
  rootUri: null,
  capabilities: {},
  workspaceFolders: null,
});
```

### Advanced Usage

```typescript
import { createApexLspClient } from '@salesforce/apex-ls';

// Create a client with custom options
const client = createApexLspClient({
  worker: new Worker('/path/to/worker.js'),
  logger: {
    error: (msg) => console.error(msg),
    warn: (msg) => console.warn(msg),
    info: (msg) => console.info(msg),
    log: (msg) => console.log(msg),
  },
  autoListen: true,
});

// Use the client
const connection = client.connection;
const worker = client.worker;

// Initialize
const result = await client.initialize({
  processId: null,
  rootUri: 'file:///workspace',
  capabilities: {
    textDocument: {
      documentSymbol: {},
      diagnostic: {},
    },
  },
  workspaceFolders: [],
});

// Clean up
client.dispose();
```

### Web Worker Entry Point

```typescript
// In your worker script
import { createWebWorkerLanguageServer } from '@salesforce/apex-ls/worker';

// The server will auto-start when imported
```

### Client Entry Point

```typescript
// In your main application
import { createApexLspClient } from '@salesforce/apex-ls/client';

const client = createApexLspClient({
  worker: new Worker('./worker.js'),
});
```

## API Reference

### `createApexLspClient(options)`

Creates an Apex LSP client that connects to a web worker language server.

**Parameters:**

- `options.worker`: The Worker instance running the language server
- `options.logger`: Optional logger for the connection
- `options.autoListen`: Whether to automatically listen on the connection (default: true)

**Returns:** `LanguageServerInitResult`

### `ApexLspClient`

Main class for the Apex Language Server client.

**Constructor:** `new ApexLspClient(worker, logger?)`

**Methods:**

- `initialize(params)`: Initialize the language server
- `sendNotification(method, params?)`: Send a notification
- `sendRequest(method, params?)`: Send a request
- `onNotification(method, handler)`: Register notification handler
- `onRequest(method, handler)`: Register request handler
- `dispose()`: Clean up resources

### `WebWorkerStorage`

In-memory storage implementation for web worker environments.

**Methods:**

- `get(key)`: Get a value from storage
- `set(key, value)`: Set a value in storage
- `delete(key)`: Delete a value from storage
- `clear()`: Clear all storage
- `syncWithMainThread(data?)`: Sync with main thread
- `loadFromMainThread(data)`: Load data from main thread

## Development

```bash
# Build the package
npm run build

# Watch for changes during development
npm run dev
```

### Build and Runtime Modules

The desktop server (`dist/server.node.js`) and its internal Node worker
(`dist/worker.platform.js`) are CommonJS artifacts because the extension and
test harness spawn them through CommonJS. Their esbuild configurations resolve
Effect's ESM export conditions (`import`, `module`, and `default`) and bundle
the resolved modules into those CommonJS artifacts; do not remove those
conditions merely because the output format is CJS.

During extension development, the bundled desktop server is the default. Set
`APEX_LS_DEBUG_USE_INDIVIDUAL_FILES=true` only to launch the individual Node
build for debugging with an ESM-aware loader; its extensionless ESM imports do
not resolve with Node's standard ESM loader.

The Node worker also forces the parser's ANTLR dependency to its CommonJS entry.
This prevents ANTLR's ESM-only `createRequire(import.meta.url)` path from being
emitted into the CommonJS worker bundle. Browser worker bundles remain IIFEs
with browser/worker export conditions.

## Server Mode and Capabilities

The browser language server supports different operational modes optimized for web environments:

### Server Modes

- **Production Mode**: Optimized for performance and stability in browser environments
  - Conservative memory usage
  - Disabled expensive features for better performance
  - Optimized for web worker constraints

- **Development Mode**: Full feature set for development workflows
  - Enhanced debugging capabilities
  - Full feature set when performance allows
  - Better error reporting and logging

### Mode Configuration

The server mode is automatically determined based on the environment and can be configured through:

1. **Environment Variable**: `APEX_LS_MODE=production` or `APEX_LS_MODE=development`
2. **Initialization Options**: Passed during server initialization
3. **Auto-detection**: Based on environment and performance settings

### Capabilities System

The browser server uses the same platform-agnostic capabilities system as the Node.js implementation, ensuring consistent behavior across environments while optimizing for browser constraints.

For detailed information about capabilities and server modes, see:

- [Capabilities Documentation](../lsp-compliant-services/docs/CAPABILITIES.md)
- [LSP Implementation Status](../lsp-compliant-services/docs/LSP_IMPLEMENTATION_STATUS.md)

## Web Integration

To integrate this language server into a web-based editor:

1. Add this package as a dependency
2. Set up the proper message passing between your editor and the language server
3. Configure the editor to use the language server for Apex files
4. Configure server mode based on your application's needs

See the [Language Server Protocol](https://microsoft.github.io/language-server-protocol/) documentation for more details on LSP integration in web environments.

## Bundle Outputs

Starting with v1.1.0 this package ships pre-bundled artifacts in `bundle/` that are published to npm:

| File         | Format             | Use-case                                 |
| ------------ | ------------------ | ---------------------------------------- |
| `index.mjs`  | ES Module (ES2020) | Modern browsers / bundlers (recommended) |
| `index.js`   | CommonJS           | Legacy tooling that still requires CJS   |
| `index.d.ts` | Type Declarations  | Type-safe consumption from TypeScript    |

> **Note** Because we generate a single, side-effect-free bundle (`"sideEffects": false` in `package.json`), downstream bundlers can safely tree-shake any unused code.

### Supported Browsers / ECMAScript Target

The bundle is transpiled to the `es2020` target. That means it runs natively in all evergreen browsers (Chrome 88+, Firefox 78+, Edge 90+, Safari 14+). If you need to support older environments you can continue to transpile our ESM build through your own Babel/ESBuild pipeline.
