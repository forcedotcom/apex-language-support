/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import * as path from 'path';
import { Effect } from 'effect';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  enableConsoleLogging,
  getLogger,
  setLogLevel,
  type WorkerRole,
} from '@salesforce/apex-lsp-shared';

import {
  clearRawWorkers,
  getAssistancePorts,
  getRawWorkers,
  getWorkerNames,
  initializeTopology,
  makeNodeWorkerLayer,
  makeWorkerDispatcher,
} from '../../src/server/WorkerCoordinator';
import { DiagnosticRefreshService } from '@salesforce/apex-lsp-compliant-services';
import { CoordinatorAssistanceMediator } from '../../src/server/CoordinatorAssistanceMediator';
import { createPrimaryAssistanceHandler } from '../../src/server/CoordinatorPrimaryAssistanceHandler';

const URI = 'file:///FoldingPool.cls';
const WORKER_ENTRY = path.resolve(__dirname, '../../dist/worker.platform.js');
const COMPILATION_POOL_SIZE = 2;
const SOURCE = `public class FoldingPool {
  void run() {
    if (true) {
      System.debug('value');
    }
  }
}`;
const workerLayerFactory = (role: WorkerRole) =>
  makeNodeWorkerLayer(WORKER_ENTRY, {
    workerData: {
      role,
      compilationPoolSize: COMPILATION_POOL_SIZE,
      compilationConcurrency: 1,
    },
  });

describe('folding range on a request-pool worker', () => {
  beforeAll(() => {
    enableConsoleLogging();
    setLogLevel('error');
  });

  afterEach(() => {
    clearRawWorkers();
    DiagnosticRefreshService.reset();
  });

  it('returns ranges from the current buffer without document-open state', async () => {
    const logger = getLogger();
    const program = Effect.gen(function* () {
      const topology = yield* initializeTopology({
        poolSize: 1,
        enableResourceLoader: false,
        logger,
        compilationPoolSize: COMPILATION_POOL_SIZE,
        compilationConcurrency: 1,
        workerLayerFactory,
      });
      const dispatcher = makeWorkerDispatcher(
        topology,
        logger,
        () => SOURCE,
        () => 7,
      );
      const mediator = new CoordinatorAssistanceMediator(
        createPrimaryAssistanceHandler({
          connection: {
            sendRequest: async () => null,
            sendNotification: async () => undefined,
          },
          logger,
          getResourceLoaderProxy: () => undefined,
        }),
        logger,
        (method, params) => dispatcher.queryDataOwner(method, params),
      );
      mediator.attachToWorkers(
        getRawWorkers(),
        getAssistancePorts(),
        getWorkerNames(),
      );

      return yield* Effect.promise(() =>
        Promise.all([
          dispatcher.dispatch('foldingRange', { textDocument: { uri: URI } }),
          dispatcher.dispatch('foldingRange', { textDocument: { uri: URI } }),
        ]),
      );
    }).pipe(Effect.scoped);

    const [first, second] = await Effect.runPromise(program);
    expect(first).toEqual(second);
    expect(first).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ startLine: 0, endLine: 6 }),
        expect.objectContaining({ startLine: 1, endLine: 5 }),
      ]),
    );
  }, 120_000);
});
