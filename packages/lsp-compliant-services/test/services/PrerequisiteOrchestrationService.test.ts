/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { vi } from 'vitest';
import {
  ApexSettingsManager,
  ReferenceContext,
} from '@salesforce/apex-lsp-shared';
import { Effect } from 'effect';
import {
  ownerUriForSObject,
  ReferenceContext as ParserReferenceContext,
} from '@salesforce/apex-lsp-parser-ast';
import {
  PrerequisiteOrchestrationService,
  type PrerequisiteEffectPhaseTracer,
  type PrerequisitePhaseTracer,
} from '../../src/services/PrerequisiteOrchestrationService';
import { getDocumentStateCache } from '../../src/services/DocumentStateCache';
import { reset as resetWorkspaceLoadState } from '../../src/services/WorkspaceLoadCoordinator';
import {
  getInFlightPrerequisiteRegistry,
  resetInFlightPrerequisiteRegistry,
} from '../../src/services/InFlightPrerequisiteRegistry';

const mockMissingArtifactService = {
  resolveBlocking: vi.fn(),
  resolveInBackground: vi.fn(),
};

vi.mock('../../src/services/MissingArtifactResolutionService', () => ({
  createMissingArtifactResolutionService: vi
    .fn()
    .mockImplementation(() => mockMissingArtifactService),
}));

