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
import { Data } from 'effect';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import { runWithExtensionTracing } from '../observability/extensionTracing';
import {
  getSalesforceServicesExtension,
  getServicesApi,
} from './salesforce-services-extension';

type CatalogReference = { readonly type: string; readonly fullName: string };

type CatalogComponentResult = {
  readonly _tag: 'component';
  readonly reference: CatalogReference;
  readonly entry: {
    readonly documentUri: { readonly toString: () => string };
    readonly workspaceUri?: { readonly toString: () => string };
  };
};

type CatalogSObjectResult = {
  readonly _tag: 'sobject';
  readonly reference: CatalogReference;
  readonly description: {
    readonly name: string;
    readonly label: string;
    readonly custom: boolean;
    readonly queryable: boolean;
    readonly fields: readonly {
      readonly name: string;
      readonly label: string;
      readonly type: string;
      readonly referenceTo: readonly string[];
      readonly relationshipName?: string | null;
      readonly nillable: boolean;
      readonly length?: number;
      readonly precision?: number;
      readonly scale?: number;
    }[];
  };
};

type CatalogResult =
  | CatalogComponentResult
  | CatalogSObjectResult
  | { readonly _tag: 'not-found'; readonly reference: CatalogReference };

interface OrgMetadataCatalogService {
  readonly find: (query: {
    readonly evidence: readonly CatalogReference[];
    readonly resultKinds: readonly ('component' | 'sobject')[];
  }) => Effect.Effect<readonly CatalogResult[], unknown, unknown>;
  readonly getChildren?: (
    reference: CatalogReference,
  ) => Effect.Effect<readonly CatalogChildEntry[], unknown, unknown>;
}

type CatalogChildEntry = {
  readonly kind: 'component' | 'folder' | 'type';
  readonly reference: CatalogReference;
  readonly documentUri: { readonly toString: () => string };
  readonly workspaceUri?: { readonly toString: () => string };
};

interface CatalogLookup {
  readonly results: readonly CatalogResult[];
  readonly children: readonly CatalogChildEntry[];
}

export interface OrgMetadataCatalogServicesApi {
  readonly v2: {
    readonly services: {
      readonly prebuiltServicesDependencies: Context.Context<unknown>;
      readonly OrgMetadataCatalog?: Effect.Effect<
        OrgMetadataCatalogService,
        never,
        unknown
      >;
    };
  };
}

export interface ServicesApiProvider {
  readonly getServicesApi: () => Effect.Effect<
    OrgMetadataCatalogServicesApi,
    unknown
  >;
}

export const vscodeServicesApiProvider: {
  readonly getServicesApi: () => Effect.Effect<
    OrgMetadataCatalogServicesApi,
    unknown
  >;
} = {
  getServicesApi: () =>
    getServicesApi() as Effect.Effect<OrgMetadataCatalogServicesApi, unknown>,
};

/** Adapts parser-owned evidence to the published Services catalog API. */
export class OrgMetadataCatalogAdapter {
  private readonly inFlightFinds = new Map<string, Promise<CatalogLookup>>();

