/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { SymbolTable } from '../../src/types/symbol';
import { ApexSymbolProcessingManager } from '../../src/symbols/ApexSymbolProcessingManager';

describe('ApexSymbolProcessingManager', () => {
  afterEach(() => {
    ApexSymbolProcessingManager.reset();
  });

  it('awaits symbol-table registration before completing synchronous fallback', async () => {
    const manager = ApexSymbolProcessingManager.getInstance();
    const symbolManager = manager.getSymbolManager();
    const addSymbolTableAsync = vi
      .spyOn(symbolManager, 'addSymbolTableAsync')
      .mockResolvedValue();
    const symbolTable = new SymbolTable();

    await expect(
      manager.processSymbolTable(symbolTable, 'file:///test/Test.cls'),
    ).resolves.toBe('sync_fallback');

    expect(addSymbolTableAsync).toHaveBeenCalledWith(
      symbolTable,
      'file:///test/Test.cls',
      undefined,
    );
  });
});
