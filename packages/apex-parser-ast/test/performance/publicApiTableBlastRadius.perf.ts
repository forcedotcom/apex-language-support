/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Effect } from 'effect';
import { beforeAll, describe, it } from 'vitest';

import { CompilerService } from '../../src/parser/compilerService';
import { FullSymbolCollectorListener } from '../../src/parser/listeners/FullSymbolCollectorListener';
import { VisibilitySymbolListener } from '../../src/parser/listeners/VisibilitySymbolListener';
import { ApexSymbolManager } from '../../src/symbols/ApexSymbolManager';
import { resolveDependentUris } from '../../src/symbols/ops/resolveDependentUris';
import {
  SymbolKind,
  SymbolTable,
  type SerializedSymbolTableData,
} from '../../src/types/symbol';
import type { SymbolReference } from '../../src/types/symbolReference';

/**
 * Blast radius of the references-only body pass (`collectBodyOccurrences`)
 * that public-api (Visibility) compiles run so find-references can see
 * qualified call sites in method bodies. The pass adds references to tables
 * that other features also consume (compile-worker wire payloads, data-owner
 * addSymbolTable / reverse index, go-to-implementation dependents), so this
 * compares seam off (pre-change table contents) against seam on:
 *
 * - references per file and wire bytes (same shape as CompilationWorkerHandler)
 * - addSymbolTable load time into a fresh manager inside a workspace load
 *   session, plus graph edge / deferred-reference counts after the drain
 * - resolveCrossFileReferencesForFile p50 on caller files
 * - resolveDependentUris (go-to-implementation dependents): time, dependent
 *   URI set and payload bytes per target
 * - new references whose name is a local variable / parameter of the file
 *
 * Corpus: generated classes + e2e workspace classes + optional
 * APEX_PERF_CORPUS_DIR (recursive *.cls). On origin/main the seam does not
 * exist, so both variants run the pre-change compile. Prints a report and the
 * step-1 decision-rule evaluation; it asserts nothing.
 */
const isQuick = process.env.QUICK === 'true';
const CLASS_COUNT = isQuick ? 100 : 400;
const CALLS_PER_CLASS = 20;
const REPS = isQuick ? 3 : 5;
const TARGET_SAMPLE = 20;
const CALLER_SAMPLE = 50;
const TARGET_CLASS_COUNT = 40;

const E2E_CLASSES_DIR = join(
  __dirname,
  '../../../../e2e-tests/test-workspace/force-app/main/default/classes',
);

type Source = { uri: string; source: string };

const generatedTarget = (i: number): string =>
  `public class Target${i} {
${Array.from({ length: 10 }, (_, m) => `  public static Integer compute${m}(Integer n) { return n; }`).join('\n')}
  public Integer doIt() { return 1; }
}`;

const generatedCaller = (index: number): string => {
  const calls = Array.from(
    { length: CALLS_PER_CLASS },
    (_, i) =>
      `    Target${(index + i) % TARGET_CLASS_COUNT} local${i} = new Target${(index + i) % TARGET_CLASS_COUNT}();\n` +
      `    local${i}.doIt();\n` +
      `    Target${(index + i) % TARGET_CLASS_COUNT}.compute${i % 10}(${i});\n` +
      `    String s${i} = String.valueOf(total + ${i});\n` +
      `    s${i}.length();`,
  ).join('\n');
  return `public class Caller${index} implements Handler${index % 5} {
  private Integer total;
  public void handle(Integer arg) {
    Integer copy = arg;
    copy.format();
${calls}
  }
}`;
};

const walkCls = (dir: string, out: Source[], prefix: string): void => {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walkCls(full, out, prefix);
    else if (name.endsWith('.cls'))
      out.push({
        uri: `file:///${prefix}/${name}`,
        source: readFileSync(full, 'utf8'),
      });
  }
};

const loadCorpus = (): Source[] => {
  const corpus: Source[] = [];
  for (let i = 0; i < TARGET_CLASS_COUNT; i++)
    corpus.push({
      uri: `file:///perf/Target${i}.cls`,
      source: generatedTarget(i),
    });
  for (let i = 0; i < 5; i++)
    corpus.push({
      uri: `file:///perf/Handler${i}.cls`,
      source: `public interface Handler${i} { void handle(Integer arg); }`,
    });
  // Callers whose only reference to a Target is a qualified call in a method
  // body: the files the dependents path would newly pull in once body
  // references enter the reverse index.
  for (let i = 0; i < TARGET_SAMPLE; i++)
    corpus.push({
      uri: `file:///perf/BodyOnly${i}.cls`,
      source: `public class BodyOnly${i} {\n  public void run(Integer n) {\n    Target${i}.compute0(n);\n  }\n}`,
    });
  for (let i = 0; i < CLASS_COUNT; i++)
    corpus.push({
      uri: `file:///perf/Caller${i}.cls`,
      source: generatedCaller(i),
    });
  try {
    walkCls(E2E_CLASSES_DIR, corpus, 'e2e');
  } catch {
    // e2e workspace not present
  }
  const extra = process.env.APEX_PERF_CORPUS_DIR;
  if (extra) walkCls(extra, corpus, 'corpus');
  return corpus;
};

