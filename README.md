# Apex Language Support

# This repository is experimental - DO NOT USE

This repository contains a set of packages that collectively implement language support for Salesforce Apex, following the Language Server Protocol (LSP) specification.

## Architecture Overview

The project is structured as a monorepo with several interconnected packages that serve different purposes in the language support ecosystem.

```mermaid
graph TD
    subgraph "Core Components"
        apex-parser-ast[apex-parser-ast]
        lsp-compliant-services[lsp-compliant-services]
        apex-lsp-shared[apex-lsp-shared]
    end

    subgraph "Runtime"
        apex-ls[apex-ls]
        apex-lsp-client[apex-lsp-client]
        apex-lsp-vscode-extension[apex-lsp-vscode-extension]
        extension-api[apex-language-server-extension-api]
    end

    subgraph "Testing & Development"
        apex-lsp-testbed[apex-lsp-testbed]
    end

    %% Core dependencies
    apex-lsp-shared --> apex-parser-ast
    apex-parser-ast --> lsp-compliant-services
    apex-lsp-shared --> lsp-compliant-services

    %% Runtime implementation
    lsp-compliant-services --> apex-ls
    apex-lsp-shared --> apex-lsp-client
    apex-lsp-client --> apex-lsp-vscode-extension
    extension-api --> apex-lsp-vscode-extension
    apex-ls -. "bundle copied at build time" .-> apex-lsp-vscode-extension

    %% Testing dependencies
    apex-lsp-client --> apex-lsp-testbed
    apex-parser-ast --> apex-lsp-testbed
```

Arrows point from a dependency to its consumer. `esbuild-presets` (shared build configuration) is used by most packages and omitted for clarity.

## Package Descriptions

### Core Components

- **apex-parser-ast**: Parses Apex with the ANTLR-based `@apexdevtools/apex-parser`, builds symbol tables, runs semantic validation, and owns symbol resolution and the standard Apex library artifacts
- **lsp-compliant-services**: Implements LSP services (completion, hover, definition, references, rename, diagnostics, etc.), the `LSPQueueManager`, and worker-side request processing
- **apex-lsp-shared**: Provides shared utilities including logging, settings, notifications, and the worker wire schemas used across the language server ecosystem

### Runtime

- **apex-ls**: Apex Language Server entry points for Node.js and the browser (`server.node.ts`, `server.ts`), the `LCSAdapter` connection handler, and the multi-worker topology
- **apex-lsp-client**: Transport-agnostic LSP client SDK (`ApexClientCore` and an `RpcConnection` port)
- **apex-lsp-vscode-extension**: The VS Code extension (desktop and web) that launches the server and integrates with VS Code's extension API
- **apex-language-server-extension-api**: Public activation API contract that the VS Code extension exposes to other extensions

### Testing & Development

- **apex-lsp-testbed**: Testing utilities, performance benchmarks, and integration tests for the language server

## Language Server Implementation

The `apex-ls` package implements the language server. On desktop, the VS Code extension launches it as a separate Node.js process over stdio (`dist/server.node.js`). On the web, the extension starts it in a Web Worker (`dist/server.web.js`). Both builds use the same LSP handlers and an in-memory document store (`ApexStorage` in `lsp-compliant-services`).

### Request Processing Pipeline

All LSP requests follow a single mandatory path regardless of whether workers are active:

```
LSP Client → LCSAdapter (connection handler)
           → LSPQueueManager (priority scheduling)
           → worker dispatcher (route to coordinator or worker)
           → Response
```

The `LSPQueueManager` uses a five-level priority scheduler (`Immediate`, `High`, `Normal`, `Low`, `Background`) with starvation relief. Priority scheduling and worker dispatch are orthogonal concerns: the queue controls _when_ a request runs; the dispatcher (created by `makeWorkerDispatcher` in `apex-ls/src/server/WorkerCoordinator.ts` and installed with `LSPQueueManager.setWorkerDispatcher`) controls _where_.

