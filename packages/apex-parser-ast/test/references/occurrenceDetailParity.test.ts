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
  collectBodyOccurrences?: boolean,
): SymbolTable => {
  const table = new SymbolTable();
  const listener =
    detail === 'full'
      ? new FullSymbolCollectorListener(table)
      : new VisibilitySymbolListener('public-api', table);
  const compilation = new CompilerService().compile(code, uri, listener, {
    collectReferences: true,
    resolveReferences: true,
    ...(collectBodyOccurrences === undefined ? {} : { collectBodyOccurrences }),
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

/**
 * Body shapes the single fixture above does not reach. Every fixture must
 * agree across detail levels, leave declaration-level output untouched by the
 * body pass, and give the same occurrences when a public-api table is
 * enriched in place (the production full path) as a fresh full compile.
 */
const FIXTURES: Array<{
  name: string;
  source: string;
  targets: Array<{ name: string; kind: string }>;
  /**
   * Targets where a full-detail table also reports a precise chain-node token
   * that a public-api table reports only through its whole-qualifier
   * reference (`Target` inside `Target.Inner.compute()`: full adds 4:4-4:10 to
   * the shared 4:4-4:16). Public-api must still be a subset on the same lines.
   */
  fullMayAddChainTokens?: string[];
}> = [
  {
    name: 'field initializer, static block, accessors, constructor',
    source: `public class Shapes {
  private Integer a = Target.compute();
  private static Integer b;
  static { b = Target.compute(); }
  public Integer p {
    get { return Target.compute(); }
    set { Target.compute(); }
  }
  public Shapes() { Target.compute(); a = 1; p = 2; }
}`,
    targets: [
      { name: 'compute', kind: 'method' },
      { name: 'Target', kind: 'class' },
      { name: 'a', kind: 'field' },
      { name: 'b', kind: 'field' },
      { name: 'p', kind: 'property' },
    ],
  },
  {
    name: 'inner-class methods',
    source: `public class Outer {
  public class Inner {
    public void m() { Target.compute(); Helper.run(); }
  }
  public void n() { Target.compute(); }
}`,
    targets: [
      { name: 'compute', kind: 'method' },
      { name: 'run', kind: 'method' },
      { name: 'Helper', kind: 'class' },
    ],
  },
  {
    name: 'qualified, namespaced and chained calls',
    source: `public class Calls {
  public void m() {
    ns.Target.compute();
    Target.Inner.compute();
    Target.get().doIt();
    Target t = Target.get();
    t.doIt();
  }
}`,
    targets: [
      { name: 'compute', kind: 'method' },
      { name: 'get', kind: 'method' },
      { name: 'doIt', kind: 'method' },
      { name: 'Target', kind: 'class' },
    ],
    fullMayAddChainTokens: ['Target'],
  },
];

const shape = (table: SymbolTable): string[] =>
  table.getAllSymbols().map((s) => `${s.kind}:${s.name}`);
const refKeys = (table: SymbolTable): string[] =>
  table
    .getAllReferences()
    .map((r) => {
      const x = r.location.identifierRange;
      return `${r.name}|${r.context}|${x.startLine}:${x.startColumn}-${x.endLine}:${x.endColumn}`;
    })
    .sort();

describe.each(FIXTURES)('detail-level parity: $name', (fixture) => {
  const uri = 'file:///t/Shapes.cls';
  const full = compile(fixture.source, uri, 'full');
  const pub = compile(fixture.source, uri, 'public-api');
  const pubNoBody = compile(fixture.source, uri, 'public-api', false);

  it.each(fixture.targets)(
    'public-api and full agree for $kind $name',
    (target) => {
      const fromPublicApi = ranges(pub, uri, target);
      const fromFull = ranges(full, uri, target);
      if (fixture.fullMayAddChainTokens?.includes(target.name)) {
        expect(fromFull).toEqual(expect.arrayContaining(fromPublicApi));
        const line = (r: string) => r.split(':')[0];
        expect(new Set(fromFull.map(line))).toEqual(
          new Set(fromPublicApi.map(line)),
        );
      } else {
        expect(fromPublicApi).toEqual(fromFull);
      }
    },
  );

  it('finds at least one occurrence per target', () => {
    for (const target of fixture.targets) {
      if (target.name === 'Target' && target.kind === 'class') continue;
      expect(ranges(pub, uri, target).length).toBeGreaterThan(0);
    }
  });

  it('leaves symbols, errors and main references unchanged by the body pass', () => {
    expect(shape(pub)).toEqual(shape(pubNoBody));
    expect(refKeys(pub)).toEqual(refKeys(pubNoBody));
    const errors = (collectBodyOccurrences: boolean) =>
      new CompilerService().compile(
        fixture.source,
        uri,
        new VisibilitySymbolListener('public-api', new SymbolTable()),
        {
          collectReferences: true,
          resolveReferences: true,
          collectBodyOccurrences,
        },
      ).errors.length;
    expect(errors(true)).toBe(errors(false));
  });

  it('matches a fresh full compile after enriching the public-api table in place', () => {
    const enriched = new CompilerService().compileLayered(
      fixture.source,
      uri,
      ['protected', 'private', 'full'],
      compile(fixture.source, uri, 'public-api'),
      { collectReferences: true, resolveReferences: true },
    ).result as SymbolTable;
    for (const target of fixture.targets) {
      expect(ranges(enriched, uri, target)).toEqual(ranges(full, uri, target));
    }
  });
});
