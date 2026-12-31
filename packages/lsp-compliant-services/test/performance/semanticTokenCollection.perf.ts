/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { readFileSync } from 'fs';
import { join } from 'path';
import { TextDocument } from 'vscode-languageserver-textdocument';
import {
  CompilerService,
  FullSymbolCollectorListener,
} from '@salesforce/apex-lsp-parser-ast';

import {
  collectDeclarationSemanticTokenSpans,
  collectReferenceSemanticTokenSpans,
} from '../../src/utils/semanticTokenMapper';
import { encodeSemanticTokenSpans } from '../../src/utils/semanticTokenEncoder';

const fixturePath = join(
  __dirname,
  '../../../apex-parser-ast/test/fixtures/performance/large-files/HugeService.cls',
);
const source = readFileSync(fixturePath, 'utf8');
const document = TextDocument.create(fixturePath, 'apex', 1, source);
const benchmarkOptions =
  process.env.QUICK === 'true'
    ? { time: 1_000, warmupTime: 100, iterations: 1, warmupIterations: 1 }
    : { time: 6_000, warmupTime: 2_000, iterations: 4, warmupIterations: 1 };

const collectTokens = (blockContentMode: 'full' | 'references-only') => {
  const result = new CompilerService().compile(
    source,
    fixturePath,
    new FullSymbolCollectorListener(undefined, { blockContentMode }),
    {
      includeComments: false,
      enableReferenceCorrection: false,
      collectReferences: false,
      resolveReferences: false,
    },
  );
  const table = result.result!;
  return encodeSemanticTokenSpans([
    ...collectDeclarationSemanticTokenSpans(table, document),
    ...collectReferenceSemanticTokenSpans(table, document),
  ]);
};

describe('semantic-token collection', () => {
  it('benchmarks HugeService full and references-only body collection', async ({
    bench,
  }) => {
    await bench('HugeService semantic tokens full body collection', {}, () =>
      collectTokens('full'),
    ).run(benchmarkOptions);
    await bench(
      'HugeService semantic tokens references-only body collection',
      {},
      () => collectTokens('references-only'),
    ).run(benchmarkOptions);
  }, 120_000);
});
