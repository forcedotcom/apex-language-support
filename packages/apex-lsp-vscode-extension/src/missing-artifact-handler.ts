/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */
import * as vscode from 'vscode';
import {
  resolveMissingArtifacts,
  type OrgArtifactResolverProvider,
} from '@salesforce/apex-lsp-client';
import {
  type FindMissingArtifactParams,
  type FindMissingArtifactResult,
  formattedError,
} from '@salesforce/apex-lsp-shared';
import * as Effect from 'effect/Effect';
import * as Predicate from 'effect/Predicate';
import { logToOutputChannel } from './logging';
import { OrgMetadataCatalogAdapter } from './services/org-metadata-catalog-adapter';
import { emitTelemetrySpan } from './observability/extensionTracing';
import {
  isSalesforceServicesAvailable,
  SALESFORCE_SERVICES_EXTENSION_ID,
} from './services/salesforce-services-extension';

const SHOW_SALESFORCE_SERVICES = 'Show Salesforce Services';
let servicesUnavailableNotice: Promise<void> | undefined;
let noTargetOrgWarned = false;

const NO_TARGET_ORG_MESSAGE =
  '⚠️ No target org configured; org artifact resolution skipped. Set a default org to resolve org-only artifacts.';

/** Missing target org is expected; warn once per session, then debug. */
function logResolutionError(error: unknown): void {
  if (Predicate.isTagged(error, 'NoTargetOrgConfiguredError')) {
    logToOutputChannel(
      NO_TARGET_ORG_MESSAGE,
      noTargetOrgWarned ? 'debug' : 'warning',
    );
    noTargetOrgWarned = true;
    return;
  }
  logToOutputChannel(
    `❌ Error resolving artifact: ${formattedError(error)}`,
    'error',
  );
}

export interface MissingArtifactHandlerDependencies {
  readonly catalogAdapter: Pick<
    OrgMetadataCatalogAdapter,
    'isAvailable' | 'resolveWorkspace' | 'search'
  >;
  readonly servicesAvailability: {
    readonly isAvailable: () => boolean;
    readonly notifyUnavailable: (
      artifactNames: readonly string[],
    ) => Promise<void>;
  };
  readonly recordTelemetry?: (event: Record<string, unknown>) => void;
}

let defaultDependencies: MissingArtifactHandlerDependencies | undefined;

export async function handleFindMissingArtifact(
  params: FindMissingArtifactParams,
  _context: vscode.ExtensionContext,
  dependencies: MissingArtifactHandlerDependencies = createDefaultDependencies(),
  ingestDocument?: (document: vscode.TextDocument) => void,
): Promise<FindMissingArtifactResult> {
  const names = params.identifiers.map(({ name }) => name).join(', ');
  logToOutputChannel(
    `🔍 Handling missing artifact request for: ${names}`,
    'debug',
  );
  return resolveWithinTimeout(
    resolveMissingArtifacts(
      params,
      createResolverProvider(
        dependencies,
        params.origin.requestKind,
        ingestDocument,
      ),
    ),
    params.timeoutMsHint,
    () =>
      dependencies.recordTelemetry?.({
        type: 'org_artifact_resolution',
        outcome: 'timeout',
        artifactCount: params.identifiers.length,
        identifierTypes: identifierTypes(params.identifiers),
      }),
  );
}

