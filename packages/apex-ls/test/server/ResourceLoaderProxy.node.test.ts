/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { vi } from 'vitest';
import * as path from 'path';
import {
  initializeTopology,
  makeNodeWorkerLayer,
} from '../../src/server/WorkerCoordinator';
import { ResourceLoaderProxy } from '../../src/server/ResourceLoaderProxy';
import { Effect, Exit, Scope } from 'effect';
import type { LoggerInterface, WorkerRole } from '@salesforce/apex-lsp-shared';
import type { WorkerTopology } from '../../src/server/WorkerCoordinator';

const WORKER_ENTRY = path.resolve(__dirname, '../../dist/worker.platform.js');
const workerLayerFactory = (role: WorkerRole) =>
  makeNodeWorkerLayer(WORKER_ENTRY, { workerData: { role } });

function createSpyLogger(): LoggerInterface {
  const noop = () => {};
  return {
    info: noop,
    debug: noop,
    warn: noop,
    error: noop,
    log: noop,
    alwaysLog: noop,
  } as unknown as LoggerInterface;
}

describe('ResourceLoaderProxy (Step 9)', () => {
  let topology: WorkerTopology;
  let logger: LoggerInterface;
  let scope: Scope.Closeable;

  beforeAll(async () => {
    logger = createSpyLogger();
    scope = Effect.runSync(Scope.make());
    const program = Effect.gen(function* () {
      return yield* initializeTopology({
        poolSize: 1,
        enableResourceLoader: true,
        logger,
        workerLayerFactory,
      });
    });

    topology = await Effect.runPromise(
      Effect.provideService(program, Scope.Scope, scope),
    );
  }, 120_000);

  afterAll(async () => {
    await Effect.runPromise(Scope.close(scope, Exit.void));
  }, 30_000);

  it('getSymbolTable returns data for known stdlib class', async () => {
    expect(topology.resourceLoader).not.toBeNull();
    const proxy = new ResourceLoaderProxy(topology.resourceLoader!, logger);
    const result = await proxy.getSymbolTable('System/String.cls');
    expect(result).not.toBeNull();
  });

  it('reuses completed immutable stdlib loads across callers', async () => {
    const worker = topology.resourceLoader!;
    const executeSpy = vi.spyOn(worker, 'ResourceLoaderGetSymbolTable');
    const proxy = new ResourceLoaderProxy(worker, logger);

    const first = await proxy.getSymbolTable('System/String.cls');
    const second = await proxy.getSymbolTable('system/string.cls');

    expect(first).not.toBeNull();
    expect(second).toBe(first);
    expect(executeSpy).toHaveBeenCalledTimes(1);
    executeSpy.mockRestore();
  });

  it('getSymbolTable returns null for unknown class', async () => {
    const proxy = new ResourceLoaderProxy(topology.resourceLoader!, logger);
    const result = await proxy.getSymbolTable('Nonexistent/Foo.cls');
    expect(result).toBeNull();
  });

  it('resolveStandardClassFqn resolves known class', async () => {
    const proxy = new ResourceLoaderProxy(topology.resourceLoader!, logger);
    const fqn = await proxy.resolveStandardClassFqn('String');
    expect(fqn).toBe('System.String');
  });

  it('resolveStandardClassFqn returns null for non-stdlib class', async () => {
    const proxy = new ResourceLoaderProxy(topology.resourceLoader!, logger);
    const fqn = await proxy.resolveStandardClassFqn('MyCustomClass');
    expect(fqn).toBeNull();
  });

  it('getFile returns undefined for unknown path', async () => {
    const proxy = new ResourceLoaderProxy(topology.resourceLoader!, logger);
    const content = await proxy.getFile('Nonexistent/Missing.cls');
    expect(content).toBeUndefined();
  });
});
