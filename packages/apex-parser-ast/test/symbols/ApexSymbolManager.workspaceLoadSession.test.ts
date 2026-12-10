/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { ApexSymbolManager } from '../../src/symbols/ApexSymbolManager';

/**
 * Overlapping workspace load sessions (W-23631139): the client pushes one-file
 * ingests after a rename / create / close, which may start while the initial
 * workspace load session is still open. The short session must neither end
 * the outer one nor drop its deferred resolutions.
 */
describe('ApexSymbolManager workspace load sessions', () => {
  let symbolManager: ApexSymbolManager;

  beforeEach(() => {
    symbolManager = new ApexSymbolManager();
  });

  afterEach(() => {
    symbolManager.clear();
  });

  const deferred = (manager: ApexSymbolManager): Set<string> =>
    (manager as unknown as { deferredResolutions: Set<string> })
      .deferredResolutions;

  it('stays active until the last overlapping session ends', async () => {
    symbolManager.beginWorkspaceLoadSession('initial-load');
    deferred(symbolManager).add('file:///ws/A.cls');

    symbolManager.beginWorkspaceLoadSession('one-file-push');
    // The nested begin keeps the outer session's deferrals.
    expect(deferred(symbolManager).has('file:///ws/A.cls')).toBe(true);

    await expect(
      symbolManager.endWorkspaceLoadSession('one-file-push'),
    ).resolves.toBe(0);
    expect(symbolManager.isWorkspaceLoadSessionActive()).toBe(true);
    expect(deferred(symbolManager).has('file:///ws/A.cls')).toBe(true);

    await symbolManager.endWorkspaceLoadSession('initial-load');
    expect(symbolManager.isWorkspaceLoadSessionActive()).toBe(false);
    expect(deferred(symbolManager).size).toBe(0);
  });

  it('ignores an end for a session that is not active', async () => {
    symbolManager.beginWorkspaceLoadSession('initial-load');
    await expect(
      symbolManager.endWorkspaceLoadSession('unknown'),
    ).resolves.toBe(0);
    expect(symbolManager.isWorkspaceLoadSessionActive()).toBe(true);
    await symbolManager.endWorkspaceLoadSession('initial-load');
    expect(symbolManager.isWorkspaceLoadSessionActive()).toBe(false);
  });

  it('a fresh session after all ended starts with no deferrals', () => {
    symbolManager.beginWorkspaceLoadSession('first');
    deferred(symbolManager).add('file:///ws/A.cls');
    void symbolManager.endWorkspaceLoadSession('first');
    deferred(symbolManager).add('file:///ws/Stale.cls');
    symbolManager.beginWorkspaceLoadSession('second');
    expect(deferred(symbolManager).size).toBe(0);
  });
});
