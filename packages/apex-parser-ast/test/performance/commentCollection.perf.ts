/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { readFileSync } from 'fs';
import { join } from 'path';
import { ApexParseTreeWalker } from '@apexdevtools/apex-parser';
import {
  ApexCommentCollectorListener,
  ApexFoldingRangeListener,
  CompilerService,
} from '../../src';
import { prepareApexParse } from '../../src/parser/apexSourceParse';

const fixturePath = join(
  __dirname,
  '../fixtures/performance/large-files/HugeService.cls',
);
const source = readFileSync(fixturePath, 'utf8');
const benchmarkOptions =
  process.env.QUICK === 'true'
    ? { time: 1_000, warmupTime: 100, iterations: 1, warmupIterations: 1 }
    : { time: 6_000, warmupTime: 2_000, iterations: 4, warmupIterations: 1 };

const compile = (includeComments: boolean) =>
  new CompilerService().compile(
    source,
    fixturePath,
    new ApexFoldingRangeListener(),
    { includeComments },
  );

const collectComments = (fromTokenStream: boolean) => {
  const parse = prepareApexParse(source, fixturePath);
  const parseTree = parse.parse();
  const foldingListener = new ApexFoldingRangeListener();
  ApexParseTreeWalker.DEFAULT.walk(foldingListener, parseTree);
  const commentCollector = new ApexCommentCollectorListener();
  if (fromTokenStream) {
    commentCollector.collectFromTokenStream(parse.tokenStream);
  } else {
    commentCollector.setTokenStream(parse.tokenStream);
    ApexParseTreeWalker.DEFAULT.walk(commentCollector, parseTree);
  }
  return {
    comments: commentCollector.getResult(),
    foldingRanges: foldingListener.getResult(),
  };
};

describe('comment collection', () => {
  it('benchmarks the folding profile with and without comments', async ({
    bench,
  }) => {
    await bench('HugeService without comment collection', {}, () =>
      compile(false),
    ).run(benchmarkOptions);
    await bench('HugeService token-stream comment collection', {}, () =>
      compile(true),
    ).run(benchmarkOptions);
  }, 120_000);

  it('matches parser-walk comment collection exactly', () =>
    expect(collectComments(true)).toEqual(collectComments(false)));

  it('benchmarks token-stream collection against the former parser-tree walk', async ({
    bench,
  }) => {
    await bench('HugeService parser-tree comment walk', {}, () =>
      collectComments(false),
    ).run(benchmarkOptions);
    await bench('HugeService token-stream comment collection', {}, () =>
      collectComments(true),
    ).run(benchmarkOptions);
  }, 120_000);
});
