/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { HashMap } from 'data-structure-typed';
import { FoldingRange } from '@salesforce/apex-lsp-parser-ast';
import { getLogger } from '@salesforce/apex-lsp-shared';
import { Diagnostic } from 'vscode-languageserver-protocol';

/**
 * Type for parse tree (from @apexdevtools/apex-parser)
 * Using any to avoid direct dependency on parser package in this service layer
 */
type ParseTree = any; // CompilationUnitContext | TriggerUnitContext | BlockContext

/**
 * Detail level for layered symbol collection
 */
export type SymbolCollectionLevel =
  'public-api' | 'protected' | 'private' | 'full';

/**
 * How much of a document's diagnostic result is supported by the current
 * parser and semantic graph snapshot.
 */
export type DiagnosticCompleteness =
  'parser' | 'partial' | 'complete' | 'blocked';

/**
 * Parser-owned prerequisite categories that can keep semantic diagnostics from
 * being complete. This deliberately describes known missing state rather than
 * trying to recover it from source text.
 */
export type DiagnosticPrerequisite =
  | 'symbol-table'
  | 'symbol-enrichment'
  | 'cross-file-resolution'
  | 'artifact-loading'
  | 'workspace-loading';

export type DiagnosticInvalidationReason =
  | 'source-changed'
  | 'graph-changed'
  | 'prerequisite-pending'
  | 'prerequisite-blocked'
  | 'superseded';

/**
 * Freshness metadata for a diagnostic result. Parser diagnostics and semantic
 * diagnostics are intentionally separate: parser output remains usable while
 * semantic work is pending, but is never represented as a complete result.
 */
export interface DiagnosticState {
  readonly sourceVersion: number;
  readonly parserDiagnosticRevision: number;
  readonly semanticGraphRevision?: number;
  readonly completeness: DiagnosticCompleteness;
  readonly invalidationReason?: DiagnosticInvalidationReason;
  readonly outstandingPrerequisites?: readonly DiagnosticPrerequisite[];
  /** Validators deferred because this parser-owned semantic snapshot lacked their prerequisites. */
  readonly deferredValidatorNames?: readonly string[];
}

export interface CachedDiagnostics {
  readonly diagnostics: Diagnostic[];
  readonly diagnosticState?: DiagnosticState;
}

/**
 * Document state with version tracking and indexing status
 *
 * This cache supports results from different listener types using optional fields.
 * Callers should check which fields are present before use.
 *
 * - ApexSymbolCollectorListener results: diagnostics field (SymbolTable stored in ApexSymbolManager)
 * - ApexFoldingRangeListener results: foldingRanges field
 * - Layered compilation: parseTree, symbolCollectionLevel, listenersApplied, contentHash fields
 *
 * The cache acts as a "todo list" for each file/version, tracking what work has been done.
 * Note: SymbolTable instances are stored in ApexSymbolManager, not in this cache.
 */
export interface DocumentState {
  // ApexSymbolCollectorListener results (optional)
  // Note: symbolTable is NOT stored here - it's in ApexSymbolManager
  diagnostics?: Diagnostic[];
  /** Thorough semantic diagnostics, valid only with {@link diagnosticState}. */
  semanticDiagnostics?: Diagnostic[];
  diagnosticState?: DiagnosticState;

  // ApexFoldingRangeListener results (optional)
  foldingRanges?: FoldingRange[];
  /** Exact source snapshot used to calculate {@link foldingRanges}. */
  foldingContent?: string;

  // Layered compilation support (optional)
  parseTree?: ParseTree; // Cached parse tree for reuse across listeners
  contentHash?: string; // Hash of file content for parse tree invalidation
  symbolCollectionLevel?: SymbolCollectionLevel;
  listenersApplied?: string[]; // Track which listeners were applied

  // Common metadata
  documentVersion: number;
  timestamp: number;
  documentLength: number;

  // Symbol indexing state
  symbolsIndexed: boolean;

  // Enrichment failure tracking: set when compileLayered throws so callers can avoid
  // redundant re-enrichment attempts. Cleared automatically when the document version changes.
  enrichmentFailed?: boolean;
}

/**
 * Document state cache with version-based invalidation
 * Uses document.version as the cache key for perfect cache hit/miss detection
 */
