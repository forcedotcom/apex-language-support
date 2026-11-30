/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import {
  buildTypeRenameEdit,
  fileRenamesForType,
} from '../../../src/services/rename/typeRename';

describe('typeRename (W-23631144)', () => {
  describe('fileRenamesForType', () => {
    it('emits the .cls and .cls-meta.xml pair', () => {
      expect(fileRenamesForType('file:///ws/classes/Foo.cls', 'Bar')).toEqual([
        {
          oldUri: 'file:///ws/classes/Foo.cls',
          newUri: 'file:///ws/classes/Bar.cls',
        },
        {
          oldUri: 'file:///ws/classes/Foo.cls-meta.xml',
          newUri: 'file:///ws/classes/Bar.cls-meta.xml',
        },
      ]);
    });

    it('returns null for non-.cls documents', () => {
      expect(fileRenamesForType('file:///ws/anon.apex', 'Bar')).toBeNull();
    });
  });

  describe('buildTypeRenameEdit', () => {
    const edits = new Map([
      [
        'file:///a/Foo.cls',
        [
          {
            range: {
              start: { line: 0, character: 13 },
              end: { line: 0, character: 16 },
            },
            newText: 'Bar',
          },
        ],
      ],
    ]);
    const renames = fileRenamesForType('file:///a/Foo.cls', 'Bar');

    it('uses documentChanges with text edits before RenameFile ops', () => {
      const result = buildTypeRenameEdit(edits, renames, true);
      expect(result.changes).toBeUndefined();
      expect(result.documentChanges).toHaveLength(3);
      expect(result.documentChanges?.[0]).toMatchObject({
        textDocument: { uri: 'file:///a/Foo.cls', version: null },
      });
      expect(result.documentChanges?.slice(1)).toEqual([
        {
          kind: 'rename',
          oldUri: 'file:///a/Foo.cls',
          newUri: 'file:///a/Bar.cls',
        },
        {
          kind: 'rename',
          oldUri: 'file:///a/Foo.cls-meta.xml',
          newUri: 'file:///a/Bar.cls-meta.xml',
        },
      ]);
    });

    it('falls back to the plain changes map without file rename support', () => {
      const result = buildTypeRenameEdit(edits, renames, false);
      expect(result.documentChanges).toBeUndefined();
      expect(Object.keys(result.changes ?? {})).toEqual(['file:///a/Foo.cls']);
    });
  });
});
