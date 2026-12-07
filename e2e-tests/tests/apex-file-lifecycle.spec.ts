/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { test, expect } from '../fixtures/apexFixtures';
import type { ApexEditorPage } from '../pages/ApexEditorPage';
import type { OutlineViewPage } from '../pages/OutlineViewPage';
import { openFileByName } from '../shared/utils/fileHelpers';
import { isDesktop } from '../shared/utils/helpers';

/**
 * E2E for the workspace file lifecycle (W-23631139): the server must track
 * Explorer renames and editor closes, so a cross-file rename edits the
 * consumer at its CURRENT URI with its ON-DISK text.
 *
 *  - Explorer rename: workspace/didRenameFiles (advertised through
 *    `workspace.fileOperations`) evicts the old URI; the client middleware then
 *    pushes the renamed file's disk text (the file is renamed while closed, so
 *    no didOpen supplies it). Without the push the consumer at the new URI is
 *    left unedited (verified by disabling the middleware).
 *  - Close: the server keeps a closed workspace document's text (it used to
 *    drop it, so a rename edited the declaration but not the closed consumer).
 *  - Close discarding edits: the client re-pushes the disk text after didClose,
 *    so the rename is computed against the file as saved. The unsaved edit
 *    shifts the consumer down a line, so edits computed from the discarded
 *    buffer would land one line off on disk.
 *
 * Every case renames a field from the declaring file (F2 → prepareRename →
 * rename, as in apex-rename-symbol.spec.ts) on its own fixture pair, because
 * the Explorer rename mutates the workspace. Fixtures live in classes/lifecycle/
 * (collapsed by default, so they do not lengthen the Explorer list other specs
 * click through). Layout: field declared at line 5 (identifier from column 20);
 * consumer usages at lines 7-8.
 *
 * @group rename
 */

const FIXTURE_FOLDER = 'lifecycle';

const normalize = (content: string): string => content.replace(/\u00A0/g, ' ');

/**
 * Open a workspace file and confirm it is the active editor. Desktop: Go to
 * File. Web: keyboard type-navigation in the Explorer + Space (open). The
 * aria-label dblclick in ApexEditorPage.openFile was observed opening a
 * neighbouring (recycled) Explorer row once the virtualized list scrolled.
 */
const openInEditor = async (
  apexEditor: ApexEditorPage,
  fileName: string,
): Promise<void> => {
  if (isDesktop()) {
    await openFileByName(apexEditor.getPage(), fileName);
  } else {
    await apexEditor.focusExplorerFile(fileName, FIXTURE_FOLDER);
    await apexEditor.getPage().keyboard.press('Space');
  }
  await apexEditor.waitForActiveTab(fileName);
};

const renameModelField = async (
  apexEditor: ApexEditorPage,
  outlineView: OutlineViewPage,
  modelFile: string,
  modelClass: string,
  newName: string,
): Promise<void> => {
  await openInEditor(apexEditor, modelFile);
  await apexEditor.waitForLanguageServerReady();
  // renameField declines mid-load; every consumer must be stored first.
  await apexEditor.waitForWorkspaceReady();
  // documentSymbol threads the live buffer to the pool (prepareRename's
  // precondition) — see apex-rename-symbol.spec.ts.
  await outlineView.open();
  expect(
    await outlineView.findSymbol(modelClass, 20000),
    `Outline (documentSymbol) must resolve ${modelClass} before F2`,
  ).not.toBeNull();
  await apexEditor.goToPosition(5, 22);
  await apexEditor.rename(newName);
  await apexEditor.waitForContentToInclude(newName);
  expect(normalize(await apexEditor.getContent())).toMatch(
    new RegExp(`public\\s+Integer\\s+${newName}\\s*=\\s*0\\s*;`),
  );
};

const expectConsumerRenamed = async (
  apexEditor: ApexEditorPage,
  consumerFile: string,
  oldName: string,
  newName: string,
): Promise<string> => {
  await openInEditor(apexEditor, consumerFile);
  await apexEditor.waitForContentToInclude(`model.${newName}`, 15000);
  const content = normalize(await apexEditor.getContent());
  expect(content, 'write usage renamed').toMatch(
    new RegExp(`model\\.${newName}\\s*=\\s*5\\s*;`),
  );
  expect(content, 'read usage renamed').toMatch(
    new RegExp(`return\\s+model\\.${newName}\\s*;`),
  );
  const classBody = content.slice(content.indexOf('public with sharing class'));
  expect(classBody, `no ${oldName} left in ${consumerFile}`).not.toContain(
    oldName,
  );
  return classBody;
};

