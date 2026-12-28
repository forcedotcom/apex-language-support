/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { CompilerService } from '../../../src/parser/compilerService';
import { VisibilitySymbolListener } from '../../../src/parser/listeners/VisibilitySymbolListener';
import { SymbolTable } from '../../../src/types/symbol';
import type { SymbolReference } from '../../../src/types/symbolReference';

/**
 * Enriching an existing public-api table (LayerEnrichmentService) re-collects
 * every reference from the same parse tree. It must not stack them on the
 * references the table already holds: the result matches a fresh compile.
 */
const URI = 'file:///Enrich.cls';
const SOURCE = `public class Enrich {
  private Integer count;
  public Integer total { get; set; }
  public void run(Account acc) {
    Target.compute(1);
    Target t = new Target();
    t.doIt();
    List<Target> xs = new List<Target>();
    for (Target x : xs) { x.doIt(); }
    acc.save();
    count = count + 1;
  }
  private void helper() { Target.compute(2); }
  public class Inner { public void m() { Target.compute(3); } }
}`;
const FULL_LAYERS = ['protected', 'private', 'full'] as const;

const key = (r: SymbolReference): string => {
  const x = r.location.identifierRange;
  return `${r.name}|${r.context}|${x.startLine}:${x.startColumn}-${x.endLine}:${x.endColumn}`;
};

const duplicateCount = (table: SymbolTable): number => {
  const keys = table.getAllReferences().map(key);
  return keys.length - new Set(keys).size;
};

const options = { collectReferences: true, resolveReferences: true };

/** The production starting point: a public-api compile shipped over the wire. */
const publicApiFromWire = (): SymbolTable => {
  const table = new CompilerService().compile(
    SOURCE,
    URI,
    new VisibilitySymbolListener('public-api', new SymbolTable()),
    options,
  ).result as SymbolTable;
  return SymbolTable.fromSerializedData(
    JSON.parse(
      JSON.stringify({
        symbols: table.getAllSymbols(),
        references: table.getAllReferences(),
        hierarchicalReferences: table.getAllHierarchicalReferences(),
        occurrenceReferences: table.getOccurrenceReferences(),
        metadata: table.getMetadata(),
        fileUri: table.getFileUri(),
      }),
    ),
  );
};

describe('layered enrichment of an existing table', () => {
  const fresh = new CompilerService().compileLayered(
    SOURCE,
    URI,
    ['public-api', ...FULL_LAYERS],
    undefined,
    options,
  ).result as SymbolTable;

  it('re-derives the same reference multiset as a fresh compile', () => {
    const enriched = new CompilerService().compileLayered(
      SOURCE,
      URI,
      [...FULL_LAYERS],
      publicApiFromWire(),
      options,
    ).result as SymbolTable;

    expect(enriched.getAllReferences().map(key).sort()).toEqual(
      fresh.getAllReferences().map(key).sort(),
    );
    expect(duplicateCount(enriched)).toBe(duplicateCount(fresh));
  });

  it('is stable when enriched twice', () => {
    const service = new CompilerService();
    const once = service.compileLayered(
      SOURCE,
      URI,
      [...FULL_LAYERS],
      publicApiFromWire(),
      options,
    ).result as SymbolTable;
    const before = once.getAllReferences().length;
    const twice = service.compileLayered(
      SOURCE,
      URI,
      [...FULL_LAYERS],
      once,
      options,
    ).result as SymbolTable;
    // A fresh compile carries a few same-key duplicates of its own (not
    // introduced by enrichment); re-enriching must not add any.
    expect(new Set(twice.getAllReferences().map(key))).toEqual(
      new Set(once.getAllReferences().map(key)),
    );
    expect(twice.getAllReferences().length).toBeLessThanOrEqual(before);
  });

  it('keeps the position index consistent with the reference list', () => {
    const enriched = new CompilerService().compileLayered(
      SOURCE,
      URI,
      [...FULL_LAYERS],
      publicApiFromWire(),
      options,
    ).result as SymbolTable;
    for (const ref of enriched.getAllReferences()) {
      const r = ref.location.identifierRange;
      const atEnd = enriched.getReferencesEndingAtPosition(
        r.endLine,
        r.endColumn,
      );
      expect(atEnd.filter((x) => key(x) === key(ref)).length).toBe(
        enriched.getAllReferences().filter((x) => key(x) === key(ref)).length,
      );
    }
  });

  it('keeps existing references when references are not collected', () => {
    const existing = publicApiFromWire();
    const before = existing.getAllReferences().length;
    new CompilerService().compileLayered(
      SOURCE,
      URI,
      [...FULL_LAYERS],
      existing,
      {},
    );
    expect(existing.getAllReferences().length).toBeGreaterThanOrEqual(before);
  });

  it('keeps body references of a full table when a lower layer set is applied', () => {
    const service = new CompilerService();
    const full = service.compileLayered(
      SOURCE,
      URI,
      ['public-api', ...FULL_LAYERS],
      undefined,
      options,
    ).result as SymbolTable;
    const before = new Set(full.getAllReferences().map(key));
    const after = service.compileLayered(
      SOURCE,
      URI,
      ['public-api', 'protected', 'private'],
      full,
      options,
    ).result as SymbolTable;
    for (const k of before) {
      expect(new Set(after.getAllReferences().map(key))).toContain(k);
    }
  });
});