export class DocumentStateCache {
  private readonly logger = getLogger();
  private readonly cache = new HashMap<string, DocumentState>();
  private readonly diagnosticWaiters = new Map<
    string,
    Set<(result: CachedDiagnostics | null) => void>
  >();
  private readonly maxSize: number;
  private diagnosticRevision = 0;
  private stats = {
    hits: 0,
    misses: 0,
    invalidations: 0,
    evictions: 0,
  };

  constructor(maxSize: number = 100) {
    this.maxSize = maxSize;
  }

  /**
   * Get cached parse result for a document if version matches
   * @param uri Document URI
   * @param version Document version number
   * @returns Cached result if version matches, null otherwise
   */
  get(uri: string, version: number): DocumentState | null {
    const cached = this.cache.get(uri);

    // Version-based invalidation: only return if versions match
    if (cached && cached.documentVersion === version) {
      this.stats.hits++;
      this.logger.debug(
        () =>
          `Cache HIT for ${uri} (version ${version}) - ${this.getStats().hitRate.toFixed(2)}% hit rate`,
      );
      return cached;
    }

    if (cached) {
      this.stats.misses++;
      this.logger.debug(
        () =>
          `Cache MISS for ${uri} (cached: ${cached.documentVersion}, requested: ${version})`,
      );
    } else {
      this.stats.misses++;
      this.logger.debug(() => `Cache MISS for ${uri} (not cached)`);
    }

    return null;
  }

  /**
   * Get cached diagnostics for a document if version matches
   * @param uri Document URI
   * @param version Document version number
   * @returns Cached diagnostics if version matches, null otherwise
   * @deprecated Use getDiagnostics() instead. This method is kept for backward compatibility.
   */
  getSymbolResult(uri: string, version: number): CachedDiagnostics | null {
    return this.getDiagnostics(uri, version);
  }

  /**
   * Get cached diagnostics for a document if version matches
   * @param uri Document URI
   * @param version Document version number
   * @returns Cached diagnostics if version matches, null otherwise
   */
  getDiagnostics(uri: string, version: number): CachedDiagnostics | null {
    const cached = this.get(uri, version);
    if (cached?.diagnostics !== undefined) {
      return {
        diagnostics: cached.diagnostics,
        diagnosticState: cached.diagnosticState,
      };
    }
    return null;
  }

  /**
   * Await parser diagnostics produced by an in-flight document lifecycle
   * operation. This is an event-driven counterpart to the old diagnostic cache
   * polling: callers either receive the exact version's parser snapshot or a
   * bounded null result and can compile a stable parser-owned fallback.
   */
  waitForDiagnostics(
    uri: string,
    version: number,
    timeoutMs: number,
  ): Promise<CachedDiagnostics | null> {
    const cached = this.getDiagnostics(uri, version);
    if (cached) return Promise.resolve(cached);

    const key = this.diagnosticWaiterKey(uri, version);
    return new Promise((resolve) => {
      const waiter = (result: CachedDiagnostics | null) => {
        clearTimeout(timeout);
        resolve(result);
      };
      const timeout = setTimeout(() => {
        const pendingWaiters = this.diagnosticWaiters.get(key);
        pendingWaiters?.delete(waiter);
        if (pendingWaiters?.size === 0) {
          this.diagnosticWaiters.delete(key);
        }
        resolve(null);
      }, timeoutMs);
      const waiters = this.diagnosticWaiters.get(key) ?? new Set();
      waiters.add(waiter);
      this.diagnosticWaiters.set(key, waiters);

      // Recheck after registration so a synchronous cache update between the
      // initial lookup and waiter registration cannot strand this request.
      const afterRegistration = this.getDiagnostics(uri, version);
      if (afterRegistration) {
        this.resolveDiagnosticWaiters(uri, version, afterRegistration);
      }
    });
  }

  /**
   * Return cached semantic diagnostics only when they were calculated for this
   * exact source and symbol-manager graph revision.
   */
  getFreshSemanticDiagnostics(
    uri: string,
    sourceVersion: number,
    semanticGraphRevision: number | undefined,
  ): Diagnostic[] | null {
    const cached = this.get(uri, sourceVersion);
    const state = cached?.diagnosticState;
    if (
      semanticGraphRevision === undefined ||
      !cached ||
      state?.completeness !== 'complete' ||
      state.sourceVersion !== sourceVersion ||
      state.semanticGraphRevision !== semanticGraphRevision ||
      cached.semanticDiagnostics === undefined
    ) {
      return null;
    }
    return cached.semanticDiagnostics;
  }

