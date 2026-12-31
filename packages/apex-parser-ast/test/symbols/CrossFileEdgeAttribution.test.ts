/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { Effect } from 'effect';

import { ApexSymbolManager } from '../../src/symbols/ApexSymbolManager';
import { CompilerService } from '../../src/parser/compilerService';
import { FullSymbolCollectorListener } from '../../src/parser/listeners/FullSymbolCollectorListener';
import { SymbolTable, type ApexSymbol } from '../../src/types/symbol';

/**
 * Pins the source of cross-file dependency-graph edges (W-25384945).
 *
 * A cross-file reference is attributed to its enclosing method or type, the
 * same containment the same-file path uses — not to the innermost field or
 * local declaration. So `Integer f = B.x;` is a dependency of class A, and
 * `Integer h = B.y;` inside `m()` is a dependency of method m.
 */
describe('cross-file dependency edge attribution', () => {
  const A_URI = 'file:///attribution/A.cls';
  const B_URI = 'file:///attribution/B.cls';
  const A_SOURCE =
    'public class A { public Integer f = B.x; public void m() { Integer h = B.y; } }';
  const B_SOURCE =
    'public class B { public static Integer x; public static Integer y; }';

  const label = (symbol: ApexSymbol | null | undefined) =>
    symbol ? `${symbol.kind}:${symbol.name}` : 'null';

  const loadGraph = async (order: 'target-first' | 'source-first') => {
    const symbolManager = new ApexSymbolManager();
    const add = async (source: string, uri: string) => {
      const table = new SymbolTable();
      new CompilerService().compile(
        source,
        uri,
        new FullSymbolCollectorListener(table),
        { collectReferences: true, resolveReferences: true },
      );
      await Effect.runPromise(symbolManager.addSymbolTable(table, uri));
    };
    const files: Array<[string, string]> =
      order === 'target-first'
        ? [
            [B_SOURCE, B_URI],
            [A_SOURCE, A_URI],
          ]
        : [
            [A_SOURCE, A_URI],
            [B_SOURCE, B_URI],
          ];
    for (const [source, uri] of files) await add(source, uri);
    for (const [, uri] of files) {
      await Effect.runPromise(
        symbolManager.resolveCrossFileReferencesForFile(uri),
      );
    }

    const aSymbols = await symbolManager.findSymbolsInFile(A_URI);
    const bSymbols = await symbolManager.findSymbolsInFile(B_URI);
    const find = (symbols: ApexSymbol[], kind: string, name: string) => {
      const symbol = symbols.find((s) => s.kind === kind && s.name === name);
      expect(symbol).toBeDefined();
      return symbol!;
    };
    return {
      symbolManager,
      classA: find(aSymbols, 'class', 'A'),
      fieldF: find(aSymbols, 'field', 'f'),
      methodM: find(aSymbols, 'method', 'm'),
      classB: find(bSymbols, 'class', 'B'),
      fieldX: find(bSymbols, 'field', 'x'),
      fieldY: find(bSymbols, 'field', 'y'),
    };
  };

  it.each(['target-first', 'source-first'] as const)(
    'attributes cross-file references to the enclosing method or type (%s)',
    async (order) => {
      const graph = await loadGraph(order);
      const { symbolManager } = graph;
      const sourcesOf = async (target: ApexSymbol) =>
        (await symbolManager.findReferencesTo(target))
          .map((ref) => label(ref.symbol))
          .sort();
      const targetsOf = async (source: ApexSymbol) =>
        (await symbolManager.findReferencesFrom(source))
          .map((ref) => label(ref.symbol))
          .sort();
      const dependentsOf = async (target: ApexSymbol) =>
        (await symbolManager.analyzeDependencies(target)).dependents
          .map(label)
          .sort();

      // Field initializer -> enclosing class; method-body local -> method.
      expect(await sourcesOf(graph.fieldX)).toEqual(['class:A']);
      expect(await sourcesOf(graph.fieldY)).toEqual(['method:m']);
      expect(await sourcesOf(graph.classB)).toEqual(['class:A', 'method:m']);

      expect(await dependentsOf(graph.classB)).toEqual(['class:A', 'method:m']);
      expect(await dependentsOf(graph.fieldX)).toEqual(['class:A']);
      expect(await dependentsOf(graph.fieldY)).toEqual(['method:m']);

      expect(await targetsOf(graph.classA)).toEqual(['class:B', 'field:x']);
      expect(await targetsOf(graph.methodM)).toEqual(['class:B', 'field:y']);
      // The field declaration itself owns no outgoing cross-file edge.
      expect(await targetsOf(graph.fieldF)).toEqual([]);
    },
  );
});
