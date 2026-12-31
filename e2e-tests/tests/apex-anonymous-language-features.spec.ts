/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { test, expect } from '../fixtures/apexFixtures';

/**
 * E2E for hover and completion in anonymous Apex (`.apex`) scripts (W-24818543).
 *
 * Regression guard: `.apex` files once produced an empty symbol table, which the
 * parser-owned semantic gate reports as "incomplete", so completion returned
 * nothing and hover lost its resolved content. The fixture is parsed as a
 * wrapped block, so line-1 columns are the sensitive case.
 *
 * Fixture (1-indexed):
 *   1: String greeting = 'hello';
 *   2: Integer total = 1;
 *   3: System.debug(greeting.length() + total);
 *
 * @group anonymous
 */
test.describe('Apex language features - anonymous Apex (.apex)', () => {
  test.describe.configure({ mode: 'serial' });

  const suggestSelector =
    '.monaco-editor .suggest-widget, .editor-widget.suggest-widget';

  test.beforeEach(async ({ apexEditor }) => {
    await apexEditor.openFile('AnonLanguageFeatures.apex');
    await apexEditor.waitForLanguageServerReady();
  });

  test.afterEach(async ({ apexEditor }) => {
    await apexEditor.getPage().keyboard.press('Escape');
    await apexEditor.revertAndCloseActiveEditor();
  });

  test('hover resolves a local variable declared on line 1', async ({
    hoverHelper,
  }) => {
    // `greeting` is columns 8-15 on line 1; hover inside it.
    const content = await hoverHelper.hoverAtWithResolution(1, 10, 'String');
    expect(content).toContain('greeting');
  });

  test('hover resolves a local variable at a usage site', async ({
    hoverHelper,
  }) => {
    // `total` on line 3 (`System.debug(greeting.length() + total);`).
    const content = await hoverHelper.hoverAtWithResolution(3, 38, 'Integer');
    expect(content).toContain('total');
  });

  test('hover resolves a standard library type', async ({ hoverHelper }) => {
    // `System` on line 3.
    const content = await hoverHelper.hoverAtWithResolution(3, 3, 'System');
    expect(content.length).toBeGreaterThan(0);
  });

  test('completion lists local variables for an identifier prefix', async ({
    apexEditor,
  }) => {
    test.slow();
    const page = apexEditor.getPage();

    await apexEditor.goToPosition(4, 1);
    await apexEditor.typeText('\ngre');
    await apexEditor.triggerCompletion();

    const suggestWidget = page.locator(suggestSelector);
    await suggestWidget.waitFor({ state: 'visible', timeout: 10000 });
    await expect(
      suggestWidget
        .locator('.monaco-list-row')
        .filter({ hasText: /greeting/ })
        .first(),
    ).toBeVisible({ timeout: 20000 });
  });

  test('completion lists system types for an identifier prefix', async ({
    apexEditor,
  }) => {
    test.slow();
    const page = apexEditor.getPage();

    await apexEditor.goToPosition(4, 1);
    await apexEditor.typeText('\nStr');
    await apexEditor.triggerCompletion();

    const suggestWidget = page.locator(suggestSelector);
    await suggestWidget.waitFor({ state: 'visible', timeout: 10000 });
    await expect(
      suggestWidget
        .locator('.monaco-list-row')
        .filter({ hasText: /String/ })
        .first(),
    ).toBeVisible({ timeout: 20000 });
  });

  test('dot-completion lists members of a String variable', async ({
    apexEditor,
  }) => {
    test.slow();
    const page = apexEditor.getPage();

    await apexEditor.goToPosition(4, 1);
    await apexEditor.typeText('\ngreeting.');
    await apexEditor.triggerCompletion();

    const suggestWidget = page.locator(suggestSelector);
    await suggestWidget.waitFor({ state: 'visible', timeout: 10000 });
    await expect(
      suggestWidget
        .locator('.monaco-list-row')
        .filter({ hasText: /length/ })
        .first(),
    ).toBeVisible({ timeout: 20000 });
  });
});
