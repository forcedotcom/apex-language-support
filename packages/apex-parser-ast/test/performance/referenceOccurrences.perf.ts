/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { beforeAll, describe, it, type BenchRunOptions } from 'vitest';

import { CompilerService } from '../../src/parser/compilerService';
import { VisibilitySymbolListener } from '../../src/parser/listeners/VisibilitySymbolListener';
import { SymbolTable } from '../../src/types/symbol';
import { findOccurrencesInFile } from '../../src/symbols/ops/findOccurrencesInFile';

/**
 * Find-references reads occurrences from the data owner's held public-api
 * tables: one findOccurrencesInFile per workspace file. This measures that
 * full sweep over a generated workspace and fails when it exceeds the budget.
 * If it ever does, the follow-up is a name index over the tables.
 */
const isQuick = process.env.QUICK === 'true';
const CLASS_COUNT = isQuick ? 500 : 2000;
const CALLS_PER_CLASS = 50;
const SWEEP_BUDGET_MS = 250;
const isCI = process.env.CI === 'true';
const benchmarkOptions: BenchRunOptions = isCI
  ? { time: 30_000, warmupTime: 10_000, iterations: 5, warmupIterations: 1 }
  : isQuick
    ? { time: 1_000, warmupTime: 100, iterations: 1, warmupIterations: 1 }
    : { time: 6_000, warmupTime: 2_000, iterations: 2, warmupIterations: 1 };

const classSource = (index: number): string => {
  const calls = Array.from(
    { length: CALLS_PER_CLASS },
    (_, i) => `    Target${(index + i) % 40}.compute${i % 10}(${i});`,
  ).join('\n');
  return `public class Generated${index} {
  private Integer total;
  public void run() {
${calls}
  }
  private void helper() {
    Target0.compute0(1);
    this.total = total + 1;
  }
}`;
};

describe('findOccurrencesInFile workspace sweep', () => {
  const tables: Array<{ uri: string; table: SymbolTable }> = [];

  beforeAll(() => {
    const compiler = new CompilerService();
    for (let i = 0; i < CLASS_COUNT; i++) {
      const uri = `file:///perf/Generated${i}.cls`;
      const compiled = compiler.compile(
        classSource(i),
        uri,
        new VisibilitySymbolListener('public-api', new SymbolTable()),
        { collectReferences: true, resolveReferences: true },
      );
      tables.push({ uri, table: compiled.result as SymbolTable });
    }

    const startedAt = performance.now();
    sweep();
    const elapsed = performance.now() - startedAt;
    if (elapsed > SWEEP_BUDGET_MS) {
      throw new Error(
        `findOccurrencesInFile sweep over ${CLASS_COUNT} tables took ` +
          `${elapsed.toFixed(1)}ms, over the ${SWEEP_BUDGET_MS}ms budget`,
      );
    }
  });

  const sweep = (): number => {
    let found = 0;
    for (const { uri, table } of tables) {
      found += findOccurrencesInFile(table, uri, {
        name: 'compute3',
        kind: 'method',
      }).length;
    }
    return found;
  };

  it('benchmarks a full sweep for a method target', async ({ bench }) => {
    await bench('sweep all tables for a method target', {}, () => {
      sweep();
    }).run(benchmarkOptions);
  });
});
