/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import {
  CompilerService,
  FullSymbolCollectorListener,
  SymbolTable,
} from '@salesforce/apex-lsp-parser-ast';
import {
  declaresSymbolNamed,
  hasOverlappingRanges,
  scanTypeOccurrences,
} from '../../../src/services/rename/typeOccurrences';

const parse = (content: string, uri = 'file:///t/User.cls'): SymbolTable => {
  const table = new SymbolTable();
  const compiled = new CompilerService().compile(
    content,
    uri,
    new FullSymbolCollectorListener(table),
    { collectReferences: true, resolveReferences: true },
  );
  return compiled.result as SymbolTable;
};

/** The lexer tokens a compile records with `collectTokens` (no second lex). */
const tokensOf = (content: string, uri = 'file:///t/User.cls') =>
  new CompilerService().compile(
    content,
    uri,
    new FullSymbolCollectorListener(new SymbolTable()),
    { collectTokens: true },
  ).tokens ?? null;

/** `line:col` of each range's start, ordered by position, for compact assertions. */
const starts = (
  ranges: Array<{ startLine: number; startColumn: number }>,
): string[] =>
  [...ranges]
    .sort((x, y) => x.startLine - y.startLine || x.startColumn - y.startColumn)
    .map((r) => `${r.startLine}:${r.startColumn}`);

const scan = (src: string, name: string) =>
  scanTypeOccurrences(parse(src), tokensOf(src), name);

describe('scanTypeOccurrences (W-23631144)', () => {
  it('rewrites type-position references: declarations, params, casts, generics, extends', () => {
    const src = [
      'public class Leaf extends Mid {',
      '  Mid a;',
      '  List<Mid> l;',
      '  Object o = (Mid) a;',
      '  Boolean b = a instanceof Mid;',
      '  public Mid m(Mid p) { return new Mid(); }',
      '}',
    ].join('\n');
    const r = scan(src, 'Mid');
    expect(r.unsafe).toEqual([]);
    expect(r.deferredHeads).toEqual([]);
    expect(starts(r.edits)).toEqual([
      '1:26',
      '2:2',
      '3:7',
      '4:14',
      '5:27',
      '6:9',
      '6:15',
      '6:35',
    ]);
  });

  it('classifies an enum qualifier (`Hue.RED`) as the type, not the value', () => {
    const src = [
      'public class HueUser {',
      '  public Boolean isRed(Hue c) {',
      '    return c == Hue.RED;',
      '  }',
      '}',
    ].join('\n');
    const r = scan(src, 'Hue');
    expect(r.unsafe).toEqual([]);
    expect(starts(r.edits)).toEqual(['2:23']);
    // The unresolved head is deferred; the caller rewrites it when safe.
    expect(starts(r.deferredHeads)).toEqual(['3:16']);
  });

  it('never emits overlapping or chain-wide ranges for static access', () => {
    const src = [
      'public class KonstUser {',
      '  Integer a = Konst.CONST;',
      '  Integer b = Konst.NAME.length();',
      '  Object c = Konst.getInstance().run();',
      '}',
    ].join('\n');
    const r = scan(src, 'Konst');
    expect(r.unsafe).toEqual([]);
    const all = [...r.edits, ...r.deferredHeads];
    expect(starts(all)).toEqual(['2:14', '3:14', '4:13']);
    // Every range spans exactly the 5-character name.
    for (const range of all) {
      expect(range.endColumn - range.startColumn).toBe(5);
      expect(range.endLine).toBe(range.startLine);
    }
    expect(hasOverlappingRanges(all)).toBe(false);
  });

  it('leaves a same-named local variable and its usages alone', () => {
    const src = [
      'public class MySvcUser {',
      '  void m() {',
      '    MySvc mySvc = new MySvc();',
      '    mySvc.run();',
      '  }',
      '}',
    ].join('\n');
    const r = scan(src, 'MySvc');
    expect(r.unsafe).toEqual([]);
    expect(starts(r.edits)).toEqual(['3:4', '3:22']);
    expect(r.deferredHeads).toEqual([]);
  });

  it('marks a type-spelled head bound to a case-variant local unsafe (`Foo foo = Foo.make()`)', () => {
    const src = [
      'public class User {',
      '  void m() {',
      '    Foo foo = Foo.make();',
      '    foo.run();',
      '  }',
      '}',
    ].join('\n');
    const r = scan(src, 'Foo');
    expect(r.unsafe.length).toBeGreaterThan(0);
  });

  it('rewrites the head of an inner-type qualification (`Holder.Inner`)', () => {
    const src = [
      'public class HolderUser {',
      '  Holder.Inner x = new Holder.Inner();',
      '}',
    ].join('\n');
    const r = scan(src, 'Holder');
    expect(r.unsafe).toEqual([]);
    expect(starts([...r.edits, ...r.deferredHeads])).toEqual(['2:2', '2:23']);
  });

  it('marks a namespace-qualified use (`myns.Foo`) unsafe', () => {
    const r = scan('public class A {\n  myns.Foo d;\n}', 'Foo');
    expect(r.unsafe.length).toBeGreaterThan(0);
  });

  it('reports a nested type and non-type members named like the type', () => {
    expect(
      scan('public class Outer {\n  public class Foo {}\n}', 'Foo').unsafe,
    ).toContainEqual(expect.stringContaining('nested type named'));
    expect(
      scan('public class A {\n  public Integer foo;\n}', 'Foo')
        .declaresNonTypeMember,
    ).toBe(true);
    const clean = scan('public class A {\n  Foo f;\n}', 'Foo');
    expect(clean.unsafe).toEqual([]);
    expect(clean.declaresNonTypeMember).toBe(false);
  });

  it('treats the type and constructor declarations as edits', () => {
    const r = scan('public class Foo {\n  public Foo() {}\n}', 'Foo');
    expect(r.unsafe).toEqual([]);
    expect(starts(r.edits)).toEqual(['1:13', '2:9']);
    expect(starts(r.declarations ?? [])).toEqual(['1:13', '2:9']);
  });

  it('reports the type identifier and each constructor as declarations', () => {
    const r = scan(
      'public class Foo {\n  public Foo() {}\n  public Foo(Integer i) {}\n  public void m() {}\n}',
      'Foo',
    );
    expect(r.declarations).toHaveLength(3);
    expect(r.declarations?.[0]).toMatchObject({
      startLine: 1,
      startColumn: 13,
    });
  });

  it('has no declarations when the type is not declared here', () => {
    expect(scan('public class Foo {}', 'Nope').declarations).toBeNull();
  });

  it('ignores the name inside strings and comments', () => {
    const src = [
      'public class A {',
      "  String s = 'Foo';",
      '  // Foo',
      '  Foo f;',
      '}',
    ].join('\n');
    const r = scan(src, 'Foo');
    expect(r.unsafe).toEqual([]);
    expect(starts(r.edits)).toEqual(['4:2']);
  });
});

