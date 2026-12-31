/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import {
  Diagnostic,
  DocumentDiagnosticParams,
  DiagnosticSeverity,
  Position,
} from 'vscode-languageserver';
import {
  LoggerInterface,
  ApexSettingsManager,
  Priority,
  runWithSpan,
} from '@salesforce/apex-lsp-shared';
import {
  CompilerService,
  SymbolTable,
  VisibilitySymbolListener,
  ApexSymbolProcessingManager,
  type ISymbolManager,
  type CompilationResult,
  type CompilationResultWithComments,
  type CompilationResultWithAssociations,
  ValidationTier,
  ValidationOptions,
  ARTIFACT_LOADING_LIMITS,
  ValidatorRegistryLive,
  getValidatorPrerequisiteCoverage,
  runValidatorsForTier,
  EffectLspLoggerLive,
  ArtifactLoadingHelperLive,
  ISymbolManagerTag,
  initializeValidators,
  ErrorType,
} from '@salesforce/apex-lsp-parser-ast';
import { Effect, Layer } from 'effect';

import {
  getDiagnosticsFromErrors,
  shouldSuppressDiagnostics,
} from '../utils/handlerUtil';
import { transformParserToLspPosition } from '../utils/positionUtils';
import { ApexStorageManager } from '../storage/ApexStorageManager';
import { getDocumentStateCache } from './DocumentStateCache';

import {
  PrerequisiteOrchestrationService,
  type PrerequisiteEffectPhaseTracer,
  type PrerequisitePhaseTracer,
} from './PrerequisiteOrchestrationService';
import { LayerEnrichmentService } from './LayerEnrichmentService';
import { isWorkspaceLoading } from './WorkspaceLoadCoordinator';
import { LSPQueueManager } from '../queue';

/**
 * Interface for diagnostic processing functionality to make handlers more testable.
 *
 * This interface defines the contract for diagnostic processing, allowing
 * for dependency injection and easier testing of diagnostic handlers.
 *
 * @see {@link DiagnosticProcessingService} - Default implementation
 */
export interface IDiagnosticProcessor {
  /**
   * Process a diagnostic request for a specific document.
   *
   * @param params - The diagnostic parameters containing the document URI
   * @returns Promise resolving to an array of diagnostics for the document
   */
  processDiagnostic(
    params: DocumentDiagnosticParams,
    options?: { readonly waitForDocumentCache?: boolean },
  ): Promise<Diagnostic[]>;
}

/**
 * Service for processing LSP diagnostic requests using ApexSymbolManager.
 *
 * This service handles the core logic for generating diagnostics from Apex
 * source code. It retrieves documents from storage, parses them using the
 * Apex parser, and converts any parsing errors into LSP diagnostic format.
 * Additionally, it uses ApexSymbolManager for cross-file analysis and
 * relationship-based error detection.
 *
 * The service implements the pull-based diagnostic model where diagnostics
 * are generated on-demand when requested by the client.
 *
 * @example
 * ```typescript
 * const service = new DiagnosticProcessingService(logger);
 * const diagnostics = await service.processDiagnostic({
 *   textDocument: { uri: 'file:///path/to/document.cls' }
 * });
 * ```
 *
 * @see {@link IDiagnosticProcessor} - The interface this service implements
 * @see {@link getDiagnosticsFromErrors} - Utility for converting parser errors to diagnostics
 */
export class DiagnosticProcessingService implements IDiagnosticProcessor {
  private readonly logger: LoggerInterface;
  private readonly symbolManager: ISymbolManager;
  private prerequisiteOrchestrationService: PrerequisiteOrchestrationService | null =
    null;
  private static validatorsInitialized = false;

  /**
   * Creates a new DiagnosticProcessingService instance.
   */
  constructor(logger: LoggerInterface, symbolManager?: ISymbolManager) {
    this.logger = logger;
    this.symbolManager =
      symbolManager ||
      ApexSymbolProcessingManager.getInstance().getSymbolManager();
    this.prerequisiteOrchestrationService =
      new PrerequisiteOrchestrationService(
        logger,
        this.symbolManager,
        new LayerEnrichmentService(logger, this.symbolManager),
      );

    // Initialize validators once (static initialization)
    if (!DiagnosticProcessingService.validatorsInitialized) {
      DiagnosticProcessingService.validatorsInitialized = true;
      // Initialize validators asynchronously (fire and forget)
      // This ensures validators are registered before first use
      Effect.runPromise(
        initializeValidators().pipe(
          Effect.catch((error) =>
            Effect.gen(function* () {
              logger.warn(
                () =>
                  `Failed to initialize validators: ${error instanceof Error ? error.message : String(error)}`,
              );
            }),
          ),
        ),
      ).catch((error) => {
        logger.warn(
          () =>
            `Error initializing validators: ${error instanceof Error ? error.message : String(error)}`,
        );
      });
    }
  }

  private queuePrerequisiteEnrichment(uri: string): void {
    void LSPQueueManager.getInstance().submitNotification(
      'prerequisiteEnrichment',
      { uri, requestType: 'diagnostics' },
      { priority: Priority.Background },
    );
  }

  /**
   * Fulfill diagnostic prerequisites in the current process. Request-pool
   * workers use this after returning their initial parser-owned result, then
   * commit the enriched table through the data owner before requesting a
   * coordinator-owned diagnostic refresh.
   */
  public runDiagnosticPrerequisiteEnrichment(
    uri: string,
    options?: {
      traceContext?: string;
      tracePhase?: PrerequisitePhaseTracer;
      traceEffectPhase?: PrerequisiteEffectPhaseTracer;
    },
  ): Promise<boolean> {
    return this.prerequisiteOrchestrationService
      ? this.prerequisiteOrchestrationService.runPrerequisitesForLspRequestType(
          'diagnostics',
          uri,
          options,
        )
      : Promise.resolve(false);
  }

