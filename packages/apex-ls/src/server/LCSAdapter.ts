/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import {
  Connection,
  InitializeParams,
  TextDocuments,
  DocumentSymbolParams,
  DocumentSymbol,
  SymbolInformation,
  DidChangeConfigurationNotification,
  DidChangeConfigurationParams,
  HoverParams,
  Hover,
  DefinitionParams,
  ImplementationParams,
  ReferenceParams,
  Location,
  RenameParams,
  PrepareRenameParams,
  WorkspaceEdit,
  Range,
  DocumentDiagnosticParams,
  DocumentDiagnosticReport,
  DocumentDiagnosticReportKind,
  FoldingRangeParams,
  CodeLensParams,
  CodeActionParams,
  CodeAction,
  Command,
  ClientCapabilities,
  Registration,
  ServerCapabilities,
  ExecuteCommandParams,
  CancellationToken,
  CompletionParams,
  SemanticTokensParams,
  SemanticTokens,
  type CompletionItem,
  type CompletionList,
  ResponseError,
} from 'vscode-languageserver/browser';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { HashMap } from 'data-structure-typed';

import {
  UniversalLoggerFactory,
  LoggerInterface,
  InitializeResult,
  LSPConfigurationManager,
  FindMissingArtifactParams,
  FindMissingArtifactResult,
  WorkspaceLoadCompleteParams,
  SendWorkspaceBatchParams,
  SendWorkspaceBatchResult,
  ProcessWorkspaceBatchesParams,
  ProcessWorkspaceBatchesResult,
  PingResponse,
  formattedError,
  getDocumentSelectorsFromSettings,
  ApexSettingsManager,
  runWithSpan,
  LSP_SPAN_NAMES,
  CommandPerformanceAggregator,
  collectStartupSnapshot,
  type WorkspaceLoadReason,
  type LspSpanAttributes,
  type GraphDataParams,
  type DocumentSemanticStateParams,
  APEX_DEBUGGER_COMMANDS,
  APEX_LANGUAGE_SERVER_COMMANDS,
  getEvictableUriScheme,
  getDebuggerCommandUri,
  negotiateSemanticTokensProvider,
} from '@salesforce/apex-lsp-shared';

import {
  dispatchProcessOnOpenDocument,
  dispatchProcessOnChangeDocument,
  dispatchProcessOnSaveDocument,
  dispatchProcessOnCloseDocument,
  dispatchProcessOnDeleteDocument,
  dispatchProcessOnRenameFiles,
  dispatchProcessOnCreateFiles,
  dispatchUriSchemeEvicted,
  ApexStorageManager,
  ApexStorage,
  dispatchProcessOnResolve,
  BackgroundProcessingInitializationService,
  initializeLSPQueueManager,
  LSPQueueManager,
  RequestCancelledError,
  dispatchProcessOnQueueState,
  dispatchProcessOnGraphData,
  onWorkspaceLoadComplete,
  onWorkspaceLoadFailed,
  ensureWorkspaceLoaded,
  isWorkspaceLoaded,
  isWorkspaceLoading,
  isWorkspaceIngestionPending,
  workspaceIncompleteReasons,
  awaitWorkspaceLoadSettled,
  type WorkspaceLoadTriggerOutcome,
  type WorkspaceLoadWaitOutcome,
  REFERENCES_WORKSPACE_LOAD_WAIT_MS,
  getDiagnosticRefreshService,
  decodeFindMissingArtifactResult,
  SEMANTIC_TOKEN_LEGEND,
  DocumentLifecycleState,
} from '@salesforce/apex-lsp-compliant-services';

import {
  handleWorkspaceBatchRequest,
  handleProcessWorkspaceBatchesRequest,
  setBatchIngestionDispatcher,
  setBatchSessionEpochResolver,
  setCrossFileEnrichmentDispatcher,
  setWorkspaceLoadSessionDispatcher,
  setDataOwnerCompileDispatcher,
  setIngestionCompleteCallback,
} from './WorkspaceBatchHandler';
import { createPrimaryAssistanceHandler } from './CoordinatorPrimaryAssistanceHandler';

import {
  ResourceLoader,
  ApexSymbolProcessingManager,
  startQueueStateNotificationTask,
  SchedulerMetrics,
  SchedulerInitializationService,
} from '@salesforce/apex-lsp-parser-ast';
import { Fiber, Effect } from 'effect';
import { context as otelContext } from '@opentelemetry/api';
import {
  extractTraceContext,
  injectTraceContextFromOtelSpan,
} from './traceContextInjection';

/**
 * Configuration for the LCS Adapter
 */
export interface LCSAdapterConfig {
  connection: Connection;
  logger?: LoggerInterface;
  getHeapUsedBytes?: () => Promise<number | null>;
  onExit?: () => void;
}

/**
 * Adapter layer between LSP clients (Node.js or Web Worker) and LSP-Compliant-Services.
 */
export class LCSAdapter {
  private readonly connection: Connection;
  private readonly logger: LoggerInterface;
  private readonly documents: TextDocuments<TextDocument>;
  private hasConfigurationCapability = false;
  private hasWorkspaceFolderCapability = false;
  private hoverHandlerRegistered = false;
  private resourceLoaderProxy?: import('./ResourceLoaderProxy').ResourceLoaderProxy;
  private workerDispatcher?: {
    queryGraphData(params: {
      type: 'all' | 'file' | 'type';
      fileUri?: string;
      symbolType?: string;
      includeMetadata?: boolean;
      includeDiagnostics?: boolean;
    }): Promise<unknown>;
    queryDebuggerMetadata(
      uri: string,
      kind: 'lineBreakpoints' | 'exceptionBreakpoints',
    ): Promise<unknown>;
    isAvailable(): boolean;
    getTopologyStatus?(): {
      enabled: boolean;
      dataOwner: { active: boolean };
      requestPool: { size: number; active: boolean };
      resourceLoader: { active: boolean } | null;
      compilation: { active: boolean; poolSize: number };
      dispatchedCount: number;
      coordinatorOnlyTypes: readonly string[];
    };
  };
  private workerPlatformWebUrl: string | undefined;
  private clientCapabilities?: ClientCapabilities;
  private readonly dynamicNavigationRegistrations = new Map<
    string,
    Registration
  >();
  private dynamicNavigationRegistrationReady = false;
  private dynamicNavigationReconciliation = Promise.resolve();
  private queueStateNotificationFiber?: Fiber.Fiber<void, never>;
  private readonly aggregator = new CommandPerformanceAggregator();
  private readonly getHeapUsedBytes?: () => Promise<number | null>;
  private sessionId = '';
  private workspaceRootUri = '';
  private clientExtensionVersion = '';
  private clientVscodeVersion = '';
  private clientWorkspaceFileCount = 0;
  private clientApexFileCount = 0;
  private readonly inFlightDocumentSymbolByUri = new HashMap<
    string,
    Promise<DocumentSymbol[] | SymbolInformation[] | null>
  >();
  private readonly inFlightDiagnosticsByUri = new HashMap<
    string,
    Promise<DocumentDiagnosticReport>
  >();
  private readonly inFlightCodeLensByUri = new HashMap<string, Promise<any>>();

  private readonly onExit: () => void;

  private constructor(config: LCSAdapterConfig) {
    this.connection = config.connection;
    this.logger = config.logger ?? this.createDefaultLogger();
    this.documents = new TextDocuments(TextDocument);
    this.getHeapUsedBytes = config.getHeapUsedBytes;
    this.onExit = config.onExit ?? (() => process.exit(0));

    // Log environment info for debugging
    // Note: Actual mode detection happens via initializationOptions in handleInitialize
    this.logEnvironmentInfo();

    this.setupEventHandlers();
    this.setupUtilityHandlers();
  }

  /**
   * Create and initialize a new LCS adapter instance.
   */
  static async create(config: LCSAdapterConfig): Promise<LCSAdapter> {
    const adapter = new LCSAdapter(config);
    await adapter.initialize();
    return adapter;
  }

  /**
   * Internal initialization (register handlers, prepare services)
   */
  private async initialize(): Promise<void> {
    this.logger.debug('🚀 LCS Adapter initializing...');

    try {
      const storageManager = ApexStorageManager.getInstance({
        storageFactory: () => ApexStorage.getInstance(),
        autoPersistIntervalMs: 30000,
      });
      await storageManager.initialize();
      this.logger.debug('✅ ApexStorageManager initialized successfully');
    } catch (error) {
      this.logger.error(
        `❌ Failed to initialize ApexStorageManager: ${formattedError(error)}`,
      );
    }

    // Initialize scheduler early, before document handlers are registered
    // This ensures scheduler is ready when didOpen events arrive
    try {
      this.logger.debug('🔧 Initializing priority scheduler...');
      const schedulerService = SchedulerInitializationService.getInstance();
      await schedulerService.ensureInitialized();
      this.logger.debug('✅ Priority scheduler initialized successfully');
    } catch (error) {
      this.logger.error(
        `❌ Failed to initialize scheduler: ${formattedError(error)}`,
      );
      // Don't throw - allow server to continue, scheduler will retry on first use
    }

    this.setupDocumentHandlers();

    // Document listener — safe now
    this.logger.debug(
      'TextDocuments manager listening for notifications on connection',
    );
    this.documents.listen(this.connection);

    this.logger.debug(
      '✅ LCS Adapter setup complete (awaiting client initialize...)',
    );
  }

  private createDefaultLogger(): LoggerInterface {
    const factory = UniversalLoggerFactory.getInstance();
    return factory.createLogger(this.connection);
  }

  /**
   * Initialize the ResourceLoader singleton with the standard library.
   *
   * ResourceLoader handles all artifact loading internally:
   * - Protobuf cache for fast symbol loading (hover, completion, etc.)
   * - ZIP buffer for source file content (goto definition viewing)
   * - Lazy loading: classes are loaded on-demand from protobuf cache
   */
  private async initializeResourceLoader(): Promise<void> {
    try {
      this.logger.debug('📦 Initializing ResourceLoader singleton...');

      const resourceLoader = ResourceLoader.getInstance();

      // Initialize will load both protobuf cache and ZIP buffer
      await resourceLoader.initialize();

      // Inject the initialized ResourceLoader into ApexSymbolManager so
      // stdlib lookups (findNamespaceForClass, isStandardApexClass,
      // isStandardLibraryType) see real data instead of the default no-op
      // provider. Without this, a ResourceLoaderNoOpInstance is captured
      // whenever the ApexSymbolProcessingManager singleton is created from
      // any call site that doesn't pass a provider — and every current call
      // site passes no argument.
      ApexSymbolProcessingManager.getInstance()
        .getSymbolManager()
        .setStdlibProvider({
          isStdApexNamespace: (namespace) =>
            resourceLoader.isStdApexNamespace(namespace),
          hasClass: (classPath) => resourceLoader.hasClass(classPath),
          findNamespaceForClass: (className) =>
            resourceLoader.findNamespaceForClass(className),
          getStandardNamespaces: () => {
            const result = new Map<string, string[]>();
            for (const [k, v] of resourceLoader.getStandardNamespaces()) {
              result.set(
                k,
                v.map((cis) => cis.value),
              );
            }
            return result;
          },
          resolveClassFqn: (className) =>
            Promise.resolve(resourceLoader.resolveStandardClassFqn(className)),
          getSymbolTable: (classPath) =>
            resourceLoader.getSymbolTable(classPath),
          getFile: (path) => resourceLoader.getFile(path),
        });

      this.logger.debug('✅ ResourceLoader initialization complete');
    } catch (error) {
      this.handleResourceLoaderError(error);
    }
  }

  /**
   * Handle ResourceLoader initialization errors
   */
  private handleResourceLoaderError(error: unknown): void {
    const errorMsg = error instanceof Error ? error.message : String(error);
    this.logger.warn(
      `⚠️ Could not initialize ResourceLoader (will load on-demand instead): ${errorMsg}`,
    );
    this.logger.debug(
      `Stack trace: ${error instanceof Error ? error.stack : 'N/A'}`,
    );
  }

  /**
   * Pre-populate symbol graph with configured namespaces.
   * Transfers pre-compiled stdlib classes from protobuf cache to symbol graph.
   * This eliminates first-file compilation penalty for files using these namespaces.
   * Special handling: "*" loads all available namespaces.
   */
  private async prePopulateSymbolGraph(): Promise<void> {
    try {
      const settings = ApexSettingsManager.getInstance().getSettings();
      const symbolGraphSettings = settings.apex.symbolGraph;

      // Check if feature is enabled
      if (!symbolGraphSettings?.enabled) {
        this.logger.debug('Symbol graph pre-population disabled');
        return;
      }

      let namespacesToLoad = symbolGraphSettings.preloadNamespaces || [];
      if (namespacesToLoad.length === 0) {
        this.logger.debug('No namespaces configured for pre-population');
        return;
      }

      const resourceLoader = ResourceLoader.getInstance();
      const symbolManager =
        ApexSymbolProcessingManager.getInstance().getSymbolManager();
      const availableNamespaces = resourceLoader.getStandardNamespaces();

      // Handle special case: "*" means load all available namespaces
      if (namespacesToLoad.includes('*')) {
        // Use dependency order instead of foundation-first heuristic
        namespacesToLoad = resourceLoader.getNamespaceDependencyOrder();
        const first10 = namespacesToLoad.slice(0, 10).join(', ');
        const total = namespacesToLoad.length;
        this.logger.debug(
          `Pre-populating ALL namespaces (dependency-ordered): ${first10}... (${total} total)`,
        );
      } else {
        this.logger.debug(
          `Pre-populating symbol graph with namespaces: ${namespacesToLoad.join(', ')}`,
        );
      }

      const startTime = performance.now();
      let totalClasses = 0;
      let loadedClasses = 0;

      for (const namespace of namespacesToLoad) {
        const classFiles = availableNamespaces.get(namespace);

        if (!classFiles) {
          this.logger.warn(
            `Namespace '${namespace}' not found in stdlib. ` +
              `Available: ${[...availableNamespaces.keys()].join(', ')}`,
          );
          continue;
        }

        this.logger.debug(
          `Loading ${classFiles.length} classes from ${namespace} namespace`,
        );
        totalClasses += classFiles.length;

        for (const classFile of classFiles) {
          try {
            // Extract class name (remove .cls extension)
            const className = classFile.value.replace(/\.cls$/i, '');
            const fqn = `${namespace}.${className}`;

            // Resolve and populate symbol graph
            await symbolManager.resolveStandardApexClass(fqn);
            loadedClasses++;
          } catch (error) {
            this.logger.debug(
              `Failed to pre-populate ${namespace}.${classFile.value}: ${formattedError(error)}`,
            );
          }
        }
      }

      const duration = performance.now() - startTime;
      this.logger.debug(
        `✅ Symbol graph pre-populated: ${loadedClasses}/${totalClasses} classes ` +
          `from ${namespacesToLoad.length} namespaces in ${duration.toFixed(2)}ms`,
      );
    } catch (error) {
      this.logger.error(
        () => `Symbol graph pre-population failed: ${formattedError(error)}`,
      );
    }
  }

