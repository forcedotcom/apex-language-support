# LSP Compliant Services

Standard Language Server Protocol (LSP) compliant services for the Apex Language Server.

## Overview

This package implements services that conform to the LSP specification, providing core language features for Apex development within any LSP-compatible editor or IDE.

`@salesforce/apex-lsp-compliant-services` is an internal workspace package, not published to npm; other packages in this monorepo depend on it via `"@salesforce/apex-lsp-compliant-services": "workspace:*"`.

## Features

- Text document synchronization with intelligent caching
- Code completion
- Hover information
- Document symbols
- Semantic-token span encoding
- Persistent storage interface for AST, symbol tables, and references
- Platform-agnostic capabilities system with mode-based optimization
- Per-listener parse result caching for optimal performance

## Dependencies

- `@salesforce/apex-lsp-parser-ast`: Apex language parser and AST functionality from this monorepo
- `@salesforce/apex-lsp-shared`: Shared settings, capabilities, logging, and wire schemas from this monorepo
- `effect`: Effect runtime used by services and the request queue
- `vscode-languageserver`: VSCode Language Server implementation
- `vscode-languageserver-protocol`: LSP protocol definitions

## Document Synchronization

The server handles all standard LSP document synchronization events (`didOpen`, `didChange`, `didSave`, `didClose`) with intelligent caching to avoid redundant parsing.

### Parse Result Caching

A unified cache stores parse results keyed by document URI and version during an
editor session. Response caches that can outlive that session also validate the
exact document content:

- **Version-based invalidation**: Cache entries are invalidated when document versions change.
- **Reopen safety**: A reused document-symbol response must match URI, version,
  and content because LSP versions restart after `didClose`.
- **LRU eviction**: Least recently used entries are evicted when the cache is full.
- **Type-safe retrieval**: Specialized getter methods for symbol tables and folding ranges.

### Document Symbols

Document-symbol requests compile a request-local, parser-owned layered
`'private'` declaration outline rather than reusing an arbitrary cached symbol
table. That level applies public, protected, and private declaration collection.
The outline retains declarations, visibility, hierarchy, and source ranges,
while skipping method-body locals, nested body scopes, expression references,
and same-file reference correction. This keeps the outline complete without
paying for semantic data that an LSP document-symbol response does not consume.
Cached outline responses are reusable only for the same URI, version, and
content snapshot.

### Folding Ranges

Folding ranges are cached only for the same URI, version, and source snapshot.
The provider recompiles after a reopen that reuses a version with different
content.

### Diagnostic Freshness

The cache keeps parser diagnostics separate from thorough semantic diagnostics.
`diagnosticState` records the document version, parser diagnostic revision, semantic
graph revision (when complete), completeness, and any known prerequisite state.

- Parser diagnostics remain available while semantic enrichment is pending.
- A result is marked `parser`, `partial`, `complete`, or `blocked`; incomplete
  results are never treated as complete semantic diagnostics.
- A syntax-incomplete parse remains parser-only: its recovered symbols can
  support editor mechanics, but diagnostics skip semantic validation,
  enrichment, and cross-file resolution until a later error-free parse.
- Cached semantic diagnostics are reused only when both the document version and
  semantic graph revision match the current request.
- Semantic validators run only when the retrieved symbol table matches the
  current document version. Otherwise, diagnostics remain parser-only and
  `diagnosticState` records the pending symbol-table prerequisite.
- Every newer document version invalidates both parser and semantic diagnostics.
  In particular, a metadata-only lifecycle merge cannot relabel diagnostics from
  prior source text as diagnostics for the new version.
- An older source or graph completion cannot replace a newer cached state.
- Local diagnostic requests await the exact parser snapshot through an
  event-driven URI-and-version waiter rather than polling the cache.

The following services produce or use cached document state:

- **DocumentProcessingService**: Handles `didOpen` and `didChange` events
- **DocumentSaveProcessingService**: Handles `didSave` events
- **DiagnosticProcessingService**: Provides diagnostic information
- **ApexDocumentSymbolProvider**: Provides document outline/symbols
- **ApexFoldingRangeProvider**: Computes and reuses folding ranges for the current source snapshot

