/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { Page, Locator } from '@playwright/test';
import { BasePage } from './BasePage';
import {
  findInPage,
  getModifierShortcut,
  goToLineInEditor,
} from '../shared/utils/helpers';
import { expandWorkspaceFolders } from '../shared/utils/fileHelpers';
import {
  waitForLSPInitialization,
  waitForWorkspaceIngestion,
  waitForWorkspaceLoadCycle,
} from '../utils/vscode-interaction';

/**
 * Page object for Apex editor interactions.
 * Provides methods for:
 * - Opening Apex files
 * - Navigating within the editor
 * - Triggering LSP features (go-to-definition, completion, etc.)
 * - Getting editor content and state
 */
export class ApexEditorPage extends BasePage {
  private readonly activeEditorContent: Locator;
  private readonly activeMonacoEditor: Locator;
  private readonly editorLineNumbers: Locator;
  private readonly defaultTimeout: number;

  constructor(page: Page) {
    super(page);
    this.activeMonacoEditor = page.locator(
      '.editor-group-container.active .monaco-editor',
    );
    this.activeEditorContent = this.activeMonacoEditor
      .first()
      .locator('.view-lines')
      .first();
    this.editorLineNumbers = page.locator('.monaco-editor .line-numbers');
    const isCI = !!process.env.CI;
    this.defaultTimeout = this.isDesktopMode ? 30000 : isCI ? 25000 : 15000;
  }

  /**
   * Open an Apex file in the editor.
   * @param filename - Name of the file to open (e.g., "ApexClassExample.cls")
   */
  async openFile(filename: string): Promise<void> {
    // Open via quick-open (Ctrl+P style). Reused for the initial open and the
    // fallback below.
    const openViaQuickInput = async (): Promise<void> => {
      await this.executeCommand(
        this.isDesktopMode ? 'Go to File' : 'File: Open File',
      );
      const quickInput = this.page.locator('.quick-input-widget');
      await quickInput.waitFor({ state: 'visible', timeout: 5000 });
      await this.page.keyboard.type(filename);
      // Wait for the filtered list to show the target before confirming: Enter
      // pressed while the list still shows stale/recent entries opens the wrong
      // file (seen for files below the explorer viewport, e.g. later-sorted
      // fixtures). Best-effort — fall through to Enter if no row matches.
      await quickInput
        .locator(`.monaco-list-row[aria-label*="${filename}"]`)
        .first()
        .waitFor({ state: 'visible', timeout: 5000 })
        .catch(() => {});
      await this.page.keyboard.press('Enter');
      await quickInput
        .waitFor({ state: 'hidden', timeout: 5000 })
        .catch(() => {});
    };

    const fileLocator = this.page
      .locator(`[aria-label*="${filename}"]`)
      .first();
    if ((await fileLocator.count()) > 0) {
      await fileLocator.dblclick();
    } else {
      await openViaQuickInput();
    }

    // The `[aria-label*=...]` locator can match a stale explorer node or the
    // wrong tab, and a lingering rename widget can steal focus, so the dblclick
    // does not guarantee the requested file became the ACTIVE editor. Since
    // getContent()/activeEditorContent read the ACTIVE group, asserting without
    // confirming the active tab reads the WRONG file (observed in the serial
    // renameMethod e2e, which read a different fixture's content). Confirm the
    // active tab is the target; if not, recover once via quick-open. Use the
    // mode-aware defaultTimeout (not a hardcoded ceiling) so a cold open on a
    // slow CI host isn't cut short into a needless quick-open recovery.
    try {
      await this.waitForActiveTab(filename, this.defaultTimeout);
    } catch {
      await openViaQuickInput();
      await this.waitForActiveTab(filename, this.defaultTimeout);
    }

    await this.editor.waitFor({
      state: 'visible',
      timeout: this.defaultTimeout,
    });
    await this.activeEditorContent
      .locator('.view-line')
      .first()
      .waitFor({ state: 'visible', timeout: this.defaultTimeout });
  }

  /**
   * Wait until the ACTIVE editor tab is `filename`. openFile/getContent operate
   * on the active editor group, so callers that switch files must confirm the
   * switch landed before asserting — otherwise stale focus (e.g. a lingering
   * rename widget in a shared serial context) reads a different file's content.
   * Matches the active tab's `.label-name` (falling back to its aria-label's
   * filename segment), mirroring waitForNavigation's detection.
   * @param filename - Expected active-tab basename (e.g. "Foo.cls")
   * @param timeout - Max wait in ms (defaults to the page default)
   */
  async waitForActiveTab(filename: string, timeout?: number): Promise<void> {
    await this.page.waitForFunction(
      (target: string) => {
        const labelText = document
          .querySelector('.tab.active .label-name')
          ?.textContent?.trim();
        if (labelText) return labelText === target;
        const ariaLabel =
          document
            .querySelector('.tab.active[aria-label]')
            ?.getAttribute('aria-label') ?? '';
        return ariaLabel.split(',')[0].trim() === target;
      },
      filename,
      { timeout: timeout ?? this.defaultTimeout },
    );
  }

