# Test Workspace (e2e fixture project)

This directory is the tracked **seed** of the Apex DX project used by the e2e
tests. Each e2e run copies it into a temp directory (`$RUNNER_TEMP` or the OS
temp dir, `apex-e2e-workspace`), so tests never modify these files and no second
copy of the fixtures lives inside the repository.

To try the fixtures by hand, open **this folder** in the Extension Development
Host (not the repository root, which would also index unrelated Apex files and
make type rename decline on duplicates). Manual edits and renames change tracked
files; reset them with `git checkout -- e2e-tests/test-workspace` and
`git clean -fd e2e-tests/test-workspace`. Turn on `apex.loadWorkspace.enabled`
in the host's settings so classes you have not opened are indexed.

## Directory Structure

```
test-workspace/
├── sfdx-project.json
└── force-app/main/default/classes/
    ├── ComplexClass.cls
    ├── ComplexClass.cls-meta.xml
    ├── AccountHandler.cls
    ├── AccountHandler.cls-meta.xml
    └── ...
```

## Apex Samples

### ComplexClass.cls

Complex Apex class with:

- Multiple methods (public, private, static, instance)
- Inner classes and enums
- Various data types and collections
- Method parameters and return types

**Use for testing:**

- Outline population with nested types
- Hover on different symbol types
- Method signature parsing

### AccountHandler.cls / BaseHandler.cls

Class hierarchy example:

- Base class with inherited methods
- Derived class with overrides
- Virtual and abstract methods

**Use for testing:**

- Go-to-definition across inheritance
- Hover on inherited members
- Outline showing class hierarchy

### AccountProcessor.cls / DataProcessor.cls / ContactProcessor.cls

Interface implementation (one type per file):

- `DataProcessor.cls` — interface definition
- `AccountProcessor.cls` — `AccountProcessor implements DataProcessor`
- `ContactProcessor.cls` — `ContactProcessor implements DataProcessor`
- Interface method implementations

**Use for testing:**

- Go-to-definition from interface to implementation
- Hover on interface types
- Outline showing interface members

### CrossFileUtility.cls + CrossFileCaller.cls (cross-file pair)

A purpose-built cross-file pair where both files are user workspace files:

- `CrossFileUtility.cls` — target: static utility methods (`formatName`, `add`, `greet`)
- `CrossFileCaller.cls` — source: calls `CrossFileUtility` methods from a separate file

**Use for testing:**

- Go-to-definition from one workspace file to a class defined in another workspace file
- Go-to-definition to a static method defined in another workspace file
- Hover on a class type resolved from another workspace file
- Hover on a static method resolved from another workspace file

### CrossFileBaseClass.cls + CrossFileChildClass.cls (cross-file pair)

A purpose-built cross-file inheritance pair where both files are user workspace files:

- `CrossFileBaseClass.cls` — target: virtual base class with `describe()` and `getBaseName()`
- `CrossFileChildClass.cls` — source: extends `CrossFileBaseClass`, overrides `describe()`

**Use for testing:**

- Go-to-definition from a derived class to its base class defined in another workspace file
- Go-to-definition to an inherited method resolved from another workspace file
- Hover on a base class type resolved from another workspace file

## Expected Results

Expected outcomes are currently asserted directly in the test specs (for example,
symbol names, hover content, and definition navigation targets). There is no
`expected-results/` JSON directory in this package at this time.

## Adding New Test Data

1. Create the Apex file in `force-app/main/default/classes/`
2. Add its matching `.cls-meta.xml` metadata file
3. Add or update assertions in the relevant test spec
4. Document the file purpose in this README
5. Reference the file in test specs

## Usage in Tests

```typescript
import { test } from '../fixtures/apexFixtures';

test('should parse complex class', async ({ apexEditor }) => {
  await apexEditor.openFile('ComplexClass.cls');
  // ... test assertions
});
```
