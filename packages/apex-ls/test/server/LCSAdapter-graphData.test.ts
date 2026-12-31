/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { vi } from 'vitest';
import { LCSAdapter } from '../../src/server/LCSAdapter';
import type { GraphDataParams } from '@salesforce/apex-lsp-shared';
import { LSPConfigurationManager } from '@salesforce/apex-lsp-shared';

describe('LCSAdapter graph data routing', () => {
  it('queries the data-owner graph when worker topology is available', async () => {
    const graph = {
      data: {
        nodes: [{ id: 'Property__c', name: 'Property__c' }],
        edges: [],
      },
    };
    const queryGraphData = vi.fn().mockResolvedValue(graph);
    const adapter = Object.create(LCSAdapter.prototype) as {
      workerDispatcher?: {
        isAvailable(): boolean;
        queryGraphData(params: GraphDataParams): Promise<unknown>;
      };
      processGraphData(params: GraphDataParams): Promise<unknown>;
    };
    adapter.workerDispatcher = {
      isAvailable: () => true,
      queryGraphData,
    };
    const params: GraphDataParams = {
      type: 'all',
      includeMetadata: true,
    };

    await expect(adapter.processGraphData(params)).resolves.toBe(graph);
    expect(queryGraphData).toHaveBeenCalledWith(params);
  });

  it('registers graph data outside development mode', () => {
    const onRequest = vi.fn();
    const logger = { debug: vi.fn() };
    const connection = {
      onRequest,
      onDefinition: vi.fn(),
      onImplementation: vi.fn(),
      onDocumentSymbol: vi.fn(),
      onNotification: vi.fn(),
    };
    const adapter = Object.create(LCSAdapter.prototype) as {
      connection: typeof connection;
      logger: typeof logger;
      processGraphData(params: GraphDataParams): Promise<unknown>;
      registerProfilingHandlers(): void;
      setupProtocolHandlers(): void;
    };
    adapter.connection = connection;
    adapter.logger = logger;
    adapter.processGraphData = vi.fn();
    adapter.registerProfilingHandlers = vi.fn();
    vi.spyOn(LSPConfigurationManager, 'getInstance').mockReturnValue({
      getCapabilities: vi.fn().mockReturnValue({}),
      getCapabilitiesManager: () => ({ getMode: () => 'production' }),
    } as never);

    adapter.setupProtocolHandlers();

    expect(onRequest).toHaveBeenCalledWith(
      'apex/graphData',
      expect.any(Function),
    );
    expect(logger.debug).toHaveBeenCalledWith(
      '⚠️ apex/queueState handler not registered (production mode)',
    );
  });
});