  /**
   * Wait for the Apex language server to be ready.
   * Uses the existing utility function for LSP readiness detection.
   */
  async waitForLanguageServerReady(): Promise<void> {
    await waitForLSPInitialization(this.page);
  }

  /**
   * Wait until the language client has started (status reaches "Apex-LS-TS
   * Server Ready"), so its providers are registered.
   *
   * {@link waitForLanguageServerReady} can return while the status still says
   * "Starting Apex-LS-TS Server": its best-effort check accepts the editor's
   * plain "Apex" language label. A Shift+F12 pressed then is a no-op (no
   * references provider yet, so no request is sent). With on-demand workspace
   * loading (the e2e default) this ready state does not imply a workspace load
   * has run; use it for cold-workspace tests that must not wait for one.
   */
  async waitForLanguageClientStarted(): Promise<void> {
    await waitForWorkspaceIngestion(this.page, { strict: true });
  }

  /**
   * Wait until the status bar reads "Apex-LS-TS Server Ready" (the same check
   * as {@link waitForLanguageClientStarted}). This does NOT imply a workspace
   * load ran: with on-demand loading (the e2e default) the client is Ready at
   * startup, before any load. Use {@link primeWorkspaceLoad} when a test needs
   * a genuinely loaded workspace.
   *
   * `waitForLanguageServerReady()` only gates on LSP init + editor readiness,
   * which is enough for same-file navigation but races cross-file resolution:
   * a definition request issued mid-ingest returns null and VS Code does not
   * auto-retry it. Cross-file goto tests should gate on THIS before the first
   * cross-file F12.
   *
   * Uses the STRICT variant: a timeout throws (after capturing the status-bar
   * state) rather than resolving, so a cross-file test fails/retries instead of
   * issuing F12 against an incomplete workspace — the race this gate exists to
   * eliminate.
   *
   * @param timeout - Max wait in ms (defaults to 45s desktop / 90s web)
   */
  async waitForWorkspaceReady(timeout?: number): Promise<void> {
    await waitForWorkspaceIngestion(this.page, { timeout, strict: true });
  }

  /**
   * Load the workspace and wait until the load finished, so later requests in
   * the test are genuinely warm. Runs `trigger` (default: find-references at
   * the current cursor, then close the peek; position the cursor first) and
   * waits for the status bar's busy -> "Apex-LS-TS Server Ready" cycle; fails
   * if no cycle is observed. See {@link waitForWorkspaceLoadCycle}.
   */
  async primeWorkspaceLoad(
    trigger: () => Promise<void> = async () => {
      await this.findReferences();
      await this.closePeek();
    },
  ): Promise<void> {
    await waitForWorkspaceLoadCycle(this.page, trigger);
  }

  /**
   * Wait for the active editor tab to change away from the given file.
   * Use after goToDefinition() for cross-file navigation to ensure the LSP
   * response has arrived and VS Code has opened the target file before
   * asserting on editor content.
   * @param fromFile - Filename that should NO LONGER be the active tab
   * @param timeout - Max wait in ms (defaults to 8s desktop / 6s CI)
   */
  async waitForNavigation(fromFile: string, timeout?: number): Promise<void> {
    const waitMs = timeout ?? (this.isDesktopMode ? 8000 : 6000);
    await this.page
      .waitForFunction(
        (original: string) => {
          // Try .label-name textContent first (most specific)
          const labelEl = document.querySelector('.tab.active .label-name');
          if (labelEl?.textContent?.trim()) {
            const name = labelEl.textContent.trim();
            return name !== '' && name !== original;
          }
          // Fallback: aria-label may include extra info like ", tab 1 of 4" —
          // extract only the filename (the part before the first comma).
          const ariaLabel =
            document
              .querySelector('.tab.active[aria-label]')
              ?.getAttribute('aria-label') ?? '';
          const name = ariaLabel.split(',')[0].trim();
          return name !== '' && name !== original;
        },
        fromFile,
        { timeout: waitMs },
      )
      .catch(() => {});
  }

  /**
   * Navigate to a specific line and column position in the editor.
   * @param line - Line number (1-indexed)
   * @param column - Column number (1-indexed), optional
   */
  async goToPosition(line: number, column?: number): Promise<void> {
    const position = column ? `${line}:${column}` : line.toString();
    await goToLineInEditor(this.page, position);
  }

