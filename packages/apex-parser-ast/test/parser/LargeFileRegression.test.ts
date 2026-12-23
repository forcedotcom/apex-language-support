/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { readFileSync } from 'node:fs';

import { CompilerService } from '../../src/parser/compilerService';
import { VisibilitySymbolListener } from '../../src/parser/listeners/VisibilitySymbolListener';
import { SymbolTable } from '../../src/types/symbol';

const fixture = (name: string): string =>
  readFileSync(
    new URL(`../fixtures/performance/large-files/${name}`, import.meta.url),
    'utf8',
  );

describe('Large-file regressions', () => {
  it('collects and resolves the clean 10k-LOC fixture', () => {
    const source = fixture('HugeService.cls');
    const symbolTable = new SymbolTable();
    const result = new CompilerService().compile(
      source,
      'HugeService.cls',
      new VisibilitySymbolListener('public-api', symbolTable),
      {
        includeComments: false,
        collectReferences: true,
        resolveReferences: true,
      },
    );

    expect(result.errors).toEqual([]);
    expect(symbolTable.getAllReferences().length).toBeGreaterThan(17_000);
    expect(
      symbolTable
        .getAllReferences()
        .filter((reference) => reference.resolvedSymbolId).length,
    ).toBeGreaterThan(600);
  });

  it('reports syntax diagnostics for the broken 10k-LOC fixture', () => {
    const source = fixture('BrokenHugeService.cls');
    const result = new CompilerService().compile(
      source,
      'BrokenHugeService.cls',
      new VisibilitySymbolListener('public-api', new SymbolTable()),
      { includeComments: false },
    );

    expect(result.errors.some((error) => error.type === 'syntax')).toBe(true);
  });
});