/** Prevent a stalled Services activation or catalog request from holding an LSP hover open indefinitely. */
async function resolveWithinTimeout(
  resolution: Promise<FindMissingArtifactResult>,
  timeoutMs: number | undefined,
  onTimeout: () => void,
): Promise<FindMissingArtifactResult> {
  if (!timeoutMs || timeoutMs <= 0) return resolution;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const timeoutResult = new Promise<FindMissingArtifactResult>((resolve) => {
    timeout = setTimeout(() => {
      onTimeout();
      resolve({ notFound: true });
    }, timeoutMs);
  });
  try {
    return await Promise.race([resolution, timeoutResult]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

function identifierTypes(
  identifiers: readonly {
    readonly identifierType?: 'apex-class' | 'trigger' | 'sobject';
  }[],
): string {
  return Array.from(
    new Set(
      identifiers.map(
        (identifier) => identifier.identifierType ?? 'apex-class',
      ),
    ),
  ).join(',');
}

function createDefaultDependencies(): MissingArtifactHandlerDependencies {
  if (defaultDependencies) return defaultDependencies;
  defaultDependencies = {
    catalogAdapter: new OrgMetadataCatalogAdapter(),
    servicesAvailability: {
      isAvailable: isSalesforceServicesAvailable,
      notifyUnavailable: notifySalesforceServicesUnavailable,
    },
    recordTelemetry: emitTelemetrySpan,
  };
  return defaultDependencies;
}

function createResolverProvider(
  dependencies: MissingArtifactHandlerDependencies,
  requestKind: FindMissingArtifactParams['origin']['requestKind'],
  ingestDocument?: (document: vscode.TextDocument) => void,
): OrgArtifactResolverProvider {
  return {
    isAvailable: dependencies.servicesAvailability.isAvailable,
    resolveWorkspace: (identifiers) =>
      dependencies.catalogAdapter.resolveWorkspace(identifiers),
    searchOrg: (request) =>
      Effect.runPromise(dependencies.catalogAdapter.search(request)),
    openDocument: (uri, mode) =>
      openDocument(vscode.Uri.parse(uri), mode, requestKind, ingestDocument),
    generation: () => 0,
    sameDocument: (left, right) => {
      try {
        return vscode.Uri.parse(left).path === vscode.Uri.parse(right).path;
      } catch {
        return false;
      }
    },
    onUnavailable: async (identifiers, mode) => {
      const artifactNames = identifiers.map(({ name }) => name);
      dependencies.recordTelemetry?.({
        type: 'org_artifact_resolution',
        outcome: 'services-extension-unavailable',
        artifactCount: artifactNames.length,
        identifierTypes: identifierTypes(identifiers),
      });
      if (mode === 'blocking') {
        await dependencies.servicesAvailability.notifyUnavailable(
          artifactNames,
        );
      }
    },
    onError: logResolutionError,
    onOrgResult: (request, result, outcome, details) => {
      dependencies.recordTelemetry?.({
        type: 'org_artifact_resolution',
        identifierType: request.kind,
        outcome,
        ...details,
        ...(request.kind === 'sobject' && {
          placeholderLifetimeMs: details.durationMs,
        }),
        ...servicesCacheHit(result),
      });
    },
  };
}

function servicesCacheHit(result: unknown): {
  readonly servicesCacheHit?: boolean;
} {
  if (
    typeof result === 'object' &&
    result !== null &&
    'servicesCacheHit' in result &&
    typeof result.servicesCacheHit === 'boolean'
  ) {
    return { servicesCacheHit: result.servicesCacheHit };
  }
  return {};
}

async function notifySalesforceServicesUnavailable(
  artifactNames: readonly string[],
): Promise<void> {
  if (!servicesUnavailableNotice) {
    servicesUnavailableNotice = Promise.resolve(
      vscode.window.showWarningMessage(
        `Salesforce Services is required to resolve ${artifactNames.join(', ')}. ` +
          'Install or enable the Salesforce Services extension and try again.',
        SHOW_SALESFORCE_SERVICES,
      ),
    )
      .then(async (selection) => {
        if (selection === SHOW_SALESFORCE_SERVICES) {
          await vscode.commands.executeCommand(
            'workbench.extensions.search',
            `@id:${SALESFORCE_SERVICES_EXTENSION_ID}`,
          );
        }
      })
      .finally(() => {
        servicesUnavailableNotice = undefined;
      });
  }
  await servicesUnavailableNotice;
}

async function openDocument(
  uri: vscode.Uri,
  mode: FindMissingArtifactParams['mode'],
  requestKind: FindMissingArtifactParams['origin']['requestKind'],
  ingestDocument?: (document: vscode.TextDocument) => void,
): Promise<boolean> {
  try {
    const document = await vscode.workspace.openTextDocument(uri);
    const revealDocument = mode === 'blocking' && requestKind === 'definition';
    if (revealDocument) {
      await vscode.window.showTextDocument(document, { preview: false });
    } else {
      // Loading a document without revealing it does not synchronize it to the
      // language server, so explicitly ingest recovered background sources.
      ingestDocument?.(document);
    }
    logToOutputChannel(`✅ Opened file: ${uri.toString()}`, 'debug');
    return true;
  } catch (error) {
    logToOutputChannel(
      `❌ Failed to open file ${uri.toString()}: ${formattedError(error)}`,
      'error',
    );
    return false;
  }
}