#### Request routing

`DISPATCH_ROUTING` in `packages/apex-ls/src/server/WorkerCoordinator.ts` is the single source of truth:

| Target              | Request types                                                                                                                                                                                                       |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Data-owner worker   | `documentOpen`, `documentChange`, `documentSave`, `documentClose`, `filesCreated`, `filesDeleted`, `filesRenamed`, `uriSchemeEvicted`                                                                               |
| Request-pool worker | `hover`, `definition`, `completion`, `signatureHelp`, `diagnostics`, `references`, `rename`, `prepareRename`, `implementation`, `codeAction`, `codeLens`, `documentSymbol`, `semanticTokens`, `crossFileEnrichment` |
| Coordinator only    | `foldingRange`, `workspaceSymbol`, `executeCommand`, `resolve`, `findMissingArtifact`, `prerequisiteEnrichment`, `documentLoad`                                                                                     |

When the topology is not active, every request runs on the coordinator.

### Multi-Worker Topology

When `apex.experimental.workers.enabled` is `true` (the default), the language server spawns an internal worker topology using Effect `effect/rpc` workers (`@effect/platform-node` on desktop, `@effect/platform-browser` on the web). The LSP client is unaware of workers; they are entirely internal to the language server.

```mermaid
graph TB
    subgraph "VS Code Extension Host"
        Client["LSP Client"]
    end

    subgraph "Language Server Main Thread (Coordinator)"
        LCS["LCSAdapter\nLSP Connection Handler"]
        Queue["LSPQueueManager\nPriority Scheduler"]
        Dispatch["Worker dispatcher\nRoute by DISPATCH_ROUTING"]
        Mediator["CoordinatorAssistanceMediator\nCross-worker IPC router"]
        RLProxy["ResourceLoaderProxy\nStdlib IPC bridge"]
        LCS --> Queue
        Queue --> Dispatch
        LCS --- Mediator
        Mediator --- RLProxy
    end

    subgraph "Resource-Loader Worker"
        RL["ResourceLoader\nProtobuf cache · ZIP archive"]
    end

    subgraph "Data-Owner Worker"
        DO["SymbolManager\nCanonical workspace symbol graph\nDocument lifecycle · Batch ingestion"]
        CP["Compiler workers (×M)\nCompileApexFile"]
        DO --> CP
    end

    subgraph "Request-Pool Workers (×N)"
        EW1["lspRequest worker #1"]
        EW2["lspRequest worker #2"]
    end

    Client <-->|"LSP over stdio\nor worker messages"| LCS
    Dispatch -->|"DispatchHover · DispatchDefinition\nDispatchReferences · ..."| EW1
    Dispatch -->|"DispatchHover · DispatchDefinition\nDispatchReferences · ..."| EW2
    Dispatch -->|"DispatchDocumentOpen/Change\nWorkspaceBatchIngest\nQueryGraphData"| DO
    EW1 <-.->|"dataOwner:*\nresourceLoader:*"| Mediator
    EW2 <-.->|"dataOwner:*\nresourceLoader:*"| Mediator
    Mediator <-.->|"read · write-back"| DO
    Mediator <-.->|"stdlib queries"| RLProxy
    RLProxy <-->|"Effect RPC"| RL
```

#### Worker roles

| Role                                   | Count                                         | Responsibility                                                                                                                                                                                                           |
| -------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Coordinator**                        | 1 (language server main thread)               | LSP connection, queue scheduling, worker dispatch, cross-worker IPC mediation, coordinator-only requests                                                                                                                 |
| **Data-owner** (`dataOwner`)           | 1                                             | Canonical `SymbolManager` and stored document content; document lifecycle and file events; workspace batch ingestion; `QuerySymbolSubset`, `UpdateSymbolSubset`, `QueryGraphData`, and rename/references support queries |
| **Compiler** (`compiler`)              | M per data owner (default 2)                  | Spawned by the data owner. Compiles Apex files in parallel; only exposes `InitializeCompilationWorker` and `CompileApexFile`                                                                                             |
| **Request pool** (`lspRequest`)        | N (default 3, clamped to `1..max(1, cpus-2)`) | Stateless handlers for every request-pool type in the routing table                                                                                                                                                      |
| **Resource-loader** (`resourceLoader`) | 0 or 1 (default 1)                            | Read-only standard library: symbol tables from the protobuf cache, source from the ZIP archive, namespace index                                                                                                          |