  /**
   * Allow the next diagnostic pull at this version to rerun prerequisites
   * after the worker's enriched-symbol write-back was not accepted.
   */
  public invalidateCompletedDiagnosticPrerequisites(
    uri: string,
    documentVersion: number,
  ): void {
    this.prerequisiteOrchestrationService?.invalidateCompletedPrerequisites(
      uri,
      documentVersion,
    );
  }

  /**
   * Compile document (pure Effect, can be queued)
   * Wraps compilerService.compile() in Effect for non-blocking operation
   */
  private compileDocumentEffect(
    document: any,
    listener: VisibilitySymbolListener,
  ): Effect.Effect<
    | CompilationResult<SymbolTable>
    | CompilationResultWithComments<SymbolTable>
    | CompilationResultWithAssociations<SymbolTable>,
    never,
    never
  > {
    const logger = this.logger;
    return Effect.gen(function* () {
      // Yield control before starting compilation
      yield* Effect.yieldNow;

      const compilerService = new CompilerService();
      let result:
        | CompilationResult<SymbolTable>
        | CompilationResultWithComments<SymbolTable>
        | CompilationResultWithAssociations<SymbolTable>;

      try {
        result = yield* Effect.sync(() =>
          compilerService.compile(document.getText(), document.uri, listener, {
            collectReferences: true,
            resolveReferences: true,
          }),
        );
      } catch (error: unknown) {
        logger.error(
          () => `Failed to compile document ${document.uri}: ${error}`,
        );
        // Return error result
        result = {
          fileName: document.uri,
          result: null,
          errors: [
            {
              type: 'semantic' as any,
              severity: 'error' as any,
              message: error instanceof Error ? error.message : String(error),
              line: 0,
              column: 0,
              fileUri: document.uri,
            },
          ],
          warnings: [],
        } as CompilationResult<SymbolTable>;
      }

      logger.debug(
        () =>
          `Compilation completed for ${document.uri}: ${result.errors.length} errors, ` +
          `${result.warnings.length} warnings`,
      );

      return result;
    });
  }

