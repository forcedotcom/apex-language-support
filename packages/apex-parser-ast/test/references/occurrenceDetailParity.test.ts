/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { CompilerService } from '../../src/parser/compilerService';
import { FullSymbolCollectorListener } from '../../src/parser/listeners/FullSymbolCollectorListener';
import { VisibilitySymbolListener } from '../../src/parser/listeners/VisibilitySymbolListener';
import { SymbolTable } from '../../src/types/symbol';
import { findOccurrencesInFile } from '../../src/symbols/ops/findOccurrencesInFile';

/**
 * Parity gate: the data owner holds public-api tables (compiled with
 * collectReferences), while the cursor file is scanned from a full-detail
 * table. Find-references serves workspace files from the former, so both
 * detail levels must yield identical occurrences.
 */

const compile = (
  code: string,
  uri: string,
  detail: 'public-api' | 'full',
): SymbolTable => {
  const table = new SymbolTable();
  const listener =
    detail === 'full'
      ? new FullSymbolCollectorListener(table)
      : new VisibilitySymbolListener('public-api', table);
  const compilation = new CompilerService().compile(code, uri, listener, {
    collectReferences: true,
    resolveReferences: true,
  });
  // Use the compilation result, as CompilationWorkerHandler does.
  return compilation.result instanceof SymbolTable ? compilation.result : table;
};

// Occurrences are compared by identifier range. The reference context label of
// a de-duplicated token depends on collector ordering (e.g. a generic argument
// is TYPE_DECLARATION at one detail level and GENERIC_PARAMETER_TYPE at the
// other); the occurrence itself is the same token either way.
const ranges = (
  table: SymbolTable,
  uri: string,
  target: { name: string; kind: string },
): string[] =>
  findOccurrencesInFile(table, uri, target)
    .map(
      (m) =>
        `${m.identifierRange.startLine}:${m.identifierRange.startColumn}-` +
        `${m.identifierRange.endLine}:${m.identifierRange.endColumn}`,
    )
    .sort();

const FIXTURE = `public class Caller {
  private Integer count;
  public Integer total { get; set; }

  public void run() {
    Target.compute();
    helper();
  }

  private void helper() {
    Target.compute();
    Target t = new Target();
    t.doIt();
    List<Target> xs = new List<Target>();
    for (Target x : xs) {
      x.doIt();
    }
    Target.COMPUTE();
    this.count = 1;
    count = count + 1;
    this.total = 2;
    total = total + 1;
    Shape s = new Shape();
    Mode m = Mode.ON;
    Map<String, Target> byName = new Map<String, Target>();
  }

  public class Shape implements Drawable {}
  public enum Mode { ON, OFF }
}`;

const TARGETS: Array<{ name: string; kind: string }> = [
  { name: 'compute', kind: 'method' },
  { name: 'doIt', kind: 'method' },
  { name: 'Target', kind: 'constructor' },
  { name: 'Target', kind: 'class' },
  { name: 'Drawable', kind: 'interface' },
  { name: 'Mode', kind: 'enum' },
  { name: 'count', kind: 'field' },
  { name: 'total', kind: 'property' },
];

describe('findOccurrencesInFile detail-level parity', () => {
  const uri = 'file:///t/Caller.cls';
  const full = compile(FIXTURE, uri, 'full');
  const pub = compile(FIXTURE, uri, 'public-api');

  it.each(TARGETS)(
    'public-api and full tables agree for $kind $name',
    (target) => {
      expect(ranges(pub, uri, target)).toEqual(ranges(full, uri, target));
    },
  );

  it('finds private-method-body calls from a public-api table', () => {
    expect(ranges(pub, uri, { name: 'compute', kind: 'method' }).length).toBe(
      3,
    );
  });

  it('finds unqualified and this. private field access from a public-api table', () => {
    expect(
      ranges(pub, uri, { name: 'count', kind: 'field' }).length,
    ).toBeGreaterThanOrEqual(3);
  });
});
