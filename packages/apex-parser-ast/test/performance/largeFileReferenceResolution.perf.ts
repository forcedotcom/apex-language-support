/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { readFileSync } from 'node:fs';
import { describe, it } from 'vitest';

import { CompilerService } from '../../src/parser/compilerService';
import { ApexSymbolCollectorListener } from '../../src/parser/listeners/ApexSymbolCollectorListener';
import { VisibilitySymbolListener } from '../../src/parser/listeners/VisibilitySymbolListener';
import { ApexReferenceResolver } from '../../src/parser/references/ApexReferenceResolver';
import { SymbolTable } from '../../src/types/symbol';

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

describe('Large clean-file reference resolution benchmarks', () => {
  it(
    'benchmarks HugeService same-file reference resolution',
    async ({ bench }) => {
      await bench(
        'HugeService same-file compilation and resolution',
        {},
        () => {
          const table = collectReferences();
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
});