  constructor(
    private readonly provider: ServicesApiProvider = vscodeServicesApiProvider,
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
      if (sobject && component) {
        resolutions.push([
          key,
          {
            kind: 'sobject',
            artifact: toSObjectPayload(sobject, component, results.children),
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
      Effect.map((results) => toSearchResult(request, results)),
      Effect.catch((error) =>
        Effect.succeed(
          error instanceof OrgMetadataCatalogUnavailableError ||
            errorMessage(error) === 'OrgMetadataCatalog.find is unavailable'
            ? unavailableResult(request)
            : notFoundResult(request),
        ),
      ),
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
    const api = await Effect.runPromise(this.provider.getServicesApi());
    const services = api.v2.services;
    const catalog = services.OrgMetadataCatalog;
    if (!catalog) {
      throw new OrgMetadataCatalogUnavailableError({
        message: 'OrgMetadataCatalog.find is unavailable',
      });
    }
    // OrgMetadataCatalog is an Effect context-service tag, not its service
    // value. Yield it from the SDK's prebuilt context before calling `find`.
    const catalogFind = Effect.flatMap(catalog, (service) =>
      Effect.gen(function* () {
        const results = yield* service.find({
          evidence: identifiers.map(evidenceForIdentifier),
          resultKinds: ['component', 'sobject'],
        });
        const references = sObjectComponentReferences(results);
        const children = service.getChildren
          ? yield* Effect.forEach(
              references,
              (reference) =>
                service.getChildren!(reference).pipe(
                  Effect.catch(() => Effect.succeed([])),
                ),
              { concurrency: 'unbounded' },
            ).pipe(Effect.map((entries) => entries.flat()))
          : [];
        return { results, children } satisfies CatalogLookup;
      }),
    ).pipe(
      Effect.provide(
        services.prebuiltServicesDependencies as Context.Context<never>,
      ),
    ) as unknown as Effect.Effect<CatalogLookup, unknown, never>;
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

class OrgMetadataCatalogUnavailableError extends Data.TaggedError(
  'OrgMetadataCatalogUnavailableError',
)<{ readonly message: string }> {}

function errorMessage(error: unknown): string | undefined {
  if (error instanceof Error) return error.message;
  if (
    typeof error === 'object' &&
    error !== null &&
    'message' in error &&
    typeof error.message === 'string'
  ) {
    return error.message;
  }
  return undefined;
}

function evidenceForIdentifier(
  identifier: WireIdentifierSpec,
): CatalogReference {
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
  results: readonly CatalogResult[],
): ReadonlyMap<string, CatalogComponentResult> {
  return new Map(
    results.flatMap((result) =>
      result._tag === 'component'
        ? [[referenceKey(result.reference), result] as const]
        : [],
    ),
  );
}

function findSObject(
  results: readonly CatalogResult[],
  reference: CatalogReference,
): CatalogSObjectResult | undefined {
  return results.find(
    (result): result is CatalogSObjectResult =>
      result._tag === 'sobject' &&
      referenceKey(result.reference) === referenceKey(reference),
  );
}

function toSearchResult(
  request: OrgArtifactRequest,
  lookup: CatalogLookup,
): OrgArtifactSearchResult {
  const reference = evidenceForIdentifier(identifierForRequest(request));
  const component = componentResults(lookup.results).get(
    referenceKey(reference),
  );
  if (request.kind === 'sobject') {
    const sobject = findSObject(lookup.results, reference);
    return sobject && component
      ? toSObjectSearchResult(
          request,
          toSObjectPayload(sobject, component, lookup.children),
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
  result: CatalogSObjectResult,
  component: CatalogComponentResult,
  children: readonly CatalogChildEntry[],
): MissingArtifactPayload {
  const uri = (
    component.entry.workspaceUri ?? component.entry.documentUri
  ).toString();
  const definitionTarget = { uri };
  return {
    identifierType: 'sobject',
    name: result.description.name,
    describe: {
      ...result.description,
      labelPlural: result.description.label,
      definitionTarget,
      fields: result.description.fields.map(
        ({ relationshipName, ...field }) => ({
          ...field,
          ...(relationshipName ? { relationshipName } : {}),
          definitionTarget:
            definitionTargetForField(result.reference, field.name, children) ??
            definitionTarget,
        }),
      ),
    },
  };
}

function sObjectComponentReferences(
  results: readonly CatalogResult[],
): readonly CatalogReference[] {
  const components = componentResults(results);
  return results.flatMap((result) =>
    result._tag === 'sobject' && components.has(referenceKey(result.reference))
      ? [result.reference]
      : [],
  );
}

function definitionTargetForField(
  sobject: CatalogReference,
  fieldName: string,
  children: readonly CatalogChildEntry[],
): { readonly uri: string } | undefined {
  const fieldReference: CatalogReference = {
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

function referenceKey(reference: CatalogReference): string {
  return `${reference.type}:${reference.fullName}`.toLowerCase();
}

function workspaceKey(identifier: WireIdentifierSpec): string {
  return `${identifier.identifierType ?? 'apex-class'}:${identifier.name}`.toLowerCase();
}

function notFoundResult(request: OrgArtifactRequest): OrgArtifactSearchResult {
  return { kind: 'not-found', artifactKind: request.kind, name: request.name };
}

function unavailableResult(
  request: OrgArtifactRequest,
): OrgArtifactSearchResult {
  return {
    kind: 'unavailable',
    artifactKind: request.kind,
    name: request.name,
    reason: 'services-extension-unavailable',
  };
}