describe('scanTypeOccurrences property types (W-19688623)', () => {
  // The plain property `foo` is deliberately spelled like the type
  // case-insensitively: a type token must not bind to the same-named property.
  // (`foos`, `m` and `r` are not.)
  const consumer = [
    'public class FooUser {',
    '  public Foo foo { get; set; }',
    '  public List<Foo> foos { get; set; }',
    '  public Map<Foo, String> m { get; set; }',
    '  public Map<String, Foo> r { get; set; }',
    '  public FooUser() {',
    '    this.foo = new Foo();',
    '  }',
    '}',
  ].join('\n');

  it('rewrites property, List<> and Map<> key/value types and `new` in a second file', () => {
    const r = scan(consumer, 'Foo');
    expect(r.unsafe).toEqual([]);
    expect(r.deferredHeads).toEqual([]);
    expect(starts(r.edits)).toEqual(['2:9', '3:14', '4:13', '5:21', '7:19']);
  });

  it('rewrites property types in the declaring file itself', () => {
    const src = [
      'public class Foo {',
      '  public Foo foo { get; set; }',
      '  public List<Foo> foos { get; set; }',
      '  public Map<Foo, String> m { get; set; }',
      '  public Map<String, Foo> r { get; set; }',
      '  public Foo() {',
      '    this.foo = new Foo();',
      '  }',
      '}',
    ].join('\n');
    const r = scan(src, 'Foo');
    expect(r.unsafe).toEqual([]);
    expect(r.declaresTopLevelType).toBe(true);
    expect(starts(r.edits)).toEqual([
      '1:13',
      '2:9',
      '3:14',
      '4:13',
      '5:21',
      '6:9',
      '7:19',
    ]);
  });

  it.each([
    ['a plain property', 'public Foo foo { get; set; }', '2:9'],
    ['a List<> property', 'public List<Foo> foos { get; set; }', '2:14'],
    ['a Map<> key property', 'public Map<Foo, String> m { get; set; }', '2:13'],
    [
      'a Map<> value property',
      'public Map<String, Foo> r { get; set; }',
      '2:21',
    ],
  ])('rewrites the type of %s alone', (_label, member, expected) => {
    const r = scan(`public class FooUser {\n  ${member}\n}`, 'Foo');
    expect(r.unsafe).toEqual([]);
    expect(starts(r.edits)).toEqual([expected]);
  });
});