  /**
   * Trigger go-to-definition at the current cursor position.
   * Uses F12 keyboard shortcut.
   * Waits for peek widget or editor to update, then closes peek if open.
   *
   * @param expectedLines - Optional 1-indexed line(s) the cursor should reach.
   *   When provided, F12 is re-pressed within a bounded loop only while the
   *   cursor remains at its original position. This recovers when a definition
   *   request races web-pool ingest and returns null without sending a second
   *   request from a destination reached by an earlier response. Omit it to keep
   *   the legacy single-press behavior (callers that assert non-navigation,
   *   cross-file peeks, etc.).
   */
  async goToDefinition(expectedLines?: number | number[]): Promise<void> {
    const pressF12AndSettle = async (previousPosition?: {
      line: number;
      column: number;
    }): Promise<{ line: number; column: number }> => {
      // Ensure the Find widget is fully closed before pressing F12. If
      // positionCursorOnWord left the widget open, F12 lands in the Find input
      // rather than triggering go-to-definition. Escape closes the widget and
      // returns focus + cursor to the editor at the found position — no click
      // needed (clicking the editor would move the cursor off the target word).
      const findWidget = this.page.locator('.editor-widget.find-widget');
      if (await findWidget.isVisible()) {
        await this.page.keyboard.press('Escape');
        await findWidget
          .waitFor({ state: 'hidden', timeout: 3000 })
          .catch(() => {});
      }

      await this.page.keyboard.press('F12');

      // Wait only for an actual peek view widget (not the broad .editor-widget
      // which is always visible). The broad selector caused Escapes to fire
      // immediately after F12, canceling VS Code's pending cross-file
      // definition request before the LSP responded. The .peekview-widget only
      // appears for multi-result definitions.
      const peekWidget = this.page.locator('.editor-widget.peekview-widget');
      await peekWidget
        .waitFor({ state: 'visible', timeout: 200 })
        .catch(() => {});

      // Only close the peek if it actually appeared
      if (await peekWidget.isVisible()) {
        for (let i = 0; i < 3; i++) {
          await this.page.keyboard.press('Escape');
          await peekWidget
            .waitFor({ state: 'hidden', timeout: 500 })
            .catch(() => {});
        }
      }

      await this.activeEditorContent
        .waitFor({ state: 'visible', timeout: this.defaultTimeout })
        .catch(() => {});

      if (previousPosition) {
        // The editor remains visible while the asynchronous definition request
        // is in flight. Wait for observable navigation before deciding whether
        // to retry; otherwise rapid F12 presses can act on the destination of a
        // preceding request and navigate again to an unrelated symbol.
        const { expect } = await import('@playwright/test');
        await expect(async () => {
          const position = await this.getCursorPosition();
          expect(position).not.toEqual(previousPosition);
        })
          .toPass({ timeout: 2000, intervals: [100, 200, 400] })
          .catch(() => {});
      }

      return this.getCursorPosition();
    };

    if (expectedLines === undefined) {
      await pressF12AndSettle();
      return;
    }

    // Re-issue only requests that produced no navigation. Once the cursor
    // moves, another F12 would target the destination rather than reissuing the
    // original request and can mask an incorrect definition result.
    const validLines = Array.isArray(expectedLines)
      ? expectedLines
      : [expectedLines];
    const originalPosition = await this.getCursorPosition();
    const deadline = Date.now() + this.defaultTimeout;

    while (Date.now() < deadline) {
      const position = await pressF12AndSettle(originalPosition);
      if (validLines.includes(position.line)) return;

      if (
        position.line !== originalPosition.line ||
        position.column !== originalPosition.column
      ) {
        throw new Error(
          `Go-to-definition navigated to line ${position.line}, ` +
            `expected ${validLines.join(' or ')}`,
        );
      }
    }

    throw new Error(
      `Go-to-definition did not navigate to line ${validLines.join(' or ')}`,
    );
  }

  /**
   * Trigger find-all-references at the current cursor position (Shift+F12).
   *
   * VS Code surfaces references in a peek widget (the `references-view` /
   * `.peekview-widget`). Returns the number of reference entries the peek
   * lists, or 0 when none appear. The peek is left OPEN so callers can assert
   * on its contents; close it with {@link closePeek} when done.
   */
  async findReferences(): Promise<number> {
    // Ensure the Find widget is closed and the editor has focus (same hazard as
    // goToDefinition: a left-open Find widget swallows the shortcut).
    const findWidget = this.page.locator('.editor-widget.find-widget');
    if (await findWidget.isVisible()) {
      await this.page.keyboard.press('Escape');
      await findWidget
        .waitFor({ state: 'hidden', timeout: 3000 })
        .catch(() => {});
    }

    await this.page.keyboard.press('Shift+F12');

    // Find-all-references renders in the `reference-zone-widget` peek — a
    // different DOM node than the go-to-definition peek
    // (`.editor-widget.peekview-widget`). Match the references widget
    // specifically so we don't miss it and report 0.
    const peekWidget = this.page.locator(
      '.peekview-widget.reference-zone-widget',
    );
    await peekWidget
      .waitFor({ state: 'visible', timeout: this.defaultTimeout })
      .catch(() => {});

    if (!(await peekWidget.isVisible())) {
      return 0;
    }

    // The peek's result tree is virtualized: only on-screen rows exist in the
    // DOM (a 5-result peek may render just 2-3 `.monaco-list-row`s), so counting
    // rows undercounts. The peek title carries the authoritative total —
    // "References (5)" — so parse that first.
    const titleText = await peekWidget
      .locator('.head .peekview-title .meta')
      .first()
      .textContent()
      .catch(() => null);
    const match = titleText?.match(/References?\s*\((\d+)\)/i);
    if (match) {
      return Number(match[1]);
    }

    // Locale fallback: on non-English VS Code the word "References" is
    // translated, so the word-anchored regex above misses. The count is still
    // rendered in parentheses regardless of locale, so extract the last
    // parenthesized integer from the title before resorting to row counting.
    const localeMatch = titleText?.match(/\((\d+)\)\s*$/);
    if (localeMatch) {
      return Number(localeMatch[1]);
    }

    // Fallback: no parseable title (older VS Code, or a single-result peek that
    // navigates instead of showing a count) — count the rendered result rows.
    const entries = peekWidget.locator(
      '.monaco-list-row .referenceMatch, .monaco-list-row[role="treeitem"]',
    );
    const count = await entries.count().catch(() => 0);
    return count;
  }

