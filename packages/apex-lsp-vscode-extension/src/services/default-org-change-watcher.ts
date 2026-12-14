/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import * as Effect from 'effect/Effect';
import * as Stream from 'effect/Stream';
import * as SubscriptionRef from 'effect/SubscriptionRef';
import {
  getServicesApi,
  type ServicesApiProvider,
} from './salesforce-services-extension';

export const watchDefaultOrgChange = (
  onChange: () => Promise<void> | void,
  provider: ServicesApiProvider = { getServicesApi },
): Effect.Effect<void> =>
  provider.getServicesApi().pipe(
    Effect.flatMap(({ v2: { services } }) =>
      services.TargetOrgRef.use((ref) =>
        SubscriptionRef.changes(ref).pipe(
          Stream.map((targetOrg) => targetOrg.orgId),
          Stream.changes,
          Stream.drop(1),
          Stream.runForEach(() =>
            Effect.tryPromise(() => Promise.resolve(onChange())),
          ),
        ),
      ).pipe(Effect.provide(services.prebuiltServicesDependencies)),
    ),
    Effect.catch(() => Effect.void),
  );
