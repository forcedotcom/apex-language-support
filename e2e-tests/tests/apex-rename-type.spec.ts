/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { test, expect } from '../fixtures/apexFixtures';

/**
 * E2E for textDocument/rename of TYPES (W-23631150 / 6.4) — renameType over a
 * top-level class, started from the class name or from one of its constructors.
 *
 * The e2e client is real VS Code, which advertises `documentChanges` +
 * `resourceOperations: ['rename']`, so the server returns `RenameFile` ops
 * alongside the text edits (W-23631139). Cases:
 *  1. class-name cursor: declaration, ALL constructor declarations and the
 *     cross-file `new` usages (including `new Foo(Account.sObjectType)`,
 *     W-8029848) are rewritten, and the `.cls` + `.cls-meta.xml`
 *     files are renamed;
 *  2. constructor-declaration cursor renames the type (and the cross-file use);
 *  3. `new Foo()` cursor in a consumer file renames the type;
 *  4. a type-name conflict is declined with an error and edits nothing;
 *  5. a type used as a property, List<> and Map<> key/value type in another
 *     file is rewritten while the same-spelled property name is untouched
 *     (W-19688623);
 *  6. a nested (inner) class — the salesforcedx-vscode#6555 repro shape — is
 *     renamed with its constructor, its uses in a sibling inner class and its
 *     `Outer.Inner` uses in another file, with no file rename (W-25227671).
 *  7. an inner class referenced in another file ONLY as a qualified generic
 *     argument (`List<Outer.Inner>`, `Map<String, Outer.Inner>`) is renamed
 *     there too, with no decline (W-25370411).
 *
 * Every case uses its own fixture files, because file renames mutate the
 * workspace and the cases share one serial session. Fixture bodies never repeat
 * the type name in comments, so "old name is gone" assertions are exact.
 *
 * @group rename
 */
