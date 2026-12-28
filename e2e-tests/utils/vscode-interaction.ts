/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { expect, type Page } from '@playwright/test';
import { SELECTORS } from './constants';
import {
  getModifierShortcut,
  waitForVSCodeWorkbench,
  closeWelcomeTabs,
  isDesktop,
} from '../shared/utils/helpers';
import {
  executeCommandWithCommandPalette,
  waitForCommandToBeAvailable,
} from '../shared/pages/commands';
import { expandWorkspaceFolders } from '../shared/utils/fileHelpers';

import type { ConsoleError, NetworkError } from './constants';

/**
 * Test sample file type definition.
 */
export interface SampleFile {
  readonly filename: string;
  readonly content: string;
}

/**
 * Result object for full test session setup.
 */
export interface TestSessionResult {
  readonly consoleErrors: ConsoleError[];
  readonly networkErrors: NetworkError[];
}

/**
 * Starts VS Code Web and waits for it to load.
 * Startup settings suppress the Welcome editor and extension walkthroughs.
 *
 * @param page - Playwright page instance
 */
export const startVSCodeWeb = async (page: Page): Promise<void> => {
  await waitForVSCodeWorkbench(page, true);
  await dismissStartupPrompts(page);
  await closeWelcomeTabs(page);
};

const dismissStartupPrompts = async (page: Page): Promise<void> => {
  const skipSignIn = page
    .getByRole('button', { name: /Skip|Continue without Signing In/i })
    .first();
  if (await skipSignIn.isVisible({ timeout: 500 }).catch(() => false)) {
    await skipSignIn.click();
  }

  await page.keyboard.press('Escape');
};

/**
 * Verifies that Salesforce Services completed activation.
 *
 * Installing the extension is insufficient: VS Code can leave an extension
 * indefinitely in the "Activating..." state. The Running Extensions editor is
 * the only black-box signal available to the web E2E browser for distinguishing
 * that state from a completed activation.
 */
export const waitForSalesforceServicesActivation = async (
  page: Page,
  timeout = 30_000,
): Promise<void> => {
  await executeCommandWithCommandPalette(
    page,
    'Developer: Show Running Extensions',
  );

  const runningExtensions = page.locator('.runtime-extensions-editor');
  await runningExtensions.waitFor({ state: 'visible', timeout: 10_000 });

  const servicesExtension = runningExtensions
    .locator('.monaco-list-row')
    .filter({ hasText: 'Salesforce Services' })
    .first();

  await expect(
    servicesExtension,
    'Salesforce Services should be present in Running Extensions',
  ).toBeVisible({ timeout: 10_000 });

  await expect(async () => {
    const status = (await servicesExtension.innerText()).trim();
    if (!/(?:Startup )?Activation:\s*\d+(?:\.\d+)?ms/.test(status)) {
      throw new Error(
        `Salesforce Services has not completed activation. Running Extensions reports: "${status}"`,
      );
    }
  }, 'Waiting for Salesforce Services to finish activating').toPass({
    timeout,
  });

  // VS Code Web does not consistently expose this editor's tab through the tab
  // role. Focus its rendered surface so the close shortcut targets the editor,
  // not the VS Code window on macOS.
  await runningExtensions.click({ force: true });
  await page.keyboard.press(getModifierShortcut('W'));
  await runningExtensions.waitFor({ state: 'detached', timeout: 5000 });
};

/**
 * Verifies workspace files are loaded.
 *
 * @param page - Playwright page instance
 * @returns Number of Apex files found
 */
export const verifyWorkspaceFiles = async (page: Page): Promise<number> => {
  const explorer = page.locator(SELECTORS.EXPLORER);
  await explorer.waitFor({ state: 'visible', timeout: 30_000 });
  await expandWorkspaceFolders(page);

  // Wait for the file system to stabilize in CI environments
  if (process.env.CI) {
    // Wait for explorer content to be fully loaded instead of using timeout
    await page
      .waitForFunction(
        () => {
          const explorer = document.querySelector(
            '[id="workbench.view.explorer"]',
          );
          return explorer && explorer.children.length > 0;
        },
        { timeout: 5000 },
      )
      .catch(() => {
        // If the function-based wait fails, use a short fallback
      });
  }

  // Check if our test files are visible (Apex files)
  const apexFiles = page.locator(SELECTORS.APEX_FILE_ICON);
  const fileCount = await apexFiles.count();

  return fileCount;
};

/**
 * Opens an Apex file to activate the extension.
 *
 * @param page - Playwright page instance
 */
