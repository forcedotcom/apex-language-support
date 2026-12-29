/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { Connection, ProgressToken } from 'vscode-languageserver';
import {
  LoggerInterface,
  ProgressToken as SharedProgressToken,
  WorkDoneProgressBegin,
  WorkDoneProgressReport,
  WorkDoneProgressEnd,
} from '@salesforce/apex-lsp-shared';
import { withExtractedTraceContext } from '@salesforce/apex-lsp-shared/observability/workerTracing';
import {
  ISymbolManager,
  CompilerService,
  SymbolCollectionLevel,
} from '@salesforce/apex-lsp-parser-ast';
import { Effect } from 'effect';
import { ApexStorageManager } from '../storage/ApexStorageManager';
import { getDocumentStateCache } from './DocumentStateCache';

/**
 * File selection strategy for layer enrichment
 */
export type FileSelectionStrategy =
  | 'same-file' // Only enrich the file being edited
  | 'same-namespace' // Enrich files in the same namespace
  | 'dependency-graph' // Enrich files that depend on or are depended upon
  | 'workspace-wide'; // Enrich all files

/**
 * Context for determining required detail level
 */
export interface RequestContext {
  fileUri?: string;
  requestType?: string;
  query?: string;
  includePrivate?: boolean;
  includeProtected?: boolean;
}

/**
 * Service for enriching files with additional symbol layers on-demand
 */
export class LayerEnrichmentService {
  private readonly logger: LoggerInterface;
  private readonly symbolManager: ISymbolManager;
  private readonly compilerService: CompilerService;
  private connection: Connection | null = null;

  constructor(
    logger: LoggerInterface,
    symbolManager: ISymbolManager,
    compilerService?: CompilerService,
  ) {
    this.logger = logger;
    this.symbolManager = symbolManager;
    this.compilerService = compilerService || new CompilerService();
  }

  /**
   * Set the connection for progress reporting
   */
  setConnection(connection: Connection): void {
    this.connection = connection;
  }

  /**
   * Determine the required detail level for a given request type and context
   */
  determineRequiredLevel(
    requestType: string,
    context: RequestContext,
  ): SymbolCollectionLevel {
    switch (requestType) {
      case 'documentOpen':
        // Editor open needs full semantics
        return 'full';
      case 'completion':
        // Completion needs private symbols in current file
        return 'private';
      case 'documentSymbol':
        // Document symbols need full hierarchy
        return 'full';
      case 'workspaceSymbol':
        // Workspace symbol search depends on query filters
        if (context.includePrivate || context.query?.includes('private')) {
          return 'private';
        }
        if (context.includeProtected || context.query?.includes('protected')) {
          return 'protected';
        }
        return 'public-api';
      case 'references':
        // References might need protected/private depending on symbol visibility
        return 'protected';
      default:
        return 'public-api';
    }
  }

  /**
   * Select files to enrich based on strategy and context
   */
  async selectFilesToEnrich(
    context: RequestContext,
    strategy: FileSelectionStrategy,
  ): Promise<string[]> {
    const files: string[] = [];

    switch (strategy) {
      case 'same-file':
        if (context.fileUri) {
          files.push(context.fileUri);
        }
        break;

      case 'same-namespace':
        if (context.fileUri) {
          // Find files in the same namespace
          const currentFileSymbols = await this.symbolManager.findSymbolsInFile(
            context.fileUri,
          );
          if (currentFileSymbols.length > 0) {
            const namespace = currentFileSymbols[0].namespace;
            if (namespace) {
              // Get all files and filter by namespace
              const allFiles = await this.getAllWorkspaceFiles();
              for (const fileUri of allFiles) {
                const fileSymbols =
                  await this.symbolManager.findSymbolsInFile(fileUri);
                if (
                  fileSymbols.length > 0 &&
                  fileSymbols[0].namespace === namespace
                ) {
                  files.push(fileUri);
                }
              }
            }
          }
        }
        break;

      case 'dependency-graph':
        if (context.fileUri) {
          // Find files that reference or are referenced by this file
          const currentFileSymbols = await this.symbolManager.findSymbolsInFile(
            context.fileUri,
          );
          const relatedFiles = new Set<string>();

          for (const symbol of currentFileSymbols) {
            // Find references to this symbol (files that reference it)
            try {
              const referencesTo =
                await this.symbolManager.findReferencesTo(symbol);
              for (const ref of referencesTo) {
                if (ref.fileUri && ref.fileUri !== context.fileUri) {
                  relatedFiles.add(ref.fileUri);
                }
              }
            } catch (_error) {
              // Ignore errors finding references
            }

            // Find references from this symbol (files it references)
            try {
              const referencesFrom =
                await this.symbolManager.findReferencesFrom(symbol);
              for (const ref of referencesFrom) {
                if (ref.fileUri && ref.fileUri !== context.fileUri) {
                  relatedFiles.add(ref.fileUri);
                }
              }
            } catch (_error) {
              // Ignore errors finding references
            }
          }

          files.push(...Array.from(relatedFiles));
        }
        break;

      case 'workspace-wide':
        files.push(...(await this.getAllWorkspaceFiles()));
        break;
    }

    return files;
  }

