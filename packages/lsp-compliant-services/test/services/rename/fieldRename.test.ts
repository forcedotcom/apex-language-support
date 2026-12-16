/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { CompilerService } from '@salesforce/apex-lsp-parser-ast';
import {
  resolveFieldRename,
  resolvePrepareRenameForField,
} from '../../../src/services/rename/fieldRename';
import { makePort, makeRealHost, positionOf } from './renameTestHarness';

const uri = 'file:///Acct.cls';
const source =
  'public class Acct {\n    public Integer total;\n    public void f() {\n        total = 1;\n    }\n}';

describe('field rename (W-24133328)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('prepareRename resolves cursor references once', () => {
    const prepare = async (at: { line: number; character: number }) => {
      const svc = makeRealHost();
      const spy = vi.spyOn(svc.symbolManager, 'getReferencesAtPosition');
      const result = await resolvePrepareRenameForField(svc, makePort(), {
        textDocument: { uri },
        position: at,
        content: source,
      });
      const atCursor = spy.mock.calls.filter(
        ([, p]) => p.line === at.line + 1 && p.character === at.character,
      );
      return { result, calls: atCursor.length };
    };

    // Exactly one lookup at the cursor position per prepareRename (it used to be
    // repeated after resolving the cursor symbol).
    it('returns the declaration range without repeating the reference lookup for a declaration cursor', async () => {
      const { result, calls } = await prepare(
        positionOf(source, 'total', 0, 1),
      );
      expect(result?.placeholder).toBe('total');
      expect(result?.range).toEqual({
        start: { line: 1, character: 19 },
        end: { line: 1, character: 24 },
      });
      expect(calls).toBe(1);
    });

    it('returns the usage range with a single lookup for an implicit-this usage cursor', async () => {
      const { result, calls } = await prepare(
        positionOf(source, 'total', 1, 1),
      );
      expect(result?.range).toEqual({
        start: { line: 3, character: 8 },
        end: { line: 3, character: 13 },
      });
      expect(calls).toBe(1);
    });

    it('returns null for a cursor at the identifier end column', async () => {
      const { result } = await prepare(positionOf(source, 'total', 1, 5));
      expect(result).toBeNull();
    });
  });

  describe('declaring file compiled once', () => {
    it('compiles the declaring file once for the declaration range', async () => {
      const svc = makeRealHost();
      const port = makePort();
      const compile = vi.spyOn(CompilerService.prototype, 'compile');
      const result = await resolveFieldRename(svc, port, {
        textDocument: { uri },
        position: positionOf(source, 'total', 0, 1),
        content: source,
        newName: 'amount',
      });
      const compilesOfUri = compile.mock.calls.filter(
        ([, compiledUri]) => compiledUri === uri,
      ).length;
      // Stage 1 (cursor recompile) + Stage 6 (candidate scan). The declaration
      // range reuses the Stage 6 table; it used to recompile (3 total).
      expect(compilesOfUri).toBe(2);

      const edits = (result as { changes: Record<string, any[]> }).changes[uri];
      // The declaration edit targets the field identifier, not the `Integer` type.
      expect(edits.map((e) => e.range.start)).toContainEqual({
        line: 1,
        character: 19,
      });
      expect(edits.map((e) => e.range.start)).not.toContainEqual({
        line: 1,
        character: 11,
      });
      expect(edits).toHaveLength(2);
    });
  });
  describe('same-leaf nested types in one file (W-24093717)', () => {
    // Apex rejects two nested types with one leaf name, but the parser accepts
    // it, and the members of both then share one symbol id. The cursor position
    // must pick the type, not declaration order.
    const block = (outer: string, body: string) =>
      [
        `    public class ${outer} {`,
        '        public class Leaf {',
        '            public Integer total;',
        `            public void ${body}() { total = 1; }`,
        '        }',
        '    }',
      ].join('\n');
    const nested = (first: 'Wrapper' | 'Other') => {
      const second = first === 'Wrapper' ? 'Other' : 'Wrapper';
      const src = [
        'public class Root {',
        block(first, 'f'),
        block(second, 'g'),
        '}',
      ].join('\n');
      // 0-based lines: first block decl 3 / usage 4, second block decl 9 / usage 10.
      return { src, firstLines: [3, 4], secondLines: [9, 10] };
    };
    const rootUri = 'file:///Root.cls';

    const linesAfterRename = async (
      src: string,
      nth: number,
    ): Promise<number[]> => {
      const result = await resolveFieldRename(makeRealHost(), makePort(), {
        textDocument: { uri: rootUri },
        position: positionOf(src, 'total', nth, 1),
        content: src,
        newName: 'amount',
      });
      const edits =
        (result as { changes?: Record<string, any[]> } | null)?.changes?.[
          rootUri
        ] ?? [];
      return edits.map((e) => e.range.start.line).sort((a, b) => a - b);
    };

    for (const first of ['Wrapper', 'Other'] as const) {
      describe(`${first} declared first`, () => {
        const { src, firstLines, secondLines } = nested(first);

        it('renames only the first type when the cursor is on its field declaration', async () => {
          expect(await linesAfterRename(src, 0)).toEqual(firstLines);
        });

        it('renames only the first type when the cursor is on its usage', async () => {
          expect(await linesAfterRename(src, 1)).toEqual(firstLines);
        });

        it('renames only the second type when the cursor is on its field declaration', async () => {
          expect(await linesAfterRename(src, 2)).toEqual(secondLines);
        });

        it('renames only the second type when the cursor is on its usage', async () => {
          expect(await linesAfterRename(src, 3)).toEqual(secondLines);
        });

        it('prepareRename returns the second type declaration range', async () => {
          const at = positionOf(src, 'total', 2, 1);
          const result = await resolvePrepareRenameForField(
            makeRealHost(),
            makePort(),
            {
              textDocument: { uri: rootUri },
              position: at,
              content: src,
            },
          );
          expect(result?.placeholder).toBe('total');
          expect(result?.range.start.line).toBe(secondLines[0]);
        });
      });
    }

    it('never edits when two sibling nested types share the same leaf name', async () => {
      const src = [
        'public class Root {',
        '    public class Leaf {',
        '        public Integer total;',
        '        public void f() { total = 1; }',
        '    }',
        '    public class Leaf {',
        '        public Integer total;',
        '        public void g() { total = 2; }',
        '    }',
        '}',
      ].join('\n');
      for (const nth of [0, 1, 2, 3]) {
        expect(await linesAfterRename(src, nth)).toEqual([]);
      }
    });
  });
});