  /**
   * Process a diagnostic request for a specific document.
   *
   * This method performs the following steps:
   * 1. Retrieves the document from storage using the provided URI
   * 2. Creates a symbol collector listener for parsing
   * 3. Compiles the document using the Apex parser
   * 4. Converts any parsing errors to LSP diagnostics
   * 5. Enhances diagnostics with cross-file analysis using ApexSymbolManager
   * 6. Returns the enhanced diagnostics array
   *
   * If the document is not found in storage, an empty array is returned.
   * If compilation succeeds without errors, an empty array is returned.
   *
   * @param params - The diagnostic parameters containing the document URI
   * @returns Promise resolving to an array of diagnostics for the document
   *
   * @example
   * ```typescript
   * const diagnostics = await service.processDiagnostic({
   *   textDocument: { uri: 'file:///path/to/MyClass.cls' }
   * });
   *
   * // diagnostics will contain parsing errors converted to LSP format:
   * // [
   * //   {
   * //     range: { start: { line: 4, character: 9 }, end: { line: 4, character: 10 } },
   * //     message: "Syntax error: unexpected token",
   * //     severity: DiagnosticSeverity.Error,
   * //     code: "SYNTAX_ERROR",
   * //     source: "apex-parser"
   * //   }
   * // ]
   * ```
   *
   * @see {@link DocumentDiagnosticParams} - The request parameters interface
   * @see {@link Diagnostic} - The diagnostic result interface
   */
  public async processDiagnostic(
    params: DocumentDiagnosticParams,
    options: {
      readonly waitForDocumentCache?: boolean;
      readonly queuePrerequisiteEnrichment?: boolean;
      /** Authoritative data-owner graph revision, supplied by a request worker. */
      readonly semanticGraphRevision?: number;
      /** Runs validator Effects in the caller's trace context when one exists. */
      readonly runValidatorEffect?: <A>(
        effect: Effect.Effect<A, never, never>,
      ) => Promise<A>;
    } = {},
  ): Promise<Diagnostic[]> {
    this.logger.debug(
      () => `Processing diagnostic request for: ${params.textDocument.uri}`,
    );

    // Suppress diagnostics for standard Apex library classes
    if (shouldSuppressDiagnostics(params.textDocument.uri)) {
      this.logger.debug(
        () =>
          `Suppressing diagnostics for standard Apex library: ${params.textDocument.uri}`,
      );
      return [];
    }

    try {
      // Get the storage manager instance
      const storageManager = ApexStorageManager.getInstance();
      const storage = storageManager.getStorage();

      // Get the document from storage
      const document = await storage.getDocument(params.textDocument.uri);

      if (!document) {
        this.logger.warn(
          () => `Document not found in storage: ${params.textDocument.uri}`,
        );
        return [];
      }

      // Check parse result cache first
      const parseCache = getDocumentStateCache();
      let cached = parseCache.getSymbolResult(document.uri, document.version);
      const cacheCheckTime = Date.now();

      // If cache miss but document exists in storage, documentOpen may be in progress
      // Await the exact parser snapshot from documentOpen (max 500ms). The cache
      // signals this directly when it merges the matching version; no polling or
      // raw-text semantic fallback is involved.
      if (options.waitForDocumentCache !== false && !cached && document) {
        cached = await parseCache.waitForDiagnostics(
          document.uri,
          document.version,
          500,
        );

        if (cached) {
          const waitEndTime = Date.now();
          this.logger.debug(
            () =>
              `Cache populated after waiting ${waitEndTime - cacheCheckTime}ms ` +
              `for documentOpen to complete: ${document.uri}`,
          );
        } else {
          const waitEndTime = Date.now();
          this.logger.debug(
            () =>
              `Cache still empty after waiting ${waitEndTime - cacheCheckTime}ms ` +
              `for documentOpen: ${document.uri}, proceeding with full compilation`,
          );
        }
      }

      if (cached) {
        this.logger.debug(
          () =>
            `Using cached parse result for diagnostics ${document.uri} (version ${document.version})`,
        );
        // Return parser diagnostics from the existing snapshot immediately.
        // Semantic diagnostics are calculated after background enrichment and
        // delivered by the subsequent workspace/diagnostic/refresh pull.
        // Graph analysis remains available through dependency/dependent actions
        // and the graph surface. It is advisory rather than a source-correctness
        // problem, so pull diagnostics contain only parser and validator results.
        const cachedDiagnostics = cached.diagnostics;
        if (cached.diagnosticState?.sourceVersion !== document.version) {
          parseCache.recordDiagnosticState(
            document.uri,
            {
              sourceVersion: document.version,
              completeness: 'parser',
              invalidationReason: 'prerequisite-pending',
              outstandingPrerequisites: ['symbol-enrichment'],
            },
            cachedDiagnostics,
          );
        }

        // Check for syntax errors in cached diagnostics
        const cachedSyntaxErrors = cachedDiagnostics.filter(
          (diagnostic) => diagnostic.code === 'SYNTAX_ERROR',
        );
        const hasCachedSyntaxErrors = cachedSyntaxErrors.length > 0;

        if (hasCachedSyntaxErrors) {
          this.logger.debug(() => {
            const errorDetails = cachedSyntaxErrors
              .map(
                (d) =>
                  `[${d.range.start.line}:${d.range.start.character}] ${d.message}`,
              )
              .join(', ');
            return (
              '[VALIDATION-DEBUG] Syntax errors detected in cached diagnostics ' +
              `for ${params.textDocument.uri}: ${cachedSyntaxErrors.length} ` +
              `syntax error(s). Errors: ${errorDetails}`
            );
          });
        }

        // Run semantic validation (skip when prerequisites incomplete to avoid false positives)
        this.logger.debug(
          () =>
            `Running semantic validation for cached result: ${params.textDocument.uri}`,
        );

        // CRITICAL: Get SymbolTable AFTER prerequisites complete (including enrichment)
        // to ensure we have the enriched symbol table, not a stale reference
        const cachedTable = await runWithSpan(
          'diagnostic.loadSymbolTable',
          () =>
            this.symbolManager.getSymbolTableForFile(params.textDocument.uri),
          {
            'document.uri': params.textDocument.uri,
            'document.version': document.version,
          },
        );

        const cachedTableMatchesDocument =
          cachedTable?.getMetadata().documentVersion === document.version;

        // Parser recovery preserves as much symbol information as possible for
        // editor features, but diagnostics cannot validate a recovered parser
        // snapshot. A table from an older version is not evidence about this
        // document version, so allow it to be replaced by normal enrichment.
        if (
          hasCachedSyntaxErrors ||
          (cachedTableMatchesDocument &&
            cachedTable?.getMetadata().parseCompleteness === 'incomplete')
        ) {
          parseCache.recordDiagnosticState(
            document.uri,
            {
              sourceVersion: document.version,
              completeness: 'partial',
              invalidationReason: 'prerequisite-blocked',
              outstandingPrerequisites: [
                'symbol-enrichment',
                'cross-file-resolution',
              ],
            },
            cachedDiagnostics,
          );
          return cachedDiagnostics;
        }

        // Semantic validators must never publish a previous table's result as
        // diagnostics for the current document version. Keep parser diagnostics
        // staged while the owner catches up and let the queued enrichment refresh
        // this pull once a matching table is available.
        if (!cachedTableMatchesDocument) {
          parseCache.recordDiagnosticState(
            document.uri,
            {
              sourceVersion: document.version,
              completeness: 'partial',
              invalidationReason: 'prerequisite-pending',
              outstandingPrerequisites: ['symbol-table'],
            },
            cachedDiagnostics,
          );
          return cachedDiagnostics;
        }

        if (
          options.queuePrerequisiteEnrichment !== false &&
          this.prerequisiteOrchestrationService
        ) {
          this.queuePrerequisiteEnrichment(params.textDocument.uri);
        }

        // Let the per-validator prerequisite system (ValidatorRegistry.checkValidatorPrerequisites)
        // decide what runs. It already gates on symbol collection, references, and cross-file resolution.
        // Only skip when workspace is loading (no tables available) or no table at all.
        const skipSemanticValidation = isWorkspaceLoading() || !cachedTable;

        if (skipSemanticValidation) {
          parseCache.recordDiagnosticState(
            document.uri,
            {
              sourceVersion: document.version,
              completeness: isWorkspaceLoading() ? 'blocked' : 'partial',
              invalidationReason: isWorkspaceLoading()
                ? 'prerequisite-blocked'
                : 'prerequisite-pending',
              outstandingPrerequisites: [
                isWorkspaceLoading() ? 'workspace-loading' : 'symbol-table',
              ],
            },
            cachedDiagnostics,
          );
          this.logger.debug(
            () =>
              `Skipping semantic validation for ${params.textDocument.uri}: ` +
              `workspaceLoading=${isWorkspaceLoading()}, hasTable=${!!cachedTable}, ` +
              `symbolCollectionLevel=${cachedTable?.getDetailLevel() ?? 'none'}`,
          );
          return cachedDiagnostics;
        }

        if (cachedTable) {
          const semanticGraphRevision =
            options.semanticGraphRevision ??
            this.symbolManager.getSymbolTableRevision?.();
          const freshSemanticDiagnostics = await runWithSpan(
            'diagnostic.getFreshSemanticDiagnostics',
            () =>
              Promise.resolve(
                parseCache.getFreshSemanticDiagnostics(
                  document.uri,
                  document.version,
                  semanticGraphRevision,
                ),
              ),
            {
              'document.uri': document.uri,
              'document.version': document.version,
              'diagnostic.graph_revision': semanticGraphRevision,
            },
          );
          if (freshSemanticDiagnostics) {
            return freshSemanticDiagnostics;
          }
          const settings = ApexSettingsManager.getInstance().getSettings();
          const allowArtifactLoading =
            settings.apex.findMissingArtifact.enabled ?? false;

          // Check enrichment level before validation
          const symbolCollectionLevel =
            await this.symbolManager.getDetailLevelForFile(
              params.textDocument.uri,
            );
          this.logger.debug(
            () =>
              `[VALIDATION-DEBUG] Running semantic validation for cached result ${params.textDocument.uri}: ` +
              `syntaxErrors=${hasCachedSyntaxErrors}, symbolCollectionLevel=${symbolCollectionLevel ?? 'unknown'}, ` +
              `symbolTableSize=${cachedTable.getAllSymbols().length}`,
          );

          // Extract version-specific validation setting
          const enableVersionSpecificValidation =
            settings.apex.validation?.versionSpecificValidation?.enabled ??
            false;

          // Extract and parse API version (only if version-specific validation is enabled)
          // Only extract major version from settings (e.g., "65.0" -> 65, "20.8" -> 20)
          let apiVersion: number | undefined;
          if (enableVersionSpecificValidation && settings.apex.version) {
            const versionParts = settings.apex.version.split('.');
            if (versionParts.length > 0) {
              const major = Number(versionParts[0]);
              if (!isNaN(major)) {
                apiVersion = major;
              }
            }
          }

          // Try to get cached parse tree
          const cachedParseTree = parseCache.getParseTree(
            document.uri,
            document.version,
          );

          // Build validation options
          const validationOptions: ValidationOptions = {
            tier: ValidationTier.THOROUGH,
            allowArtifactLoading,
            maxDepth: ARTIFACT_LOADING_LIMITS.maxDepth,
            maxArtifacts: ARTIFACT_LOADING_LIMITS.maxArtifacts,
            timeout: ARTIFACT_LOADING_LIMITS.timeout,
            progressToken: params.workDoneToken,
            symbolManager: this.symbolManager,
            loadArtifactCallback: allowArtifactLoading
              ? this.createRejectNameOnlyArtifactCallback()
              : undefined,
            sourceContent: document.getText(), // Provide source content for SourceSizeValidator
            parseTree: cachedParseTree || undefined, // Provide cached parse tree if available
            enableVersionSpecificValidation, // Add version validation flag
            apiVersion, // Add API version (only set if enabled)
          };

          const deferredValidatorNames = await this.getDeferredValidatorNames(
            cachedTable,
            validationOptions,
          );

          // Run validators
          const immediateResults = await runWithSpan(
            'diagnostic.validate.immediate',
            () =>
              this.runSemanticValidators(
                ValidationTier.IMMEDIATE,
                cachedTable,
                {
                  ...validationOptions,
                  tier: ValidationTier.IMMEDIATE,
                },
                options.runValidatorEffect,
              ),
            {
              'document.uri': document.uri,
              'document.version': document.version,
              'diagnostic.symbol_count': cachedTable.getAllSymbols().length,
            },
            (diagnostics) => ({ 'diagnostic.item_count': diagnostics.length }),
          );

          const thoroughResults = await runWithSpan(
            'diagnostic.validate.thorough',
            () =>
              this.runSemanticValidators(
                ValidationTier.THOROUGH,
                cachedTable,
                validationOptions,
                options.runValidatorEffect,
              ),
            {
              'document.uri': document.uri,
              'document.version': document.version,
              'diagnostic.symbol_count': cachedTable.getAllSymbols().length,
            },
            (diagnostics) => ({ 'diagnostic.item_count': diagnostics.length }),
          );

          // Combine all diagnostics
          const allDiagnostics = [
            ...cachedDiagnostics,
            ...immediateResults,
            ...thoroughResults,
          ];
          if (deferredValidatorNames.length === 0) {
            parseCache.recordSemanticDiagnostics(
              document.uri,
              document.version,
              semanticGraphRevision,
              allDiagnostics,
            );
          } else {
            parseCache.recordDiagnosticState(
              document.uri,
              {
                sourceVersion: document.version,
                completeness: 'partial',
                invalidationReason: 'prerequisite-pending',
                outstandingPrerequisites: ['symbol-enrichment'],
                deferredValidatorNames,
              },
              cachedDiagnostics,
            );
          }
          return allDiagnostics;
        }

        return cachedDiagnostics;
      }

      // Create a symbol collector listener
      // Use VisibilitySymbolListener for diagnostics (syntax errors don't need private symbols)
      const table = new SymbolTable();
      const listener = new VisibilitySymbolListener('public-api', table);

      // Parse the document using Effect-based compilation (with yielding)
      const result = await runWithSpan(
        'diagnostic.compileParserSnapshot',
        () => Effect.runPromise(this.compileDocumentEffect(document, listener)),
        {
          'document.uri': document.uri,
          'document.version': document.version,
        },
        (compilation) => ({
          'diagnostic.parser_error_count': compilation.errors.length,
        }),
      );

      this.logger.debug(
        () =>
          `Compilation result for ${document.uri}: ${result.errors.length} errors, ` +
          `${result.warnings.length} warnings`,
      );

      // Check for syntax errors before semantic validation
      const syntaxErrors = result.errors.filter(
        (error) => error.type === ErrorType.Syntax,
      );
      const hasSyntaxErrors = syntaxErrors.length > 0;

      if (hasSyntaxErrors) {
        this.logger.debug(() => {
          const errorDetails = syntaxErrors
            .map((e) => `[${e.line}:${e.column}] ${e.message}`)
            .join(', ');
          return (
            '[VALIDATION-DEBUG] Syntax errors detected before semantic ' +
            `validation for ${document.uri}: ${syntaxErrors.length} ` +
            `syntax error(s). Errors: ${errorDetails}`
          );
        });
      }

      // Get diagnostics from errors
      const diagnostics = getDiagnosticsFromErrors(result.errors);

      this.logger.debug(
        () =>
          `Converted ${result.errors.length} errors to ${diagnostics.length} diagnostics for ${document.uri}`,
      );

      // Add SymbolTable to manager if not already present
      const existingSymbols = await runWithSpan(
        'diagnostic.fullPath.lookupSymbolTable',
        () => this.symbolManager.findSymbolsInFile(document.uri),
        {
          'document.uri': document.uri,
          'document.version': document.version,
        },
        (symbols) => ({ 'diagnostic.symbol_count': symbols.length }),
      );
      if (existingSymbols.length === 0 && table) {
        await Effect.runPromise(
          this.symbolManager.addSymbolTable(
            table,
            document.uri,
            document.version,
            hasSyntaxErrors,
          ),
        );
        this.logger.debug(
          () =>
            `Added SymbolTable to manager for ${document.uri} during diagnostics`,
        );
      }

      // Cache diagnostics (SymbolTable is stored in ApexSymbolManager)
      parseCache.merge(document.uri, {
        diagnostics,
        documentVersion: document.version,
        documentLength: document.getText().length,
        parseTree: result.parseTree,
      });
      // Keep syntax diagnostics responsive, but do not turn a recovered parse
      // into a full semantic snapshot. Syntax errors block semantic
      // prerequisites for this diagnostic version; a clean replacement can
      // resume them on its next pull.
      if (hasSyntaxErrors) {
        parseCache.recordDiagnosticState(
          document.uri,
          {
            sourceVersion: document.version,
            completeness: 'partial',
            invalidationReason: 'prerequisite-blocked',
            outstandingPrerequisites: [
              'symbol-enrichment',
              'cross-file-resolution',
            ],
          },
          diagnostics,
        );
        return diagnostics;
      }

      parseCache.recordDiagnosticState(
        document.uri,
        {
          sourceVersion: document.version,
          completeness: 'parser',
          invalidationReason: 'prerequisite-pending',
          outstandingPrerequisites: ['symbol-enrichment'],
        },
        diagnostics,
      );

      // Preserve immediate parser diagnostics. Full semantic diagnostics are
      // produced after the background prerequisite triggers a refresh pull.
      if (
        options.queuePrerequisiteEnrichment !== false &&
        this.prerequisiteOrchestrationService
      ) {
        this.queuePrerequisiteEnrichment(params.textDocument.uri);
      }

      // Run semantic validation (skip when prerequisites incomplete to avoid false positives)
      // Wrap in try-catch to ensure syntax errors are still returned even if validators fail
      let validatorDiagnostics: Diagnostic[] = [];
      let deferredValidatorNames: string[] = [];

      // CRITICAL: Re-fetch symbol table AFTER prerequisites complete (including enrichment)
      // to ensure we have the enriched symbol table, not the original public-api one
      this.logger.debug(
        () =>
          `[DEBUG-FETCH] About to fetch symbol table for URI: ${document.uri}`,
      );
      const ownerTable = await runWithSpan(
        'diagnostic.fullPath.getSymbolTable',
        () => this.symbolManager.getSymbolTableForFile(document.uri),
        {
          'document.uri': document.uri,
          'document.version': document.version,
        },
      );

      // Same rule as the cached path: a registered table from another document
      // version is not evidence about this version. Keep the parser
      // diagnostics, mark semantic prerequisites pending, and let the refresh
      // that follows the matching commit re-pull. The parser table compiled
      // above is only a fallback when nothing is registered yet.
      if (
        ownerTable &&
        ownerTable.getMetadata().documentVersion !== document.version
      ) {
        parseCache.recordDiagnosticState(
          document.uri,
          {
            sourceVersion: document.version,
            completeness: 'partial',
            invalidationReason: 'prerequisite-pending',
            outstandingPrerequisites: ['symbol-table'],
          },
          diagnostics,
        );
        this.logger.debug(
          () =>
            `Skipping semantic validation for ${document.uri} (full path): ` +
            `registered table v${ownerTable.getMetadata().documentVersion} ` +
            `does not match document v${document.version}`,
        );
        return diagnostics;
      }

      const enrichedTable = ownerTable || table;

      // Let the per-validator prerequisite system (ValidatorRegistry.checkValidatorPrerequisites)
      // decide what runs. It already gates on symbol collection, references, and cross-file resolution.
      // Only skip when workspace is loading (no tables available) or no table at all.
      const skipSemanticValidationFullPath =
        isWorkspaceLoading() || !enrichedTable;

      if (skipSemanticValidationFullPath) {
        parseCache.recordDiagnosticState(
          document.uri,
          {
            sourceVersion: document.version,
            completeness: isWorkspaceLoading() ? 'blocked' : 'partial',
            invalidationReason: isWorkspaceLoading()
              ? 'prerequisite-blocked'
              : 'prerequisite-pending',
            outstandingPrerequisites: [
              isWorkspaceLoading() ? 'workspace-loading' : 'symbol-table',
            ],
          },
          diagnostics,
        );
        this.logger.debug(
          () =>
            `Skipping semantic validation for ${params.textDocument.uri} (full path): ` +
            `workspaceLoading=${isWorkspaceLoading()}, hasTable=${!!enrichedTable}, ` +
            `symbolCollectionLevel=${enrichedTable?.getDetailLevel() ?? 'none'}`,
        );
        return diagnostics;
      }

      if (enrichedTable) {
        try {
          const fullPathSettings =
            ApexSettingsManager.getInstance().getSettings();
          const fullPathAllowArtifactLoading =
            fullPathSettings.apex.findMissingArtifact.enabled ?? false;

          // Check enrichment level before validation
          const symbolCollectionLevel =
            await this.symbolManager.getDetailLevelForFile(document.uri);
          this.logger.debug(
            () =>
              `[VALIDATION-DEBUG] Running semantic validation for ${params.textDocument.uri}: ` +
              `syntaxErrors=${hasSyntaxErrors}, symbolCollectionLevel=${symbolCollectionLevel ?? 'unknown'}, ` +
              `symbolTableSize=${enrichedTable.getAllSymbols().length}`,
          );
          this.logger.debug(
            () => `Running semantic validation for: ${params.textDocument.uri}`,
          );

          // Extract version-specific validation setting
          const enableVersionSpecificValidation =
            fullPathSettings.apex.validation?.versionSpecificValidation
              ?.enabled ?? false;

          // Extract and parse API version (only if version-specific validation is enabled)
          // Only extract major version from settings (e.g., "65.0" -> 65, "20.8" -> 20)
          let apiVersion: number | undefined;
          if (
            enableVersionSpecificValidation &&
            fullPathSettings.apex.version
          ) {
            const versionParts = fullPathSettings.apex.version.split('.');
            if (versionParts.length > 0) {
              const major = Number(versionParts[0]);
              if (!isNaN(major)) {
                apiVersion = major;
              }
            }
          }

          // Try to get cached parse tree (may not be available for new compilation)
          const cachedParseTree = parseCache.getParseTree(
            document.uri,
            document.version,
          );

          // Build validation options
          const validationOptions: ValidationOptions = {
            tier: ValidationTier.THOROUGH, // Pull diagnostics = thorough
            allowArtifactLoading: fullPathAllowArtifactLoading,
            maxDepth: ARTIFACT_LOADING_LIMITS.maxDepth,
            maxArtifacts: ARTIFACT_LOADING_LIMITS.maxArtifacts,
            timeout: ARTIFACT_LOADING_LIMITS.timeout,
            progressToken: params.workDoneToken,
            symbolManager: this.symbolManager,
            loadArtifactCallback: fullPathAllowArtifactLoading
              ? this.createRejectNameOnlyArtifactCallback()
              : undefined,
            parseTree: cachedParseTree || undefined, // Provide cached parse tree if available
            sourceContent: document.getText(), // For VariableResolutionValidator, MethodResolutionValidator
            enableVersionSpecificValidation, // Add version validation flag
            apiVersion, // Add API version (only set if enabled)
          };

          deferredValidatorNames = await runWithSpan(
            'diagnostic.fullPath.coverage',
            () =>
              this.getDeferredValidatorNames(enrichedTable, validationOptions),
            {
              'document.uri': document.uri,
              'document.version': document.version,
              'diagnostic.symbol_count': enrichedTable.getAllSymbols().length,
            },
            (validators) => ({
              'diagnostic.deferred_validator_count': validators.length,
            }),
          );

          // Run validators (both IMMEDIATE and THOROUGH for pull diagnostics)
          const immediateResults = await runWithSpan(
            'diagnostic.fullPath.validate.immediate',
            () =>
              this.runSemanticValidators(
                ValidationTier.IMMEDIATE,
                enrichedTable,
                {
                  ...validationOptions,
                  tier: ValidationTier.IMMEDIATE,
                },
                options.runValidatorEffect,
              ),
            {
              'document.uri': document.uri,
              'document.version': document.version,
              'diagnostic.symbol_count': enrichedTable.getAllSymbols().length,
            },
            (diagnostics) => ({ 'diagnostic.item_count': diagnostics.length }),
          );

          const thoroughResults = await runWithSpan(
            'diagnostic.fullPath.validate.thorough',
            () =>
              this.runSemanticValidators(
                ValidationTier.THOROUGH,
                enrichedTable,
                validationOptions,
                options.runValidatorEffect,
              ),
            {
              'document.uri': document.uri,
              'document.version': document.version,
              'diagnostic.symbol_count': enrichedTable.getAllSymbols().length,
            },
            (diagnostics) => ({ 'diagnostic.item_count': diagnostics.length }),
          );

          this.logger.debug(
            () =>
              `Semantic validation produced ${immediateResults.length} immediate ` +
              `+ ${thoroughResults.length} thorough diagnostics`,
          );

          validatorDiagnostics = [...immediateResults, ...thoroughResults];
        } catch (error) {
          // Log error but continue - syntax errors should still be returned
          const errorMessage =
            error instanceof Error ? error.message : String(error);
          this.logger.error(
            () =>
              `Error running semantic validators for ${params.textDocument.uri}: ${errorMessage}`,
          );
          // Continue with empty validator diagnostics - syntax errors will still be returned
        }
      }

      // Combine all diagnostics (syntax errors + validator diagnostics)
      const allDiagnostics = [...diagnostics, ...validatorDiagnostics];

      if (deferredValidatorNames.length === 0) {
        await runWithSpan(
          'diagnostic.fullPath.cacheSemanticDiagnostics',
          () =>
            Promise.resolve(
              parseCache.recordSemanticDiagnostics(
                document.uri,
                document.version,
                options.semanticGraphRevision ??
                  this.symbolManager.getSymbolTableRevision?.(),
                allDiagnostics,
              ),
            ),
          {
            'document.uri': document.uri,
            'document.version': document.version,
            'diagnostic.item_count': allDiagnostics.length,
          },
        );
      } else {
        parseCache.recordDiagnosticState(
          document.uri,
          {
            sourceVersion: document.version,
            completeness: 'partial',
            invalidationReason: 'prerequisite-pending',
            outstandingPrerequisites: ['symbol-enrichment'],
            deferredValidatorNames,
          },
          diagnostics,
        );
      }

      this.logger.debug(
        () =>
          `Returning ${allDiagnostics.length} total diagnostics for: ${params.textDocument.uri}`,
      );
      return allDiagnostics;
    } catch (error) {
      const errorMessage =
        error instanceof Error ? error.message : String(error);
      this.logger.error(
        () =>
          `Error processing diagnostic request for ${params.textDocument.uri}: ${errorMessage}`,
      );
      return [];
    }
  }

