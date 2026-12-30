/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { test, expect } from '../fixtures/apexFixtures';

/**
 * E2E tests for Apex Find All References (W-22692429 / 6.13).
 *
 * Exercises the LSP `textDocument/references` path end-to-end through the
 * editor: position the cursor on a symbol, trigger Shift+F12, and assert the
 * references peek widget surfaces results — including cross-file usages, which
 * are dispatched through the enrichment worker pool when the topology is active.
 *
 * @group find-references
 */

test.describe('Apex Find All References', () => {
  test('finds references to a symbol used within the same file', async ({
    apexEditor,
  }) => {
    await test.step('Open a file with intra-file usages', async () => {
      await apexEditor.openFile('ApexClassExample.cls');
      await apexEditor.waitForLanguageServerReady();
      await apexEditor.waitForLanguageClientStarted();
    });

    await test.step('Position on a symbol that is used more than once', async () => {
      // `accounts` is the instance field with several intra-file references. A
      // field with multiple same-file references reliably surfaces the peek in
      // VS Code Web; a symbol with only a declaration + single usage does not
      // (VS Code collapses a near-empty same-file result set).
      await apexEditor.positionCursorOnWord('accounts');
    });

    await test.step('Trigger find-references and assert results appear', async () => {
      const count = await apexEditor.findReferences();
      // At least the declaration + one call site.
      expect(count).toBeGreaterThan(0);
      console.log(`✅ Find-references returned ${count} entries`);
      await apexEditor.closePeek();
    });
  });

  test('finds cross-file references to a utility class', async ({
    apexEditor,
    hoverHelper,
  }) => {
    await test.step('Open the utility and caller files', async () => {
      // Open the caller first so the LSP eagerly indexes the cross-file usage,
      // then open the declaring file where we invoke find-references.
      await apexEditor.openFile('CrossFileCaller.cls');
      await apexEditor.waitForLanguageServerReady();
      await apexEditor.openFile('CrossFileUtility.cls');
      await apexEditor.waitForLanguageServerReady();
    });

    await test.step('Warm up cross-file resolution via hover', async () => {
      // The Apex LSP lazily loads cross-file dependents; a hover primes the
      // resolver (same warm-up the cross-file goto-definition tests use).
      await apexEditor.openFile('CrossFileCaller.cls');
      await hoverHelper.hoverAtWithResolution(11, 27, 'CrossFileUtility');
      await apexEditor.openFile('CrossFileUtility.cls');
    });

    await test.step('Find references to the utility class from its declaration', async () => {
      // `CrossFileUtility` on its class declaration line (line 6, 1-based).
      await apexEditor.goToPosition(6, 1);
      await apexEditor.positionCursorOnWord('CrossFileUtility');

      const count = await apexEditor.findReferences();
      // The declaration plus the cross-file usages in CrossFileCaller.
      expect(count).toBeGreaterThan(0);
      console.log(`✅ Cross-file find-references returned ${count} entries`);
      await apexEditor.closePeek();
    });
  });

  test('finds call sites in an unopened workspace file', async ({
    apexEditor,
  }) => {
    await test.step('Open only the declaring file and load the workspace', async () => {
      // FindRefsCaller.cls is never opened: its call sites (in a public
      // method and a private helper) must come from the workspace index.
      await apexEditor.openFile('FindRefsTarget.cls');
      await apexEditor.waitForLanguageServerReady();
      await apexEditor.waitForLanguageClientStarted();
      // Ready alone does not mean a load ran (on-demand loading). Prime from
      // the class name and wait for the observed load cycle, so the request
      // below is genuinely warm.
      await apexEditor.goToPosition(5, 14);
      await apexEditor.primeWorkspaceLoad();
    });

    await test.step('Find references from the method declaration', async () => {
      // Inside `findRefsCompute` on line 6 (1-based).
      await apexEditor.goToPosition(6, 30);
      const count = await apexEditor.findReferences();
      // The declaration plus the two real call sites; the comment and string
      // literal mentioning the name are not references.
      expect(count).toBe(3);
      await apexEditor.closePeek();
    });
  });

  test('finds call sites in an unopened file on the first request, without waiting for workspace load', async ({
    apexEditor,
  }) => {
    await test.step('Open only the declaring file and wait for the language server', async () => {
      // The request itself triggers the workspace load (or joins the one in
      // flight) and waits for it, bounded, so one request is deterministic
      // whether the load is still running or already finished. Wait only for
      // the client to start: a Shift+F12 before its providers are registered
      // sends no request at all.
      await apexEditor.openFile('FindRefsTarget.cls');
      await apexEditor.waitForLanguageServerReady();
      await apexEditor.waitForLanguageClientStarted();
    });

    await test.step('Find references once, from the method declaration', async () => {
      await apexEditor.goToPosition(6, 30);
      const count = await apexEditor.findReferences();
      expect(count).toBe(3);
      await apexEditor.closePeek();
    });
  });

  test('finds every cross-file usage without a hover warm-up', async ({
    apexEditor,
  }) => {
    await test.step('Open only the declaring file and load the workspace', async () => {
      await apexEditor.openFile('CrossFileUtility.cls');
      await apexEditor.waitForLanguageServerReady();
      await apexEditor.waitForLanguageClientStarted();
      // Load via the workspace (not a hover), so the single request below is
      // warm. Prime from the class declaration line (line 6).
      await apexEditor.goToPosition(6, 20);
      await apexEditor.primeWorkspaceLoad();
    });

    await test.step('Find references to the utility class', async () => {
      await apexEditor.goToPosition(6, 20);
      const count = await apexEditor.findReferences();
      // The declaration plus the four usages in CrossFileCaller.
      expect(count).toBe(5);
      await apexEditor.closePeek();
    });
  });

  test('does not crash when no references exist', async ({ apexEditor }) => {
    await test.step('Open a file and add an unreferenced symbol', async () => {
      await apexEditor.openFile('ApexClassExample.cls');
      await apexEditor.waitForLanguageServerReady();
      await apexEditor.goToPosition(1, 1);
      await apexEditor.typeText('// UnreferencedXyz\n');
      await apexEditor.positionCursorOnWord('UnreferencedXyz');
    });

    await test.step('Find-references returns nothing without crashing', async () => {
      const count = await apexEditor.findReferences();
      expect(count).toBe(0);
      expect(await apexEditor.isApexFileOpen()).toBe(true);
      await apexEditor.closePeek();
      console.log('✅ Gracefully handled no-references case');
    });
  });

  test('find-references is responsive', async ({ apexEditor }) => {
    await apexEditor.openFile('ApexClassExample.cls');
    await apexEditor.waitForLanguageServerReady();
    await apexEditor.waitForLanguageClientStarted();
    await apexEditor.positionCursorOnWord('accounts');
    // The first request triggers the workspace load and waits for it; its
    // latency is not what this test measures.
    await apexEditor.primeWorkspaceLoad();

    // Time only a second request, against the loaded workspace.
    const startTime = Date.now();
    await apexEditor.findReferences();
    const elapsedTime = Date.now() - startTime;

    // CI runners are slower; allow 12s there, 8s locally (mirrors the
    // go-to-definition responsiveness test's budget).
    const maxMs = process.env.CI ? 12000 : 8000;
    expect(elapsedTime).toBeLessThan(maxMs);
    await apexEditor.closePeek();
    console.log(`✅ Find-references completed in ${elapsedTime}ms`);
  });
});
