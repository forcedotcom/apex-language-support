/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import { OrgMetadataCatalog } from '@salesforce/vscode-services/v2';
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
      v2: {
        services: {
          prebuiltServicesDependencies: Context.make(OrgMetadataCatalog, {
            find,
          }),
          OrgMetadataCatalog,
        },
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

  it('yields the catalog service from the prebuilt dependencies', async () => {
    const find = vi.fn(() =>
      Effect.succeed([
        {
          _tag: 'component' as const,
          reference: { type: 'ApexClass', fullName: 'InvoiceService' },
          entry: {
            documentUri: documentUri(
              'sf-org-metadata:/orgs/00D/ApexClass/InvoiceService.cls',
            ),
          },
        },
      ]),
    );
    const api: OrgMetadataCatalogServicesApi = {
      v2: {
        services: {
          prebuiltServicesDependencies: Context.make(OrgMetadataCatalog, {
            find,
          }),
          OrgMetadataCatalog,
        },
      },
    };
    const adapter = new OrgMetadataCatalogAdapter({
      getServicesApi: () => Effect.succeed(api),
    });

    await expect(
      Effect.runPromise(
        adapter.search({ kind: 'apex-class', name: 'InvoiceService' }),
      ),
    ).resolves.toEqual({
      kind: 'apex-source',
      uri: 'sf-org-metadata:/orgs/00D/ApexClass/InvoiceService.cls',
    });
    expect(find).toHaveBeenCalledWith({
      evidence: [{ type: 'ApexClass', fullName: 'InvoiceService' }],
      resultKinds: ['component', 'sobject'],
    });
  });

  it('uses only catalog-recorded field documents for sObject field definitions', async () => {
    const find = vi.fn(() =>
      Effect.succeed([
        {
          _tag: 'component' as const,
          reference: { type: 'CustomObject', fullName: 'ContentVersion' },
          entry: {
            documentUri: documentUri(
              'sf-org-metadata:/orgs/00D/CustomObject/ContentVersion',
            ),
          },
        },
        {
          _tag: 'sobject' as const,
          reference: { type: 'CustomObject', fullName: 'ContentVersion' },
          description: {
            name: 'ContentVersion',
            label: 'Content Version',
            custom: false,
            queryable: true,
            fields: [
              {
                name: 'Title',
                label: 'Title',
                type: 'string',
                referenceTo: [],
                relationshipName: null,
                nillable: false,
              },
              {
                name: 'ContentSize',
                label: 'Content Size',
                type: 'int',
                referenceTo: [],
                relationshipName: null,
                nillable: true,
              },
            ],
          },
        },
      ]),
    );
    const getChildren = vi.fn(() =>
      Effect.succeed([
        {
          kind: 'component' as const,
          reference: {
            type: 'CustomField',
            fullName: 'ContentVersion.Title',
          },
          documentUri: documentUri(
            'sf-org-metadata:/orgs/00D/CustomField/ContentVersion.Title.field-meta.xml',
          ),
        },
      ]),
    );
    const api: OrgMetadataCatalogServicesApi = {
      v2: {
        services: {
          prebuiltServicesDependencies: Context.make(OrgMetadataCatalog, {
            find,
            getChildren,
          }),
          OrgMetadataCatalog,
        },
      },
    };
    const adapter = new OrgMetadataCatalogAdapter({
      getServicesApi: () => Effect.succeed(api),
    });

    await expect(
      Effect.runPromise(
        adapter.search({ kind: 'sobject', name: 'ContentVersion' }),
      ),
    ).resolves.toEqual({
      kind: 'sobject-describe',
      artifact: {
        identifierType: 'sobject',
        name: 'ContentVersion',
        describe: {
          name: 'ContentVersion',
          label: 'Content Version',
          labelPlural: 'Content Version',
          custom: false,
          queryable: true,
          definitionTarget: {
            uri: 'sf-org-metadata:/orgs/00D/CustomObject/ContentVersion',
          },
          fields: [
            {
              name: 'Title',
              label: 'Title',
              type: 'string',
              referenceTo: [],
              nillable: false,
              definitionTarget: {
                uri: 'sf-org-metadata:/orgs/00D/CustomField/ContentVersion.Title.field-meta.xml',
              },
            },
            {
              name: 'ContentSize',
              label: 'Content Size',
              type: 'int',
              referenceTo: [],
              nillable: true,
              definitionTarget: {
                uri: 'sf-org-metadata:/orgs/00D/CustomObject/ContentVersion',
              },
            },
          ],
        },
      },
    });
    expect(getChildren).toHaveBeenCalledWith({
      type: 'CustomObject',
      fullName: 'ContentVersion',
    });
  });

  it('returns an org-only sObject describe from the workspace phase', async () => {
    const find = vi.fn(() =>
      Effect.succeed([
        {
          _tag: 'component' as const,
          reference: { type: 'CustomObject', fullName: 'ContentVersion' },
          entry: {
            documentUri: documentUri(
              'sf-org-metadata:/orgs/00D/CustomObject/ContentVersion',
            ),
          },
        },
        {
          _tag: 'sobject' as const,
          reference: { type: 'CustomObject', fullName: 'ContentVersion' },
          description: {
            name: 'ContentVersion',
            label: 'Content Version',
            custom: false,
            queryable: true,
            fields: [],
          },
        },
      ]),
    );
    const api: OrgMetadataCatalogServicesApi = {
      v2: {
        services: {
          prebuiltServicesDependencies: Context.make(OrgMetadataCatalog, {
            find,
          }),
          OrgMetadataCatalog,
        },
      },
    };
    const adapter = new OrgMetadataCatalogAdapter({
      getServicesApi: () => Effect.succeed(api),
    });

    await expect(
      adapter.resolveWorkspace([
        { name: 'ContentVersion', identifierType: 'sobject' },
      ]),
    ).resolves.toEqual(
      new Map([
        [
          'sobject:contentversion',
          {
            kind: 'sobject',
            artifact: expect.objectContaining({
              identifierType: 'sobject',
              name: 'ContentVersion',
            }),
          },
        ],
      ]),
    );
    expect(find).toHaveBeenCalledOnce();
  });

  it('coalesces concurrent catalog reads for the same sObject', async () => {
    let resolveFind: (
      results: readonly {
        readonly _tag: 'not-found';
        readonly reference: {
          readonly type: string;
          readonly fullName: string;
        };
      }[],
    ) => void = () => undefined;
    const results = new Promise<
      readonly {
        readonly _tag: 'not-found';
        readonly reference: {
          readonly type: string;
          readonly fullName: string;
        };
      }[]
    >((resolve) => {
      resolveFind = resolve;
    });
    const find = vi.fn(() => Effect.promise(() => results));
    const api: OrgMetadataCatalogServicesApi = {
      v2: {
        services: {
          prebuiltServicesDependencies: Context.make(OrgMetadataCatalog, {
            find,
          }),
          OrgMetadataCatalog,
        },
      },
    };
    const adapter = new OrgMetadataCatalogAdapter({
      getServicesApi: () => Effect.succeed(api),
    });

    const first = Effect.runPromise(
      adapter.search({ kind: 'sobject', name: 'ContentVersion' }),
    );
    const second = Effect.runPromise(
      adapter.search({ kind: 'sobject', name: 'ContentVersion' }),
    );
    await vi.waitFor(() => expect(find).toHaveBeenCalledOnce());
    resolveFind([
      {
        _tag: 'not-found',
        reference: { type: 'CustomObject', fullName: 'ContentVersion' },
      },
    ]);

    await expect(Promise.all([first, second])).resolves.toEqual([
      { kind: 'not-found', artifactKind: 'sobject', name: 'ContentVersion' },
      { kind: 'not-found', artifactKind: 'sobject', name: 'ContentVersion' },
    ]);
  });

  it('maps a missing catalog API to a quiet not-found result', async () => {
    const adapter = new OrgMetadataCatalogAdapter({
      getServicesApi: () =>
        Effect.succeed({
          v2: {
            services: { prebuiltServicesDependencies: Context.empty() },
          },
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
      v2: {
        services: {
          prebuiltServicesDependencies: Context.make(OrgMetadataCatalog, {
            find: () => Effect.fail(new Error('No default org')),
          }),
          OrgMetadataCatalog,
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