describe('scanTypeOccurrences case-insensitivity (W-19688623)', () => {
  it('rewrites a type token spelled in a different case than the type', () => {
    const src = [
      'public class FooUser {',
      '  public foo x { get; set; }',
      '  public List<FOO> xs { get; set; }',
      '}',
    ].join('\n');
    const r = scan(src, 'Foo');
    expect(r.unsafe).toEqual([]);
    expect(starts(r.edits)).toEqual(['2:9', '3:14']);
  });

  it('does not flag a differently-cased head bound to a variable as ambiguous', () => {
    // `FOO` is not spelled like the type `Foo`, so the `token.text === typeName`
    // guard keeps it out of the "type or same-named variable" unsafe path even
    // though it binds to the differently spelled local `foo`.
    const src = [
      'public class User {',
      '  void m() {',
      '    Foo foo = null;',
      '    FOO.run();',
      '  }',
      '}',
    ].join('\n');
    const r = scan(src, 'Foo');
    expect(r.unsafe).toEqual([]);
    expect(starts(r.edits)).toEqual(['3:4']);
  });

  it('excludes a chain head bound to the same-named property `foo`', () => {
    const src = [
      'public class FooUser {',
      '  public Foo foo { get; set; }',
      '  public void m() { foo.bar(); }',
      '}',
    ].join('\n');
    const r = scan(src, 'Foo');
    expect(starts(r.edits)).toEqual(['2:9']);
    expect(starts(r.deferredHeads)).toEqual([]);
    expect(r.unsafe).toEqual([]);
  });
});

describe('declaresSymbolNamed', () => {
  it('finds nested types, members and locals case-insensitively', () => {
    const t = parse(
      'public class A {\n  public class Inner {}\n  Integer val;\n  void m() { Integer loc; }\n}',
    );
    expect(declaresSymbolNamed(t, 'inner')).toBe(true);
    expect(declaresSymbolNamed(t, 'VAL')).toBe(true);
    expect(declaresSymbolNamed(t, 'loc')).toBe(true);
    expect(declaresSymbolNamed(t, 'nope')).toBe(false);
  });
});

describe('hasOverlappingRanges', () => {
  it('detects overlap and accepts touching ranges', () => {
    const r = (c0: number, c1: number) => ({
      startLine: 1,
      startColumn: c0,
      endLine: 1,
      endColumn: c1,
    });
    expect(hasOverlappingRanges([r(0, 5), r(3, 8)])).toBe(true);
    expect(hasOverlappingRanges([r(0, 5), r(5, 8)])).toBe(false);
  });
});

describe('scanTypeOccurrences.declaresTopLevelType', () => {
  it('is true only for a top-level type of that name', () => {
    const src =
      'public class Foo {\n  public class Inner {}\n  Integer val;\n}';
    expect(scan(src, 'foo').declaresTopLevelType).toBe(true);
    expect(scan(src, 'Inner').declaresTopLevelType).toBe(false);
    expect(scan(src, 'val').declaresTopLevelType).toBe(false);
    expect(scan('public enum Hue { RED }', 'HUE').declaresTopLevelType).toBe(
      true,
    );
  });
});

