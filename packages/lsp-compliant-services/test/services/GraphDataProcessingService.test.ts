/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { describe, expect, it } from 'vitest';
import { Effect } from 'effect';
import {
  ApexSymbolManager,
  CompilerService,
  FullSymbolCollectorListener,
  SymbolTable,
} from '@salesforce/apex-lsp-parser-ast';
import { getLogger } from '@salesforce/apex-lsp-shared';
import { GraphDataProcessingService } from '../../src/services/GraphDataProcessingService';

describe('GraphDataProcessingService', () => {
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
});
