/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { describe, expect, it, vi } from 'vitest';
import { Effect } from 'effect';
import {
  ApexSymbolManager,
  CompilerService,
  FullSymbolCollectorListener,
  SymbolKind,
  SymbolTable,
} from '@salesforce/apex-lsp-parser-ast';
import { getLogger } from '@salesforce/apex-lsp-shared';
import { GraphDataProcessingService } from '../../src/services/GraphDataProcessingService';

describe('GraphDataProcessingService', () => {
  it('returns serializable graph data without diagnostic analysis', async () => {
    const uri = 'file:///SerializableGraph.cls';
    const source = `
      public class SerializableGraph {
        private Integer count;

        public SerializableGraph(Integer initialCount) {
          count = initialCount;
        }

        public Integer increment() {
          count++;
          return count;
        }
      }
    `;
    const symbolManager = new ApexSymbolManager();
    const table = new SymbolTable();
    new CompilerService().compile(
      source,
      uri,
      new FullSymbolCollectorListener(table),
      {
        includeComments: false,
        collectReferences: true,
        resolveReferences: true,
      },
    );
    await Effect.runPromise(symbolManager.addSymbolTable(table, uri));
    const service = new GraphDataProcessingService(getLogger(), symbolManager);

    const response = await service.processGraphData({
      type: 'file',
      fileUri: uri,
      includeDiagnostics: false,
    });

    expect(response.data.nodes.length).toBeGreaterThan(0);
    expect(response.diagnostics).toBeUndefined();
    expect(response.diagnosticCorrelations).toBeUndefined();
    expect(() => JSON.stringify(response)).not.toThrow();
  });

  it('returns graph-only circular dependency advisories with correlations', async () => {
    const uri = 'file:///SelfExtending.cls';
    const symbolManager = new ApexSymbolManager();
    const table = new SymbolTable();
    const listener = new FullSymbolCollectorListener(table);
    new CompilerService().compile(
      'public class SelfExtending extends SelfExtending {}',
      uri,
      listener,
    );
    await Effect.runPromise(symbolManager.addSymbolTable(table, uri));
    const service = new GraphDataProcessingService(getLogger(), symbolManager);

    const response = await service.processGraphData({
      type: 'file',
      fileUri: uri,
      includeDiagnostics: true,
    });

    expect(response.diagnostics).toEqual([
      expect.objectContaining({
        code: 'CIRCULAR_DEPENDENCY',
        source: 'apex-symbol-manager',
      }),
    ]);
    expect(response.diagnosticCorrelations).toEqual([
      expect.objectContaining({
        relatedNodeIds: expect.arrayContaining([expect.any(String)]),
        relatedEdgeIds: expect.arrayContaining([expect.any(String)]),
      }),
    ]);
  });

  it('analyzes recursive methods and constructors for graph-only advisories', async () => {
    const uri = 'file:///MethodLoop.cls';
    const symbolManager = new ApexSymbolManager();
    const table = new SymbolTable();
    const listener = new FullSymbolCollectorListener(table);
    new CompilerService().compile(
      'public class MethodLoop { public MethodLoop() { new MethodLoop(); } public void walk() { walk(); } }',
      uri,
      listener,
    );
    await Effect.runPromise(symbolManager.addSymbolTable(table, uri));
    const analyzeDependencies = vi.spyOn(symbolManager, 'analyzeDependencies');
    const service = new GraphDataProcessingService(getLogger(), symbolManager);

    const response = await service.processGraphData({
      type: 'file',
      fileUri: uri,
      includeDiagnostics: true,
    });

    expect(response.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'CIRCULAR_DEPENDENCY',
        message: 'Circular dependency detected for walk',
        source: 'apex-symbol-manager',
      }),
    );
    expect(
      analyzeDependencies.mock.calls.map(([symbol]) => symbol.kind),
    ).toEqual(
      expect.arrayContaining([SymbolKind.Method, SymbolKind.Constructor]),
    );
    expect(response.diagnosticCorrelations).toContainEqual(
      expect.objectContaining({
        relatedNodeIds: expect.arrayContaining([expect.any(String)]),
        relatedEdgeIds: expect.arrayContaining([expect.any(String)]),
      }),
    );
  });
});
