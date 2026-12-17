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
import { SymbolTable } from '../../src/types/symbol';
import type { SymbolReference } from '../../src/types/symbolReference';

/**
 * Pool ingests (ResolveDepUris, QuerySymbolByName, ResolveDependentUris)
 * deliberately omit occurrence references. A same-version merge of such a
 * table over one that holds them must not drop the method-body call sites.
 */
const URI = 'file:///Caller.cls';
const SOURCE = `public class Caller {
  public void run() {
    Target.compute(1);
  }
}`;
const TARGET = { name: 'compute', kind: 'method' } as const;

const compilePublicApi = (collectBodyOccurrences = true): SymbolTable =>
  new CompilerService().compile(
    SOURCE,
    URI,
    new VisibilitySymbolListener('public-api', new SymbolTable()),
    {
      collectReferences: true,
      resolveReferences: true,
      collectBodyOccurrences,
    },
  ).result as SymbolTable;

const compileFull = (): SymbolTable =>
  new CompilerService().compile(
    SOURCE,
    URI,
    new FullSymbolCollectorListener(new SymbolTable()),
    { collectReferences: true, resolveReferences: true },
  ).result as SymbolTable;

const key = (r: SymbolReference): string => {
  const x = r.location.identifierRange;
  return `${r.name}|${r.context}|${x.startLine}:${x.startColumn}-${x.endLine}:${x.endColumn}`;
};

const register = async (
  manager: ApexSymbolManager,
  table: SymbolTable,
  version?: number,
): Promise<SymbolTable> => {
  await Effect.runPromise(manager.addSymbolTable(table, URI, version));
  return manager.getSymbolTableForFile(URI)!;
};

const found = (table: SymbolTable): number =>
  findOccurrencesInFile(table, URI, TARGET).length;

describe('occurrence references across registerSymbolTable merges', () => {
  it('keeps occurrences when a same-version table without them merges in', async () => {
    const manager = new ApexSymbolManager();
    const first = await register(manager, compilePublicApi(), 1);
    expect(found(first)).toBe(1);

    const stripped = compilePublicApi(false);
    expect(stripped.getOccurrenceReferences()).toEqual([]);
    const merged = await register(manager, stripped);
    expect(found(merged)).toBe(1);
  });

  it('does not carry occurrences over a newer version (replace)', async () => {
    const manager = new ApexSymbolManager();
    await register(manager, compilePublicApi(), 1);
    const replaced = await register(manager, compilePublicApi(false), 2);
    expect(replaced.getOccurrenceReferences()).toEqual([]);
  });

  it('does not carry occurrences through the newer-version incomplete-parse merge', async () => {
    const manager = new ApexSymbolManager();
    await register(manager, compilePublicApi(), 1);
    const incomplete = compilePublicApi(false);
    incomplete.setMetadata({ parseCompleteness: 'incomplete' });
    const merged = await register(manager, incomplete, 2);
    expect(merged.getOccurrenceReferences()).toEqual([]);
  });

  it('leaves occurrences empty for a full incoming table; main references hold the call', async () => {
    const manager = new ApexSymbolManager();
    await register(manager, compilePublicApi(), 1);
    const merged = await register(manager, compileFull());
    expect(merged.getOccurrenceReferences()).toEqual([]);
    expect(merged.getAllReferences().map((r) => r.name)).toContain('compute');
    expect(found(merged)).toBe(1);
  });

  it('keeps the call when a below-full table merges over a full one', async () => {
    const manager = new ApexSymbolManager();
    const full = await register(manager, compileFull(), 1);
    expect(found(full)).toBe(1);
    const merged = await register(manager, compilePublicApi(false));
    expect(found(merged)).toBe(1);
  });

  it('does not duplicate occurrences the incoming table already holds', async () => {
    const manager = new ApexSymbolManager();
    await register(manager, compilePublicApi(), 1);
    const merged = await register(manager, compilePublicApi());
    const keys = merged.getOccurrenceReferences().map(key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(found(merged)).toBe(1);
    const mainKeys = new Set(merged.getAllReferences().map(key));
    expect(keys.filter((k) => mainKeys.has(k))).toEqual([]);
  });
});
