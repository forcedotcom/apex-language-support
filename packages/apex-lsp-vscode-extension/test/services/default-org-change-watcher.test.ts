/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as SubscriptionRef from 'effect/SubscriptionRef';
import type { ServicesApiProvider } from '../../src/services/salesforce-services-extension';
import { watchDefaultOrgChange } from '../../src/services/default-org-change-watcher';

describe('watchDefaultOrgChange', () => {
  it('skips the initial snapshot and invokes the callback only when the target org ID changes', async () => {
    const targetOrgRef = await Effect.runPromise(
      SubscriptionRef.make({ orgId: '00D-one', username: 'one@example.com' }),
    );
    const onChange = vi.fn();
    const provider: ServicesApiProvider = {
      getServicesApi: () =>
        Effect.succeed({
          v2: {
            services: {
              TargetOrgRef: {
                use: <A>(
                  effect: (ref: typeof targetOrgRef) => Effect.Effect<A>,
                ) => effect(targetOrgRef),
              },
              prebuiltServicesDependencies: Context.empty(),
            },
          },
        } as never),
    };

    const fiber = Effect.runFork(watchDefaultOrgChange(onChange, provider));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onChange).not.toHaveBeenCalled();

    await Effect.runPromise(
      SubscriptionRef.set(targetOrgRef, {
        orgId: '00D-one',
        username: 'renamed@example.com',
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onChange).not.toHaveBeenCalled();

    await Effect.runPromise(
      SubscriptionRef.set(targetOrgRef, {
        orgId: '00D-two',
        username: 'two@example.com',
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onChange).toHaveBeenCalledTimes(1);
    await Effect.runPromise(Fiber.interrupt(fiber));
  });
});