const median = (xs: number[]): number => {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

interface WireTable extends SerializedSymbolTableData {
  fileUri: string;
}

const occurrenceFields = (
  table: SymbolTable,
): { occurrenceReferences?: SymbolReference[] } =>
  typeof table.getOccurrenceReferences === 'function'
    ? { occurrenceReferences: table.getOccurrenceReferences() }
    : {};

const compileAll = (
  corpus: Source[],
  bodyOccurrences: boolean,
): WireTable[] => {
  const compiler = new CompilerService();
  const wire: WireTable[] = [];
  for (const { uri, source } of corpus) {
    const result = compiler.compile(
      source,
      uri,
      new VisibilitySymbolListener('public-api', new SymbolTable()),
      {
        collectReferences: true,
        resolveReferences: true,
        collectBodyOccurrences: bodyOccurrences,
      } as never,
    );
    const table = result.result as SymbolTable;
    table.setMetadata({
      fileUri: uri,
      documentVersion: 1,
      hasErrors: result.errors.length > 0,
    } as never);
    // Same shape as CompilationWorkerHandler's wire table. Occurrence
    // references travel with it when the table has them (absent on main).
    wire.push({
      ...occurrenceFields(table),
      symbols: table.getAllSymbols(),
      references: table.getAllReferences(),
      hierarchicalReferences: table.getAllHierarchicalReferences(),
      metadata: table.getMetadata(),
      fileUri: table.getFileUri(),
    } as WireTable);
  }
  return wire;
};

interface LoadedManager {
  manager: ApexSymbolManager;
  loadMs: number;
  edges: number;
  deferred: number;
}

const loadManager = async (wire: string[]): Promise<LoadedManager> => {
  const manager = new ApexSymbolManager();
  const t0 = performance.now();
  manager.beginWorkspaceLoadSession('perf');
  for (const json of wire) {
    const table = SymbolTable.fromSerializedData(JSON.parse(json));
    await Effect.runPromise(manager.addSymbolTable(table, table.getFileUri()));
  }
  await Effect.runPromise(manager.drainAllDeferredReferences());
  await manager.endWorkspaceLoadSession('perf');
  const loadMs = performance.now() - t0;
  // symbolRefManager is private; the counts are only exposed through it.
  const counts = (
    manager as unknown as {
      symbolRefManager: {
        getCounts(): { totalReferences: number; deferredReferences: number };
      };
    }
  ).symbolRefManager.getCounts();
  return {
    manager,
    loadMs,
    edges: counts.totalReferences,
    deferred: counts.deferredReferences,
  };
};

interface VariantReport {
  totalReferences: number;
  refsPerFile: number;
  wireBytes: number;
  compileMs: number;
  loadMsMedian: number;
  edges: number;
  deferred: number;
  resolveCrossFileP50: number;
  goToImplP50: number;
  dependentBytes: number;
  dependents: Record<string, string[]>;
  tables: WireTable[];
}

const runVariant = async (
  corpus: Source[],
  bodyOccurrences: boolean,
  targets: string[],
  callers: string[],
): Promise<VariantReport> => {
  const compileTimes: number[] = [];
  let tables: WireTable[] = [];
  for (let r = 0; r < REPS; r++) {
    const t0 = performance.now();
    tables = compileAll(corpus, bodyOccurrences);
    compileTimes.push(performance.now() - t0);
  }
  const wire = tables.map((t) => JSON.stringify(t));
  // Main references only: the graph-facing list. Occurrence references ride
  // the wire (counted in wireBytes) but never enter the graph.
  const totalReferences = tables.reduce((n, t) => n + t.references.length, 0);

  const loadTimes: number[] = [];
  let last!: LoadedManager;
  for (let r = 0; r < REPS; r++) {
    last = await loadManager(wire);
    loadTimes.push(last.loadMs);
  }

  // Pool-side cost: resolve cross-file references on caller tables.
  const resolveTimes: number[] = [];
  for (const uri of callers) {
    const t0 = performance.now();
    await Effect.runPromise(
      last.manager.resolveCrossFileReferencesForFile(uri),
    );
    resolveTimes.push(performance.now() - t0);
  }
  const edgesAfterResolve = (
    last.manager as unknown as {
      symbolRefManager: { getCounts(): { totalReferences: number } };
    }
  ).symbolRefManager.getCounts().totalReferences;

  const dependents: Record<string, string[]> = {};
  const implTimes: number[] = [];
  let dependentBytes = 0;
  for (const uri of targets) {
    const t0 = performance.now();
    const result = await resolveDependentUris(last.manager, uri);
    implTimes.push(performance.now() - t0);
    dependents[uri] = Object.keys(result.entries).sort();
    dependentBytes += JSON.stringify(result.entries).length;
  }

  return {
    totalReferences,
    refsPerFile: totalReferences / tables.length,
    wireBytes: wire.reduce((n, w) => n + w.length, 0),
    compileMs: median(compileTimes),
    loadMsMedian: median(loadTimes),
    edges: edgesAfterResolve,
    deferred: last.deferred,
    resolveCrossFileP50: median(resolveTimes),
    goToImplP50: median(implTimes),
    dependentBytes,
    dependents,
    tables,
  };
};

/**
 * Names of locals/parameters per file from a full-detail compile, then the
 * count of references the seam-on table gained over seam-off whose name is one
 * of them (a body qualifier like `acc` in `acc.save()` is a variable, not a
 * type, but declaration-level tables carry no locals to say so).
 */
const localNameReferences = (
  corpus: Source[],
  off: WireTable[],
  on: WireTable[],
): number => {
  const compiler = new CompilerService();
  let count = 0;
  corpus.forEach(({ uri, source }, i) => {
    const full = compiler.compile(
      source,
      uri,
      new FullSymbolCollectorListener(new SymbolTable()),
      { collectReferences: false },
    ).result as SymbolTable;
    const locals = new Set(
      full
        .getAllSymbols()
        .filter(
          (s) =>
            s.kind === SymbolKind.Variable || s.kind === SymbolKind.Parameter,
        )
        .map((s) => s.name.toLowerCase()),
    );
    const key = (r: { name: string; location: { identifierRange: any } }) => {
      const x = r.location.identifierRange;
      return `${r.name}|${x.startLine}:${x.startColumn}`;
    };
    const held = new Set(off[i].references.map(key));
    for (const r of on[i].references) {
      if (!held.has(key(r)) && locals.has(r.name.toLowerCase())) count++;
    }
  });
  return count;
};

const pct = (off: number, on: number): string =>
  off === 0 ? 'n/a' : `${(((on - off) / off) * 100).toFixed(1)}%`;

describe('public-api body-occurrence blast radius', () => {
  beforeAll(async () => {
    const corpus = loadCorpus();
    const isTarget = (u: string) => /\/(Target\d+|Handler\d+)\.cls$/.test(u);
    const targets = corpus
      .map((c) => c.uri)
      .filter(isTarget)
      .slice(0, TARGET_SAMPLE);
    const callers = corpus
      .map((c) => c.uri)
      .filter((u) => !isTarget(u))
      .slice(0, CALLER_SAMPLE);

    // Warm up JIT / lazy init so the first measured variant is not penalised.
    await runVariant(corpus.slice(0, 20), true, [], []);

    const off = await runVariant(corpus, false, targets, callers);
    const on = await runVariant(corpus, true, targets, callers);

    const changedDependents = targets.filter(
      (u) =>
        JSON.stringify(off.dependents[u]) !== JSON.stringify(on.dependents[u]),
    );
    const depCount = (v: VariantReport) =>
      targets.reduce((n, u) => n + v.dependents[u].length, 0);
    const localRefs = localNameReferences(corpus, off.tables, on.tables);

    const rows: Array<[string, number, number]> = [
      ['refs/file', off.refsPerFile, on.refsPerFile],
      ['wire bytes', off.wireBytes, on.wireBytes],
      ['compile ms (median)', off.compileMs, on.compileMs],
      [
        'workspace load ms (median addSymbolTable+drain)',
        off.loadMsMedian,
        on.loadMsMedian,
      ],
      ['graph edges after resolve', off.edges, on.edges],
      ['deferred refs after load', off.deferred, on.deferred],
      [
        'resolveCrossFile p50 ms',
        off.resolveCrossFileP50,
        on.resolveCrossFileP50,
      ],
      [
        'go-to-impl resolveDependentUris p50 ms',
        off.goToImplP50,
        on.goToImplP50,
      ],
      ['dependent payload bytes', off.dependentBytes, on.dependentBytes],
      ['dependent files (sum over targets)', depCount(off), depCount(on)],
    ];
    const lines = [
      `[blast-radius] files=${corpus.length} targets=${targets.length} callers=${callers.length} reps=${REPS}`,
      ...rows.map(
        ([label, a, b]) =>
          `[blast-radius] ${label.padEnd(50)} ` +
          `off=${a.toFixed(2).padStart(14)} on=${b.toFixed(2).padStart(14)} ` +
          `delta=${pct(a, b)}`,
      ),
      `[blast-radius] targets with changed dependent set: ${changedDependents.length}`,
      `[blast-radius] new refs named like a local/parameter: ${localRefs}`,
      `[blast-radius] rule(a) set/edges differ: ${changedDependents.length > 0 || off.edges !== on.edges}`,
      `[blast-radius] rule(d) local-name refs > 0: ${localRefs > 0}`,
    ];
    process.stdout.write(`${lines.join('\n')}\n`);
  }, 600_000);

  it('reports blast radius (see [blast-radius] lines)', () => {});
});