  /**
   * Enrich files with additional symbol layers
   * @param fileUris Files to enrich
   * @param targetLevel Target detail level to reach
   * @param strategy File selection strategy (for logging)
   * @param workDoneToken Optional progress token for reporting
   */
  async enrichFiles(
    fileUris: string[],
    targetSymbolCollectionLevel: SymbolCollectionLevel,
    strategy: FileSelectionStrategy,
    workDoneToken?: ProgressToken | SharedProgressToken,
    traceContext?: string,
  ): Promise<void> {
    if (fileUris.length === 0) {
      return;
    }

    const cache = getDocumentStateCache();
    const storageManager = ApexStorageManager.getInstance();
    const storage = storageManager.getStorage();

    // Filter files that need enrichment
    const filesToEnrich: Array<{
      uri: string;
      currentSymbolCollectionLevel: SymbolCollectionLevel | undefined;
      version: number;
    }> = [];

    for (const fileUri of fileUris) {
      try {
        const document = await storage.getDocument(fileUri);
        if (!document) {
          this.logger.debug(() => `File not found in storage: ${fileUri}`);
          continue;
        }

        const currentSymbolCollectionLevel = cache.getSymbolCollectionLevel(
          fileUri,
          document.version,
        );
        if (
          !cache.hasSymbolCollectionLevel(
            fileUri,
            document.version,
            targetSymbolCollectionLevel,
          )
        ) {
          filesToEnrich.push({
            uri: fileUri,
            currentSymbolCollectionLevel:
              currentSymbolCollectionLevel ?? 'public-api',
            version: document.version,
          });
        }
      } catch (error) {
        this.logger.debug(() => `Error checking file ${fileUri}: ${error}`);
      }
    }

    if (filesToEnrich.length === 0) {
      this.logger.debug(
        () =>
          `All ${fileUris.length} files already have symbol collection level ${targetSymbolCollectionLevel}`,
      );
      return;
    }

    this.logger.debug(
      () =>
        `Enriching ${filesToEnrich.length} files to ${targetSymbolCollectionLevel} level (strategy: ${strategy})`,
    );

    // Report progress start
    if (workDoneToken && this.connection) {
      try {
        this.connection.sendNotification('$/progress', {
          token: workDoneToken,
          value: {
            kind: 'begin',
            title: 'Enriching symbol layers',
            message: `Enriching ${filesToEnrich.length} files to ${targetSymbolCollectionLevel} level`,
            percentage: 0,
          } as WorkDoneProgressBegin,
        });
      } catch (error) {
        this.logger.debug(() => `Error sending progress begin: ${error}`);
      }
    }

    // Enrich files with progress reporting
    await Effect.runPromise(
      withExtractedTraceContext(
        { traceContext },
        this.enrichFilesEffect(
          filesToEnrich,
          targetSymbolCollectionLevel,
          workDoneToken,
        ),
      ),
    );

    // Report progress end
    if (workDoneToken && this.connection) {
      try {
        this.connection.sendNotification('$/progress', {
          token: workDoneToken,
          value: {
            kind: 'end',
            message: `Successfully enriched ${filesToEnrich.length} files`,
          } as WorkDoneProgressEnd,
        });
      } catch (error) {
        this.logger.debug(() => `Error sending progress end: ${error}`);
      }
    }
  }

