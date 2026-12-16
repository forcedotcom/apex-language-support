/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import {
  declaringFileForCursorSymbol,
  resolveCursorSymbolAndReference,
  targetSymbolForCursor,
  type SymbolManagerHost,
} from '../../../src/services/cursor/cursorResolution';
import { recompileCursorFileAtFullDetail } from '../../../src/services/cursor/crossFileResolution';
import { resolveMethodRename } from '../../../src/services/rename/methodRename';
import {
  makePort,
  makeRealHost,
  positionOf,
} from '../rename/renameTestHarness';

type Files = ReadonlyArray<readonly [string, string]>;

const load = async (files: Files): Promise<SymbolManagerHost> => {
  const svc = makeRealHost();
  for (const [u, c] of files) {
    await recompileCursorFileAtFullDetail(svc, u, c, {
      resolveCrossFileReferences: false,
    });
  }
  return svc;
};

const paramCount = (symbol: unknown): number =>
  (symbol as { parameters?: unknown[] } | null)?.parameters?.length ?? 0;

const resolveAt = async (
  svc: SymbolManagerHost,
  uri: string,
  source: string,
  needle: string,
  offset: number,
  nth = 0,
) => {
  const at = positionOf(source, needle, nth, offset);
  return resolveCursorSymbolAndReference(svc, uri, {
    line: at.line + 1,
    character: at.character,
  });
};

describe('cursor resolution: chain members (W-24093717)', () => {
  const files: Files = [
    [
      'file:///Foo.cls',
      [
        'public class Foo {',
        '    public static Foo getInstance() { return new Foo(); }',
        '    public Integer doIt(Integer a) { return a; }',
        '}',
      ].join('\n'),
    ],
  ];
  const callerUri = 'file:///FooCaller.cls';
  const caller = [
    'public class FooCaller {',
    '    public Integer m() {',
    '        return Foo.getInstance().doIt(1);',
    '    }',
    '}',
  ].join('\n');

  it('resolves the zero-arg middle call even though the last call has one arg', async () => {
    const svc = await load([...files, [callerUri, caller]]);
    const { symbol } = await resolveAt(
      svc,
      callerUri,
      caller,
      'getInstance',
      2,
    );
    expect(symbol?.name).toBe('getInstance');
    expect(paramCount(symbol)).toBe(0);
    const target = await targetSymbolForCursor(
      svc,
      callerUri,
      positionOf(caller, 'getInstance', 0, 2),
    );
    expect(target).toEqual({ name: 'getInstance', kind: 'method' });
    expect(
      await declaringFileForCursorSymbol(
        svc,
        callerUri,
        positionOf(caller, 'getInstance', 0, 2),
      ),
    ).toBe('file:///Foo.cls');
  });

  it('resolves the last call in the chain', async () => {
    const svc = await load([...files, [callerUri, caller]]);
    const { symbol } = await resolveAt(svc, callerUri, caller, 'doIt', 1);
    expect(symbol?.name).toBe('doIt');
    expect(paramCount(symbol)).toBe(1);
  });

  it('resolves a chain head with a different arity than the last call', async () => {
    const selectorFiles: Files = [
      [
        'file:///Selector.cls',
        [
          'public class Selector {',
          '    public static Selector newInstance() { return new Selector(); }',
          '    public Integer selectById(List<Id> ids) { return 1; }',
          '}',
        ].join('\n'),
      ],
    ];
    const src = [
      'public class SelCaller {',
      '    public Integer m(List<Id> ids) {',
      '        return Selector.newInstance().selectById(ids);',
      '    }',
      '}',
    ].join('\n');
    const u = 'file:///SelCaller.cls';
    const svc = await load([...selectorFiles, [u, src]]);
    const head = await resolveAt(svc, u, src, 'newInstance', 2);
    expect(head.symbol?.name).toBe('newInstance');
    expect(paramCount(head.symbol)).toBe(0);
    const last = await resolveAt(svc, u, src, 'selectById', 2);
    expect(last.symbol?.name).toBe('selectById');
    expect(paramCount(last.symbol)).toBe(1);
  });
});