#### Cross-worker IPC patterns

Request-pool workers are stateless. For each request they:

1. **Load**: fetch symbol data for the target file (and its dependencies) from the data owner with `dataOwner:*` assistance calls routed through the `CoordinatorAssistanceMediator`.
2. **Process**: run the LSP handler locally against a transient `SymbolManager`.
3. **Resolve stdlib**: send `resourceLoader:*` calls (for example `resourceLoader:resolveClass` and `resourceLoader:getSymbolTable`) through the mediator to the resource-loader worker.
4. **Write back**: send `UpdateSymbolSubset` to the data owner when enrichment produced new symbol data.

Find references and rename use a two-phase scan instead. First, the data owner returns candidate documents (`FindOccurrenceCandidates`). Then the request-pool worker parses each candidate on its own and scans its references. Candidates are not ingested into the shared graph.

#### Wire protocol

Worker messages are Effect `Schema.TaggedClass` types defined in `packages/apex-lsp-shared/src/workerWireSchemas.ts` (compiler messages are in `compilationWorkerWireSchemas.ts`). Each class declares its success and failure schemas. `WorkerInit` negotiates `WIRE_PROTOCOL_VERSION`. RPC endpoints are grouped by role in `packages/apex-ls/src/workerRpcContract.ts` (`DataOwnerWorkerRpcGroup`, `RequestPoolWorkerRpcGroup`, `ResourceLoaderWorkerRpcGroup`), with the compiler group in `packages/apex-ls/src/compiler/CompilationWorkerRpc.ts`.

#### Transport isolation

`WorkerTopologyTransport` (`packages/lsp-compliant-services/src/workers/WorkerTransport.ts`) abstracts spawn/send/dispatch/shutdown behind opaque `WorkerHandle`/`PoolHandle` types and is used by `initializeTransportTopology`. Production uses `initializeTopology` with `makeNodeWorkerLayer` (desktop) or `makeBrowserWorkerLayerFactory` (web). Unit tests implement the transport with a mock to run without real threads.

### Worker Settings

```
apex.experimental.workers.enabled                  boolean   default: true
apex.experimental.workers.lspRequest.poolSize      number    default: 3 (min: 1, clamped to max(1, cpus-2))
apex.experimental.workers.dataOwner.concurrency    number    default: 10
apex.experimental.workers.compilation.poolSize     number    default: 2
apex.experimental.workers.compilation.concurrency  number    default: 1
apex.experimental.workers.resourceLoader.enabled   boolean   default: true
```

The defaults are resolved from the server-side defaults (`DEFAULT_APEX_SETTINGS` in `apex-lsp-shared`), so every client (VS Code, web, tests, direct LSP) sees the same values. On Node.js, setting the `APEX_WORKER_EXPERIMENT` environment variable forces the topology on regardless of configuration.

Workers inherit debug flags (`apex.debug`, `apex.debugPort`) and profiling mode (`apex.environment.profilingMode`) from the main process via `WorkerExecArgvBuilder`. The configured `apex.environment.jsHeapSizeGB` value is translated from `--max-old-space-size` into Node worker `resourceLimits.maxOldGenerationSizeMb`, rather than forwarded as an `execArgv` flag. The data-owner worker receives the full configured limit; each request-pool worker receives a fixed 4096 MB limit; each compiler worker receives a bounded fraction; the resource-loader retains Node’s default limit. Worker debug ports are auto-assigned and logged to the Output panel with role labels (e.g. `[apex-worker-dataOwner]`).