### Document Processing Pipeline

1. LSP document event received
2. Check for cached parse results
3. On cache hit, return cached data immediately
4. On cache miss, perform full compilation with appropriate listener
5. Store results in cache
6. Update global symbol table and cross-file reference graph
7. Return processed results to client

### Cache Configuration

The document state cache (`DocumentStateCache`) holds up to 100 documents by default (the `maxSize` constructor argument). It is not configurable through server settings.

## Request Prerequisite Orchestration

The `PrerequisiteOrchestrationService` ensures all LSP requests have the required symbol enrichment level before processing.

Syntax-incomplete symbol tables are an exception. ANTLR recovery can retain
useful declarations, but cannot establish a complete semantic model, so the
service does not promote those tables through enrichment or cross-file
resolution.

### Detail Levels

Symbol tables are progressively enriched through layered compilation:

- **`'public-api'`**: Fast, public-only symbol collection for immediate feedback
- **`'protected'`**: Adds protected members for inheritance analysis
- **`'private'`**: Adds private members (full visibility)
- **`'full'`**: Adds method-body locals and block contents on top of `'private'`

### Prerequisite Requirements by Request Type

Canonical enrichment requirements are defined in
`src/config/lspRequestPolicy.ts` (`LSP_REQUEST_POLICY`). Worker-facing content,
dependency, failure, cache-reuse, and write-back behavior is defined in
`src/services/LspRequestPreparationPolicy.ts`.

| Request Type     | Required Detail Level | Rationale                                   |
| ---------------- | --------------------- | ------------------------------------------- |
| `documentSymbol` | `'private'`           | Parses the live buffer for a same-file outline; does not import the canonical graph |
| `hover`          | `'full'`              | Resolve symbols inside method bodies        |
| `completion`     | `'private'`           | Same-file members for completion context    |
| `diagnostics`    | `'full'`              | Need all members for complete validation    |
| `codeAction`     | `'private'`           | Optional cursor context; refactorings parse the live buffer separately |
| `references`     | `'full'`              | Need all members to find all references     |
| `definition`     | `'full'`              | Need all members for accurate navigation    |

Code actions require live content and build a separate parser-owned,
request-local context for range-based refactorings. Their imported private table
is optional cursor context, uses no dependency prefetch, and is not written back
to the data owner.

### Enrichment Process

When a request requires a higher detail level than currently available, the system progressively applies visibility layers without re-parsing. The cached parse tree is walked again with additional listeners, making enrichment significantly faster than a full reparse.

Each layer is applied at most once per file. The symbol table tracks its current detail level to prevent redundant enrichment.

In the worker topology, live cursor requests first ask the data owner to
promote the exact URI, document version, content, and required detail level
through its compiler pool. The coordinator coalesces matching promotions and
the request worker reloads the canonical table. It performs a request-local
compile only if that table is still insufficient; a canonical promotion does
not require an enrichment write-back.

### Cold-Read Routing for Self-Loading Requests

The worker-topology queue normally waits for the data owner to commit an open
document's lifecycle compilation before dispatching graph-backed requests.
Requests that compile their current cursor snapshot from the request's
parser-supplied `content` bypass that readiness gate and go directly to a
request-pool worker. This prevents a cold Web document from falling back to the
coordinator-local service, which has no worker-assistance port.

Find-references is self-loading: its request-pool worker recompiles the cursor
file at full detail before resolving parser-owned occurrences, then queries the
data owner for stored-workspace occurrences. The bypass applies only to the
cursor file's lifecycle readiness; missing, stale, or still-ingesting stored
workspace tables can still make the result incomplete.

Worker RPC sends large parser-owned DTOs using native structured clone rather
than JSON round trips. RPC boundaries construct plain-data symbol-table views;
when a worker rehydrates one as a `SymbolTable`, it also restores local runtime
helpers such as `TypeInfo` namespace accessors.

## Capabilities System

The capabilities system (from `@salesforce/apex-lsp-shared`) provides platform-agnostic feature management with mode-specific optimizations.