  /**
   * Basic event handlers (initialize, initialized, config changes)
   */
  private setupEventHandlers(): void {
    this.connection.onInitialize(this.handleInitialize.bind(this));
    this.connection.onInitialized(this.handleInitialized.bind(this));
    this.connection.onDidChangeConfiguration(
      this.handleConfigurationChange.bind(this),
    );
  }

  /**
   * Utility handlers (shutdown, exit)
   * These are registered early for proper lifecycle management
   */
  private setupUtilityHandlers(): void {
    this.connection.onRequest('shutdown', async (): Promise<null> => {
      this.logger.debug(() => 'Shutdown request received');
      if (this.queueStateNotificationFiber) {
        Effect.runFork(Fiber.interrupt(this.queueStateNotificationFiber));
        this.queueStateNotificationFiber = undefined;
      }
      try {
        const heapUsedBytes = this.getHeapUsedBytes
          ? await this.getHeapUsedBytes()
          : null;
        const event = this.aggregator.flush(
          this.sessionId,
          '', // extensionVersion filled by client-side enricher
          heapUsedBytes,
        );
        this.connection.telemetry.logEvent(event);
      } catch (e) {
        this.logger.debug(() => `Failed to flush telemetry: ${e}`);
      }
      return null;
    });

    this.connection.onNotification('exit', (): void => {
      this.logger.debug(() => 'Exit notification received');
      this.onExit();
    });

    this.logger.debug('✅ Utility handlers (shutdown, exit) registered');
  }

  /**
   * Document lifecycle handlers
   */
  private setupDocumentHandlers(): void {
    this.documents.onDidOpen((open) => {
      getDiagnosticRefreshService().markDocumentOpen(open.document.uri);
      // Fire-and-forget: LSP notification, no response expected
      // Diagnostics will be published asynchronously via the batcher
      this.logger.debug(
        () =>
          `Processing textDocument/didOpen for: ${open.document.uri} ` +
          `(version: ${open.document.version}, language: ${open.document.languageId})`,
      );
      // Wrap dispatch in span - dispatchProcessOnOpenDocument now returns a promise
      this.publishDocumentSemanticState({
        uri: open.document.uri,
        documentVersion: open.document.version,
        lifecycleStage: 'compiling',
        detailLevel: 'public-api',
        currentness: 'current',
        unresolvedPrerequisites: [],
      });
      runWithSpan(
        LSP_SPAN_NAMES.DOCUMENT_OPEN,
        () => dispatchProcessOnOpenDocument(open),
        {
          'document.uri': open.document.uri,
          'document.version': open.document.version,
          'document.session_epoch':
            DocumentLifecycleState.getInstance().currentSessionEpoch(
              open.document.uri,
            ),
          'document.lifecycle_event': 'didOpen',
        },
      ).catch(() => {
        // Fire-and-forget: swallow errors to avoid unhandled rejection
      });
    });

    this.documents.onDidChangeContent((change) => {
      // Fire-and-forget: LSP notification, no response expected
      this.logger.debug(() => `Document changed: ${change.document.uri}`);
      // Wrap dispatch in span - dispatchProcessOnChangeDocument now returns a promise
      this.publishDocumentSemanticState({
        uri: change.document.uri,
        documentVersion: change.document.version,
        lifecycleStage: 'compiling',
        detailLevel: 'public-api',
        currentness: 'current',
        unresolvedPrerequisites: [],
      });
      runWithSpan(
        LSP_SPAN_NAMES.DOCUMENT_CHANGE,
        () => dispatchProcessOnChangeDocument(change),
        {
          'document.uri': change.document.uri,
          'document.version': change.document.version,
          'document.session_epoch':
            DocumentLifecycleState.getInstance().currentSessionEpoch(
              change.document.uri,
            ),
          'document.lifecycle_event': 'didChange',
        },
      ).catch(() => {
        // Fire-and-forget: swallow errors to avoid unhandled rejection
      });
    });

    this.documents.onDidSave((save) => {
      runWithSpan(
        LSP_SPAN_NAMES.DOCUMENT_SAVE,
        () => dispatchProcessOnSaveDocument(save),
        {
          'document.uri': save.document.uri,
          'document.version': save.document.version,
          'document.session_epoch':
            DocumentLifecycleState.getInstance().currentSessionEpoch(
              save.document.uri,
            ),
          'document.lifecycle_event': 'didSave',
        },
      ).catch(() => {
        // Fire-and-forget: swallow errors to avoid unhandled rejection
      });
    });

    this.documents.onDidClose((close) => {
      getDiagnosticRefreshService().markDocumentClosed(close.document.uri);
      // Fire-and-forget: LSP notification, no response expected
      runWithSpan(
        LSP_SPAN_NAMES.DOCUMENT_CLOSE,
        () => dispatchProcessOnCloseDocument(close),
        {
          'document.uri': close.document.uri,
          'document.version': close.document.version,
          'document.session_epoch':
            DocumentLifecycleState.getInstance().currentSessionEpoch(
              close.document.uri,
            ),
          'document.lifecycle_event': 'didClose',
        },
      ).catch(() => {
        // Fire-and-forget: swallow errors to avoid unhandled rejection
      });
    });
  }

  private publishDocumentSemanticState(
    params: DocumentSemanticStateParams,
  ): void {
    const configuration = LSPConfigurationManager.getInstance();
    if (
      configuration.shouldSuppressDefaultAllow('documentSemanticStateProvider')
    ) {
      return;
    }
    this.connection.sendNotification('apex/documentSemanticState', params);
  }

  private async runWithSpanAndRecord<T>(
    spanName: string,
    fn: () => Promise<T>,
    attributes?: LspSpanAttributes,
    resultAttributes?: (result: T) => LspSpanAttributes,
  ): Promise<T> {
    const start = performance.now();
    let success = true;
    // A cancelled request never ran to completion (e.g. the editor superseded
    // it on the next cursor move), so it's neither a success nor a failure.
    // Recording it would either inflate the failure rate or, if counted as a
    // success, pollute the duration percentiles with a truncated measurement —
    // so we skip the metric entirely for cancellation.
    let cancelled = false;
    try {
      return await runWithSpan(spanName, fn, attributes, resultAttributes);
    } catch (e) {
      if (e instanceof RequestCancelledError) {
        cancelled = true;
      } else {
        success = false;
      }
      throw e;
    } finally {
      if (!cancelled) {
        const durationMs = performance.now() - start;
        this.aggregator.record(spanName, durationMs, success);
      }
    }
  }

  /** Budget for the cold-load wait; a field so tests can shorten it. */
  private referencesWorkspaceLoadWaitMs = REFERENCES_WORKSPACE_LOAD_WAIT_MS;

  private async handleLspRequest<
    P extends { textDocument: { uri: string } },
    R,
  >(
    spanName: string,
    lspMethod: string,
    params: P,
    submit: (params: P) => Promise<any>,
    fallback: R,
    extraAttrs?: Record<string, string>,
  ): Promise<R> {
    try {
      return await this.runWithSpanAndRecord(spanName, () => submit(params), {
        'lsp.method': lspMethod,
        'document.uri': params.textDocument.uri,
        ...extraAttrs,
      });
    } catch (error) {
      // A cancelled request is expected (e.g. the editor superseded it); return
      // the fallback quietly instead of logging it as a processing error.
      if (error instanceof RequestCancelledError) {
        this.logger.debug(() => `${lspMethod} cancelled`);
        return fallback;
      }
      this.logger.error(
        () => `Error processing ${lspMethod}: ${formattedError(error)}`,
      );
      return fallback;
    }
  }

  /**
   * Trigger a full workspace load if it is not already loaded or loading.
   *
   * Go-to-implementation must enumerate every implementor across the
   * workspace, so the dataOwner graph must hold all workspace classes (incl.
   * never-opened ones) before the search asks it for inbound implementor
   * tables. The search itself runs on the request pool and cannot reach the LSP
   * connection, so the trigger is hoisted here to the coordinator, which owns
   * the connection.
   *
   * Fire-and-forget: the load proceeds in the background. The first cold-start
   * request may return partial/empty results; once the load completes a repeat
   * request resolves against the full graph.
   */
  private async triggerWorkspaceLoadIfNeeded(
    reason?: WorkspaceLoadReason,
  ): Promise<WorkspaceLoadTriggerOutcome> {
    if (isWorkspaceLoaded()) return 'already-loaded';
    if (isWorkspaceLoading()) return 'in-flight';
    try {
      return await Effect.runPromise(
        ensureWorkspaceLoaded(this.connection, this.logger, undefined, reason),
      );
    } catch (error) {
      this.logger.debug(
        () =>
          `Workspace load trigger failed (non-fatal): ${formattedError(error)}`,
      );
      return 'send-failed';
    }
  }

  /**
   * Wait (bounded, cancellable) for an in-flight workspace load before a
   * workspace-wide read. A timeout or cancellation is non-fatal: the request
   * proceeds and the data owner reports whatever it could not cover as
   * incomplete.
   */
  private async awaitReferencesWorkspaceLoad(
    token: CancellationToken,
  ): Promise<WorkspaceLoadWaitOutcome | 'cancelled'> {
    const controller = new AbortController();
    const sub = token.onCancellationRequested(() => controller.abort());
    try {
      const outcome = await Effect.runPromise(
        awaitWorkspaceLoadSettled(this.referencesWorkspaceLoadWaitMs),
        { signal: controller.signal },
      );
      if (outcome === 'timeout') {
        this.logger.debug(
          () =>
            'Workspace load still running after references wait budget; ' +
            'returning partial result',
        );
      }
      return outcome;
    } catch {
      // Cancelled: the queued request observes the same token.
      return 'cancelled';
    } finally {
      sub.dispose();
    }
  }

  /**
   * Read graph data from the graph that owns workspace symbols. With worker
   * topology enabled that is the data-owner worker; the coordinator-local
   * symbol manager is intentionally empty. Retain the local processor only for
   * the non-worker path; a data-owner query failure must remain visible rather
   * than being disguised as a successful empty coordinator graph.
   */
  private async processGraphData(params: GraphDataParams): Promise<unknown> {
    if (this.workerDispatcher?.isAvailable()) {
      return this.workerDispatcher.queryGraphData(params);
    }
    return dispatchProcessOnGraphData(params);
  }

  private async processDebuggerCommand(
    params: ExecuteCommandParams,
  ): Promise<unknown> {
    const uri = getDebuggerCommandUri(params.arguments);
    const kind =
      params.command === APEX_DEBUGGER_COMMANDS.lineBreakpoints
        ? 'lineBreakpoints'
        : 'exceptionBreakpoints';
    if (this.workerDispatcher?.isAvailable()) {
      return this.workerDispatcher.queryDebuggerMetadata(uri, kind);
    }
    const document = this.documents.get(uri);
    if (!document) {
      throw new Error(`No document state is available for ${uri}`);
    }
    const { getLineBreakpointInfo, getExceptionBreakpointInfo } =
      await import('@salesforce/apex-lsp-compliant-services');
    const symbolManager =
      ApexSymbolProcessingManager.getInstance().getSymbolManager();
    if (kind === 'lineBreakpoints') {
      return getLineBreakpointInfo(symbolManager, uri, document.getText());
    }
    const namespaces = new Map<string, string[]>();
    for (const [
      namespace,
      classes,
    ] of ResourceLoader.getInstance().getStandardNamespaces()) {
      namespaces.set(
        namespace,
        classes.map((className) => className.value),
      );
    }
    return getExceptionBreakpointInfo(symbolManager, uri, namespaces);
  }