export const activateExtension = async (page: Page): Promise<void> => {
  // Desktop mode requires longer timeouts
  const isDesktopMode = isDesktop();
  const shortTimeout = isDesktopMode ? 30_000 : 15_000;
  const longTimeout = isDesktopMode ? 60_000 : 30_000;
  const contentTimeout = isDesktopMode ? 15_000 : 5_000;

  const clsFile = page.locator(SELECTORS.CLS_FILE_ICON).first();

  await clsFile.waitFor({
    state: 'visible',
    timeout: shortTimeout,
  });

  if (await clsFile.isVisible()) {
    // Hover to show file selection in debug mode
    if (process.env.DEBUG_MODE) {
      await clsFile.hover();
      await page
        .waitForSelector(SELECTORS.CLS_FILE_ICON + ':hover', { timeout: 1000 })
        .catch(() => {
          // Ignore hover selector timeout - it's just for debug visibility
        });
    }

    await clsFile.click();
  } else {
    throw new Error('No .cls file found to activate extension');
  }

  // Wait for editor to load
  await page.waitForSelector(SELECTORS.EDITOR_PART, { timeout: shortTimeout });
  const editorPart = page.locator(SELECTORS.EDITOR_PART);
  await editorPart.waitFor({ state: 'visible' });

  // Verify Monaco editor is present
  const monacoEditor = page.locator(SELECTORS.MONACO_EDITOR);
  await monacoEditor.waitFor({ state: 'visible', timeout: longTimeout });

  // Verify that file content is actually loaded in the editor.
  // Use EDITOR_PART scope to exclude interactive-input-editor (Chat/Copilot) which also has .view-lines.
  const editorText = editorPart.locator('.monaco-editor .view-lines').first();
  await editorText.waitFor({ state: 'visible', timeout: contentTimeout });

  // Check if the editor contains some text content
  const hasContent = await editorText.locator('.view-line').first().isVisible();
  if (!hasContent) {
    throw new Error(
      'Extension activated but file content may not be loaded yet',
    );
  }

  // Wait for extension command to be available (extension fully loaded + when context ready)
  await waitForCommandToBeAvailable(
    page,
    'SFDX: Restart Apex-LS-TS Language Server',
    30_000,
  );
};

/**
 * Waits for workspace ingestion to complete by polling the status bar.
 * The Apex LSP extension updates the status bar to "Apex" (ready state) when
 * workspace ingestion completes, which means cross-file symbol resolution is available.
 *
 * @param page - Playwright page instance
 * @param options - `timeout` (default: 45s desktop; 30s web best-effort, 90s web
 *   strict) and `strict`.
 *   When `strict` is false (default), a timeout is logged as a warning and the
 *   call resolves — best-effort readiness for callers (e.g. same-file flows via
 *   `waitForLSPInitialization`) that can still make progress. When `strict` is
 *   true, a timeout THROWS after capturing the status-bar text, so a caller that
 *   requires full ingestion (cross-file navigation) fails/retries instead of
 *   racing ahead against an incomplete workspace.
 */
