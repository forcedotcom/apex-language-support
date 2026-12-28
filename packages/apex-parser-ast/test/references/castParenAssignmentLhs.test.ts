/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { CompilerService } from '../../src/parser/compilerService';
import { FullSymbolCollectorListener } from '../../src/parser/listeners/FullSymbolCollectorListener';
import { SymbolTable } from '../../src/types/symbol';
import { findOccurrencesInFile } from '../../src/symbols/ops/findOccurrencesInFile';
import { findFieldOccurrences } from '../../src/symbols/ops/findFieldOccurrences';
import { findLocalOccurrences } from '../../src/symbols/ops/findLocalOccurrences';

const URI = 'file:///t/W.cls';
const parse = (code: string): SymbolTable => {
  const table = new SymbolTable();
  new CompilerService().compile(
    code,
    URI,
    new FullSymbolCollectorListener(table),
    { collectReferences: true, resolveReferences: true },
  );
  return table;
};

/** `line:col` of every whole-word `word` in `code` (test-side oracle). */
const tokenStarts = (code: string, word: string): string[] =>
  code
    .split('\n')
    .flatMap((text, i) =>
      [...text.matchAll(new RegExp(`\\b${word}\\b`, 'g'))].map(
        (m) => `${i + 1}:${m.index}`,
      ),
    );

const memberStarts = (table: SymbolTable, name: string): string[] =>
  findOccurrencesInFile(table, URI, { name, kind: 'field' })
    .map(
      (m) => `${m.identifierRange.startLine}:${m.identifierRange.startColumn}`,
    )
    .sort();

/**
 * W-25371142 review C1: a dotted assignment LHS whose receiver is a cast /
 * parenthesised / indexed expression (not a plain `a.b` id chain) lost its
 * nested member reference entirely — field rename reported neither an
 * occurrence nor an unsafe site and left a stale name behind.
 */
describe('dotted assignment LHS with a non-id-chain receiver (PR #915 review C1)', () => {
  const lhsForms = [
    '((Wrapper) a.payload).count = 5;',
    '(a.payload).count = 5;',
    '((Wrapper) a.b.payload).count = 5;',
    '((Wrapper) a.payload).count += 1;',
  ];

  it.each(lhsForms)(
    'reports the nested member of `%s` on its own token',
    (stmt) => {
      const code = [
        'public class W {',
        '  public class Wrapper { public Integer count; }',
        '  void m(Object a) {',
        `    ${stmt}`,
        '  }',
        '}',
      ].join('\n');
      expect(memberStarts(parse(code), 'payload')).toEqual(
        tokenStarts(code, 'payload').filter((p) => p.startsWith('4:')),
      );
    },
  );

  it('keeps the read-form control on the same token', () => {
    const code = [
      'public class W {',
      '  public class Wrapper { public Integer count; }',
      '  void m(Object a) {',
      '    Integer x = ((Wrapper) a.payload).count;',
      '  }',
      '}',
    ].join('\n');
    expect(memberStarts(parse(code), 'payload')).toEqual(
      tokenStarts(code, 'payload'),
    );
  });

  it('never lets field rename see the nested member as neither occurrence nor unsafe', () => {
    const code = [
      'public class Holder {',
      '  public Integer payload;',
      '  void m(Holder a) {',
      '    ((Holder) a.payload).payload = 5;',
      '  }',
      '}',
    ].join('\n');
    const r = findFieldOccurrences(
      parse(code),
      URI,
      { name: 'payload', kind: 'field' },
      'Holder',
    );
    const handled = [
      ...r.occurrences.map((o) => o.identifierRange),
      ...r.unsafe.map((u) => u.identifierRange),
      ...r.skipped.map((s) => s.identifierRange),
    ].map((x) => `${x.startLine}:${x.startColumn}`);
    // Both `payload` tokens on line 4 (the inner `a.payload` and the outer
    // `.payload` write target) must be accounted for.
    for (const pos of tokenStarts(code, 'payload').filter((p) =>
      p.startsWith('4:'),
    )) {
      expect(handled).toContain(pos);
    }
  });
});