  /**
   * Record a parser-only or incomplete result for the current source. A newer
   * source version always supersedes its predecessor's semantic result.
   */
  recordDiagnosticState(
    uri: string,
    state: Omit<DiagnosticState, 'parserDiagnosticRevision'>,
    parserDiagnostics?: Diagnostic[],
  ): boolean {
    const existing = this.cache.get(uri);
    if (!existing || existing.documentVersion !== state.sourceVersion) {
      return false;
    }

    this.diagnosticRevision++;
    this.cache.set(uri, {
      ...existing,
      diagnostics: parserDiagnostics ?? existing.diagnostics,
      semanticDiagnostics:
        state.completeness === 'complete'
          ? existing.semanticDiagnostics
          : undefined,
      diagnosticState: {
        ...state,
        parserDiagnosticRevision: this.diagnosticRevision,
      },
      timestamp: Date.now(),
    });
    return true;
  }

  /**
   * Cache thorough semantic diagnostics only if the source and graph snapshot
   * that produced them are still current. This is the stale async completion
   * guard: an older graph result cannot overwrite a newer graph state.
   */
  recordSemanticDiagnostics(
    uri: string,
    sourceVersion: number,
    semanticGraphRevision: number | undefined,
    diagnostics: Diagnostic[],
  ): boolean {
    const existing = this.cache.get(uri);
    if (
      !existing ||
      semanticGraphRevision === undefined ||
      existing.documentVersion !== sourceVersion ||
      existing.diagnosticState?.sourceVersion !== sourceVersion ||
      (existing.diagnosticState.semanticGraphRevision !== undefined &&
        existing.diagnosticState.semanticGraphRevision > semanticGraphRevision)
    ) {
      return false;
    }

    this.cache.set(uri, {
      ...existing,
      semanticDiagnostics: diagnostics,
      diagnosticState: {
        sourceVersion,
        parserDiagnosticRevision:
          existing.diagnosticState.parserDiagnosticRevision,
        semanticGraphRevision,
        completeness: 'complete',
      },
      timestamp: Date.now(),
    });
    return true;
  }

  /**
   * Get cached folding range result for a document if version and source
   * content match. Versions can restart at 1 after close/reopen; folding is a
   * syntactic transport feature, so this comparison never infers semantics.
   * @param uri Document URI
   * @param version Document version number
   * @returns Cached folding range result if version matches and folding data exists, null otherwise
   */
  getFoldingRangeResult(
    uri: string,
    version: number,
    content: string,
  ): { foldingRanges: FoldingRange[] } | null {
    const cached = this.get(uri, version);
    if (cached?.foldingRanges && cached.foldingContent === content) {
      return { foldingRanges: cached.foldingRanges };
    }
    return null;
  }

  /**
   * Get cached parse tree for a document if version and content hash match
   * @param uri Document URI
   * @param version Document version number
   * @param contentHash Hash of file content (optional, for validation)
   * @returns Cached parse tree if version matches and content hash matches (if provided), null otherwise
   */
  getParseTree(
    uri: string,
    version: number,
    contentHash?: string,
  ): ParseTree | null {
    const cached = this.get(uri, version);
    if (cached?.parseTree) {
      // If contentHash provided, validate it matches
      if (
        contentHash &&
        cached.contentHash &&
        cached.contentHash !== contentHash
      ) {
        this.logger.debug(
          () =>
            `Parse tree cache invalidated for ${uri}: content hash mismatch ` +
            `(cached: ${cached.contentHash}, provided: ${contentHash})`,
        );
        return null;
      }
      return cached.parseTree;
    }
    return null;
  }

  /**
   * Mark enrichment as failed for this URI. Subsequent enrichment attempts will be skipped
   * until the document version changes (which clears the cache entry via merge/set).
   */
  markEnrichmentFailed(uri: string): void {
    const existing = this.cache.get(uri);
    if (existing) {
      this.cache.set(uri, { ...existing, enrichmentFailed: true });
      this.logger.debug(() => `Marked enrichment as failed for ${uri}`);
    }
  }