### Server Modes

- **Production Mode**: Conservative, production-ready feature set with full text document sync. Separate sets for web (`PRODUCTION_WEB_CAPABILITIES`, includes hover, definition, references, folding ranges) and desktop (`PRODUCTION_DESKTOP_CAPABILITIES`: document symbols, code lens, execute command, semantic tokens). Completion, diagnostics, and rename are not advertised.
- **Development Mode**: Extends the production web set with completion, diagnostics, rename, implementation, code actions, and custom Apex capabilities. Also uses full text document sync.

### Usage

```typescript
import { ApexCapabilitiesManager } from '@salesforce/apex-lsp-shared';

const manager = ApexCapabilitiesManager.getInstance();
manager.setMode('development');
const capabilities = manager.getCapabilities();
```

Custom overrides can be applied via `LSPConfigurationManager`:

```typescript
import { LSPConfigurationManager } from '@salesforce/apex-lsp-shared';

const configManager = new LSPConfigurationManager({
  customCapabilities: {
    hoverProvider: false,
  },
});
configManager.setMode('development');
const capabilities = configManager.getCapabilities();
```

Capability definitions live in `packages/apex-lsp-shared/src/capabilities/ApexLanguageServerCapabilities.ts`.

## Semantic Tokens

The package exports a parser-owned `SemanticTokenSpan` contract and
`encodeSemanticTokenSpans` utility for producing LSP semantic-token responses.
The encoder accepts single-line, already-classified spans and discards invalid or
overlapping spans. For identical ranges, declaration spans take precedence;
compatible modifiers are merged.

Semantic-token requests compile the current document with the full collector's
`'references-only'` body mode. This retains parser-owned body references needed
for token classification while avoiding construction of method-local symbols and
nested body scopes that the token response does not consume. The performance
suite compares this profile with full body collection, and its attribution test
verifies semantic-token parity.

```typescript
import {
  encodeSemanticTokenSpans,
  type SemanticTokenSpan,
} from '@salesforce/apex-lsp-compliant-services';

const spans: SemanticTokenSpan[] = [
  {
    start: { line: 0, character: 6 },
    end: { line: 0, character: 10 },
    tokenType: 'class',
    tokenModifiers: ['declaration'],
    precedence: 0,
  },
];

const tokens = encodeSemanticTokenSpans(spans);
```

## Configuration

The language server accepts configuration through standard LSP mechanisms:

- Initial configuration via `initializationOptions` in the LSP initialize request
- Runtime configuration changes via `workspace/didChangeConfiguration` notifications
- Client-specific configuration files (e.g., VS Code `settings.json`)

Configuration changes are applied immediately without requiring a server restart.

### Configuration Sections

The server reads Apex settings from the `apex` section of the received configuration (`settings.apex`), falling back to `apexLanguageServer` and then to the configuration object itself (`ApexSettingsManager.updateFromLSPConfiguration` in `@salesforce/apex-lsp-shared`).

### Comment Collection Settings

```json
{
  "apex": {
    "commentCollection": {
      "enableCommentCollection": true,
      "includeSingleLineComments": false,
      "associateCommentsWithSymbols": false,
      "enableForDocumentChanges": true,
      "enableForDocumentOpen": true,
      "enableForDocumentSymbols": false,
      "enableForFoldingRanges": false
    }
  }
}
```

- **`enableCommentCollection`** (boolean, default: `true`): Master switch for comment collection.
- **`includeSingleLineComments`** (boolean, default: `false`): Include single-line (`//`) comments in addition to block comments.
- **`associateCommentsWithSymbols`** (boolean, default: `false`): Associate comments with nearby symbols. More computationally expensive.
- **`enableForDocumentChanges`** (boolean, default: `true`): Collect comments when documents are modified.
- **`enableForDocumentOpen`** (boolean, default: `true`): Collect comments when documents are opened.
- **`enableForDocumentSymbols`** (boolean, default: `false`): Collect comments for document symbol requests. Disabled by default for performance.
- **`enableForFoldingRanges`** (boolean, default: `false`): Collect comments for folding range requests. Disabled by default for performance.