  /**
   * Close any open peek widget (references / definition peek).
   */
  async closePeek(): Promise<void> {
    // Both peek variants share the `.peekview-widget` base class: the
    // go-to-definition peek (`.editor-widget.peekview-widget`) and the
    // find-references peek (`.reference-zone-widget`). Match the base class so
    // either is dismissed.
    const peekWidget = this.page.locator('.peekview-widget');
    for (let i = 0; i < 3; i++) {
      if (!(await peekWidget.isVisible())) {
        return;
      }
      await this.page.keyboard.press('Escape');
      await peekWidget
        .waitFor({ state: 'hidden', timeout: 500 })
        .catch(() => {});
    }
  }

  /**
   * Rename the symbol at the current cursor position using the F2 keyboard
   * shortcut. Waits for the rename input box to appear, types the new name,
   * and confirms with Enter.
   *
   * Uses the standard VS Code Monaco rename UI: F2 opens a `.rename-box` with
   * a `.rename-input` text field prefilled with the current symbol name. We
   * explicitly focus the input and `fill()` the new name (rather than trusting
   * the prefill to be selected and `type()`-ing over it): the prefill-selection
   * timing is unreliable, and a stray `type()` leaks the keystrokes into the
   * editor — observed as `total`→`totalrenamed` when the input wasn't focused.
   * Enter confirms the rename and applies the WorkspaceEdit; Escape cancels.
   *
   * Re-presses F2 if the input box does not appear: on the web worker pool the
   * LSP may not have resolved the symbol on the first invocation (a transient
   * no-op), so a single F2 can race pool warm-up. The retry targets ONLY the
   * "press F2 + wait for input visible" part; type/Enter/wait-hidden are
   * outside toPass to avoid double-rename if the WorkspaceEdit is slow.
   *
   * @param newName - The new name for the symbol
   */
  async rename(newName: string): Promise<void> {
    const { expect } = await import('@playwright/test');

    // Ensure the Find widget is fully closed before pressing F2. If
    // positionCursorOnWord left the widget open, F2 lands in the Find input
    // rather than triggering rename. Escape closes the widget and returns
    // focus + cursor to the editor at the found position (same hazard
    // guarded against in goToDefinition / openCodeActions / findReferences).
    const findWidget = this.page.locator('.editor-widget.find-widget');
    if (await findWidget.isVisible()) {
      await this.page.keyboard.press('Escape');
      await findWidget
        .waitFor({ state: 'hidden', timeout: 3000 })
        .catch(() => {});
    }

    // ONLY the "press F2 + wait for rename input visible" part is inside
    // toPass, targeting the LSP-ready race without risking a double-apply if
    // the WorkspaceEdit is slow to commit.
    const renameInput = this.page.locator(
      '.rename-box .rename-input, .monaco-editor .rename-box input',
    );
    await expect(async () => {
      // Dismiss any lingering rename widget from a prior attempt. Monaco renders
      // TWO `.rename-box` elements (the main widget + a candidate-list
      // container), so key the check off the rename INPUT — the single,
      // unambiguous element inside the active widget (same `renameInput.first()`
      // locator used below) — rather than a second `.rename-box` selector that
      // could either multi-match (strict-mode violation) or miss.
      const lingeringInput = renameInput.first();
      if (await lingeringInput.isVisible()) {
        await this.page.keyboard.press('Escape');
        await lingeringInput
          .waitFor({ state: 'hidden', timeout: 1000 })
          .catch(() => {});
      }

      await this.page.keyboard.press('F2');

      // Wait for the rename input to appear. Monaco renders the input inside
      // a `.rename-box` widget; the input itself is `.rename-input`.
      await renameInput.waitFor({ state: 'visible', timeout: 3000 });
    }).toPass({ timeout: this.defaultTimeout });

    // OUTSIDE toPass: set the new name, confirm, and wait for the box to hide.
    // This happens exactly once, after the LSP is known to be ready. Focus the
    // input and `fill()` it — `fill` sets the value atomically on the focused
    // element, which is robust against the prefill-selection/focus race that
    // `keyboard.type()` is subject to (a mis-timed type leaks into the editor).
    // `.first()` avoids a strict-mode violation from the two `.rename-box`
    // matches (main widget + candidate-list container).
    const activeInput = renameInput.first();
    await activeInput.focus();
    await activeInput.fill(newName);

    // Confirm the rename with Enter. The WorkspaceEdit is applied and the
    // rename box closes.
    await this.page.keyboard.press('Enter');

    // Wait for the rename input to be hidden (not .rename-box, which has
    // multiple matches). The input uniquely identifies the active widget.
    await renameInput.waitFor({ state: 'hidden', timeout: 5000 });
  }

