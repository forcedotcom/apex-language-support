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
 * Local rename/prepareRename in anonymous Apex (`.apex`) scripts. The script is
 * parsed as a block wrapped in a synthetic `{ }`, so line-1 columns must be
 * compensated for or edits would corrupt the first line.
 */
describe('local rename in anonymous Apex (.apex)', () => {
  const uri = 'file:///test/Script.apex';
  const source = [
    'Integer count = 1;',
    'count = count + 1;',
    'System.debug(count);',
    'for (Integer i = 0; i < 3; i++) { count += i; }',
  ].join('\n');

  const service = new RenameProcessingService(getLogger(), {} as any);
  const req = (line: number, character: number, newName: string) => ({
    textDocument: { uri },
    position: { line, character },
    newName,
    content: source,
  });
  const range = (line: number, start: number, end: number) => ({
    start: { line, character: start },
    end: { line, character: end },
  });

  it('renames every occurrence with exact ranges, from the line-1 declaration', async () => {
    const result = (await service.resolveRename(req(0, 9, 'total'))) as any;

    const edits = result.changes[uri];
    expect(edits.every((e: any) => e.newText === 'total')).toBe(true);
    expect(edits.map((e: any) => e.range)).toEqual(
      expect.arrayContaining([
        range(0, 8, 13),
        range(1, 0, 5),
        range(1, 8, 13),
        range(2, 13, 18),
        range(3, 34, 39),
      ]),
    );
    expect(edits).toHaveLength(5);
  });

  it('renames the same local from a later usage', async () => {
    const result = (await service.resolveRename(req(2, 14, 'total'))) as any;
    expect(result.changes[uri]).toHaveLength(5);
  });

  it('renames a loop-scoped local without touching the outer local', async () => {
    const result = (await service.resolveRename(req(3, 13, 'idx'))) as any;

    expect(result.changes[uri].map((e: any) => e.range)).toEqual([
      range(3, 13, 14),
      range(3, 20, 21),
      range(3, 27, 28),
      range(3, 43, 44),
    ]);
  });

  it('prepareRename returns a range containing the cursor with placeholder', async () => {
    const result = (await service.resolvePrepareRename({
      textDocument: { uri },
      position: { line: 0, character: 9 },
      content: source,
    })) as any;

    expect(result).toEqual({ range: range(0, 8, 13), placeholder: 'count' });
  });

  it('returns an error result for an invalid newName', async () => {
    const result = (await service.resolveRename(req(0, 9, '1bad'))) as any;
    expect(result.error).toBeDefined();
    expect(result.error.message).toEqual(expect.any(String));
  });
});
