/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { Effect } from 'effect';
import { CompilerService } from '../../src/parser/compilerService';
import { FullSymbolCollectorListener } from '../../src/parser/listeners/FullSymbolCollectorListener';
import { VisibilitySymbolListener } from '../../src/parser/listeners/VisibilitySymbolListener';
import { ApexSymbolManager } from '../../src/symbols/ApexSymbolManager';
import { findOccurrencesInFile } from '../../src/symbols/ops/findOccurrencesInFile';
import { resolveDependentUris } from '../../src/symbols/ops/resolveDependentUris';
import { SymbolTable } from '../../src/types/symbol';
import type { SymbolReference } from '../../src/types/symbolReference';

/**
 * Method-body call sites a public-api (Visibility) compile records for
 * find-references live in separate occurrence storage, so the main reference
 * list (reverse index, cross-file resolution, hover, other wire consumers)
 * is exactly what it was without the body pass.
 */
const CALLER_URI = 'file:///Caller.cls';
const CALLER = `public class Caller {
  public void run(Account acc) {
    Account local = new Account();
    local.save();
    acc.save();
    Target.compute(1);
  }
}`;

const compilePublicApi = (
  source: string,
  uri: string,
  collectBodyOccurrences?: boolean,
): SymbolTable => {
  const result = new CompilerService().compile(
    source,
    uri,
    new VisibilitySymbolListener('public-api', new SymbolTable()),
    {
      collectReferences: true,
      resolveReferences: true,
      ...(collectBodyOccurrences === undefined
        ? {}
        : { collectBodyOccurrences }),
    },
  );
  return result.result as SymbolTable;
};

const key = (r: SymbolReference): string => {
  const x = r.location.identifierRange;
  return `${r.name}|${r.context}|${x.startLine}:${x.startColumn}-${x.endLine}:${x.endColumn}`;
};

