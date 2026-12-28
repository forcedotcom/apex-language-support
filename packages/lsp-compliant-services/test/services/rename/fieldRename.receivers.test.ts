/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { resolveFieldRename } from '../../../src/services/rename/fieldRename';
import { makePort, makeRealHost, positionOf } from './renameTestHarness';

const uri = 'file:///Recv.cls';

const rename = (source: string, needle: string, nth: number, to: string) =>
  resolveFieldRename(makeRealHost(), makePort(), {
    textDocument: { uri },
    position: positionOf(source, needle, nth, 1),
    content: source,
    newName: to,
  }) as Promise<any>;

/** Apply single-line identifier edits to `source`. */
const apply = (source: string, edits: any[]): string => {
  const lines = source.split('\n');
  for (const e of [...edits].sort(
    (a, b) =>
      b.range.start.line - a.range.start.line ||
      b.range.start.character - a.range.start.character,
  )) {
    const l = e.range.start.line;
    lines[l] =
      lines[l].slice(0, e.range.start.character) +
      e.newText +
      lines[l].slice(e.range.end.character);
  }
  return lines.join('\n');
};

describe('field rename: receivers (W-25371142)', () => {
  // Gap #10 (dreamhouse-lwc): `address.street` shares a case-insensitive
  // spelling with the target STREET but belongs to another file's type.
  describe('non-extendable declaring type', () => {
    const body = [
      '{',
      "  private static final String STREET = '1 Main';",
      '  public void t() {',
      '    GeoService.GeoAddress address = new GeoService.GeoAddress();',
      '    address.street = STREET;',
      '  }',
      '}',
    ].join('\n');

    it('renames STREET and leaves `address.street` untouched', async () => {
      const source = `@isTest private with sharing class Recv ${body}`;
      const result = await rename(source, 'STREET', 0, 'ROAD');

      expect(result.error).toBeUndefined();
      expect(apply(source, result.changes[uri])).toBe(
        source
          .replace('String STREET =', 'String ROAD =')
          .replace('address.street = STREET;', 'address.street = ROAD;'),
      );
    });

    it('still declines when the declaring type is virtual (a subclass could inherit it)', async () => {
      const source = `public virtual class Recv ${body}`;
      const result = await rename(source, 'STREET', 0, 'ROAD');

      expect(result.changes).toBeUndefined();
      expect(result.error.message).toMatch(
        /Cannot safely rename 'STREET'.*receiver-subtype-unprovable:GeoService\.GeoAddress/s,
      );
    });
  });

  // Gap #1: a field used as the RECEIVER of a read-form member access.
  describe('field used as a read receiver', () => {
    const source = [
      'public class Recv {',
      '  public Account other;',
      '  public void go() {',
      '    String a = other.name;',
      "    if (other.name == null) { System.debug('x'); }",
      '    for (String s : other.items) { System.debug(s); }',
      '  }',
      '}',
    ].join('\n');

    it('renames the receiver token, not the member after it', async () => {
      const result = await rename(source, 'other', 0, 'acct');

      expect(result.error).toBeUndefined();
      expect(apply(source, result.changes[uri])).toBe(
        source.replace(/\bother\b/g, 'acct'),
      );
    });
  });

  // PR #915 review C1: a member nested in a cast/paren-wrapped assignment-LHS
  // receiver used to have no reference at all, so the rename silently left it.
  describe('member nested in a cast-wrapped assignment LHS', () => {
    const source = [
      'public class Recv {',
      '  public class Wrapper { public Integer count; }',
      '  public Object payload;',
      '  public void go(Recv a) {',
      '    ((Wrapper) a.payload).count = 5;',
      '  }',
      '}',
    ].join('\n');

    it('never renames the declaration while leaving the nested use behind', async () => {
      const result = await rename(source, 'payload', 0, 'body');
      if (result.error) {
        // Declining is safe.
        expect(result.changes).toBeUndefined();
        return;
      }
      expect(apply(source, result.changes[uri])).toBe(
        source.replace(/\bpayload\b/g, 'body'),
      );
    });
  });
});