describe('PrerequisiteOrchestrationService', () => {
  const uri = 'file:///workspace/classes/Demo.cls';
  const logger = {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    log: vi.fn(),
    alwaysLog: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    resetWorkspaceLoadState();
    resetInFlightPrerequisiteRegistry();
    getDocumentStateCache().clear();
    ApexSettingsManager.resetInstance();
    const settings = ApexSettingsManager.getInstance();
    const currentSettings = settings.getSettings();
    settings.updateSettings({
      ...currentSettings,
      apex: {
        ...currentSettings.apex,
        findMissingArtifact: {
          ...currentSettings.apex.findMissingArtifact,
          enabled: true,
          indexingBarrierPollMs: 1,
          blockingWaitTimeoutMs: 2000,
          maxCandidatesToOpen: 3,
          timeoutMsHint: 2000,
          enablePerfMarks: false,
        },
      },
    });
    getDocumentStateCache().set(uri, {
      documentVersion: 1,
      timestamp: Date.now(),
      documentLength: 10,
      symbolsIndexed: true,
      symbolCollectionLevel: 'full',
      enrichmentFailed: false,
    });
  });

  it('blocks strict non-definition requests until artifact load and post-load re-resolution complete', async () => {
    const unresolvedRef = {
      name: 'CustomType',
      resolvedSymbolId: undefined,
      context: ReferenceContext.TYPE_DECLARATION,
      location: {
        symbolRange: {
          startLine: 1,
          startColumn: 1,
          endLine: 1,
          endColumn: 10,
        },
        identifierRange: {
          startLine: 1,
          startColumn: 1,
          endLine: 1,
          endColumn: 10,
        },
      },
    };
    const symbolTable = {
      getAllReferences: vi.fn().mockReturnValue([unresolvedRef]),
      getMetadata: vi.fn().mockReturnValue({
        documentVersion: 9,
        parseCompleteness: 'complete',
      }),
    };
    const symbolManager = {
      getDetailLevelForFile: vi.fn().mockReturnValue('full'),
      getSymbolTableForFile: vi.fn().mockReturnValue(symbolTable),
      resolveCrossFileReferencesForFile: vi
        .fn()
        .mockReturnValue(Effect.succeed(undefined)),
      isStandardLibraryType: vi.fn().mockReturnValue(false),
      findSymbolByName: vi.fn().mockReturnValue([{ name: 'CustomType' }]),
    };
    const layerEnrichmentService = {
      enrichFiles: vi.fn().mockResolvedValue(undefined),
    };
    mockMissingArtifactService.resolveBlocking.mockResolvedValue({
      status: 'resolved',
      opened: ['file:///Missing.cls'],
    });

    const service = new PrerequisiteOrchestrationService(
      logger,
      symbolManager as never,
      layerEnrichmentService as never,
    );

    await service.runPrerequisitesForLspRequestType('references', uri);

    expect(mockMissingArtifactService.resolveBlocking).toHaveBeenCalledTimes(1);
    expect(
      mockMissingArtifactService.resolveBlocking.mock.calls[0][0].identifiers[0]
        .provenance,
    ).toEqual({
      sourceUri: uri,
      documentVersion: 9,
      referenceRange: unresolvedRef.location.identifierRange,
      referenceIdentity: '||2|CustomType|1|1|1|10',
      parseCompleteness: 'complete',
    });
    expect(
      mockMissingArtifactService.resolveInBackground,
    ).not.toHaveBeenCalled();
    expect(
      symbolManager.resolveCrossFileReferencesForFile,
    ).toHaveBeenCalledTimes(2);
  });

  it('preserves the initiating request kind for background artifact discovery', async () => {
    const unresolvedRef = {
      name: 'ExternalOwner',
      resolvedSymbolId: undefined,
      context: ReferenceContext.TYPE_DECLARATION,
      location: {
        symbolRange: {
          startLine: 1,
          startColumn: 1,
          endLine: 1,
          endColumn: 14,
        },
        identifierRange: {
          startLine: 1,
          startColumn: 1,
          endLine: 1,
          endColumn: 14,
        },
      },
    };
    const symbolManager = {
      getSymbolTableForFile: vi.fn().mockResolvedValue({
        getAllReferences: vi.fn().mockReturnValue([unresolvedRef]),
        getMetadata: vi.fn().mockReturnValue({
          documentVersion: 1,
          parseCompleteness: 'complete',
        }),
      }),
      isStandardLibraryType: vi.fn().mockResolvedValue(false),
    };
    const service = new PrerequisiteOrchestrationService(
      logger,
      symbolManager as never,
      { enrichFiles: vi.fn() } as never,
    );
    mockMissingArtifactService.resolveInBackground.mockResolvedValue(
      'scheduled',
    );

    await (service as any).handleMissingArtifactsAfterCrossFileResolution(
      uri,
      'implementation',
    );

    expect(mockMissingArtifactService.resolveInBackground).toHaveBeenCalledWith(
      expect.objectContaining({
        origin: expect.objectContaining({ requestKind: 'implementation' }),
        mode: 'background',
      }),
    );
  });

  it('keeps an ambiguous type reference conservative during document-wide prerequisites', async () => {
    const unresolvedRef = {
      name: 'Account',
      resolvedSymbolId: undefined,
      context: ReferenceContext.TYPE_DECLARATION,
      location: {
        symbolRange: { startLine: 1, startColumn: 1, endLine: 1, endColumn: 8 },
        identifierRange: {
          startLine: 1,
          startColumn: 1,
          endLine: 1,
          endColumn: 8,
        },
      },
    };
    const symbolTable = {
      getAllReferences: vi.fn().mockReturnValue([unresolvedRef]),
      getMetadata: vi.fn().mockReturnValue({
        documentVersion: 9,
        parseCompleteness: 'complete',
      }),
    };
    const symbolManager = {
      getDetailLevelForFile: vi.fn().mockReturnValue('full'),
      getSymbolTableForFile: vi.fn().mockReturnValue(symbolTable),
      resolveCrossFileReferencesForFile: vi
        .fn()
        .mockReturnValue(Effect.succeed(undefined)),
      isStandardLibraryType: vi.fn().mockReturnValue(false),
      findSymbolByName: vi.fn().mockReturnValue([{ name: 'Account' }]),
    };
    mockMissingArtifactService.resolveBlocking.mockResolvedValue({
      status: 'resolved',
      opened: ['file:///Account.cls'],
    });

    const service = new PrerequisiteOrchestrationService(
      logger,
      symbolManager as never,
      { enrichFiles: vi.fn().mockResolvedValue(undefined) } as never,
    );

    await service.runPrerequisitesForLspRequestType('references', uri);

    expect(
      mockMissingArtifactService.resolveBlocking.mock.calls[0][0].identifiers,
    ).toEqual([
      expect.objectContaining({
        name: 'Account',
        identifierType: 'apex-class',
      }),
    ]);
  });

  it('supports on-demand strict definition escalation after initial miss', async () => {
    const unresolvedRef = {
      name: 'CustomType',
      resolvedSymbolId: undefined,
      context: ReferenceContext.TYPE_DECLARATION,
      location: {
        symbolRange: {
          startLine: 1,
          startColumn: 1,
          endLine: 1,
          endColumn: 10,
        },
        identifierRange: {
          startLine: 1,
          startColumn: 1,
          endLine: 1,
          endColumn: 10,
        },
      },
    };
    const symbolTable = {
      getAllReferences: vi.fn().mockReturnValue([unresolvedRef]),
      getMetadata: vi.fn().mockReturnValue({
        documentVersion: 10,
        parseCompleteness: 'complete',
      }),
    };
    const symbolManager = {
      getDetailLevelForFile: vi.fn().mockReturnValue('full'),
      getSymbolTableForFile: vi.fn().mockReturnValue(symbolTable),
      resolveCrossFileReferencesForFile: vi
        .fn()
        .mockReturnValue(Effect.succeed(undefined)),
      isStandardLibraryType: vi.fn().mockReturnValue(false),
      findSymbolByName: vi.fn().mockReturnValue([{ name: 'CustomType' }]),
    };
    const layerEnrichmentService = {
      enrichFiles: vi.fn().mockResolvedValue(undefined),
    };
    mockMissingArtifactService.resolveBlocking.mockResolvedValue({
      status: 'resolved',
      opened: ['file:///Missing.cls'],
    });

    const service = new PrerequisiteOrchestrationService(
      logger,
      symbolManager as never,
      layerEnrichmentService as never,
    );

    await service.runDefinitionOnDemandStrictness(uri);

    expect(mockMissingArtifactService.resolveBlocking).toHaveBeenCalledTimes(1);
    expect(
      mockMissingArtifactService.resolveInBackground,
    ).not.toHaveBeenCalled();
    expect(
      symbolManager.resolveCrossFileReferencesForFile,
    ).toHaveBeenCalledTimes(1);
  });

  it('loads a missing receiver type and retries the same semantic chain without another request', async () => {
    const typeReference = {
      name: 'Property__c',
      resolvedSymbolId: undefined as string | undefined,
      context: ReferenceContext.TYPE_DECLARATION,
      location: {
        symbolRange: {
          startLine: 3,
          startColumn: 4,
          endLine: 3,
          endColumn: 15,
        },
        identifierRange: {
          startLine: 3,
          startColumn: 4,
          endLine: 3,
          endColumn: 15,
        },
      },
    };
    const receiver = {
      name: 'property',
      resolvedSymbolId: 'variable:property',
      resolvedTypeId: undefined as string | undefined,
      context: ReferenceContext.VARIABLE_USAGE,
      location: {
        symbolRange: {
          startLine: 4,
          startColumn: 4,
          endLine: 4,
          endColumn: 12,
        },
        identifierRange: {
          startLine: 4,
          startColumn: 4,
          endLine: 4,
          endColumn: 12,
        },
      },
    };
    const member = {
      name: 'Beds__c',
      resolvedSymbolId: undefined as string | undefined,
      context: ReferenceContext.FIELD_ACCESS,
      location: {
        symbolRange: {
          startLine: 4,
          startColumn: 13,
          endLine: 4,
          endColumn: 20,
        },
        identifierRange: {
          startLine: 4,
          startColumn: 13,
          endLine: 4,
          endColumn: 20,
        },
      },
    };
    const chain = {
      ...member,
      name: 'property.Beds__c',
      chainNodes: [receiver, member],
    };
    const symbolTable = {
      getAllReferences: vi
        .fn()
        .mockReturnValue([typeReference, receiver, member, chain]),
      getMetadata: vi.fn().mockReturnValue({
        documentVersion: 14,
        parseCompleteness: 'complete',
      }),
    };
    const resolveCrossFileReferencesForFile = vi.fn(() =>
      Effect.sync(() => {
        typeReference.resolvedSymbolId = 'type:Property__c';
        receiver.resolvedTypeId = 'type:Property__c';
        member.resolvedSymbolId = 'field:Property__c.Beds__c';
      }),
    );
    const symbolManager = {
      getSymbolTableForFile: vi.fn().mockResolvedValue(symbolTable),
      resolveCrossFileReferencesForFile,
      isStandardLibraryType: vi.fn().mockResolvedValue(false),
      findSymbolByName: vi.fn().mockResolvedValue([{ name: 'Property__c' }]),
    };
    const service = new PrerequisiteOrchestrationService(
      logger,
      symbolManager as never,
      { enrichFiles: vi.fn() } as never,
    );
    mockMissingArtifactService.resolveBlocking.mockResolvedValue({
      status: 'resolved',
      opened: ['file:///Missing.cls'],
    });

    await (service as any).handleMissingArtifactsAfterCrossFileResolution(
      uri,
      'references',
      true,
    );
    await (service as any).handleMissingArtifactsAfterCrossFileResolution(
      uri,
      'references',
      true,
    );

    expect(mockMissingArtifactService.resolveBlocking).toHaveBeenCalledTimes(1);
    expect(
      mockMissingArtifactService.resolveBlocking.mock.calls[0][0].identifiers,
    ).toEqual([
      expect.objectContaining({
        name: 'Property__c',
        provenance: expect.objectContaining({
          sourceUri: uri,
          documentVersion: 14,
          referenceIdentity: '||2|Property__c|3|4|3|15',
          parseCompleteness: 'complete',
        }),
      }),
    ]);
    expect(resolveCrossFileReferencesForFile).toHaveBeenCalledTimes(1);
    expect(receiver.resolvedTypeId).toBe('type:Property__c');
    expect(member.resolvedSymbolId).toBe('field:Property__c.Beds__c');
  });

  it('classifies SOQL evidence and enriches through the existing unresolved scan', async () => {
    const unresolvedRef = {
      name: 'Account',
      resolvedSymbolId: undefined,
      context: ParserReferenceContext.SOQL_FROM_TYPE,
      isSObject: true,
      location: {
        symbolRange: {
          startLine: 1,
          startColumn: 20,
          endLine: 1,
          endColumn: 27,
        },
        identifierRange: {
          startLine: 1,
          startColumn: 20,
          endLine: 1,
          endColumn: 27,
        },
      },
    };
    const consumerTable = {
      getAllReferences: vi.fn().mockReturnValue([unresolvedRef]),
      getMetadata: vi.fn().mockReturnValue({
        documentVersion: 1,
        parseCompleteness: 'complete',
      }),
    };
    const tables = new Map<string, any>([[uri, consumerTable]]);
    const symbolManager = {
      getDetailLevelForFile: vi.fn().mockReturnValue('full'),
      getSymbolTableForFile: vi.fn(async (fileUri: string) =>
        tables.get(fileUri),
      ),
      addSymbolTable: vi.fn((table: any, fileUri: string) =>
        Effect.sync(() => {
          tables.set(fileUri, table);
        }),
      ),
      resolveCrossFileReferencesForFile: vi
        .fn()
        .mockReturnValue(Effect.succeed(undefined)),
      isStandardLibraryType: vi.fn().mockReturnValue(false),
      findSymbolByName: vi.fn(async (name: string) => {
        const table = tables.get(ownerUriForSObject(name));
        return table?.getRoots() ?? [];
      }),
    };
    const layerEnrichmentService = {
      enrichFiles: vi.fn().mockResolvedValue(undefined),
    };
    const accountArtifact = {
      identifierType: 'sobject' as const,
      name: 'Account',
      describe: {
        name: 'Account',
        custom: false,
        fields: [
          {
            name: 'Name',
            type: 'string',
            definitionTarget: { uri: 'org://Account/Name' },
          },
        ],
        definitionTarget: { uri: 'org://Account' },
      },
    };
    mockMissingArtifactService.resolveBlocking.mockResolvedValue({
      status: 'resolved',
      artifacts: [accountArtifact],
    });
    const service = new PrerequisiteOrchestrationService(
      logger,
      symbolManager as never,
      layerEnrichmentService as never,
    );

    await service.runDefinitionOnDemandStrictness(uri);

    expect(mockMissingArtifactService.resolveBlocking).toHaveBeenCalledWith(
      expect.objectContaining({
        identifiers: [
          expect.objectContaining({
            name: 'Account',
            identifierType: 'sobject',
          }),
        ],
      }),
    );
    const accountTable = tables.get(ownerUriForSObject('Account'));
    expect(accountTable.getMetadata().parseCompleteness).toBe('complete');
    expect(
      accountTable.getAllSymbols().map((symbol: any) => symbol.name),
    ).toEqual(['Account', 'Name']);
  });

  it('deduplicates concurrent prerequisite requests for the same file and version', async () => {
    getDocumentStateCache().set(uri, {
      documentVersion: 1,
      timestamp: Date.now(),
      documentLength: 10,
      symbolsIndexed: true,
      symbolCollectionLevel: 'private',
      enrichmentFailed: false,
    });

    const symbolManager = {
      getDetailLevelForFile: vi.fn().mockReturnValue(null),
      getSymbolTableForFile: vi.fn().mockReturnValue({
        getAllReferences: vi.fn().mockReturnValue([]),
        getMetadata: vi.fn().mockReturnValue({
          documentVersion: 1,
          parseCompleteness: 'complete',
        }),
      }),
      resolveCrossFileReferencesForFile: vi
        .fn()
        .mockReturnValue(Effect.succeed(undefined)),
      isStandardLibraryType: vi.fn().mockReturnValue(false),
      findSymbolByName: vi.fn().mockReturnValue([]),
    };
    const layerEnrichmentService = {
      enrichFiles: vi.fn().mockResolvedValue(undefined),
    };

    const service = new PrerequisiteOrchestrationService(
      logger,
      symbolManager as never,
      layerEnrichmentService as never,
    );

    await Promise.all([
      service.runPrerequisitesForLspRequestType('definition', uri),
      service.runPrerequisitesForLspRequestType('definition', uri),
    ]);

    expect(layerEnrichmentService.enrichFiles).toHaveBeenCalledTimes(1);
  });

  it('reports whether coordinated prerequisites changed semantic state', async () => {
    const symbolTable = {
      getAllReferences: vi.fn().mockReturnValue([]),
      getMetadata: vi.fn().mockReturnValue({
        documentVersion: 1,
        parseCompleteness: 'complete',
      }),
    };
    const symbolManager = {
      getDetailLevelForFile: vi.fn().mockReturnValue('private'),
      getSymbolTableForFile: vi.fn().mockReturnValue(symbolTable),
      resolveCrossFileReferencesForFile: vi
        .fn()
        .mockReturnValue(Effect.succeed(undefined)),
      isStandardLibraryType: vi.fn().mockReturnValue(false),
      findSymbolByName: vi.fn().mockReturnValue([]),
    };
    const layerEnrichmentService = {
      enrichFiles: vi.fn().mockResolvedValue(undefined),
    };
    const service = new PrerequisiteOrchestrationService(
      logger,
      symbolManager as never,
      layerEnrichmentService as never,
    );

    const firstResult = await service.runPrerequisitesForLspRequestType(
      'diagnostics',
      uri,
    );
    const secondResult = await service.runPrerequisitesForLspRequestType(
      'diagnostics',
      uri,
    );

    expect(firstResult).toBe(true);
    expect(secondResult).toBe(false);
  });

  it('skips semantic prerequisites for a syntax-incomplete table', async () => {
    getDocumentStateCache().set(uri, {
      documentVersion: 1,
      timestamp: Date.now(),
      documentLength: 10,
      symbolsIndexed: true,
      symbolCollectionLevel: 'private',
      enrichmentFailed: false,
    });
    const symbolManager = {
      getDetailLevelForFile: vi.fn().mockReturnValue('private'),
      getSymbolTableForFile: vi.fn().mockReturnValue({
        getMetadata: vi.fn().mockReturnValue({
          documentVersion: 1,
          parseCompleteness: 'incomplete',
        }),
      }),
      resolveCrossFileReferencesForFile: vi.fn(),
    };
    const layerEnrichmentService = {
      enrichFiles: vi.fn(),
    };
    const service = new PrerequisiteOrchestrationService(
      logger,
      symbolManager as never,
      layerEnrichmentService as never,
    );

    await expect(
      service.runPrerequisitesForLspRequestType('diagnostics', uri),
    ).resolves.toBe(false);

    expect(layerEnrichmentService.enrichFiles).not.toHaveBeenCalled();
    expect(
      symbolManager.resolveCrossFileReferencesForFile,
    ).not.toHaveBeenCalled();
  });

  it('enriches a syntax-incomplete table for non-diagnostic editor requests', async () => {
    getDocumentStateCache().set(uri, {
      documentVersion: 1,
      timestamp: Date.now(),
      documentLength: 10,
      symbolsIndexed: true,
      symbolCollectionLevel: 'public-api',
      enrichmentFailed: false,
    });
    const symbolManager = {
      getDetailLevelForFile: vi.fn().mockReturnValue('public-api'),
      getSymbolTableForFile: vi.fn().mockReturnValue({
        getMetadata: vi.fn().mockReturnValue({
          documentVersion: 1,
          parseCompleteness: 'incomplete',
        }),
      }),
      resolveCrossFileReferencesForFile: vi.fn(),
    };
    const layerEnrichmentService = {
      enrichFiles: vi.fn().mockResolvedValue(undefined),
    };
    const service = new PrerequisiteOrchestrationService(
      logger,
      symbolManager as never,
      layerEnrichmentService as never,
    );

    await expect(
      service.runPrerequisitesForLspRequestType('completion', uri),
    ).resolves.toBe(false);

    await vi.waitFor(() => {
      expect(layerEnrichmentService.enrichFiles).toHaveBeenCalledWith(
        [uri],
        'private',
        'same-file',
      );
    });
  });

  it('does not let a stale incomplete table block current diagnostics', async () => {
    getDocumentStateCache().set(uri, {
      documentVersion: 2,
      timestamp: Date.now(),
      documentLength: 10,
      symbolsIndexed: true,
      symbolCollectionLevel: 'public-api',
      enrichmentFailed: false,
    });
    const symbolManager = {
      getDetailLevelForFile: vi.fn().mockReturnValue('public-api'),
      getSymbolTableForFile: vi.fn().mockReturnValue({
        getMetadata: vi.fn().mockReturnValue({
          documentVersion: 1,
          parseCompleteness: 'incomplete',
        }),
        getAllReferences: vi.fn().mockReturnValue([]),
      }),
      resolveCrossFileReferencesForFile: vi
        .fn()
        .mockReturnValue(Effect.succeed(undefined)),
      isStandardLibraryType: vi.fn().mockReturnValue(false),
      findSymbolByName: vi.fn().mockReturnValue([]),
    };
    const layerEnrichmentService = {
      enrichFiles: vi.fn().mockResolvedValue(undefined),
    };
    const service = new PrerequisiteOrchestrationService(
      logger,
      symbolManager as never,
      layerEnrichmentService as never,
    );

    await expect(
      service.runPrerequisitesForLspRequestType('diagnostics', uri),
    ).resolves.toBe(true);

    expect(layerEnrichmentService.enrichFiles).toHaveBeenCalledWith(
      [uri],
      'full',
      'same-file',
      undefined,
      undefined,
    );
  });

  it('retries diagnostics at the same version after an owner write-back rejection', async () => {
    const symbolManager = {
      getDetailLevelForFile: vi.fn().mockReturnValue('private'),
      getSymbolTableForFile: vi.fn().mockReturnValue({
        getAllReferences: vi.fn().mockReturnValue([]),
        getMetadata: vi.fn().mockReturnValue({
          documentVersion: 1,
          parseCompleteness: 'complete',
        }),
      }),
      resolveCrossFileReferencesForFile: vi
        .fn()
        .mockReturnValue(Effect.succeed(undefined)),
      isStandardLibraryType: vi.fn().mockReturnValue(false),
      findSymbolByName: vi.fn().mockReturnValue([]),
    };
    const layerEnrichmentService = {
      enrichFiles: vi.fn().mockResolvedValue(undefined),
    };
    const service = new PrerequisiteOrchestrationService(
      logger,
      symbolManager as never,
      layerEnrichmentService as never,
    );

    await expect(
      service.runPrerequisitesForLspRequestType('diagnostics', uri),
    ).resolves.toBe(true);
    await expect(
      service.runPrerequisitesForLspRequestType('diagnostics', uri),
    ).resolves.toBe(false);

    service.invalidateCompletedPrerequisites(uri, 1);

    await expect(
      service.runPrerequisitesForLspRequestType('diagnostics', uri),
    ).resolves.toBe(true);
    expect(
      symbolManager.resolveCrossFileReferencesForFile,
    ).toHaveBeenCalledTimes(2);
  });

  it('re-runs coordinated loop when revision is upgraded mid-execution', async () => {
    const registry = getInFlightPrerequisiteRegistry();
    getDocumentStateCache().set(uri, {
      documentVersion: 1,
      timestamp: Date.now(),
      documentLength: 10,
      symbolsIndexed: true,
      symbolCollectionLevel: 'private',
      enrichmentFailed: false,
    });

    let enrichCallCount = 0;
    const symbolManager = {
      getDetailLevelForFile: vi.fn().mockReturnValue('private'),
      getSymbolTableForFile: vi.fn().mockReturnValue({
        getAllReferences: vi.fn().mockReturnValue([]),
        getMetadata: vi.fn().mockReturnValue({
          documentVersion: 1,
          parseCompleteness: 'complete',
        }),
      }),
      resolveCrossFileReferencesForFile: vi
        .fn()
        .mockReturnValue(Effect.succeed(undefined)),
      isStandardLibraryType: vi.fn().mockReturnValue(false),
      findSymbolByName: vi.fn().mockReturnValue([]),
    };
    const layerEnrichmentService = {
      enrichFiles: vi.fn().mockImplementation(async () => {
        enrichCallCount++;
        if (enrichCallCount === 1) {
          const entry = Array.from(
            (registry as any).entries.values(),
          )[0] as any;
          if (entry) {
            entry.needsCrossFileResolution = true;
            entry.revision += 1;
          }
        }
      }),
    };

    const service = new PrerequisiteOrchestrationService(
      logger,
      symbolManager as never,
      layerEnrichmentService as never,
    );

    await service.runPrerequisitesForLspRequestType('definition', uri);

    expect(enrichCallCount).toBeGreaterThanOrEqual(2);
  });

  it('traces each coordinated diagnostic prerequisite phase through the caller tracer', async () => {
    getDocumentStateCache().set(uri, {
      documentVersion: 1,
      timestamp: Date.now(),
      documentLength: 10,
      symbolsIndexed: true,
      symbolCollectionLevel: 'public-api',
      enrichmentFailed: false,
    });
    const symbolManager = {
      getDetailLevelForFile: vi.fn().mockReturnValue('public-api'),
      getSymbolTableForFile: vi.fn().mockReturnValue({
        getAllReferences: vi.fn().mockReturnValue([]),
        getMetadata: vi.fn().mockReturnValue({
          documentVersion: 1,
          parseCompleteness: 'complete',
        }),
      }),
      resolveCrossFileReferencesForFile: vi
        .fn()
        .mockReturnValue(Effect.succeed(undefined)),
    };
    const layerEnrichmentService = {
      enrichFiles: vi.fn().mockResolvedValue(undefined),
    };
    const tracedPhaseNames: string[] = [];
    const tracePhase: PrerequisitePhaseTracer = async <T>(
      spanName,
      fn: () => Promise<T>,
    ) => {
      tracedPhaseNames.push(spanName);
      return fn();
    };
    const tracedEffectPhaseNames: string[] = [];
    const traceEffectPhase: PrerequisiteEffectPhaseTracer = async <T>(
      spanName,
      effect: Effect.Effect<T, never, never>,
    ) => {
      tracedEffectPhaseNames.push(spanName);
      return Effect.runPromise(effect);
    };
    const service = new PrerequisiteOrchestrationService(
      logger,
      symbolManager as never,
      layerEnrichmentService as never,
    );

    await expect(
      service.runPrerequisitesForLspRequestType('diagnostics', uri, {
        tracePhase,
        traceEffectPhase,
      }),
    ).resolves.toBe(true);

    expect(tracedPhaseNames).toEqual([
      'prerequisiteOrchestration.inspectState',
      'prerequisiteOrchestration.enrichFiles',
      'prerequisiteOrchestration.stabilizeRevision',
    ]);
    expect(tracedEffectPhaseNames).toEqual([
      'prerequisiteOrchestration.resolveCrossFile',
    ]);
  });
});
