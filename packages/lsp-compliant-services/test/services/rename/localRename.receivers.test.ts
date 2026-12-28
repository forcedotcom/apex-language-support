/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { getLogger } from '@salesforce/apex-lsp-shared';

import { RenameProcessingService } from '../../../src/services/RenameProcessingService';

/**
 * W-25371142: a local used as a read receiver (`acc.Name`) and a local that
 * shares a name with a method in a receiver chain must rename on exact identifier
 * tokens only. A syntax-error file must decline with an explanation.
 */
describe('renameLocal: read receivers, member names, and safety gates (W-25371142)', () => {
  const uri = 'file:///test/Recv.cls';
  const service = new RenameProcessingService(getLogger(), {} as any);
  const run = (
    source: string,
    line: number,
    character: number,
    newName: string,
  ) =>
    service.resolveRename({
      textDocument: { uri },
      position: { line, character },
      newName,
      content: source,
    }) as Promise<any>;

  /** Apply the returned edits to `source` (edits are single-line identifier tokens). */
  const apply = (source: string, edits: any[]): string => {
    const lines = source.split('\n');
    const sorted = [...edits].sort(
      (a, b) =>
        b.range.start.line - a.range.start.line ||
        b.range.start.character - a.range.start.character,
    );
    for (const e of sorted) {
      const l = e.range.start.line;
      lines[l] =
        lines[l].slice(0, e.range.start.character) +
        e.newText +
        lines[l].slice(e.range.end.character);
    }
    return lines.join('\n');
  };

  it('renames a local used as a read receiver on the receiver tokens only', async () => {
    const source = [
      'public class Recv {',
      '  void go(List<Account> accounts) {',
      '    for (Account acc : accounts) {',
      '      System.debug(acc.Name);',
      "      acc.Name = 'x';",
      '      String s = acc.Name + acc.Phone;',
      '    }',
      '  }',
      '}',
    ].join('\n');
    const result = await run(source, 2, 17, 'account');
    expect(result.error).toBeUndefined();
    expect(apply(source, result.changes[uri])).toBe(
      [
        'public class Recv {',
        '  void go(List<Account> accounts) {',
        '    for (Account account : accounts) {',
        '      System.debug(account.Name);',
        "      account.Name = 'x';",
        '      String s = account.Name + account.Phone;',
        '    }',
        '  }',
        '}',
      ].join('\n'),
    );
  });

  it('never rewrites a method name that matches the local (`counts.keySet()`, `p.matcher(e)`)', async () => {
    const source = [
      'public class Recv {',
      '  void go(Map<String, Integer> counts, Pattern p, String e) {',
      '    Set<String> keySet = new Set<String>();',
      '    Boolean matcher = false;',
      '    for (String s : counts.keySet()) { keySet.add(s); }',
      '    Boolean b = p.matcher(e).matches();',
      '    matcher = b;',
      '  }',
      '}',
    ].join('\n');
    const ks = await run(source, 2, 17, 'keys');
    expect(apply(source, ks.changes[uri])).toBe(
      source
        .replace('Set<String> keySet =', 'Set<String> keys =')
        .replace('{ keySet.add(s); }', '{ keys.add(s); }'),
    );
    const m = await run(source, 3, 13, 'found');
    expect(apply(source, m.changes[uri])).toBe(
      source
        .replace('Boolean matcher =', 'Boolean found =')
        .replace('    matcher = b;', '    found = b;'),
    );
  });

  it('renames a local used as the indexed receiver of a field write (`ts[0].cnt = 5`)', async () => {
    const source = [
      'public class Recv {',
      '  public class T { public Integer cnt; }',
      '  void go(List<T> items) {',
      '    List<T> ts = items;',
      '    ts[0].cnt = 5;',
      '    Integer x = ts[0].cnt;',
      '    Integer y = (Integer) ts[1].cnt;',
      '  }',
      '}',
    ].join('\n');
    const result = await run(source, 3, 12, 'rows');
    expect(result.error).toBeUndefined();
    expect(apply(source, result.changes[uri])).toBe(
      source.replace(/\bts\b/g, 'rows'),
    );
  });

  it('renames a local used as the head of a dotted-then-indexed receiver (`h.items[0]`)', async () => {
    const source = [
      'public class Recv {',
      '  public class Item { public Integer cnt; }',
      '  public class Holder { public List<Item> items; }',
      '  void go(Holder h) {',
      '    h.items[0] = null;',
      '    Object x = h.items[0];',
      '    Integer y = h.items[0].cnt;',
      '  }',
      '}',
    ].join('\n');
    const result = await run(source, 3, 17, 'box');
    expect(result.error).toBeUndefined();
    expect(apply(source, result.changes[uri])).toBe(
      source.replace(/\bh\b/g, 'box'),
    );
  });

  it('declines with an explanation when the file has a syntax error', async () => {
    const source = [
      'public class Recv {',
      '  void go() {',
      '    Integer total = 1;',
      '    total = total + ;',
      '  }',
      '}',
    ].join('\n');
    const result = await run(source, 2, 12, 'sum');
    expect(result.changes).toBeUndefined();
    expect(result.error.message).toMatch(
      /Cannot safely rename 'total'.*syntax/,
    );
  });
});
