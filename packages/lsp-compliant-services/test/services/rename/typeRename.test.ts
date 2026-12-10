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
  buildTypeRenameEdit,
  fileRenamesForType,
} from '../../../src/services/rename/typeRename';
import {
  checkExceptionNamingRule,
  checkTypeNameConflict,
  validateNewTypeName,
} from '../../../src/services/rename/typeRenameValidation';
import { canBeRenamed } from '../../../src/services/rename/renameTypes';

const parse = (content: string, uri = 'file:///src/Foo.cls'): SymbolTable => {
  const table = new SymbolTable();
  const compiled = new CompilerService().compile(
    content,
    uri,
    new FullSymbolCollectorListener(table),
    { collectReferences: true, resolveReferences: true },
  );
  return compiled.result as SymbolTable;
};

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

describe('typeRename validation (W-23631147)', () => {
  const topLevelClass = (table: SymbolTable, name: string) =>
    table
      .getAllSymbols()
      .find((s) => s.name === name && s.kind === 'class' && !s.parentId)!;

  const svcFor = (tables: SymbolTable[], standardLibrary = false) =>
    ({
      symbolManager: {
        findSymbolByName: async (n: string) =>
          tables
            .flatMap((t) => t.getAllSymbols())
            .filter((s) => s.name.toLowerCase() === n.toLowerCase()),
        isStandardLibraryType: async () => standardLibrary,
      },
    }) as never;

  // A bus that always fails: proves the local graph alone answered.
  const noBus = {
    transport: vi.fn().mockRejectedValue(new Error('no bus')),
  } as never;
  const portReturning = (response: unknown) =>
    ({ transport: vi.fn().mockResolvedValue(response) }) as never;

  const exc = parse(
    'public class MyException extends Exception {}',
    'file:///src/MyException.cls',
  );
  const plain = parse('public class Plain {}', 'file:///src/Plain.cls');
  const baseExc = parse(
    'public virtual class BaseException extends Exception {}',
    'file:///src/BaseException.cls',
  );
  const childExc = parse(
    'public class ChildException extends BaseException {}',
    'file:///src/ChildException.cls',
  );

  describe('checkExceptionNamingRule', () => {
    it.each([
      {
        table: exc,
        name: 'MyException',
        newName: 'Oops',
        code: -32602,
        message: "must end in 'Exception'",
      },
      { table: exc, name: 'MyException', newName: 'OtherEXCEPTION' },
      {
        table: plain,
        name: 'Plain',
        newName: 'PlainException',
        code: -32602,
        message: "cannot end in 'Exception'",
      },
      { table: plain, name: 'Plain', newName: 'Other' },
    ])('$name -> $newName', async ({ table, name, newName, code, message }) => {
      const r = await checkExceptionNamingRule(
        svcFor([table]),
        noBus,
        topLevelClass(table, name),
        newName,
      );
      expect(r?.error.code).toBe(code);
      if (message) expect(r?.error.message).toContain(message);
    });

    it('follows the superclass chain transitively', async () => {
      const svc = svcFor([baseExc, childExc]);
      const sym = topLevelClass(childExc, 'ChildException');
      expect(
        (await checkExceptionNamingRule(svc, noBus, sym, 'Child'))?.error.code,
      ).toBe(-32602);
      expect(
        await checkExceptionNamingRule(svc, noBus, sym, 'KidException'),
      ).toBeNull();
    });

    it('resolves superclasses through the data owner when the local graph lacks them', async () => {
      const bus = portReturning({
        entries: {
          'file:///src/BaseException.cls': { symbols: baseExc.getAllSymbols() },
        },
      });
      const sym = topLevelClass(childExc, 'ChildException');
      // Local graph knows only the child; the base arrives over the bus.
      const svc = svcFor([childExc]);
      expect(
        (await checkExceptionNamingRule(svc, bus, sym, 'Child'))?.error.code,
      ).toBe(-32602);
      expect(
        await checkExceptionNamingRule(svc, bus, sym, 'KidException'),
      ).toBeNull();
    });

    // Fail-closed: every rename of a class whose superclass chain cannot be
    // resolved is declined, whatever the new name.
    it.each([
      ['an unresolvable superclass', 'public class Orphan extends Missing {}'],
      ['a dotted superclass', 'public class Orphan extends Outer.Inner {}'],
    ])('declines on %s', async (_label, source) => {
      const orphan = parse(source, 'file:///src/Orphan.cls');
      const r = await checkExceptionNamingRule(
        svcFor([orphan]),
        noBus,
        topLevelClass(orphan, 'Orphan'),
        'Renamed',
      );
      expect(r?.error.code).toBe(-32600);
    });

    it('declines on a superclass cycle', async () => {
      const a = parse('public class A extends B {}', 'file:///src/A.cls');
      const b = parse('public class B extends A {}', 'file:///src/B.cls');
      const r = await checkExceptionNamingRule(
        svcFor([a, b]),
        noBus,
        topLevelClass(a, 'A'),
        'Renamed',
      );
      expect(r?.error.code).toBe(-32600);
    });

    it('does not apply to interfaces or enums', async () => {
      const e = parse('public enum Color { RED }', 'file:///src/Color.cls');
      const sym = e.getAllSymbols().find((s) => s.name === 'Color')!;
      expect(
        await checkExceptionNamingRule(
          svcFor([e]),
          noBus,
          sym,
          'ColorException',
        ),
      ).toBeNull();
    });
  });

  describe('checkTypeNameConflict', () => {
    const other = parse('public class Other {}', 'file:///src/Other.cls');
    const holder = parse(
      'public class Holder {\n  public class Inner {}\n  public Integer val;\n}',
      'file:///src/Holder.cls',
    );
    /** Rename `Foo` (file:///src/Foo.cls) to `newName` against a data-owner answer. */
    const conflict = (
      newName: string,
      response: unknown,
      standardLibrary: boolean | Error = false,
    ) =>
      checkTypeNameConflict(
        standardLibrary instanceof Error
          ? ({
              symbolManager: {
                isStandardLibraryType: async () => {
                  throw standardLibrary;
                },
              },
            } as never)
          : svcFor([], standardLibrary),
        response instanceof Error
          ? ({ transport: vi.fn().mockRejectedValue(response) } as never)
          : portReturning(response),
        'Foo',
        'file:///src/Foo.cls',
        newName,
      );
    const free = { matches: [], entries: {} };

    it('rejects a name held by another top-level type, case-insensitively', async () => {
      const r = await conflict('OTHER', {
        matches: [
          { name: 'Other', fileUri: 'file:///src/Other.cls', kind: 'class' },
        ],
        entries: {
          'file:///src/Other.cls': { symbols: other.getAllSymbols() },
        },
      });
      expect(r?.error.code).toBe(-32600);
      expect(r?.error.message).toContain('already exists');
    });

    it('fails closed when the matching file has no symbol table', async () => {
      const r = await conflict('Other', {
        matches: [
          { name: 'Other', fileUri: 'file:///src/Other.cls', kind: 'class' },
        ],
        entries: {},
      });
      expect(r?.error.message).toContain('already exists');
    });

    it('ignores the declaring file', async () => {
      const r = await conflict('foo', {
        matches: [
          { name: 'Foo', fileUri: 'file:///src/Foo.cls', kind: 'class' },
        ],
        entries: {},
      });
      expect(r).toBeNull();
    });

    it.each([
      ['a nested type', 'Inner', 'class'],
      ['a field', 'val', 'field'],
    ])('ignores %s with the same name', async (_label, name, kind) => {
      const r = await conflict(name, {
        matches: [{ name, fileUri: 'file:///src/Holder.cls', kind }],
        entries: {
          'file:///src/Holder.cls': { symbols: holder.getAllSymbols() },
        },
      });
      expect(r).toBeNull();
    });

    it('ignores a match of a non-type kind without consulting its table', async () => {
      const r = await conflict('Other', {
        matches: [
          { name: 'Other', fileUri: 'file:///src/Other.cls', kind: 'method' },
        ],
        entries: {},
      });
      expect(r).toBeNull();
    });

    it('rejects a standard library type name', async () => {
      const r = await conflict('Database', free, true);
      expect(r?.error.code).toBe(-32600);
      expect(r?.error.message).toContain('standard library');
    });

    it('declines when the standard-library check throws', async () => {
      const r = await conflict('Free', free, new Error('boom'));
      expect(r?.error.code).toBe(-32600);
      expect(r?.error.message).toContain('standard library');
    });

    it('allows a free name', async () => {
      expect(await conflict('Free', free)).toBeNull();
    });

    it('declines when the data-owner query fails', async () => {
      const r = await conflict('Free', new Error('down'));
      expect(r?.error.code).toBe(-32600);
    });
  });

  describe('validateNewTypeName', () => {
    const other = parse('public class Other {}', 'file:///src/Other.cls');
    const takenBus = portReturning({
      matches: [
        { name: 'Other', fileUri: 'file:///src/Other.cls', kind: 'class' },
      ],
      entries: { 'file:///src/Other.cls': { symbols: other.getAllSymbols() } },
    });
    const free = portReturning({ matches: [], entries: {} });
    const sym = topLevelClass(plain, 'Plain');

    it('reports the Exception naming error first', async () => {
      const r = await validateNewTypeName(
        svcFor([plain]),
        takenBus,
        sym,
        'PlainException',
      );
      expect(r?.error.code).toBe(-32602);
    });

    it('then reports a type-name conflict', async () => {
      const r = await validateNewTypeName(
        svcFor([plain]),
        takenBus,
        sym,
        'Other',
      );
      expect(r?.error.message).toContain('already exists');
    });

    it('passes an acceptable name', async () => {
      expect(
        await validateNewTypeName(svcFor([plain]), free, sym, 'Fresh'),
      ).toBeNull();
    });
  });

  describe('canBeRenamed', () => {
    it.each([
      ['a stdlib declaration', { fileUri: 'apexlib://x/String.cls' }, false],
      [
        'a generated-SObject declaration',
        { fileUri: 'apex-sobject://x/Account.cls' },
        false,
      ],
      ['a user-owned declaration', { fileUri: 'file:///src/Foo.cls' }, true],
      ['a URI-less (local) declaration', {}, true],
    ])('%s', (_label, declaration, expected) => {
      expect(canBeRenamed(declaration as never)).toBe(expected);
    });
  });
});
