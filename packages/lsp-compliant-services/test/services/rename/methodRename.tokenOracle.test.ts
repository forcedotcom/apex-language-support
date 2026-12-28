/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

// Pass-through wrappers so a test can forge a mis-ranged parser reference.
const forge = vi.hoisted(() => ({
  callShift: 0,
  declShift: 0,
}));

vi.mock('@salesforce/apex-lsp-parser-ast', async (importOriginal) => {
  const actual =
    (await importOriginal()) as typeof import('@salesforce/apex-lsp-parser-ast');
  return {
    ...actual,
    findMethodOccurrences: (
      ...args: Parameters<typeof actual.findMethodOccurrences>
    ) => {
      const result = actual.findMethodOccurrences(...args);
      if (forge.callShift === 0) return result;
      return {
        ...result,
        occurrences: result.occurrences.map((o) => ({
          ...o,
          identifierRange: {
            ...o.identifierRange,
            startColumn: o.identifierRange.startColumn + forge.callShift,
            endColumn: o.identifierRange.endColumn + forge.callShift,
          },
        })),
      };
    },
  };
});

vi.mock(
  '../../../src/services/cursor/cursorResolution',
  async (importOriginal) => {
    const actual =
      (await importOriginal()) as typeof import('../../../src/services/cursor/cursorResolution');
    return {
      ...actual,
      methodDeclarationRangeFromParse: (
        ...args: Parameters<typeof actual.methodDeclarationRangeFromParse>
      ) => {
        const range = actual.methodDeclarationRangeFromParse(...args);
        if (!range || forge.declShift === 0) return range;
        return {
          ...range,
          startColumn: range.startColumn + forge.declShift,
          endColumn: range.endColumn + forge.declShift,
        };
      },
    };
  },
);

import { resolveMethodRename } from '../../../src/services/rename/methodRename';
import { makePort, makeRealHost, positionOf } from './renameTestHarness';

/**
 * PR #915 review C4: field and local rename gained a lexer-token oracle, method
 * rename did not. Every edit range (call sites AND override declarations) must
 * be exactly an identifier token spelling the method, or the rename declines.
 */
describe('method rename token oracle (PR #915 review C4)', () => {
  const uri = 'file:///Svc.cls';
  const source = [
    'public class Svc {',
    '    public Integer calc(Integer a) { return a; }',
    '    public void caller() { calc(1); }',
    '}',
  ].join('\n');

  const rename = () => {
    const port = makePort();
    port.resolveMethodRenameFamily.mockImplementation(async (params) => ({
      familyFqns: [params.definingTypeFqn],
      overrideSites: [{ typeFqn: params.definingTypeFqn, fileUri: uri }],
    }));
    port.findOccurrenceCandidates.mockResolvedValue({
      candidates: [{ uri, content: source }],
    });
    return resolveMethodRename(makeRealHost(), port, {
      textDocument: { uri },
      position: positionOf(source, 'calc', 0, 1),
      content: source,
      newName: 'sum',
    }) as Promise<any>;
  };

  afterEach(() => {
    forge.callShift = 0;
    forge.declShift = 0;
  });

  it('control: genuine token ranges rename the declaration and the call', async () => {
    const result = await rename();
    expect(result.error).toBeUndefined();
    expect(result.changes[uri]).toHaveLength(2);
  });

  it('declines when a call-site range is not on the method token', async () => {
    forge.callShift = 1;
    const result = await rename();
    expect(result.changes).toBeUndefined();
    expect(result.error.message).toMatch(/edit-range-off-token/);
  });

  it('declines when an override declaration range is not on the method token', async () => {
    forge.declShift = 1;
    const result = await rename();
    expect(result.changes).toBeUndefined();
    expect(result.error.message).toMatch(/edit-range-off-token/);
  });
});