### Performance Settings

```json
{
  "apex": {
    "performance": {
      "commentCollectionMaxFileSize": 102400,
      "useAsyncCommentProcessing": true,
      "documentChangeDebounceMs": 300
    }
  }
}
```

- **`commentCollectionMaxFileSize`** (number, default: `102400` for Node.js, `51200` for browser): Maximum file size in bytes for comment collection.
- **`useAsyncCommentProcessing`** (boolean, default: `true`): Use asynchronous processing for comment collection in large files.
- **`documentChangeDebounceMs`** (number, default: `300` for Node.js, `500` for browser): Debounce delay for document change events.

### Environment Settings

```json
{
  "apex": {
    "environment": {
      "profilingMode": "none",
      "profilingType": "cpu",
      "commentCollectionLogLevel": "info",
      "additionalDocumentSchemes": []
    }
  }
}
```

- **`profilingMode`** (string, default: `"none"`): Profiling mode for the language server (desktop only).
  - `"none"`: Disabled.
  - `"full"`: Continuous profiling from server startup. Best for performance testing over a test suite.
  - `"interactive"`: Manual start/stop via inspector API. Best for studying particular events.
- **`profilingType`** (string, default: `"cpu"`): Type of profiling — `"cpu"`, `"heap"`, or `"both"` (desktop only).
- **`commentCollectionLogLevel`** (string, default: `"info"`): Log level for comment collection. Options: `"debug"`, `"info"`, `"warn"`, `"error"`.
- **`additionalDocumentSchemes`** (array, default: `[]`): Additional URI schemes for Apex language services. Each entry has:
  - **`scheme`** (string, required): The URI scheme name.
  - **`excludeCapabilities`** (array, optional): LSP capabilities to exclude. Valid values: `"documentSymbol"`, `"hover"`, `"foldingRange"`, `"diagnostic"`, `"completion"`, `"definition"`, `"codeLens"`, `"executeCommand"`.

  Required default schemes (`"file"`, `"apexlib"`, `"vscode-test-web"`,
  `"memfs"`, `"reefs"`, and `"sf-org-metadata"`) are always included and
  cannot be modified. `sf-org-metadata` is reserved for Org Catalog Apex class
  and trigger source documents; non-Apex metadata under that scheme is not
  selected for Apex language services. Additional schemes apply to all
  capabilities unless explicitly excluded.

### VS Code Configuration Example

```json
{
  "apex.commentCollection.enableCommentCollection": true,
  "apex.commentCollection.includeSingleLineComments": false,
  "apex.commentCollection.associateCommentsWithSymbols": true,
  "apex.performance.commentCollectionMaxFileSize": 200000,
  "apex.environment.profilingMode": "full",
  "apex.environment.profilingType": "both"
}
```

### Environment-Specific Defaults

The language server applies different defaults based on the runtime environment:

- **Node.js**: Higher file size limits (100KB), shorter debounce delays (300ms).
- **Browser**: Lower file size limits (50KB), longer debounce delays (500ms), more conservative memory usage.

## Persistent Storage

The package includes a storage interface for persisting AST, symbol tables, and references across sessions. Host integrations provide runtime-specific implementations — for example, filesystem-backed storage for desktop hosts and browser-backed storage for web hosts.

```typescript
import {
  ApexStorageManager,
  ApexStorageInterface,
} from '@salesforce/apex-lsp-compliant-services';

ApexStorageManager.getInstance({
  storageFactory: (options) => {
    // Provide your host-specific ApexStorageInterface implementation
    throw new Error('Provide a storage implementation for your runtime');
  },
  storageOptions: {
    storagePath: '/path/to/storage',
  },
  autoPersistIntervalMs: 30000,
});

await ApexStorageManager.getInstance().initialize();

const storage: ApexStorageInterface =
  ApexStorageManager.getInstance().getStorage();

connection.onShutdown(async () => {
  await ApexStorageManager.getInstance().shutdown();
});
```

## Development

```bash
# Compile the package
npm run compile

# Run tests
npm run test
```
