/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { test, expect } from '../fixtures/apexFixtures';

/**
 * E2E for textDocument/rename in anonymous Apex (`.apex`) scripts (W-24842442).
 *
 * Anonymous Apex is parsed as a block wrapped in a synthetic `{ }`; before the
 * fix its symbol table was empty (rename returned "The element can't be
 * renamed") and line-1 columns were shifted by one. Both fixtures declare/use
 * the renamed symbol on LINE 1, so a column regression would corrupt the text.
 *
 * Fixtures live in force-app/main/default/classes (next to the other rename
 * fixtures) because ApexEditorPage.openFile resolves files from the expanded
 * classes folder / quick-open; a scripts/apex folder is not reachable there.
 *
 * Warm-up: the other rename specs gate F2 on the outline (documentSymbol), but
 * an anonymous script has no type/method outline entries to wait for. Instead
 * hover the target token until it resolves: hover is served from the live
 * buffer, so a resolving hover proves the server has the document content that
 * prepareRename will parse. `apexEditor.rename` additionally re-presses F2.
 *
 * Positions passed to `goToPosition` are 1-indexed and land INSIDE the token
 * (prepareRename's range check is half-open).
 *
 * @group rename
 */
test.describe('Apex Rename - anonymous Apex (.apex)', () => {
  test.describe.configure({ mode: 'serial' });

  test('renames a local variable declared on line 1 of a .apex script', async ({
    apexEditor,
    hoverHelper,
  }) => {
    await test.step('Open the anonymous script', async () => {
      await apexEditor.openFile('RenameAnonSample.apex');
      await apexEditor.waitForLanguageServerReady();
    });

    await test.step('Warm up: hover the `tally` declaration until it resolves', async () => {
      // `Integer tally = 0;` — `tally` is columns 9-13 (1-indexed); hover at 11.
      await hoverHelper.hoverAtWithResolution(1, 11, 'tally');
      await hoverHelper.dismissHover();
    });

    await test.step('Position inside `tally` on line 1', async () => {
      await apexEditor.goToPosition(1, 11);
    });

    await test.step('Rename `tally` to `total`', async () => {
      await apexEditor.rename('total');
    });

    await test.step('Assert every occurrence was renamed with no corruption', async () => {
      await apexEditor.waitForContentToInclude('total');
      const content = await apexEditor.getContent();
      // Normalize non-breaking spaces (U+00A0) so the regexes match.
      const normalized = content.replace(/ /g, ' ');

      expect(normalized).toMatch(/Integer\s+total\s*=\s*0\s*;/);
      expect(normalized).toMatch(/total\s*=\s*total\s*\+\s*1\s*;/);
      expect(normalized).toMatch(/System\.debug\(\s*total\s*\)\s*;/);
      expect(normalized).not.toContain('tally');
    });
  });

  test('renames a .cls static method from its call site in a .apex script', async ({
    apexEditor,
    hoverHelper,
  }) => {
    await test.step('Wait for full workspace ingestion on the .cls', async () => {
      // The "Server Ready" status item is only shown while an `apex` (not
      // `apex-anon`) editor is active, so gate on ingestion with the class
      // focused. renameMethod declines against a partially-loaded graph.
      await apexEditor.openFile('RenameAnonTarget.cls');
      await apexEditor.waitForLanguageServerReady();
      await apexEditor.waitForWorkspaceReady();
    });

    await test.step('Open the script that calls the method', async () => {
      await apexEditor.openFile('RenameAnonMethodCaller.apex');
      await apexEditor.waitForLanguageServerReady();
    });

    await test.step('Warm up: hover the line-1 call until it resolves', async () => {
      // `Integer seed = RenameAnonTarget.anonRenameCompute();` —
      // `anonRenameCompute` starts at 1-indexed column 33; hover at 36.
      await hoverHelper.hoverAtWithResolution(1, 36, 'anonRenameCompute');
      await hoverHelper.dismissHover();
    });

    await test.step('Position inside the line-1 `anonRenameCompute` call', async () => {
      await apexEditor.goToPosition(1, 36);
    });

    await test.step('Rename `anonRenameCompute` to `anonRenameCalc`', async () => {
      await apexEditor.rename('anonRenameCalc');
    });

    await test.step('Assert both call sites in the .apex script are renamed', async () => {
      await apexEditor.waitForContentToInclude('anonRenameCalc');
      const content = await apexEditor.getContent();
      const normalized = content.replace(/ /g, ' ');

      expect(normalized).toMatch(
        /Integer\s+seed\s*=\s*RenameAnonTarget\.anonRenameCalc\s*\(\s*\)\s*;/,
      );
      expect(normalized).toMatch(
        /System\.debug\(\s*RenameAnonTarget\.anonRenameCalc\s*\(\s*\)\s*\+\s*seed\s*\)\s*;/,
      );
      expect(normalized).not.toContain('anonRenameCompute');
    });

    await test.step('Assert the declaration in the .cls file is renamed', async () => {
      await apexEditor.openFile('RenameAnonTarget.cls');
      await apexEditor.waitForContentToInclude('anonRenameCalc');
      const content = await apexEditor.getContent();
      const normalized = content.replace(/ /g, ' ');

      expect(normalized).toMatch(
        /public\s+static\s+Integer\s+anonRenameCalc\s*\(\s*\)/,
      );
      expect(normalized).not.toContain('anonRenameCompute');
    });
  });
});
