/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { test, expect } from '../fixtures/apexFixtures';

/**
 * E2E tests for rename edits around member-access receivers (W-25371142).
 *
 * - A local/parameter used as the receiver of a read-form member access
 *   (`item.label`) must be renamed on the receiver token, never on the member.
 * - Same for a field used as a receiver.
 * - A field whose declaring class cannot be extended must rename even when
 *   another file's type has a same-spelled (case-insensitive) member
 *   (`address.street` vs `STREET`).
 *
 * @group rename
 */
test.describe('Apex Rename Symbol - member-access receivers', () => {
  test.describe.configure({ mode: 'serial' });

  test('renames a parameter used as a read receiver, not the member after the dot', async ({
    apexEditor,
    outlineView,
  }) => {
    await test.step('Open the fixture and warm the request pool', async () => {
      await apexEditor.openFile('RenameReceiverLocal.cls');
      await apexEditor.waitForLanguageServerReady();
      await outlineView.open();
      const mainClass = await outlineView.findSymbol(
        'RenameReceiverLocal',
        20000,
      );
      expect(
        mainClass,
        'Outline (documentSymbol) must resolve RenameReceiverLocal before F2',
      ).not.toBeNull();
    });

    await test.step('Position on the `item` usage in `item.label`', async () => {
      // Line 7 is `        String first = item.label;`; `item` occupies columns 23-27.
      await apexEditor.goToPosition(7, 25);
    });

    await test.step('Rename `item` to `entry`', async () => {
      await apexEditor.rename('entry');
    });

    await test.step('Assert the receiver tokens changed and the member did not', async () => {
      await apexEditor.waitForContentToInclude('entry');
      const normalized = (await apexEditor.getContent()).replace(/ /g, ' ');

      expect(normalized).toMatch(/describe\(Box\s+entry\)/);
      expect(normalized).toMatch(/String\s+first\s*=\s*entry\.label\s*;/);
      expect(normalized).toMatch(/String\s+second\s*=\s*entry\.label\s*\+/);
      // The member declaration is untouched and the old receiver is gone.
      expect(normalized).toContain('public String label;');
      const classBody = normalized.slice(
        normalized.indexOf('public with sharing class'),
      );
      expect(classBody).not.toContain('item');
    });
  });

  test('renames a field used as a read receiver, not the member after the dot', async ({
    apexEditor,
    outlineView,
  }) => {
    await test.step('Open the fixture and warm the request pool', async () => {
      await apexEditor.openFile('RenameReceiverField.cls');
      await apexEditor.waitForLanguageServerReady();
      await outlineView.open();
      const mainClass = await outlineView.findSymbol(
        'RenameReceiverField',
        20000,
      );
      expect(
        mainClass,
        'Outline (documentSymbol) must resolve RenameReceiverField before F2',
      ).not.toBeNull();
    });

    await test.step('Position on the `item` field declaration', async () => {
      // Line 5 is `    public Box item = new Box();`; `item` occupies columns 15-19.
      await apexEditor.goToPosition(5, 17);
    });

    await test.step('Rename `item` to `entry`', async () => {
      await apexEditor.rename('entry');
    });

    await test.step('Assert the declaration and both receivers changed, not the member', async () => {
      await apexEditor.waitForContentToInclude('entry');
      const normalized = (await apexEditor.getContent()).replace(/ /g, ' ');

      expect(normalized).toMatch(/public\s+Box\s+entry\s*=\s*new\s+Box\(\)/);
      expect(normalized).toMatch(/String\s+first\s*=\s*entry\.label\s*;/);
      expect(normalized).toMatch(/first\s*\+\s*entry\.label\s*;/);
      expect(normalized).toContain('public String label;');
      const classBody = normalized.slice(
        normalized.indexOf('public with sharing class'),
      );
      expect(classBody).not.toContain('item');
    });
  });

  test('renames a field of a non-extendable class despite a same-spelled member on another type', async ({
    apexEditor,
    outlineView,
  }) => {
    await test.step('Open the other-file type and the declaring file', async () => {
      await apexEditor.openFile('RenameStreetAddress.cls');
      await apexEditor.waitForLanguageServerReady();
      await apexEditor.openFile('RenameStreetOwner.cls');
      await apexEditor.waitForLanguageServerReady();
    });

    await test.step('Wait for full workspace ingestion', async () => {
      // Field rename declines mid-load rather than emit a partial edit.
      await apexEditor.waitForWorkspaceReady();
    });

    await test.step('Warm the request pool for prepareRename', async () => {
      await apexEditor.openFile('RenameStreetOwner.cls');
      await outlineView.open();
      const mainClass = await outlineView.findSymbol(
        'RenameStreetOwner',
        20000,
      );
      expect(
        mainClass,
        'Outline (documentSymbol) must resolve RenameStreetOwner before F2',
      ).not.toBeNull();
    });

    await test.step('Position on the `STREET` field declaration', async () => {
      // Line 4 is `    private static final String STREET = ...`; `STREET` is columns 32-38.
      await apexEditor.goToPosition(4, 34);
    });

    await test.step('Rename `STREET` to `ROAD`', async () => {
      await apexEditor.rename('ROAD');
    });

    await test.step('Assert the field renamed and `address.street` is untouched', async () => {
      await apexEditor.waitForContentToInclude('ROAD');
      const normalized = (await apexEditor.getContent()).replace(/ /g, ' ');

      expect(normalized).toMatch(/final\s+String\s+ROAD\s*=/);
      expect(normalized).toMatch(/address\.street\s*=\s*ROAD\s*;/);
      expect(normalized).not.toContain('STREET =');
    });
  });
});