describe('occurrence reference storage', () => {
  it('keeps main references identical with the body pass on or off', () => {
    const on = compilePublicApi(CALLER, CALLER_URI, true);
    const off = compilePublicApi(CALLER, CALLER_URI, false);
    expect(on.getAllReferences().map(key)).toEqual(
      off.getAllReferences().map(key),
    );
    expect(on.getOccurrenceReferences().length).toBeGreaterThan(0);
    expect(off.getOccurrenceReferences()).toEqual([]);
  });

  it('does not index occurrence references by position', () => {
    const table = compilePublicApi(CALLER, CALLER_URI);
    const occurrence = table
      .getOccurrenceReferences()
      .find((r) => r.name === 'compute')!;
    const end = occurrence.location.identifierRange;
    expect(
      table.getReferencesEndingAtPosition(end.endLine, end.endColumn).map(key),
    ).not.toContain(key(occurrence));
    expect(table.getAllReferences().map((r) => r.name)).not.toContain(
      'compute',
    );
  });

  it('still reports body call sites through findOccurrencesInFile', () => {
    const publicApi = compilePublicApi(CALLER, CALLER_URI);
    const full = new CompilerService().compile(
      CALLER,
      CALLER_URI,
      new FullSymbolCollectorListener(new SymbolTable()),
      { collectReferences: true, resolveReferences: true },
    ).result as SymbolTable;
    for (const target of [
      { name: 'compute', kind: 'method' },
      { name: 'save', kind: 'method' },
      { name: 'Target', kind: 'class' },
    ]) {
      const ranges = (t: SymbolTable) =>
        findOccurrencesInFile(t, CALLER_URI, target)
          .map((m) => JSON.stringify(m.identifierRange))
          .sort();
      expect(ranges(publicApi)).toEqual(ranges(full));
      expect(ranges(publicApi).length).toBeGreaterThan(0);
    }
  });

  it('round-trips occurrence references through fromSerializedData', () => {
    const table = compilePublicApi(CALLER, CALLER_URI);
    const wire = JSON.parse(
      JSON.stringify({
        symbols: table.getAllSymbols(),
        references: table.getAllReferences(),
        hierarchicalReferences: table.getAllHierarchicalReferences(),
        occurrenceReferences: table.getOccurrenceReferences(),
        metadata: table.getMetadata(),
        fileUri: table.getFileUri(),
      }),
    );
    const restored = SymbolTable.fromSerializedData(wire);
    expect(restored.getOccurrenceReferences().map(key)).toEqual(
      table.getOccurrenceReferences().map(key),
    );
    expect(SymbolTable.fromJSON(wire).getOccurrenceReferences().length).toBe(
      table.getOccurrenceReferences().length,
    );
    expect(restored.getAllReferences().map(key)).toEqual(
      table.getAllReferences().map(key),
    );
  });

  describe('compileLayered', () => {
    const layered = (
      layers: Parameters<CompilerService['compileLayered']>[2],
      existing?: SymbolTable,
    ) =>
      new CompilerService().compileLayered(
        CALLER,
        CALLER_URI,
        layers,
        existing,
        { collectReferences: true, resolveReferences: true },
      ).result as SymbolTable;

    it('clears occurrence references once full detail holds them in the main list', () => {
      const enriched = layered(
        ['public-api', 'protected', 'private', 'full'],
        compilePublicApi(CALLER, CALLER_URI),
      );
      expect(enriched.getOccurrenceReferences()).toEqual([]);
      expect(enriched.getAllReferences().map((r) => r.name)).toContain(
        'compute',
      );
    });

    it('re-derives occurrence references below full detail', () => {
      const table = layered(['public-api', 'protected', 'private']);
      expect(table.getOccurrenceReferences().map((r) => r.name)).toContain(
        'compute',
      );
      expect(table.getAllReferences().map((r) => r.name)).not.toContain(
        'compute',
      );
    });
  });

  describe('dependents', () => {
    const TARGET_URI = 'file:///Target.cls';
    const BODY_ONLY_URI = 'file:///BodyOnly.cls';
    const sources: Record<string, string> = {
      [TARGET_URI]:
        'public class Target { public static Integer compute(Integer n) { return n; } }',
      [BODY_ONLY_URI]:
        'public class BodyOnly { public void run() { Target.compute(1); } }',
    };

    const dependentsAfterResolve = async (
      collectBodyOccurrences: boolean,
    ): Promise<string[]> => {
      const manager = new ApexSymbolManager();
      for (const [uri, source] of Object.entries(sources)) {
        const table = compilePublicApi(source, uri, collectBodyOccurrences);
        await Effect.runPromise(manager.addSymbolTable(table, uri));
      }
      await Effect.runPromise(
        manager.resolveCrossFileReferencesForFile(BODY_ONLY_URI),
      );
      const { entries } = await resolveDependentUris(manager, TARGET_URI);
      return Object.keys(entries).sort();
    };

    it('does not pull body-only callers into the dependent set', async () => {
      expect(await dependentsAfterResolve(true)).toEqual(
        await dependentsAfterResolve(false),
      );
    });

    it('omits occurrence references from dependent entries (never read on the pool)', async () => {
      const depUri = 'file:///Dep.cls';
      const manager = new ApexSymbolManager();
      for (const [uri, source] of Object.entries({
        [TARGET_URI]: sources[TARGET_URI],
        [depUri]:
          'public class Dep { Target t; public void run() { Target.compute(1); } }',
      })) {
        await Effect.runPromise(
          manager.addSymbolTable(compilePublicApi(source, uri), uri),
        );
      }
      await Effect.runPromise(
        manager.resolveCrossFileReferencesForFile(depUri),
      );
      const { entries } = await resolveDependentUris(manager, TARGET_URI);
      expect(Object.keys(entries)).toEqual([depUri]);
      expect(entries[depUri]).not.toHaveProperty('occurrenceReferences');
      // Main references still travel: they feed the reverse index on the pool.
      expect(entries[depUri].references.length).toBeGreaterThan(0);
    });
  });
});
