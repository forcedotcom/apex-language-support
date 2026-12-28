/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import type { Mock, MockedFunction } from 'vitest';
import { vi } from 'vitest';
import type { FindMissingArtifactParams } from '@salesforce/apex-lsp-shared';
import * as Effect from 'effect/Effect';
import * as vscode from 'vscode';
import { NoTargetOrgConfiguredError } from '@salesforce/vscode-services/v2';
import { logToOutputChannel } from '../src/logging';
import {
  handleFindMissingArtifact,
  type MissingArtifactHandlerDependencies,
} from '../src/missing-artifact-handler';
import type {
  OrgArtifactRequest,
  OrgArtifactSearchResult,
} from '@salesforce/apex-lsp-client';

vi.mock('../src/logging', () => ({
  logToOutputChannel: vi.fn(),
}));

const context = { subscriptions: [] } as unknown as vscode.ExtensionContext;

function params(
  identifiers: FindMissingArtifactParams['identifiers'],
  mode: 'blocking' | 'background' = 'blocking',
  requestKind: FindMissingArtifactParams['origin']['requestKind'] = 'definition',
): FindMissingArtifactParams {
  return {
    identifiers,
    origin: {
      uri: 'file:///workspace/Consumer.cls',
      requestKind,
    },
    mode,
    maxCandidatesToOpen: 10,
  };
}

function rawDescribe(name: string) {
  return {
    name,
    label: name,
    labelPlural: `${name}s`,
    custom: name.includes('__'),
    queryable: true,
    fields: [
      {
        name: 'Name',
        label: 'Name',
        type: 'string',
        nillable: false,
      },
    ],
  };
}

function createDependencies(
  resolve: (
    request: OrgArtifactRequest,
  ) => OrgArtifactSearchResult | Effect.Effect<OrgArtifactSearchResult>,
) {
  const telemetry: Record<string, unknown>[] = [];
  const search = vi.fn((request: OrgArtifactRequest) => {
    const result = resolve(request);
    return Effect.isEffect(result) ? result : Effect.succeed(result);
  });
  const isServicesAvailable = vi.fn(() => true);
  const notifyServicesUnavailable = vi.fn().mockResolvedValue(undefined);
  const dependencies: MissingArtifactHandlerDependencies = {
    catalogAdapter: {
      isAvailable: () => true,
      search,
      resolveWorkspace: vi.fn().mockResolvedValue(new Map()),
    },
    servicesAvailability: {
      isAvailable: isServicesAvailable,
      notifyUnavailable: notifyServicesUnavailable,
    },
    recordTelemetry: (event) => telemetry.push(event),
  };
  return {
    dependencies,
    search,
    telemetry,
    workspaceResolve: dependencies.catalogAdapter
      .resolveWorkspace as MockedFunction<
      MissingArtifactHandlerDependencies['catalogAdapter']['resolveWorkspace']
    >,
    isServicesAvailable,
    notifyServicesUnavailable,
  };
}

