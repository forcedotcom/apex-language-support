/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import type {
  MissingArtifactPayload,
  WireIdentifierSpec,
} from '@salesforce/apex-lsp-shared';
import { isWithinSObjectWireLimit } from '@salesforce/apex-lsp-shared';
import type {
  OrgArtifactRequest,
  OrgArtifactSearchResult,
  WorkspaceArtifactResolution,
} from '@salesforce/apex-lsp-client';
import * as Effect from 'effect/Effect';
import type {
  OrgMetadataCatalogComponentReference,
  OrgMetadataCatalogEntry,
  OrgMetadataCatalogFindResult,
} from '@salesforce/vscode-services/v2';
import { runWithExtensionTracing } from '../observability/extensionTracing';
import {
  getSalesforceServicesExtension,
  getServicesApi,
  type ServicesApiProvider,
} from './salesforce-services-extension';
import {
  getOrgSObjectDocumentStore,
  type OrgSObjectDocumentStore,
} from './org-sobject-document-store';

interface CatalogLookup {
  readonly results: readonly OrgMetadataCatalogFindResult[];
  readonly children: readonly OrgMetadataCatalogEntry[];
}

const vscodeServicesApiProvider: ServicesApiProvider = { getServicesApi };

/** Adapts parser-owned evidence to the published Services catalog API. */
export class OrgMetadataCatalogAdapter {
  private readonly inFlightFinds = new Map<string, Promise<CatalogLookup>>();

  constructor(
    private readonly provider: ServicesApiProvider = vscodeServicesApiProvider,
    private readonly sObjectDocumentStore: OrgSObjectDocumentStore = getOrgSObjectDocumentStore(),
  ) {}

  isAvailable(): boolean {
    return getSalesforceServicesExtension() !== undefined;
  }

  async resolveWorkspace(
    identifiers: readonly WireIdentifierSpec[],
  ): Promise<ReadonlyMap<string, WorkspaceArtifactResolution>> {
    const results = await this.find(identifiers);
    const components = componentResults(results.results);
    const resolutions: [string, WorkspaceArtifactResolution][] = [];
    for (const identifier of identifiers) {
      const reference = evidenceForIdentifier(identifier);
      const component = components.get(referenceKey(reference));
      const key = workspaceKey(identifier);
      const sobject = findSObject(results.results, reference);
      // A catalog describe is self-contained and valid for both workspace and
      // org-only SObjects. Do not discard it merely because the object has no
      // workspace source: doing so makes the resolver issue a second catalog
      // lookup in its org fallback, which can make Services materialize the
      // same remote metadata twice.
      if (sobject) {
        resolutions.push([
          key,
          {
            kind: 'sobject',
            artifact: toSObjectPayload(
              sobject,
              component,
              results.children,
              this.sObjectDocumentStore,
            ),
          },
        ]);
      } else if (component?.entry.workspaceUri) {
        resolutions.push([
          key,
          { kind: 'source', uri: component.entry.workspaceUri.toString() },
        ]);
      }
    }
    return new Map(resolutions);
  }

  search(request: OrgArtifactRequest): Effect.Effect<OrgArtifactSearchResult> {
    return Effect.tryPromise(() =>
      this.find([identifierForRequest(request)]),
    ).pipe(
      Effect.map((results) =>
        toSearchResult(request, results, this.sObjectDocumentStore),
      ),
      Effect.catch(() => Effect.succeed(notFoundResult(request))),
    );
  }

  private find(
    identifiers: readonly WireIdentifierSpec[],
  ): Promise<CatalogLookup> {
    const key = catalogFindKey(identifiers);
    const inFlight = this.inFlightFinds.get(key);
    if (inFlight) return inFlight;

    const find = this.findFromCatalog(identifiers);
    this.inFlightFinds.set(key, find);
    void find.then(
      () => {
        if (this.inFlightFinds.get(key) === find) {
          this.inFlightFinds.delete(key);
        }
      },
      () => {
        if (this.inFlightFinds.get(key) === find) {
          this.inFlightFinds.delete(key);
        }
      },
    );
    return find;
  }

  private async findFromCatalog(
    identifiers: readonly WireIdentifierSpec[],
  ): Promise<CatalogLookup> {
    const catalogFind = this.provider.getServicesApi().pipe(
      Effect.flatMap((api) =>
        Effect.gen(function* () {
          const catalog = yield* api.v2.services.OrgMetadataCatalog;
          const results = yield* catalog.find({
            evidence: identifiers.map(evidenceForIdentifier),
            resultKinds: ['component', 'sobject'],
          });
          const children = yield* Effect.forEach(
            sObjectComponentReferences(results),
            (reference) =>
              catalog
                .getChildren(reference)
                .pipe(Effect.catch(() => Effect.succeed([]))),
            { concurrency: 'unbounded' },
          ).pipe(Effect.map((entries) => entries.flat()));
          return { results, children } satisfies CatalogLookup;
        }).pipe(Effect.provide(api.v2.services.prebuiltServicesDependencies)),
      ),
    );
    const tracedCatalogFind = Effect.annotateCurrentSpan({
      evidenceCount: identifiers.length,
      metadataTypeCount: new Set(
        identifiers.map((identifier) => evidenceForIdentifier(identifier).type),
      ).size,
    }).pipe(
      Effect.andThen(catalogFind),
      Effect.withSpan('apex.findMissingArtifact.catalogFind'),
    );
    return runWithExtensionTracing(tracedCatalogFind);
  }
}

function evidenceForIdentifier(
  identifier: WireIdentifierSpec,
): OrgMetadataCatalogComponentReference {
  return {
    type:
      identifier.identifierType === 'sobject'
        ? 'CustomObject'
        : identifier.identifierType === 'trigger'
          ? 'ApexTrigger'
          : 'ApexClass',
    fullName: identifier.name,
  };
}

