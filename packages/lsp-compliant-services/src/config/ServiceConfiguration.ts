/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import {
  type LSPRequestType,
  type Priority,
  getLogger,
} from '@salesforce/apex-lsp-shared';
import { getLspRequestPolicy } from './lspRequestPolicy';

/**
 * Service configuration interface
 */
export interface ServiceConfig {
  requestType: LSPRequestType;
  priority: Priority;
  timeout: number;
  maxRetries: number;
  serviceFactory: (dependencies: any) => any;
}

/**
 * Default service configuration
 */
export const DEFAULT_SERVICE_CONFIG: ServiceConfig[] = [
  {
    requestType: 'hover',
    priority: getLspRequestPolicy('hover').priority,
    timeout: 5000,
    maxRetries: 0,
    serviceFactory: (deps) => deps.serviceFactory.createHoverService(),
  },
  {
    requestType: 'completion',
    priority: getLspRequestPolicy('completion').priority,
    // Match CompletionHandler's progressive-completion budget. The
    // distributed request-pool path performs cursor compilation and targeted
    // dependency loading before producing a CompletionList; cancelling it at
    // 100ms discarded useful work and bypassed the handler's incomplete-list
    // fallback.
    timeout: 2000,
    maxRetries: 0,
    serviceFactory: (deps) => deps.serviceFactory.createCompletionService(),
  },
  {
    requestType: 'signatureHelp',
    priority: getLspRequestPolicy('signatureHelp').priority,
    timeout: 1000,
    maxRetries: 0,
    serviceFactory: (deps) => deps.serviceFactory.createSignatureHelpService(),
  },
  {
    requestType: 'definition',
    priority: getLspRequestPolicy('definition').priority,
    // The request-pool path loads the cursor symbol subset, resolves
    // dependencies, performs strict/full enrichment, and writes enriched data
    // back to the data-owner before replying. The former local-service budget
    // of 1s cancelled correct distributed results while that work was still in
    // progress, especially when tracing was enabled.
    timeout: 5000,
    maxRetries: 1,
    serviceFactory: (deps) => deps.serviceFactory.createDefinitionService(),
  },
  {
    requestType: 'documentSymbol',
    priority: getLspRequestPolicy('documentSymbol').priority,
    timeout: 5000,
    maxRetries: 1,
    serviceFactory: (deps) => deps.serviceFactory.createDocumentSymbolService(),
  },
  {
    requestType: 'documentOpen',
    priority: getLspRequestPolicy('documentOpen').priority,
    timeout: 1000,
    maxRetries: 1,
    serviceFactory: (deps) =>
      deps.serviceFactory.createDocumentProcessingService(),
  },
  {
    requestType: 'documentLoad',
    priority: getLspRequestPolicy('documentLoad').priority,
    timeout: 2000,
    maxRetries: 1,
    serviceFactory: (deps) => deps.serviceFactory.createDocumentLoadService(),
  },
  {
    requestType: 'findMissingArtifact',
    priority: getLspRequestPolicy('findMissingArtifact').priority,
    timeout: 30000,
    maxRetries: 1,
    serviceFactory: (deps) =>
      deps.serviceFactory.createMissingArtifactService(),
  },
  {
    requestType: 'references',
    priority: getLspRequestPolicy('references').priority,
    // Find All References recompiles the cursor file at full detail on the
    // request-pool worker, then reads occurrences from the data owner's
    // parser-built symbol tables (waiting up to ~2s for tables that are
    // stale after an edit). The 15s budget matches the diagnostics budget, the
    // comparable heavy cross-file operation, and covers a cold cursor-file
    // recompile on a large workspace. maxRetries is 0: a timeout here means
    // the work genuinely needs more than the budget, and re-running the same
    // deterministic work only multiplies the cost.
    timeout: 15000,
    maxRetries: 0,
    // References are normally answered by the request-pool worker's
    // symbol-table occurrence read. This config entry also registers the priority/timeout the worker
    // dispatch derives from `getTimeout('references')`. LSPQueueManager CAN
    // still fall through to this local handler on the cold-start race (worker
    // not yet wired, cold-read gate not ready, or a dispatch error). This stub
    // returns an empty result plus a WARN rather than running the removed local
    // discovery, because that old local path silently returned incomplete
    // results. The throw that used to live here never reached the user anyway
    // (LCSAdapter catches it and returns null), so an empty result + warn is
    // the honest equivalent without the misleading server-log error.
    serviceFactory: () => ({
      processReferences: async () => {
        getLogger().warn(
          () =>
            'Local references handler was invoked, so the request-pool worker ' +
            'dispatch was bypassed (cold-start race, cold-read gate not ready, ' +
            'or dispatch error). References are normally served by the ' +
            'request-pool worker; returning an empty result.',
        );
        return [];
      },
    }),
  },
  {
    requestType: 'diagnostics',
    priority: getLspRequestPolicy('diagnostics').priority,
    timeout: 15000,
    maxRetries: 2,
    serviceFactory: (deps) => deps.serviceFactory.createDiagnosticService(),
  },
  {
    requestType: 'workspaceSymbol',
    priority: getLspRequestPolicy('workspaceSymbol').priority,
    timeout: 5000,
    maxRetries: 2,
    serviceFactory: (deps) =>
      deps.serviceFactory.createWorkspaceSymbolService(),
  },
  {
    requestType: 'documentSave',
    priority: getLspRequestPolicy('documentSave').priority,
    timeout: 5000,
    maxRetries: 2,
    serviceFactory: (deps) =>
      deps.serviceFactory.createDocumentSaveProcessingService(),
  },
  {
    requestType: 'documentChange',
    priority: getLspRequestPolicy('documentChange').priority,
    timeout: 5000,
    maxRetries: 2,
    serviceFactory: (deps) =>
      deps.serviceFactory.createDocumentChangeProcessingService(),
  },
  {
    requestType: 'implementation',
    priority: getLspRequestPolicy('implementation').priority,
    timeout: 1000,
    maxRetries: 1,
    serviceFactory: (deps) => deps.serviceFactory.createImplementationService(),
  },
  {
    requestType: 'foldingRange',
    priority: getLspRequestPolicy('foldingRange').priority,
    timeout: 5000,
    maxRetries: 0,
    serviceFactory: (deps) => deps.serviceFactory.createFoldingRangeService(),
  },
  {
    requestType: 'codeLens',
    priority: getLspRequestPolicy('codeLens').priority,
    timeout: 5000,
    maxRetries: 0,
    serviceFactory: (deps) => deps.serviceFactory.createCodeLensService(),
  },
  {
    requestType: 'codeAction',
    priority: getLspRequestPolicy('codeAction').priority,
    timeout: 30000,
    maxRetries: 3,
    serviceFactory: (deps) => deps.serviceFactory.createCodeActionService(),
  },
  {
    requestType: 'rename',
    priority: getLspRequestPolicy('rename').priority,
    timeout: 30000,
    maxRetries: 3,
    serviceFactory: (deps) => deps.serviceFactory.createRenameService(),
  },
  {
    requestType: 'documentClose',
    priority: getLspRequestPolicy('documentClose').priority,
    timeout: 100,
    maxRetries: 0,
    serviceFactory: (deps) => deps.serviceFactory.createDocumentSymbolService(),
  },
  {
    requestType: 'prerequisiteEnrichment',
    priority: getLspRequestPolicy('prerequisiteEnrichment').priority,
    timeout: 60000,
    maxRetries: 0,
    serviceFactory: (deps) =>
      deps.serviceFactory.createPrerequisiteEnrichmentService(),
  },
];
