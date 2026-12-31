# Apex Parser & AST (`@salesforce/apex-lsp-parser-ast`)

This package is the foundational component of the Apex Language Server responsible for parsing Apex source code and constructing an Abstract Syntax Tree (AST). This AST is a specialized `SymbolTable` that provides a structured, hierarchical representation of the code, enabling advanced language features like code completion, navigation, and semantic analysis.

It is an internal workspace package, not published to npm; other packages in this monorepo depend on it via `"@salesforce/apex-lsp-parser-ast": "workspace:*"`.

## Core Concepts

The package is built around a few core concepts that work together to turn raw source code into a meaningful data model.

- **`CompilerService`**: The main entry point and orchestrator for the parsing process. It manages the entire pipeline, from receiving the source code to returning a final compilation result.
- **`SymbolTable`**: The primary data structure produced by this package. It's a hierarchical collection of `ApexSymbol` objects organized by `parentId` relationships that mirrors the lexical scoping of the source code (file > class > method > block). It contains every symbol found in the file and allows for efficient lookup and scope-aware queries.
- **`ApexSymbol`**: A generic data structure representing a single named entity in the code, such as a class, interface, method, property, or variable. Specialized versions (`TypeSymbol`, `MethodSymbol`, `VariableSymbol`, `ScopeSymbol`) extend this base structure to hold relevant metadata.
- **`ScopeSymbol`**: A specialized `ApexSymbol` representing a lexical scope (class body, method body, block, control structure, etc.). A single `ScopeSymbol` class covers 16 scope types, distinguished by its `scopeType` field. Scope symbols use `parentId` relationships to establish containment hierarchies.
- **Parser Listeners**: Classes that subscribe to events emitted by the ANTLR parser as it traverses the parse tree. The key listeners include:
  - `ApexSymbolCollectorListener`: The full listener that collects symbols and references, using a stack-based approach to track scopes during parsing and builds the `SymbolTable` with proper parent-child relationships.
  - `ApexReferenceCollectorListener`: A dedicated listener for capturing symbol references independently of symbol declaration.
  - Layered listeners (`VisibilitySymbolListener`, parameterized by `'public-api'`, `'protected'`, or `'private'`; plus `StructureListener`, `BlockContentListener`, and `FullSymbolCollectorListener`): Specialized listeners for progressive symbol collection based on visibility levels.
- **`ResourceLoader`**: A singleton service that manages the Standard Apex Library using an in-memory file system (memfs). It provides access to compiled symbol tables and source code for standard Apex classes like `System`, `Database`, `Schema`, etc.

### Full Collector Options

`FullSymbolCollectorListener` collects declarations, lexical block structure, body
locals, and expression references by default. Its `blockContentMode` option
controls the independent method-body pass:

- `'full'` (default) collects local symbols, nested body scopes, and expression
  references.
- `'references-only'` collects parser-owned body references without adding local
  symbols or nested body scopes. Use this profile when a consumer needs body
  identifier classification but not a local symbol table, such as semantic
  tokens.
- `'none'` skips the body pass. The resulting table retains declarations and
  source ranges but omits method-local symbols, nested body scopes, and body
  expression references.

The legacy `{ collectBlockContent: false }` option remains supported and is
equivalent to `{ blockContentMode: 'none' }`. When both options are supplied,
`blockContentMode` takes precedence.

```typescript
const listener = new FullSymbolCollectorListener(undefined, {
  blockContentMode: 'references-only',
});
```

## Architecture and Workflow

The package uses a classic compiler front-end architecture based on the ANTLR parser-generator tool.

1.  **Orchestration**: A consumer (like a language server) invokes the `CompilerService.compile()` method, passing in the Apex source code and a listener instance.
2.  **ANTLR Pipeline**: The `CompilerService` sets up the ANTLR pipeline:
    - The source code is fed into an `ApexLexer`, which performs lexical analysis, breaking the string into a sequence of tokens.
    - The tokens are passed to an `ApexParser`, which builds a concrete Parse Tree based on the Apex grammar.
3.  **Tree Traversal**: A `ParseTreeWalker` traverses the generated parse tree node by node.
4.  **Event-Driven Analysis**: As the walker visits each node (e.g., a class declaration), it triggers the corresponding method on the provided listener (e.g., `enterClassDeclaration`).
5.  **Symbol Table Construction**: The `ApexSymbolCollectorListener` responds to these events using a stack-based scope tracking system:
    - When entering a scope (like a class), it creates the semantic symbol (e.g., a `TypeSymbol` for the class) and reuses or creates the matching block symbol (a `ScopeSymbol` with `scopeType: 'class'`), then pushes the block symbol onto a scope stack
    - When finding a symbol (like a method), it creates the symbol and adds it to the `SymbolTable` with the current scope from the stack, establishing parent-child relationships via `parentId`
    - When leaving a scope, it pops the block symbol from the stack
    - All symbols are stored in the `SymbolTable` with containment determined by `parentId` relationships, not explicit scope containers
6.  **Result**: Once the traversal is complete, the listener's `getResult()` method returns the fully constructed `SymbolTable`, which is then packaged into a `CompilationResult` object and returned to the consumer.

## Scope Symbol System Architecture

The scope symbol system provides a hierarchical representation of lexical scoping in Apex code. It uses a **stack-based approach** for tracking scopes during parsing, combined with a **parentId-based containment model** for symbol relationships. This design separates scope tracking (temporary, during parsing) from symbol storage (permanent, in the SymbolTable).

### Scope Types

Every lexical scope is represented by a `ScopeSymbol` instance with one of 16 scope types (`ScopeType` in `src/types/symbol.ts`):

