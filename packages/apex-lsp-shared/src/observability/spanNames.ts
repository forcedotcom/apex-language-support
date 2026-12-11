/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

/**
 * Standard LSP span names following OpenTelemetry semantic conventions.
 *
 * Platform-neutral and shared by the Node (`tracing.ts`) and browser
 * (`tracing.browser.ts`) tracing modules so both builds expose the SAME keys.
 * The browser module used to carry its own reduced copy without the
 * `WORKSPACE_*` names; in the web bundle `Effect.withSpan(undefined, …)` then
 * took its data-first overload and every workspace batch failed before ingest
 * ("yield* … is not iterable"), so no workspace file reached the data owner on
 * web (W-23631139).
 */
export const LSP_SPAN_NAMES = {
  // Document lifecycle
  DOCUMENT_OPEN: 'extension.document.open',
  DOCUMENT_CHANGE: 'extension.document.change',
  DOCUMENT_SAVE: 'extension.document.save',
  DOCUMENT_CLOSE: 'extension.document.close',

  // LSP protocol operations
  HOVER: 'extension.command.hover',
  COMPLETION: 'extension.command.completion',
  DEFINITION: 'extension.command.definition',
  IMPLEMENTATION: 'extension.command.implementation',
  REFERENCES: 'extension.command.references',
  RENAME: 'extension.command.rename',
  DOCUMENT_SYMBOL: 'extension.command.documentSymbol',
  TEXT_DOCUMENT_SEMANTIC_TOKENS_FULL: 'lsp.textDocument.semanticTokens.full',
  DIAGNOSTICS: 'extension.command.diagnostics',
  FOLDING_RANGE: 'extension.command.foldingRange',
  CODE_LENS: 'extension.command.codeLens',
  CODE_ACTION: 'extension.command.codeAction',
  EXECUTE_COMMAND: 'extension.command.executeCommand',

  // Custom operations
  FIND_MISSING_ARTIFACT: 'extension.operation.findMissingArtifact',
  RESOLVE_APEXLIB: 'extension.operation.resolveApexlib',
  WORKSPACE_BATCH: 'extension.operation.workspaceBatch',
  PROCESS_BATCHES: 'extension.operation.processBatches',

  // Parser operations
  PARSE: 'extension.parser.parse',
  RESOLVE_SYMBOLS: 'extension.parser.resolveSymbols',

  // Queue operations
  QUEUE_PROCESS: 'extension.queue.process',
  QUEUE_WAIT: 'extension.queue.wait',

  // Workspace load pipeline (coordinator — uses runWithSpan)
  WORKSPACE_LOAD_TOTAL: 'workspace.load.total',
  WORKSPACE_BATCH_DECODE: 'workspace.batch.decode',
  WORKSPACE_BATCH_INGEST_CHUNK: 'workspace.batch.ingestChunk',
  WORKSPACE_BATCH_COMPILE_CHUNK: 'workspace.batch.compileChunk',
  WORKSPACE_CROSS_FILE_ENRICHMENT: 'workspace.crossFileEnrichment',
  COLD_READ_GATE_WAIT: 'coldReadGate.wait',

  // Worker spans (via Effect.fn — names must match exactly)
  WORKER_DATA_OWNER_READ: 'worker.dataOwner.read',
  WORKER_DATA_OWNER_WRITE: 'worker.dataOwner.write',
  WORKER_DATA_OWNER_BATCH_INGEST: 'worker.dataOwner.batchIngest',
  WORKER_DATA_OWNER_QUERY_SYMBOL_SUBSET: 'worker.dataOwner.querySymbolSubset',
  WORKER_DATA_OWNER_UPDATE_SYMBOL_SUBSET: 'worker.dataOwner.updateSymbolSubset',
  WORKER_DATA_OWNER_DRAIN_DEFERRED: 'worker.dataOwner.drainDeferredReferences',
  WORKER_DATA_OWNER_RESOLVE_DEP_URIS: 'worker.dataOwner.resolveDepUris',
  WORKER_DATA_OWNER_RESOLVE_DEPENDENT_URIS:
    'worker.dataOwner.resolveDependentUris',
  WORKER_DATA_OWNER_QUERY_SYMBOL_BY_NAME: 'worker.dataOwner.querySymbolByName',
  WORKER_DATA_OWNER_PEEK_READINESS: 'worker.dataOwner.peekReadiness',
  WORKER_DATA_OWNER_DOCUMENT_OPEN: 'worker.dataOwner.document.open',
  WORKER_DATA_OWNER_DOCUMENT_CHANGE: 'worker.dataOwner.document.change',
  WORKER_DATA_OWNER_DOCUMENT_SAVE: 'worker.dataOwner.document.save',
  WORKER_DATA_OWNER_DOCUMENT_CLOSE: 'worker.dataOwner.document.close',
  WORKER_COMPILATION_COMPILE_DOCUMENT: 'worker.compilation.compileDocument',
  WORKER_COMPILATION_BATCH_COMPILE: 'worker.compilation.batchCompile',
  WORKER_COMPILATION_BATCH_COMPILE_FILE: 'worker.compilation.batchCompile.file',
  WORKER_LSP_REQUEST: 'worker.lspRequest', // suffix is the tag (hover, definition, etc.)

  // Names historically exposed by the browser build only.
  INITIALIZE: 'lsp.initialize',
  WORKSPACE_LOAD: 'lsp.workspace.load',
  TEXT_DOCUMENT_HOVER: 'lsp.textDocument.hover',
  TEXT_DOCUMENT_COMPLETION: 'lsp.textDocument.completion',
  TEXT_DOCUMENT_DEFINITION: 'lsp.textDocument.definition',
  TEXT_DOCUMENT_REFERENCES: 'lsp.textDocument.references',
  TEXT_DOCUMENT_DOCUMENT_SYMBOL: 'lsp.textDocument.documentSymbol',
} as const;