  /**
   * Returns true if a previous enrichment attempt for this URI failed.
   * Callers should skip re-enrichment when true (until the file changes).
   */
  hasEnrichmentFailed(uri: string): boolean {
    return this.cache.get(uri)?.enrichmentFailed === true;
  }

  /**
   * Get the collection level of symbols in the cached document state.
   * @param uri Document URI
   * @param version Document version number
   * @returns The collection level if available, undefined otherwise
   */
  getSymbolCollectionLevel(
    uri: string,
    version: number,
  ): SymbolCollectionLevel | undefined {
    const cached = this.get(uri, version);
    return cached?.symbolCollectionLevel;
  }

  /**
   * Check if a specific symbol collection level has been applied to the cached document.
   * @param uri Document URI
   * @param version Document version number
   * @param level The symbol collection level to check
   * @returns True if the collection level has been applied or exceeded
   */
  hasSymbolCollectionLevel(
    uri: string,
    version: number,
    level: SymbolCollectionLevel,
  ): boolean {
    const cached = this.get(uri, version);
    if (!cached?.symbolCollectionLevel) {
      return false;
    }

    const levelOrder: Record<SymbolCollectionLevel, number> = {
      'public-api': 1,
      protected: 2,
      private: 3,
      full: 4,
    };

    const cachedLevel = levelOrder[cached.symbolCollectionLevel] || 0;
    const requestedLevel = levelOrder[level] || 0;

    return cachedLevel >= requestedLevel;
  }

  /**
   * Store parse result in cache with document version
   * Implements LRU eviction when cache is full
   * @param uri Document URI
   * @param result Parse result to cache
   */
  set(uri: string, result: DocumentState): void {
    // If cache is full and this URI is not already cached, evict oldest entry
    if (this.cache.size >= this.maxSize && !this.cache.has(uri)) {
      this.logger.debug(
        () =>
          `Cache full (${this.cache.size}/${this.maxSize}), evicting oldest entry`,
      );
      this.evictOldest();
    }

    this.cache.set(uri, result);
    this.resolveDiagnosticWaiters(
      uri,
      result.documentVersion,
      result.diagnostics === undefined
        ? null
        : {
            diagnostics: result.diagnostics,
            diagnosticState: result.diagnosticState,
          },
    );
    this.logger.debug(
      () =>
        `Cached document state for ${uri} (version ${result.documentVersion}) - ` +
        `size: ${this.cache.size}/${this.maxSize} - ` +
        `symbolsIndexed: ${result.symbolsIndexed}`,
    );
  }

  /**
   * Merge new parse result data with existing cache entry
   * Preserves existing data while adding new data
   * @param uri Document URI
   * @param newData New data to merge into existing cache entry
   */
  merge(uri: string, newData: Partial<DocumentState>): void {
    const existing = this.cache.get(uri);

    if (existing) {
      if (
        newData.documentVersion !== undefined &&
        newData.documentVersion < existing.documentVersion
      ) {
        const incomingVersion = newData.documentVersion;
        const currentVersion = existing.documentVersion;
        this.logger.debug(
          () =>
            `Rejected stale document state for ${uri} ` +
            `(incoming version ${incomingVersion}, current ${currentVersion})`,
        );
        return;
      }
      const versionChanged =
        newData.documentVersion !== undefined &&
        newData.documentVersion !== existing.documentVersion;

      // Merge with existing data
      const merged: DocumentState = {
        ...existing,
        ...newData,
        // Always update timestamp when merging
        timestamp: Date.now(),
        // Preserve symbolsIndexed unless explicitly overridden
        symbolsIndexed:
          newData.symbolsIndexed !== undefined
            ? newData.symbolsIndexed
            : existing.symbolsIndexed,
        // Clear enrichmentFailed when a new document version arrives
        enrichmentFailed: versionChanged
          ? false
          : (newData.enrichmentFailed ?? existing.enrichmentFailed),
        // A parser snapshot for new source text invalidates any semantic result
        // produced for the prior source version. Metadata-only lifecycle merges
        // must not relabel parser diagnostics from the prior source as current.
        diagnostics: versionChanged
          ? newData.diagnostics
          : (newData.diagnostics ?? existing.diagnostics),
        semanticDiagnostics: versionChanged
          ? undefined
          : (newData.semanticDiagnostics ?? existing.semanticDiagnostics),
        diagnosticState: versionChanged
          ? undefined
          : (newData.diagnosticState ?? existing.diagnosticState),
      };

      this.cache.set(uri, merged);
      this.resolveDiagnosticWaiters(
        uri,
        merged.documentVersion,
        merged.diagnostics === undefined
          ? null
          : {
              diagnostics: merged.diagnostics,
              diagnosticState: merged.diagnosticState,
            },
      );
      this.logger.debug(
        () =>
          'Merged document state for ' +
          `${uri} (version ${merged.documentVersion}) - ` +
          `size: ${this.cache.size}/${this.maxSize} - ` +
          `symbolsIndexed: ${merged.symbolsIndexed}`,
      );
    } else {
      // No existing entry, create new one with defaults
      const newEntry: DocumentState = {
        documentVersion: newData.documentVersion!,
        timestamp: Date.now(),
        documentLength: newData.documentLength!,
        symbolsIndexed: newData.symbolsIndexed ?? false, // Default to false for new entries
        ...newData,
      };

      this.set(uri, newEntry);
    }
  }

