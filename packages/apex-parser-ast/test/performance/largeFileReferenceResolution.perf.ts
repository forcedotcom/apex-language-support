/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { readFileSync } from 'node:fs';
import { Effect } from 'effect';
import { describe, it } from 'vitest';

import { CompilerService } from '../../src/parser/compilerService';
import { ApexSymbolCollectorListener } from '../../src/parser/listeners/ApexSymbolCollectorListener';
import { VisibilitySymbolListener } from '../../src/parser/listeners/VisibilitySymbolListener';
import { ApexReferenceResolver } from '../../src/parser/references/ApexReferenceResolver';
import { SymbolTable } from '../../src/types/symbol';
import { ApexSymbolManager } from '../../src/symbols/ApexSymbolManager';
import type { SerializedSymbolTableData } from '../../src/types/symbol';

const fixtureUrl = new URL(
  '../fixtures/performance/large-files/HugeService.cls',
  import.meta.url,
);
const source = readFileSync(fixtureUrl, 'utf8');
const isCI = process.env.CI === 'true';
const isQuick = process.env.QUICK === 'true';
const benchmarkOptions = isCI
  ? { time: 30_000, warmupTime: 10_000, iterations: 5, warmupIterations: 1 }
  : isQuick
    ? { time: 1_000, warmupTime: 100, iterations: 1, warmupIterations: 1 }
    : { time: 6_000, warmupTime: 2_000, iterations: 2, warmupIterations: 1 };

const collectReferences = (): SymbolTable => {
  const table = new SymbolTable();
  new CompilerService().compile(
    source,
    fixtureUrl.toString(),
    new VisibilitySymbolListener('public-api', table),
    {
      includeComments: false,
      collectReferences: true,
      resolveReferences: false,
    },
  );
  return table;
};

const crossFileTargetSource = `
public class CrossFileTarget {
  public static CrossFileTarget create() { return new CrossFileTarget(); }
  public String value() { return 'value'; }
}`;

const crossFileCallerSource = `
public class HugeServiceCrossFileCaller {
${Array.from(
  { length: 300 },
  (_, index) =>
    `  public CrossFileTarget field${index};\n  public List<CrossFileTarget> genericField${index};`,
).join('\n')}
  public void resolveAll() {
${Array.from(
  { length: 300 },
  (_, index) =>
    `    CrossFileTarget local${index} = CrossFileTarget.create();\n    String value${index} = local${index}.value();`,
).join('\n')}
  }
}`;

const compileFullTable = (source: string, uri: string): SymbolTable => {
  const table = new SymbolTable();
  const result = new CompilerService().compile(
    source,
    uri,
    new ApexSymbolCollectorListener(table, 'full'),
    {
      includeComments: false,
      collectReferences: true,
      resolveReferences: true,
    },
  );
  const compiled = result.result as SymbolTable;
  compiled.setMetadata({ fileUri: uri, documentVersion: 1 });
  return compiled;
};

type WireSymbolTable = SerializedSymbolTableData & { fileUri: string };

const serializeTable = (table: SymbolTable): WireSymbolTable => ({
  symbols: table.getAllSymbols(),
  references: table.getAllReferences(),
  hierarchicalReferences: table.getAllHierarchicalReferences(),
  occurrenceReferences: table.getOccurrenceReferences(),
  metadata: table.getMetadata(),
  fileUri: table.getFileUri(),
});

const createCrossFileResolutionManager = async (
  targetWire: string,
  callerWire: string,
): Promise<{
  manager: ApexSymbolManager;
  callerUri: string;
}> => {
  const target = SymbolTable.fromSerializedData(
    JSON.parse(targetWire) as WireSymbolTable,
  );
  const caller = SymbolTable.fromSerializedData(
    JSON.parse(callerWire) as WireSymbolTable,
  );
  const manager = new ApexSymbolManager();
  await Effect.runPromise(manager.addSymbolTable(target, target.getFileUri()));
  await Effect.runPromise(manager.addSymbolTable(caller, caller.getFileUri()));
  return { manager, callerUri: caller.getFileUri() };
};

describe('Large clean-file reference resolution benchmarks', () => {
  const crossFileTargetWire = JSON.stringify(
    serializeTable(
      compileFullTable(
        crossFileTargetSource,
        'file:///perf/CrossFileTarget.cls',
      ),
    ),
  );
  const crossFileCallerWire = JSON.stringify(
    serializeTable(
      compileFullTable(
        crossFileCallerSource,
        'file:///perf/HugeServiceCrossFileCaller.cls',
      ),
    ),
  );

  it(
    'benchmarks HugeService same-file reference resolution',
    async ({ bench }) => {
      let table: SymbolTable | undefined;
      await bench(
        'HugeService same-file resolution',
        {
          beforeEach: () => {
            table = collectReferences();
          },
        },
        () => {
          if (!table)
            throw new Error('Benchmark symbol table was not initialized');
          new ApexReferenceResolver().resolveSameFileReferences(
            table,
            fixtureUrl.toString(),
          );
        },
      ).run(benchmarkOptions);
    },
    benchmarkOptions.time + benchmarkOptions.warmupTime + 60_000,
  );

  it(
    'benchmarks HugeService full compilation',
    async ({ bench }) => {
      await bench('HugeService full compilation', {}, () => {
        new CompilerService().compile(
          source,
          fixtureUrl.toString(),
          new ApexSymbolCollectorListener(undefined, 'full'),
          {
            includeComments: false,
            collectReferences: true,
            resolveReferences: true,
          },
        );
      }).run(benchmarkOptions);
    },
    benchmarkOptions.time + benchmarkOptions.warmupTime + 60_000,
  );

  it(
    'benchmarks large-file cross-file resolver setup',
    async ({ bench }) => {
      await bench('large-file cross-file resolver setup', {}, async () => {
        await createCrossFileResolutionManager(
          crossFileTargetWire,
          crossFileCallerWire,
        );
      }).run(benchmarkOptions);
    },
    benchmarkOptions.time + benchmarkOptions.warmupTime + 60_000,
  );

  it(
    'benchmarks large-file cross-file graph resolution',
    async ({ bench }) => {
      // A resolver pass mutates parser references and graph edges. Construct
      // the manager in the setup hook, then time only the resolver callback.
      let manager: ApexSymbolManager | undefined;
      let callerUri = '';
      await bench(
        'large-file cross-file graph resolution',
        {
          beforeEach: async () => {
            const initialized = await createCrossFileResolutionManager(
              crossFileTargetWire,
              crossFileCallerWire,
            );
            manager = initialized.manager;
            callerUri = initialized.callerUri;
          },
        },
        async () => {
          if (!manager)
            throw new Error('Benchmark manager was not initialized');
          await Effect.runPromise(
            manager.resolveCrossFileReferencesForFile(callerUri),
          );
        },
      ).run(benchmarkOptions);
    },
    benchmarkOptions.time + benchmarkOptions.warmupTime + 60_000,
  );
});