describe('scanTypeOccurrences constructor calls with SObjectType args (W-8029848)', () => {
  const declaring = [
    'public class Foo {',
    '  public Foo(SObjectType sobType) {}',
    '  public void Blah() {}',
    '}',
  ].join('\n');

  it('rewrites the class name and constructor name in the declaring file', () => {
    const r = scan(declaring, 'Foo');
    expect(r.unsafe).toEqual([]);
    expect(r.deferredHeads).toEqual([]);
    expect(starts(r.edits)).toEqual(['1:13', '2:9']);
  });

  it.each([
    'Account.sObjectType',
    'Account.SObjectType',
    'Schema.SObjectType.Account',
    'Schema.Account.SObjectType',
    '',
    'null',
    'Account.sObjectType.getDescribe()',
  ])('rewrites both `Foo` tokens for `Foo f = new Foo(%s)`', (arg) => {
    const src = [
      'public class Consumer {',
      '  public void run() {',
      `    Foo f = new Foo(${arg});`,
      '    f.Blah();',
      '  }',
      '}',
    ].join('\n');
    const r = scan(src, 'Foo');
    expect(r.unsafe).toEqual([]);
    expect(r.deferredHeads).toEqual([]);
    expect(starts(r.edits)).toEqual(['3:4', '3:16']);
  });

  it("rewrites only `new Foo` in the reporter's `Bar f = new Foo(Account.sObjectType)`", () => {
    const src = [
      'public class Consumer {',
      '  public void run() {',
      '    Bar f = new Foo(Account.sObjectType);',
      '    f.Blah();',
      '  }',
      '}',
    ].join('\n');
    const r = scan(src, 'Foo');
    expect(r.unsafe).toEqual([]);
    expect(r.deferredHeads).toEqual([]);
    expect(starts(r.edits)).toEqual(['3:16']);
  });
});