function catalogFindKey(identifiers: readonly WireIdentifierSpec[]): string {
  return identifiers
    .map(evidenceForIdentifier)
    .map(referenceKey)
    .sort()
    .join('|');
}

function identifierForRequest(request: OrgArtifactRequest): WireIdentifierSpec {
  return { name: request.name, identifierType: request.kind };
}

function componentResults(
  results: readonly OrgMetadataCatalogFindResult[],
): ReadonlyMap<
  string,
  Extract<OrgMetadataCatalogFindResult, { _tag: 'component' }>
> {
  return new Map(
    results.flatMap((result) =>
      result._tag === 'component'
        ? [[referenceKey(result.reference), result] as const]
        : [],
    ),
  );
}

function findSObject(
  results: readonly OrgMetadataCatalogFindResult[],
  reference: OrgMetadataCatalogComponentReference,
): Extract<OrgMetadataCatalogFindResult, { _tag: 'sobject' }> | undefined {
  return results.find(
    (
      result,
    ): result is Extract<OrgMetadataCatalogFindResult, { _tag: 'sobject' }> =>
      result._tag === 'sobject' &&
      referenceKey(result.reference) === referenceKey(reference),
  );
}

function toSearchResult(
  request: OrgArtifactRequest,
  lookup: CatalogLookup,
  sObjectDocumentStore: OrgSObjectDocumentStore,
): OrgArtifactSearchResult {
  const reference = evidenceForIdentifier(identifierForRequest(request));
  const component = componentResults(lookup.results).get(
    referenceKey(reference),
  );
  if (request.kind === 'sobject') {
    const sobject = findSObject(lookup.results, reference);
    return sobject
      ? toSObjectSearchResult(
          request,
          toSObjectPayload(
            sobject,
            component,
            lookup.children,
            sObjectDocumentStore,
          ),
        )
      : notFoundResult(request);
  }
  return component
    ? {
        kind: request.kind === 'apex-class' ? 'apex-source' : 'trigger-source',
        uri: (
          component.entry.workspaceUri ?? component.entry.documentUri
        ).toString(),
      }
    : notFoundResult(request);
}

function toSObjectSearchResult(
  request: OrgArtifactRequest,
  artifact: MissingArtifactPayload,
): OrgArtifactSearchResult {
  return isWithinSObjectWireLimit(artifact)
    ? { kind: 'sobject-describe', artifact }
    : notFoundResult(request);
}

function toSObjectPayload(
  result: Extract<OrgMetadataCatalogFindResult, { _tag: 'sobject' }>,
  component:
    Extract<OrgMetadataCatalogFindResult, { _tag: 'component' }> | undefined,
  children: readonly OrgMetadataCatalogEntry[],
  sObjectDocumentStore: OrgSObjectDocumentStore,
): MissingArtifactPayload {
  const { name, label, custom, queryable, fields } = result.description;
  const fallbackDocument = component
    ? undefined
    : sObjectDocumentStore.stage({
        name,
        ...(label !== undefined && { label, labelPlural: label }),
        custom,
        ...(queryable !== undefined && { queryable }),
        fields: fields.map(({ relationshipName, ...field }) => ({
          ...field,
          ...(relationshipName ? { relationshipName } : {}),
        })),
      });
  const definitionTarget = component
    ? {
        uri: (
          component.entry.workspaceUri ?? component.entry.documentUri
        ).toString(),
      }
    : fallbackDocument!.definitionTarget;
  return {
    identifierType: 'sobject',
    name,
    describe: {
      name,
      ...(label !== undefined && { label, labelPlural: label }),
      custom,
      ...(queryable !== undefined && { queryable }),
      definitionTarget,
      fields: fields.map(({ relationshipName, ...field }) => ({
        ...field,
        ...(relationshipName ? { relationshipName } : {}),
        definitionTarget:
          definitionTargetForField(result.reference, field.name, children) ??
          fallbackDocument?.fieldTargets.get(field.name.toLowerCase()) ??
          definitionTarget,
      })),
    },
  };
}

function sObjectComponentReferences(
  results: readonly OrgMetadataCatalogFindResult[],
): readonly OrgMetadataCatalogComponentReference[] {
  const components = componentResults(results);
  return results.flatMap((result) =>
    result._tag === 'sobject' && components.has(referenceKey(result.reference))
      ? [result.reference]
      : [],
  );
}

function definitionTargetForField(
  sobject: OrgMetadataCatalogComponentReference,
  fieldName: string,
  children: readonly OrgMetadataCatalogEntry[],
): { readonly uri: string } | undefined {
  const fieldReference: OrgMetadataCatalogComponentReference = {
    type: 'CustomField',
    fullName: `${sobject.fullName}.${fieldName}`,
  };
  const child = children.find(
    (candidate) =>
      candidate.kind === 'component' &&
      referenceKey(candidate.reference) === referenceKey(fieldReference),
  );
  if (!child) return undefined;
  return {
    uri: (child.workspaceUri ?? child.documentUri).toString(),
  };
}

function referenceKey(reference: OrgMetadataCatalogComponentReference): string {
  return `${reference.type}:${reference.fullName}`.toLowerCase();
}

function workspaceKey(identifier: WireIdentifierSpec): string {
  return `${identifier.identifierType ?? 'apex-class'}:${identifier.name}`.toLowerCase();
}

function notFoundResult(request: OrgArtifactRequest): OrgArtifactSearchResult {
  return { kind: 'not-found', artifactKind: request.kind, name: request.name };
}
