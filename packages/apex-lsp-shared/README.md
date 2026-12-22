# Apex LSP Shared (`@salesforce/apex-lsp-shared`)

This package provides shared utilities for the Apex Language Server ecosystem, including logging, priority definitions, capabilities management, settings management, and custom LSP protocol extensions.

## Features

- **Priority System**: Five-level priority system for queue-based request scheduling
- **Logging System**: Unified logging with LSP integration and standalone console support
- **Memory-Efficient Enums**: Type-safe, bidirectional enum replacement with Zod validation
- **Capabilities Management**: Platform-agnostic server capabilities with mode-based optimization
- **Settings Management**: Configuration management for language server settings
- **Custom LSP Protocol**: Extensions for artifact resolution, workspace loading, and active-document semantic state
- **Type Safety**: Full TypeScript support with proper typing across all utilities

## Installation

This is an internal workspace package; it is not published to npm. Other packages in this monorepo consume it through the pnpm workspace:

```json
"dependencies": {
  "@salesforce/apex-lsp-shared": "workspace:*"
}
```

## Usage

### Priority System

The package provides a five-level priority system used by the LSP queue for request scheduling:

```typescript
import { Priority, AllPriorities } from '@salesforce/apex-lsp-shared';

// Priority levels (1 = highest, 5 = lowest)
Priority.Immediate; // 1 - Critical tasks that must execute immediately
Priority.High; // 2 - High-priority tasks (e.g., user-facing requests)
Priority.Normal; // 3 - Standard priority tasks (default for most requests)
Priority.Low; // 4 - Low-priority tasks (e.g., background analysis)
Priority.Background; // 5 - Background tasks (e.g., cleanup, maintenance)

// Get all priority values in order
console.log(AllPriorities);
// [Priority.Immediate, Priority.High, Priority.Normal, Priority.Low, Priority.Background]
```

#### Usage in Queue System

The priority system integrates with `LSPQueueManager` for request scheduling:

```typescript
// Submit a request with specific priority
await queueManager.submitRequest('diagnostics', params, {
  priority: Priority.Normal,
});

// High-priority request for immediate user feedback
await queueManager.submitRequest('hover', params, {
  priority: Priority.Immediate,
});

// Low-priority work (e.g. code actions, rename, code lens)
await queueManager.submitRequest('codeAction', params, {
  priority: Priority.Low,
});
```

Default priorities per request type are defined in `LSP_REQUEST_POLICY` (`lsp-compliant-services/src/config/lspRequestPolicy.ts`).

#### Priority Assignment Guidelines

| Priority     | Use Case                  | Examples                                       |
| ------------ | ------------------------- | ---------------------------------------------- |
| `Immediate`  | User-triggered, blocks UI | Hover, completion, signature help              |
| `High`       | User-facing, high impact  | Document open, definition, document symbols    |
| `Normal`     | Standard operations       | Document change/save, diagnostics, references  |
| `Low`        | Deferred work             | Code actions, rename, code lens, folding range |
| `Background` | Maintenance tasks         | Prerequisite enrichment                        |

### Memory-Efficient Enums

The `defineEnum` utility provides a memory-efficient alternative to traditional TypeScript enums with bidirectional mapping and Zod validation:

```typescript
import { defineEnum } from '@salesforce/apex-lsp-shared';

// Basic enum with custom values
const Status = defineEnum([
  ['Active', 1],
  ['Inactive', 0],
  ['Pending', 2],
] as const);

// Bidirectional mapping
console.log(Status.Active); // 1
console.log(Status[1]); // 'Active'

// Enum with default values (array indices)
const Colors = defineEnum([['Red'], ['Green'], ['Blue']] as const);

console.log(Colors.Red); // 0
console.log(Colors[0]); // 'Red'

// Mixed custom and default values
const Priority = defineEnum([
  ['Low', 1],
  ['Medium'], // defaults to 2 since 1 is taken
  ['High', 10],
  ['Critical'], // defaults to 3 (next unused index)
] as const);
```