export const waitForWorkspaceIngestion = async (
  page: Page,
  options: { timeout?: number; strict?: boolean } = {},
): Promise<void> => {
  const { timeout, strict = false } = options;
  const isDesktopMode = isDesktop();
  // Every test boots a fresh VS Code Web page and a fresh server worker. On
  // loaded CI runners the language client can still be at "Starting Apex-LS-TS
  // Server" (worker boot + initialize handshake, before any workspace scan)
  // 30s after the editor renders, then become ready on a retry. The strict
  // gate is the only thing between the test and a null cross-file definition,
  // so give it headroom well inside the 360s test timeout instead of failing
  // a test that would have passed a few seconds later.
  const defaultTimeout =
    timeout ?? (isDesktopMode ? 45_000 : strict ? 90_000 : 30_000);

  // The strict cross-file gate requires the extension's explicit ready state.
  // The ordinary editor language label also says "Apex", so accepting that
  // label would let a definition request race workspace ingestion.
  // Keep the legacy best-effort check for callers that do not require ingestion.
  try {
    await page.waitForFunction(
      ({ strictReady }) => {
        const statusBar = document.querySelector(
          '[id="workbench.parts.statusbar"]',
        );
        if (!statusBar) return false;

        const statusText = statusBar.textContent || '';
        const languageStatus = document.getElementById('status.languageStatus');
        const languageStatusLabel =
          languageStatus?.getAttribute('aria-label') || '';
        if (strictReady) {
          return (
            statusText.includes('Apex-LS-TS Server Ready') ||
            languageStatusLabel.includes('Apex-LS-TS Server Ready')
          );
        }
        // Look for the Apex LSP status item
        // Ready state: "Apex-LS-TS Server Ready" (with $(check) icon)
        // Loading states: various messages with $(sync~spin) icon
        if (statusText.includes('Apex-LS-TS Server Ready')) {
          return true;
        }
        // Also check for legacy "Apex" status (if older build)
        const apexStatusMatch = statusText.match(
          /Apex(?:-LS-TS)?[\s:]*(.*?)(?=\n|$)/i,
        );
        if (!apexStatusMatch) return false;

        const apexStatus = apexStatusMatch[1].trim();
        // Not ready if it contains loading/scanning/compressing/sending indicators
        return (
          apexStatus === '' ||
          (!apexStatus.toLowerCase().includes('loading') &&
            !apexStatus.toLowerCase().includes('scanning') &&
            !apexStatus.toLowerCase().includes('indexing') &&
            !apexStatus.toLowerCase().includes('compressing') &&
            !apexStatus.toLowerCase().includes('sending') &&
            !apexStatus.toLowerCase().includes('found') &&
            !apexStatus.toLowerCase().includes('created') &&
            !apexStatus.toLowerCase().includes('batches'))
        );
      },
      { strictReady: strict },
      { timeout: defaultTimeout },
    );
  } catch {
    // Capture the actual status-bar state for diagnostics in both modes.
    const statusBarText = await page.evaluate(() => {
      const statusBar = document.querySelector(
        '[id="workbench.parts.statusbar"]',
      );
      const languageStatus = document.getElementById('status.languageStatus');
      const statusText = statusBar?.textContent || 'STATUS BAR NOT FOUND';
      const languageStatusLabel =
        languageStatus?.getAttribute('aria-label') || 'NOT FOUND';
      return `${statusText}; language status: ${languageStatusLabel}`;
    });
    const message = `Workspace ingestion wait timed out after ${defaultTimeout}ms. Status bar: "${statusBarText}"`;
    if (strict) {
      // Cross-file callers must NOT proceed against an incomplete workspace —
      // surface the timeout so the test fails/retries instead of racing.
      throw new Error(message);
    }
    console.warn(`⚠️  ${message}`);
  }
};

/**
 * Run `trigger` and wait for the workspace load it causes to finish.
 *
 * "Ready" in the status bar does NOT mean a workspace load ran: with on-demand
 * loading (the e2e default) the client reports Ready at startup, before any
 * load. A load shows as busy (`apex/requestWorkspaceLoad`, then "Ingesting N
 * files on server..." until the server's `apex/workspaceIngestionComplete`) and
 * then returns to "Apex-LS-TS Server Ready". Nothing marks that afterwards, so
 * this observes the busy -> Ready transition around `trigger` and fails loudly
 * if no load cycle was seen (which would make a "warm" test silently cold).
 *
 * @param page - Playwright page instance
 * @param trigger - Action that starts a load, e.g. a first find-references
 * @param options - `timeout` for the whole cycle (default 45s desktop / 90s web)
 */
export const waitForWorkspaceLoadCycle = async (
  page: Page,
  trigger: () => Promise<void>,
  options: { timeout?: number } = {},
): Promise<void> => {
  const timeout = options.timeout ?? (isDesktop() ? 45_000 : 90_000);
  await waitForWorkspaceIngestion(page, { strict: true });

  await page.evaluate(() => {
    const w = window as unknown as {
      __apexLoadCycle?: { sawBusy: boolean; disconnect: () => void };
    };
    w.__apexLoadCycle?.disconnect();
    const statusBar = document.querySelector(
      '[id="workbench.parts.statusbar"]',
    );
    if (!statusBar) throw new Error('Status bar not found');
    const isReady = (): boolean => {
      const text = statusBar.textContent || '';
      const label =
        document
          .getElementById('status.languageStatus')
          ?.getAttribute('aria-label') || '';
      return (
        text.includes('Apex-LS-TS Server Ready') ||
        label.includes('Apex-LS-TS Server Ready')
      );
    };
    const cycle = {
      sawBusy: false,
      disconnect: () => observer.disconnect(),
    };
    const observer = new MutationObserver(() => {
      if (!isReady()) cycle.sawBusy = true;
    });
    observer.observe(statusBar, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['aria-label'],
    });
    w.__apexLoadCycle = cycle;
  });

  try {
    await trigger();
    await page.waitForFunction(
      () => {
        const cycle = (
          window as unknown as {
            __apexLoadCycle?: { sawBusy: boolean };
          }
        ).__apexLoadCycle;
        const statusBar = document.querySelector(
          '[id="workbench.parts.statusbar"]',
        );
        if (!cycle || !statusBar) return false;
        const label =
          document
            .getElementById('status.languageStatus')
            ?.getAttribute('aria-label') || '';
        const ready =
          (statusBar.textContent || '').includes('Apex-LS-TS Server Ready') ||
          label.includes('Apex-LS-TS Server Ready');
        if (!ready) cycle.sawBusy = true;
        return cycle.sawBusy && ready;
      },
      undefined,
      { timeout },
    );
  } catch (error) {
    const state = await page
      .evaluate(() => ({
        sawBusy:
          (
            window as unknown as {
              __apexLoadCycle?: { sawBusy: boolean };
            }
          ).__apexLoadCycle?.sawBusy ?? false,
        status:
          document.querySelector('[id="workbench.parts.statusbar"]')
            ?.textContent ?? 'STATUS BAR NOT FOUND',
      }))
      .catch(() => ({ sawBusy: false, status: 'unavailable' }));
    throw new Error(
      `No workspace load cycle (busy -> "Apex-LS-TS Server Ready") observed within ${timeout}ms ` +
        `(saw busy: ${state.sawBusy}, status bar: "${state.status}"): ${String(error)}`,
    );
  } finally {
    await page
      .evaluate(() => {
        const w = window as unknown as {
          __apexLoadCycle?: { disconnect: () => void };
        };
        w.__apexLoadCycle?.disconnect();
        delete w.__apexLoadCycle;
      })
      .catch(() => undefined);
  }
};