For worker-topology vocabulary see [`packages/apex-ls/CONTEXT.md`](packages/apex-ls/CONTEXT.md).

## Server Mode Configuration

The Apex Language Server supports different operational modes optimized for different environments:

### Server Modes

- **Production Mode**: Optimized for performance and stability in production environments
- **Development Mode**: Full feature set with enhanced debugging and development workflows

### Mode Configuration

The extension determines the server mode in this order (`determineServerMode` in `packages/apex-lsp-vscode-extension/src/utils/serverUtils.ts`):

1. **Environment Variable Override**: Set `APEX_LS_MODE=production` or `APEX_LS_MODE=development`
2. **Setting**: An explicit user or workspace value for `apex.environment.serverMode`
3. **Extension Mode**: `development` when VS Code runs the extension in Development or Test mode, otherwise `production`

For detailed information about server mode configuration and capabilities, see:

- [Server Mode Override Documentation](packages/apex-lsp-vscode-extension/docs/server-mode-override.md)
- [LSP Compliant Services README](packages/lsp-compliant-services/README.md)

## Client Libraries

### npm Packages

The extension activation API is published to npm by `publish-extension-api.yml`
alongside each extension release:

```bash
npm install @salesforce/apex-language-server-extension-api
```

`release-npm.yml` is prepared to publish `@salesforce/apex-lsp-shared`,
`@salesforce/apex-lsp-parser-ast`, `@salesforce/apex-lsp-client`, and
`@salesforce/apex-ls` once the packages are created on npm and registered for
trusted publishing. The remaining workspace packages are internal and consumed
through pnpm workspace links (`workspace:*`). See
[Releasing the npm packages](docs/releasing-npm-packages.md).

## Requirements

- Node.js (latest LTS recommended)
- pnpm (managed through Corepack)

## Installation

```bash
# Clone the repository
git clone <repository-url>
cd apex-language-support

# Install dependencies
corepack enable
pnpm install
```

## Development

To build all packages, run the following command from the root of the repository:

```bash
# Build all packages
pnpm run compile
```

The root `tsconfig.json` is a TypeScript solution configuration: it contains no
source files and references each package's own TypeScript project. Add a
reference when adding a TypeScript package so editor language services and
solution builds load the package through its package-level configuration.

Other useful commands for development include:

```bash
# Run all tests
pnpm run test

# Run all tests with coverage
pnpm run test:coverage

# Lint all packages
pnpm run lint

# Fix linting issues
pnpm run lint:fix
```

### Building and Packaging the VS Code Extension

To build and package the VS Code extension (`.vsix` file), run the following command from the root of the repository:

```bash
# Build and package the VS Code extension
pnpm --filter apex-language-server-extension run package
```

The packaged extension will be available in the `packages/apex-lsp-vscode-extension` directory.

## Testing and Code Coverage

Tests run on Vitest. Coverage uses `@vitest/coverage-v8`, and `scripts/merge-coverage.js` merges the per-package reports with Istanbul.

### Running Tests with Coverage

```bash
# Run all tests with coverage
pnpm run test:coverage

# Generate a consolidated coverage report for the entire repository
pnpm run test:coverage:report
```

### Coverage Reports

After running the test coverage commands, coverage reports are available:

- **Package-level reports:** Generated in each package's `coverage` directory
- **Consolidated repository report:** Generated in the root `coverage` directory

The coverage reports include:

- HTML reports for interactive viewing (`coverage/lcov-report/index.html`)
- LCOV reports for CI integration
- Text summaries in the console
- JSON coverage data for further processing

### Coverage Thresholds

Coverage thresholds are set in each `vitest.config.mts` (root and per package). The root configuration uses:

- Statements: 10%
- Branches: 10%
- Functions: 10%
- Lines: 10%

These thresholds can be adjusted per package as needed.

## CI/CD and Release Processes