describe('handleFindMissingArtifact', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (vscode.workspace.openTextDocument as Mock).mockResolvedValue({
      uri: 'opened',
    });
    (vscode.window.showTextDocument as Mock).mockResolvedValue(undefined);
  });

  it('resolves a decomposed workspace sObject before querying the org', async () => {
    const objectUri = vscode.Uri.parse(
      'file:///workspace/objects/Property__c/Property__c.object-meta.xml',
    );
    const addressUri = vscode.Uri.parse(
      'file:///workspace/objects/Property__c/fields/Address__c.field-meta.xml',
    );
    const harness = createDependencies(() => ({
      kind: 'not-found',
      artifactKind: 'sobject',
      name: 'Property__c',
    }));
    harness.workspaceResolve.mockResolvedValue(
      new Map([
        [
          'sobject:property__c',
          {
            kind: 'sobject',
            artifact: {
              identifierType: 'sobject',
              name: 'Property__c',
              describe: {
                name: 'Property__c',
                label: 'Property',
                labelPlural: 'Properties',
                custom: true,
                definitionTarget: { uri: objectUri.toString() },
                fields: [
                  {
                    name: 'Address__c',
                    type: 'string',
                    length: 100,
                    definitionTarget: { uri: addressUri.toString() },
                  },
                  {
                    name: 'Name',
                    type: 'string',
                    definitionTarget: { uri: objectUri.toString() },
                  },
                  {
                    name: 'LastActivityDate',
                    type: 'date',
                    definitionTarget: { uri: objectUri.toString() },
                  },
                ],
              },
            },
          },
        ],
      ]),
    );

    const result = await handleFindMissingArtifact(
      params([{ name: 'Property__c', identifierType: 'sobject' }]),
      context,
      harness.dependencies,
    );

    expect(harness.search).not.toHaveBeenCalled();
    expect(harness.workspaceResolve).toHaveBeenCalledWith([
      expect.objectContaining({
        name: 'Property__c',
        identifierType: 'sobject',
      }),
    ]);
    expect(result).toMatchObject({
      artifacts: [
        {
          identifierType: 'sobject',
          name: 'Property__c',
          describe: {
            label: 'Property',
            labelPlural: 'Properties',
            definitionTarget: { uri: objectUri.toString() },
            fields: expect.arrayContaining([
              expect.objectContaining({
                name: 'Address__c',
                type: 'string',
                length: 100,
                definitionTarget: { uri: addressUri.toString() },
              }),
              expect.objectContaining({
                name: 'Name',
                definitionTarget: { uri: objectUri.toString() },
              }),
              expect.objectContaining({ name: 'LastActivityDate' }),
            ]),
          },
        },
      ],
    });
  });

  it('resolves a mixed batch workspace-first, then uses typed org searches', async () => {
    const harness = createDependencies((request) => {
      if (request.kind === 'sobject') {
        return {
          kind: 'sobject-describe',
          artifact: {
            identifierType: 'sobject',
            name: request.name,
            describe: {
              ...rawDescribe(request.name),
              definitionTarget: { uri: 'sf-org-metadata:/CustomObject' },
              fields: rawDescribe(request.name).fields.map((field) => ({
                ...field,
                definitionTarget: { uri: 'sf-org-metadata:/CustomObject' },
              })),
            },
          },
        };
      }
      if (request.kind === 'trigger') {
        return {
          kind: 'trigger-source',
          uri: `sf-org-metadata:///ApexTrigger/${request.name}.trigger`,
        };
      }
      return {
        kind: 'not-found',
        artifactKind: request.kind,
        name: request.name,
      };
    });
    harness.workspaceResolve.mockResolvedValue(
      new Map([
        [
          'apex-class:localclass',
          {
            kind: 'source',
            uri: 'file:///workspace/LocalClass.cls',
          },
        ],
      ]),
    );

    const result = await handleFindMissingArtifact(
      params([
        { name: 'LocalClass', identifierType: 'apex-class' },
        { name: 'Invoice__c', identifierType: 'sobject' },
        { name: 'InvoiceTrigger', identifierType: 'trigger' },
      ]),
      context,
      harness.dependencies,
    );

    expect(result).toMatchObject({
      artifacts: [
        {
          identifierType: 'sobject',
          name: 'Invoice__c',
        },
      ],
    });
    expect('opened' in result ? result.opened : []).toEqual(
      expect.arrayContaining([
        'file:///workspace/LocalClass.cls',
        expect.stringMatching(/InvoiceTrigger\.trigger$/i),
      ]),
    );
    expect(harness.search.mock.calls.map(([request]) => request)).toEqual([
      { kind: 'sobject', name: 'Invoice__c', generation: 0 },
      { kind: 'trigger', name: 'InvoiceTrigger', generation: 0 },
    ]);
    expect(vscode.window.showTextDocument).toHaveBeenCalledTimes(2);
    expect(harness.telemetry).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: 'org_artifact_resolution',
          identifierType: 'sobject',
          outcome: 'resolved',
          fieldCount: 1,
          serializedBytes: expect.any(Number),
          placeholderLifetimeMs: expect.any(Number),
        }),
        expect.objectContaining({
          type: 'org_artifact_resolution',
          identifierType: 'trigger',
          outcome: 'resolved',
        }),
      ]),
    );
    expect(JSON.stringify(harness.telemetry)).not.toMatch(
      /Invoice__c|InvoiceTrigger|Consumer|workspace/i,
    );
  });

  it('opens background documents without showing editors', async () => {
    const harness = createDependencies((request) => ({
      kind: 'apex-source',
      uri: `sf-org-metadata:///ApexClass/${request.name}.cls`,
    }));

    const result = await handleFindMissingArtifact(
      params(
        [{ name: 'RemoteClass', identifierType: 'apex-class' }],
        'background',
      ),
      context,
      harness.dependencies,
    );

    expect(result).toMatchObject({
      opened: [expect.stringMatching(/RemoteClass\.cls$/i)],
    });
    expect(vscode.workspace.openTextDocument).toHaveBeenCalledTimes(1);
    expect(vscode.window.showTextDocument).not.toHaveBeenCalled();
  });

  it('returns not found when a catalog lookup exceeds the request timeout', async () => {
    const never = new Promise<OrgArtifactSearchResult>(() => undefined);
    const harness = createDependencies(() => Effect.promise(() => never));

    await expect(
      handleFindMissingArtifact(
        {
          ...params([{ name: 'Slow__c', identifierType: 'sobject' }]),
          timeoutMsHint: 1,
        },
        context,
        harness.dependencies,
      ),
    ).resolves.toEqual({ notFound: true });
    expect(harness.telemetry).toContainEqual({
      type: 'org_artifact_resolution',
      outcome: 'timeout',
      artifactCount: 1,
      identifierTypes: 'sobject',
    });
  });

  it('opens a namespaced catalog document URI', async () => {
    const harness = createDependencies((request) => ({
      kind: 'apex-source',
      uri: `sf-org-metadata:///ApexClass/${request.name}.cls`,
    }));
    const request = params([
      {
        name: 'billing.RemoteService',
        identifierType: 'apex-class',
      },
    ]);

    const result = await handleFindMissingArtifact(
      request,
      context,
      harness.dependencies,
    );
    expect(result).toMatchObject({
      opened: ['sf-org-metadata:///ApexClass/billing.RemoteService.cls'],
    });
  });

  it('does not show an Apex class resolved for a blocking hover request', async () => {
    const harness = createDependencies((request) => ({
      kind: 'not-found',
      artifactKind: request.kind,
      name: request.name,
    }));
    harness.workspaceResolve.mockResolvedValue(
      new Map([
        [
          'apex-class:classa',
          {
            kind: 'source',
            uri: 'file:///workspace/ClassA.cls',
          },
        ],
      ]),
    );

    const ingestDocument = vi.fn();
    await handleFindMissingArtifact(
      params(
        [{ name: 'ClassA', identifierType: 'apex-class' }],
        'blocking',
        'hover',
      ),
      context,
      harness.dependencies,
      ingestDocument,
    );

    expect(vscode.workspace.openTextDocument).toHaveBeenCalledTimes(1);
    expect(vscode.window.showTextDocument).not.toHaveBeenCalled();
    expect(ingestDocument).toHaveBeenCalledTimes(1);
  });

  it('does not show an org Apex class resolved for a blocking hover request', async () => {
    const harness = createDependencies((request) => ({
      kind: 'apex-source',
      uri: `sf-org-metadata:///ApexClass/${request.name}.cls`,
    }));

    await handleFindMissingArtifact(
      params(
        [{ name: 'RemoteClass', identifierType: 'apex-class' }],
        'blocking',
        'hover',
      ),
      context,
      harness.dependencies,
    );

    expect(vscode.workspace.openTextDocument).toHaveBeenCalledTimes(1);
    expect(vscode.window.showTextDocument).not.toHaveBeenCalled();
  });

  it('does not show an Apex class resolved for a blocking implementation request', async () => {
    const harness = createDependencies((request) => ({
      kind: 'not-found',
      artifactKind: request.kind,
      name: request.name,
    }));
    harness.workspaceResolve.mockResolvedValue(
      new Map([
        [
          'apex-class:implementationclass',
          {
            kind: 'source',
            uri: 'file:///workspace/ImplementationClass.cls',
          },
        ],
      ]),
    );

    await handleFindMissingArtifact(
      params(
        [{ name: 'ImplementationClass', identifierType: 'apex-class' }],
        'blocking',
        'implementation',
      ),
      context,
      harness.dependencies,
    );

    expect(vscode.window.showTextDocument).not.toHaveBeenCalled();
  });

  it('keeps an untyped ambiguous identifier on the Apex-class branch', async () => {
    const harness = createDependencies((request) => ({
      kind: 'not-found',
      artifactKind: request.kind,
      name: request.name,
    }));

    await expect(
      handleFindMissingArtifact(
        params([{ name: 'Account' }]),
        context,
        harness.dependencies,
      ),
    ).resolves.toEqual({ notFound: true });
    expect(harness.search).toHaveBeenCalledWith({
      kind: 'apex-class',
      name: 'Account',
      generation: 0,
    });
  });

  it('deduplicates by normalized type and name without cross-type suppression', async () => {
    const harness = createDependencies((request) =>
      request.kind === 'sobject'
        ? {
            kind: 'sobject-describe',
            artifact: {
              identifierType: 'sobject',
              name: 'Account',
              describe: {
                ...rawDescribe('Account'),
                definitionTarget: { uri: 'sf-org-metadata:/CustomObject' },
                fields: [],
              },
            },
          }
        : {
            kind: 'not-found',
            artifactKind: request.kind,
            name: request.name,
          },
    );

    const result = await handleFindMissingArtifact(
      params([
        { name: 'Account', identifierType: 'apex-class' },
        { name: 'account', identifierType: 'apex-class' },
        { name: 'Account', identifierType: 'sobject' },
      ]),
      context,
      harness.dependencies,
    );

    expect(result).toMatchObject({
      artifacts: [{ name: 'Account' }],
    });
    expect(harness.search).toHaveBeenCalledTimes(2);
  });

  it('routes every supported suffix when explicitly typed as an sObject', async () => {
    const suffixes = [
      '__c',
      '__C',
      '__r',
      '__R',
      '__e',
      '__E',
      '__b',
      '__B',
      '__m',
      '__M',
      '__x',
      '__X',
    ];
    const harness = createDependencies((request) => ({
      kind: 'sobject-describe',
      artifact: {
        identifierType: 'sobject',
        name: request.name,
        describe: {
          ...rawDescribe(request.name),
          definitionTarget: { uri: 'sf-org-metadata:/CustomObject' },
          fields: [],
        },
      },
    }));

    const result = await handleFindMissingArtifact(
      params(
        suffixes.map((suffix, index) => ({
          name: `Object${index}${suffix}`,
          identifierType: 'sobject',
        })),
      ),
      context,
      harness.dependencies,
    );

    expect('artifacts' in result ? result.artifacts : []).toHaveLength(
      suffixes.length,
    );
    expect(harness.search).toHaveBeenCalledTimes(suffixes.length);
  });

  it('maps oversized sObjects to existing not-found suppression', async () => {
    const harness = createDependencies((request) => ({
      kind: 'sobject-describe',
      artifact: {
        identifierType: 'sobject',
        name: request.name,
        describe: {
          ...rawDescribe(request.name),
          definitionTarget: { uri: 'sf-org-metadata:/CustomObject' },
          fields: [
            {
              name: 'Huge__c',
              type: 'string',
              label: 'x'.repeat(5 * 1024 * 1024),
              definitionTarget: { uri: 'sf-org-metadata:/CustomObject' },
            },
          ],
        },
      },
    }));

    await expect(
      handleFindMissingArtifact(
        params([{ name: 'Huge__c', identifierType: 'sobject' }]),
        context,
        harness.dependencies,
      ),
    ).resolves.toEqual({ notFound: true });
  });

  it.each([
    {
      label: 'not found',
      result: {
        kind: 'not-found',
        artifactKind: 'apex-class',
        name: 'Missing',
      } as const,
    },
    {
      label: 'services unavailable',
      result: {
        kind: 'unavailable',
        artifactKind: 'apex-class',
        name: 'Missing',
        reason: 'services-extension-unavailable',
      } as const,
    },
    {
      label: 'no active org',
      result: {
        kind: 'unavailable',
        artifactKind: 'apex-class',
        name: 'Missing',
        reason: 'no-active-org',
      } as const,
    },
    {
      label: 'Tooling API failure',
      result: {
        kind: 'unavailable',
        artifactKind: 'apex-class',
        name: 'Missing',
        reason: 'request-failed',
      } as const,
    },
    {
      label: 'describe failure',
      result: {
        kind: 'unavailable',
        artifactKind: 'sobject',
        name: 'Missing',
        reason: 'request-failed',
      } as const,
    },
    {
      label: 'authorization failure',
      result: {
        kind: 'unavailable',
        artifactKind: 'sobject',
        name: 'Missing',
        reason: 'authorization-failed',
      } as const,
    },
    {
      label: 'insufficient access',
      result: {
        kind: 'unavailable',
        artifactKind: 'sobject',
        name: 'Missing',
        reason: 'authorization-failed',
        message: 'INSUFFICIENT_ACCESS',
      } as const,
    },
    {
      label: 'unsupported web host',
      result: {
        kind: 'unavailable',
        artifactKind: 'sobject',
        name: 'Missing',
        reason: 'request-failed',
        message: 'Org services are unsupported in this web host',
      } as const,
    },
  ])('maps $label to suppression without retries', async ({ result }) => {
    const harness = createDependencies(() => result);
    const identifierType =
      result.artifactKind === 'sobject' ? 'sobject' : 'apex-class';

    await expect(
      handleFindMissingArtifact(
        params([{ name: 'Missing', identifierType }]),
        context,
        harness.dependencies,
      ),
    ).resolves.toEqual({ notFound: true });
    expect(harness.search).toHaveBeenCalledTimes(1);
  });

  it('does not start Services-backed lookups when Services is unavailable', async () => {
    const harness = createDependencies(() => ({
      kind: 'not-found',
      artifactKind: 'sobject',
      name: 'Property__c',
    }));
    harness.isServicesAvailable.mockReturnValue(false);

    await expect(
      handleFindMissingArtifact(
        params([{ name: 'Property__c', identifierType: 'sobject' }]),
        context,
        harness.dependencies,
      ),
    ).resolves.toEqual({ notFound: true });

    expect(harness.workspaceResolve).not.toHaveBeenCalled();
    expect(harness.search).not.toHaveBeenCalled();
    expect(harness.notifyServicesUnavailable).toHaveBeenCalledWith([
      'Property__c',
    ]);
    expect(harness.telemetry).toContainEqual({
      type: 'org_artifact_resolution',
      outcome: 'services-extension-unavailable',
      artifactCount: 1,
      identifierTypes: 'sobject',
    });
  });

  it('does not show an availability prompt for background resolution', async () => {
    const harness = createDependencies(() => ({
      kind: 'not-found',
      artifactKind: 'apex-class',
      name: 'MissingClass',
    }));
    harness.isServicesAvailable.mockReturnValue(false);

    await expect(
      handleFindMissingArtifact(
        params(
          [{ name: 'MissingClass', identifierType: 'apex-class' }],
          'background',
        ),
        context,
        harness.dependencies,
      ),
    ).resolves.toEqual({ notFound: true });

    expect(harness.notifyServicesUnavailable).not.toHaveBeenCalled();
    expect(harness.workspaceResolve).not.toHaveBeenCalled();
    expect(harness.search).not.toHaveBeenCalled();
  });

  it('offers the targeted Services extension view for a blocking request', async () => {
    vi.mocked(vscode.extensions.getExtension).mockReturnValue(undefined);
    vi.mocked(vscode.window.showWarningMessage).mockResolvedValue(
      'Show Salesforce Services',
    );

    await expect(
      handleFindMissingArtifact(
        params([{ name: 'Property__c', identifierType: 'sobject' }]),
        context,
      ),
    ).resolves.toEqual({ notFound: true });

    expect(vscode.window.showWarningMessage).toHaveBeenCalledWith(
      expect.stringContaining(
        'Salesforce Services is required to resolve Property__c',
      ),
      'Show Salesforce Services',
    );
    expect(vscode.commands.executeCommand).toHaveBeenCalledWith(
      'workbench.extensions.search',
      '@id:salesforce.salesforcedx-vscode-services',
    );
  });

  it('warns once, then debugs, for a missing target org and falls back to not-found', async () => {
    const harness = createDependencies(() => ({
      kind: 'not-found',
      artifactKind: 'sobject',
      name: 'Property__c',
    }));
    harness.workspaceResolve.mockRejectedValue(
      new NoTargetOrgConfiguredError({ message: 'No target org configured' }),
    );
    const request = params([
      { name: 'Property__c', identifierType: 'sobject' },
    ]);

    const first = await handleFindMissingArtifact(
      request,
      context,
      harness.dependencies,
    );
    const second = await handleFindMissingArtifact(
      request,
      context,
      harness.dependencies,
    );

    expect(first).toEqual({ notFound: true });
    expect(second).toEqual({ notFound: true });
    const calls = (logToOutputChannel as Mock).mock.calls.filter(([message]) =>
      String(message).includes('No target org configured'),
    );
    expect(calls.map(([, type]) => type)).toEqual(['warning', 'debug']);
    expect(calls[0][0]).not.toMatch(/\n\s+at /);
    expect(
      (logToOutputChannel as Mock).mock.calls.some(
        ([, type]) => type === 'error',
      ),
    ).toBe(false);
    expect(vscode.window.showWarningMessage).not.toHaveBeenCalled();
    expect(harness.notifyServicesUnavailable).not.toHaveBeenCalled();
  });

  it('keeps logging other resolution errors at error level', async () => {
    const harness = createDependencies(() => ({
      kind: 'not-found',
      artifactKind: 'sobject',
      name: 'Property__c',
    }));
    harness.workspaceResolve.mockRejectedValue(new Error('boom'));

    await handleFindMissingArtifact(
      params([{ name: 'Property__c', identifierType: 'sobject' }]),
      context,
      harness.dependencies,
    );

    expect(logToOutputChannel).toHaveBeenCalledWith(
      expect.stringContaining('Error resolving artifact'),
      'error',
    );
  });
});
