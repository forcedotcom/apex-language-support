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

const parse = (code: string, uri: string): SymbolTable => {
  const table = new SymbolTable();
  new CompilerService().compile(
    code,
    uri,
    new FullSymbolCollectorListener(table),
    { collectReferences: true, resolveReferences: true },
  );
  return table;
};

/** `line:col` of every whole-word `word` in `code` (test-side position helper). */
const tokenStarts = (code: string, word: string): string[] =>
  code
    .split('\n')
    .flatMap((text, i) =>
      [...text.matchAll(new RegExp(`\\b${word}\\b`, 'g'))].map(
        (m) => `${i + 1}:${m.index}`,
      ),
    );

// Qualified type positions that carry NO generic argument (those are covered
// by the generic-argument chain work).
const CODE = [
  'public class U implements Outer.IInner {', //                           1
  '  Outer.Inner fld;', //                                                 2
  '  Outer.Inner m(Outer.Inner p) {', //                                   3
  '    Object o = (Outer.Inner) p;', //                                    4
  '    Boolean b = o instanceof Outer.Inner;', //                          5
  '    Object c = Outer.Inner.class;', //                                  6
  '    for (Outer.Inner x : new List<Integer>()) {}', //                   7
  '    return null;', //                                                   8
  '  }', //                                                                9
  '}',
].join('\n');
const URI = 'file:///t/U.cls';

describe('qualified type positions keep every segment on its own token (W-25371142 gaps #4/#5)', () => {
  const table = parse(CODE, URI);

  it('never stamps two nodes of one dotted chain on the same range', () => {
    const offenders = table
      .getAllReferences()
      .filter(
        (r) =>
          r.chainNodes &&
          r.chainNodes.length > 1 &&
          /Outer\.(Inner|IInner)/.test(r.name),
      )
      .filter((r) => {
        const keys = r.chainNodes!.map((n) => {
          const ir = n.location.identifierRange;
          return `${ir.startLine}:${ir.startColumn}`;
        });
        return new Set(keys).size !== keys.length;
      })
      .map((r) => `${r.context} ${r.name}`);
    expect(offenders).toEqual([]);
  });

  it('find-references for the nested type returns exactly its own tokens', () => {
    const got = findOccurrencesInFile(table, URI, {
      name: 'Inner',
      kind: 'class',
    })
      .map(
        (m) =>
          `${m.identifierRange.startLine}:${m.identifierRange.startColumn}`,
      )
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    expect(got).toEqual(
      tokenStarts(CODE, 'Inner').sort((a, b) =>
        a.localeCompare(b, undefined, { numeric: true }),
      ),
    );
  });

  it('keeps the `implements Outer.IInner` leaf on the IInner token', () => {
    const got = findOccurrencesInFile(table, URI, {
      name: 'IInner',
      kind: 'interface',
    }).map(
      (m) => `${m.identifierRange.startLine}:${m.identifierRange.startColumn}`,
    );
    expect(got).toEqual(tokenStarts(CODE, 'IInner'));
  });

  it('names a class literal by its base type, never a split type string', () => {
    const junk = parse(
      'public class L { Object d = List<Integer>.class; }',
      'file:///t/L.cls',
    )
      .getAllReferences()
      .flatMap((r) => [r, ...(r.chainNodes ?? [])])
      .filter((r) => /[<>]/.test(r.name))
      .map((r) => r.name);
    expect(junk).toEqual([]);
  });
});