  /**
   * Focus a workspace file in the Explorer WITHOUT opening it, by keyboard
   * type-navigation on the focused tree. Unlike clicking a row, this works for
   * rows the virtualized tree has not rendered yet (and cannot hit a recycled
   * row mid-scroll).
   * @param filename - Basename under force-app/main/default/classes
   * @param subfolder - Optional folder directly under classes/ to expand first
   */
  async focusExplorerFile(filename: string, subfolder?: string): Promise<void> {
    const { expect } = await import('@playwright/test');
    await this.executeCommand('View: Show Explorer');
    await expandWorkspaceFolders(this.page);
    const explorer = this.page.locator('[id="workbench.view.explorer"]');
    const focusedRow = explorer.locator('.monaco-list-row.focused');
    const typeTo = async (label: string): Promise<void> => {
      const escaped = label.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&');
      await expect(async () => {
        // With the tree focused, typing moves focus to the first row whose
        // label starts with the text (type navigation searches the expanded
        // tree model, not just rendered rows).
        await this.executeCommand('View: Show Explorer');
        await this.page.keyboard.type(label);
        await expect(
          focusedRow,
          `Explorer focus should move to ${label}`,
        ).toHaveAttribute('aria-label', new RegExp(`${escaped}$`), {
          timeout: 2000,
        });
      }).toPass({ timeout: this.defaultTimeout });
    };
    if (subfolder) {
      await typeTo(subfolder);
      if ((await focusedRow.getAttribute('aria-expanded')) === 'false') {
        await this.page.keyboard.press('ArrowRight');
      }
      await expect(focusedRow).toHaveAttribute('aria-expanded', 'true');
    }
    await typeTo(filename);
  }

  /**
   * Rename the file focused in the Explorer (see {@link focusExplorerFile}) —
   * a real workspace file operation: VS Code fires onDidRenameFiles, so the
   * language client sends workspace/didRenameFiles. Presses F2 on the focused
   * row and submits the inline input: the keyboard path a user takes, on web
   * (memfs) and desktop alike.
   * @param newName - New basename including extension (e.g. "Foo.cls")
   */
  async renameFocusedExplorerFile(newName: string): Promise<void> {
    const { expect } = await import('@playwright/test');
    const explorer = this.page.locator('[id="workbench.view.explorer"]');
    const renameInput = explorer.locator('.monaco-inputbox input');
    await expect(async () => {
      if (!(await renameInput.first().isVisible())) {
        await this.page.keyboard.press('F2');
      }
      await renameInput.first().waitFor({ state: 'visible', timeout: 2000 });
    }).toPass({ timeout: this.defaultTimeout });
    await renameInput.first().fill(newName);
    await this.page.keyboard.press('Enter');
    await renameInput.first().waitFor({ state: 'hidden', timeout: 5000 });
    await expect(
      explorer.getByText(newName, { exact: true }).first(),
      `Explorer should list the renamed file ${newName}`,
    ).toBeVisible({ timeout: this.defaultTimeout });
  }

  /** Close every editor ("View: Close All Editors"). */
  async closeAllEditors(): Promise<void> {
    await this.executeCommand('View: Close All Editors');
    await this.page
      .locator('.tab')
      .first()
      .waitFor({ state: 'detached', timeout: this.defaultTimeout });
  }

  /**
   * Close the active editor discarding unsaved edits, without the save prompt
   * ("View: Revert and Close Editor") — the keyboard-free equivalent of
   * closing a dirty editor and choosing "Don't Save" (the native save dialog on
   * desktop is not automatable).
   */
  async revertAndCloseActiveEditor(): Promise<void> {
    const activeTab = this.page.locator('.tab.active');
    const label = (await activeTab.getAttribute('aria-label')) ?? '';
    await this.executeCommand('View: Revert and Close Editor');
    const fileName = label.split(',')[0].trim();
    await this.page
      .locator(`.tab[aria-label^="${fileName}"]`)
      .first()
      .waitFor({ state: 'detached', timeout: this.defaultTimeout });
  }

