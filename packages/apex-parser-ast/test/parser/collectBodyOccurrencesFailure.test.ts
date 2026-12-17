/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { vi } from 'vitest';
import { CompilerService } from '../../src/parser/compilerService';
import { BlockContentListener } from '../../src/parser/listeners/BlockContentListener';
import { VisibilitySymbolListener } from '../../src/parser/listeners/VisibilitySymbolListener';
import { SymbolTable } from '../../src/types/symbol';
import type { SymbolReference } from '../../src/types/symbolReference';

/**
 * The references-only body pass is best-effort: a failure there must degrade
 * find-references (flagged table, no occurrences) rather than fail the whole
 * compile and leave the data owner without a table for the file.
 */
const URI = 'file:///Caller.cls';
const SOURCE = `public class Caller {
  public Target held;
  public void run() {
    Target.compute(1);
  }
}`;
const OPTIONS = { collectReferences: true, resolveReferences: true } as const;

const key = (r: SymbolReference): string => {
  const x = r.location.identifierRange;
  return `${r.name}|${r.context}|${x.startLine}:${x.startColumn}-${x.endLine}:${x.endColumn}`;
};

const compilePublicApi = (collectBodyOccurrences?: boolean) =>
  new CompilerService().compile(
    SOURCE,
    URI,
    new VisibilitySymbolListener('public-api', new SymbolTable()),
    {
      ...OPTIONS,
      ...(collectBodyOccurrences === undefined
        ? {}
        : { collectBodyOccurrences }),
    },
  );

const failBodyPassOnce = () =>
  vi
    .spyOn(BlockContentListener.prototype, 'setCurrentFileUri')
    .mockImplementationOnce(() => {
      throw new Error('injected body pass failure');
    });

describe('collectBodyOccurrences failure handling', () => {
  afterEach(() => vi.restoreAllMocks());

  it('marks occurrences complete after a successful body pass', () => {
    const table = compilePublicApi().result as SymbolTable;
    expect(table.getOccurrenceReferences().length).toBeGreaterThan(0);
    expect(table.getMetadata().occurrencesIncomplete).toBe(false);
  });

  it('compile() still returns the table, flagged, when the body pass throws', () => {
    const reference = compilePublicApi(false);
    failBodyPassOnce();
    const failed = compilePublicApi();

    expect(failed.result).toBeInstanceOf(SymbolTable);
    const table = failed.result as SymbolTable;
    const expected = reference.result as SymbolTable;
    expect(table.getAllSymbols().length).toBe(expected.getAllSymbols().length);
    expect(table.getAllSymbols().length).toBeGreaterThan(0);
    expect(failed.errors.length).toBe(reference.errors.length);
    expect(table.getAllReferences().map(key)).toEqual(
      expected.getAllReferences().map(key),
    );
    expect(table.getOccurrenceReferences()).toEqual([]);
    expect(table.getMetadata().occurrencesIncomplete).toBe(true);
    // Parse completeness is untouched: registration must not treat this as a
    // hard-incomplete parse.
    expect(table.getMetadata().parseCompleteness).toBe(
      expected.getMetadata().parseCompleteness,
    );
  });

  describe('compileLayered', () => {
    const layered = (
      layers: Parameters<CompilerService['compileLayered']>[2],
      existing?: SymbolTable,
    ) =>
      new CompilerService().compileLayered(
        SOURCE,
        URI,
        layers,
        existing,
        OPTIONS,
      );

    it('below full, a throwing body pass keeps the enriched table with no occurrences', () => {
      const fresh = layered(['public-api', 'protected', 'private']);
      const freshTable = fresh.result as SymbolTable;
      const existing = compilePublicApi().result as SymbolTable;
      expect(existing.getOccurrenceReferences().length).toBeGreaterThan(0);

      failBodyPassOnce();
      const enriched = layered(
        ['public-api', 'protected', 'private'],
        existing,
      );
      const table = enriched.result as SymbolTable;

      expect(table.getAllReferences().map(key)).toEqual(
        freshTable.getAllReferences().map(key),
      );
      expect(table.getAllReferences().length).toBeGreaterThan(0);
      expect(table.getOccurrenceReferences()).toEqual([]);
      expect(table.getMetadata().occurrencesIncomplete).toBe(true);
    });

    it('a later full-detail pass clears the flag', () => {
      const existing = compilePublicApi().result as SymbolTable;
      failBodyPassOnce();
      const flagged = layered(['public-api', 'protected', 'private'], existing)
        .result as SymbolTable;
      expect(flagged.getMetadata().occurrencesIncomplete).toBe(true);

      const full = layered(
        ['public-api', 'protected', 'private', 'full'],
        flagged,
      ).result as SymbolTable;
      expect(full.getMetadata().occurrencesIncomplete).toBe(false);
    });

    it('a later successful below-full pass clears the flag', () => {
      failBodyPassOnce();
      const flagged = layered(['public-api', 'protected'])
        .result as SymbolTable;
      expect(flagged.getMetadata().occurrencesIncomplete).toBe(true);
      const again = layered(['public-api', 'protected', 'private'], flagged)
        .result as SymbolTable;
      expect(again.getMetadata().occurrencesIncomplete).toBe(false);
      expect(again.getOccurrenceReferences().length).toBeGreaterThan(0);
    });
  });
});
