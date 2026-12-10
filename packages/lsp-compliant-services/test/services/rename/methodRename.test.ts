/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { Effect } from 'effect';
import {
  resolveMethodRename,
  resolvePrepareRenameForMethod,
} from '../../../src/services/rename/methodRename';
import type { SymbolManagerHost } from '../../../src/services/cursor/cursorResolution';
import { makePort, makeRealHost, positionOf } from './renameTestHarness';

const uri = 'file:///Foo.cls';

const rename = (
  svc: SymbolManagerHost,
  port: ReturnType<typeof makePort>,
  source: string,
  at: { line: number; character: number },
  newName: string,
  documentUri = uri,
) =>
  resolveMethodRename(svc, port, {
    textDocument: { uri: documentUri },
    position: at,
    content: source,
    newName,
  });

const errorOf = (result: unknown): { code: number; message: string } =>
  (result as { error: { code: number; message: string } }).error;

describe('resolveMethodRename (W-24133328)', () => {
  describe('empty signature slot', () => {
    it("declines when a parameter type slot of the renamed method's signature is empty", async () => {
      // A real parse cannot produce an empty type, so use a minimal fake manager.
      const identifierRange = {
        startLine: 1,
        startColumn: 12,
        endLine: 1,
        endColumn: 13,
      };
      const method = {
        id: 'm1',
        name: 'm',
        kind: 'method',
        fileUri: uri,
        parameters: [{ type: { name: '', originalTypeString: '' } }],
        modifiers: { visibility: 'public', isStatic: false },
        location: { identifierRange },
      };
      const symbolManager = {
        getReferencesAtPosition: vi.fn().mockResolvedValue([]),
        getSymbolAtPosition: vi.fn().mockResolvedValue(method),
        getContainingType: vi
          .fn()
          .mockResolvedValue({ fqn: 'Foo', name: 'Foo' }),
        getSymbolTableForFile: vi.fn().mockResolvedValue(undefined),
        addSymbolTable: vi.fn().mockReturnValue(Effect.void),
      };
      const port = makePort();
      const result = await resolveMethodRename(
        { symbolManager } as never,
        port,
        {
          textDocument: { uri },
          position: { line: 0, character: 12 },
          content: 'public class Foo { public void m(Integer a) {} }',
          newName: 'n',
        },
      );
      expect(errorOf(result).code).toBe(-32600);
      expect(errorOf(result).message).toContain('could not be resolved');
      expect(port.checkMemberConflicts).not.toHaveBeenCalled();
      expect(port.resolveMethodRenameFamily).not.toHaveBeenCalled();
    });
  });

  describe('local fallback when checkMemberConflicts is unavailable', () => {
    const classWith = (
      alphaParam: string,
      betaParam: string,
      head = 'public class Foo',
    ) =>
      `${head} {\n    public void alpha(${alphaParam} a) { }\n    public void beta(${betaParam} a) { }\n}`;

    const renameAlphaToBeta = async (source: string) => {
      const svc = makeRealHost();
      const port = makePort();
      port.checkMemberConflicts.mockRejectedValue(new Error('unavailable'));
      const result = await rename(
        svc,
        port,
        source,
        positionOf(source, 'alpha', 0, 1),
        'beta',
      );
      return { result, port };
    };

    it('declines a same-signature same-type collision', async () => {
      const { result, port } = await renameAlphaToBeta(
        classWith('Integer', 'Integer'),
      );
      expect(errorOf(result).code).toBe(-32600);
      expect(errorOf(result).message).toContain('same signature');
      expect(port.resolveMethodRenameFamily).not.toHaveBeenCalled();
    });

    it('declines a same-type collision spelled with a qualified param type', async () => {
      const { result, port } = await renameAlphaToBeta(
        classWith('String', 'System.String'),
      );
      expect(errorOf(result).code).toBe(-32600);
      expect(errorOf(result).message).toContain('same signature');
      expect(port.resolveMethodRenameFamily).not.toHaveBeenCalled();
    });

    it('proceeds past the local check for a different-signature overload', async () => {
      const source = classWith('Integer', 'String');
      const svc = makeRealHost();
      const port = makePort();
      port.checkMemberConflicts.mockRejectedValue(new Error('unavailable'));
      port.resolveMethodRenameFamily.mockImplementation(async (params) => ({
        familyFqns: [params.definingTypeFqn],
        overrideSites: [{ typeFqn: params.definingTypeFqn, fileUri: uri }],
      }));
      const result = await rename(
        svc,
        port,
        source,
        positionOf(source, 'alpha', 0, 1),
        'beta',
      );
      const edits = (result as { changes: Record<string, unknown[]> }).changes[
        uri
      ];
      expect(edits).toHaveLength(1);
      expect(edits[0]).toMatchObject({
        range: { start: { line: 1, character: 16 } },
        newText: 'beta',
      });
    });

    it('declines when the declaring type can participate in a hierarchy', async () => {
      const { result } = await renameAlphaToBeta(
        classWith('Integer', 'String', 'public virtual class Foo'),
      );
      expect(errorOf(result).code).toBe(-32600);
      expect(errorOf(result).message).toContain(
        'participates in a class hierarchy',
      );
    });
  });

  describe('unsafe occurrences', () => {
    const source =
      'public class Foo {\n    public void alpha(Integer a) { }\n}';
    const run = async (
      family: { overrideSites: Array<{ typeFqn: string; fileUri: string }> },
      candidates: Array<{ uri: string; content: string }>,
    ) => {
      const svc = makeRealHost();
      const port = makePort();
      port.resolveMethodRenameFamily.mockImplementation(async (params) => ({
        familyFqns: [params.definingTypeFqn],
        ...family,
      }));
      port.findOccurrenceCandidates.mockResolvedValue({ candidates });
      return rename(
        svc,
        port,
        source,
        positionOf(source, 'alpha', 0, 1),
        'beta',
      );
    };
    const ownSite = (uriOf = uri) => ({ typeFqn: 'Foo', fileUri: uriOf });

    it("declines when an override-site declaration file's content is unavailable", async () => {
      const result = await run(
        {
          overrideSites: [
            ownSite(),
            { typeFqn: 'Other', fileUri: 'file:///Other.cls' },
          ],
        },
        [],
      );
      expect(errorOf(result).message).toContain(
        'override-declaration-content-unavailable',
      );
    });

    it('declines when a candidate mentioning the method does not parse cleanly', async () => {
      const result = await run({ overrideSites: [ownSite()] }, [
        {
          uri: 'file:///Broken.cls',
          content: 'public class Broken { void x() { alpha( } ',
        },
      ]);
      expect(errorOf(result).message).toContain('candidate-parse-incomplete');
    });

    it('ignores an unparseable candidate that never mentions the method', async () => {
      const result = await run({ overrideSites: [ownSite()] }, [
        {
          uri: 'file:///Broken.cls',
          content: 'public class Broken { void x() { other( } ',
        },
      ]);
      expect((result as { changes?: unknown }).changes).toBeDefined();
    });
  });

  describe('prepareRename resolves cursor references once', () => {
    const source =
      'public class Foo {\n    public void alpha() { }\n    public void caller() {\n        alpha();\n    }\n}';

    const prepare = async (at: { line: number; character: number }) => {
      const svc = makeRealHost();
      const spy = vi.spyOn(svc.symbolManager, 'getReferencesAtPosition');
      const result = await resolvePrepareRenameForMethod(svc, makePort(), {
        textDocument: { uri },
        position: at,
        content: source,
      });
      // Stage 1 and the other lookups run before the spy is observed; count
      // only calls issued for the cursor position of this request.
      const atCursor = spy.mock.calls.filter(
        ([, p]) => p.line === at.line + 1 && p.character === at.character,
      );
      return { result, calls: atCursor.length };
    };

    // On a DECLARATION cursor there is no parser reference, so the one
    // remaining lookup is the explicit one plus the lookup getSymbolAtPosition
    // performs internally (2 total; it was 4 before the cursor reference was
    // threaded through). On a call cursor the explicit lookup is the only one.
    it('returns the declaration range without repeating the reference lookup for a declaration cursor', async () => {
      const at = positionOf(source, 'alpha', 0, 1);
      const { result, calls } = await prepare(at);
      expect(result?.placeholder).toBe('alpha');
      expect(result?.range).toEqual({
        start: { line: 1, character: 16 },
        end: { line: 1, character: 21 },
      });
      expect(calls).toBe(2);
    });

    it('returns the usage range with a single lookup for a call cursor', async () => {
      const at = positionOf(source, 'alpha', 1, 1);
      const { result, calls } = await prepare(at);
      expect(result?.range).toEqual({
        start: { line: 3, character: 8 },
        end: { line: 3, character: 13 },
      });
      expect(calls).toBe(1);
    });
  });
});
