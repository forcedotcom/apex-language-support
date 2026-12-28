/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import type { Mock } from 'vitest';
import { vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { CoordinatorAssistanceMediator } from '../../src/server/CoordinatorAssistanceMediator';
import type {
  AssistanceHandler,
  AssistanceRequestPayload,
  AssistanceResponsePayload,
} from '../../src/server/CoordinatorAssistanceMediator';
import type { LoggerInterface } from '@salesforce/apex-lsp-shared';
import { context, createContextKey, propagation } from '@opentelemetry/api';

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

function makeMockWorker(): EventEmitter & { postMessage: Mock } {
  const emitter = new EventEmitter();
  (emitter as any).postMessage = vi.fn();
  return emitter as any;
}

function makeMockPort(): EventEmitter & { postMessage: Mock } {
  const emitter = new EventEmitter();
  (emitter as { postMessage: Mock }).postMessage = vi.fn();
  return emitter as EventEmitter & { postMessage: Mock };
}

function makeRequest(
  overrides?: Partial<AssistanceRequestPayload>,
): AssistanceRequestPayload {
  return {
    _tag: 'WorkerAssistanceRequest',
    correlationId: `test-${Date.now()}`,
    method: 'apex/findMissingArtifact',
    params: {
      identifiers: [
        {
          name: 'Foo',
          provenance: {
            sourceUri: 'file:///Caller.cls',
            referenceRange: {
              startLine: 1,
              startColumn: 0,
              endLine: 1,
              endColumn: 3,
            },
            referenceIdentity: 'ref:Foo:1:0:1:3',
            parseCompleteness: 'complete',
          },
        },
      ],
    },
    blocking: true,
    ...overrides,
  };
}

describe('CoordinatorAssistanceMediator', () => {
  let logger: LoggerInterface;

  beforeEach(() => {
    logger = createSpyLogger();
  });

  it('requests heap diagnostics after attaching the assistance port', () => {
    const mediator = new CoordinatorAssistanceMediator(vi.fn(), logger);
    const worker = makeMockWorker();
    const port = makeMockPort();

    mediator.attachToWorkers([worker as any], [port as any], ['dataOwner']);

    expect(port.postMessage).toHaveBeenCalledWith({
      _tag: 'WorkerHeapDiagnosticsRequest',
    });
  });

  it('always logs heap diagnostics even when ordinary info logs are filtered', () => {
    const alwaysLog = vi.fn();
    const info = vi.fn();
    const mediator = new CoordinatorAssistanceMediator(vi.fn(), {
      ...logger,
      alwaysLog,
      info,
    });
    const worker = makeMockWorker();
    const port = makeMockPort();
    mediator.attachToWorkers([worker as any], [port as any], ['dataOwner']);

    port.emit('message', {
      _tag: 'WorkerLogMessage',
      level: 'info',
      message:
        '[worker] heap configuration: role=dataOwner, effectiveV8Limit=4192MB',
    });

    expect(alwaysLog).toHaveBeenLastCalledWith(expect.any(Function));
    const heapLog = alwaysLog.mock.calls.at(-1)?.[0];
    expect(heapLog()).toContain('[dataOwner] [worker] heap configuration:');
    expect(info).not.toHaveBeenCalled();
  });

  it('always logs heap high-water reports', () => {
    const alwaysLog = vi.fn();
    const info = vi.fn();
    const mediator = new CoordinatorAssistanceMediator(vi.fn(), {
      ...logger,
      alwaysLog,
      info,
    });
    const worker = makeMockWorker();
    const port = makeMockPort();
    mediator.attachToWorkers([worker as any], [port as any], ['lspRequest']);

    port.emit('message', {
      _tag: 'WorkerLogMessage',
      level: 'info',
      message: '[worker] heap usage: role=lspRequest, used=320MB',
    });

    expect(alwaysLog).toHaveBeenLastCalledWith(expect.any(Function));
    const heapLog = alwaysLog.mock.calls.at(-1)?.[0];
    expect(heapLog()).toContain('[lspRequest] [worker] heap usage:');
    expect(info).not.toHaveBeenCalled();
  });

  it('routes blocking request to handler and responds', async () => {
    const handler: AssistanceHandler = vi
      .fn()
      .mockResolvedValue({ opened: ['file:///Foo.cls'] });

    const mediator = new CoordinatorAssistanceMediator(handler, logger);
    const worker = makeMockWorker();
    mediator.attachToWorkers([worker as any]);

    const req = makeRequest({ correlationId: 'c1' });
    worker.emit('message', req);

    await new Promise((r) => setTimeout(r, 50));

    expect(handler).toHaveBeenCalledWith(
      'apex/findMissingArtifact',
      req.params,
    );

    expect(worker.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        _tag: 'WorkerAssistanceResponse',
        correlationId: 'c1',
        result: { opened: ['file:///Foo.cls'] },
      }),
    );
  });

  it('extracts worker trace context around the assistance handler', async () => {
    const handler: AssistanceHandler = vi
      .fn()
      .mockResolvedValue({ opened: ['file:///Foo.cls'] });
    const activeContext = context.active();
    const extractedContext = activeContext.setValue(
      createContextKey('test-worker-parent'),
      true,
    );
    const extractSpy = vi
      .spyOn(propagation, 'extract')
      .mockReturnValue(extractedContext);
    const withSpy = vi.spyOn(context, 'with');

    try {
      const mediator = new CoordinatorAssistanceMediator(handler, logger);
      const worker = makeMockWorker();
      mediator.attachToWorkers([worker as any]);

      worker.emit(
        'message',
        makeRequest({
          correlationId: 'traced-1',
          traceContext:
            '00-0123456789abcdef0123456789abcdef-0123456789abcdef-01',
        }),
      );

      await new Promise((r) => setTimeout(r, 50));

      expect(extractSpy).toHaveBeenCalledWith(activeContext, {
        traceparent: '00-0123456789abcdef0123456789abcdef-0123456789abcdef-01',
      });
      expect(withSpy).toHaveBeenCalledWith(
        extractedContext,
        expect.any(Function),
      );
      expect(handler).toHaveBeenCalledWith(
        'apex/findMissingArtifact',
        expect.any(Object),
      );
    } finally {
      extractSpy.mockRestore();
      withSpy.mockRestore();
    }
  });

  it('routes background request as fire-and-forget', async () => {
    const handler: AssistanceHandler = vi
      .fn()
      .mockResolvedValue({ accepted: true });

    const mediator = new CoordinatorAssistanceMediator(handler, logger);
    const worker = makeMockWorker();
    mediator.attachToWorkers([worker as any]);

    const req = makeRequest({ correlationId: 'c2', blocking: false });
    worker.emit('message', req);

    await new Promise((r) => setTimeout(r, 50));

    expect(handler).toHaveBeenCalledWith(
      'apex/findMissingArtifact',
      req.params,
    );

    const response = worker.postMessage.mock
      .calls[0][0] as AssistanceResponsePayload;
    expect(response._tag).toBe('WorkerAssistanceResponse');
    expect(response.correlationId).toBe('c2');
    expect(response.result).toEqual({ accepted: true });
  });

  it('responds with error when handler rejects', async () => {
    const handler: AssistanceHandler = vi
      .fn()
      .mockRejectedValue(new Error('connection lost'));

    const mediator = new CoordinatorAssistanceMediator(handler, logger);
    const worker = makeMockWorker();
    mediator.attachToWorkers([worker as any]);

    const req = makeRequest({ correlationId: 'c3' });
    worker.emit('message', req);

    await new Promise((r) => setTimeout(r, 50));

    const response = worker.postMessage.mock
      .calls[0][0] as AssistanceResponsePayload;
    expect(response._tag).toBe('WorkerAssistanceResponse');
    expect(response.correlationId).toBe('c3');
    expect(response.error).toBe('connection lost');
  });

  it('deduplicates concurrent blocking requests with same correlationId', async () => {
    let callCount = 0;
    const handler: AssistanceHandler = vi.fn().mockImplementation(() => {
      callCount++;
      return new Promise((resolve) =>
        setTimeout(() => resolve({ opened: ['file:///Foo.cls'] }), 100),
      );
    });

    const mediator = new CoordinatorAssistanceMediator(handler, logger);
    const worker = makeMockWorker();
    mediator.attachToWorkers([worker as any]);

    const req1 = makeRequest({ correlationId: 'dup-1' });
    const req2 = makeRequest({ correlationId: 'dup-1' });
    worker.emit('message', req1);
    worker.emit('message', req2);

    await new Promise((r) => setTimeout(r, 200));

    expect(callCount).toBe(1);
    expect(worker.postMessage).toHaveBeenCalledTimes(2);
  });

  it('ignores non-assistance messages', async () => {
    const handler: AssistanceHandler = vi.fn();
    const mediator = new CoordinatorAssistanceMediator(handler, logger);
    const worker = makeMockWorker();
    mediator.attachToWorkers([worker as any]);

    worker.emit('message', { _tag: 'SomethingElse', data: 123 });
    worker.emit('message', [0, 1, 'platform-message']);
    worker.emit('message', null);
    worker.emit('message', 42);

    await new Promise((r) => setTimeout(r, 50));
    expect(handler).not.toHaveBeenCalled();
  });

  it('handles multiple workers independently', async () => {
    const handler: AssistanceHandler = vi
      .fn()
      .mockResolvedValue({ notFound: true });

    const mediator = new CoordinatorAssistanceMediator(handler, logger);
    const worker1 = makeMockWorker();
    const worker2 = makeMockWorker();
    mediator.attachToWorkers([worker1 as any, worker2 as any]);

    worker1.emit('message', makeRequest({ correlationId: 'w1' }));
    worker2.emit('message', makeRequest({ correlationId: 'w2' }));

    await new Promise((r) => setTimeout(r, 50));

    expect(handler).toHaveBeenCalledTimes(2);
    expect(worker1.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ correlationId: 'w1' }),
    );
    expect(worker2.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ correlationId: 'w2' }),
    );
  });
});