  /**
   * Run semantic validators for a specific tier (Effect-based)
   * This is the new layered validation system using ValidatorRegistry
   */
  private runSemanticValidatorsEffect(
    tier: ValidationTier,
    symbolTable: SymbolTable,
    options: ValidationOptions,
  ): Effect.Effect<Diagnostic[], never, never> {
    const effect = Effect.gen(function* () {
      try {
        // Run validators for this tier
        const tierName =
          tier === ValidationTier.IMMEDIATE ? 'TIER 1' : 'TIER 2';
        const hasSymbolManager = !!options.symbolManager;
        yield* Effect.logDebug(
          `[VALIDATION-DEBUG] Starting validators for tier ${tier} (${tierName}) ` +
            `with ${hasSymbolManager ? 'symbolManager' : 'no symbolManager'} ` +
            `for ${hasSymbolManager ? 'enrichment' : 'no enrichment'}`,
        );
        const results = yield* runValidatorsForTier(
          tier,
          symbolTable,
          options,
        ).pipe(
          Effect.catch((error) =>
            Effect.gen(function* () {
              const errorMessage =
                error instanceof Error ? error.message : String(error);
              yield* Effect.logError(
                `Error running validators for tier ${tier}: ${errorMessage}`,
              );
              // Log stack trace for debugging
              if (error instanceof Error && error.stack) {
                yield* Effect.logError(`Stack: ${error.stack}`);
              }
              return []; // Return empty results on error
            }),
          ),
        );
        yield* Effect.logDebug(
          `Validators for tier ${tier} completed with ${results.length} results`,
        );

        // Convert ValidationResult[] to Diagnostic[]
        const diagnostics: Diagnostic[] = [];
        // Track seen diagnostics to deduplicate (same code + location + message)
        const seenDiagnostics = new Set<string>();

        for (const result of results) {
          // Add errors (handle both string[] and ValidationError[] formats)
          for (const error of result.errors) {
            const errorMessage =
              typeof error === 'string' ? error : error.message;
            const errorCode =
              typeof error === 'string'
                ? 'SEMANTIC_ERROR'
                : error.code || 'SEMANTIC_ERROR';
            const errorLocation =
              typeof error === 'string' ? undefined : error.location;

            // Convert SymbolLocation to LSP Range if available
            let range: { start: Position; end: Position };
            if (errorLocation?.identifierRange) {
              // Use identifierRange for precise positioning
              range = {
                start: transformParserToLspPosition({
                  line: errorLocation.identifierRange.startLine,
                  character: errorLocation.identifierRange.startColumn,
                }),
                end: transformParserToLspPosition({
                  line: errorLocation.identifierRange.endLine,
                  character: errorLocation.identifierRange.endColumn,
                }),
              };
            } else if (errorLocation?.symbolRange) {
              // Fallback to symbolRange
              range = {
                start: transformParserToLspPosition({
                  line: errorLocation.symbolRange.startLine,
                  character: errorLocation.symbolRange.startColumn,
                }),
                end: transformParserToLspPosition({
                  line: errorLocation.symbolRange.endLine,
                  character: errorLocation.symbolRange.endColumn,
                }),
              };
            } else {
              // No location available - default to line 0
              range = {
                start: { line: 0, character: 0 },
                end: { line: 0, character: 0 },
              };
            }

            // Create a unique key for deduplication: code + range + message
            const rangeStr = `${range.start.line}:${range.start.character}-${range.end.line}:${range.end.character}`;
            const diagnosticKey = `${errorCode}|${rangeStr}|${errorMessage}`;

            // Skip if we've already seen this exact diagnostic
            if (seenDiagnostics.has(diagnosticKey)) {
              continue;
            }

            seenDiagnostics.add(diagnosticKey);

            diagnostics.push({
              range,
              message: errorMessage,
              severity: DiagnosticSeverity.Error,
              code: errorCode,
              source: 'apex-semantic-validator',
            });
          }

          // Add warnings (handle both string[] and ValidationWarning[] formats)
          for (const warning of result.warnings) {
            const warningMessage =
              typeof warning === 'string' ? warning : warning.message;
            const warningCode =
              typeof warning === 'string'
                ? 'SEMANTIC_WARNING'
                : warning.code || 'SEMANTIC_WARNING';
            const warningLocation =
              typeof warning === 'string' ? undefined : warning.location;

            // Convert SymbolLocation to LSP Range if available
            let range: { start: Position; end: Position };
            if (warningLocation?.identifierRange) {
              // Use identifierRange for precise positioning
              range = {
                start: transformParserToLspPosition({
                  line: warningLocation.identifierRange.startLine,
                  character: warningLocation.identifierRange.startColumn,
                }),
                end: transformParserToLspPosition({
                  line: warningLocation.identifierRange.endLine,
                  character: warningLocation.identifierRange.endColumn,
                }),
              };
            } else if (warningLocation?.symbolRange) {
              // Fallback to symbolRange
              range = {
                start: transformParserToLspPosition({
                  line: warningLocation.symbolRange.startLine,
                  character: warningLocation.symbolRange.startColumn,
                }),
                end: transformParserToLspPosition({
                  line: warningLocation.symbolRange.endLine,
                  character: warningLocation.symbolRange.endColumn,
                }),
              };
            } else {
              // No location available - default to line 0
              range = {
                start: { line: 0, character: 0 },
                end: { line: 0, character: 0 },
              };
            }

            // Create a unique key for deduplication: code + range + message
            const rangeStr = `${range.start.line}:${range.start.character}-${range.end.line}:${range.end.character}`;
            const diagnosticKey = `${warningCode}|${rangeStr}|${warningMessage}`;

            // Skip if we've already seen this exact diagnostic
            if (seenDiagnostics.has(diagnosticKey)) {
              continue;
            }

            seenDiagnostics.add(diagnosticKey);

            diagnostics.push({
              range,
              message: warningMessage,
              severity: DiagnosticSeverity.Warning,
              code: warningCode,
              source: 'apex-semantic-validator',
            });
          }
        }

        yield* Effect.logDebug(
          `Tier ${tier} validation produced ${diagnostics.length} diagnostics`,
        );

        return diagnostics;
      } catch (error) {
        yield* Effect.logError(
          `Unexpected error in semantic validation: ${error}`,
        );
        return [];
      }
    });

    // Symbol manager is always required - use instance symbolManager
    // Create base layer with ISymbolManager, ValidatorRegistry, and Logger
    const baseLayer = Layer.mergeAll(
      Layer.succeed(ISymbolManagerTag, this.symbolManager),
      ValidatorRegistryLive,
      EffectLspLoggerLive,
    );
    // Provide base layer to ArtifactLoadingHelperLive (which requires ISymbolManager)
    // This explicitly resolves the ISymbolManager dependency
    const artifactHelperLayer = Layer.provide(
      ArtifactLoadingHelperLive,
      baseLayer,
    );
    // Merge base layer with artifact helper layer to get complete layer stack
    const fullLayer = Layer.mergeAll(baseLayer, artifactHelperLayer);
    return effect.pipe(Effect.provide(fullLayer)) as Effect.Effect<
      Diagnostic[],
      never,
      never
    >;
  }