describe('cursor resolution: inherited overloads (W-24093717)', () => {
  const baseUri = 'file:///Base.cls';
  const subUri = 'file:///Sub.cls';
  const clientUri = 'file:///Client.cls';
  const base = [
    'public virtual class Base {',
    '    public void foo(Integer a, Integer b) { }',
    '}',
  ].join('\n');
  const sub = [
    'public class Sub extends Base {',
    '    public void foo(Integer a) { }',
    '    public void m() {',
    '        foo(1, 2);',
    '        this.foo(3, 4);',
    '        super.foo(5, 6);',
    '        foo(9);',
    '    }',
    '}',
  ].join('\n');
  const client = [
    'public class Client {',
    '    public void go(Sub s) {',
    '        s.foo(7, 8);',
    '    }',
    '}',
  ].join('\n');
  const all: Files = [
    [baseUri, base],
    [subUri, sub],
    [clientUri, client],
  ];

  const sites: Array<[string, string, string, string, number]> = [
    ['unqualified call', subUri, sub, 'foo(1, 2)', 0],
    ['this-qualified call', subUri, sub, 'this.foo(3, 4)', 5],
    ['super-qualified call', subUri, sub, 'super.foo(5, 6)', 6],
    ['cross-file call', clientUri, client, 's.foo(7, 8)', 2],
  ];

  it.each(sites)(
    'resolves %s to Base.foo(Integer, Integer)',
    async (_label, uri, src, needle, off) => {
      const svc = await load(all);
      const { symbol } = await resolveAt(svc, uri, src, needle, off);
      expect(symbol?.name).toBe('foo');
      expect(paramCount(symbol)).toBe(2);
      expect(symbol?.fileUri).toBe(baseUri);
      const target = await targetSymbolForCursor(
        svc,
        uri,
        positionOf(src, needle, 0, off),
      );
      expect(target).toEqual({ name: 'foo', kind: 'method' });
    },
  );

  it('still binds the one-arg call to Sub.foo(Integer)', async () => {
    const svc = await load(all);
    const { symbol } = await resolveAt(svc, subUri, sub, 'foo(9)', 0);
    expect(paramCount(symbol)).toBe(1);
    expect(symbol?.fileUri).toBe(subUri);
  });

  it('points dependent loading at the declaring file for a cross-file call', async () => {
    const svc = await load(all);
    const at = positionOf(client, 's.foo(7, 8)', 0, 2);
    expect(await declaringFileForCursorSymbol(svc, clientUri, at)).toBe(
      baseUri,
    );
  });

  describe('rename', () => {
    it.each(sites)(
      'renames Base.foo/2 and every caller from the %s, never Sub.foo(Integer)',
      async (_label, uri, src, needle, off) => {
        const svc = await load(all);
        const port = makePort();
        port.resolveMethodRenameFamily.mockImplementation(async () => ({
          // The real family covers the defining type's descendant cone.
          familyFqns: ['Base', 'Sub'],
          overrideSites: [{ typeFqn: 'Base', fileUri: baseUri }],
        }));
        port.findOccurrenceCandidates.mockResolvedValue({
          candidates: all.map(([u, content]) => ({ uri: u, content })),
        });
        const result = (await resolveMethodRename(svc, port, {
          textDocument: { uri },
          position: positionOf(src, needle, 0, off),
          content: src,
          newName: 'bar',
        })) as {
          changes?: Record<
            string,
            Array<{ range: { start: { line: number; character: number } } }>
          >;
        };
        const lines = (u: string) =>
          (result.changes?.[u] ?? []).map((e) => e.range.start.line).sort();
        expect(lines(baseUri)).toEqual([1]);
        // Sub: the three 2-arg calls only (lines 3-5); not decl (1) or foo(9) (6).
        expect(lines(subUri)).toEqual([3, 4, 5]);
        expect(lines(clientUri)).toEqual([2]);
      },
    );
  });
});

describe('cursor resolution: unknown receiver type (W-24093717)', () => {
  const shape = [
    'public virtual class Shape {',
    '    public virtual Double area() { return 0; }',
    '}',
  ].join('\n');
  const lonely = [
    'public class Lonely {',
    '    public Double area() { return 1; }',
    '}',
  ].join('\n');
  const uri = 'file:///Mystery.cls';
  const src = [
    'public class MysteryCaller {',
    '    public void go(Mystery x) {',
    '        x.area();',
    '    }',
    '}',
  ].join('\n');

  it('declines instead of guessing a same-named method on an unrelated type', async () => {
    const svc = await load([
      ['file:///Shape.cls', shape],
      ['file:///Lonely.cls', lonely],
      [uri, src],
    ]);
    const { symbol } = await resolveAt(svc, uri, src, 'x.area()', 2);
    expect(symbol).toBeNull();
    const at = positionOf(src, 'x.area()', 0, 2);
    expect(await targetSymbolForCursor(svc, uri, at)).toBeNull();
    expect(await declaringFileForCursorSymbol(svc, uri, at)).toBeNull();
  });
});