  /**
   * LSP protocol handlers (hover, diagnostics, etc.)
   */
  private setupProtocolHandlers(
    semanticTokenLegend: {
      readonly tokenTypes: readonly string[];
      readonly tokenModifiers: readonly string[];
    } = SEMANTIC_TOKEN_LEGEND,
  ): void {
    const capabilities =
      LSPConfigurationManager.getInstance().getCapabilities();

    // Only register document symbol handler if the capability is enabled
    if (capabilities.documentSymbolProvider) {
      this.connection.onDocumentSymbol(async (params: DocumentSymbolParams) => {
        const uri = params.textDocument.uri;
        const existing = this.inFlightDocumentSymbolByUri.get(uri);
        if (existing) {
          return await existing;
        }
        this.logger.debug(() => `🔍 Document symbol request for URI: ${uri}`);
        const processingPromise = (async () => {
          try {
            const result = await this.runWithSpanAndRecord(
              LSP_SPAN_NAMES.DOCUMENT_SYMBOL,
              () =>
                LSPQueueManager.getInstance().submitDocumentSymbolRequest(
                  params,
                ),
              {
                'lsp.method': 'textDocument/documentSymbol',
                'document.uri': uri,
              },
            );
            return result;
          } catch (error) {
            this.logger.error(
              () =>
                `Error processing document symbols: ${formattedError(error)}`,
            );
            return [];
          }
        })();
        this.inFlightDocumentSymbolByUri.set(uri, processingPromise);
        try {
          return await processingPromise;
        } finally {
          this.inFlightDocumentSymbolByUri.delete(uri);
        }
      });
      this.logger.debug('✅ Document symbol handler registered');
    } else {
      this.logger.debug(
        '⚠️ Document symbol handler not registered (capability disabled)',
      );
    }

    if (capabilities.semanticTokensProvider) {
      this.connection.languages.semanticTokens.on(
        async (params: SemanticTokensParams): Promise<SemanticTokens> =>
          this.handleLspRequest(
            LSP_SPAN_NAMES.TEXT_DOCUMENT_SEMANTIC_TOKENS_FULL,
            'textDocument/semanticTokens/full',
            params,
            (p) =>
              LSPQueueManager.getInstance().submitSemanticTokensRequest({
                ...p,
                semanticTokenLegend,
              }),
            { data: [] },
            {
              'semanticTokens.types':
                SEMANTIC_TOKEN_LEGEND.tokenTypes.join(','),
            },
          ),
      );
      this.logger.debug('✅ Semantic tokens handler registered');
    } else {
      this.logger.debug(
        '⚠️ Semantic tokens handler not registered (capability disabled)',
      );
    }

    // Keep navigation handlers installed for the lifetime of the server. Their
    // client-facing registrations can be enabled or disabled dynamically when
    // the effective capabilities change at runtime.
    this.connection.onDefinition(
      async (params: DefinitionParams): Promise<Location[] | null> => {
        if (
          !LSPConfigurationManager.getInstance().getCapabilities()
            .definitionProvider
        ) {
          return null;
        }
        return this.handleLspRequest(
          LSP_SPAN_NAMES.DEFINITION,
          'textDocument/definition',
          params,
          (p) => LSPQueueManager.getInstance().submitDefinitionRequest(p),
          null,
          {
            'document.position': `${params.position.line}:${params.position.character}`,
          },
        );
      },
    );
    this.logger.debug('✅ Definition handler registered');

    this.connection.onImplementation(
      async (
        params: ImplementationParams,
        token: CancellationToken,
      ): Promise<Location[] | null> => {
        if (
          !LSPConfigurationManager.getInstance().getCapabilities()
            .implementationProvider
        ) {
          return null;
        }
        // Implementation needs the full workspace graph to find every
        // implementor; trigger a load here (coordinator) since the search
        // runs on the request pool with no LSP connection. This guarantees
        // the dataOwner graph is (being) populated with all workspace classes
        // before the search asks the dataOwner for inbound implementor tables.
        // The load is fire-and-forget (the workspace can be large; we must not
        // block the IDE), so the FIRST cold invocation returns before the
        // graph is populated and the client renders "No implementations
        // found". Passing the 'implementation' reason makes the client show an
        // action-tailored busy status ("Searching workspace for
        // implementations…") so the user understands work is in progress; a
        // repeat invocation after the load completes returns the implementors.
        await this.triggerWorkspaceLoadIfNeeded('implementation');
        return this.handleLspRequest(
          LSP_SPAN_NAMES.IMPLEMENTATION,
          'textDocument/implementation',
          params,
          (p) =>
            LSPQueueManager.getInstance().submitImplementationRequest(p, token),
          null,
          {
            'document.position': `${params.position.line}:${params.position.character}`,
          },
        );
      },
    );
    this.logger.debug('✅ Implementation handler registered');

    if (capabilities.referencesProvider) {
      this.connection.onReferences(
        async (
          params: ReferenceParams,
          token: CancellationToken,
        ): Promise<Location[] | null> => {
          // References are read from the data owner's symbol tables, which hold
          // every workspace class only once the workspace is loaded. Trigger a
          // load here (coordinator owns the connection), then wait, bounded,
          // for it to finish so the first cold request returns the full result.
          // The coordinator marks the load in flight synchronously in the
          // trigger, so this cannot race the data owner's session start. If
          // the budget elapses the request proceeds and the result is partial.
          // Only wait when a completion can still arrive: a suppressed or
          // failed trigger never sets a load in flight. A load the client has
          // reported complete may still be ingesting on the server, so wait
          // for that too.
          const trigger = await this.triggerWorkspaceLoadIfNeeded('references');
          const wait =
            trigger === 'requested' ||
            trigger === 'in-flight' ||
            isWorkspaceIngestionPending()
              ? await this.awaitReferencesWorkspaceLoad(token)
              : 'not-needed';
          // Snapshot after the wait, before queueing: the data owner cannot
          // see coordinator-side load state or how the wait ended, so it
          // rides the request and the pool classifies the result with it.
          const reasons = workspaceIncompleteReasons(wait);
          return this.handleLspRequest(
            LSP_SPAN_NAMES.REFERENCES,
            'textDocument/references',
            params,
            (p) =>
              LSPQueueManager.getInstance().submitReferencesRequest(
                { ...p, workspaceIncompleteReasons: reasons },
                token,
              ),
            null,
            {
              'document.position': `${params.position.line}:${params.position.character}`,
              'references.workspace_load_trigger': trigger,
              'references.workspace_load_wait': wait,
              'references.workspace_incomplete_reasons':
                reasons.join(',') || 'none',
            },
          );
        },
      );
      this.logger.debug('✅ References handler registered');
    } else {
      this.logger.debug(
        '⚠️ References handler not registered (capability disabled)',
      );
    }

    if (capabilities.renameProvider) {
      this.connection.onRenameRequest(
        async (
          params: RenameParams,
          token: CancellationToken,
        ): Promise<WorkspaceEdit | null> => {
          // W-23631080: the worker can return a RenameErrorResult shape when the
          // newName is invalid (reserved word, bad chars, etc.). Check for that
          // error shape and convert it to a ResponseError so the client sees the
          // validation failure, rather than masking it as "nothing to rename".
          const result = await this.handleLspRequest(
            LSP_SPAN_NAMES.RENAME,
            'textDocument/rename',
            params,
            (p) => LSPQueueManager.getInstance().submitRenameRequest(p, token),
            null,
            {
              'document.position': `${params.position.line}:${params.position.character}`,
            },
          );

          // If the result carries an error shape (validation failure), throw a
          // ResponseError so the client receives the validation message.
          if (result && typeof result === 'object' && 'error' in result) {
            const errShape = result as {
              error?: { code?: number; message?: string };
            };
            if (
              errShape.error &&
              typeof errShape.error.code === 'number' &&
              typeof errShape.error.message === 'string'
            ) {
              throw new ResponseError(
                errShape.error.code,
                errShape.error.message,
              );
            }
          }

          return result;
        },
      );
      this.logger.debug('✅ Rename handler registered');

      // W-23631080: prepareRename handler. Only registered when renameProvider is
      // enabled and prepareProvider is true. Returns the identifier range +
      // placeholder of the renamable symbol under the cursor, or null when the
      // cursor doesn't land on a renamable symbol.
      if (
        typeof capabilities.renameProvider === 'object' &&
        capabilities.renameProvider.prepareProvider
      ) {
        this.connection.onPrepareRename(
          async (
            params: PrepareRenameParams,
            token: CancellationToken,
          ): Promise<
            | Range
            | { range: Range; placeholder: string }
            | { defaultBehavior: boolean }
            | null
          > =>
            this.handleLspRequest(
              LSP_SPAN_NAMES.RENAME, // Reuse RENAME span name (prepareRename is a rename-family request)
              'textDocument/prepareRename',
              params,
              (p) =>
                LSPQueueManager.getInstance().submitPrepareRenameRequest(
                  p,
                  token,
                ),
              null,
              {
                'document.position': `${params.position.line}:${params.position.character}`,
              },
            ),
        );
        this.logger.debug('✅ prepareRename handler registered');
      } else {
        this.logger.debug(
          '⚠️ prepareRename handler not registered (prepareProvider not enabled)',
        );
      }
    } else {
      this.logger.debug(
        '⚠️ Rename handler not registered (capability disabled)',
      );
    }

    if (capabilities.codeActionProvider) {
      this.connection.onCodeAction(
        async (
          params: CodeActionParams,
          token: CancellationToken,
        ): Promise<(Command | CodeAction)[] | null> =>
          this.handleLspRequest(
            LSP_SPAN_NAMES.CODE_ACTION,
            'textDocument/codeAction',
            params,
            (p) =>
              LSPQueueManager.getInstance().submitCodeActionRequest(p, token),
            null,
            {
              'document.range':
                `${params.range.start.line}:${params.range.start.character}` +
                `-${params.range.end.line}:${params.range.end.character}`,
            },
          ),
      );
      this.logger.debug('✅ Code action handler registered');
    } else {
      this.logger.debug(
        '⚠️ Code action handler not registered (capability disabled)',
      );
    }

    if (capabilities.completionProvider) {
      this.connection.onCompletion(
        async (
          params: CompletionParams,
        ): Promise<CompletionList | CompletionItem[] | null> =>
          this.handleLspRequest(
            LSP_SPAN_NAMES.COMPLETION,
            'textDocument/completion',
            params,
            (p) => LSPQueueManager.getInstance().submitCompletionRequest(p),
            { items: [], isIncomplete: true },
            {
              'document.position': `${params.position.line}:${params.position.character}`,
            },
          ),
      );
      this.logger.debug('✅ Completion handler registered');
    } else {
      this.logger.debug(
        '⚠️ Completion handler not registered (capability disabled)',
      );
    }

    // Note: onHover will be registered after client configuration is received
    // to ensure server mode is properly set before enabling hover support

    // Only register diagnostics handler if the capability is enabled
    if (capabilities.diagnosticProvider) {
      this.connection.languages.diagnostics.on(
        async (
          params: DocumentDiagnosticParams,
        ): Promise<DocumentDiagnosticReport> => {
          const uri = params.textDocument.uri;
          getDiagnosticRefreshService().markDiagnosticRequested(uri);
          const existing = this.inFlightDiagnosticsByUri.get(uri);
          if (existing) {
            return await this.runWithSpanAndRecord(
              LSP_SPAN_NAMES.DIAGNOSTICS,
              () => existing,
              {
                'lsp.method': 'textDocument/diagnostic',
                'document.uri': uri,
                'diagnostic.in_flight': 'joined',
              },
              (report) => ({
                'diagnostic.report_kind': report.kind,
                'diagnostic.item_count':
                  report.kind === DocumentDiagnosticReportKind.Full
                    ? report.items.length
                    : undefined,
              }),
            );
          }
          const processingPromise =
            (async (): Promise<DocumentDiagnosticReport> => {
              let progressReporter:
                | Awaited<
                    ReturnType<Connection['window']['createWorkDoneProgress']>
                  >
                | undefined;
              try {
                try {
                  progressReporter =
                    await this.connection.window.createWorkDoneProgress();
                  progressReporter.begin('Computing Apex Diagnostics');
                } catch {
                  // Progress is optional; continue even if unsupported.
                }
                const diagnostics = await this.runWithSpanAndRecord(
                  LSP_SPAN_NAMES.DIAGNOSTICS,
                  () =>
                    LSPQueueManager.getInstance().submitDiagnosticsRequest(
                      params,
                    ),
                  {
                    'lsp.method': 'textDocument/diagnostic',
                    'document.uri': uri,
                    'diagnostic.in_flight': 'started',
                  },
                  (diagnostics) => ({
                    'diagnostic.item_count': diagnostics.length,
                  }),
                );
                return {
                  kind: DocumentDiagnosticReportKind.Full,
                  items: diagnostics,
                };
              } catch (error) {
                this.logger.error(
                  () =>
                    `Error processing diagnostics: ${formattedError(error)}`,
                );
                return { kind: DocumentDiagnosticReportKind.Full, items: [] };
              } finally {
                progressReporter?.done();
              }
            })();
          this.inFlightDiagnosticsByUri.set(uri, processingPromise);
          try {
            return await processingPromise;
          } finally {
            this.inFlightDiagnosticsByUri.delete(uri);
          }
        },
      );
      this.logger.debug('✅ Diagnostics handler registered');
    } else {
      this.logger.debug(
        '⚠️ Diagnostics handler not registered (capability disabled)',
      );
    }
    if (capabilities.foldingRangeProvider) {
      this.connection.languages.foldingRange.on(
        async (params: FoldingRangeParams) =>
          this.handleLspRequest(
            LSP_SPAN_NAMES.FOLDING_RANGE,
            'textDocument/foldingRange',
            params,
            (p) => LSPQueueManager.getInstance().submitFoldingRangeRequest(p),
            [],
          ),
      );
      this.logger.debug('✅ Folding range handler registered');
    } else {
      this.logger.debug(
        '⚠️ Folding range handler not registered (capability disabled)',
      );
    }

    if (capabilities.hoverProvider) {
      this.registerHoverHandler();
      this.logger.debug('✅ Hover handler registered');
    } else {
      this.logger.debug(
        '⚠️ Hover handler not registered (capability disabled)',
      );
    }

    if (capabilities.codeLensProvider) {
      this.connection.onCodeLens(async (params: CodeLensParams) => {
        const uri = params.textDocument.uri;
        const existing = this.inFlightCodeLensByUri.get(uri);
        if (existing) {
          this.logger.debug(
            () => `🔍 CodeLens request deduplicated for URI: ${uri}`,
          );
          return await existing;
        }
        this.logger.debug(() => `🔍 CodeLens request for URI: ${uri}`);
        const processingPromise = (async () => {
          try {
            const result = await this.runWithSpanAndRecord(
              LSP_SPAN_NAMES.CODE_LENS,
              () => LSPQueueManager.getInstance().submitCodeLensRequest(params),
              {
                'lsp.method': 'textDocument/codeLens',
                'document.uri': uri,
              },
            );
            return result;
          } catch (error) {
            if (error instanceof RequestCancelledError) {
              this.logger.debug(() => 'textDocument/codeLens cancelled');
              return [];
            }
            this.logger.error(
              () => `Error processing codeLens: ${formattedError(error)}`,
            );
            return [];
          }
        })();
        this.inFlightCodeLensByUri.set(uri, processingPromise);
        try {
          return await processingPromise;
        } finally {
          this.inFlightCodeLensByUri.delete(uri);
        }
      });
      this.logger.debug('CodeLens handler registered');
    } else {
      this.logger.debug(
        'CodeLens handler not registered (capability disabled)',
      );
    }

    this.connection.onRequest(
      'apex/findMissingArtifact',
      async (
        params: FindMissingArtifactParams,
      ): Promise<FindMissingArtifactResult> => {
        try {
          const result = await this.runWithSpanAndRecord(
            LSP_SPAN_NAMES.FIND_MISSING_ARTIFACT,
            () =>
              LSPQueueManager.getInstance().submitFindMissingArtifactRequest(
                params,
              ),
            {
              'apex.identifier': params.identifiers
                .map((i) => i.name)
                .join(','),
              'apex.origin.uri': params.origin.uri,
              'apex.origin.requestKind': params.origin.requestKind,
              'apex.mode': params.mode,
            },
          );
          return (
            decodeFindMissingArtifactResult(result, params) ?? {
              notFound: true,
            }
          );
        } catch (error) {
          this.logger.error(
            () =>
              `Error processing findMissingArtifact: ${formattedError(error)}`,
          );
          return { notFound: true };
        }
      },
    );
    this.logger.debug('✅ apex/findMissingArtifact handler registered');

    // Register apexlib/resolve handler for standard library content resolution
    this.connection.onRequest(
      'apexlib/resolve',
      async (params: { uri: string }): Promise<{ content: string }> => {
        this.logger.debug(
          () => `🔍 apexlib/resolve request received for: ${params.uri}`,
        );
        try {
          const resourceLoaderProxy = this.resourceLoaderProxy;
          return await this.runWithSpanAndRecord(
            LSP_SPAN_NAMES.RESOLVE_APEXLIB,
            () =>
              dispatchProcessOnResolve(
                params,
                resourceLoaderProxy
                  ? (path) => resourceLoaderProxy.getFile(path)
                  : undefined,
              ),
            {
              'lsp.method': 'apexlib/resolve',
              'document.uri': params.uri,
            },
          );
        } catch (error) {
          this.logger.error(
            () => `Error processing apexlib/resolve: ${formattedError(error)}`,
          );
          throw error;
        }
      },
    );
    this.logger.debug('✅ apexlib/resolve handler registered');

    // Register apex/sendWorkspaceBatch handler for batch workspace loading
    // Returns immediately after storing (no processing) to allow fast parallel sending
    this.connection.onRequest(
      'apex/sendWorkspaceBatch',
      async (
        params: SendWorkspaceBatchParams,
      ): Promise<SendWorkspaceBatchResult> => {
        this.logger.debug(
          () =>
            `📦 apex/sendWorkspaceBatch request received: batch ${
              params.batchIndex + 1
            }/${params.totalBatches} (${params.fileMetadata.length} files, session=${params.sessionId})`,
        );
        try {
          const parentContext = extractTraceContext(params.traceContext);
          return await otelContext.with(parentContext, () =>
            runWithSpan(
              'workspace.batch.store',
              () => handleWorkspaceBatchRequest(params),
              {
                'workspace.session_id': params.sessionId,
                'workspace.batch_index': params.batchIndex,
                'workspace.batch_total': params.totalBatches,
                'workspace.file_count': params.fileMetadata.length,
                'workspace.compressed_chars': params.compressedData.length,
              },
            ),
          );
        } catch (error) {
          this.logger.error(
            () =>
              `Error processing sendWorkspaceBatch: ${formattedError(error)}`,
          );
          return {
            success: false,
            enqueuedCount: 0,
            error: formattedError(error),
          };
        }
      },
    );
    this.logger.debug('✅ apex/sendWorkspaceBatch request handler registered');

    // Register apex/processWorkspaceBatches handler to trigger processing after all batches sent
    this.connection.onRequest(
      'apex/processWorkspaceBatches',
      async (
        params: ProcessWorkspaceBatchesParams,
      ): Promise<ProcessWorkspaceBatchesResult> => {
        this.logger.debug(
          () =>
            `🔄 apex/processWorkspaceBatches request received for ${params.totalBatches} batches ` +
            `(session=${params.sessionId})`,
        );
        try {
          const parentContext = extractTraceContext(params.traceContext);
          return await otelContext.with(parentContext, () =>
            runWithSpan(
              'workspace.load.serverTrigger',
              () => {
                const tracedParams = injectTraceContextFromOtelSpan(
                  params as ProcessWorkspaceBatchesParams &
                    Record<string, unknown>,
                );
                return handleProcessWorkspaceBatchesRequest(tracedParams);
              },
              {
                'workspace.session_id': params.sessionId,
                'workspace.batch_count': params.totalBatches,
              },
            ),
          );
        } catch (error) {
          this.logger.error(
            () =>
              `Error processing workspace batches: ${formattedError(error)}`,
          );
          return {
            success: false,
            error: formattedError(error),
          };
        }
      },
    );
    this.logger.debug(
      '✅ apex/processWorkspaceBatches request handler registered',
    );

    setIngestionCompleteCallback(() => {
      const cm = LSPConfigurationManager.getInstance();
      // Default-allow: send unless client capabilities are present AND the
      // specific key is NOT advertised (legacy clients lacking caps still get it)
      if (cm.shouldSuppressDefaultAllow('workspaceIngestionProvider')) {
        this.logger.debug(
          () =>
            'Suppressing apex/workspaceIngestionComplete — client did not advertise workspaceIngestionProvider',
        );
        return;
      }
      this.connection.sendNotification('apex/workspaceIngestionComplete', {});
    });

    if (capabilities.executeCommandProvider) {
      this.connection.onExecuteCommand(
        async (params: ExecuteCommandParams): Promise<any> => {
          try {
            return await this.runWithSpanAndRecord(
              LSP_SPAN_NAMES.EXECUTE_COMMAND,
              () =>
                params.command === APEX_DEBUGGER_COMMANDS.lineBreakpoints ||
                params.command === APEX_DEBUGGER_COMMANDS.exceptionBreakpoints
                  ? this.processDebuggerCommand(params)
                  : params.command ===
                      APEX_LANGUAGE_SERVER_COMMANDS.evictUriScheme
                    ? dispatchUriSchemeEvicted(
                        getEvictableUriScheme(params.arguments),
                      )
                    : Promise.reject(
                        new Error(`Unknown command: ${params.command}`),
                      ),
              {
                'lsp.method': 'workspace/executeCommand',
                'command.name': params.command,
              },
            );
          } catch (error) {
            this.logger.error(
              () => `Error processing executeCommand: ${formattedError(error)}`,
            );
            throw error;
          }
        },
      );
      this.logger.debug('✅ workspace/executeCommand handler registered');
    } else {
      this.logger.debug(
        '⚠️ workspace/executeCommand handler not registered (capability disabled)',
      );
    }

    // Register workspace load completion notification handlers
    this.connection.onNotification(
      'apex/workspaceLoadComplete',
      async (params: WorkspaceLoadCompleteParams) => {
        this.logger.debug(
          () =>
            `[WORKSPACE-LOAD] Received workspace load complete notification: ${JSON.stringify(params)}`,
        );
        try {
          await Effect.runPromise(onWorkspaceLoadComplete(params, this.logger));
        } catch (error) {
          this.logger.error(
            () =>
              `[WORKSPACE-LOAD] Failed to handle workspace load complete: ${formattedError(error)}`,
          );
        }
      },
    );

    this.connection.onNotification(
      'apex/workspaceLoadFailed',
      async (params: WorkspaceLoadCompleteParams) => {
        this.logger.debug(
          () =>
            `[WORKSPACE-LOAD] Received workspace load failed notification: ${JSON.stringify(params)}`,
        );
        try {
          await Effect.runPromise(onWorkspaceLoadFailed(params, this.logger));
        } catch (error) {
          this.logger.error(
            () =>
              `[WORKSPACE-LOAD] Failed to handle workspace load failed: ${formattedError(error)}`,
          );
        }
      },
    );

    this.logger.debug('✅ Workspace load notification handlers registered');

    // Register custom development-mode endpoints
    const capabilitiesManager =
      LSPConfigurationManager.getInstance().getCapabilitiesManager();
    if (capabilitiesManager.getMode() === 'development') {
      // Register apex/queueState handler (development mode only)
      this.connection.onRequest(
        'apex/queueState',
        async (params: any): Promise<any> => {
          this.logger.debug(
            () =>
              `🔍 apex/queueState request received: ${JSON.stringify(params)}`,
          );
          try {
            const result = await dispatchProcessOnQueueState(params);
            if (
              result &&
              typeof result === 'object' &&
              'metrics' in result &&
              this.workerDispatcher?.getTopologyStatus
            ) {
              (result as { metrics: Record<string, unknown> }).metrics = {
                ...(result as { metrics: Record<string, unknown> }).metrics,
                workerTopology: this.workerDispatcher.getTopologyStatus(),
              };
            }
            this.logger.debug(
              () =>
                `✅ apex/queueState processed successfully, result type: ${typeof result}`,
            );
            return result;
          } catch (error) {
            this.logger.error(
              () =>
                `Error processing queue state request: ${
                  error instanceof Error ? error.message : String(error)
                }`,
            );
            this.logger.error(
              () =>
                `Queue state error stack: ${
                  error instanceof Error ? error.stack : 'No stack'
                }`,
            );
            throw error;
          }
        },
      );
      this.logger.debug(
        '✅ apex/queueState handler registered (development mode)',
      );

      // Register apex/graphData handler (development mode only)
      this.connection.onRequest(
        'apex/graphData',
        async (params: GraphDataParams) => await this.processGraphData(params),
      );
      this.logger.debug(
        '✅ apex/graphData handler registered (development mode)',
      );
    } else {
      this.logger.debug(
        '⚠️ Development mode endpoints not registered (production mode)',
      );
    }

    // Register profiling handlers (only in desktop/Node.js environment)
    this.registerProfilingHandlers();
  }