describe('scanTypeOccurrences nested types (W-25227671)', () => {
  // The salesforcedx-vscode#6555 repro: inner `Foo` used by sibling inner `Baz`.
  const demo = [
    'public class RenameBugDemo {',
    '  public class Foo {',
    '    public Foo() {}',
    '  }',
    '  public class Baz {',
    '    public Foo foo { get; set; }',
    '    public List<Foo> foos { get; set; }',
    '    public Map<Foo, String> k { get; set; }',
    '    public Map<String, Foo> byName { get; set; }',
    '    void m() {',
    '      Foo x = new Foo();',
    '      RenameBugDemo.Foo y = new RenameBugDemo.Foo();',
    '      Object o = (Foo) x;',
    '      this.foo = x;',
    '    }',
    '  }',
    '}',
  ].join('\n');
  const inDeclaring = { outerName: 'RenameBugDemo', isDeclaringFile: true };
  const elsewhere = { outerName: 'RenameBugDemo', isDeclaringFile: false };
  const nestedScan = (
    src: string,
    target: { outerName: string; isDeclaringFile: boolean },
  ) => scanTypeOccurrences(parse(src), tokensOf(src), 'Foo', target);

  it('rewrites the declaration, constructor and every sibling-class use in the declaring file', () => {
    const r = nestedScan(demo, inDeclaring);
    expect(r.unsafe).toEqual([]);
    expect(r.deferredHeads).toEqual([]);
    expect(starts(r.declarations ?? [])).toEqual(['2:15', '3:11']);
    expect(starts(r.edits)).toEqual([
      '2:15',
      '3:11',
      '6:11',
      '7:16',
      '8:15',
      '9:23',
      '11:6',
      '11:18',
      '12:20',
      '12:46',
      '13:18',
    ]);
    // `RenameBugDemo.Foo y` is a pure type position: a certain edit, not a
    // deferred qualified head (W-25371142).
    expect(starts(r.qualifiedHeads)).toEqual([]);
    expect(r.outerMayHaveMember).toBe(false);
    expect(r.declaresNestedType).toBe(true);
    expect(r.declaresTopLevelType).toBe(false);
  });

  it('never rewrites the same-spelled property `foo`', () => {
    const r = nestedScan(demo, inDeclaring);
    const all = starts([...r.edits, ...r.qualifiedHeads]);
    expect(all).not.toContain('6:15');
    expect(all).not.toContain('14:11');
  });

  it('reports an outer member spelled like the type (`Outer.foo` could be it)', () => {
    const src = [
      'public class RenameBugDemo {',
      '  public static Integer foo;',
      '  public class Foo {}',
      '}',
    ].join('\n');
    expect(nestedScan(src, inDeclaring).outerMayHaveMember).toBe(true);
    expect(
      nestedScan(
        'public class RenameBugDemo extends Base {\n  public class Foo {}\n}',
        inDeclaring,
      ).outerMayHaveMember,
    ).toBe(true);
  });

  it.each([
    [
      'an inner type of an inner type',
      'RenameBugDemo',
      'public class RenameBugDemo {\n  public class Foo {}\n  public class Qux { public class Foo {} }\n}',
    ],
    [
      'an inner type named like its outer type',
      'Foo',
      'public class Foo {\n  public class Foo {}\n}',
    ],
  ])('marks %s ambiguous', (_label, outerName, src) => {
    const r = nestedScan(src, { outerName, isDeclaringFile: true });
    expect(r.unsafe).toContainEqual(
      expect.stringContaining('more than one type named'),
    );
  });

  it('has no declarations when the type is not nested in the named outer', () => {
    expect(
      nestedScan('public class Other {\n  public class Foo {}\n}', inDeclaring)
        .declarations,
    ).toBeNull();
  });

  it('rewrites `Outer.Foo` in another file and leaves an unqualified `Foo` alone', () => {
    const src = [
      'public class Other {',
      '  RenameBugDemo.Foo a = new RenameBugDemo.Foo();',
      '  Foo b;',
      '}',
    ].join('\n');
    const r = nestedScan(src, elsewhere);
    expect(r.unsafe).toEqual([]);
    expect(r.declarations).toBeNull();
    // Both are type positions (`Outer.Foo a`, `new Outer.Foo()`): certain edits.
    expect(starts(r.edits)).toEqual(['2:16', '2:42']);
    expect(starts(r.qualifiedHeads)).toEqual([]);
  });

  it('rewrites qualified generic arguments (`List<Outer.Foo>`) in another file', () => {
    // Qualified generic arguments carry per-segment chain nodes, so each `Foo`
    // token is provably the inner type.
    const src = [
      'public class Other {',
      '  List<RenameBugDemo.Foo> a;',
      '  Map<String, RenameBugDemo.Foo> b;',
      '  List<List<RenameBugDemo.Foo>> c;',
      '  Object d = new List<RenameBugDemo.Foo>();',
      '}',
    ].join('\n');
    const r = nestedScan(src, elsewhere);
    expect(r.unsafe).toEqual([]);
    expect(starts(r.edits)).toEqual(['2:21', '3:28', '4:26', '5:36']);
  });

  it('still marks a generic argument qualified by another outer type unsafe', () => {
    const r = nestedScan(
      'public class Other {\n  List<Another.Foo> l;\n}',
      elsewhere,
    );
    expect(r.unsafe).toContainEqual(expect.stringContaining('qualified'));
  });

  it('rewrites a qualified generic argument in the declaring file', () => {
    const src = [
      'public class RenameBugDemo {',
      '  public class Foo {}',
      '  List<RenameBugDemo.Foo> l;',
      '}',
    ].join('\n');
    const r = nestedScan(src, inDeclaring);
    expect(r.unsafe).toEqual([]);
    expect(starts(r.edits)).toContain('3:21');
  });

  it('marks an unqualified use in an inheriting file unsafe', () => {
    const r = nestedScan(
      'public class Child extends RenameBugDemo {\n  Foo b;\n}',
      elsewhere,
    );
    expect(r.unsafe).toContainEqual(
      expect.stringContaining('reached through inheritance'),
    );
  });

  it("leaves another file's own nested `Foo` and its uses alone", () => {
    const r = nestedScan(
      'public class Other extends Base {\n  public class Foo {}\n  Foo b;\n}',
      elsewhere,
    );
    expect(r.unsafe).toEqual([]);
    expect(r.edits).toEqual([]);
    expect(r.declaresNestedType).toBe(true);
  });

  it('marks a use qualified by a different type unsafe', () => {
    const r = nestedScan(
      'public class Other {\n  Another.Foo x;\n}',
      elsewhere,
    );
    expect(r.unsafe).toContainEqual(expect.stringContaining('qualified'));
  });

  it('does not treat a qualifier bound to a same-named variable as the outer type', () => {
    const src = [
      'public class Other {',
      '  void m(Object renameBugDemo) {',
      '    Object o = renameBugDemo.Foo;',
      '  }',
      '}',
    ].join('\n');
    const r = nestedScan(src, elsewhere);
    expect(r.edits).toEqual([]);
    expect(r.qualifiedHeads).toEqual([]);
  });

  it('reports a duplicate top-level outer type in another file', () => {
    expect(
      nestedScan('public class RenameBugDemo {}', elsewhere)
        .declaresTopLevelOuter,
    ).toBe(true);
    expect(
      nestedScan('public class Other {}', elsewhere).declaresTopLevelOuter,
    ).toBe(false);
  });
});