  /**
   * Select a range in the editor by positioning at a start line/column and
   * extending the selection a number of characters to the right.
   *
   * Uses Go-to-Line to place the cursor deterministically (same mechanism as
   * {@link goToPosition}), then Shift+ArrowRight to grow the selection. This
   * avoids pixel-based click-drag, which is fragile across web/desktop and
   * varying font metrics.
   *
   * @param line - 1-indexed line of the selection start
   * @param column - 1-indexed column of the selection start
   * @param length - number of characters to select to the right
   */
  async selectRange(
    line: number,
    column: number,
    length: number,
  ): Promise<void> {
    await this.goToPosition(line, column);
    for (let i = 0; i < length; i++) {
      await this.page.keyboard.press('Shift+ArrowRight');
    }
  }

  /**
   * Open the Code Action (Refactor / Quick Fix) widget at the current
   * selection and return the titles of the offered actions.
   *
   * Triggers the "Refactor..." command via its keyboard shortcut
   * (Ctrl+Shift+R). The keybinding is used instead of the command palette so
   * the editor keeps keyboard focus and the active selection — routing through
   * the palette clicks the workbench and collapses the selection, which yields
   * "No refactorings available". The action list renders in Monaco's
   * `.action-widget` (`.actionList`), whose rows carry the action titles.
   *
   * Re-triggers until the list is populated: on the web request-pool the
   * language server may not have loaded the file's symbols on the first
   * invocation (a transient "No refactorings available"), so a single trigger
   * can race the pool warm-up. The widget is left OPEN on success so callers
   * can select an action; dismiss it with Escape when done.
   *
   * @param expectedTitleFragment - When provided, keep polling until an action
   *   with this title fragment is present. VS Code can render built-in actions
   *   such as "Modify" before the language server response arrives.
   * @returns The trimmed titles of the offered code actions.
   */
  async openCodeActions(expectedTitleFragment?: string): Promise<string[]> {
    const { expect } = await import('@playwright/test');
    // Monaco keeps more than one `.action-widget` in the DOM (e.g. a hidden
    // template alongside the live one), so an unscoped locator trips
    // Playwright strict mode. Scope to the visible widget. The action rows
    // render as ARIA `option` elements (accessible name = "<title>, <group>"),
    // not `.action-item .title`, so target them by role.
    const actionWidget = this.page.locator('.action-widget:visible');
    const rows = actionWidget.getByRole('option');

    let titles: string[] = [];
    await expect(async () => {
      // Close any lingering Find widget so the editor keeps keyboard focus and
      // the selection is preserved (same hazard guarded against in
      // goToDefinition). Also dismiss a prior "No refactorings available"
      // widget from a previous attempt.
      const findWidget = this.page.locator('.editor-widget.find-widget');
      if (await findWidget.isVisible()) {
        await this.page.keyboard.press('Escape');
        await findWidget
          .waitFor({ state: 'hidden', timeout: 3000 })
          .catch(() => {});
      }
      if (await actionWidget.isVisible()) {
        await this.page.keyboard.press('Escape');
        await actionWidget
          .waitFor({ state: 'hidden', timeout: 1000 })
          .catch(() => {});
      }

      await this.page.keyboard.press('Control+Shift+R');

      // A populated list renders at least one `.action-item`; the transient
      // "No refactorings available" message does not, so poll for the row.
      await rows.first().waitFor({ state: 'visible', timeout: 3000 });

      const found = (await rows.allTextContents())
        .map((t) => t.trim())
        .filter((t) => t.length > 0);
      expect(found.length, 'Expected at least one code action').toBeGreaterThan(
        0,
      );
      if (expectedTitleFragment) {
        expect(
          found.some((title) => title.includes(expectedTitleFragment)),
          `Expected code action "${expectedTitleFragment}" but got: ${found.join(', ')}`,
        ).toBe(true);
      }
      titles = found;
    }).toPass({ timeout: this.defaultTimeout });

    return titles;
  }

  /**
   * Select and apply an offered code action by (partial) title from the open
   * Code Action widget. Assumes {@link openCodeActions} has been called and the
   * widget is visible.
   *
   * The widget is keyboard-driven: a Monaco `.context-view-pointerBlock`
   * overlay intercepts pointer events, so a direct `.click()` on the row is
   * unreliable. Instead we arrow-key down to the matching row (each row's
   * `focused` class tracks the active option) and press Enter to apply — the
   * interaction the widget's "Enter to Apply" affordance expects. The
   * WorkspaceEdit is applied on accept and the widget closes.
   *
   * @param titleFragment - Substring of the action title to apply (e.g. "Extract local variable").
   */
  async applyCodeAction(titleFragment: string): Promise<void> {
    const { expect } = await import('@playwright/test');
    const actionWidget = this.page.locator('.action-widget:visible');
    const options = actionWidget.getByRole('option');
    const target = options.filter({ hasText: titleFragment }).first();
    await target.waitFor({ state: 'visible', timeout: this.defaultTimeout });

    // Walk focus down until the target row carries Monaco's `focused` class,
    // then accept. Bounded by the number of offered actions.
    const count = await options.count();
    let matched = false;
    for (let i = 0; i < count; i++) {
      const focusedLabel = await actionWidget
        .locator('.monaco-list-row.focused')
        .getAttribute('aria-label')
        .catch(() => null);
      if (focusedLabel && focusedLabel.includes(titleFragment)) {
        matched = true;
        break;
      }
      await this.page.keyboard.press('ArrowDown');
    }
    // Never press Enter on an unmatched selection — that would silently apply
    // whatever action happens to be focused. Fail loudly instead so a broken
    // focus walk surfaces as a clear test failure rather than a wrong edit.
    expect(
      matched,
      `Code action "${titleFragment}" was offered but focus never landed on it`,
    ).toBe(true);
    await this.page.keyboard.press('Enter');
    await actionWidget
      .waitFor({ state: 'hidden', timeout: this.defaultTimeout })
      .catch(() => {});
  }