  /**
   * Check if interactive profiling is enabled based on capability and settings.
   * Platform constraint is enforced via WEB_DISABLED_CAPABILITIES filtering -
   * the profilingProvider capability will be undefined on web platforms.
   *
   * @returns Object with enabled status and optional reason if disabled
   */
  private isInteractiveProfilingEnabled(): {
    enabled: boolean;
    reason?: string;
  } {
    // Check if profiling capability is enabled (platform filtering already applied)
    const capabilities =
      LSPConfigurationManager.getInstance().getExtendedServerCapabilities();
    const profilingCapability = capabilities.experimental?.profilingProvider;

    if (!profilingCapability || !profilingCapability.enabled) {
      return {
        enabled: false,
        reason:
          'profilingProvider capability disabled or unavailable on this platform',
      };
    }

    // Check if interactive profiling is enabled in settings
    const settings = LSPConfigurationManager.getInstance().getSettings();
    if (settings.apex.environment.profilingMode !== 'interactive') {
      return {
        enabled: false,
        reason: `profiling mode is '${settings.apex.environment.profilingMode}', not 'interactive'`,
      };
    }

    return { enabled: true };
  }

  /**
   * Register profiling request handlers (only in desktop environment)
   */
  private registerProfilingHandlers(): void {
    const profilingStatus = this.isInteractiveProfilingEnabled();
    if (!profilingStatus.enabled) {
      this.logger.debug(
        `⚠️ Profiling handlers not registered (${profilingStatus.reason})`,
      );
      return;
    }

    // ProfilingService has a private constructor so InstanceType cannot be used.

    let profilingServiceInstance: any = null;
    const getProfilingService = async () => {
      if (!profilingServiceInstance) {
        const { ProfilingService } =
          await import('../profiling/ProfilingService');
        profilingServiceInstance = ProfilingService.getInstance();
        profilingServiceInstance.initialize(this.logger, process.cwd());
      }
      return profilingServiceInstance;
    };

    // Register apex/profiling/start
    this.connection.onRequest(
      'apex/profiling/start',
      async (params: {
        type?: 'cpu' | 'heap' | 'both';
      }): Promise<{
        success: boolean;
        message: string;
        type?: 'cpu' | 'heap' | 'both';
      }> => {
        this.logger.debug(
          () =>
            `🔍 apex/profiling/start request received for: ${JSON.stringify(params)}`,
        );
        try {
          const service = await getProfilingService();

          if (!service.isAvailable()) {
            return {
              success: false,
              message:
                'Profiling is not available in this environment (Node.js required)',
            };
          }

          // Get profiling type from params or settings
          const settings = LSPConfigurationManager.getInstance().getSettings();
          const profilingType =
            params.type ?? settings.apex.environment.profilingType ?? 'cpu';

          const result = await service.startProfiling(profilingType);
          this.logger.debug(() => `Profiling started: ${result.message}`);
          return result;
        } catch (error) {
          this.logger.error(
            () => `Error starting profiling: ${formattedError(error)}`,
          );
          return {
            success: false,
            message: `Failed to start profiling: ${formattedError(error, {
              includeStack: false,
            })}`,
          };
        }
      },
    );
    this.logger.debug('✅ apex/profiling/start handler registered');

    // Register apex/profiling/stop
    this.connection.onRequest(
      'apex/profiling/stop',
      async (params: {
        tag?: string;
      }): Promise<{
        success: boolean;
        message: string;
        files?: string[];
      }> => {
        this.logger.debug(
          () =>
            `🔍 apex/profiling/stop request received for: ${JSON.stringify(params)}`,
        );
        try {
          const service = await getProfilingService();

          if (!service.isAvailable()) {
            return {
              success: false,
              message: 'Profiling is not available in this environment',
            };
          }

          const result = await service.stopProfiling(params?.tag);
          if (result.success && result.files) {
            this.logger.debug(
              () =>
                `Profiling stopped: ${result.message}, files: ${result.files.join(', ')}`,
            );
          } else {
            this.logger.debug(() => `Profiling stop: ${result.message}`);
          }
          return result;
        } catch (error) {
          this.logger.error(
            () => `Error stopping profiling: ${formattedError(error)}`,
          );
          return {
            success: false,
            message: `Failed to stop profiling: ${formattedError(error, {
              includeStack: false,
            })}`,
          };
        }
      },
    );
    this.logger.debug('✅ apex/profiling/stop handler registered');

    // Register apex/profiling/status
    this.connection.onRequest(
      'apex/profiling/status',
      async (): Promise<{
        isProfiling: boolean;
        type: 'idle' | 'cpu' | 'heap' | 'both';
        available: boolean;
      }> => {
        this.logger.debug('🔍 apex/profiling/status request received');
        try {
          const service = await getProfilingService();
          const status = service.getStatus();
          return status;
        } catch (error) {
          this.logger.error(
            () => `Error getting profiling status: ${formattedError(error)}`,
          );
          return {
            isProfiling: false,
            type: 'idle',
            available: false,
          };
        }
      },
    );
    this.logger.debug('✅ apex/profiling/status handler registered');
  }

