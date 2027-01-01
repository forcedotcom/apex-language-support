/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { Deferred, Effect } from 'effect';
import { dataOwnerRead, dataOwnerWrite } from '../../src/worker/dataOwnerQueue';

const pause = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

describe('data-owner queue', () => {
  it('schedules no timers while idle', async () => {
    await Effect.runPromise(dataOwnerRead(Effect.void));
    await pause(20);

    const timers = vi.spyOn(globalThis, 'setTimeout');
    try {
      const baseline = timers.mock.calls.length;
      await pause(100);
      // The only timer is the one created by pause().
      expect(timers.mock.calls.length - baseline).toBe(1);
    } finally {
      timers.mockRestore();
    }
  });

  it('wakes for reads and writes that arrive after an idle period', async () => {
    for (let i = 0; i < 20; i++) {
      await pause(2);
      expect(await Effect.runPromise(dataOwnerRead(Effect.succeed(i)))).toBe(i);
      await pause(2);
      expect(await Effect.runPromise(dataOwnerWrite(Effect.succeed(i)))).toBe(
        i,
      );
    }
  });

  it('completes every item when producers race with the loop going idle', async () => {
    const results = await Promise.all(
      Array.from({ length: 500 }, async (_, i) => {
        for (let turn = 0; turn < i % 7; turn++) {
          await new Promise<void>((resolve) => setImmediate(resolve));
        }
        const submit = i % 2 === 0 ? dataOwnerRead : dataOwnerWrite;
        return Effect.runPromise(submit(Effect.succeed(i)));
      }),
    );
    expect(results).toEqual(Array.from({ length: 500 }, (_, i) => i));
  });

  it('runs queued reads before queued writes', async () => {
    const order: string[] = [];
    const gate = Effect.runSync(Deferred.make<void>());
    const record = (name: string) => Effect.sync(() => void order.push(name));

    const blocker = Effect.runPromise(dataOwnerWrite(Deferred.await(gate)));
    await pause(5);
    const queued = [
      Effect.runPromise(dataOwnerWrite(record('write-1'))),
      Effect.runPromise(dataOwnerWrite(record('write-2'))),
      Effect.runPromise(dataOwnerRead(record('read-1'))),
      Effect.runPromise(dataOwnerRead(record('read-2'))),
    ];
    await pause(5);
    await Effect.runPromise(Deferred.succeed(gate, undefined));
    await Promise.all([blocker, ...queued]);

    expect(order).toEqual(['read-1', 'read-2', 'write-1', 'write-2']);
  });

  it('reports a failed item and keeps processing', async () => {
    await expect(
      Effect.runPromise(dataOwnerWrite(Effect.fail(new Error('boom')))),
    ).rejects.toThrow('boom');
    expect(await Effect.runPromise(dataOwnerRead(Effect.succeed('ok')))).toBe(
      'ok',
    );
  });
});