This project uses GitHub Actions for continuous integration and releases. Extension release logic runs in shared reusable workflows from [`salesforcecli/github-workflows`](https://github.com/salesforcecli/github-workflows). See [docs/releasing.md](docs/releasing.md) for details.

### Automated Workflows

#### CI Pipeline (`ci.yml`)

- **Trigger**: Push or pull request to `main`, or manual dispatch
- **Platforms**: `ubuntu-latest` and `windows-latest` with Node.js `22.12.0`, `lts/*`, and `current`
- **Tasks**: Linting, compilation, testing with coverage, test quality checks, browser compilation, and packaging

#### Release Workflows

##### VS Code Extension Release

- **Nightly Release** (`nightly.yml`): Runs daily at 04:00 UTC or by manual dispatch (`branch`, `dry-run`). Bumps to an odd minor version, tags `v{VERSION}-nightly.{YYYYMMDD}`, and creates a GitHub Release with the universal and web VSIX files. It does not publish to a marketplace.
- **Promote Nightly to Pre-release** (`promote-prerelease.yml`): Runs Wednesdays at 07:00 UTC or manually. Publishes an eligible nightly to the VS Code Marketplace pre-release channel and Open VSX, then publishes the matching extension API with the `pre-release` dist-tag.
- **Promote Pre-release to Stable** (`promote-stable.yml`): Manual only. Repackages with an even minor version, publishes to the Marketplace and Open VSX, then publishes the extension API with the `latest` dist-tag.
- **Manual Publish** (`manual-publish.yml`): Publishes a release tag or CI run artifact to the selected registries.

##### NPM Packages Release

The `release-npm.yml` workflow publishes the npm packages:

- **Supported Packages**: `@salesforce/apex-lsp-shared`, `@salesforce/apex-lsp-parser-ast`, `@salesforce/apex-lsp-client`, and `@salesforce/apex-ls`. Other workspace packages are private, or (the extension API) released with the extension.
- **Triggers**: Manual dispatch
- **Features**:
  - Conventional commit-based version bumping, per package
  - Publishing level by level, so dependencies reach npm first
  - Change detection to avoid unnecessary releases
  - See [`docs/releasing-npm-packages.md`](docs/releasing-npm-packages.md) for releasing and for keeping `.github/npm-release.json` current

### Release Strategies

#### Version Bumping

- **Auto**: Determined by conventional commits (`fix:` → patch, `feat:` → next odd minor, breaking change → next major)
- **Pre-release**: Uses odd minor versions (1.1.x, 1.3.x)
- **Stable**: Uses even minor versions (1.0.x, 1.2.x), set when promoting to stable

#### Nightly Builds

- Daily scheduled builds that create GitHub Releases tagged `v{VERSION}-nightly.{YYYYMMDD}`
- Not published to a marketplace until promoted

### Manual Release Process

To manually trigger a release:

1. **VS Code Extension**:

   ```bash
   # Go to Actions tab in GitHub
   # Select "Nightly Release", "Manual Publish",
   # "Promote Nightly to Pre-release", or "Promote Pre-release to Stable"
   # Set dry-run=true to test first
   ```

2. **NPM Packages**: Dispatch `release-npm.yml` with `dry-run: true` first. The extension API is published automatically by `publish-extension-api.yml` after each extension release.

### Dry-Run Mode

The release workflows support dry-run mode for testing:

- Simulates the entire release process without making actual changes
- Shows what would be released and to which registries
- Displays version bump calculations
- Perfect for testing release configurations

### Dependencies

The workflows require several tools and dependencies:

- **Node.js 22.x**: For building and packaging
- **pnpm** (via Corepack): For installing dependencies and running scripts
- **jq**: For JSON processing (pre-installed on Ubuntu runners)
- **GitHub CLI**: For creating releases and dispatching workflows
- **VSCE/OVSX**: For publishing to marketplaces

## License

Licensed under the BSD 3-Clause license.
For full license text, see LICENSE.txt file in the repo root or https://opensource.org/licenses/BSD-3-Clause
