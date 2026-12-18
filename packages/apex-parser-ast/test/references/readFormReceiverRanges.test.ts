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
import { findLocalOccurrences } from '../../src/symbols/ops/findLocalOccurrences';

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

const lineAt = (code: string, line1: number): string =>
  code.split('\n')[line1 - 1];

/** Every returned range must be exactly a token spelling `name` (case-insensitive). */
const expectOnNameTokens = (
  code: string,
  name: string,
  ranges: {
    startLine: number;
    startColumn: number;
    endLine: number;
    endColumn: number;
  }[],
): void => {
  for (const r of ranges) {
    expect(r.endLine).toBe(r.startLine);
    const text = lineAt(code, r.startLine).slice(r.startColumn, r.endColumn);
    expect(text.toLowerCase()).toBe(name.toLowerCase());
  }
};

describe('read-form receiver ranges (W-25371142 gap #1/#2)', () => {
  it('local used as read receiver (`acc.Name`) is ranged on the receiver token', () => {
    const uri = 'file:///t/ReadRecv.cls';
    const code = [
      'public class ReadRecv {', //                              1
      '  void go(List<Account> accounts) {', //                  2
      '    for (Account acc : accounts) {', //                   3
      '      System.debug(acc.Name);', //                        4
      "      acc.Name = 'x';", //                                5
      '      String s = acc.Name + acc.Phone;', //               6
      '    }', //                                                7
      '  }', //                                                 8
      '}', //                                                   9
    ].join('\n');
    const result = findLocalOccurrences(parse(code, uri), uri, {
      line: 3,
      character: 18,
    });
    expect(result).not.toBeNull();
    expectOnNameTokens(code, 'acc', result!.identifierRanges);
    // decl + 4 usages (lines 4, 5, 6 twice)
    expect(result!.identifierRanges).toHaveLength(5);
  });

  it('method name in `counts.keySet()` / `p.matcher(e)` is never a local usage', () => {
    const uri = 'file:///t/MethodName.cls';
    const code = [
      'public class MethodName {', //                                   1
      '  void go(Map<String,Integer> counts, Pattern p, String e) {', //2
      '    Set<String> keySet = new Set<String>();', //                 3
      '    Boolean matcher = false;', //                                4
      '    for (String s : counts.keySet()) { keySet.add(s); }', //      5
      '    Boolean b = p.matcher(e).matches();', //                      6
      '    matcher = b;', //                                             7
      '  }', //                                                         8
      '}', //                                                           9
    ].join('\n');
    const table = parse(code, uri);
    const ks = findLocalOccurrences(table, uri, { line: 3, character: 16 });
    expect(ks).not.toBeNull();
    expectOnNameTokens(code, 'keySet', ks!.identifierRanges);
    expect(ks!.identifierRanges).toHaveLength(2); // decl + keySet.add
    const m = findLocalOccurrences(table, uri, { line: 4, character: 12 });
    expect(m).not.toBeNull();
    expectOnNameTokens(code, 'matcher', m!.identifierRanges);
    expect(m!.identifierRanges).toHaveLength(2); // decl + assignment
  });
});