describe('scanTypeOccurrences qualified type positions (W-25371142 gap #3)', () => {
  // `Outer` extends something, so `outerMayHaveMember` is true: before the fix
  // every qualified type position was a deferred "head" and the rename declined.
  const target = { outerName: 'Outer', isDeclaringFile: false };
  const scanNested = (src: string) =>
    scanTypeOccurrences(parse(src), tokensOf(src), 'Inner', target);

  it('rewrites `Inner` in every pure type position as a certain edit, not a deferred head', () => {
    const src = [
      'public class User {',
      '  Outer.Inner fld;', //                              2
      '  Outer.Inner m(Outer.Inner p) {', //                3
      '    Object o = (Outer.Inner) p;', //                 4
      '    Boolean b = o instanceof Outer.Inner;', //       5
      '    Object c = Outer.Inner.class;', //               6
      '    for (Outer.Inner x : new List<Integer>()) {}', //7
      '    return null;', //
      '  }',
      '}',
    ].join('\n');
    const r = scanNested(src);
    expect(r.unsafe).toEqual([]);
    expect(starts(r.edits)).toEqual([
      '2:8',
      '3:8',
      '3:22',
      '4:22',
      '5:35',
      '6:21',
      '7:15',
    ]);
    expect(r.qualifiedHeads).toEqual([]);
  });

  it('rewrites the `Outer` head of a type position when renaming the top-level type', () => {
    const src = [
      'public class User {',
      '  Outer.Inner fld;',
      '  Outer.Inner m(Outer.Inner p) { return p; }',
      '}',
    ].join('\n');
    const r = scanTypeOccurrences(parse(src), tokensOf(src), 'Outer');
    expect(r.unsafe).toEqual([]);
    expect(r.deferredHeads).toEqual([]);
    expect(starts(r.edits)).toEqual(['2:2', '3:2', '3:16']);
  });
});

describe('scanTypeOccurrences constructor and catch qualifiers (PR #915 review C3)', () => {
  const topLevel = (src: string) =>
    scanTypeOccurrences(parse(src), tokensOf(src), 'Outer');
  const nested = (src: string) =>
    scanTypeOccurrences(parse(src), tokensOf(src), 'Inner', {
      outerName: 'Outer',
      isDeclaringFile: false,
    });

  it('treats the `Outer` qualifier of `new Outer.Inner()` as a certain edit', () => {
    const src = 'public class U {\n  Object o = new Outer.Inner();\n}';
    const r = topLevel(src);
    expect(r.unsafe).toEqual([]);
    expect(r.deferredHeads).toEqual([]);
    expect(starts(r.edits)).toEqual(['2:17']);
  });

  it('treats the `Outer` qualifier of `catch (Outer.MyEx e)` as a certain edit', () => {
    const src =
      'public class U {\n  void m() {\n    try {} catch (Outer.MyEx e) {}\n  }\n}';
    const r = topLevel(src);
    expect(r.unsafe).toEqual([]);
    expect(r.deferredHeads).toEqual([]);
    expect(starts(r.edits)).toEqual(['3:18']);
  });

  it('keeps `new Outer.Inner()` an edit for a nested rename of `Inner`', () => {
    const r = nested('public class U {\n  Object o = new Outer.Inner();\n}');
    expect(r.unsafe).toEqual([]);
    expect(starts(r.edits)).toEqual(['2:23']);
  });

  // Soundness boundary: in an EXPRESSION chain the head may be a variable or an
  // inherited field, so it must stay a deferred head (never a certain edit).
  it.each([
    'Object o = Outer.Inner.go();',
    'Object o = Outer.CONSTANT;',
    'Object o = Outer.Color.RED;',
  ])('keeps the `Outer` head of `%s` deferred', (stmt) => {
    const r = topLevel(`public class U {\n  void m() {\n    ${stmt}\n  }\n}`);
    expect(r.edits).toEqual([]);
    expect(starts(r.deferredHeads)).toEqual(['3:15']);
  });
});
