# Contributing to Apex Language Support

Thank you for your interest in contributing to the Apex Language Support project! This document provides guidelines and setup instructions to help you get started.

## Prerequisites

Before you begin, ensure your development environment meets these requirements:

- **Node.js**: v22.12.0 or higher on 22.x, or v24.0.0 or higher (`engines` in `package.json`)
- **pnpm**: v12.26.0 (pinned in `packageManager`, managed through Corepack)
- Git

## Development Environment Setup

1. **Fork and clone the repository**:

   ```bash
   git clone https://github.com/your-username/apex-language-support.git
   cd apex-language-support
   ```

2. **Install dependencies**:

   ```bash
    corepack enable
    pnpm install
   ```

3. **Build the project**:
   ```bash
    pnpm run compile
   ```

## Project Structure & Architecture

The project is organized as a **pnpm workspace monorepo** with multiple interconnected packages. The architecture follows a layered approach with clear separation of concerns:

### Package Overview

```
packages/
├── apex-parser-ast/              # Core AST parsing functionality
├── apex-lsp-shared/             # Shared utilities (logging, settings, priorities, protocol types)
├── lsp-compliant-services/       # Standard LSP protocol implementations
├── apex-ls/                      # Language server implementation
├── apex-lsp-client/              # Language client utilities
├── apex-language-server-extension-api/ # Public extension API contract
├── apex-lsp-vscode-extension/    # VS Code extension (desktop & web)
├── apex-lsp-testbed/             # Testing utilities and benchmarks
└── esbuild-presets/              # Shared esbuild configuration
```

### Layer Architecture

1. **Foundation Layer**:
   - `apex-lsp-shared`: Shared utilities (logging, settings, priorities, protocol types) across all packages
   - `apex-parser-ast`: Core parsing, AST generation, and symbol analysis

2. **Service Layer**:
   - `lsp-compliant-services`: Standard LSP services (hover, completion, etc.)

3. **Server Layer**:
   - `apex-ls`: Language server implementation for Node.js, browser, and web worker environments

4. **Client Layer**:
   - `apex-lsp-client`: Language client utilities
   - `apex-language-server-extension-api`: Public API contract for other extensions
   - `apex-lsp-vscode-extension`: VS Code extension for both desktop and web environments

5. **Testing Layer**:
   - `apex-lsp-testbed`: Integration tests and performance benchmarks

### Key Configuration Files

#### Root Configuration

- **`package.json`**: Monorepo configuration, workspace definitions, root scripts, and Wireit task configuration
- **`tsconfig.json`**: Root TypeScript config (extends `tsconfig.base.json`)
- **`tsconfig.base.json`**: Shared TypeScript compiler options, project references, and path mappings
- **`vitest.config.mts`**: Root Vitest configuration for testing
- **`eslint.config.mjs`**: ESLint configuration for code quality
- **`.prettierrc`**: Code formatting rules

#### Build & Bundling

- **`esbuild.config.ts`**: TypeScript bundling configuration (in packages)
- **`scripts/merge-coverage.js`**: Test coverage aggregation
- **`scripts/sync-vscode-version.js`**: VS Code version synchronization

#### Development Tools

- **`.husky/`**: Git hooks for pre-commit checks
- **`commitlint.config.cjs`**: Commit message linting rules
- **`.releaserc.json`**: Semantic release configuration

## Build Tools & Technologies

### Primary Build Tools

1. **Wireit**: Monorepo build system with intelligent caching and parallel execution
2. **TypeScript**: Primary language with strict type checking
3. **esbuild**: Fast TypeScript bundler used across the monorepo
4. **Vitest**: Testing framework with coverage reporting
5. **ESLint + Prettier**: Code quality and formatting

### Build Pipeline Overview

The build system uses **Wireit** for orchestrating builds across the monorepo with the following task hierarchy:

```
precompile → compile → bundle → package
     ↑           ↑        ↑        ↑
  Generate   TypeScript  Create   VS Code
  resources  compilation bundles  extensions
```

### Task Dependencies (from package.json wireit configuration)

Wireit tasks are defined in the `wireit` field of each package's `package.json`. Dependencies use workspace references:

```json
{
  "wireit": {
    "precompile": {
      "dependencies": ["<workspace>:precompile"],
      "output": ["src/generated/**", "out/**"]
    },
    "compile": {
      "dependencies": [
        "precompile",
        "<workspace>:precompile",
        "<workspace>:compile"
      ],
      "output": ["out/**", "*.tsbuildinfo"],
      "files": ["src/**/*.ts", "src/generated/**"]
    },
    "bundle": {
      "dependencies": ["compile", "<workspace>:compile", "<workspace>:bundle"],
      "output": ["dist/**", "out/**"]
    },
    "package": {
      "dependencies": ["bundle", "<workspace>:package"]
    }
  }
}
```

## Build Target Hierarchies

### 1. Dependency Resolution Order

The build system automatically resolves dependencies in this order:

```
apex-lsp-shared (foundation)
         ↓
apex-parser-ast (core parsing)
         ↓
lsp-compliant-services (services)
         ↓
apex-ls (unified server)
         ↓
apex-lsp-client (client)
         ↓
apex-lsp-vscode-extension (extension)
```

### 2. Build Targets by Package

Each package supports these build targets:

- **`precompile`**: Generate resources, copy files, prepare for compilation (only packages that need it, such as `apex-parser-ast` and the extension)
- **`compile`**: TypeScript compilation to JavaScript + declaration files
- **`bundle`**: Create optimized bundles using esbuild
- **`package`**: Create distributable packages (extensions only)
- **`test`**: Run unit tests
- **`test:coverage`**: Run tests with coverage reporting
- **`lint`**: Code quality checks
- **`clean`**: Remove build artifacts

### 3. Special Build Configurations

#### VS Code Extension

The extension bundles the `apex-ls` server at build time (`packages/apex-lsp-vscode-extension/package.json`):

```json
"bundle": {
  "command": "tsx esbuild.config.ts",
  "dependencies": ["compile", "../esbuild-presets:compile", "../apex-ls:bundle"],
  "output": ["dist/**", "server-bundle/**"]
}
```

The same extension package produces both VSIX variants: `package` (universal desktop + browser VSIX) and `package-web` (web-target VSIX), plus `-prerelease` variants of each.

## Intra-Module Dependencies

### Package Dependency Graph

```mermaid
graph TD
    A[apex-lsp-shared] --> B[apex-parser-ast]
    A --> C[lsp-compliant-services]
    A --> E[apex-ls]
    A --> D[apex-lsp-client]

    B --> C
    B --> E

    C --> E

    D --> H[apex-lsp-vscode-extension]
    C --> H
    A --> H
    X[apex-language-server-extension-api] --> H
    E -. bundled at build time .-> H

    B --> K[apex-lsp-testbed]
    D --> K
    A --> K
```

### TypeScript Path Mappings

