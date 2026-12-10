/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import {
  OrgMetadataCatalogAdapter,
  type OrgMetadataCatalogServicesApi,
} from '../../src/services/org-metadata-catalog-adapter';

const documentUri = (value: string) => ({ toString: () => value });

describe('OrgMetadataCatalogAdapter', () => {
  it('opens the catalog-owned document URI for namespaced Apex evidence', async () => {
    const find = vi.fn(() =>
      Effect.succeed([
        {
          _tag: 'component' as const,
          reference: { type: 'ApexClass', fullName: 'billing.InvoiceService' },
          entry: {
            documentUri: documentUri(
              'sf-org-metadata:/orgs/00D/ApexClass/billing.InvoiceService.cls',
            ),
          },
        },
      ]),
    );
    const api: OrgMetadataCatalogServicesApi = {
      services: {
        prebuiltServicesDependencies: Context.empty(),
        OrgMetadataCatalog: { find },
      },
    };
    const adapter = new OrgMetadataCatalogAdapter({
      getServicesApi: () => Effect.succeed(api),
    });

    await expect(
      Effect.runPromise(
        adapter.search({
          kind: 'apex-class',
          name: 'billing.InvoiceService',
        }),
      ),
    ).resolves.toEqual({
      kind: 'apex-source',
      uri: 'sf-org-metadata:/orgs/00D/ApexClass/billing.InvoiceService.cls',
    });
    expect(find).toHaveBeenCalledWith({
      evidence: [{ type: 'ApexClass', fullName: 'billing.InvoiceService' }],
      resultKinds: ['component', 'sobject'],
    });
  });

  it('maps a missing catalog API to a quiet not-found result', async () => {
    const adapter = new OrgMetadataCatalogAdapter({
      getServicesApi: () =>
        Effect.succeed({
          services: { prebuiltServicesDependencies: Context.empty() },
        }),
    });

    await expect(
      Effect.runPromise(
        adapter.search({ kind: 'trigger', name: 'InvoiceTrigger' }),
      ),
    ).resolves.toEqual({
      kind: 'not-found',
      artifactKind: 'trigger',
      name: 'InvoiceTrigger',
    });
  });

  it('maps catalog query failures to a quiet not-found result', async () => {
    const api: OrgMetadataCatalogServicesApi = {
      services: {
        prebuiltServicesDependencies: Context.empty(),
        OrgMetadataCatalog: {
          find: () => Effect.fail(new Error('No default org')),
        },
      },
    };
    const adapter = new OrgMetadataCatalogAdapter({
      getServicesApi: () => Effect.succeed(api),
    });

    await expect(
      Effect.runPromise(
        adapter.search({ kind: 'sobject', name: 'Property__c' }),
      ),
    ).resolves.toEqual({
      kind: 'not-found',
      artifactKind: 'sobject',
      name: 'Property__c',
    });
  });
});