  /**
   * Evict the oldest cache entry (LRU eviction)
   */
  private evictOldest(): void {
    if (this.cache.size === 0) return;

    // Find the oldest entry by timestamp
    let oldestKey: string | undefined;
    let oldestTimestamp = Number.MAX_SAFE_INTEGER;

    for (const [key, value] of this.cache.entries()) {
      if (!value) continue;
      if (value.timestamp < oldestTimestamp) {
        oldestTimestamp = value.timestamp;
        oldestKey = key;
      }
    }

    if (oldestKey) {
      this.cache.delete(oldestKey);
      this.stats.evictions++;
      this.logger.debug(() => `Evicted oldest cache entry: ${oldestKey}`);
    }
  }

  /**
   * Invalidate cache for a specific document (by URI)
   * @param uri Document URI
   */
  invalidate(uri: string): void {
    if (this.cache.delete(uri)) {
      this.stats.invalidations++;
      this.logger.debug(() => `Invalidated cache for ${uri}`);
    }
  }

  /**
   * Clear all cached parse results
   */
  clear(): void {
    const count = this.cache.size;
    this.cache.clear();
    this.stats.evictions += count;
    this.logger.debug(() => `Cleared entire parse cache (${count} entries)`);
  }

  /**
   * Get cache statistics
   * @returns Cache statistics
   */
  getStats() {
    const total = this.stats.hits + this.stats.misses;
    const hitRate = total > 0 ? this.stats.hits / total : 0;

    return {
      ...this.stats,
      totalRequests: total,
      hitRate,
      cacheSize: this.cache.size,
      maxSize: this.maxSize,
      utilization: this.cache.size / this.maxSize,
    };
  }

  /**
   * Get current cache size
   * @returns Number of cached entries
   */
  size(): number {
    return this.cache.size;
  }

  /**
   * Check if a document is currently cached
   * @param uri Document URI
   * @returns True if document is cached
   */
  has(uri: string): boolean {
    return this.cache.has(uri);
  }

  /**
   * Get the current cached state for a URI without version check.
   * Used by orchestration to coordinate in-flight work per file/version.
   */
  getCurrentState(uri: string): DocumentState | null {
    return this.cache.get(uri) ?? null;
  }

  private diagnosticWaiterKey(uri: string, version: number): string {
    return `${uri}\u0000${version}`;
  }

  private resolveDiagnosticWaiters(
    uri: string,
    version: number,
    result: CachedDiagnostics | null,
  ): void {
    if (!result) return;
    const key = this.diagnosticWaiterKey(uri, version);
    const waiters = this.diagnosticWaiters.get(key);
    if (!waiters) return;
    this.diagnosticWaiters.delete(key);
    for (const waiter of waiters) {
      waiter(result);
    }
  }
}

/**
 * Singleton instance of document state cache
 */
let documentStateCacheInstance: DocumentStateCache | null = null;

/**
 * Get or create the singleton document state cache instance
 * @param maxSize Maximum number of entries to cache (default: 100)
 * @returns Document state cache instance
 */
export function getDocumentStateCache(maxSize?: number): DocumentStateCache {
  if (!documentStateCacheInstance) {
    documentStateCacheInstance = new DocumentStateCache(maxSize || 100);
  }
  return documentStateCacheInstance;
}