The root `tsconfig.base.json` defines path mappings for cross-package imports (pointing at each package's compiled `out/` directory):

```json
{
  "paths": {
    "@salesforce/apex-lsp-shared": ["packages/apex-lsp-shared/out"],
    "@salesforce/apex-lsp-parser-ast": ["packages/apex-parser-ast/out"],
    "@salesforce/apex-lsp-compliant-services": [
      "packages/lsp-compliant-services/out"
    ]
    // ... other mappings
  }
}
```

### Runtime Dependencies

#### Core Dependencies

- **@apexdevtools/apex-parser**: External Apex parser
- **antlr4**: Parser runtime for ANTLR-generated parsers
- **vscode-languageserver**: LSP protocol implementation
- **vscode-languageserver-textdocument**: Document handling utilities

#### Development Dependencies

- **wireit**: Build orchestration
- **typescript**: Type checking and compilation
- **vitest**: Testing framework
- **eslint**: Code linting
- **prettier**: Code formatting

## Development Workflow

### Building

This project uses **Wireit** for smart incremental builds that only rebuild what has changed:

- **Build all packages**:

  ```bash
  pnpm run compile
  ```

- **Build a specific package** (will also build its dependencies):

  ```bash
  pnpm --filter @salesforce/apex-lsp-parser-ast run compile
  ```

- **Clean build** (remove all build artifacts):

  ```bash
  pnpm run clean
  ```

- **Bundle packages** (create optimized bundles):
  ```bash
  pnpm run bundle
  ```

### Building Extensions

For VS Code extensions specifically:

```bash
# Build extension (includes both desktop and web)
pnpm --filter apex-language-server-extension run package
```

### Testing

- **Run all tests**:

  ```bash
  pnpm test
  ```

- **Run tests with coverage**:

  ```bash
  pnpm run test:coverage
  ```

### Code Quality

- **Check code style**:

  ```bash
  pnpm run lint
  ```

- **Fix code style issues**:
  ```bash
  pnpm run lint:fix
  ```

## TypeScript Declaration Files

Each package generates TypeScript declaration files (`.d.ts`) to provide type information for consumers:

- Generated during the `compile` phase
- Located in the `out/` directory of most packages (see each package's `types` field)
- Referenced by the `types` field in each package's `package.json`
- Enable IntelliSense and type checking for package consumers

When creating new modules or modifying existing ones, ensure your code is properly typed so the declaration files are accurate and useful.

## Commit Guidelines

This project follows [Conventional Commits](https://www.conventionalcommits.org/) to standardize commit messages and make the development history clear and readable.

### Commit Format

Each commit message consists of a **header**, a **body**, and a **footer**. The header has a specific format that includes a **type**, a **scope**, and a **subject**:

```
<type>(<scope>): <subject>

<body>

<footer>
```

Examples:

```
feat(apex-lsp-parser-ast): Add support for custom annotations

fix(apex-lsp-compliant-services): Correct hover information display

docs(repo): Update README with new installation instructions
```

### Creating Commits

Create commits with `git commit` and use the conventional commit format shown above.
The repo's Husky hooks validate commit messages so mistakes are caught before the
commit is accepted.

### Commit Types

- **feat**: A new feature
- **fix**: A bug fix
- **docs**: Documentation only changes
- **style**: Changes that do not affect the meaning of the code (formatting, etc.)
- **refactor**: A code change that neither fixes a bug nor adds a feature
- **perf**: A code change that improves performance
- **test**: Adding missing tests or correcting existing tests
- **build**: Changes that affect the build system or external dependencies
- **ci**: Changes to CI configuration files and scripts
- **chore**: Other changes that don't modify src or test files
- **revert**: Reverts a previous commit

### Scopes

The scope specifies the part of the codebase your change affects. The `commit-msg` hook only accepts the scopes listed in `commitlint.config.cjs`:

- **apex-lsp-parser-ast**: Changes to the parser/AST package
- **apex-lsp-client**: Changes to the language client package
- **apex-lsp-compliant-services**: Changes to standard LSP services
- **apex-lsp-extension**: Changes to the VS Code extension
- **apex-lsp-web**: Changes to web-specific support
- **infra**: Infrastructure changes
- **docs**: Documentation changes
- **build**: Build system changes
- **ci**: CI/CD changes
- **deps**: Dependency updates
- **repo**: Repository-level changes

## Code Style Guidelines

This project follows these code style practices:

- Use TypeScript for all new code
- Follow the existing patterns in the codebase
- All files must include the BSD 3-Clause license header
- Use ESLint and Prettier for code formatting
- Write comprehensive JSDoc comments for public APIs
- Follow Google's Technical Writing Style Guide for documentation

## Pull Request Process

1. Create a new branch for your feature or bugfix
2. Make your changes, including appropriate tests
3. Ensure all tests pass and linting rules are satisfied
4. Update documentation as needed
5. Submit a pull request with a clear description of the changes

## Troubleshooting

### Build Issues

- **Wireit cache issues**: Run `pnpm run clean` to clear build artifacts
- **TypeScript path resolution**: Ensure packages are built in dependency order
- **Missing dependencies**: Run `pnpm install` in the root directory

### pnpm Workspace Issues

If you encounter issues with pnpm workspaces:

- Enable Corepack to use the pnpm version pinned in `package.json`:
  ```bash
   corepack enable
   pnpm run compile
  ```

### Extension Development

- **VS Code extension not loading**: Check the extension manifest and ensure all required files are bundled
- **Language server not starting**: Check the output channel for error messages
- **Missing features**: Verify that the required services are included in the server bundle

## Performance Considerations

- **Incremental builds**: Wireit automatically handles incremental building based on file changes
- **Parallel execution**: Tasks that don't depend on each other run in parallel
- **Caching**: Build outputs are cached to avoid redundant work
- **Bundle optimization**: Use `pnpm run bundle` for optimized production builds

## License

By contributing to this project, you agree that your contributions will be licensed under the project's BSD 3-Clause license.