test.describe('Apex Rename Symbol - Type', () => {
  test.describe.configure({ mode: 'serial' });

  // Normalize non-breaking-space indentation (U+00A0) so regexes match.
  const normalize = (content: string): string => content.replace(/ /g, ' ');

  test('renames a class from its name: declaration, constructors, cross-file usage and files', async ({
    apexEditor,
    outlineView,
  }) => {
    await test.step('Open the consumer then the declaring file', async () => {
      await apexEditor.openFile('RenameTypeFileUser.cls');
      await apexEditor.waitForLanguageServerReady();
      await apexEditor.openFile('RenameTypeFileSubject.cls');
      await apexEditor.waitForLanguageServerReady();
    });

    await test.step('Wait for full workspace ingestion', async () => {
      // renameType declines mid-load rather than emit a partial edit.
      await apexEditor.waitForWorkspaceReady();
    });

    await test.step('Warm the request pool for prepareRename', async () => {
      await apexEditor.openFile('RenameTypeFileSubject.cls');
      await outlineView.open();
      const mainClass = await outlineView.findSymbol(
        'RenameTypeFileSubject',
        20000,
      );
      expect(
        mainClass,
        'Outline (documentSymbol) must resolve RenameTypeFileSubject before F2',
      ).not.toBeNull();
    });

    await test.step('Position on the class name', async () => {
      // Line 2: `public with sharing class RenameTypeFileSubject {` — the name
      // starts at column 27; column 32 is INSIDE the token.
      await apexEditor.goToPosition(2, 32);
    });

    await test.step('Rename the class to `RenameTypeFileRenamed`', async () => {
      await apexEditor.rename('RenameTypeFileRenamed');
    });

    await test.step('Assert the .cls file was renamed (active tab follows the file)', async () => {
      await apexEditor.waitForActiveTab('RenameTypeFileRenamed.cls');
    });

    await test.step('Assert the declaration and all constructors are renamed', async () => {
      await apexEditor.waitForContentToInclude('RenameTypeFileRenamed');
      const normalized = normalize(await apexEditor.getContent());
      expect(normalized).toMatch(/class\s+RenameTypeFileRenamed\s*\{/);
      expect(normalized).toMatch(
        /public\s+RenameTypeFileRenamed\s*\(\s*\)\s*\{/,
      );
      expect(normalized).toMatch(
        /public\s+RenameTypeFileRenamed\s*\(\s*Integer\s+initial\s*\)\s*\{/,
      );
      expect(normalized).toMatch(
        /public\s+RenameTypeFileRenamed\s*\(\s*SObjectType\s+sobType\s*\)\s*\{/,
      );
      const body = normalized.slice(normalized.indexOf('public with sharing'));
      expect(body).not.toContain('RenameTypeFileSubject');
    });

    await test.step('Assert the .cls-meta.xml file was renamed', async () => {
      // Opening by the NEW name only succeeds if the companion file moved.
      await apexEditor.openFile('RenameTypeFileRenamed.cls-meta.xml');
      expect(await apexEditor.getContent()).toContain('ApexClass');
    });

    await test.step('Assert the cross-file usage is renamed', async () => {
      await apexEditor.openFile('RenameTypeFileUser.cls');
      await apexEditor.waitForContentToInclude('RenameTypeFileRenamed');
      const normalized = normalize(await apexEditor.getContent());
      expect(normalized).toMatch(
        /RenameTypeFileRenamed\s+made\s*=\s*new\s+RenameTypeFileRenamed\s*\(\s*3\s*\)\s*;/,
      );
      // W-8029848: a constructor call whose argument is an SObjectType token.
      expect(normalized).toMatch(
        /RenameTypeFileRenamed\s+typed\s*=\s*new\s+RenameTypeFileRenamed\s*\(\s*Account\.sObjectType\s*\)\s*;/,
      );
      const body = normalized.slice(normalized.indexOf('public with sharing'));
      expect(body).not.toContain('RenameTypeFileSubject');
    });
  });

  test('renames the type when the cursor is on a constructor declaration', async ({
    apexEditor,
    outlineView,
  }) => {
    await test.step('Open the consumer then the declaring file', async () => {
      await apexEditor.openFile('RenameTypeCtorClient.cls');
      await apexEditor.waitForLanguageServerReady();
      await apexEditor.openFile('RenameTypeCtorTarget.cls');
      await apexEditor.waitForLanguageServerReady();
    });

    await test.step('Wait for full workspace ingestion', async () => {
      await apexEditor.waitForWorkspaceReady();
    });

    await test.step('Warm the request pool for prepareRename', async () => {
      await apexEditor.openFile('RenameTypeCtorTarget.cls');
      await outlineView.open();
      const mainClass = await outlineView.findSymbol(
        'RenameTypeCtorTarget',
        20000,
      );
      expect(
        mainClass,
        'Outline (documentSymbol) must resolve RenameTypeCtorTarget before F2',
      ).not.toBeNull();
    });

    await test.step('Position on the constructor name', async () => {
      // Line 5: `    public RenameTypeCtorTarget() {` — the constructor name starts
      // at column 12; column 16 is INSIDE the token.
      await apexEditor.goToPosition(5, 16);
    });

    await test.step('Rename to `RenameTypeCtorRenamed`', async () => {
      await apexEditor.rename('RenameTypeCtorRenamed');
    });

    await test.step('Assert the file, declaration and constructor are renamed', async () => {
      await apexEditor.waitForActiveTab('RenameTypeCtorRenamed.cls');
      await apexEditor.waitForContentToInclude('RenameTypeCtorRenamed');
      const normalized = normalize(await apexEditor.getContent());
      expect(normalized).toMatch(/class\s+RenameTypeCtorRenamed\s*\{/);
      expect(normalized).toMatch(
        /public\s+RenameTypeCtorRenamed\s*\(\s*\)\s*\{/,
      );
      const body = normalized.slice(normalized.indexOf('public with sharing'));
      expect(body).not.toContain('RenameTypeCtorTarget');
    });

    await test.step('Assert the cross-file usage is renamed', async () => {
      await apexEditor.openFile('RenameTypeCtorClient.cls');
      await apexEditor.waitForContentToInclude('RenameTypeCtorRenamed');
      const normalized = normalize(await apexEditor.getContent());
      expect(normalized).toMatch(
        /RenameTypeCtorRenamed\s+made\s*=\s*new\s+RenameTypeCtorRenamed\s*\(\s*\)\s*;/,
      );
      const body = normalized.slice(normalized.indexOf('public with sharing'));
      expect(body).not.toContain('RenameTypeCtorTarget');
    });
  });

  test('renames the type when the cursor is on a `new` expression in another file', async ({
    apexEditor,
    outlineView,
  }) => {
    await test.step('Open the declaring file then the consumer', async () => {
      await apexEditor.openFile('RenameTypeNewTarget.cls');
      await apexEditor.waitForLanguageServerReady();
      await apexEditor.openFile('RenameTypeNewClient.cls');
      await apexEditor.waitForLanguageServerReady();
    });

    await test.step('Wait for full workspace ingestion', async () => {
      await apexEditor.waitForWorkspaceReady();
    });

    await test.step('Warm the request pool for prepareRename on the consumer', async () => {
      await apexEditor.openFile('RenameTypeNewClient.cls');
      await outlineView.open();
      const mainClass = await outlineView.findSymbol(
        'RenameTypeNewClient',
        20000,
      );
      expect(
        mainClass,
        'Outline (documentSymbol) must resolve RenameTypeNewClient before F2',
      ).not.toBeNull();
    });

    await test.step('Position inside the type name of `new RenameTypeNewTarget()`', async () => {
      // Line 4: `        RenameTypeNewTarget made = new RenameTypeNewTarget();` — the
      // `new` expression's type name starts at column 40; column 45 is INSIDE.
      await apexEditor.goToPosition(4, 45);
    });

    await test.step('Rename to `RenameTypeNewRenamed`', async () => {
      await apexEditor.rename('RenameTypeNewRenamed');
    });

    await test.step('Assert the consumer usages are renamed', async () => {
      await apexEditor.waitForContentToInclude('RenameTypeNewRenamed');
      const normalized = normalize(await apexEditor.getContent());
      expect(normalized).toMatch(
        /RenameTypeNewRenamed\s+made\s*=\s*new\s+RenameTypeNewRenamed\s*\(\s*\)\s*;/,
      );
      const body = normalized.slice(normalized.indexOf('public with sharing'));
      expect(body).not.toContain('RenameTypeNewTarget');
    });

    await test.step('Assert the declaring file, constructor and files are renamed', async () => {
      // Opening by the NEW names only succeeds if the files were renamed.
      await apexEditor.openFile('RenameTypeNewRenamed.cls');
      await apexEditor.waitForContentToInclude('RenameTypeNewRenamed');
      const normalized = normalize(await apexEditor.getContent());
      expect(normalized).toMatch(/class\s+RenameTypeNewRenamed\s*\{/);
      expect(normalized).toMatch(
        /public\s+RenameTypeNewRenamed\s*\(\s*\)\s*\{/,
      );
      await apexEditor.openFile('RenameTypeNewRenamed.cls-meta.xml');
      expect(await apexEditor.getContent()).toContain('ApexClass');
    });
  });

  test('renames static, inner-type and subclass references and leaves a same-named local alone', async ({
    apexEditor,
    outlineView,
  }) => {
    await test.step('Open the consumers then the declaring file', async () => {
      await apexEditor.openFile('RenameTypeBroadUser.cls');
      await apexEditor.waitForLanguageServerReady();
      await apexEditor.openFile('RenameTypeBroadChild.cls');
      await apexEditor.waitForLanguageServerReady();
      await apexEditor.openFile('RenameTypeBroadTarget.cls');
      await apexEditor.waitForLanguageServerReady();
    });

    await test.step('Wait for full workspace ingestion', async () => {
      await apexEditor.waitForWorkspaceReady();
    });

    await test.step('Warm the request pool for prepareRename', async () => {
      await apexEditor.openFile('RenameTypeBroadTarget.cls');
      await outlineView.open();
      const mainClass = await outlineView.findSymbol(
        'RenameTypeBroadTarget',
        20000,
      );
      expect(
        mainClass,
        'Outline (documentSymbol) must resolve RenameTypeBroadTarget before F2',
      ).not.toBeNull();
    });

    await test.step('Position on the class name and rename', async () => {
      // Line 2: `public virtual with sharing class RenameTypeBroadTarget {` — the
      // name starts at column 34; column 40 is INSIDE the token.
      await apexEditor.goToPosition(2, 40);
      await apexEditor.rename('RenameTypeBroadRenamed');
    });

    await test.step('Assert the file moved and the declaring file is rewritten', async () => {
      await apexEditor.waitForActiveTab('RenameTypeBroadRenamed.cls');
      await apexEditor.waitForContentToInclude('RenameTypeBroadRenamed');
      const normalized = normalize(await apexEditor.getContent());
      expect(normalized).toMatch(/class\s+RenameTypeBroadRenamed\s*\{/);
      expect(normalized).toMatch(
        /static\s+RenameTypeBroadRenamed\s+getInstance\s*\(\s*\)/,
      );
      expect(normalized).toMatch(/new\s+RenameTypeBroadRenamed\s*\(\s*\)/);
    });

    await test.step('Assert static, inner-type and qualifier uses are rewritten, the local is not', async () => {
      await apexEditor.openFile('RenameTypeBroadUser.cls');
      await apexEditor.waitForContentToInclude('RenameTypeBroadRenamed');
      const normalized = normalize(await apexEditor.getContent());
      expect(normalized).toMatch(
        /RenameTypeBroadRenamed\s+made\s*=\s*RenameTypeBroadRenamed\.getInstance\s*\(\s*\)\s*;/,
      );
      expect(normalized).toMatch(
        /Integer\s+k\s*=\s*RenameTypeBroadRenamed\.CONST\s*;/,
      );
      expect(normalized).toMatch(
        /RenameTypeBroadRenamed\.Nested\s+i\s*=\s*new\s+RenameTypeBroadRenamed\.Nested\s*\(\s*\)\s*;/,
      );
      // The same-named local keeps its name and usage; only its type tokens move.
      expect(normalized).toMatch(
        /RenameTypeBroadRenamed\s+renameTypeBroadTarget\s*=\s*new\s+RenameTypeBroadRenamed\s*\(\s*\)\s*;/,
      );
      expect(normalized).toMatch(/renameTypeBroadTarget\.run\s*\(\s*\)\s*;/);
      const body = normalized.slice(normalized.indexOf('public with sharing'));
      expect(body).not.toContain('RenameTypeBroadTarget');
    });

    await test.step('Assert the subclass extends the renamed type', async () => {
      await apexEditor.openFile('RenameTypeBroadChild.cls');
      await apexEditor.waitForContentToInclude('RenameTypeBroadRenamed');
      const normalized = normalize(await apexEditor.getContent());
      expect(normalized).toMatch(/extends\s+RenameTypeBroadRenamed\s*\{/);
      expect(normalized).not.toContain('RenameTypeBroadTarget');
    });
  });

  test('renames an enum including its qualified value access', async ({
    apexEditor,
    outlineView,
  }) => {
    await test.step('Open the consumer then the enum', async () => {
      await apexEditor.openFile('RenameTypeEnumUser.cls');
      await apexEditor.waitForLanguageServerReady();
      await apexEditor.openFile('RenameTypeEnumHue.cls');
      await apexEditor.waitForLanguageServerReady();
    });

    await test.step('Wait for full workspace ingestion', async () => {
      await apexEditor.waitForWorkspaceReady();
    });

    await test.step('Warm the request pool for prepareRename', async () => {
      await apexEditor.openFile('RenameTypeEnumHue.cls');
      await outlineView.open();
      const mainEnum = await outlineView.findSymbol('RenameTypeEnumHue', 20000);
      expect(
        mainEnum,
        'Outline (documentSymbol) must resolve RenameTypeEnumHue before F2',
      ).not.toBeNull();
    });

    await test.step('Position on the enum name and rename', async () => {
      // Line 2: `public enum RenameTypeEnumHue { RED, BLUE }` — the name starts at
      // column 12; column 18 is INSIDE the token.
      await apexEditor.goToPosition(2, 18);
      await apexEditor.rename('RenameTypeEnumTint');
    });

    await test.step('Assert the enum file moved', async () => {
      await apexEditor.waitForActiveTab('RenameTypeEnumTint.cls');
      await apexEditor.waitForContentToInclude('RenameTypeEnumTint');
    });

    await test.step('Assert the parameter type and `Enum.VALUE` qualifier are rewritten', async () => {
      await apexEditor.openFile('RenameTypeEnumUser.cls');
      await apexEditor.waitForContentToInclude('RenameTypeEnumTint');
      const normalized = normalize(await apexEditor.getContent());
      expect(normalized).toMatch(/isRed\s*\(\s*RenameTypeEnumTint\s+h\s*\)/);
      expect(normalized).toMatch(/h\s*==\s*RenameTypeEnumTint\.RED\s*;/);
      const body = normalized.slice(normalized.indexOf('public with sharing'));
      expect(body).not.toContain('RenameTypeEnumHue');
    });
  });

  test('renames a type used as property, List<> and Map<> key/value types in another file', async ({
    apexEditor,
    outlineView,
  }) => {
    // W-19688623 / salesforcedx-vscode#6555.
    await test.step('Open the consumer then the declaring file', async () => {
      await apexEditor.openFile('RenameTypePropUser.cls');
      await apexEditor.waitForLanguageServerReady();
      await apexEditor.openFile('RenameTypePropTarget.cls');
      await apexEditor.waitForLanguageServerReady();
    });

    await test.step('Wait for full workspace ingestion', async () => {
      await apexEditor.waitForWorkspaceReady();
    });

    await test.step('Warm the request pool for prepareRename', async () => {
      await apexEditor.openFile('RenameTypePropTarget.cls');
      await outlineView.open();
      const mainClass = await outlineView.findSymbol(
        'RenameTypePropTarget',
        20000,
      );
      expect(
        mainClass,
        'Outline (documentSymbol) must resolve RenameTypePropTarget before F2',
      ).not.toBeNull();
    });

    await test.step('Position on the class name and rename', async () => {
      // Line 2: `public with sharing class RenameTypePropTarget {` — the name
      // starts at column 27; column 32 is INSIDE the token.
      await apexEditor.goToPosition(2, 32);
      await apexEditor.rename('RenameTypePropRenamed');
    });

    await test.step('Assert the file moved', async () => {
      await apexEditor.waitForActiveTab('RenameTypePropRenamed.cls');
      await apexEditor.waitForContentToInclude('RenameTypePropRenamed');
    });

    await test.step('Assert every property type shape is rewritten', async () => {
      await apexEditor.openFile('RenameTypePropUser.cls');
      await apexEditor.waitForContentToInclude('RenameTypePropRenamed');
      const normalized = normalize(await apexEditor.getContent());
      // The property keeps its name; only its type token moves.
      expect(normalized).toMatch(
        /public\s+RenameTypePropRenamed\s+renameTypePropTarget\s*\{/,
      );
      expect(normalized).toMatch(
        /List\s*<\s*RenameTypePropRenamed\s*>\s+targets\s*\{/,
      );
      expect(normalized).toMatch(
        /Map\s*<\s*RenameTypePropRenamed\s*,\s*String\s*>\s+byTarget\s*\{/,
      );
      expect(normalized).toMatch(
        /Map\s*<\s*String\s*,\s*RenameTypePropRenamed\s*>\s+byName\s*\{/,
      );
      expect(normalized).toMatch(
        /this\.renameTypePropTarget\s*=\s*new\s+RenameTypePropRenamed\s*\(\s*\)\s*;/,
      );
      // Case-sensitive check: the only remaining occurrences of the old name are
      // spelled `renameTypePropTarget` (the property), which is stripped first.
      const body = normalized.slice(normalized.indexOf('public with sharing'));
      expect(body.replace(/renameTypePropTarget/g, '')).not.toContain(
        'RenameTypePropTarget',
      );
    });
  });

  test('renames a nested class and its uses in a sibling inner class and another file', async ({
    apexEditor,
    outlineView,
  }) => {
    // W-25227671 — the salesforcedx-vscode#6555 repro shape (inner class).
    await test.step('Open the consumer then the declaring file', async () => {
      await apexEditor.openFile('RenameTypeNestedUser.cls');
      await apexEditor.waitForLanguageServerReady();
      await apexEditor.openFile('RenameTypeNestedDemo.cls');
      await apexEditor.waitForLanguageServerReady();
    });

    await test.step('Wait for full workspace ingestion', async () => {
      await apexEditor.waitForWorkspaceReady();
    });

    await test.step('Warm the request pool for prepareRename', async () => {
      await apexEditor.openFile('RenameTypeNestedDemo.cls');
      await outlineView.open();
      const mainClass = await outlineView.findSymbol(
        'RenameTypeNestedDemo',
        20000,
      );
      expect(
        mainClass,
        'Outline (documentSymbol) must resolve RenameTypeNestedDemo before F2',
      ).not.toBeNull();
    });

    await test.step('Position on the inner class name and rename', async () => {
      // Line 3: `    public class RenameTypeNestedInner {` — the name starts at
      // column 18; column 24 is INSIDE the token.
      await apexEditor.goToPosition(3, 24);
      await apexEditor.rename('RenameTypeNestedRenamed');
    });

    await test.step('Assert the declaring file is rewritten in place', async () => {
      // A nested class has no file of its own: no file rename, same tab.
      await apexEditor.waitForActiveTab('RenameTypeNestedDemo.cls');
      await apexEditor.waitForContentToInclude('RenameTypeNestedRenamed');
      const normalized = normalize(await apexEditor.getContent());
      expect(normalized).toMatch(/class\s+RenameTypeNestedDemo\s*\{/);
      expect(normalized).toMatch(/class\s+RenameTypeNestedRenamed\s*\{/);
      expect(normalized).toMatch(
        /public\s+RenameTypeNestedRenamed\s*\(\s*\)\s*\{/,
      );
      // The sibling's property keeps its name; only its type tokens move.
      expect(normalized).toMatch(
        /public\s+RenameTypeNestedRenamed\s+renameTypeNestedInner\s*\{/,
      );
      expect(normalized).toMatch(
        /List\s*<\s*RenameTypeNestedRenamed\s*>\s+items\s*\{/,
      );
      expect(normalized).toMatch(
        /Map\s*<\s*RenameTypeNestedRenamed\s*,\s*String\s*>\s+byKey\s*\{/,
      );
      expect(normalized).toMatch(
        /Map\s*<\s*String\s*,\s*RenameTypeNestedRenamed\s*>\s+byName\s*\{/,
      );
      expect(normalized).toMatch(
        /RenameTypeNestedRenamed\s+local\s*=\s*new\s+RenameTypeNestedRenamed\s*\(\s*\)\s*;/,
      );
      expect(normalized).toMatch(/this\.renameTypeNestedInner\s*=\s*local\s*;/);
      // Case-sensitive: the only remaining occurrences of the old name are the
      // property `renameTypeNestedInner`, which is stripped first.
      const body = normalized.slice(normalized.indexOf('public with sharing'));
      expect(body.replace(/renameTypeNestedInner/g, '')).not.toContain(
        'RenameTypeNestedInner',
      );
    });

    await test.step('Assert the Outer.Inner uses in another file are rewritten', async () => {
      await apexEditor.openFile('RenameTypeNestedUser.cls');
      await apexEditor.waitForContentToInclude('RenameTypeNestedRenamed');
      const normalized = normalize(await apexEditor.getContent());
      const qualified = 'RenameTypeNestedDemo\\.RenameTypeNestedRenamed';
      expect(normalized).toMatch(
        new RegExp(
          `${qualified}\\s+made\\s*=\\s*new\\s+${qualified}\\s*\\(\\s*\\)\\s*;`,
        ),
      );
      const body = normalized.slice(normalized.indexOf('public with sharing'));
      expect(body).not.toContain('RenameTypeNestedInner');
    });
  });

  test('renames a nested class used only as a qualified generic argument in another file', async ({
    apexEditor,
    outlineView,
  }) => {
    // W-25370411 — `List<Outer.Inner>` carries per-segment parser references,
    // so renameType no longer declines with "unclassified ... token".
    await test.step('Open the consumer then the declaring file', async () => {
      await apexEditor.openFile('RenameTypeGenericUser.cls');
      await apexEditor.waitForLanguageServerReady();
      await apexEditor.openFile('RenameTypeGenericSvc.cls');
      await apexEditor.waitForLanguageServerReady();
    });

    await test.step('Wait for full workspace ingestion', async () => {
      await apexEditor.waitForWorkspaceReady();
    });

    await test.step('Warm the request pool for prepareRename', async () => {
      await apexEditor.openFile('RenameTypeGenericSvc.cls');
      await outlineView.open();
      const mainClass = await outlineView.findSymbol(
        'RenameTypeGenericSvc',
        20000,
      );
      expect(
        mainClass,
        'Outline (documentSymbol) must resolve RenameTypeGenericSvc before F2',
      ).not.toBeNull();
    });

    await test.step('Position on the inner class name and rename', async () => {
      // Line 3: `    public class RenameTypeGenericPoint {` — the name starts at
      // column 18; column 24 is INSIDE the token.
      await apexEditor.goToPosition(3, 24);
      await apexEditor.rename('RenameTypeGenericSpot');
    });

    await test.step('Assert the declaring file is rewritten in place', async () => {
      await apexEditor.waitForActiveTab('RenameTypeGenericSvc.cls');
      await apexEditor.waitForContentToInclude('RenameTypeGenericSpot');
      const normalized = normalize(await apexEditor.getContent());
      expect(normalized).toMatch(/class\s+RenameTypeGenericSpot\s*\{/);
      expect(normalized).toMatch(
        /public\s+RenameTypeGenericSpot\s*\(\s*\)\s*\{/,
      );
      expect(normalized).toMatch(
        /List\s*<\s*RenameTypeGenericSpot\s*>\s+locate/,
      );
      expect(normalized).toMatch(
        /new\s+List\s*<\s*RenameTypeGenericSpot\s*>\s*\(\s*\)/,
      );
      expect(normalized).not.toContain('RenameTypeGenericPoint');
    });

    await test.step('Assert the qualified generic arguments in another file are rewritten', async () => {
      await apexEditor.openFile('RenameTypeGenericUser.cls');
      await apexEditor.waitForContentToInclude('RenameTypeGenericSpot');
      const normalized = normalize(await apexEditor.getContent());
      const qualified = 'RenameTypeGenericSvc\\.RenameTypeGenericSpot';
      expect(normalized).toMatch(
        new RegExp(`List\\s*<\\s*${qualified}\\s*>\\s+points`),
      );
      const mapOf = `Map\\s*<\\s*String\\s*,\\s*${qualified}\\s*>`;
      expect(normalized).toMatch(
        new RegExp(`${mapOf}\\s+byName\\s*=\\s*new\\s+${mapOf}`),
      );
      expect(normalized).not.toContain('RenameTypeGenericPoint');
    });
  });

  test('renames the same type twice in a row from its constructor', async ({
    apexEditor,
    outlineView,
    page,
  }) => {
    await test.step('Open the consumer then the declaring file', async () => {
      await apexEditor.openFile('RenameTypeSeqUser.cls');
      await apexEditor.waitForLanguageServerReady();
      await apexEditor.openFile('RenameTypeSeq.cls');
      await apexEditor.waitForLanguageServerReady();
    });

    await test.step('Wait for full workspace ingestion', async () => {
      await apexEditor.waitForWorkspaceReady();
    });

    await test.step('Warm the request pool for prepareRename', async () => {
      await outlineView.open();
      const mainClass = await outlineView.findSymbol('RenameTypeSeq', 20000);
      expect(
        mainClass,
        'Outline (documentSymbol) must resolve RenameTypeSeq before F2',
      ).not.toBeNull();
    });

    await test.step('First rename, from the constructor name', async () => {
      // Line 3: `    public RenameTypeSeq() {` — the constructor name starts at
      // column 11; column 15 is INSIDE the token.
      await apexEditor.goToPosition(3, 15);
      await apexEditor.rename('RenameTypeSeqTwo');
      await apexEditor.waitForActiveTab('RenameTypeSeqTwo.cls');
    });

    await test.step('Second rename of the same constructor, straight after the file moved', async () => {
      // The renamed file is a new URI while the old URI's stored document lingers
      // until the client says otherwise; the second rename must still work.
      // Let the editor settle after the file move and dismiss any residual
      // widget so Ctrl+G / F2 land in the editor rather than a leftover box.
      await page.keyboard.press('Escape');
      await page.waitForTimeout(1000);
      await apexEditor.goToPosition(3, 15);
      await apexEditor.rename('RenameTypeSeqThree');
      await apexEditor.waitForActiveTab('RenameTypeSeqThree.cls');
      await apexEditor.waitForContentToInclude('RenameTypeSeqThree');
      const normalized = normalize(await apexEditor.getContent());
      expect(normalized).toMatch(/class\s+RenameTypeSeqThree\s*\{/);
      expect(normalized).toMatch(/public\s+RenameTypeSeqThree\s*\(\s*\)\s*\{/);
      const body = normalized.slice(normalized.indexOf('public with sharing'));
      expect(body).not.toContain('RenameTypeSeqTwo');
    });

    await test.step('Assert the consumer follows both renames', async () => {
      await apexEditor.openFile('RenameTypeSeqUser.cls');
      await apexEditor.waitForContentToInclude('RenameTypeSeqThree');
      const normalized = normalize(await apexEditor.getContent());
      expect(normalized).toMatch(
        /RenameTypeSeqThree\s+made\s*=\s*new\s+RenameTypeSeqThree\s*\(\s*\)\s*;/,
      );
      const body = normalized.slice(normalized.indexOf('public with sharing'));
      expect(body).not.toContain('RenameTypeSeqTwo');
    });
  });

  test('declines a rename onto an existing type name and edits nothing', async ({
    apexEditor,
    outlineView,
    page,
  }) => {
    await test.step('Open the conflicting and declaring files', async () => {
      await apexEditor.openFile('RenameTypeDeclineExisting.cls');
      await apexEditor.waitForLanguageServerReady();
      await apexEditor.openFile('RenameTypeDeclineSubject.cls');
      await apexEditor.waitForLanguageServerReady();
    });

    await test.step('Wait for full workspace ingestion', async () => {
      // The conflict check needs the other type loaded; otherwise it declines
      // for a different reason (cannot verify) and the test proves less.
      await apexEditor.waitForWorkspaceReady();
    });

    await test.step('Warm the request pool for prepareRename', async () => {
      await apexEditor.openFile('RenameTypeDeclineSubject.cls');
      await outlineView.open();
      const mainClass = await outlineView.findSymbol(
        'RenameTypeDeclineSubject',
        20000,
      );
      expect(
        mainClass,
        'Outline (documentSymbol) must resolve RenameTypeDeclineSubject before F2',
      ).not.toBeNull();
    });

    await test.step('Position on the class name', async () => {
      await apexEditor.goToPosition(2, 32);
    });

    await test.step('Attempt to rename onto the existing type name', async () => {
      await apexEditor.rename('RenameTypeDeclineExisting');
    });

    await test.step('Assert an error is shown', async () => {
      // VS Code surfaces a failed rename as an overlay message at the cursor
      // (or a notification), carrying the server's message.
      const error = page
        .locator('.monaco-editor-overlaymessage, .notifications-toasts')
        .filter({ hasText: /already exists/i });
      await expect(error.first()).toBeVisible({ timeout: 10000 });
    });

    await test.step('Assert nothing was edited or renamed', async () => {
      await apexEditor.waitForActiveTab('RenameTypeDeclineSubject.cls');
      const normalized = normalize(await apexEditor.getContent());
      expect(normalized).toMatch(/class\s+RenameTypeDeclineSubject\s*\{/);
      const body = normalized.slice(normalized.indexOf('public with sharing'));
      expect(body).not.toContain('RenameTypeDeclineExisting');
    });
  });
});