  /**
   * Auto-start interactive profiling if enabled
   * This ensures profiling captures server initialization
   */
  private async autoStartInteractiveProfiling(): Promise<void> {
    const profilingStatus = this.isInteractiveProfilingEnabled();
    if (!profilingStatus.enabled) {
      return;
    }

    try {
      // Lazy-load ProfilingService
      const { ProfilingService } =
        await import('../profiling/ProfilingService');
      const profilingService = ProfilingService.getInstance();

      profilingService.initialize(this.logger, process.cwd());

      if (!profilingService.isAvailable()) {
        this.logger.warn(
          'Interactive profiling enabled but inspector API is not available',
        );
        return;
      }

      // Get profiling type from settings
      const settings = LSPConfigurationManager.getInstance().getSettings();
      const profilingType = settings.apex.environment.profilingType ?? 'cpu';

      // Start profiling
      const result = await profilingService.startProfiling(profilingType);
      this.logger.debug(
        () => `🚀 Auto-started interactive profiling: ${result.message}`,
      );
    } catch (error) {
      this.logger.error(
        `Failed to auto-start interactive profiling: ${formattedError(error)}`,
      );
      // Don't throw - allow server to continue without profiling
    }
  }

  /**
   * Handle client `initialize` request
   */
  private async handleInitialize(
    params: InitializeParams,
  ): Promise<InitializeResult> {
    this.logger.debug(
      () =>
        `Initialize request received. Params: ${JSON.stringify(params, null, 2)}`,
    );
    this.logger.debug(
      () =>
        `Client supports CodeLens: ${!!params.capabilities.textDocument?.codeLens}`,
    );

    // Store client capabilities for later dynamic registration
    this.clientCapabilities = params.capabilities;

    // Expose client capabilities on the shared configuration manager for
    // server→client send gating (capability-aware notification suppression)
    LSPConfigurationManager.getInstance().setClientCapabilities(
      params.capabilities,
    );

    this.hasConfigurationCapability =
      !!params.capabilities.workspace?.configuration;
    this.hasWorkspaceFolderCapability =
      !!params.capabilities.workspace?.workspaceFolders;

    // Capture whether the client supports workspace/diagnostic/refresh.
    // Per LSP spec the server must not send this request unless the client
    // advertises refreshSupport here.
    const clientRefreshSupport = !!(params.capabilities.workspace as any)
      ?.diagnostics?.refreshSupport;
    getDiagnosticRefreshService().setClientSupportsRefresh(
      clientRefreshSupport,
    );

    // Process initialization options - THIS IS THE AUTHORITATIVE SOURCE FOR MODE
    const configManager = LSPConfigurationManager.getInstance();
    const serverModeBefore = configManager.getCapabilitiesManager().getMode();

    // Set initial settings from client (includes serverMode from initializationOptions)
    configManager.setInitialSettings(params.initializationOptions);

    // Extract telemetry metadata passed by the client
    const envSettings = (params.initializationOptions as any)?.apex
      ?.environment;
    this.clientExtensionVersion =
      params.clientInfo?.version ?? envSettings?.extensionVersion ?? '';
    this.clientVscodeVersion = envSettings?.vscodeVersion ?? '';
    this.clientWorkspaceFileCount = envSettings?.workspaceFileCount ?? 0;
    this.clientApexFileCount = envSettings?.apexFileCount ?? 0;
    this.workerPlatformWebUrl = envSettings?.workerPlatformWebUrl;

    const serverModeAfter = configManager.getCapabilitiesManager().getMode();

    // Log mode determination for transparency
    this.logger.info(
      () =>
        `🔧 Server mode determined: ${serverModeAfter} ` +
        '(from initializationOptions.apex.environment.serverMode)',
    );

    if (serverModeBefore !== serverModeAfter) {
      this.logger.debug(
        () =>
          `Mode changed from ${serverModeBefore} to ${serverModeAfter} during initialization`,
      );
    }

    // Set the LSP connection for missing artifact resolution
    configManager.setConnection(this.connection);

    // Sync capabilities with settings before returning
    configManager.syncCapabilitiesWithSettings();

    // Get all capabilities from manager based on mode
    const allCapabilities = configManager.getCapabilities();
    const featureStates = configManager
      .getCapabilitiesManager()
      .getFeatureStates();

    // Register hover handler when capability is enabled (capability-driven)
    if (allCapabilities.hoverProvider) {
      this.logger.debug('🔧 Registering hover handler');
      this.registerHoverHandler();
    } else {
      this.logger.debug(
        '🔧 Hover handler will not be registered (capability disabled)',
      );
    }

    // Build static capabilities: baseline + non-dynamic capabilities
    const staticCapabilities: ServerCapabilities = {
      // Always return baseline capabilities statically
      textDocumentSync: allCapabilities.textDocumentSync,
      workspace: allCapabilities.workspace,
      // Include experimental capabilities
      experimental: {
        ...allCapabilities.experimental,
        featureStateProvider: featureStates,
      },
    };

    // Semantic tokens have no dynamic-registration path in this adapter. VS Code
    // only schedules textDocument/semanticTokens/full after seeing this provider
    // in the initialize response.
    const semanticTokensProvider = allCapabilities.semanticTokensProvider
      ? negotiateSemanticTokensProvider(
          allCapabilities.semanticTokensProvider,
          params.capabilities.textDocument?.semanticTokens,
        )
      : undefined;
    if (semanticTokensProvider) {
      staticCapabilities.semanticTokensProvider = semanticTokensProvider;
    }

    // Log textDocumentSync capabilities being negotiated
    this.logger.debug(
      () =>
        `Negotiating textDocumentSync capabilities: ${JSON.stringify(allCapabilities.textDocumentSync)}`,
    );

    // Add capabilities that client doesn't support dynamic registration for
    if (
      allCapabilities.documentSymbolProvider &&
      !params.capabilities.textDocument?.documentSymbol?.dynamicRegistration
    ) {
      staticCapabilities.documentSymbolProvider =
        allCapabilities.documentSymbolProvider;
    }

    if (
      allCapabilities.hoverProvider &&
      !params.capabilities.textDocument?.hover?.dynamicRegistration
    ) {
      staticCapabilities.hoverProvider = allCapabilities.hoverProvider;
    }

    if (
      allCapabilities.foldingRangeProvider &&
      !params.capabilities.textDocument?.foldingRange?.dynamicRegistration
    ) {
      staticCapabilities.foldingRangeProvider =
        allCapabilities.foldingRangeProvider;
    }

    if (
      allCapabilities.diagnosticProvider &&
      !params.capabilities.textDocument?.diagnostic?.dynamicRegistration
    ) {
      staticCapabilities.diagnosticProvider =
        allCapabilities.diagnosticProvider;
    }

    if (
      allCapabilities.completionProvider &&
      !params.capabilities.textDocument?.completion?.dynamicRegistration
    ) {
      staticCapabilities.completionProvider =
        allCapabilities.completionProvider;
    }

    // Always include referencesProvider in static capabilities for VS Code context menu
    // Even if dynamic registration is supported, VS Code needs it in initial response
    if (allCapabilities.referencesProvider) {
      staticCapabilities.referencesProvider =
        allCapabilities.referencesProvider;
    }

    // codeActionProvider must be in the initial response for the Refactor / quick-fix
    // menus to appear — VS Code gates those UIs on the advertised capability, and (like
    // references) does not honor dynamic registration for it. Only set in the development
    // profile, so this stays dev-only until production enablement (W-23389340).
    if (allCapabilities.codeActionProvider) {
      staticCapabilities.codeActionProvider =
        allCapabilities.codeActionProvider;
    }

    // renameProvider must be in the initial response for the Rename Symbol (F2)
    // UI to appear — like references/codeAction, VS Code gates the UI on the
    // advertised capability and does not honor dynamic registration for it.
    // Only set in the development profile, so rename stays dev-only until
    // production enablement.
    if (allCapabilities.renameProvider) {
      staticCapabilities.renameProvider = allCapabilities.renameProvider;
    }

    if (
      allCapabilities.definitionProvider &&
      !params.capabilities.textDocument?.definition?.dynamicRegistration
    ) {
      staticCapabilities.definitionProvider =
        allCapabilities.definitionProvider;
    }

    if (
      allCapabilities.implementationProvider &&
      !params.capabilities.textDocument?.implementation?.dynamicRegistration
    ) {
      staticCapabilities.implementationProvider =
        allCapabilities.implementationProvider;
    }

    if (
      allCapabilities.codeLensProvider &&
      !params.capabilities.textDocument?.codeLens?.dynamicRegistration
    ) {
      staticCapabilities.codeLensProvider = allCapabilities.codeLensProvider;
      this.logger.debug(
        () =>
          `Adding CodeLens to static capabilities: ${JSON.stringify(allCapabilities.codeLensProvider)}`,
      );
    } else {
      this.logger.debug(() => {
        const clientSupports =
          !!params.capabilities.textDocument?.codeLens?.dynamicRegistration;
        const capabilityEnabled = !!allCapabilities.codeLensProvider;
        return (
          'CodeLens will be dynamically registered ' +
          `(client supports: ${clientSupports}, ` +
          `capability enabled: ${capabilityEnabled})`
        );
      });
    }

    if (
      allCapabilities.executeCommandProvider &&
      !params.capabilities.workspace?.executeCommand?.dynamicRegistration
    ) {
      staticCapabilities.executeCommandProvider =
        allCapabilities.executeCommandProvider;
    }

    this.logger.debug(
      () =>
        `Returning static capabilities: ${JSON.stringify(staticCapabilities, null, 2)}`,
    );

    this.workspaceRootUri =
      params.workspaceFolders?.[0]?.uri ?? params.rootUri ?? '';

    // Bring the worker topology up BEFORE returning capabilities. The client is
    // blocked from sending requests until `initialize` resolves, so awaiting
    // the topology here makes "topology ready" part of "server ready" — a
    // request-pool read can never arrive before the dataOwner exists. The queue
    // manager must be initialized first because the topology dispatcher is set
    // on that singleton (and its deps — the local-fallback service handlers —
    // are only honored on first construction). Both prerequisite inits are
    // idempotent; the calls remaining in `initialized` become no-ops.
    try {
      BackgroundProcessingInitializationService.getInstance().initialize();
      const symbolManager =
        ApexSymbolProcessingManager.getInstance().getSymbolManager();
      initializeLSPQueueManager(symbolManager, this.connection);
      await this.startWorkerTopologyIfEnabled();
    } catch (error) {
      // A topology failure already exits the process (unless disabled); any
      // other prep error here is non-fatal — the coordinator-local path still
      // serves requests. Log and continue so the client gets capabilities.
      this.logger.error(
        () =>
          '❌ Failed to bring up worker topology during initialize: ' +
          formattedError(error),
      );
    }

    // Register all protocol handlers synchronously BEFORE returning capabilities.
    // This ensures handlers like apex/sendWorkspaceBatch are ready when the client
    // starts sending requests after receiving the initialize response.
    this.setupProtocolHandlers(semanticTokensProvider?.legend);
    this.logger.debug('✅ Protocol handlers registered during initialize');

    return {
      capabilities: staticCapabilities,
    };
  }

  /**
   * Check if client supports dynamic registration for a specific capability
   */
  private supportsDynamicRegistration(capability: string): boolean {
    if (!this.clientCapabilities) {
      return false;
    }

    switch (capability) {
      case 'documentSymbol':
        return !!this.clientCapabilities.textDocument?.documentSymbol
          ?.dynamicRegistration;
      case 'hover':
        return !!this.clientCapabilities.textDocument?.hover
          ?.dynamicRegistration;
      case 'foldingRange':
        return !!this.clientCapabilities.textDocument?.foldingRange
          ?.dynamicRegistration;
      case 'diagnostic':
        return !!this.clientCapabilities.textDocument?.diagnostic
          ?.dynamicRegistration;
      case 'completion':
        return !!this.clientCapabilities.textDocument?.completion
          ?.dynamicRegistration;
      case 'definition':
        return !!this.clientCapabilities.textDocument?.definition
          ?.dynamicRegistration;
      case 'implementation':
        return !!this.clientCapabilities.textDocument?.implementation
          ?.dynamicRegistration;
      case 'references':
        return !!this.clientCapabilities.textDocument?.references
          ?.dynamicRegistration;
      case 'codeLens':
        return !!this.clientCapabilities.textDocument?.codeLens
          ?.dynamicRegistration;
      case 'executeCommand':
        return !!this.clientCapabilities.workspace?.executeCommand
          ?.dynamicRegistration;
      default:
        return false;
    }
  }

