/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import type { SalesforceVSCodeServicesApiV2 } from '@salesforce/vscode-services/v2';
import { Data, Effect } from 'effect';
import * as vscode from 'vscode';

export const SALESFORCE_SERVICES_EXTENSION_ID =
  'salesforce.salesforcedx-vscode-services';

export const getSalesforceServicesExtension = () =>
  vscode.extensions.getExtension<SalesforceVSCodeServicesApiV2>(
    SALESFORCE_SERVICES_EXTENSION_ID,
  );

export const isSalesforceServicesAvailable = (): boolean =>
  getSalesforceServicesExtension() !== undefined;

class ServicesExtensionNotFoundError extends Data.TaggedError(
  'ServicesExtensionNotFoundError',
) {
  readonly message = 'Salesforce services extension is not installed';
}

class ServicesExtensionActivationError extends Data.TaggedError(
  'ServicesExtensionActivationError',
)<{ readonly cause: unknown }> {}

class ServicesApiV2UnavailableError extends Data.TaggedError(
  'ServicesApiV2UnavailableError',
) {
  readonly message = 'Salesforce services extension API v2 is unavailable';
}

export const getServicesApi = () =>
  Effect.gen(function* () {
    const extension = getSalesforceServicesExtension();
    if (!extension) return yield* new ServicesExtensionNotFoundError();

    const api = extension.isActive
      ? extension.exports
      : yield* Effect.tryPromise({
          try: () => extension.activate(),
          catch: (cause) => new ServicesExtensionActivationError({ cause }),
        });
    if (!api?.v2) return yield* new ServicesApiV2UnavailableError();
    return api;
  });

export interface ServicesApiProvider {
  readonly getServicesApi: () => Effect.Effect<
    SalesforceVSCodeServicesApiV2,
    unknown
  >;
}
