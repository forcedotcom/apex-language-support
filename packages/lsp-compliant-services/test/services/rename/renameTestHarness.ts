/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { ApexSymbolManager } from '@salesforce/apex-lsp-parser-ast';
import type { WorkerAssistancePort } from '../../../src/services/assistance/WorkerAssistancePort';
import type { SymbolManagerHost } from '../../../src/services/cursor/cursorResolution';

/** A host backed by a REAL symbol manager (Stage 1 compiles req.content into it). */
export const makeRealHost = (): SymbolManagerHost & {
  symbolManager: ApexSymbolManager;
} => ({ symbolManager: new ApexSymbolManager() });

/** A fake assistance port; each method is a vi.fn the test can configure. */
export const makePort = (): {
  [K in keyof WorkerAssistancePort]: ReturnType<typeof vi.fn>;
} & WorkerAssistancePort =>
  ({
    transport: vi.fn().mockResolvedValue(null),
    findOccurrenceCandidates: vi.fn().mockResolvedValue({ candidates: [] }),
    checkMemberConflicts: vi.fn().mockResolvedValue({ conflict: false }),
    resolveMethodRenameFamily: vi.fn(),
  }) as never;

/**
 * LSP (0-based) position of the `nth` occurrence of `needle` in `source`,
 * shifted by `offset` characters. Test-only position arithmetic.
 */
export const positionOf = (
  source: string,
  needle: string,
  nth = 0,
  offset = 0,
): { line: number; character: number } => {
  let from = -1;
  for (let i = 0; i <= nth; i++) {
    from = source.indexOf(needle, from + 1);
    if (from < 0) throw new Error(`'${needle}' #${nth} not found`);
  }
  const before = source.slice(0, from);
  const line = before.split('\n').length - 1;
  return { line, character: from - (before.lastIndexOf('\n') + 1) + offset };
};