#### Validation and Type Safety

```typescript
import {
  defineEnum,
  isValidEnumKey,
  isValidEnumValue,
} from '@salesforce/apex-lsp-shared';

const Status = defineEnum([
  ['Active', 1],
  ['Inactive', 0],
] as const);

// Runtime validation
isValidEnumKey(Status, 'Active'); // true
isValidEnumKey(Status, 'Invalid'); // false
isValidEnumValue(Status, 1); // true
isValidEnumValue(Status, 999); // false

// Zod validation schemas
Status.keySchema.parse('Active'); // ✅ Valid
Status.keySchema.parse('Invalid'); // ❌ Throws error
Status.valueSchema.parse(1); // ✅ Valid
Status.valueSchema.parse(999); // ❌ Throws error
```

#### Utility Functions

```typescript
import {
  getEnumKeys,
  getEnumValues,
  getEnumEntries,
} from '@salesforce/apex-lsp-shared';

const Status = defineEnum([
  ['Active', 1],
  ['Inactive', 0],
  ['Pending', 2],
] as const);

getEnumKeys(Status); // ['Active', 'Inactive', 'Pending']
getEnumValues(Status); // [1, 0, 2]
getEnumEntries(Status); // [['Active', 1], ['Inactive', 0], ['Pending', 2]]
```

#### Memory Efficiency Benefits

- **50-75% memory reduction** compared to traditional string enums
- **Bidirectional mapping** without additional storage overhead
- **Frozen objects** prevent accidental modifications
- **Zod validation** built-in for runtime type safety
- **TypeScript support** with full type inference

### LSP Context (Default)

When used within a Language Server, the package automatically integrates with the LSP logging system:

```typescript
import { getLogger } from '@salesforce/apex-lsp-shared';

const logger = getLogger();
logger.info('Language server started');
logger.debug('Processing document');
logger.error('Compilation error occurred');
```

### Standalone Console Logging

For standalone applications or when running outside of an LSP context:

```typescript
import { enableConsoleLogging, getLogger } from '@salesforce/apex-lsp-shared';

// Enable console logging with timestamps
enableConsoleLogging();

const logger = getLogger();
logger.info('Application started');
logger.debug('Debug information');
logger.warn('Warning message');
logger.error('Error message');
```

### Disabling Logging

To disable all logging (useful for production environments):

```typescript
import { disableLogging } from '@salesforce/apex-lsp-shared';

// Disable all logging
disableLogging();
```

## API Reference

### Priority

#### `Priority` (enum)

Five-level priority system for task scheduling:

- `Priority.Immediate = 1`: Critical tasks
- `Priority.High = 2`: High-priority tasks
- `Priority.Normal = 3`: Standard priority
- `Priority.Low = 4`: Low-priority tasks
- `Priority.Background = 5`: Background tasks

#### `AllPriorities` (constant)

Readonly array of all priority values in order from highest to lowest.

### Enum Utilities

#### `defineEnum<T>(entries: T)`

Creates a memory-efficient, type-safe enum with bidirectional mapping.

**Parameters:**

- `entries`: Array of `[key, value?]` tuples where `value` defaults to array index

**Returns:** Frozen object with bidirectional mapping and Zod validation schemas

#### `isValidEnumKey<T>(enumObj: T, key: unknown)`

Checks if a value is a valid enum key with type narrowing.

#### `isValidEnumValue<T>(enumObj: T, value: unknown)`

Checks if a value is a valid enum value with type narrowing.

#### `getEnumKeys<T>(enumObj: T)`

Returns all enum keys as an array.

#### `getEnumValues<T>(enumObj: T)`

Returns all enum values as an array (duplicates removed).

#### `getEnumEntries<T>(enumObj: T)`

Returns all enum entries as `[key, value]` pairs.

### Core Functions

#### `getLogger()`

Returns the current logger instance.