  /**
   * Effect-based enrichment with yielding for progress
   */
  private enrichFilesEffect(
    filesToEnrich: Array<{
      uri: string;
      currentSymbolCollectionLevel: SymbolCollectionLevel | undefined;
      version: number;
    }>,
    targetSymbolCollectionLevel: SymbolCollectionLevel,
    workDoneToken?: ProgressToken | SharedProgressToken,
  ): Effect.Effect<void, never, never> {
    const self = this;
    return Effect.gen(function* () {
      const cache = getDocumentStateCache();
      const storageManager = ApexStorageManager.getInstance();
      const storage = storageManager.getStorage();

      for (let i = 0; i < filesToEnrich.length; i++) {
        const { uri, currentSymbolCollectionLevel, version } = filesToEnrich[i];

        try {
          const document = yield* Effect.promise(() =>
            storage.getDocument(uri),
          );
          if (!document) {
            continue;
          }

          // Get existing symbol table
          const registeredTable = yield* Effect.withSpan(
            'layerEnrichment.prepareTable',
            { attributes: { uri, documentVersion: version } },
          )(
            Effect.promise(() => self.symbolManager.getSymbolTableForFile(uri)),
          );
          // Layering keeps the declarations already in the table, and the
          // result is registered under this document's version. A table from
          // another version (e.g. the data owner's previous commit loaded into
          // a request worker before the new compile landed) would leak its
          // declarations into a table labelled with a version they did not
          // come from. Compile every layer from the current text instead.
          const registeredTableMatches =
            registeredTable?.getMetadata().documentVersion === version;
          const existingSymbolTable = registeredTableMatches
            ? registeredTable
            : undefined;

          // Determine which layers to apply
          const layersToApply = self.getLayersToApply(
            (registeredTableMatches
              ? currentSymbolCollectionLevel
              : undefined) || 'public-api',
            targetSymbolCollectionLevel,
          );

          if (layersToApply.length === 0) {
            continue;
          }

          // Try to get cached parse tree for reuse
          const cachedParseTree = cache.getParseTree(uri, version);

          if (cachedParseTree) {
            self.logger.debug(
              () =>
                `Found cached parse tree for ${uri}, will reuse for enrichment`,
            );
          }

          // Compile with additional layers
          const result = yield* Effect.withSpan(
            'layerEnrichment.compileLayered',
            {
              attributes: {
                uri,
                documentVersion: version,
                layerCount: layersToApply.length,
                targetDetailLevel: targetSymbolCollectionLevel,
                reusedParseTree: cachedParseTree != null,
              },
            },
          )(
            Effect.sync(() =>
              self.compilerService.compileLayered(
                document.getText(),
                uri,
                layersToApply,
                existingSymbolTable || undefined,
                {
                  collectReferences: true,
                  resolveReferences: true,
                },
                cachedParseTree || undefined,
              ),
            ).pipe(
              Effect.tap((compilation) => {
                const metrics = compilation.layeredMetrics;
                return metrics
                  ? Effect.annotateCurrentSpan({
                      'layerEnrichment.parse_tree_ms': Math.round(
                        metrics.parseTreeMs,
                      ),
                      'layerEnrichment.clear_references_ms': Math.round(
                        metrics.clearReferencesMs,
                      ),
                      'layerEnrichment.structure_walk_ms': Math.round(
                        metrics.structureWalkMs,
                      ),
                      'layerEnrichment.listener_public_api_ms': Math.round(
                        metrics.listenerWalkMsByLayer['public-api'] ?? 0,
                      ),
                      'layerEnrichment.listener_protected_ms': Math.round(
                        metrics.listenerWalkMsByLayer.protected ?? 0,
                      ),
                      'layerEnrichment.listener_private_ms': Math.round(
                        metrics.listenerWalkMsByLayer.private ?? 0,
                      ),
                      'layerEnrichment.listener_full_ms': Math.round(
                        metrics.listenerWalkMsByLayer.full ?? 0,
                      ),
                      'layerEnrichment.block_content_walk_ms': Math.round(
                        metrics.blockContentWalkMs,
                      ),
                      'layerEnrichment.method_block_rebind_ms': Math.round(
                        metrics.methodBlockRebindMs,
                      ),
                      'layerEnrichment.detail_level_update_ms': Math.round(
                        metrics.detailLevelUpdateMs,
                      ),
                      'layerEnrichment.reference_collection_ms': Math.round(
                        metrics.referenceCollectionMs,
                      ),
                      'layerEnrichment.same_file_resolution_ms': Math.round(
                        metrics.sameFileResolutionMs,
                      ),
                      'layerEnrichment.occurrence_collection_ms': Math.round(
                        metrics.occurrenceCollectionMs,
                      ),
                      'layerEnrichment.namespace_resolution_ms': Math.round(
                        metrics.namespaceResolutionMs,
                      ),
                      'layerEnrichment.full_listener_symbol_table_add_ms':
                        Math.round(
                          metrics.fullListenerSymbolTableMutations
                            ?.addSymbolMs ?? 0,
                        ),
                      'layerEnrichment.full_listener_semantic_symbol_add_count':
                        metrics.fullListenerSymbolTableMutations
                          ?.semanticSymbolAddCount ?? 0,
                      'layerEnrichment.full_listener_block_symbol_add_count':
                        metrics.fullListenerSymbolTableMutations
                          ?.blockSymbolAddCount ?? 0,
                      'layerEnrichment.full_listener_reference_add_ms':
                        Math.round(
                          metrics.fullListenerSymbolTableMutations
                            ?.addReferenceMs ?? 0,
                        ),
                      'layerEnrichment.full_listener_reference_add_count':
                        metrics.fullListenerSymbolTableMutations
                          ?.referenceAddCount ?? 0,
                      'layerEnrichment.full_listener_callback_profile':
                        JSON.stringify(
                          Object.entries(
                            metrics.fullListenerCallbackMetrics
                              ?.elapsedMsByFamily ?? {},
                          )
                            .sort(([, left], [, right]) => right - left)
                            .map(([family, elapsedMs]) => ({
                              family,
                              elapsedMs: Math.round(elapsedMs),
                              count:
                                metrics.fullListenerCallbackMetrics
                                  ?.countByFamily[family] ?? 0,
                            })),
                        ),
                      'layerEnrichment.full_listener_dominant_callback_profile':
                        JSON.stringify(
                          Object.entries(
                            metrics.fullListenerCallbackMetrics
                              ?.elapsedMsByDominantSubfamily ?? {},
                          )
                            .sort(([, left], [, right]) => right - left)
                            .map(([family, elapsedMs]) => ({
                              family,
                              elapsedMs: Math.round(elapsedMs),
                              count:
                                metrics.fullListenerCallbackMetrics
                                  ?.countByDominantSubfamily[family] ?? 0,
                            })),
                        ),
                      'layerEnrichment.full_listener_type_expression_callback_profile':
                        JSON.stringify(
                          Object.entries(
                            metrics.fullListenerCallbackMetrics
                              ?.elapsedMsByTypeOrExpressionCallback ?? {},
                          )
                            .sort(([, left], [, right]) => right - left)
                            .map(([callback, elapsedMs]) => ({
                              callback,
                              elapsedMs: Math.round(elapsedMs),
                              count:
                                metrics.fullListenerCallbackMetrics
                                  ?.countByTypeOrExpressionCallback[callback] ??
                                0,
                            })),
                        ),
                      'layerEnrichment.local_variable_callback_ms': Math.round(
                        metrics.fullListenerLocalVariableMetrics?.callbackMs ??
                          0,
                      ),
                      'layerEnrichment.local_variable_callback_count':
                        metrics.fullListenerLocalVariableMetrics
                          ?.callbackCount ?? 0,
                      'layerEnrichment.local_variable_parent_context_ms':
                        Math.round(
                          metrics.fullListenerLocalVariableMetrics
                            ?.parentContextMs ?? 0,
                        ),
                      'layerEnrichment.local_variable_type_info_ms': Math.round(
                        metrics.fullListenerLocalVariableMetrics?.typeInfoMs ??
                          0,
                      ),
                      'layerEnrichment.local_variable_statement_duplicate_check_ms':
                        Math.round(
                          metrics.fullListenerLocalVariableMetrics
                            ?.statementDuplicateCheckMs ?? 0,
                        ),
                      'layerEnrichment.local_variable_scope_duplicate_check_ms':
                        Math.round(
                          metrics.fullListenerLocalVariableMetrics
                            ?.scopeDuplicateCheckMs ?? 0,
                        ),
                      'layerEnrichment.local_variable_symbol_creation_ms':
                        Math.round(
                          metrics.fullListenerLocalVariableMetrics
                            ?.symbolCreationMs ?? 0,
                        ),
                      'layerEnrichment.local_variable_symbol_creation_validation_ms':
                        Math.round(
                          metrics.fullListenerLocalVariableMetrics
                            ?.symbolCreationValidationMs ?? 0,
                        ),
                      'layerEnrichment.local_variable_symbol_creation_construction_ms':
                        Math.round(
                          metrics.fullListenerLocalVariableMetrics
                            ?.symbolCreationConstructionMs ?? 0,
                        ),
                      'layerEnrichment.local_variable_symbol_creation_initializer_inference_ms':
                        Math.round(
                          metrics.fullListenerLocalVariableMetrics
                            ?.symbolCreationInitializerInferenceMs ?? 0,
                        ),
                      'layerEnrichment.local_variable_initializer_inference_direct_type_ms':
                        Math.round(
                          metrics.fullListenerLocalVariableMetrics
                            ?.initializerInferenceDirectTypeMs ?? 0,
                        ),
                      'layerEnrichment.local_variable_initializer_inference_fallback_reference_scan_ms':
                        Math.round(
                          metrics.fullListenerLocalVariableMetrics
                            ?.initializerInferenceFallbackReferenceScanMs ?? 0,
                        ),
                      'layerEnrichment.local_variable_initializer_inference_fallback_reference_snapshot_ms':
                        Math.round(
                          metrics.fullListenerLocalVariableMetrics
                            ?.initializerInferenceFallbackReferenceSnapshotMs ??
                            0,
                        ),
                      'layerEnrichment.local_variable_initializer_inference_fallback_chain_filter_ms':
                        Math.round(
                          metrics.fullListenerLocalVariableMetrics
                            ?.initializerInferenceFallbackChainFilterMs ?? 0,
                        ),
                      'layerEnrichment.local_variable_initializer_inference_fallback_chain_overlap_ms':
                        Math.round(
                          metrics.fullListenerLocalVariableMetrics
                            ?.initializerInferenceFallbackChainOverlapMs ?? 0,
                        ),
                      'layerEnrichment.local_variable_initializer_inference_reference_link_ms':
                        Math.round(
                          metrics.fullListenerLocalVariableMetrics
                            ?.initializerInferenceReferenceLinkMs ?? 0,
                        ),
                      'layerEnrichment.local_variable_initializer_inference_reference_link_lookup_ms':
                        Math.round(
                          metrics.fullListenerLocalVariableMetrics
                            ?.initializerInferenceReferenceLinkLookupMs ?? 0,
                        ),
                      'layerEnrichment.local_variable_initializer_inference_reference_link_selection_ms':
                        Math.round(
                          metrics.fullListenerLocalVariableMetrics
                            ?.initializerInferenceReferenceLinkSelectionMs ?? 0,
                        ),
                      'layerEnrichment.local_variable_symbol_creation_table_insertion_ms':
                        Math.round(
                          metrics.fullListenerLocalVariableMetrics
                            ?.symbolCreationTableInsertionMs ?? 0,
                        ),
                      'layerEnrichment.local_variable_symbol_creation_declaration_reference_ms':
                        Math.round(
                          metrics.fullListenerLocalVariableMetrics
                            ?.symbolCreationDeclarationReferenceMs ?? 0,
                        ),
                      'layerEnrichment.local_variable_annotation_reset_ms':
                        Math.round(
                          metrics.fullListenerLocalVariableMetrics
                            ?.annotationResetMs ?? 0,
                        ),
                      'layerEnrichment.expression_list_callback_ms': Math.round(
                        metrics.fullListenerExpressionListMetrics?.callbackMs ??
                          0,
                      ),
                      'layerEnrichment.expression_list_callback_count':
                        metrics.fullListenerExpressionListMetrics
                          ?.callbackCount ?? 0,
                      'layerEnrichment.expression_list_call_classification_ms':
                        Math.round(
                          metrics.fullListenerExpressionListMetrics
                            ?.callClassificationMs ?? 0,
                        ),
                      'layerEnrichment.expression_list_call_classification_count':
                        metrics.fullListenerExpressionListMetrics
                          ?.callClassificationCount ?? 0,
                      'layerEnrichment.expression_list_active_chain_finalization_ms':
                        Math.round(
                          metrics.fullListenerExpressionListMetrics
                            ?.activeChainFinalizationMs ?? 0,
                        ),
                      'layerEnrichment.expression_list_active_chain_finalization_count':
                        metrics.fullListenerExpressionListMetrics
                          ?.activeChainFinalizationCount ?? 0,
                      'layerEnrichment.chain_finalization_callback_ms':
                        Math.round(
                          metrics.fullListenerChainFinalizationMetrics
                            ?.callbackMs ?? 0,
                        ),
                      'layerEnrichment.chain_finalization_callback_count':
                        metrics.fullListenerChainFinalizationMetrics
                          ?.callbackCount ?? 0,
                      'layerEnrichment.chain_finalization_this_chain_ms':
                        Math.round(
                          metrics.fullListenerChainFinalizationMetrics
                            ?.thisChainMs ?? 0,
                        ),
                      'layerEnrichment.chain_finalization_this_chain_count':
                        metrics.fullListenerChainFinalizationMetrics
                          ?.thisChainCount ?? 0,
                      'layerEnrichment.chain_finalization_base_location_ms':
                        Math.round(
                          metrics.fullListenerChainFinalizationMetrics
                            ?.baseLocationMs ?? 0,
                        ),
                      'layerEnrichment.chain_finalization_right_to_left_analysis_ms':
                        Math.round(
                          metrics.fullListenerChainFinalizationMetrics
                            ?.rightToLeftAnalysisMs ?? 0,
                        ),
                      'layerEnrichment.chain_finalization_final_reference_construction_ms':
                        Math.round(
                          metrics.fullListenerChainFinalizationMetrics
                            ?.finalReferenceConstructionMs ?? 0,
                        ),
                      'layerEnrichment.chain_finalization_final_reference_insertion_ms':
                        Math.round(
                          metrics.fullListenerChainFinalizationMetrics
                            ?.finalReferenceInsertionMs ?? 0,
                        ),
                      'layerEnrichment.chain_finalization_method_parameter_attachment_ms':
                        Math.round(
                          metrics.fullListenerChainFinalizationMetrics
                            ?.methodParameterAttachmentMs ?? 0,
                        ),
                      'layerEnrichment.chain_finalization_base_reference_construction_and_insertion_ms':
                        Math.round(
                          metrics.fullListenerChainFinalizationMetrics
                            ?.baseReferenceConstructionAndInsertionMs ?? 0,
                        ),
                      'layerEnrichment.chain_finalization_right_to_left_node_count':
                        metrics.fullListenerChainFinalizationMetrics
                          ?.rightToLeftNodeCount ?? 0,
                      'layerEnrichment.chain_finalization_right_to_left_node_copy_ms':
                        Math.round(
                          metrics.fullListenerChainFinalizationMetrics
                            ?.rightToLeftNodeCopyMs ?? 0,
                        ),
                      'layerEnrichment.chain_finalization_right_to_left_context_narrowing_ms':
                        Math.round(
                          metrics.fullListenerChainFinalizationMetrics
                            ?.rightToLeftContextNarrowingMs ?? 0,
                        ),
                      'layerEnrichment.chain_finalization_right_to_left_standard_library_check_ms':
                        Math.round(
                          metrics.fullListenerChainFinalizationMetrics
                            ?.rightToLeftStandardLibraryCheckMs ?? 0,
                        ),
                      'layerEnrichment.chain_finalization_right_to_left_standard_library_check_count':
                        metrics.fullListenerChainFinalizationMetrics
                          ?.rightToLeftStandardLibraryCheckCount ?? 0,
                      'layerEnrichment.chain_finalization_right_to_left_variable_scope_check_ms':
                        Math.round(
                          metrics.fullListenerChainFinalizationMetrics
                            ?.rightToLeftVariableScopeCheckMs ?? 0,
                        ),
                      'layerEnrichment.chain_finalization_right_to_left_variable_scope_check_count':
                        metrics.fullListenerChainFinalizationMetrics
                          ?.rightToLeftVariableScopeCheckCount ?? 0,
                      'layerEnrichment.type_ref_callback_ms': Math.round(
                        metrics.fullListenerTypeRefMetrics?.callbackMs ?? 0,
                      ),
                      'layerEnrichment.type_ref_callback_count':
                        metrics.fullListenerTypeRefMetrics?.callbackCount ?? 0,
                      'layerEnrichment.type_ref_name_and_location_extraction_ms':
                        Math.round(
                          metrics.fullListenerTypeRefMetrics
                            ?.typeNameAndLocationExtractionMs ?? 0,
                        ),
                      'layerEnrichment.type_ref_context_classification_ms':
                        Math.round(
                          metrics.fullListenerTypeRefMetrics
                            ?.contextClassificationMs ?? 0,
                        ),
                      'layerEnrichment.type_ref_generic_argument_classification_ms':
                        Math.round(
                          metrics.fullListenerTypeRefMetrics
                            ?.genericArgumentClassificationMs ?? 0,
                        ),
                      'layerEnrichment.type_ref_type_declaration_classification_ms':
                        Math.round(
                          metrics.fullListenerTypeRefMetrics
                            ?.typeDeclarationClassificationMs ?? 0,
                        ),
                      'layerEnrichment.type_ref_method_return_type_classification_ms':
                        Math.round(
                          metrics.fullListenerTypeRefMetrics
                            ?.methodReturnTypeClassificationMs ?? 0,
                        ),
                      'layerEnrichment.type_ref_reference_context_determination_ms':
                        Math.round(
                          metrics.fullListenerTypeRefMetrics
                            ?.referenceContextDeterminationMs ?? 0,
                        ),
                      'layerEnrichment.type_ref_reference_context_ancestor_traversal_ms':
                        Math.round(
                          metrics.fullListenerTypeRefMetrics
                            ?.referenceContextAncestorTraversalMs ?? 0,
                        ),
                      'layerEnrichment.type_ref_reference_context_method_resolution_ms':
                        Math.round(
                          metrics.fullListenerTypeRefMetrics
                            ?.referenceContextMethodResolutionMs ?? 0,
                        ),
                      'layerEnrichment.type_ref_reference_context_type_resolution_ms':
                        Math.round(
                          metrics.fullListenerTypeRefMetrics
                            ?.referenceContextTypeResolutionMs ?? 0,
                        ),
                      'layerEnrichment.type_ref_reference_context_fallback_method_resolution_ms':
                        Math.round(
                          metrics.fullListenerTypeRefMetrics
                            ?.referenceContextFallbackMethodResolutionMs ?? 0,
                        ),
                      'layerEnrichment.type_ref_reference_context_fallback_type_resolution_ms':
                        Math.round(
                          metrics.fullListenerTypeRefMetrics
                            ?.referenceContextFallbackTypeResolutionMs ?? 0,
                        ),
                      'layerEnrichment.type_ref_current_method_direct_lookup_ms':
                        Math.round(
                          metrics.fullListenerTypeRefMetrics
                            ?.currentMethodDirectLookupMs ?? 0,
                        ),
                      'layerEnrichment.type_ref_current_method_scope_fallback_lookup_ms':
                        Math.round(
                          metrics.fullListenerTypeRefMetrics
                            ?.currentMethodScopeFallbackLookupMs ?? 0,
                        ),
                      'layerEnrichment.type_ref_class_extends_classification_ms':
                        Math.round(
                          metrics.fullListenerTypeRefMetrics
                            ?.classExtendsClassificationMs ?? 0,
                        ),
                      'layerEnrichment.type_ref_precise_location_construction_ms':
                        Math.round(
                          metrics.fullListenerTypeRefMetrics
                            ?.preciseLocationConstructionMs ?? 0,
                        ),
                      'layerEnrichment.type_ref_reference_construction_ms':
                        Math.round(
                          metrics.fullListenerTypeRefMetrics
                            ?.referenceConstructionMs ?? 0,
                        ),
                      'layerEnrichment.type_ref_local_variable_association_ms':
                        Math.round(
                          metrics.fullListenerTypeRefMetrics
                            ?.localVariableAssociationMs ?? 0,
                        ),
                      'layerEnrichment.type_ref_reference_insertion_ms':
                        Math.round(
                          metrics.fullListenerTypeRefMetrics
                            ?.referenceInsertionMs ?? 0,
                        ),
                      'layerEnrichment.block_content_symbol_table_add_ms':
                        Math.round(
                          metrics.blockContentSymbolTableMutations
                            ?.addSymbolMs ?? 0,
                        ),
                      'layerEnrichment.block_content_semantic_symbol_add_count':
                        metrics.blockContentSymbolTableMutations
                          ?.semanticSymbolAddCount ?? 0,
                      'layerEnrichment.block_content_block_symbol_add_count':
                        metrics.blockContentSymbolTableMutations
                          ?.blockSymbolAddCount ?? 0,
                      'layerEnrichment.block_content_reference_add_ms':
                        Math.round(
                          metrics.blockContentSymbolTableMutations
                            ?.addReferenceMs ?? 0,
                        ),
                      'layerEnrichment.block_content_reference_add_count':
                        metrics.blockContentSymbolTableMutations
                          ?.referenceAddCount ?? 0,
                    })
                  : Effect.void;
              }),
            ),
          );
          if (result?.result) {
            // Update symbol table in manager
            yield* Effect.withSpan('layerEnrichment.addSymbolTable', {
              attributes: {
                uri,
                documentVersion: version,
                symbolCount: result.result.getAllSymbols().length,
                referenceCount: result.result.getAllReferences().length,
              },
            })(
              self.symbolManager.addSymbolTable(
                result.result,
                uri,
                version,
                result.errors.length > 0,
              ),
            );
            const achievedDetailLevel =
              result.result.getDetailLevel() ??
              currentSymbolCollectionLevel ??
              'public-api';
            // Cache the compiler's achieved level rather than the requested level.
            yield* Effect.withSpan('layerEnrichment.updateCache', {
              attributes: { uri, documentVersion: version },
            })(
              Effect.sync(() =>
                cache.merge(uri, {
                  documentVersion: version,
                  documentLength: document.getText().length,
                  symbolCollectionLevel: achievedDetailLevel,
                }),
              ),
            );

            self.logger.debug(
              () =>
                `Enriched ${uri} to ${targetSymbolCollectionLevel} level (applied layers: ${layersToApply.join(', ')})`,
            );
          }

          // Report progress
          if (workDoneToken && self.connection) {
            const percentage = Math.floor(
              ((i + 1) / filesToEnrich.length) * 100,
            );
            try {
              self.connection.sendNotification('$/progress', {
                token: workDoneToken,
                value: {
                  kind: 'report',
                  message:
                    `Enriched ${i + 1}/${filesToEnrich.length}: ` +
                    `${uri.split('/').pop()} (${targetSymbolCollectionLevel})`,
                  percentage,
                } as WorkDoneProgressReport,
              });
            } catch (_error) {
              // Ignore progress errors
            }
          }

          // Yield periodically for responsiveness
          if ((i + 1) % 10 === 0) {
            yield* Effect.yieldNow;
          }
        } catch (error) {
          self.logger.error(() => `Error enriching file ${uri}: ${error}`);
          // Record the failure so callers can avoid redundant re-enrichment attempts.
          // The flag is cleared automatically when the document version changes.
          cache.markEnrichmentFailed(uri);
        }
      }
    });
  }