/**
 * Waits for LSP server to initialize and workspace ingestion to complete.
 * Waits for Monaco editor to be ready, view lines (content) to be visible,
 * and workspace indexing to finish (so cross-file navigation works).
 *
 * @param page - Playwright page instance
 */
export const waitForLSPInitialization = async (page: Page): Promise<void> => {
  const isDesktopMode = isDesktop();
  const selectorTimeout = isDesktopMode ? 60_000 : 30_000;

  await page.waitForSelector(
    SELECTORS.MONACO_EDITOR + ' .monaco-editor-background',
    { timeout: selectorTimeout },
  );

  // Wait for editor content (view lines) to be visible - indicates LSP has processed the file
  const viewLines = page.locator('.monaco-editor .view-lines .view-line');
  await viewLines
    .first()
    .waitFor({ state: 'visible', timeout: selectorTimeout });

  // Wait for workspace ingestion to complete - critical for cross-file navigation
  // Without this, go-to-definition on cross-file references may fail because
  // the target files haven't been indexed yet.
  await waitForWorkspaceIngestion(page);
};

/**
 * Verifies VS Code stability by checking core UI elements.
 *
 * @param page - Playwright page instance
 */
export const verifyVSCodeStability = async (page: Page): Promise<void> => {
  const sidebar = page.locator(SELECTORS.SIDEBAR);
  await sidebar.waitFor({ state: 'visible' });

  const statusbar = page.locator(SELECTORS.STATUSBAR);
  await statusbar.waitFor({ state: 'visible' });
};

/**
 * Verifies that Apex code content is loaded and visible in the editor.
 * Throws an error if content is not loaded or doesn't match expectations.
 *
 * @param page - Playwright page instance
 * @param expectedContent - Optional specific content to look for
 * @throws Error if content is not visible or doesn't match expectations
 */
export const verifyApexFileContentLoaded = async (
  page: Page,
  expectedContent?: string,
): Promise<void> => {
  try {
    // Wait for editor content to load
    const editorContent = page.locator('.monaco-editor .view-lines .view-line');
    await editorContent.first().waitFor({ state: 'visible', timeout: 5_000 });

    // Get the visible text content
    const firstLineText = await editorContent.first().textContent();
    const hasApexKeywords =
      firstLineText &&
      (firstLineText.includes('public') ||
        firstLineText.includes('class') ||
        firstLineText.includes('private') ||
        firstLineText.includes('static'));

    if (expectedContent) {
      const allText = await editorContent.allTextContents();
      const fullText = allText.join(' ');
      const hasExpectedContent = fullText.includes(expectedContent);

      if (hasExpectedContent) {
        return;
      } else {
        throw new Error(
          `Expected content "${expectedContent}" not found in editor`,
        );
      }
    }

    if (hasApexKeywords) {
      return;
    } else {
      throw new Error('Editor content does not contain recognizable Apex code');
    }
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('Expected content') ||
        error.message.includes('Editor content does not contain'))
    ) {
      throw error; // Re-throw our custom errors
    }
    throw new Error(`Could not verify editor content: ${error}`);
  }
};