/**
 * W-25371142 review C2: for `h.items[0] = 5`, the `h` VARIABLE_USAGE was ranged
 * over the whole receiver expression "h.items" instead of the `h` token.
 */
describe('dotted-then-indexed receiver ranges (PR #915 review C2)', () => {
  const forms: Array<[string, string]> = [
    ['write', 'h.items[0] = 5;'],
    ['read', 'Integer x = h.items[0];'],
    ['member', 'h.items[0].cnt = 1;'],
  ];

  it.each(forms)(
    'ranges the `h` usage in the %s form on the `h` token',
    (_n, stmt) => {
      const code = [
        'public class W {',
        '  public class Item { public Integer cnt; }',
        '  public class Holder { public List<Item> items; }',
        '  void m(Holder h) {',
        `    ${stmt}`,
        '  }',
        '}',
      ].join('\n');
      const table = parse(code);
      const hRefs = table
        .getAllReferences()
        // Legacy flat receivers stamped at the member token are flagged and
        // skipped by every occurrence scan; they are not the real receiver ref.
        .filter(
          (r) =>
            r.name === 'h' &&
            r.location.identifierRange.startLine === 5 &&
            !r.semanticContext?.coLocatedReceiver,
        );
      expect(hRefs.length).toBeGreaterThan(0);
      const line = code.split('\n')[4];
      for (const r of hRefs) {
        const ir = r.location.identifierRange;
        expect(line.slice(ir.startColumn, ir.endColumn)).toBe('h');
      }
    },
  );

  it('keeps a bare indexed receiver (`items[0]`) on its token', () => {
    const code = [
      'public class W {',
      '  void m(List<Integer> items) {',
      '    items[0] = 1;',
      '  }',
      '}',
    ].join('\n');
    const refs = parse(code)
      .getAllReferences()
      .filter(
        (r) => r.name === 'items' && r.location.identifierRange.startLine === 3,
      );
    expect(refs.length).toBeGreaterThan(0);
    for (const r of refs) {
      const ir = r.location.identifierRange;
      expect(code.split('\n')[2].slice(ir.startColumn, ir.endColumn)).toBe(
        'items',
      );
    }
  });

  it('local `h` occurrences all land on `h` tokens', () => {
    const code = [
      'public class W {',
      '  public class Item { public Integer cnt; }',
      '  public class Holder { public List<Item> items; }',
      '  void m(Holder h) {',
      '    h.items[0] = null;',
      '    Object x = h.items[0];',
      '  }',
      '}',
    ].join('\n');
    const r = findLocalOccurrences(parse(code), URI, {
      line: 4,
      character: 16,
    });
    expect(r).not.toBeNull();
    const lines = code.split('\n');
    for (const ir of r!.identifierRanges) {
      expect(lines[ir.startLine - 1].slice(ir.startColumn, ir.endColumn)).toBe(
        'h',
      );
    }
  });
});

describe('declaration-level (public-api) tables (PR #915 review C1)', () => {
  it('also report the nested member of a cast-wrapped assignment LHS', async () => {
    const { VisibilitySymbolListener } =
      await import('../../src/parser/listeners/VisibilitySymbolListener');
    const code = [
      'public class W {',
      '  public class Wrapper { public Integer count; }',
      '  void m(Object a) {',
      '    ((Wrapper) a.payload).count = 5;',
      '  }',
      '}',
    ].join('\n');
    const table = new SymbolTable();
    new CompilerService().compile(
      code,
      URI,
      new VisibilitySymbolListener('public-api', table),
      { collectReferences: true, resolveReferences: true },
    );
    expect(memberStarts(table, 'payload')).toEqual(
      tokenStarts(code, 'payload'),
    );
  });
});
