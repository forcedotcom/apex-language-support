/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import type { SalesforceVSCodeServicesApi } from '@salesforce/vscode-services';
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
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import type * as Stream from 'effect/Stream';
import { runWithExtensionTracing } from '../observability/extensionTracing';
import { getSalesforceServicesExtension } from './salesforce-services-extension';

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
      readonly relationshipName?: string;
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

export interface OrgMetadataCatalogServicesApi {
  readonly services: {
    readonly prebuiltServicesDependencies: Context.Context<unknown>;
    readonly OrgMetadataCatalog?: {
      readonly find?: (query: {
        readonly evidence: readonly CatalogReference[];
        readonly resultKinds: readonly ('component' | 'sobject')[];
      }) => Effect.Effect<readonly CatalogResult[], unknown, unknown>;
    };
    readonly TargetOrgRef?: () => Effect.Effect<
      { readonly changes: Stream.Stream<unknown, unknown> },
      unknown,
      unknown
    >;
  };
}

export interface ServicesApiProvider {
  readonly getServicesApi: () => Effect.Effect<
    OrgMetadataCatalogServicesApi,
    unknown
  >;
}

export const narrowServicesApi = (
  api: SalesforceVSCodeServicesApi,
): OrgMetadataCatalogServicesApi =>
  api as unknown as OrgMetadataCatalogServicesApi;

export const vscodeServicesApiProvider: ServicesApiProvider = {
  getServicesApi: () =>
    Effect.gen(function* () {
      const extension = yield* Effect.sync(getSalesforceServicesExtension);
      if (!extension) {
        return yield* Effect.fail(
          new Error('Salesforce services extension is not installed'),
        );
      }
      const api = extension.isActive
        ? extension.exports
        : yield* Effect.tryPromise(() => extension.activate());
      return narrowServicesApi(api);
    }),
};

/** Adapts parser-owned evidence to the published Services catalog API. */
export class OrgMetadataCatalogAdapter {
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
    const components = componentResults(results);
    const resolutions: [string, WorkspaceArtifactResolution][] = [];
    for (const identifier of identifiers) {
      const reference = evidenceForIdentifier(identifier);
      const component = components.get(referenceKey(reference));
      if (!component?.entry.workspaceUri) continue;
      const key = workspaceKey(identifier);
      const sobject = findSObject(results, reference);
      resolutions.push(
        sobject
          ? [
              key,
              {
                kind: 'sobject',
                artifact: toSObjectPayload(sobject, component),
              },
            ]
          : [
              key,
              { kind: 'source', uri: component.entry.workspaceUri.toString() },
            ],
      );
    }
    return new Map(resolutions);
  }

  search(request: OrgArtifactRequest): Effect.Effect<OrgArtifactSearchResult> {
    return Effect.tryPromise(() =>
      this.find([identifierForRequest(request)]),
    ).pipe(
      Effect.map((results) => toSearchResult(request, results)),
      Effect.catchAll((error) =>
        Effect.succeed(
          error instanceof OrgMetadataCatalogUnavailableError ||
            errorMessage(error) === 'OrgMetadataCatalog.find is unavailable'
            ? unavailableResult(request)
            : notFoundResult(request),
        ),
      ),
    );
  }

  private async find(
    identifiers: readonly WireIdentifierSpec[],
  ): Promise<readonly CatalogResult[]> {
    const api = await Effect.runPromise(this.provider.getServicesApi());
    const find = api.services.OrgMetadataCatalog?.find;
    if (!find) throw new OrgMetadataCatalogUnavailableError();
    const catalogFind = find({
      evidence: identifiers.map(evidenceForIdentifier),
      resultKinds: ['component', 'sobject'],
    }).pipe(
      Effect.provide(
        api.services.prebuiltServicesDependencies as Context.Context<never>,
      ),
    ) as Effect.Effect<readonly CatalogResult[], unknown, never>;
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

class OrgMetadataCatalogUnavailableError extends Error {
  constructor() {
    super('OrgMetadataCatalog.find is unavailable');
  }
}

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
  results: readonly CatalogResult[],
): OrgArtifactSearchResult {
  const reference = evidenceForIdentifier(identifierForRequest(request));
  const component = componentResults(results).get(referenceKey(reference));
  if (request.kind === 'sobject') {
    const sobject = findSObject(results, reference);
    return sobject && component
      ? toSObjectSearchResult(request, toSObjectPayload(sobject, component))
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
      fields: result.description.fields.map((field) => ({
        ...field,
        definitionTarget,
      })),
    },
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
