/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, it, type BenchRunOptions } from 'vitest';

import { CompilerService } from '../../src/parser/compilerService';
import { VisibilitySymbolListener } from '../../src/parser/listeners/VisibilitySymbolListener';
import { BlockContentListener } from '../../src/parser/listeners/BlockContentListener';
import { ApexParseTreeWalker } from '@apexdevtools/apex-parser';
import { SymbolTable } from '../../src/types/symbol';

/**
 * Load-time cost of the references-only BlockContentListener pass that
 * CompilerService.compile runs for public-api (Visibility) tables so that
 * qualified call sites in method bodies are recorded for find-references.
 *
 * Reports the pass in isolation (walking the already-built parse tree into a
 * scratch table) against the full public-api compile (parse + collect +
 * references + that pass), as a per-file overhead share. The merge step is not
 * isolated here; it is a small dedupe over the scratch references.
 */
const isQuick = process.env.QUICK === 'true';
const CLASS_COUNT = isQuick ? 100 : 500;
const CALLS_PER_CLASS = 30;
const isCI = process.env.CI === 'true';
const benchmarkOptions: BenchRunOptions = isCI
  ? { time: 30_000, warmupTime: 10_000, iterations: 5, warmupIterations: 1 }
  : isQuick
    ? { time: 1_000, warmupTime: 100, iterations: 1, warmupIterations: 1 }
    : { time: 6_000, warmupTime: 2_000, iterations: 2, warmupIterations: 1 };

const E2E_CLASSES_DIR = join(
  __dirname,
  '../../../../e2e-tests/test-workspace/force-app/main/default/classes',
);

const generatedSource = (index: number): string => {
  const calls = Array.from(
    { length: CALLS_PER_CLASS },
    (_, i) =>
      `    Target${(index + i) % 40}.compute${i % 10}(${i});\n` +
      `    String s${i} = Util${i % 7}.format('x' + ${i});\n` +
      `    if (total > ${i}) { Helper${i % 5}.run(total); }`,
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

const loadCorpus = (): Array<{ uri: string; source: string }> => {
  const corpus: Array<{ uri: string; source: string }> = [];
  for (let i = 0; i < CLASS_COUNT; i++) {
    corpus.push({
      uri: `file:///perf/Generated${i}.cls`,
      source: generatedSource(i),
    });
  }
  try {
    for (const name of readdirSync(E2E_CLASSES_DIR)) {
      if (!name.endsWith('.cls')) continue;
      corpus.push({
        uri: `file:///e2e/${name}`,
        source: readFileSync(join(E2E_CLASSES_DIR, name), 'utf8'),
      });
    }
  } catch {
    // e2e workspace not present: generated corpus only
  }
  return corpus;
};

describe('public-api body-reference pass load cost', () => {
  const compiler = new CompilerService();
  let corpus: Array<{ uri: string; source: string }> = [];
  let parseTrees: Array<{ uri: string; tree: any }> = [];

  const compileAll = (): void => {
    for (const { uri, source } of corpus) {
      compiler.compile(
        source,
        uri,
        new VisibilitySymbolListener('public-api', new SymbolTable()),
        { collectReferences: true, resolveReferences: true },
      );
    }
  };

  const passOnly = (): void => {
    for (const { uri, tree } of parseTrees) {
      const scratch = new SymbolTable();
      const listener = new BlockContentListener(scratch, {
        referencesOnly: true,
      });
      listener.setCurrentFileUri(uri);
      ApexParseTreeWalker.DEFAULT.walk(listener, tree);
    }
  };

  beforeAll(() => {
    corpus = loadCorpus();
    parseTrees = corpus.map(({ uri, source }) => ({
      uri,
      tree: compiler.compile(
        source,
        uri,
        new VisibilitySymbolListener('public-api', new SymbolTable()),
        { collectReferences: false },
      ).parseTree,
    }));
    // Warm up, then take a one-off A/B reading for the run log.
    compileAll();
    passOnly();
    const t0 = performance.now();
    compileAll();
    const total = performance.now() - t0;
    const t1 = performance.now();
    passOnly();
    const pass = performance.now() - t1;
    process.stdout.write(
      `[body-reference pass] files=${corpus.length} compile=${total.toFixed(1)}ms ` +
        `pass=${pass.toFixed(1)}ms overhead=${((pass / total) * 100).toFixed(1)}% ` +
        `perFile=${(pass / corpus.length).toFixed(3)}ms\n`,
    );
  });

  it('benchmarks the full public-api compile', async ({ bench }) => {
    await bench('public-api compile with references', {}, compileAll).run(
      benchmarkOptions,
    );
  });

  it('benchmarks the references-only body pass in isolation', async ({
    bench,
  }) => {
    await bench('BlockContentListener referencesOnly walk', {}, passOnly).run(
      benchmarkOptions,
    );
  });
});
