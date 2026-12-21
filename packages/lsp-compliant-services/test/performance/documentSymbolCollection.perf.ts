/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { readFileSync } from 'fs';
import { join } from 'path';
import {
  CompilerService,
  FullSymbolCollectorListener,
} from '@salesforce/apex-lsp-parser-ast';

const fixturePath = join(
  __dirname,
  '../../../apex-parser-ast/test/fixtures/performance/large-files/HugeService.cls',
);
const source = readFileSync(fixturePath, 'utf8');
const benchmarkOptions =
  process.env.QUICK === 'true'
    ? { time: 1_000, warmupTime: 100, iterations: 1, warmupIterations: 1 }
    : { time: 6_000, warmupTime: 2_000, iterations: 2, warmupIterations: 1 };

describe('document symbol collection', () => {
  it('benchmarks HugeService document-symbol collection profiles', async ({
    bench,
  }) => {
    await bench('HugeService with same-file reference correction', {}, () =>
      new CompilerService().compile(
        source,
        fixturePath,
        new FullSymbolCollectorListener(),
        { includeComments: false },
      ),
    ).run(benchmarkOptions);
    await bench('HugeService without same-file reference correction', {}, () =>
      new CompilerService().compile(
        source,
        fixturePath,
        new FullSymbolCollectorListener(),
        { includeComments: false, enableReferenceCorrection: false },
      ),
    ).run(benchmarkOptions);
    await bench('HugeService document-symbol collection', {}, () => {
      const listener = new FullSymbolCollectorListener(undefined, {
        collectBlockContent: false,
      });
      return new CompilerService().compile(source, fixturePath, listener, {
        includeComments: false,
        enableReferenceCorrection: false,
      });
    }).run(benchmarkOptions);
  }, 120_000);
});