  /**
   * Run semantic validators for a specific tier (async wrapper)
   */
  private async runSemanticValidators(
    tier: ValidationTier,
    symbolTable: SymbolTable,
    options: ValidationOptions,
    runValidatorEffect?: <A>(
      effect: Effect.Effect<A, never, never>,
    ) => Promise<A>,
  ): Promise<Diagnostic[]> {
    const validatorEffect = this.runSemanticValidatorsEffect(
      tier,
      symbolTable,
      options,
    );
    return runValidatorEffect
      ? await runValidatorEffect(validatorEffect)
      : await Effect.runPromise(validatorEffect);
  }

  /** Validators deferred from a response because their parser prerequisites are absent. */
  private async getDeferredValidatorNames(
    symbolTable: SymbolTable,
    options: ValidationOptions,
  ): Promise<string[]> {
    const [immediate, thorough] = await Promise.all([
      Effect.runPromise(
        getValidatorPrerequisiteCoverage(
          ValidationTier.IMMEDIATE,
          symbolTable,
          { ...options, tier: ValidationTier.IMMEDIATE },
        ).pipe(Effect.provide(ValidatorRegistryLive)),
      ),
      Effect.runPromise(
        getValidatorPrerequisiteCoverage(
          ValidationTier.THOROUGH,
          symbolTable,
          options,
        ).pipe(Effect.provide(ValidatorRegistryLive)),
      ),
    ]);
    return [
      ...immediate.deferredValidators,
      ...thorough.deferredValidators,
    ].map((validator) => validator.name);
  }

  /**
   * Reject validator requests that contain only inferred type names. Artifact
   * loading requires an exact parser reference and semantic provenance, which
   * the validator callback contract cannot currently carry.
   */
  private createRejectNameOnlyArtifactCallback(): (
    typeNames: string[],
  ) => Promise<string[]> {
    return async (typeNames: string[]): Promise<string[]> => {
      this.logger.debug(
        () =>
          `Skipping validator name-only artifact request for ${typeNames.length} types: ${typeNames.join(', ')}`,
      );
      return [];
    };
  }
}