test.describe('Apex file lifecycle (rename / close)', () => {
  test('an Explorer-renamed consumer is edited at its new URI', async ({
    apexEditor,
    outlineView,
  }) => {
    await test.step('Wait for the workspace to load', async () => {
      await openInEditor(apexEditor, 'LifecycleMoveModel.cls');
      await apexEditor.waitForLanguageServerReady();
      await apexEditor.waitForWorkspaceReady();
      await apexEditor.closeAllEditors();
    });

    await test.step('Rename the never-opened consumer in the Explorer', async () => {
      // Rename it CLOSED: with an open editor VS Code would also didOpen the
      // new URI with the buffer text, masking whether the server got the
      // renamed file's content from the client's post-rename push.
      await apexEditor.focusExplorerFile(
        'LifecycleMoveClient.cls',
        FIXTURE_FOLDER,
      );
      await apexEditor.renameFocusedExplorerFile('LifecycleMovedClient.cls');
    });

    await test.step('Rename the model field from the declaring file', async () => {
      await renameModelField(
        apexEditor,
        outlineView,
        'LifecycleMoveModel.cls',
        'LifecycleMoveModel',
        'movedWeight',
      );
    });

    await test.step('The consumer at the new URI is renamed', async () => {
      await expectConsumerRenamed(
        apexEditor,
        'LifecycleMovedClient.cls',
        'moveWeight',
        'movedWeight',
      );
    });
  });

  test('a closed consumer is renamed (stored text survives close)', async ({
    apexEditor,
    outlineView,
  }) => {
    await test.step('Open then close the consumer and the model', async () => {
      await openInEditor(apexEditor, 'LifecycleClosedClient.cls');
      await apexEditor.waitForLanguageServerReady();
      await openInEditor(apexEditor, 'LifecycleClosedModel.cls');
      await apexEditor.waitForLanguageServerReady();
      await apexEditor.waitForWorkspaceReady();
      await apexEditor.closeAllEditors();
    });

    await test.step('Rename the model field from the declaring file', async () => {
      await renameModelField(
        apexEditor,
        outlineView,
        'LifecycleClosedModel.cls',
        'LifecycleClosedModel',
        'keptWeight',
      );
    });

    await test.step('The closed consumer is renamed', async () => {
      await expectConsumerRenamed(
        apexEditor,
        'LifecycleClosedClient.cls',
        'closedWeight',
        'keptWeight',
      );
    });
  });

  test('a consumer closed without saving is renamed against its on-disk text', async ({
    apexEditor,
    outlineView,
    hoverHelper,
  }) => {
    await test.step('Edit the consumer without saving', async () => {
      await openInEditor(apexEditor, 'LifecycleDiscardClient.cls');
      await apexEditor.waitForLanguageServerReady();
      await apexEditor.waitForWorkspaceReady();
      // Insert a method line after the class line: shifts the usages down a
      // line. One input event (insertText) so neither auto-closing nor a
      // suggest widget can alter the text or swallow the line break.
      await apexEditor.goToPosition(4, 200);
      await apexEditor
        .getPage()
        .keyboard.insertText('\npublic void unsavedProbe() {}');
      await apexEditor.waitForContentToInclude('unsavedProbe()');
      // Sync point: the server resolves a hover on the unsaved method, so the
      // edit has reached it before the editor is closed. (The Outline is not
      // used: VS Code may keep a pre-edit documentSymbol result for the
      // buffer, so it is not a reliable signal.)
      await hoverHelper.hoverOnWordWithRetry('unsavedProbe');
      await hoverHelper.dismissHover();
    });

    await test.step('Close the consumer discarding the edit', async () => {
      await apexEditor.revertAndCloseActiveEditor();
    });

    await test.step('Rename the model field from the declaring file', async () => {
      await renameModelField(
        apexEditor,
        outlineView,
        'LifecycleDiscardModel.cls',
        'LifecycleDiscardModel',
        'savedWeight',
      );
    });

    await test.step('The consumer is renamed at its on-disk positions', async () => {
      const classBody = await expectConsumerRenamed(
        apexEditor,
        'LifecycleDiscardClient.cls',
        'discardWeight',
        'savedWeight',
      );
      expect(classBody, 'the discarded edit is gone').not.toContain(
        'unsavedProbe',
      );
      // Edits computed from the discarded (shifted) buffer would have hit the
      // wrong lines: the declaration line must be intact.
      expect(classBody).toMatch(
        /LifecycleDiscardModel\s+model\s*=\s*new\s+LifecycleDiscardModel\s*\(\s*\)\s*;/,
      );
    });
  });
});
