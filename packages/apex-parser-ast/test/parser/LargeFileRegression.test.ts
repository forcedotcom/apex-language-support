/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { readFileSync } from 'node:fs';

import { CompilerService } from '../../src/parser/compilerService';
import { FullSymbolCollectorListener } from '../../src/parser/listeners/FullSymbolCollectorListener';
import { VisibilitySymbolListener } from '../../src/parser/listeners/VisibilitySymbolListener';
import { SymbolTable } from '../../src/types/symbol';
import { ReferenceContext } from '../../src/types/symbolReference';

const fixture = (name: string): string =>
  readFileSync(
    new URL(`../fixtures/performance/large-files/${name}`, import.meta.url),
    'utf8',
  );

/**
 * Distinct same-file reference bindings as
 * `line:column name [context] -> target`, with the fixture's file prefix
 * stripped. Any resolver change that rebinds, drops, or adds a binding changes
 * this list.
 */
const resolvedReferenceIdentities = (
  symbolTable: SymbolTable,
  fileUri: string,
): string[] => {
  const prefix = `file://${fileUri}#`;
  const identities = new Set<string>();
  for (const reference of symbolTable.getAllReferences()) {
    if (!reference.resolvedSymbolId) continue;
    const { startLine, startColumn } = reference.location.identifierRange;
    const target = decodeURIComponent(reference.resolvedSymbolId)
      .split(prefix)
      .join('');
    identities.add(
      `${startLine}:${startColumn} ${reference.name} ` +
        `[${ReferenceContext[reference.context]}] -> ${target}`,
    );
  }
  return [...identities].sort((a, b) =>
    a.localeCompare(b, 'en', { numeric: true }),
  );
};

describe('Large-file regressions', () => {
  it('binds every same-file reference in the small fixture to the same target', () => {
    const source = fixture('SmallService.cls');
    const symbolTable = new SymbolTable();
    const result = new CompilerService().compile(
      source,
      'SmallService.cls',
      new FullSymbolCollectorListener(symbolTable),
      {
        includeComments: false,
        collectReferences: true,
        resolveReferences: true,
      },
    );

    expect(result.errors).toEqual([]);
    expect(
      resolvedReferenceIdentities(symbolTable, 'SmallService.cls'),
    ).toMatchSnapshot();
  });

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

    // Exact bindings are pinned by the small-fixture snapshot; this is a cheap
    // sanity check that the 10k-LOC compile still collects and resolves.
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