  /**
   * Handle client `initialized` notification
   */
  private async handleInitialized(): Promise<void> {
    this.logger.info('🎉 Server initialized');

    // Initialize symbol processing early, before protocol handlers
    try {
      this.logger.debug('🔧 Initializing background symbol processing...');
      BackgroundProcessingInitializationService.getInstance().initialize();
      this.logger.debug('✅ Background symbol processing initialized');

      // Initialize LSP queue manager with services
      this.logger.debug('🔧 Initializing LSP queue manager...');
      const symbolManager =
        ApexSymbolProcessingManager.getInstance().getSymbolManager();
      initializeLSPQueueManager(symbolManager, this.connection);
      this.logger.debug('✅ LSP queue manager initialized');

      // Configure the diagnostic refresh service now that capabilities are resolved.
      // diagnosticsEnabled reflects whether diagnosticProvider is active for this
      // mode/platform combination (false in production and on web).
      const resolvedCapabilities =
        LSPConfigurationManager.getInstance().getCapabilities();
      const diagnosticsEnabled = !!resolvedCapabilities.diagnosticProvider;
      getDiagnosticRefreshService().setConnection(this.connection);
      getDiagnosticRefreshService().setDiagnosticsEnabled(diagnosticsEnabled);
      this.logger.debug(
        `🔧 DiagnosticRefreshService configured: diagnosticsEnabled=${diagnosticsEnabled}`,
      );

      // Start periodic queue state notification task (development mode only)
      const capabilitiesManager =
        LSPConfigurationManager.getInstance().getCapabilitiesManager();
      if (capabilitiesManager.getMode() === 'development') {
        this.logger.debug('🔧 Starting queue state notification task...');
        try {
          const settingsManager =
            LSPConfigurationManager.getInstance().getSettingsManager();
          const settings = settingsManager.getSettings();
          const intervalMs =
            settings.apex.scheduler.queueStateNotificationIntervalMs ?? 200;

          // Callback function to send notifications to client
          const notificationCallback = (metrics: SchedulerMetrics) => {
            try {
              // Default-deny: only send if client explicitly advertises queueStateProvider
              const cm = LSPConfigurationManager.getInstance();
              if (!cm.isClientCapabilityAdvertised('queueStateProvider')) {
                return;
              }
              this.logger.debug(
                () =>
                  `Sending queue state notification: Started=${
                    metrics.tasksStarted
                  }, Completed=${metrics.tasksCompleted}`,
              );
              const enrichedMetrics = this.workerDispatcher?.getTopologyStatus
                ? {
                    ...metrics,
                    workerTopology: this.workerDispatcher.getTopologyStatus(),
                  }
                : metrics;
              this.connection.sendNotification('apex/queueStateChanged', {
                metrics: enrichedMetrics,
                metadata: {
                  timestamp: Date.now(),
                },
              });
              this.logger.debug(
                () => 'Queue state notification sent successfully',
              );
            } catch (error) {
              // Log errors to help diagnose notification delivery issues
              this.logger.debug(
                () =>
                  `Queue state notification error: ${
                    error instanceof Error ? error.message : String(error)
                  }`,
              );
            }
          };

          // Start the periodic notification task
          const fiber = Effect.runSync(
            startQueueStateNotificationTask(notificationCallback, intervalMs),
          );
          this.queueStateNotificationFiber = fiber;
          this.logger.debug(
            () =>
              `✅ Queue state notification task started with interval ${intervalMs}ms`,
          );
        } catch (error) {
          this.logger.error(
            () =>
              `❌ Failed to start queue state notification task: ${
                error instanceof Error ? error.message : String(error)
              }`,
          );
        }
      }
    } catch (error) {
      this.logger.error(
        () =>
          `❌ Failed to initialize background symbol processing: ${formattedError(error)}`,
      );
      // Don't throw - allow server to continue without background processing
    }

    // Register $/ping handler for health checks (must be after initialization)
    this.connection.onRequest('$/ping', async (): Promise<PingResponse> => {
      this.logger.debug('[SERVER] Received $/ping request');
      const result: PingResponse = {
        message: 'pong',
        timestamp: new Date().toISOString(),
        server: 'apex-ls',
      };
      this.logger.debug(
        () => `[SERVER] Responding to $/ping with: ${JSON.stringify(result)}`,
      );
      return result;
    });
    this.logger.debug('✅ $/ping handler registered');

    if (this.hasConfigurationCapability) {
      this.logger.debug('Registering didChangeConfiguration notification');
      await this.connection.client.register(
        DidChangeConfigurationNotification.type,
      );
    }

    // NEW: Dynamically register feature capabilities
    await this.registerDynamicCapabilities();
    this.dynamicNavigationRegistrationReady = true;
    // Configuration notifications can arrive while initialized handling is
    // still running. Reconcile once after the initial registration using the
    // latest effective settings, but never register navigation providers from
    // those notifications concurrently with this bootstrap path.
    await this.reconcileDynamicNavigationCapabilities();

    // Note: setupProtocolHandlers() is now called in handleInitialize() before
    // returning capabilities, ensuring handlers are ready when client sends requests

    // Auto-start interactive profiling if enabled
    await this.autoStartInteractiveProfiling();

    if (this.hasConfigurationCapability) {
      this.logger.debug('✅ Initial workspace configuration loaded');
    }

    if (this.hasWorkspaceFolderCapability) {
      this.connection.workspace.onDidChangeWorkspaceFolders((_event) => {
        this.logger.debug(() => 'Workspace folder change event received.');
      });
    }

    // Workspace file operations (W-23631139). Each routes to the data owner
    // through the worker dispatcher (which relays the eviction to every
    // request-pool worker) and always cleans this process's own copies — the
    // only implementation when workers are disabled. Clients send these because
    // the initialize result advertises workspace.fileOperations (Apex file and
    // folder filters; see APEX_FILE_OPERATIONS in apex-lsp-shared).
    this.connection.workspace.onDidDeleteFiles(async (event) => {
      try {
        this.logger.debug(
          () =>
            `Processing workspace/didDeleteFiles for: ${event.files.map((f) => f.uri).join(', ')}`,
        );
        await dispatchProcessOnDeleteDocument(event);
      } catch (error) {
        this.logger.error(
          () => `Error processing file delete: ${formattedError(error)}`,
        );
      }
    });

    // Rename/move: old URIs are evicted strictly before new URIs are admitted.
    // New-URI content arrives separately (one-file workspace ingest from the
    // client, or a didOpen) — see DispatchFilesRenamed.
    this.connection.workspace.onDidRenameFiles(async (event) => {
      try {
        this.logger.debug(
          () =>
            'Processing workspace/didRenameFiles for: ' +
            event.files.map((f) => `${f.oldUri} -> ${f.newUri}`).join(', '),
        );
        await dispatchProcessOnRenameFiles(event);
      } catch (error) {
        this.logger.error(
          () => `Error processing file rename: ${formattedError(error)}`,
        );
      }
    });

    // Create: re-admits the URIs so a following ingest of their content is
    // accepted; nothing is stored until that content arrives.
    this.connection.workspace.onDidCreateFiles(async (event) => {
      try {
        this.logger.debug(
          () =>
            `Processing workspace/didCreateFiles for: ${event.files.map((f) => f.uri).join(', ')}`,
        );
        await dispatchProcessOnCreateFiles(event);
      } catch (error) {
        this.logger.error(
          () => `Error processing file create: ${formattedError(error)}`,
        );
      }
    });

    // Send startup snapshot telemetry
    try {
      const snapshot = collectStartupSnapshot({
        activationDurationMs: 0,
        serverStartDurationMs: performance.now(),
        workspaceFileCount: this.clientWorkspaceFileCount,
        apexFileCount: this.clientApexFileCount,
        extensionVersion: this.clientExtensionVersion,
        vscodeVersion: this.clientVscodeVersion,
        platform: typeof process !== 'undefined' ? 'desktop' : 'web',
        workspaceRootUri: this.workspaceRootUri,
      });
      this.sessionId = snapshot.sessionId;
      this.connection.telemetry.logEvent(snapshot);
    } catch (e) {
      this.logger.debug(() => `Failed to send startup snapshot: ${e}`);
    }

    // Worker mode initializes stdlib in the dedicated resource-loader worker
    // and preloads configured namespaces into the authoritative DataOwner
    // during topology startup. Only the coordinator-local path needs this
    // legacy initialization, and its two phases must remain sequential.
    if (!this.workerDispatcher) {
      void (async () => {
        await this.initializeResourceLoader();
        await this.prePopulateSymbolGraph();
      })().catch((error) => {
        this.logger.error(
          () =>
            `❌ Background ResourceLoader initialization failed: ${formattedError(error)}`,
        );
      });
    }

    // NOTE: the worker topology is no longer started here. It is brought up
    // during `initialize` (before we return server capabilities) so that
    // topology readiness is part of server readiness — the client is blocked
    // from sending requests until workers are up. See handleInitialize.
    //
    // Similarly, protocol handlers are registered in handleInitialize() before
    // returning capabilities, so the server is ready to handle requests as soon
    // as the initialize response is sent.
  }

  /**
   * Handle client configuration changes
   */
  private async handleConfigurationChange(
    change: DidChangeConfigurationParams,
  ): Promise<void> {
    this.logger.debug('📋 Configuration change received');

    // Only log the settings part to avoid serialization issues
    if (change?.settings) {
      this.logger.debug(
        () =>
          `Configuration settings: ${JSON.stringify(change.settings, null, 2)}`,
      );
    } else {
      this.logger.debug('Configuration change has no settings');
    }

    // Handle null or invalid configuration changes
    if (!change || change.settings === null || change.settings === undefined) {
      this.logger.warn(
        '⚠️ Received null/undefined configuration change, skipping update',
      );
      return;
    }

    const configManager = LSPConfigurationManager.getInstance();
    const previousCapabilities = configManager.getCapabilities();

    // Get previous scheduler settings before update
    const settingsManager = configManager.getSettingsManager();
    const previousSchedulerSettings =
      settingsManager.getSettings().apex.scheduler;

    const success = configManager.updateFromLSPConfiguration(change);
    this.logger.debug(
      () => `Configuration update ${success ? 'succeeded' : 'failed'}`,
    );

    if (success) {
      // Check if scheduler settings changed and reinitialize if needed
      const newSchedulerSettings = settingsManager.getSettings().apex.scheduler;
      const schedulerSettingsChanged =
        JSON.stringify(previousSchedulerSettings) !==
        JSON.stringify(newSchedulerSettings);

      if (schedulerSettingsChanged) {
        this.logger.debug(
          () => 'Scheduler settings changed, reinitializing scheduler',
        );
        try {
          const schedulerService = SchedulerInitializationService.getInstance();
          if (schedulerService.isInitialized()) {
            await schedulerService.reinitialize();
            this.logger.debug(
              () => 'Scheduler reinitialized successfully with new settings',
            );
          }
        } catch (error) {
          this.logger.error(
            () =>
              `Failed to reinitialize scheduler after settings change: ${formattedError(error)}`,
          );
        }
      }

      // A mode change can enable or disable navigation providers. Apply it
      // before comparing and reconciling the effective capabilities.
      this.updateServerModeIfNeeded(change);

      const newCapabilities = configManager.getCapabilities();

      // Check if findMissingArtifact capability changed
      const previousEnabled =
        previousCapabilities.experimental?.findMissingArtifactProvider?.enabled;
      const newEnabled =
        newCapabilities.experimental?.findMissingArtifactProvider?.enabled;

      if (previousEnabled !== newEnabled) {
        this.logger.debug(
          () =>
            `Missing artifact capability changed: ${previousEnabled} → ${newEnabled}`,
        );
        // Could send custom notification to client here if needed
      }

      if (this.dynamicNavigationRegistrationReady) {
        await this.reconcileDynamicNavigationCapabilities();
      }
    }

    const capabilities = configManager.getExtendedServerCapabilities();
    if (capabilities.publishDiagnostics) {
      const revalidationPromises = this.documents
        .all()
        .map(async (document) => {
          try {
            this.connection.sendDiagnostics({
              uri: document.uri,
              diagnostics: [],
            });
          } catch (error) {
            this.logger.error(
              () =>
                `Error revalidating ${document.uri}: ${formattedError(error)}`,
            );
          }
        });
      await Promise.all(revalidationPromises);
    }
  }

  public getConnection(): Connection {
    return this.connection;
  }

  public getLogger(): LoggerInterface {
    return this.logger;
  }

  /**
   * Update server mode if needed based on client configuration
   */
  private updateServerModeIfNeeded(change: DidChangeConfigurationParams): void {
    try {
      const settings = change.settings?.apex;
      if (!settings) {
        return;
      }

      this.updateServerModeFromSettings(settings);
    } catch (error) {
      this.logger.error(
        () => `Error updating server mode: ${formattedError(error)}`,
      );
    }
  }