#### `setLoggerFactory(factory: LoggerFactory)`

Sets a custom logger factory.

#### `enableConsoleLogging()`

Enables console-based logging with timestamps for standalone usage.

#### `disableLogging()`

Disables all logging by setting the no-op logger.

### Logger Interface

The logger provides the following methods:

```typescript
interface LoggerInterface {
  log(messageType: LogMessageType, message: string | (() => string)): void;
  debug(message: string | (() => string)): void;
  info(message: string | (() => string)): void;
  warn(message: string | (() => string)): void;
  error(message: string | (() => string)): void;
}
```

### Log Message Types

```typescript
type LogMessageType = 'error' | 'warning' | 'info' | 'log' | 'debug';
```

## Additional Features

### Capabilities Management

The package provides platform-agnostic capabilities management:

```typescript
import {
  ApexCapabilitiesManager,
  LSPConfigurationManager,
} from '@salesforce/apex-lsp-shared';

// Get capabilities manager
const manager = ApexCapabilitiesManager.getInstance();

// Set server mode
manager.setMode('development'); // or 'production'

// Get capabilities for current mode
const capabilities = manager.getCapabilities();
```

### Settings Management

Unified settings management for language server configuration:

```typescript
import {
  ApexSettingsManager,
  generateStartupSummary,
} from '@salesforce/apex-lsp-shared';

// Get settings manager
const settings = ApexSettingsManager.getInstance();

// Update settings (partial; merged into the current settings)
settings.updateSettings({
  apex: {
    environment: { symbolStateRecorderDetail: 'summary' },
    commentCollection: { enableCommentCollection: true },
    performance: { documentChangeDebounceMs: 300 },
  },
});

// Generate configuration summary
const summary = generateStartupSummary(settings.getSettings(), 'development');
console.log(summary);
```

`environment.symbolStateRecorderDetail` controls semantic-state diagnostic
recording: `off` disables it, `summary` retains cheap transition facts, and
`full` also retains compact whole-table forensic state. It defaults to `off`;
the VS Code extension uses `summary` by default when it starts a development
server. Choose `full` only for a short, targeted capture.

### Client Capabilities Management

`LSPConfigurationManager` stores the client capabilities received during LSP
initialization and exposes methods for server-side capability gating:

```typescript
import { LSPConfigurationManager } from '@salesforce/apex-lsp-shared';

const cm = LSPConfigurationManager.getInstance();

// Store capabilities from the initialize request
cm.setClientCapabilities(params.capabilities);

// Retrieve stored capabilities (undefined if not yet set)
const caps = cm.getClientCapabilities();

// Check whether the client advertised a specific experimental capability.
// Performs safe runtime guards against undefined/null/non-object values.
// Returns true only if experimental[key].enabled === true.
if (cm.isClientCapabilityAdvertised('findMissingArtifactProvider')) {
  // client supports this capability — proceed with send
}
```

The `capabilityKey` field in the `APEX_METHODS` registry (see below) defines
which experimental capability gates each server-to-client send. At runtime,
`isClientCapabilityAdvertised(capabilityKey)` is called at each send site to
determine whether the notification/request should be dispatched or suppressed.

### Custom LSP Protocol Extensions

The package defines custom LSP protocol extensions:

#### Canonical `apex/*` Method Registry

`APEX_METHODS` is the single source of truth for every custom `apex/*` method
exchanged between the Apex language server and its client. Downstream code should
consume the registry instead of scattering method-name string literals across
packages. This guards against drift, makes the direction (`clientToServer` vs
`serverToClient`) and kind (`request` vs `notification`) of each method explicit,
and records which experimental capability (if any) gates a method along with
whether it is dev-mode-only.

Each entry is an `ApexMethodDescriptor` with these fields:

- `method` — the wire method string, e.g. `apex/findMissingArtifact`.
- `direction` — `'clientToServer'` or `'serverToClient'`.
- `kind` — `'request'` (expects a response) or `'notification'`.
- `devModeOnly` — `true` when the method is only available in dev mode.
- `capabilityKey` — optional experimental-capability key that gates the method.
  The server gates `apex/*` sends at runtime using
  `LSPConfigurationManager.isClientCapabilityAdvertised(capabilityKey)` (see
  [Client Capabilities Management](#client-capabilities-management) above).

```typescript
import {
  APEX_METHODS,
  getApexMethodDescriptor,
  isApexMethod,
  type ApexMethodDescriptor,
} from '@salesforce/apex-lsp-shared';

// Reference a method by its stable registry id (no string literals).
const descriptor: ApexMethodDescriptor = APEX_METHODS.findMissingArtifact;
const methodString = descriptor.method; // 'apex/findMissingArtifact'

// Type guard: is an arbitrary string a canonical apex/* method?
if (isApexMethod(incomingMethod)) {
  // narrowed to the ApexMethod string-literal union
}

// Reverse lookup: descriptor for a wire method string (undefined if unknown).
const found = getApexMethodDescriptor('apex/profiling/start');
```

#### Missing Artifact Resolution

```typescript
import type {
  FindMissingArtifactParams,
  FindMissingArtifactResult,
} from '@salesforce/apex-lsp-shared';

// Request to find and load missing type definitions
const params: FindMissingArtifactParams = {
  identifiers: [
    {
      name: 'MyCustomClass',
      provenance: {
        sourceUri: 'file:///workspace/MyFile.cls',
        documentVersion: 7,
        referenceRange: {
          startLine: 4,
          startColumn: 8,
          endLine: 4,
          endColumn: 21,
        },
        referenceIdentity: 'class-ref:MyCustomClass:4:8:4:21',
        parseCompleteness: 'complete',
      },
    },
  ],
  origin: {
    uri: 'file:///workspace/MyFile.cls',
    requestKind: 'definition',
  },
  mode: 'blocking',
};

// Result from client
const result: FindMissingArtifactResult = {
  opened: ['file:///workspace/MyCustomClass.cls'],
};
```

#### Workspace Loading

```typescript
import type {
  RequestWorkspaceLoadParams,
  WorkspaceLoadCompleteParams,
} from '@salesforce/apex-lsp-shared';

// Server requests workspace load
const request: RequestWorkspaceLoadParams = {
  workDoneToken: 'workspace-load-123',
};

// Client notifies completion
const completion: WorkspaceLoadCompleteParams = {
  success: true,
};
```

#### Active-Document Semantic State

The server sends `apex/documentSemanticState` for an open Apex document when
its parser-owned semantic lifecycle changes. Clients advertise
`experimental.documentSemanticStateProvider: { enabled: true }` during
initialization. They must consume this notification only when the server's
initialize result confirms
`capabilities.experimental.documentSemanticStateProvider.enabled === true`.

Opening or editing a document starts a `compiling` transition for its current
version. Saving without changing the version does not start another compile or
emit `compiling`; clients retain the last reported state until a later server
notification.

This notification describes the current document version, not overall workspace
ingestion readiness. Render the reported state directly; do not derive semantic
state from document text or treat `parser-current` as semantically complete.

```typescript
import type { DocumentSemanticStateParams } from '@salesforce/apex-lsp-shared';

const state: DocumentSemanticStateParams = {
  uri: 'file:///workspace/Example.cls',
  documentVersion: 12,
  lifecycleStage: 'parser-current',
  detailLevel: 'private',
  currentness: 'current',
  unresolvedPrerequisites: ['symbol-enrichment'],
};
```

`lifecycleStage` is one of `compiling`, `parser-current`, `semantic-pending`,
`semantically-current`, `blocked`, or `stale`. The payload also includes the
available `detailLevel`, whether the state is `current` or `stale`, and the
parser-owned prerequisites that remain unresolved.

## Examples

See the package tests under `test/` for further usage examples.