  /**
   * Trigger completion/IntelliSense at the current cursor position.
   * Uses Ctrl+Space keyboard shortcut.
   */
  async triggerCompletion(): Promise<void> {
    await this.page.keyboard.press('Control+Space');
    const suggestWidget = this.page.locator(
      '.monaco-editor .suggest-widget, .editor-widget.suggest-widget',
    );
    await suggestWidget
      .waitFor({ state: 'visible', timeout: 5000 })
      .catch(() => {});
  }

  /**
   * Trigger signature help at the current cursor position.
   * Uses Ctrl+Shift+Space keyboard shortcut.
   */
  async triggerSignatureHelp(): Promise<void> {
    await this.page.keyboard.press('Control+Shift+Space');
    const signatureWidget = this.page.locator(
      '.monaco-editor .parameter-hints-widget, .editor-widget.parameter-hints',
    );
    await signatureWidget
      .waitFor({ state: 'visible', timeout: 5000 })
      .catch(() => {});
  }

  /**
   * Use Ctrl+F to find text and scroll it into view, then return viewport content.
   * This is the reliable way to verify content after navigation (Monaco virtualizes).
   * @param searchText - Text to search for (scrolls to first match)
   * @returns Viewport content after find (includes the matched text)
   */
  async findAndGetViewportContent(searchText: string): Promise<string> {
    // Ensure the active editor has keyboard focus before invoking Find (Cmd/Ctrl+F).
    // After cross-file navigation, VS Code may not have transferred focus to the new
    // editor yet. Without explicit focus, keyboard.type() can land in the Monaco editor
    // body instead of the Find widget, silently inserting text into the file.
    const activeEditor = this.page.locator(
      '.editor-group-container.active .monaco-editor',
    );
    await activeEditor.click({ timeout: 5000 }).catch(() => {});

    await this.positionCursorOnWord(searchText);
    await this.activeMonacoEditor.first().waitFor({
      state: 'visible',
      timeout: 3000,
    });
    return this.getContent();
  }

  /**
   * Wait for editor content to include specific text (polls until found).
   * Use instead of arbitrary wait() when waiting for typed content to render.
   * Normalizes \u00A0 (non-breaking space) to regular space for reliable matching.
   */
  async waitForContentToInclude(text: string, timeout = 5000): Promise<void> {
    const { expect } = await import('@playwright/test');
    const normalizedText = text.replace(/\u00A0/g, ' ');
    await expect(async () => {
      const content = await this.getContent();
      const normalizedContent = content.replace(/\u00A0/g, ' ');
      expect(
        normalizedContent,
        `Expected content to include "${text}"`,
      ).toContain(normalizedText);
    }).toPass({ timeout });
  }

  /**
   * Get visible viewport content from the main editor.
   * Monaco virtualizes; only visible lines are in the DOM.
   * Use findAndGetViewportContent(searchText) to scroll to specific content first.
   */
  async getContent(): Promise<string> {
    await this.activeMonacoEditor.first().waitFor({
      state: 'visible',
      timeout: this.defaultTimeout,
    });
    return this.page.evaluate(() => {
      const editorPart = document.querySelector(
        '[id="workbench.parts.editor"]',
      );
      if (!editorPart) return '';

      // Prefer the focused Monaco editor - this is the active editor after navigation.
      // Inactive tab editors may retain cached .view-line elements in the DOM, causing
      // the "most lines" heuristic to pick the wrong editor.
      const focusedEditor = editorPart.querySelector('.monaco-editor.focused');
      if (focusedEditor) {
        const focusedLines = focusedEditor.querySelectorAll('.view-line');
        if (focusedLines.length > 0) {
          return Array.from(focusedLines)
            .map((ln) => (ln as HTMLElement).innerText)
            .join('\n');
        }
      }

      // Second try: use active editor group container
      const activeGroupEditor = editorPart.querySelector(
        '.editor-group-container.active .monaco-editor',
      );
      if (activeGroupEditor) {
        const activeLines = activeGroupEditor.querySelectorAll('.view-line');
        if (activeLines.length > 0) {
          return Array.from(activeLines)
            .map((ln) => (ln as HTMLElement).innerText)
            .join('\n');
        }
      }

      // Fallback: pick the editor with the most view-lines
      const editors = Array.from(editorPart.querySelectorAll('.monaco-editor'));
      const mainEditor = editors.reduce(
        (best, ed) => {
          const lines = ed.querySelectorAll('.view-line').length;
          const bestLines = best
            ? best.querySelectorAll('.view-line').length
            : 0;
          return !best || lines > bestLines ? ed : best;
        },
        null as Element | null,
      );
      if (!mainEditor) return '';
      const lines = mainEditor.querySelectorAll('.view-line');
      return Array.from(lines)
        .map((ln) => (ln as HTMLElement).innerText)
        .join('\n');
    });
  }