  /**
   * Update server mode from settings
   *
   * NOTE: This respects the priority order:
   * 1. APEX_LS_MODE environment variable (if set, NEVER override)
   * 2. Workspace settings (only applied if APEX_LS_MODE not set)
   * 3. Extension mode (default)
   */
  private updateServerModeFromSettings(settings: any): void {
    try {
      // Check if APEX_LS_MODE environment variable is set
      // If it is, it takes precedence and should NOT be overridden by workspace settings
      const apexLsMode = process?.env?.APEX_LS_MODE;
      if (
        apexLsMode &&
        (apexLsMode === 'development' || apexLsMode === 'production')
      ) {
        this.logger.debug(
          () =>
            `🔒 APEX_LS_MODE environment variable is set to '${apexLsMode}'. ` +
            'Ignoring workspace settings for server mode.',
        );
        return; // Don't update mode - env var takes precedence
      }

      // Get the server mode from the client settings
      const clientServerMode = settings.environment?.serverMode;
      if (!clientServerMode) {
        return;
      }

      const configManager = LSPConfigurationManager.getInstance();
      const currentMode = configManager.getCapabilitiesManager().getMode();

      // Update server mode if it differs from the client's setting
      if (currentMode !== clientServerMode) {
        this.logger.debug(
          () =>
            `🔄 Client server mode is '${clientServerMode}', ` +
            `updating server from '${currentMode}' to '${clientServerMode}'`,
        );
        configManager.updateServerMode(clientServerMode);

        // Register hover handler when capability is enabled (capability-driven)
        const newCapabilities = configManager.getCapabilities();
        if (newCapabilities.hoverProvider) {
          this.registerHoverHandler();
        }
      }
    } catch (error) {
      this.logger.error(
        () =>
          `Error updating server mode from settings: ${formattedError(error)}`,
      );
    }
  }

  /**
   * Dynamically register feature capabilities
   */
  private async registerDynamicCapabilities(): Promise<void> {
    const capabilities =
      LSPConfigurationManager.getInstance().getCapabilities();
    const settings = LSPConfigurationManager.getInstance().getSettings();
    const registrations: Registration[] = [];

    this.logger.debug('🔧 Starting dynamic capability registration...');
    this.logger.debug(
      () =>
        `Client capabilities: ${JSON.stringify(
          this.clientCapabilities,
          null,
          2,
        )}`,
    );

    // Only register if capability is enabled AND client supports dynamic registration

    if (
      capabilities.documentSymbolProvider &&
      this.supportsDynamicRegistration('documentSymbol')
    ) {
      registrations.push({
        id: 'apex-document-symbol',
        method: 'textDocument/documentSymbol',
        registerOptions: {
          documentSelector: getDocumentSelectorsFromSettings(
            'documentSymbol',
            settings,
          ),
        },
      });
    }

    if (
      capabilities.hoverProvider &&
      this.supportsDynamicRegistration('hover')
    ) {
      registrations.push({
        id: 'apex-hover',
        method: 'textDocument/hover',
        registerOptions: {
          documentSelector: getDocumentSelectorsFromSettings('hover', settings),
        },
      });
    }

    if (
      capabilities.foldingRangeProvider &&
      this.supportsDynamicRegistration('foldingRange')
    ) {
      registrations.push({
        id: 'apex-folding-range',
        method: 'textDocument/foldingRange',
        registerOptions: {
          documentSelector: getDocumentSelectorsFromSettings(
            'foldingRange',
            settings,
          ),
        },
      });
    }

    if (
      capabilities.diagnosticProvider &&
      this.supportsDynamicRegistration('diagnostic')
    ) {
      registrations.push({
        id: 'apex-diagnostic',
        method: 'textDocument/diagnostic',
        registerOptions: {
          documentSelector: getDocumentSelectorsFromSettings(
            'diagnostic',
            settings,
          ),
          identifier: 'apex-ls-ts',
          interFileDependencies:
            capabilities.diagnosticProvider.interFileDependencies,
          workspaceDiagnostics:
            capabilities.diagnosticProvider.workspaceDiagnostics,
        },
      });
    }

    if (
      capabilities.completionProvider &&
      this.supportsDynamicRegistration('completion')
    ) {
      registrations.push({
        id: 'apex-completion',
        method: 'textDocument/completion',
        registerOptions: {
          documentSelector: getDocumentSelectorsFromSettings(
            'completion',
            settings,
          ),
          triggerCharacters: capabilities.completionProvider.triggerCharacters,
          resolveProvider: capabilities.completionProvider.resolveProvider,
        },
      });
    }

    registrations.push(...this.getDynamicNavigationRegistrations());

    if (
      capabilities.codeLensProvider &&
      this.supportsDynamicRegistration('codeLens')
    ) {
      this.logger.debug(() => 'Registering CodeLens capability dynamically');
      registrations.push({
        id: 'apex-codeLens',
        method: 'textDocument/codeLens',
        registerOptions: {
          documentSelector: getDocumentSelectorsFromSettings(
            'codeLens',
            settings,
          ),
          resolveProvider: capabilities.codeLensProvider.resolveProvider,
        },
      });
    }

    if (
      capabilities.executeCommandProvider &&
      this.supportsDynamicRegistration('executeCommand')
    ) {
      registrations.push({
        id: 'apex-execute-command',
        method: 'workspace/executeCommand',
        registerOptions: {
          commands: capabilities.executeCommandProvider.commands,
        },
      });
    }

    if (registrations.length > 0) {
      this.logger.debug(
        () =>
          `📝 Preparing to register ${registrations.length}` +
          ` capabilities: ${registrations.map((r) => r.method).join(', ')}`,
      );

      try {
        await this.connection.sendRequest('client/registerCapability', {
          registrations,
        });
        for (const registration of registrations) {
          if (this.isNavigationRegistration(registration)) {
            this.dynamicNavigationRegistrations.set(
              registration.id,
              registration,
            );
          }
        }
        this.logger.debug(
          () =>
            `✅ Dynamically registered ${registrations.length}` +
            ` capabilities: ${registrations.map((r) => r.method).join(', ')}`,
        );
      } catch (error) {
        this.logger.error(
          () => `❌ Failed to register capabilities: ${formattedError(error)}`,
        );
      }
    } else {
      this.logger.debug(
        'No capabilities to dynamically register (all returned statically or disabled)',
      );
    }
  }

  private getDynamicNavigationRegistrations(): Registration[] {
    const configManager = LSPConfigurationManager.getInstance();
    const capabilities = configManager.getCapabilities();
    const settings = configManager.getSettings();
    const registrations: Registration[] = [];

    if (
      capabilities.definitionProvider &&
      this.supportsDynamicRegistration('definition')
    ) {
      registrations.push({
        id: 'apex-definition',
        method: 'textDocument/definition',
        registerOptions: {
          documentSelector: getDocumentSelectorsFromSettings(
            'definition',
            settings,
          ),
        },
      });
    }

    if (
      capabilities.implementationProvider &&
      this.supportsDynamicRegistration('implementation')
    ) {
      registrations.push({
        id: 'apex-implementation',
        method: 'textDocument/implementation',
        registerOptions: {
          documentSelector: getDocumentSelectorsFromSettings(
            'implementation',
            settings,
          ),
        },
      });
    }

    return registrations;
  }

  private isNavigationRegistration(registration: Registration): boolean {
    return (
      registration.id === 'apex-definition' ||
      registration.id === 'apex-implementation'
    );
  }

  private async reconcileDynamicNavigationCapabilities(): Promise<void> {
    const reconciliation = this.dynamicNavigationReconciliation.then(() =>
      this.performDynamicNavigationReconciliation(),
    );
    // Keep the serialization chain usable after an unexpected failure while
    // still returning the real result to the current caller.
    this.dynamicNavigationReconciliation = reconciliation.catch(() => {});
    return reconciliation;
  }

  private async performDynamicNavigationReconciliation(): Promise<void> {
    const desiredRegistrations = this.getDynamicNavigationRegistrations();
    const desiredById = new Map(
      desiredRegistrations.map((registration) => [
        registration.id,
        registration,
      ]),
    );
    const unregisterations = Array.from(
      this.dynamicNavigationRegistrations.values(),
    )
      .filter((registered) => {
        const desired = desiredById.get(registered.id);
        return (
          !desired || JSON.stringify(desired) !== JSON.stringify(registered)
        );
      })
      .map(({ id, method }) => ({ id, method }));

    if (unregisterations.length > 0) {
      try {
        await this.connection.sendRequest('client/unregisterCapability', {
          // The misspelling is part of the LSP wire protocol.
          unregisterations,
        });
        for (const { id } of unregisterations) {
          this.dynamicNavigationRegistrations.delete(id);
        }
      } catch (error) {
        this.logger.error(
          () =>
            `❌ Failed to unregister navigation capabilities: ${formattedError(error)}`,
        );
        return;
      }
    }

    const registrations = desiredRegistrations.filter(
      ({ id }) => !this.dynamicNavigationRegistrations.has(id),
    );
    if (registrations.length === 0) {
      return;
    }

    try {
      await this.connection.sendRequest('client/registerCapability', {
        registrations,
      });
      for (const registration of registrations) {
        this.dynamicNavigationRegistrations.set(registration.id, registration);
      }
    } catch (error) {
      this.logger.error(
        () =>
          `❌ Failed to register navigation capabilities: ${formattedError(error)}`,
      );
    }
  }

  /**
   * Log environment variables for debugging purposes
   * Note: Mode detection is done via initializationOptions, not environment variables
   */
  private logEnvironmentInfo(): void {
    try {
      const apexLsMode = process?.env?.APEX_LS_MODE;
      const nodeEnv = process?.env?.NODE_ENV;

      this.logger.debug(
        () =>
          `🔍 Environment variables: APEX_LS_MODE=${apexLsMode}, NODE_ENV=${nodeEnv}`,
      );

      this.logger.debug(
        '⏳ Server mode will be determined from initialization options during initialize request',
      );
    } catch (error) {
      this.logger.error(
        `Error logging environment info: ${formattedError(error)}`,
      );
    }
  }

  /**
   * Start the worker topology if it is enabled for this platform/settings, and
   * return a promise that resolves once it is ready (or immediately if workers
   * are disabled). Treating topology readiness as part of server readiness lets
   * `initialize` block the client's first request until workers are up, which
   * removes the startup race where a request-pool read could arrive before the
   * dataOwner existed. (This is distinct from per-file cold-start: a freshly
   * opened file whose compile hasn't written symbols back yet is still handled
   * by the cold-read gate, long after the server is ready.)
   */
  private async startWorkerTopologyIfEnabled(): Promise<void> {
    const isNodeJs =
      typeof process !== 'undefined' && process.versions?.node != null;

    if (isNodeJs) {
      try {
        require.resolve('node:worker_threads');
      } catch {
        // worker_threads not available — skip topology entirely.
        return;
      }
    }

    const workerSettings =
      LSPConfigurationManager.getInstance().getSettings().apex;
    const workersEnabled = isNodeJs
      ? process?.env?.APEX_WORKER_EXPERIMENT !== undefined ||
        workerSettings.experimental?.workers?.enabled === true
      : workerSettings.experimental?.workers?.enabled === true;

    if (!workersEnabled) {
      return;
    }

    await this.initializeWorkerTopology();
  }