  /**
   * Determine which layers need to be applied to reach target level
   */
  private getLayersToApply(
    currentSymbolCollectionLevel: SymbolCollectionLevel,
    targetSymbolCollectionLevel: SymbolCollectionLevel,
  ): SymbolCollectionLevel[] {
    const levelOrder: Record<SymbolCollectionLevel, number> = {
      'public-api': 1,
      protected: 2,
      private: 3,
      full: 4,
    };

    const currentOrder = levelOrder[currentSymbolCollectionLevel] || 0;
    const targetOrder = levelOrder[targetSymbolCollectionLevel] || 0;

    if (targetOrder <= currentOrder) {
      return [];
    }

    const layersToApply: SymbolCollectionLevel[] = [];

    if (currentOrder < 2 && targetOrder >= 2) {
      layersToApply.push('protected');
    }
    if (currentOrder < 3 && targetOrder >= 3) {
      layersToApply.push('private');
    }
    if (currentOrder < 4 && targetOrder >= 4) {
      layersToApply.push('full');
    }

    return layersToApply;
  }

  /**
   * Get all workspace files (helper for workspace-wide strategy)
   */
  private async getAllWorkspaceFiles(): Promise<string[]> {
    const files: string[] = [];
    try {
      // Get all symbols and extract unique file URIs
      const allSymbols = await this.symbolManager.getAllSymbolsForCompletion();
      const fileSet = new Set<string>();
      for (const symbol of allSymbols) {
        if (symbol.fileUri) {
          fileSet.add(symbol.fileUri);
        }
      }
      files.push(...Array.from(fileSet));
    } catch (error) {
      this.logger.debug(() => `Error getting workspace files: ${error}`);
    }
    return files;
  }
}