  /**
   * Get the current cursor position (line and column).
   * Searches the status bar DOM for the "Ln X, Col Y" text across
   * both web and desktop (Electron) environments.
   * @returns An object with line and column numbers
   */
  async getCursorPosition(): Promise<{ line: number; column: number }> {
    const result = await this.page.evaluate(() => {
      const statusBar = document.querySelector(
        '[id="workbench.parts.statusbar"]',
      );
      if (!statusBar) return null;

      const allText = statusBar.textContent ?? '';
      const match = allText.match(/Ln\s*(\d+),\s*Col\s*(\d+)/i);
      if (match) {
        return { line: parseInt(match[1], 10), column: parseInt(match[2], 10) };
      }
      return null;
    });

    return result ?? { line: 1, column: 1 };
  }

  /**
   * Assert the cursor is at the expected line, polling until it arrives.
   * Use after goToDefinition() to verify F12 actually navigated.
   * @param expectedLine - The 1-indexed line where the cursor should be
   * @param timeout - Max ms to wait (mode-aware default)
   */
  async expectCursorAtLine(
    expectedLine: number | number[],
    timeout?: number,
  ): Promise<void> {
    const { expect } = await import('@playwright/test');
    const effectiveTimeout = timeout ?? (this.isDesktopMode ? 8000 : 5000);
    const validLines = Array.isArray(expectedLine)
      ? expectedLine
      : [expectedLine];
    let lastLine = -1;
    try {
      await expect(async () => {
        const { line } = await this.getCursorPosition();
        lastLine = line;
        expect(validLines).toContain(line);
      }).toPass({ timeout: effectiveTimeout });
    } catch {
      throw new Error(
        `Expected cursor at line ${validLines.join(' or ')} but cursor was at line ${lastLine}`,
      );
    }
  }

  /**
   * Type text at the current cursor position.
   * @param text - The text to type
   */
  async typeText(text: string): Promise<void> {
    await this.page.keyboard.type(text);
  }

  /**
   * Select all text in the editor.
   */
  async selectAll(): Promise<void> {
    await this.page.keyboard.press(getModifierShortcut('A'));
  }

  /**
   * Find and navigate to specific text in the editor.
   * @param searchText - The text to search for
   */
  async findText(searchText: string): Promise<void> {
    await findInPage(this.page, searchText);
  }

  /**
   * Position the cursor on a specific word in the editor.
   * @param searchText - The text to search for and position cursor on
   */
  async positionCursorOnWord(searchText: string): Promise<void> {
    await findInPage(this.page, searchText);
  }

  /**
   * Get the word at the current cursor position.
   * @returns The word under the cursor, or empty string
   */
  async getWordAtCursor(): Promise<string> {
    await this.page.keyboard.press(getModifierShortcut('D'));
    await this.page.keyboard.press(getModifierShortcut('C'));
    return '';
  }

  /**
   * Verify that the editor is showing an Apex file.
   * @returns True if an Apex file is open
   */
  async isApexFileOpen(): Promise<boolean> {
    const apexIndicators = [
      '.apex-lang-file-icon',
      '.cls-ext-file-icon',
      '[aria-label*=".cls"]',
      '.tab [title*=".cls"]',
    ];

    const timeout = this.isDesktopMode ? 5000 : 3000;
    for (const selector of apexIndicators) {
      try {
        const locator = this.page.locator(selector);
        const count = await locator.count();
        if (count > 0) {
          await locator.first().waitFor({ state: 'visible', timeout });
          return true;
        }
      } catch {
        // Continue to next selector
      }
    }

    return false;
  }

  /**
   * Get the number of visible lines in the editor.
   * @returns The line count
   */
  async getLineCount(): Promise<number> {
    const lineNumbers = await this.editorLineNumbers.count();
    return lineNumbers;
  }

  /**
   * Scroll to a specific line in the editor.
   * @param line - Line number to scroll to
   */
  async scrollToLine(line: number): Promise<void> {
    await this.goToPosition(line);
  }

  /**
   * Check if the editor contains specific text.
   * @param text - The text to search for
   * @returns True if the text is found
   */
  async containsText(text: string): Promise<boolean> {
    const content = await this.getContent();
    return content.includes(text);
  }
}