  /**
   * Bring the worker topology up. Returns a promise that resolves once the
   * topology is active (dispatcher set, workers spawned, stdlib warm) so the
   * caller can treat topology readiness as part of server readiness and block
   * the client's first request until it completes.
   */
  private initializeWorkerTopology(): Promise<void> {
    this.logger.info(
      () => '[WorkerCoordinator] Initializing worker topology...',
    );
    const adapter = this;

    const pipeline = Effect.gen(function* () {
      const [
        coordinatorModule,
        mediatorModule,
        resourceLoaderModule,
        execArgvModule,
        workerUrlModule,
      ] = yield* Effect.all([
        Effect.promise(() => import('./WorkerCoordinator')),
        Effect.promise(() => import('./CoordinatorAssistanceMediator')),
        Effect.promise(() => import('./ResourceLoaderProxy')),
        Effect.promise(() => import('./WorkerExecArgvBuilder')),
        Effect.promise(() => import('./WebWorkerUrlResolver')),
      ]);

      const {
        initializeTopology,
        makeNodeWorkerLayer,
        makeBrowserWorkerLayerFactory,
        makeWorkerDispatcher,
        getRawWorkers,
        onBrowserAssistancePort,
        getAssistancePorts,
        getWorkerNames,
        runRemoteStdlibWarmupPhase,
      } = coordinatorModule;
      const { CoordinatorAssistanceMediator } = mediatorModule;
      const { ResourceLoaderProxy } = resourceLoaderModule;
      const { buildWorkerExecArgv } = execArgvModule;
      const { resolveWebWorkerUrl } = workerUrlModule;

      const { Scope } = yield* Effect.promise(() => import('effect'));

      const apexSettings =
        LSPConfigurationManager.getInstance().getSettings().apex;
      const workerCfg = apexSettings.experimental?.workers;

      // Read from nested structure with backward compatibility for flat structure
      const poolSize =
        workerCfg?.lspRequest?.poolSize ?? workerCfg?.poolSize ?? 3;
      const enableResourceLoader = workerCfg?.resourceLoader?.enabled ?? true;
      const dataOwnerConcurrency = workerCfg?.dataOwner?.concurrency;
      const compilationConcurrency = workerCfg?.compilation?.concurrency ?? 1;
      const compilationPoolSize = workerCfg?.compilation?.poolSize ?? 2;
      const preloadNamespaces = apexSettings.symbolGraph?.enabled
        ? (apexSettings.symbolGraph.preloadNamespaces ?? [])
        : [];

      adapter.logger.alwaysLog(
        `[LCSAdapter] compilationConcurrency: final=${compilationConcurrency}, ` +
          `fromSettings=${workerCfg?.compilation?.concurrency}, ` +
          `workerCfg.compilation=${JSON.stringify(workerCfg?.compilation)}`,
      );

      const serverMode = LSPConfigurationManager.getInstance()
        .getCapabilitiesManager()
        .getMode();
      const symbolStateRecorderDetail =
        apexSettings.environment?.symbolStateRecorderDetail ?? 'off';

      const mainLogLevel = apexSettings.logLevel ?? 'error';
      const configuredHeapSizeGb = apexSettings.environment?.jsHeapSizeGB;
      const inheritedHeapFlag =
        typeof process !== 'undefined' && process.versions?.node
          ? process.execArgv.find((arg) =>
              arg.startsWith('--max-old-space-size='),
            )
          : undefined;
      const effectiveServerHeapLimitMb =
        typeof process !== 'undefined' && process.versions?.node
          ? Math.round(
              require('node:v8').getHeapStatistics().heap_size_limit /
                1024 /
                1024,
            )
          : undefined;
      const v8StartupArgs =
        typeof process !== 'undefined' && process.versions?.node
          ? process.argv.filter(
              (arg) =>
                arg.includes('max-old-space-size') || arg.includes('js-flags'),
            )
          : [];
      adapter.logger.alwaysLog(
        '[WorkerCoordinator] heap startup configuration: ' +
          `setting=${configuredHeapSizeGb ?? 'default'}GB, ` +
          `serverExecArgv=${inheritedHeapFlag ?? 'default'}, ` +
          `effectiveV8Limit=${effectiveServerHeapLimitMb ?? 'unknown'}MB`,
      );
      adapter.logger.alwaysLog(
        '[WorkerCoordinator] heap runtime context: ' +
          `execPath=${process.execPath}, ` +
          `electronRunAsNode=${process.env.ELECTRON_RUN_AS_NODE ?? 'unset'}, ` +
          `nodeOptions=${process.env.NODE_OPTIONS ?? 'unset'}, ` +
          `v8StartupArgs=${v8StartupArgs.join(',') || 'none'}`,
      );

      // Span collector URL for worker tracing (desktop only, if provided by extension)
      // Fallback to environment variable for testing scenarios
      let spanCollectorUrl = apexSettings.environment?.spanCollectorUrl;
      if (
        !spanCollectorUrl &&
        typeof process !== 'undefined' &&
        process.versions?.node
      ) {
        const otlpEndpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
        const tracingEnabled =
          process.env.APEX_LS_ENABLE_TRACING?.toLowerCase() === 'true';
        if (otlpEndpoint && tracingEnabled) {
          spanCollectorUrl = otlpEndpoint;
          adapter.logger.info(
            `[LCSAdapter] Span collector URL from environment: ${spanCollectorUrl}`,
          );
        }
      }

      if (spanCollectorUrl) {
        adapter.logger.info(
          `[LCSAdapter] Span collector URL configured: ${spanCollectorUrl}`,
        );
        // Initialize coordinator-side OTEL tracing (Node.js only - dynamic import to avoid bundling in browser)
        if (typeof process !== 'undefined' && process.versions?.node) {
          void import('./coordinatorTracing').then((module) => {
            module.initCoordinatorTracing(spanCollectorUrl!);
          });
        }
      } else {
        adapter.logger.debug(
          '[LCSAdapter] No span collector URL configured (tracing disabled)',
        );
      }

      const config = {
        poolSize,
        enableResourceLoader,
        logger: adapter.logger,
        logLevel: mainLogLevel,
        serverMode,
        symbolStateRecorderDetail,
        spanCollectorUrl,
        dataOwnerConcurrency,
        compilationConcurrency,
        compilationPoolSize,
      };

      const isNodeJs =
        typeof process !== 'undefined' && process.versions?.node != null;

      let topology: any = null;

      const scope = Effect.runSync(Scope.make());

      if (isNodeJs) {
        const path = yield* Effect.promise(() => import('path'));
        const fs = yield* Effect.promise(() => import('fs'));

        let pkgRoot = __dirname;
        while (
          !fs.existsSync(path.join(pkgRoot, 'package.json')) &&
          pkgRoot !== path.dirname(pkgRoot)
        ) {
          pkgRoot = path.dirname(pkgRoot);
        }
        const workerScript = path.join(pkgRoot, 'dist', 'worker.platform.js');
        if (!fs.existsSync(workerScript)) {
          return yield* Effect.fail(
            new Error(
              `worker.platform.js not found at ${workerScript}` +
                ` (pkgRoot=${pkgRoot}, __dirname=${__dirname})`,
            ),
          );
        }
        adapter.logger.alwaysLog(
          () => `[WorkerCoordinator] Worker script (node): ${workerScript}`,
        );
        const workerLayerFactory = (role: string) => {
          const { execArgv, maxOldGenerationSizeMb } = buildWorkerExecArgv({
            role,
          });
          const compilerHeapLimitMb =
            role === 'dataOwner'
              ? buildWorkerExecArgv({ role: 'compiler' }).maxOldGenerationSizeMb
              : undefined;
          adapter.logger.alwaysLog(
            '[WorkerCoordinator] worker heap configuration: ' +
              `role=${role}, ` +
              `serverExecArgv=${inheritedHeapFlag ?? 'default'}, ` +
              `resourceLimit=${maxOldGenerationSizeMb ?? 'default'}MB, ` +
              `compilerResourceLimit=${compilerHeapLimitMb ?? 'default'}MB`,
          );
          return makeNodeWorkerLayer(workerScript, {
            name: `apex-worker-${role}`,
            execArgv,
            // `--max-old-space-size` is illegal as a worker execArgv flag, so
            // the builder surfaces the heap limit here instead. Only roles in
            // HEAP_LIMITED_ROLES (the data owner) receive a value.
            ...(maxOldGenerationSizeMb !== undefined && {
              resourceLimits: { maxOldGenerationSizeMb },
            }),
            onWorkerCreated: (worker) =>
              adapter.logger.alwaysLog(
                '[WorkerCoordinator] worker heap applied: ' +
                  `role=${role}, ` +
                  `resourceLimit=${worker.resourceLimits?.maxOldGenerationSizeMb ?? 'default'}MB`,
              ),
            workerData: {
              role,
              compilationPoolSize,
              compilationConcurrency,
              spanCollectorUrl,
              symbolStateRecorderDetail,
              requestedHeapSizeGb: configuredHeapSizeGb,
              resourceHeapLimitMb: maxOldGenerationSizeMb,
              compilerHeapLimitMb,
            },
          });
        };

        topology = yield* Effect.provideService(
          initializeTopology({ ...config, workerLayerFactory }),
          Scope.Scope,
          scope,
        );
      } else {
        // Resolve the worker script URL relative to the parent server bundle's
        // own origin (location.href) — same-origin, no CORS. But VS Code Web
        // serves the bundle from a `blob:` URL, which is NOT a valid base for
        // `new URL(relative, base)` — it throws, aborting topology init and
        // silently dropping the whole worker pool (hover/definition/references
        // fall back to the coordinator-local path, and references — an empty
        // stub there — returns nothing). When href is unusable as a base, use
        // the client-injected absolute worker URL, then a file:// placeholder.
        // The browser layer factory re-wraps fetched scripts in SAME-ORIGIN
        // blob regardless, so the sub-worker always shares the parent's origin.
        // Logic lives in `resolveWebWorkerUrl` (pure, unit-tested for the
        // blob-URL regression).
        const workerUrl = resolveWebWorkerUrl({
          locationHref: (globalThis as any).location?.href,
          injectedWorkerUrl: adapter.workerPlatformWebUrl,
        });
        adapter.logger.alwaysLog(
          () => `[WorkerCoordinator] Worker script (browser): ${workerUrl}`,
        );
        const workerLayerFactory = yield* Effect.promise(() =>
          makeBrowserWorkerLayerFactory(workerUrl, {
            compilationPoolSize,
            compilationConcurrency,
            logger: adapter.logger,
          }),
        );

        topology = yield* Effect.provideService(
          initializeTopology({ ...config, workerLayerFactory }),
          Scope.Scope,
          scope,
        );
      }

      const dispatcher = makeWorkerDispatcher(
        topology,
        adapter.logger,
        (uri: string) => adapter.getDocumentTextForWorker(uri),
        (uri: string) => adapter.documents.get(uri)?.version,
      );
      LSPQueueManager.getInstance().setWorkerDispatcher(dispatcher);
      adapter.workerDispatcher = dispatcher;

      setBatchIngestionDispatcher(dispatcher.createBatchIngestionDispatcher());
      // Stamp workspace ingestion with this coordinator's session epoch so the
      // data owner can protect open editor buffers from on-disk text.
      setBatchSessionEpochResolver((uri) =>
        DocumentLifecycleState.getInstance().currentSessionEpoch(uri),
      );
      setCrossFileEnrichmentDispatcher(
        dispatcher.createCrossFileEnrichmentDispatcher(),
      );
      setWorkspaceLoadSessionDispatcher(
        dispatcher.createWorkspaceLoadSessionDispatcher(),
      );
      setDataOwnerCompileDispatcher(
        dispatcher.createDataOwnerCompileDispatcher(),
      );

      if (topology.resourceLoader) {
        adapter.resourceLoaderProxy = new ResourceLoaderProxy(
          topology.resourceLoader,
          adapter.logger,
        );
        adapter.logger.info(
          () =>
            '[WorkerCoordinator] ResourceLoaderProxy active — ' +
            'stdlib queries routed to resource-loader worker',
        );
      }

      const mediator = new CoordinatorAssistanceMediator(
        createPrimaryAssistanceHandler({
          connection: adapter.connection,
          logger: adapter.logger,
          getResourceLoaderProxy: () => adapter.resourceLoaderProxy,
          installSObjectArtifacts: async (artifacts, originUri) => {
            await dispatcher.queryDataOwner('InstallSObjectArtifacts', {
              artifacts,
              originUri,
            });
          },
          publishDocumentSemanticState: (params) =>
            adapter.publishDocumentSemanticState(params),
        }),
        adapter.logger,
        async (method, params) => dispatcher.queryDataOwner(method, params),
      );
      if (isNodeJs) {
        mediator.attachToWorkers(
          getRawWorkers(),
          getAssistancePorts(),
          getWorkerNames(),
        );
      } else {
        // Workers spawn lazily, so attach each port as it is registered rather
        // than only to the ports that exist right now.
        onBrowserAssistancePort((port, index) =>
          mediator.attachToBrowserAssistancePorts([port], index),
        );
      }

      const preloadResult = yield* runRemoteStdlibWarmupPhase(
        topology,
        config.poolSize,
        preloadNamespaces,
      );
      if (preloadResult) {
        const preload = preloadResult as {
          loadedClasses: number;
          totalClasses: number;
          namespaces: string[];
          missingNamespaces: string[];
          failedClasses: string[];
        };
        adapter.logger.alwaysLog(
          '[WorkerCoordinator] DataOwner stdlib preloaded ' +
            `${preload.loadedClasses}/${preload.totalClasses} classes ` +
            `from [${preload.namespaces.join(', ')}]`,
        );
        if (preload.missingNamespaces.length > 0) {
          adapter.logger.warn(
            'Configured stdlib namespaces not found: ' +
              preload.missingNamespaces.join(', '),
          );
        }
        if (preload.failedClasses.length > 0) {
          adapter.logger.warn(
            `Failed to preload ${preload.failedClasses.length} stdlib classes: ` +
              preload.failedClasses.slice(0, 10).join(', '),
          );
        }
      }

      adapter.logger.alwaysLog(
        '[WorkerCoordinator] Topology active — ' +
          'queue dispatch, batch ingestion, assistance mediation, stdlib warm; ' +
          `config: poolSize=${poolSize}, enableResourceLoader=${enableResourceLoader}, ` +
          `dataOwnerConcurrency=${dataOwnerConcurrency ?? 'default'}, ` +
          `compilationPoolSize=${compilationPoolSize}, ` +
          `compilationConcurrency=${compilationConcurrency}`,
      );

      // No pre-topology document replay is needed: the topology is brought up
      // during `initialize`, before the client is allowed to send any didOpen,
      // so `adapter.documents` is necessarily empty at this point. (Per-file cold
      // start — a file opened later whose compile hasn't written back yet — is
      // handled by the cold-read gate, not here.)
    });

    const runnable = pipeline as Effect.Effect<void>;
    return Effect.runPromise(runnable).catch((error: unknown) => {
      this.logger.error(
        () =>
          `[WorkerCoordinator] Topology initialization failed: ${formattedError(error)}`,
      );
      if (
        typeof process.exit === 'function' &&
        !process.env.APEX_LS_DISABLE_WORKER_TOPOLOGY_EXIT
      ) {
        this.logger.error(
          () => '[WorkerCoordinator] Exiting process due to topology failure',
        );
        process.exit(1);
      }
    });
  }

  private getDocumentTextForWorker(uri: string): string | undefined {
    const doc = this.documents.get(uri);
    return doc?.getText();
  }

  /**
   * Register the hover handler (only when capability is enabled)
   */
  private registerHoverHandler(): void {
    this.logger.debug('Registering hover handler');

    // Check if hover handler is already registered
    if (this.hoverHandlerRegistered) {
      return;
    }

    // Check if hover capability is enabled
    const capabilities =
      LSPConfigurationManager.getInstance().getCapabilities();
    if (!capabilities.hoverProvider) {
      this.logger.debug(
        '⚠️ Hover handler not registered (hoverProvider capability disabled)',
      );
      return;
    }

    this.connection.onHover(
      async (
        params: HoverParams,
        token: CancellationToken,
      ): Promise<Hover | null> =>
        this.handleLspRequest(
          LSP_SPAN_NAMES.HOVER,
          'textDocument/hover',
          params,
          (p) => LSPQueueManager.getInstance().submitHoverRequest(p, token),
          null,
          {
            'document.position': `${params.position.line}:${params.position.character}`,
          },
        ),
    );

    this.hoverHandlerRegistered = true;
    this.logger.debug(
      () => '✅ Hover handler registered (hoverProvider capability enabled)',
    );
  }
}
