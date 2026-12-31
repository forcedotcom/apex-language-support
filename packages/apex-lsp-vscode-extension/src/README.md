# Apex Language Server Extension - Modular Architecture

This directory contains the refactored Apex Language Server extension with a modular architecture. The original large `extension.ts` file has been broken down into focused, single-responsibility modules.

## Module Structure

### Core Modules

- **`extension.ts`** - Main entry point with simplified activation/deactivation logic; returns the public `ApexExtensionApi`
- **`index.ts`** - Barrel export file for the extension's public modules
- **`types.ts`** - Type definitions and interfaces
- **`constants.ts`** - Configuration constants and enums

### Functional Modules

- **`logging.ts`** - Logging system management and output channel handling
- **`status-bar.ts`** - Language status item creation and state management
- **`commands.ts`** - Command registration and execution logic
- **`configuration.ts`** - Workspace settings and configuration management
- **`server-config.ts`** - Server and client options creation
- **`error-handling.ts`** - Error handling, retry logic, and recovery
- **`language-server.ts`** - Core language server lifecycle management
- **`languageClientMiddleware.ts`** - Language client middleware (CodeLens callbacks, hover, workspace file sync)
- **`codeLensCommandHandlers.ts`** - VS Code CodeLens callback registry exposed through `ApexExtensionApi.codeLens`
- **`missing-artifact-handler.ts`** - Handler for server `apex/findMissingArtifact` requests (workspace and org catalog lookup)
- **`workspace-loader.ts`**, **`workspace-load-handler.ts`**, **`workspace-find-files.ts`**, **`workspace-namespace-provenance.ts`**, **`workspaceFileSync.ts`** - Workspace discovery, batch loading, and file lifecycle sync
- **`extensionServerOperations.ts`** - Extension-private requests (graph data, profiling)
- **`polyfills.ts`** - Browser polyfills loaded before the extension entry point

### Subdirectories

- **`apexlib/`** - `apexlib:` standard-library document provider; resolves
  virtual documents through the language server
- **`graph/`**, **`queue/`**, **`settings/`**, **`webviews/`** - Symbol graph, queue state, and performance settings webviews
- **`logging/`** - Server log notification handling
- **`observability/`** - Extension tracing and span collection
- **`services/`** - Salesforce services extension integration (org metadata catalog, default org watcher)
- **`utils/`** - Server mode and environment detection

## Module Responsibilities

### `extension.ts`

- Main extension entry point
- Orchestrates module initialization
- Handles activation and deactivation flow

### `types.ts`

- `ExtensionState` - Global state interface
- `WorkspaceSettings` - Configuration settings interface
- `DebugConfig` - Debug configuration interface

### `constants.ts`

- `EXTENSION_CONSTANTS` - Core extension constants
- `STATUS_BAR_TEXT` - Status bar display text
- `STATUS_BAR_TOOLTIPS` - Status bar tooltips
- `DEBUG_CONFIG` - Debug configuration constants

### `logging.ts`

- Output channel management
- Log level configuration
- Timestamped logging with message types

### `status-bar.ts`

- Language status item lifecycle
- State-based status updates
- Visual feedback management

### `commands.ts`

- Command registration
- Restart logic coordination
- State management for retry logic

### `configuration.ts`

- Workspace settings retrieval
- Configuration change listeners
- Settings validation and defaults

### `server-config.ts`

- Server options creation (desktop: Node child process over stdio)
- Client options configuration
- Debug mode handling

### `error-handling.ts`

- Retry logic with exponential backoff
- Error recovery strategies
- User notification management

### `language-server.ts`

- Language client lifecycle (desktop Node client or web worker client)
- Server start/stop/restart logic
- State change monitoring

## Benefits of Modular Architecture

1. **Single Responsibility** - Each module has a clear, focused purpose
2. **Maintainability** - Easier to locate and modify specific functionality
3. **Testability** - Individual modules can be tested in isolation
4. **Reusability** - Modules can be reused across different contexts
5. **Readability** - Smaller, focused files are easier to understand
6. **Collaboration** - Multiple developers can work on different modules simultaneously

## Usage

The main extension file (`extension.ts`) demonstrates how to use the modular components (simplified):

```typescript
import { initializeExtensionLogging } from './logging';
import { createApexServerStatusItem } from './status-bar';
import {
  initializeCommandState,
  registerRestartCommand,
  setRestartHandler,
} from './commands';
import { startLanguageServer, restartLanguageServer } from './language-server';
import { createVsCodeCodeLensCallbackRegistry } from './codeLensCommandHandlers';

export async function activate(
  context: vscode.ExtensionContext,
): Promise<ApexExtensionApi> {
  const codeLens = createVsCodeCodeLensCallbackRegistry();

  // Initialize modules in order
  initializeExtensionLogging(context);
  initializeCommandState(context);
  createApexServerStatusItem(context);

  // Set up restart handler
  setRestartHandler(() => restartLanguageServer(context, codeLens));
  registerRestartCommand(context);

  // Start the language server
  await startLanguageServer(context, codeLens);
  return { client: createPublicClient(), codeLens };
}
```

## State Management

The extension uses a distributed state management approach where each module manages its own state while providing controlled access through exported functions. This prevents tight coupling while maintaining data consistency.

## Error Handling

Error handling is centralized in the `error-handling.ts` module, which provides:

- Consistent error logging
- Retry logic with exponential backoff
- User-friendly error messages
- Recovery strategies

## Configuration

Configuration management is handled by the `configuration.ts` module, which:

- Retrieves workspace settings
- Provides type-safe configuration access
- Handles configuration change events
- Manages default values

This modular approach makes the extension more maintainable, testable, and easier to extend with new features.
