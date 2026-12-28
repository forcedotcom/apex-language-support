/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { CompilerService } from '../../src/parser/compilerService';
import { VisibilitySymbolListener } from '../../src/parser/listeners/VisibilitySymbolListener';
import { SymbolTable } from '../../src/types/symbol';

/**
 * `collectBodyOccurrences` is the A/B seam for the references-only body pass
 * that Visibility-level compiles run: off reproduces the pre-pass table, on
 * (the default) adds the method-body call sites.
 */
const SOURCE = `public class Caller {
  public void run(Account acc) {
    Account local = new Account();
    local.save();
    acc.save();
    Target.compute(1);
  }
}`;

const compile = (collectBodyOccurrences?: boolean) => {
  const result = new CompilerService().compile(
    SOURCE,
    'file:///Caller.cls',
    new VisibilitySymbolListener('public-api', new SymbolTable()),
    {
      collectReferences: true,
      resolveReferences: true,
      ...(collectBodyOccurrences === undefined
        ? {}
        : { collectBodyOccurrences }),
    },
  );
  return { table: result.result as SymbolTable, errors: result.errors };
};

const names = (table: SymbolTable): string[] =>
  table.getOccurrenceReferences().map((r) => r.name);

describe('CompilationOptions.collectBodyOccurrences', () => {
  it('defaults to running the body pass', () => {
    expect(names(compile().table)).toEqual(names(compile(true).table));
    expect(names(compile().table)).toEqual(
      expect.arrayContaining(['Target', 'compute', 'save']),
    );
  });

  it('skips method-body call sites when false', () => {
    const off = names(compile(false).table);
    expect(off).not.toContain('compute');
    expect(off).not.toContain('save');
    expect(names(compile(true).table).length).toBeGreaterThan(off.length);
    expect(off).toEqual([]);
  });

  it('leaves symbols and errors identical either way', () => {
    const on = compile(true);
    const off = compile(false);
    const shape = (t: SymbolTable) =>
      t.getAllSymbols().map((s) => `${s.kind}:${s.name}`);
    expect(shape(off.table)).toEqual(shape(on.table));
    expect(off.errors.length).toBe(on.errors.length);
  });
});