- **`'file'`**: Root scope representing the entire file
- **`'class'`**: Body scope for classes, interfaces, enums, and triggers
- **`'method'`**: Body scope for methods and constructors
- **`'block'`**: Generic anonymous blocks (fallback)
- **Control Flow**: `'if'`, `'while'`, `'for'`, `'doWhile'`
- **Exception Handling**: `'try'`, `'catch'`, `'finally'`
- **Switch**: `'switch'`, `'when'`
- **Property**: `'getter'`, `'setter'`
- **Special**: `'runAs'`

All scope symbols implement `ApexSymbol` with `kind: SymbolKind.Block`.

### Stack-Based Scope Tracking

During parsing, `ApexSymbolCollectorListener` maintains a `scopeStack: Stack<ApexSymbol>` to track the current scope:

```typescript
enterClassDeclaration(ctx: ClassDeclarationContext): void {
  const classSymbol = this.createTypeSymbol(...);
  this.symbolTable.addSymbol(classSymbol, this.getCurrentScopeSymbol());

  const blockSymbol = this.createBlockSymbol(this.generateBlockName('class'), 'class', location, parentScope, className);
  this.scopeStack.push(blockSymbol);
}

exitClassDeclaration(): void {
  const popped = this.scopeStack.pop();
}
```

The stack reflects the current parsing context (innermost scope at top). Block symbols are pushed when entering scopes and popped when exiting. No explicit `enterScope()`/`exitScope()` calls to SymbolTable — scope management is handled entirely via the stack.

### Parent-Child Relationships

Containment relationships are established through the `parentId` property:

```
File (implicit root)
└── ClassSymbol (parentId: null)
    └── ClassBlockSymbol (parentId: ClassSymbol.id)
        └── MethodSymbol (parentId: ClassBlockSymbol.id)
            └── MethodBlockSymbol (parentId: MethodSymbol.id)
                └── VariableSymbol (parentId: MethodBlockSymbol.id)
```

### Semantic Symbols vs. Block Symbols

The system distinguishes between **semantic symbols** (actual code entities such as `TypeSymbol`, `MethodSymbol`) and **block symbols** (`ScopeSymbol` instances representing lexical scope containers). The names below are illustrative labels, not separate classes:

- Class/Interface/Enum/Trigger: `ClassSymbol` → `ClassBlockSymbol` (block's `parentId` points to semantic symbol)
- Method/Constructor: `MethodSymbol` → `MethodBlockSymbol` (block's `parentId` points to method symbol)
- Control structures: Only block symbols exist (no semantic symbol)

### Symbol ID Generation

Symbol IDs use a stable URI-based format: `{fileUri}#{qualifiedName}{optional#signature}{optional$prefix}`. The `$prefix` disambiguator is only added for block and variable symbols.

```
Class:         file:///MyClass.cls#MyClass
Method:        file:///MyClass.cls#MyClass.MyClass.myMethod
Class block:   file:///MyClass.cls:block:class:1:7
Method block:  file:///MyClass.cls:block:method:2:9
```

Qualified names are built in dot form from the scope path and symbol name; `generateSymbolId` (`src/types/UriBasedIdGenerator.ts`) produces the `#` fragment. `StructureListener` runs first in every compilation path and creates every block with a deterministic location-based ID (`{fileUri}:block:{scopeType}:{line}:{column}`); later listeners reuse those blocks.

### SymbolTable Integration

The `SymbolTable` class manages all symbols using parentId-based containment:

- `addSymbol(symbol, currentScope)`: Adds a symbol and sets `parentId` based on `currentScope`
- `getSymbolsInScope(scopeId)`: Returns all symbols where `parentId === scopeId`
- `getCurrentScopePath(parentScope)`: Builds the scope path for ID generation
- `findSymbolInScope(scopeId, name)`: Finds a symbol by name within a specific scope
- `hasExactSymbolInScope(scopeId, name)`: Checks for an exact-case declaration within a specific scope
- `getVariableLikeSymbolsByName(name)`: Returns read-only parser-owned candidates for a case-insensitive variable, parameter, field, or property name
- `getTypeSymbolsByName(name)`: Returns read-only parser-owned candidates for a case-insensitive class, interface, enum, or sObject declaration in this table only
- `getMethodsForTypeByName(typeId, name)`: Returns read-only parser-owned methods declared directly on a type or in its class blocks

#### Parser-Owned Lexical Lookup Indexes

`SymbolTable` incrementally maintains a parser-owned scope-and-name index,
keyed by parent scope ID (or the file root) and lowercased Apex name.
`addSymbol` populates it as declarations are collected, and wire rehydration
repopulates it from serialized symbols. This lets scope-local declaration
validation query the current table between additions without rebuilding the
broader lazy lexical indexes.

The broader lexical indexes are lazily derived from the parser-populated
`symbolArray`: block scopes; case-insensitive variable-like candidates
(variables, parameters, fields, and properties); type-declaration candidates
(classes, interfaces, enums, and sObjects); and class-block ownership.

`findSymbolInScope(scopeId, name)` and `findSymbolInCurrentScope(name, scope)`
use the incremental scope-and-name index. When multiple candidates differ only
by case, they preserve exact-case preference; otherwise, they return the first
case-insensitive candidate, consistent with Apex identifier semantics. All
indexes are table-local, parser-owned, and neither infer semantic state from raw
source text nor form a persistent cache.

`hasExactSymbolInScope(scopeId, name)` uses that same incremental index for
exact-case-only existence checks. The collector uses it while narrowing chained
references, preserving that chain classification's historical case-sensitive
behavior without filtering every symbol in the scope.

Structural blocks have a separate incremental reconciliation index, keyed by
the parser-derived file URI, `scopeType`, and block `symbolRange` start
position. `StructureListener` creates the blocks first; later collector passes
use that exact key to reuse the structural block and attach its semantic parent.
Wire rehydration rebuilds the same index. Reconciliation does not compare raw
source text or search overlapping ranges.

`addTypeReference` also indexes references by the exact end position of their
parser-provided identifier range. When the collector prevents a duplicate
generic type reference, it narrows that end-position bucket by the complete
identifier range and name, then applies the caller's context predicate. This
avoids scanning every reference while retaining the existing caller-defined
semantic constraints.

References also have an exact identifier-start index. An initializer whose
type is known links to its parser-owned reference by that exact start position
and the expected reference context. The established range-containment query is
retained only as a compatibility fallback for references whose outer parser
range contains the expression start.

Finalized chain references are additionally retained as an insertion-ordered
parser-owned subset of the complete reference list. Initializer inference uses
that subset for its chain-overlap fallback, rather than taking a snapshot of
and filtering every reference. This preserves the previous overlap semantics
while avoiding unrelated reference work.

`findContainingBlockSymbol` and `resolveVariableAtPosition` reuse the shared
block-scope and variable-like indexes. `getVariableLikeSymbolsByName(name)`
and `getTypeSymbolsByName(name)` expose matching candidate arrays as read-only
views; callers must not mutate them. Type candidates are same-file only;
cross-file resolution belongs to `ApexSymbolManager`. `TypeVisibilityValidator`
and `NewExpressionValidator` use the same-file type candidates before querying
that manager. These APIs preserve parser-owned semantic state and never infer
symbols or scopes from raw source text.

`getMethodsForTypeByName(typeId, name)` uses the same table-local indexes. It
includes methods parented by the type and by that type's parser-created class
blocks, so callers do not need to recreate class-block ownership rules.

Position-based containment starts with the parser-owned scope hierarchy.
`findContainingSymbolFromSymbolTable` follows each block's `parentId` through
`getSymbolById` to find its method or type owner, then uses `getRoots` for its
top-level type fallback. These table lookups replace repeated flat-table scans;
they preserve the existing parser-table ownership rules and do not infer
semantic state from source text.

When `ApexSymbolCollectorListener` needs the current method name, it first uses
the direct method scope. Its scope fallback follows each parent ID through
`getSymbolById`, returning only method or constructor symbols and continuing
only through block scopes. This preserves the existing scope traversal and kind
guards without repeatedly scanning every symbol in the table.

Current-type resolution follows the same ownership model: for a class block,
the collector resolves its parent ID with `getSymbolById` and accepts it only
when it passes the existing type-symbol guard. This preserves class-block parent
semantics without a flat `getAllSymbols()` search.

For a cross-file method query, `ApexSymbolManager.findMethodsInType(type, name)`
routes the type to its current parser table, then delegates to that table's
method lookup. The manager owns the type-to-table graph and its freshness;
validators query the manager first and may use their current table only as a
same-table fallback. Validators do not keep external-file method caches or
infer methods from raw source text.

```typescript
const classBlock = symbolTable.getSymbolById(classBlockId);
const methods = symbolTable
  .getSymbolsInScope(classBlock.id)
  .filter((s) => s.kind === SymbolKind.Method);
```

## Directory Structure

- `src/parser/`: Contains the ANTLR-driven parsing infrastructure.
  - `compilerService.ts`: The high-level `CompilerService` that orchestrates the process.
  - `listeners/`: Home to the various parser listeners:
    - `ApexSymbolCollectorListener`: The full listener that builds the symbol table
    - `ApexReferenceCollectorListener`: Dedicated listener for reference collection
    - Layered listeners (`VisibilitySymbolListener` for `'public-api'`/`'protected'`/`'private'`; the `'full'` layer uses `ApexSymbolCollectorListener` in `'full'` mode plus `BlockContentListener`; `StructureListener` establishes block structure first): Progressive symbol collection
    - `ApexErrorListener`: Collects syntax errors
  - `references/`: Reference resolution services:
    - `ApexReferenceResolver.ts`: Standalone service for resolving references to symbols
- `src/types/`: Defines the core data model for the AST.
  - `symbol.ts`: Defines the `ApexSymbol` hierarchy and the `SymbolTable` / `ScopeSymbol` classes.
  - `typeInfo.ts`: Defines structures for representing type information.
- `src/semantics/`: Contains modules for performing semantic analysis and validation on the AST after it's built.
  - `validation/`: 2-tier semantic validation system:
    - `ValidatorRegistry.ts`: Central registry for managing validators
    - `ValidationTier.ts`: Defines IMMEDIATE (TIER 1) and THOROUGH (TIER 2) tiers
    - `ValidationResult.ts`: Structured validation results with location-aware errors
    - `ValidatorInitialization.ts`: Validator registration and initialization
    - `ArtifactLoadingHelper.ts`: Cross-file type resolution and artifact loading
    - `validators/`: 56 registered validators (44 TIER 1, 12 TIER 2)
- `src/i18n/`: Internationalization support for error messages:
  - `messageInstance.ts`: Message formatting using @salesforce/vscode-i18n
- `src/resources/`: Source data files (tracked in git):
  - `messages/messages_en_US.properties`: Source message file copied from Jorje
  - `messages/messages_apex_ls.properties`: Language-server-specific messages
  - `builtins/`, `StandardApexLibrary/`: Standard Apex Library sources (see below)
- `src/utils/`: Contains utility classes including the `ResourceLoader` for managing the Standard Apex Library.
  - `resourceLoader.ts`: Singleton service that manages standard Apex classes using memfs for in-memory file storage.
- `src/generated/`: Auto-generated TypeScript modules (ignored by git, do not edit), e.g. `ErrorCodes.ts` (error code constants for linting detection of unused codes) and `messages_en_US.ts` (English messages generated from the .properties file). The ANTLR lexer and parser come from the `@apexdevtools/apex-parser` dependency.
- `src/index.ts`: The public API entry point for the package, exporting all consumable classes and types.

## Dependencies

- `@apexdevtools/apex-parser`: For parsing Apex code
- `antlr4`: ANTLR runtime

## Usage

```typescript
import {
  CompilerService,
  ApexSymbolCollectorListener,
  ApexReferenceResolver,
  ApexSymbolManager,
} from '@salesforce/apex-lsp-parser-ast';
import { Effect } from 'effect';

// 1. Compile Apex source and collect symbols
const compiler = new CompilerService();
const listener = new ApexSymbolCollectorListener();
const result = compiler.compile(source, 'MyClass.cls', listener, {
  includeComments: true,
  associateComments: true,
});

const symbolTable = result.result;
const errors = result.errors;

// 2. References are automatically collected and resolved by the full listener.
//    For custom reference handling, use the standalone resolver:
const resolver = new ApexReferenceResolver();
resolver.resolveSameFileReferences(symbolTable, 'MyClass.cls');

// 3. Layered compilation for progressive enrichment
const layeredResult = compiler.compileLayered(
  source,
  'MyClass.cls',
  ['public-api', 'protected'],
  undefined,
  { collectReferences: true, resolveReferences: true },
);

// 4. Register symbols with a manager for cross-file queries
const manager = new ApexSymbolManager();
await Effect.runPromise(manager.addSymbolTable(symbolTable, 'MyClass.cls'));

// 5. Run semantic validation
import {
  initializeValidators,
  runValidatorsForTier,
  ValidationTier,
  ValidatorRegistryLive,
} from '@salesforce/apex-lsp-parser-ast';

await Effect.runPromise(
  initializeValidators().pipe(Effect.provide(ValidatorRegistryLive)),
);

const results = await Effect.runPromise(
  runValidatorsForTier(ValidationTier.IMMEDIATE, symbolTable, {
    tier: ValidationTier.IMMEDIATE,
    allowArtifactLoading: false,
    maxDepth: 1,
    maxArtifacts: 5,
    timeout: 5000,
  }),
);

for (const r of results) {
  if (!r.isValid) {
    for (const error of r.errors) {
      const msg = typeof error === 'string' ? error : error.message;
      const loc = typeof error === 'string' ? undefined : error.location;
      console.log(`Error: ${msg} at line ${loc?.symbolRange.startLine}`);
    }
  }
}
```

### Background Symbol Processing

`ApexSymbolProcessingManager` provides queued symbol-table processing after its
async `initialize()` completes. `processSymbolTable()` always returns a
`Promise<string>`. Before initialization, it uses the `sync_fallback` path,
but still awaits `addSymbolTableAsync()` so the returned promise resolves only
after the table is registered. After initialization, the resolved task ID
represents queued background work; use `getTaskStatus()` before depending on
that table's graph state.

```typescript
import { ApexSymbolProcessingManager } from '@salesforce/apex-lsp-parser-ast';

const processingManager = ApexSymbolProcessingManager.getInstance();
await processingManager.initialize();
const taskId = await processingManager.processSymbolTable(
  symbolTable,
  'file:///workspace/MyClass.cls',
);
```

## Reference System

The package provides **comprehensive reference capture** with 95%+ coverage of all identifier usage in Apex code. The system separates reference collection from resolution, enabling flexible, reusable reference handling across different symbol collection strategies.

### Expression Coverage

References are captured for all expression types: primary expressions, assignments, array access, casts, arithmetic/comparison/logical/bitwise operations, unary increment/decrement, ternary conditionals, `instanceof` checks, and chained expressions (e.g., `obj.method().field`).

Trigger headers also contribute parser-owned declaration data: a `TriggerSymbol`
records its target sObject and declared timing/operation pairs, while the target
sObject is captured as a `TRIGGER_TARGET_SOBJECT` reference. That reference
resolves only to an sObject symbol and participates in missing-artifact loading
and semantic-token classification. A trigger declaration itself is not an Apex
type and cannot satisfy variable, parameter, return, cast, generic, or
constructor type references.

### LSP Features Powered

- **Go to Definition**: Works for all variable usage, not just declarations
- **Find References**: Captures all usages including parameters and operands
- **Hover**: Rich information for all identifier references
- **Rename**: Comprehensive reference tracking for accurate renaming
- **Code Completion**: Context-aware suggestions for all expression types

### Architecture

- **`ApexReferenceCollectorListener`**: A dedicated listener that captures symbol references during parse tree walk. Can be used independently or alongside symbol declaration listeners. Works with any `SymbolTable`, regardless of how symbols were collected.
- **`ApexReferenceResolver`**: A standalone service that resolves symbol references to their definitions. Provides context correction, same-file resolution, scope-aware lookup, and chain resolution.

This separation means all listener layers (full and layered) can reuse the same resolution logic, and references can be resolved progressively as more symbols become available.

### Symbol-Table Ingestion

Use `ApexSymbolManager.addSymbolTable()` to ingest a parser-produced table. It
registers the table once, selects the canonical table for the file, and then
adds symbols from that canonical table to the graph. Its internal per-symbol
path records that the table is already registered, avoiding redundant table
registration for every symbol.

Large tables are inserted in cooperative batches. After each event-loop yield,
ingestion verifies that the same table remains canonical for the file. If a
newer table superseded it while yielding, the older ingestion stops rather than
continuing to mutate the graph from stale data.

When registration merges tables, `ApexSymbolRefManager` reconciles existing and
incoming symbols through a key-indexed map. This preserves symbols absent from
partial tables and applies richer incoming symbol detail without repeatedly
linearly searching the incoming symbol collection.

### Reference Graph and Query APIs

The system maintains a directed reference graph layered over `SymbolTable` data, with edges carrying compact context (e.g., `methodName`, `parameterIndex`, `namespace`).

`ApexSymbolRefManager` keeps a bounded, case-insensitive cache of parser-derived
`findSymbolByName` results. Entries are derived from the graph's name and FQN
indexes rather than source-text heuristics. The cache is graph-scoped, not
document-scoped: it is cleared conservatively whenever symbols are added or
symbol tables are merged, a file is removed, stale declarations are evicted
after a re-parse, or the entire manager is cleared. Subsequent lookups then
derive results from the current indexes.

Core queries:

- `findReferencesTo(symbol)` / `findReferencesFrom(symbol)`: Inbound/outbound relationships
- `findRelatedSymbols(symbol, relationshipType)`: Filter by relationship kind
- `analyzeDependencies(symbol)`: Dependencies, dependents, impact score, circular chains
- `detectCircularDependencies()`: Identify cycles in the project reference graph
- `findSymbolByName(name)` / `findSymbolByFQN(fqn)` / `findSymbolsInFile(filePath)`
- `lookupSymbolWithContext(name, context)`: Resolve ambiguous names with file/scope hints

### Type Reference Resolution

Type names in variables/parameters are resolved post-parse using `NamespaceResolutionService` and a `SymbolProvider` implementation. The resolver handles project namespace, global scope, and standard library namespaces, updating symbols with `resolvedSymbol` and `resolutionConfidence`.

Classes, interfaces, enums, and sObjects are valid Apex type-reference targets.
Triggers are declarations with a separate `triggerUnit` grammar rule and are
never resolved as ordinary type references.

## Semantic Validation

The package provides a comprehensive **2-tier semantic validation system** that performs deep semantic analysis on Apex code beyond syntax checking.

### Tiers

- **TIER 1 (IMMEDIATE)**: Fast validations that run on every keystroke (PublishDiagnostics). Must complete in <500ms and operate on same-file data only.
- **TIER 2 (THOROUGH)**: Comprehensive validations that run on save or explicit request (Pull Diagnostics). Can take 2-5 seconds and may load missing artifacts for cross-file analysis.

In LSP diagnostic processing, these tiers require a syntax-complete parser
snapshot. ANTLR recovery may preserve symbols for editor features after syntax
errors, but the language server returns parser diagnostics only and does not
enrich, resolve across files, or run semantic validators until a later
error-free parse.

### Architecture

- **`ValidatorRegistry`**: Central registry with Effect-based execution
- **`Validator` Interface**: Standard interface all validators implement
- **`ValidationResult`**: Structured results with location-aware errors and warnings
- **`ErrorCodes`**: Generated error code constants enabling linting detection of unused codes
- **`localizeTyped`**: Type-safe message formatting using @salesforce/vscode-i18n
- **`ArtifactLoadingHelper`**: Service for loading missing type definitions across files
- **56 Validators**: 44 TIER 1 + 12 TIER 2

See [SEMANTIC_VALIDATION_STATUS.md](./SEMANTIC_VALIDATION_STATUS.md) for the complete validator list and error code coverage.

Within a tier, `ValidatorRegistry` runs eligible validators sequentially in
registry priority order. This prevents concurrent validators from contending
with parser-table and graph reads or racing mutable semantic enrichment; a
validator completes before the next validator begins.

### Validation Tracing

When a caller provides the worker tracer runtime, `ValidatorRegistry` wraps each
eligible validator in a `diagnostic.validator` span. The span records the
validator ID, name, tier, parser-owned prerequisite requirements, validity, and
error and warning counts. Validators skipped because their prerequisites are not
met do not emit a span; callers can use `getValidatorPrerequisiteCoverage` to
report eligible and deferred validators without running them.

Validators can add aggregate, validator-specific attributes to their active
span. For example, `DuplicateSymbolValidator` reports its input symbol, field,
and variable counts plus aggregate index, field-validation, and
variable-validation durations under the `diagnostic.duplicate_symbol.*`
attribute namespace. These measurements describe one validation invocation;
they do not retain document or symbol-table state.

`MethodResolutionValidator` also reports aggregate call-resolution timings and
`diagnostic.method_resolution.target_type_cache_hits` and
`diagnostic.method_resolution.target_type_cache_misses`. Bounded subphase
durations identify receiver work in
`diagnostic.method_resolution.receiver_resolved_symbol_ms`,
`diagnostic.method_resolution.receiver_lexical_lookup_ms`,
`diagnostic.method_resolution.receiver_scope_lookup_ms`,
`diagnostic.method_resolution.receiver_scope_symbol_lookup_ms`,
`diagnostic.method_resolution.receiver_fallback_candidate_ms`,
`diagnostic.method_resolution.receiver_manager_name_lookup_ms`, and
`diagnostic.method_resolution.receiver_stdlib_check_ms`; and argument work in
`diagnostic.method_resolution.argument_extraction_ms` and
`diagnostic.method_resolution.argument_assignability_ms`. All timing and cache
attributes aggregate one validator invocation only; they do not retain
cross-document or persistent cache state. Receiver lookup uses SymbolTable's
shared parser-owned lexical indexes; the validator retains only request-local
memoization of containing scopes by source position.
`receiver_scope_lookup_ms` measures scope containment lookup, while
`receiver_scope_symbol_lookup_ms` measures the subsequent `SymbolTable.lookup`;
both are included in `receiver_lexical_lookup_ms`.

`TypeVisibilityValidator` records bounded aggregate type-reference counts and
phase durations under `diagnostic.type_visibility.*`. Its attributes cover
declarations, parameter types, return types, resolved types, and aggregate type
resolution, visibility-check, and version-check durations. They describe one
validator invocation and do not include type names or other symbol identity.

`MethodCallValidator` records `diagnostic.method_call.new_expression_count` and
`diagnostic.method_call.method_call_count`, plus aggregate
`parse_ms`, `parse_tree_walk_ms`, `constructability_ms`,
`constructability_type_lookup_ms`, `method_validation_ms`,
`containing_class_lookup_ms`, `receiver_lookup_ms`, `target_class_lookup_ms`,
`method_hierarchy_lookup_ms`, `method_policy_ms`, `protected_constructor_ms`,
`protected_constructor_class_lookup_ms`, and
`protected_constructor_policy_ms` durations under the same namespace.
`ForwardReferenceValidator` records
`diagnostic.forward_reference.reference_count`,
`resolved_variable_reference_count`, `resolved_symbol_lookup_ms`, and
`comparison_ms`. These counts and durations aggregate only the active validator
invocation; they do not produce per-expression or per-reference attributes, or
retain state between invocations. For each resolved reference, the validator
retrieves its declaration through the parser-owned `SymbolTable.getSymbolById`
identity lookup rather than scanning the table's symbols; this is an O(1)
implementation detail and does not change validation behavior or infer semantic
state from raw source text.

### TIER 1 (IMMEDIATE) Validators

Fast, same-file validations. Examples include `SourceSizeValidator`, `TopLevelTypeFilenameValidator` (top-level class, interface, or enum name must match its `.cls` filename), `ParameterLimitValidator` (max 32), `EnumLimitValidator` (max 100), `DuplicateMethodValidator`, `ConstructorNamingValidator`, `AbstractMethodBodyValidator`, `InnerTypeValidator`, plus 36 more.

### TIER 2 (THOROUGH) Validators

Comprehensive validations that may require cross-file analysis:

- **`TypeResolutionValidator`**: Type reference resolution including generic type arguments
- **`StaticContextValidator`**: Static vs non-static context validation
- **`NewExpressionValidator`**: `new` expression name conflicts
- **`TypeAssignmentValidator`**: Type compatibility for variable assignments
- **`MethodResolutionValidator`**: Method visibility and parameter types
- **`VariableResolutionValidator`**: Variable/field existence, visibility, void field load/store
- **`TypeVisibilityValidator`**: Type visibility; API version checks via `@Deprecated(removed=X)`
- **`ClassHierarchyValidator`**, **`InterfaceHierarchyValidator`**, **`MethodSignatureEquivalenceValidator`**

### Cross-File Type Resolution

TIER 2 validators support cross-file type resolution through `typeReferenceId` and `resolvedSymbolId` on type references. When a type is not found locally, the `ArtifactLoadingHelper` requests missing artifacts via `apex/findMissingArtifact` LSP requests, which triggers the client to search the workspace, open the file, and compile it into the `SymbolManager`.

### Error Code Alignment with Jorje

The TypeScript-based Language Server maintains **error code parity** with the Java-based Language Server (Jorje) for backward compatibility.

- **`ErrorCodes.ts`**: Auto-generated file with constants in UPPER_SNAKE_CASE (e.g., `INVALID_NUMBER_PARAMETERS`) mapped to Jorje's dot-separated values (e.g., `'invalid.number.parameters'`). Unused constants appear in linting output, indicating unimplemented validations.
- **Messages**: English messages come from Jorje's `messages_en_US.properties`, copied to `src/resources/messages/messages_en_US.properties`, and converted to TypeScript at build time via `scripts/generate-messages.mjs`.

To add a new error code:

1. Copy the message from Jorje's `messages_en_US.properties` to `src/resources/messages/messages_en_US.properties`
2. Run `node scripts/generate-messages.mjs` to regenerate `ErrorCodes.ts` and `messages_en_US.ts`
3. Use `ErrorCodes.NEW_CODE` and `localizeTyped()` in the validator:

```typescript
import { localizeTyped } from '../../i18n/messageInstance';
import { ErrorCodes } from '../../generated/ErrorCodes';

errors.push({
  message: localizeTyped(ErrorCodes.NEW_ERROR_CODE, param1, param2),
  code: ErrorCodes.NEW_ERROR_CODE,
  location: symbol.location,
});
```

### Sequence Diagram: Document Open → 2-Tier Semantic Validation

The following sequence diagram illustrates the complete flow for a
syntax-complete document from client opening through 2-tier semantic validation
with queue-based processing and layered enrichment. Syntax-incomplete documents
stop after returning parser diagnostics.

```mermaid
sequenceDiagram
    participant Client
    participant LCSAdapter
    participant LSPQueueManager
    participant DocumentProcessingService
    participant CompilerService
    participant DiagnosticProcessingService
    participant PrerequisiteOrchestrationService
    participant LayerEnrichmentService
    participant ValidatorRegistry
    participant TIER1Validators as TIER 1 Validators<br/>(44 validators)
    participant TIER2Validators as TIER 2 Validators<br/>(12 validators)
    participant ArtifactLoadingHelper
    participant MissingArtifactResolutionService
    participant MissingArtifactProcessingService
    participant SymbolManager

    Client->>LCSAdapter: textDocument/didOpen
    LCSAdapter->>LSPQueueManager: submitRequest('documentOpen', params)
    LSPQueueManager->>DocumentProcessingService: processDocumentOpenInternal()

    DocumentProcessingService->>CompilerService: compileLayered(['public-api'])
    CompilerService->>CompilerService: Lexer → Parser → Parse Tree
    CompilerService->>CompilerService: Apply VisibilitySymbolListener(public-api)
    CompilerService-->>DocumentProcessingService: SymbolTable (detailLevel: 'public-api')

    Note over DocumentProcessingService: Cache SymbolTable + Parse Tree<br/>Fast initial processing complete

    Client->>LCSAdapter: textDocument/diagnostic (pull)
    LCSAdapter->>LSPQueueManager: submitRequest('diagnostics', params, {priority: Normal})
    LSPQueueManager->>DiagnosticProcessingService: processDiagnostic()

    Note over DiagnosticProcessingService: Initialize validators<br/>(static, one-time)
    DiagnosticProcessingService->>ValidatorRegistry: initializeValidators()
    ValidatorRegistry->>ValidatorRegistry: Register 56 validators<br/>(44 TIER 1, 12 TIER 2)

    DiagnosticProcessingService->>LSPQueueManager: submitNotification('prerequisiteEnrichment')
    DiagnosticProcessingService-->>Client: Parser diagnostics from cached snapshot
    LSPQueueManager->>PrerequisiteOrchestrationService: runPrerequisitesForLspRequestType('diagnostics')

    PrerequisiteOrchestrationService->>PrerequisiteOrchestrationService: Verify document in storage
    PrerequisiteOrchestrationService->>PrerequisiteOrchestrationService: Get cached SymbolTable
    PrerequisiteOrchestrationService->>PrerequisiteOrchestrationService: Check table.getDetailLevel()

    alt detailLevel < 'full'
        Note over PrerequisiteOrchestrationService: Need enrichment for validation
        PrerequisiteOrchestrationService->>LayerEnrichmentService: enrichFiles([uri], 'full', 'same-file')
        LayerEnrichmentService->>LayerEnrichmentService: Reuse cached parse tree (no re-parsing!)
        LayerEnrichmentService->>CompilerService: Apply VisibilitySymbolListener(protected)
        LayerEnrichmentService->>CompilerService: Apply VisibilitySymbolListener(private)
        LayerEnrichmentService->>CompilerService: Apply full layer (ApexSymbolCollectorListener 'full' + BlockContentListener)
        LayerEnrichmentService->>LayerEnrichmentService: Update all symbols._detailLevel = 'full'
        LayerEnrichmentService-->>PrerequisiteOrchestrationService: Enriched SymbolTable
    end

    PrerequisiteOrchestrationService-->>Client: workspace/diagnostic/refresh
    Client->>LCSAdapter: textDocument/diagnostic (refresh pull)
    LCSAdapter->>LSPQueueManager: submitRequest('diagnostics', params, {priority: Normal})
    LSPQueueManager->>DiagnosticProcessingService: processDiagnostic()
    DiagnosticProcessingService->>DiagnosticProcessingService: Fetch enriched SymbolTable

    rect rgb(200, 230, 255)
        Note over DiagnosticProcessingService,TIER1Validators: TIER 1: IMMEDIATE Validation<br/>(<500ms, same-file only)
        DiagnosticProcessingService->>ValidatorRegistry: runValidatorsForTier(IMMEDIATE, table, options)
        ValidatorRegistry->>TIER1Validators: Execute 44 validators

        loop For each TIER 1 validator
            TIER1Validators->>TIER1Validators: Validate symbols<br/>(SourceSize, ParameterLimit, EnumLimit, etc.)
            TIER1Validators-->>ValidatorRegistry: ValidationResult[]
        end

        ValidatorRegistry-->>DiagnosticProcessingService: immediateResults[]
    end

    rect rgb(255, 230, 200)
        Note over DiagnosticProcessingService,TIER2Validators: TIER 2: THOROUGH Validation<br/>(2-5s, may load artifacts)
        DiagnosticProcessingService->>ValidatorRegistry: runValidatorsForTier(THOROUGH, table, options)
        ValidatorRegistry->>TIER2Validators: Execute 12 validators

        loop For each TIER 2 validator
            TIER2Validators->>TIER2Validators: Check if types need resolution

            alt Type needs resolution
                TIER2Validators->>TIER2Validators: Check typeReferenceId
                alt Already resolved (resolvedSymbolId exists)
                    TIER2Validators->>SymbolManager: getSymbol(resolvedSymbolId)
                    SymbolManager-->>TIER2Validators: TypeSymbol
                else Not resolved
                    TIER2Validators->>SymbolManager: findSymbolByName(typeName)
                    alt Found in SymbolManager
                        SymbolManager-->>TIER2Validators: TypeSymbol[]
                    else Not found - load artifact
                        TIER2Validators->>ArtifactLoadingHelper: loadMissingArtifacts([typeName], options)
                        ArtifactLoadingHelper->>ArtifactLoadingHelper: Check SymbolManager<br/>(already loaded?)
                        alt Not in SymbolManager
                            ArtifactLoadingHelper->>DiagnosticProcessingService: loadArtifactCallback([typeName])
                            DiagnosticProcessingService->>MissingArtifactResolutionService: resolveBlocking({identifier: typeName})
                            MissingArtifactResolutionService->>LSPQueueManager: submitRequest('findMissingArtifact', params)
                            LSPQueueManager->>MissingArtifactProcessingService: processFindMissingArtifact(params)
                            MissingArtifactProcessingService->>Client: apex/findMissingArtifact<br/>(LSP request)
                            Client->>Client: Search workspace<br/>for type file
                            Client->>Client: openTextDocument(fileUri)<br/>(opens file)
                            Note over Client: Opening file triggers<br/>textDocument/didOpen<br/>(processed by server)
                            Client->>LCSAdapter: textDocument/didOpen<br/>(notification, async)
                            LCSAdapter->>LSPQueueManager: submitRequest('documentOpen', params)
                            LSPQueueManager->>DocumentProcessingService: processDocumentOpenInternal()
                            DocumentProcessingService->>CompilerService: compileLayered(['public-api'])
                            CompilerService-->>DocumentProcessingService: SymbolTable
                            DocumentProcessingService->>SymbolManager: addSymbolTable(artifactFile, table)
                            SymbolManager-->>SymbolManager: Index symbols
                            Client-->>MissingArtifactProcessingService: FindMissingArtifactResult<br/>(opened: [fileUri])
                            MissingArtifactProcessingService-->>LSPQueueManager: Result
                            LSPQueueManager-->>MissingArtifactResolutionService: Result
                            MissingArtifactResolutionService-->>DiagnosticProcessingService: 'resolved'
                        end
                        Note over ArtifactLoadingHelper: After callback returns,<br/>verify type is now in SymbolManager<br/>(didOpen processing should be complete)
                        ArtifactLoadingHelper->>SymbolManager: findSymbolByName(typeName)<br/>(re-check after load)
                        SymbolManager-->>ArtifactLoadingHelper: TypeSymbol[]
                        ArtifactLoadingHelper-->>TIER2Validators: LoadResult
                    end
                end
            end

            TIER2Validators->>TIER2Validators: Validate with resolved types<br/>(TypeAssignment, ClassHierarchy, etc.)
            TIER2Validators-->>ValidatorRegistry: ValidationResult[]
        end

        ValidatorRegistry-->>DiagnosticProcessingService: thoroughResults[]
    end

    DiagnosticProcessingService->>DiagnosticProcessingService: Map ValidationErrorInfo<br/>to LSP Diagnostic<br/>(with SymbolLocation → Range)
    DiagnosticProcessingService-->>Client: Diagnostic[]<br/>(with correct ranges)
```

## Comment Collection

Comments are collected by default for language server functionality like hover documentation, code completion, and symbol information.

For regular Apex compilation units, `CompilerService` collects comments directly
from the lexer's hidden-channel token stream after parsing, avoiding an
additional parse-tree traversal. Anonymous Apex (`.apex`) retains the
parse-tree collection path because its synthetic wrapper must preserve the
legacy public comment ordering and token behavior.

The `CompilerService.compile()` method accepts comment-related options:

- **`includeComments`** (default: `true`): Collects block comments. Set to `false` for performance-critical scenarios.
- **`includeSingleLineComments`** (default: `false`): Also collects `//` line comments.
- **`associateComments`** (default: `false`): Associates comments with nearby symbols using spatial analysis. Supports four association types: Preceding (documentation), Inline, Internal (inside a body), and Trailing.

```typescript
const result = compilerService.compile(
  apexCode,
  'MyClass.cls',
  symbolCollector,
  {
    includeComments: true,
    includeSingleLineComments: true,
    associateComments: true,
  },
);

const docComments = result.comments.filter((c) => c.isDocumentation);
const associations = result.commentAssociations;
```

## Standard Apex Library

The package includes a `ResourceLoader` that provides access to the Standard Apex Library. Symbol tables are loaded from a pre-built protobuf cache for fast startup, and source code is available from a ZIP file for goto definition.

### Protobuf Cache Architecture

All `.cls` files from `StandardApexLibrary/` are parsed at build time, serialized to protobuf format, and compressed as `apex-stdlib.pb.gz`. The build fails if any class throws an exception during parsing, guaranteeing 100% coverage. At runtime, the cache loads in ~1ms and classes are loaded on-demand (lazy loading).

### GlobalTypeRegistry

The `GlobalTypeRegistry` provides O(1) type lookup for standard library types by fully qualified name, eliminating O(n²) symbol table scans. It is loaded at startup (<1ms) from `apex-type-registry.pb.gz` and provides namespace-aware resolution.

### ResourceLoader Usage

```typescript
import { ResourceLoader } from '@salesforce/apex-lsp-parser-ast';

const resourceLoader = ResourceLoader.getInstance();
await resourceLoader.initialize();

const symbolTable = await resourceLoader.getSymbolTable('System/System.cls');
const sourceCode = await resourceLoader.getFile('System/System.cls');
const stats = resourceLoader.getStatistics();
```

The `ApexSymbolManager` automatically integrates with the `ResourceLoader`, so standard Apex classes are resolved transparently when using the manager's `resolveSymbol()` API.

### Maintaining the Standard Apex Library

The library is located in `src/resources/StandardApexLibrary/` organized by namespace.

**CRITICAL WARNING: DO NOT REMOVE STDLIB FOUNDATION CLASSES**

The hand-crafted classes in `src/resources/builtins/` are **essential build inputs** that override the generated stubs during ZIP creation: `Blob`, `Continuation`, `Integer`, `Long`, `Object`, `RestContext`, and `RestResponse` are merged into `StandardApexLibrary/System/`, `DMLOptions` into `Database/`, and `DescribeSObjectResult` into `Schema/`. They cover members the public docs omit or the stub scraper gets wrong. Removing them will break type checking, code completion, and symbol resolution. (`Boolean`, `Date`, `Datetime`, `Decimal`, `Double`, `Id`, `List`, `Map`, `Set`, `String`, and `Time` have been retired from `builtins/` and now come from the generated stubs in `StandardApexLibrary/System/`.)

**Source file structure:**

```
src/resources/
├── builtins/                    # Hand-crafted override classes
│   ├── Blob.cls, Integer.cls, Long.cls, Object.cls, DMLOptions.cls, ...
└── StandardApexLibrary/
    ├── System/                  # From public docs (builtins override at build)
    │   ├── Boolean.cls, Date.cls, Decimal.cls, Double.cls, ...
    ├── Database/
    ├── Schema/
    └── [other namespaces...]
```

The build script (`scripts/generate-zip.mjs`) merges `builtins/` into the matching namespace folder in the output ZIP. Edit these override stubs only in `builtins/`, not in `StandardApexLibrary/`.

**Cache files:**

- `apex-stdlib.pb.gz` / `.md5` — Compressed protobuf cache of symbol tables
- `apex-type-registry.pb.gz` / `.md5` — Compressed GlobalTypeRegistry cache
- `apex-fqn-index.pb.gz` / `.md5` — Compressed fully-qualified-name index
- `apex-stdlib.sha256` — Content hash of the stdlib cache
- `StandardApexLibrary.zip` / `.md5` — Source code for goto definition

## Development

```bash
# Compile the package (also generates messages and stdlib resources)
npm run compile

# Produce bundles
npm run bundle

# Run tests
npm test
```
