/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { vi } from 'vitest';
import {
  DocumentStateCache,
  DocumentState,
  getDocumentStateCache,
} from '../../src/services/DocumentStateCache';

// Mock getLogger to avoid console output during tests
vi.mock('@salesforce/apex-lsp-shared', async () => ({
  ...(await vi.importActual('@salesforce/apex-lsp-shared')),
  getLogger: vi.fn(() => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    log: vi.fn(),
  })),
}));

describe('DocumentStateCache', () => {
  let cache: DocumentStateCache;

  beforeEach(() => {
    cache = new DocumentStateCache(10); // Small cache for testing
    vi.clearAllMocks();
  });

  describe('constructor', () => {
    it('should create a cache with default size when no size specified', () => {
      const defaultCache = new DocumentStateCache();
      expect(defaultCache).toBeDefined();
      expect(defaultCache.size()).toBe(0);
    });

    it('should create a cache with specified max size', () => {
      const sizedCache = new DocumentStateCache(50);
      expect(sizedCache).toBeDefined();
      expect(sizedCache.size()).toBe(0);
    });
  });

  describe('get and set', () => {
    it('should cache and retrieve parse results', () => {
      const uri = 'file:///test.cls';
      const version = 1;
      const result: DocumentState = {
        diagnostics: [],
        documentVersion: version,
        timestamp: Date.now(),
        documentLength: 100,
        symbolsIndexed: false,
      };

      cache.set(uri, result);
      const retrieved = cache.get(uri, version);

      expect(retrieved).not.toBeNull();
      expect(retrieved?.documentVersion).toBe(version);
    });

    it('should return null when version does not match', () => {
      const uri = 'file:///test.cls';
      const result: DocumentState = {
        diagnostics: [],
        documentVersion: 1,
        timestamp: Date.now(),
        documentLength: 100,
        symbolsIndexed: false,
      };

      cache.set(uri, result);
      const retrieved = cache.get(uri, 2); // Different version

      expect(retrieved).toBeNull();
    });

    it('should return null when URI is not cached', () => {
      const retrieved = cache.get('file:///nonexistent.cls', 1);
      expect(retrieved).toBeNull();
    });
  });

  describe('diagnostic freshness', () => {
    const uri = 'file:///freshness.cls';

    const addParserState = (version = 1) => {
      cache.merge(uri, {
        diagnostics: [],
        documentVersion: version,
        documentLength: 10,
      });
      expect(
        cache.recordDiagnosticState(
          uri,
          {
            sourceVersion: version,
            completeness: 'parser',
            outstandingPrerequisites: ['symbol-enrichment'],
            invalidationReason: 'prerequisite-pending',
          },
          [],
        ),
      ).toBe(true);
    };

    it('returns semantic diagnostics only for the matching source and graph revision', () => {
      addParserState();
      expect(cache.recordSemanticDiagnostics(uri, 1, 4, [])).toBe(true);

      expect(cache.getFreshSemanticDiagnostics(uri, 1, 4)).toEqual([]);
      expect(cache.getFreshSemanticDiagnostics(uri, 1, 5)).toBeNull();
      expect(cache.getFreshSemanticDiagnostics(uri, 2, 4)).toBeNull();
    });

    it('rejects a stale semantic completion after a newer graph result', () => {
      addParserState();
      expect(cache.recordSemanticDiagnostics(uri, 1, 5, [])).toBe(true);

      expect(cache.recordSemanticDiagnostics(uri, 1, 4, [])).toBe(false);
      expect(
        cache.getCurrentState(uri)?.diagnosticState?.semanticGraphRevision,
      ).toBe(5);
    });

    it('clears semantic diagnostics when newer source text is merged', () => {
      addParserState();
      expect(cache.recordSemanticDiagnostics(uri, 1, 2, [])).toBe(true);

      cache.merge(uri, { documentVersion: 2, documentLength: 12 });

      expect(cache.getCurrentState(uri)?.semanticDiagnostics).toBeUndefined();
      expect(cache.getCurrentState(uri)?.diagnosticState).toBeUndefined();
    });

    it('does not relabel prior parser diagnostics after a metadata-only version merge', async () => {
      const diagnostics = [
        {
          range: {
            start: { line: 0, character: 0 },
            end: { line: 0, character: 1 },
          },
          message: 'Syntax error from version 1',
        },
      ];
      cache.merge(uri, {
        diagnostics,
        documentVersion: 1,
        documentLength: 10,
      });

      cache.merge(uri, { documentVersion: 2, documentLength: 12 });

      expect(cache.getDiagnostics(uri, 2)).toBeNull();
      await expect(cache.waitForDiagnostics(uri, 2, 0)).resolves.toBeNull();
    });

    it('does not let an older document-state merge replace current source', () => {
      cache.merge(uri, { documentVersion: 2, documentLength: 12 });
      cache.merge(uri, { documentVersion: 1, documentLength: 10 });

      expect(cache.getCurrentState(uri)?.documentVersion).toBe(2);
    });

    it('resolves an event-driven diagnostic waiter for the matching source version', async () => {
      const pending = cache.waitForDiagnostics(uri, 1, 1_000);

      cache.merge(uri, {
        diagnostics: [],
        documentVersion: 1,
        documentLength: 10,
      });

      await expect(pending).resolves.toEqual({
        diagnostics: [],
        diagnosticState: undefined,
      });
    });

    it('does not resolve a diagnostic waiter with another source version', async () => {
      vi.useFakeTimers();
      try {
        const pending = cache.waitForDiagnostics(uri, 2, 100);

        cache.merge(uri, {
          diagnostics: [],
          documentVersion: 1,
          documentLength: 10,
        });
        await vi.advanceTimersByTimeAsync(100);

        await expect(pending).resolves.toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('LRU eviction', () => {
    it('should evict oldest entry when cache is full', () => {
      const maxSize = 3;

      // Create a cache with size 3 for this test
      const testCache = new DocumentStateCache(3);

      // Fill cache to capacity
      for (let i = 0; i < maxSize; i++) {
        const result: DocumentState = {
          diagnostics: [],
          documentVersion: 1,
          timestamp: Date.now() - (maxSize - i) * 1000, // Different timestamps
          documentLength: 100,
          symbolsIndexed: false,
        };
        testCache.set(`file:///test${i}.cls`, result);
      }

      expect(testCache.size()).toBe(maxSize);

      // Verify oldest entry exists before eviction
      expect(testCache.has('file:///test0.cls')).toBe(true);

      // Add another entry - should evict oldest
      const newResult: DocumentState = {
        diagnostics: [],
        documentVersion: 1,
        timestamp: Date.now(),
        documentLength: 100,
        symbolsIndexed: false,
      };

      const evictionsBefore = testCache.getStats().evictions;
      testCache.set('file:///test10.cls', newResult);

      // Verify eviction happened - oldest entry should be gone
      expect(testCache.has('file:///test0.cls')).toBe(false);
      // New entry should be present
      expect(testCache.has('file:///test10.cls')).toBe(true);
      // Cache size should remain at maxSize
      expect(testCache.size()).toBe(maxSize);

      const stats = testCache.getStats();
      expect(stats.evictions).toBe(evictionsBefore + 1);
    });

    it('should not evict when updating existing entry', () => {
      const uri = 'file:///test.cls';
      const result1: DocumentState = {
        diagnostics: [],
        documentVersion: 1,
        timestamp: Date.now(),
        documentLength: 100,
        symbolsIndexed: false,
      };

      cache.set(uri, result1);
      expect(cache.size()).toBe(1);

      const result2: DocumentState = {
        diagnostics: [],
        documentVersion: 2,
        timestamp: Date.now(),
        documentLength: 100,
        symbolsIndexed: false,
      };

      cache.set(uri, result2);
      expect(cache.size()).toBe(1); // No new entry, just updated
    });
  });

  describe('invalidate', () => {
    it('should remove specific cache entry', () => {
      const uri = 'file:///test.cls';
      const result: DocumentState = {
        diagnostics: [],
        documentVersion: 1,
        timestamp: Date.now(),
        documentLength: 100,
        symbolsIndexed: false,
      };

      cache.set(uri, result);
      expect(cache.size()).toBe(1);

      cache.invalidate(uri);
      expect(cache.size()).toBe(0);
      expect(cache.get(uri, 1)).toBeNull();
    });

    it('should increment invalidation count', () => {
      const uri = 'file:///test.cls';
      const result: DocumentState = {
        diagnostics: [],
        documentVersion: 1,
        timestamp: Date.now(),
        documentLength: 100,
        symbolsIndexed: false,
      };

      cache.set(uri, result);
      cache.invalidate(uri);

      const stats = cache.getStats();
      expect(stats.invalidations).toBe(1);
    });
  });

  describe('clear', () => {
    it('should remove all cache entries', () => {
      for (let i = 0; i < 5; i++) {
        const result: DocumentState = {
          diagnostics: [],
          documentVersion: 1,
          timestamp: Date.now(),
          documentLength: 100,
          symbolsIndexed: false,
        };
        cache.set(`file:///test${i}.cls`, result);
      }

      expect(cache.size()).toBe(5);
      cache.clear();
      expect(cache.size()).toBe(0);
    });

    it('should increment eviction count', () => {
      for (let i = 0; i < 5; i++) {
        const result: DocumentState = {
          diagnostics: [],
          documentVersion: 1,
          timestamp: Date.now(),
          documentLength: 100,
          symbolsIndexed: false,
        };
        cache.set(`file:///test${i}.cls`, result);
      }

      cache.clear();
      const stats = cache.getStats();
      expect(stats.evictions).toBe(5);
    });
  });

  describe('getStats', () => {
    it('should track cache hits and misses', () => {
      const uri = 'file:///test.cls';
      const result: DocumentState = {
        diagnostics: [],
        documentVersion: 1,
        timestamp: Date.now(),
        documentLength: 100,
        symbolsIndexed: false,
      };

      // Set and retrieve (hit)
      cache.set(uri, result);
      cache.get(uri, 1);

      // Miss (different version)
      cache.get(uri, 2);

      // Miss (not cached)
      cache.get('file:///nonexistent.cls', 1);

      const stats = cache.getStats();
      expect(stats.hits).toBe(1);
      expect(stats.misses).toBe(2);
      expect(stats.hitRate).toBeCloseTo(0.33, 2);
    });

    it('should track cache size and utilization', () => {
      for (let i = 0; i < 5; i++) {
        const result: DocumentState = {
          diagnostics: [],
          documentVersion: 1,
          timestamp: Date.now(),
          documentLength: 100,
          symbolsIndexed: false,
        };
        cache.set(`file:///test${i}.cls`, result);
      }

      const stats = cache.getStats();
      expect(stats.cacheSize).toBe(5);
      expect(stats.maxSize).toBe(10);
      expect(stats.utilization).toBe(0.5);
    });
  });

  describe('has', () => {
    it('should return true when URI is cached', () => {
      const uri = 'file:///test.cls';
      const result: DocumentState = {
        diagnostics: [],
        documentVersion: 1,
        timestamp: Date.now(),
        documentLength: 100,
        symbolsIndexed: false,
      };

      cache.set(uri, result);
      expect(cache.has(uri)).toBe(true);
    });

    it('should return false when URI is not cached', () => {
      expect(cache.has('file:///nonexistent.cls')).toBe(false);
    });
  });

  describe('getDocumentStateCache singleton', () => {
    it('should return the same instance on multiple calls', () => {
      const instance1 = getDocumentStateCache();
      const instance2 = getDocumentStateCache();

      expect(instance1).toBe(instance2);
    });

    it('should use default max size when not specified', () => {
      const instance = getDocumentStateCache();
      const stats = instance.getStats();

      expect(stats.maxSize).toBe(100);
    });

    it('should use default max size on first call', () => {
      // Singleton instance is created with default size
      const instance = getDocumentStateCache();
      const stats = instance.getStats();

      // Default size is 100 per the getDocumentStateCache implementation
      expect(stats.maxSize).toBe(100);
    });
  });

  describe('integration scenarios', () => {
    it('should handle version-based cache invalidation correctly', () => {
      const uri = 'file:///test.cls';

      // Set version 1
      const result1: DocumentState = {
        diagnostics: [],
        documentVersion: 1,
        timestamp: Date.now(),
        documentLength: 100,
        symbolsIndexed: false,
      };
      cache.set(uri, result1);

      // Version 1 should hit
      expect(cache.get(uri, 1)).not.toBeNull();

      // Version 2 should miss (document was edited)
      expect(cache.get(uri, 2)).toBeNull();

      // Update to version 2
      const result2: DocumentState = {
        diagnostics: [],
        documentVersion: 2,
        timestamp: Date.now(),
        documentLength: 150,
        symbolsIndexed: false,
      };
      cache.set(uri, result2);

      // Version 2 should hit, version 1 should miss
      expect(cache.get(uri, 2)).not.toBeNull();
      expect(cache.get(uri, 1)).toBeNull();
    });

    it('should maintain cache stats across multiple operations', () => {
      const uri = 'file:///test.cls';

      for (let version = 1; version <= 5; version++) {
        const result: DocumentState = {
          diagnostics: [],
          documentVersion: version,
          timestamp: Date.now(),
          documentLength: 100,
          symbolsIndexed: false,
        };

        // Set version
        cache.set(uri, result);

        // Miss on previous version, hit on current
        if (version > 1) {
          expect(cache.get(uri, version - 1)).toBeNull();
        }
        expect(cache.get(uri, version)).not.toBeNull();
      }

      const stats = cache.getStats();
      expect(stats.hits).toBe(5);
      expect(stats.misses).toBeGreaterThanOrEqual(4); // At least version mismatches
    });
  });

  describe('symbolsIndexed field', () => {
    it('should default symbolsIndexed to false for new entries', () => {
      const uri = 'file:///test.cls';
      const result: DocumentState = {
        diagnostics: [],
        documentVersion: 1,
        timestamp: Date.now(),
        documentLength: 100,
        symbolsIndexed: false,
      };

      cache.set(uri, result);
      const retrieved = cache.get(uri, 1);

      expect(retrieved).not.toBeNull();
      expect(retrieved?.symbolsIndexed).toBe(false);
    });

    it('should preserve symbolsIndexed when merging if not explicitly overridden', () => {
      const uri = 'file:///test.cls';
      const initial: DocumentState = {
        diagnostics: [],
        documentVersion: 1,
        timestamp: Date.now(),
        documentLength: 100,
        symbolsIndexed: true,
      };

      cache.set(uri, initial);

      // Merge without specifying symbolsIndexed
      cache.merge(uri, {
        diagnostics: [],
      });

      const retrieved = cache.get(uri, 1);
      expect(retrieved).not.toBeNull();
      expect(retrieved?.symbolsIndexed).toBe(true); // Should preserve true
    });

    it('should update symbolsIndexed when explicitly set in merge', () => {
      const uri = 'file:///test.cls';
      const initial: DocumentState = {
        diagnostics: [],
        documentVersion: 1,
        timestamp: Date.now(),
        documentLength: 100,
        symbolsIndexed: false,
      };

      cache.set(uri, initial);

      // Merge with explicit symbolsIndexed: true
      cache.merge(uri, {
        symbolsIndexed: true,
      });

      const retrieved = cache.get(uri, 1);
      expect(retrieved).not.toBeNull();
      expect(retrieved?.symbolsIndexed).toBe(true);
    });

    it('should default symbolsIndexed to false for new entries created via merge', () => {
      const uri = 'file:///test.cls';

      // Merge into non-existent entry
      cache.merge(uri, {
        documentVersion: 1,
        documentLength: 100,
      });

      const retrieved = cache.get(uri, 1);
      expect(retrieved).not.toBeNull();
      expect(retrieved?.symbolsIndexed).toBe(false); // Should default to false
    });

    it('should allow setting symbolsIndexed to true in new entry via merge', () => {
      const uri = 'file:///test.cls';

      // Merge into non-existent entry with explicit symbolsIndexed
      cache.merge(uri, {
        documentVersion: 1,
        documentLength: 100,
        symbolsIndexed: true,
      });

      const retrieved = cache.get(uri, 1);
      expect(retrieved).not.toBeNull();
      expect(retrieved?.symbolsIndexed).toBe(true);
    });
  });

  describe('getParseTree', () => {
    it('should return parse tree when merge includes parseTree', () => {
      const uri = 'file:///test.cls';
      const version = 1;
      const mockParseTree = { type: 'CompilationUnitContext' };

      cache.merge(uri, {
        documentVersion: version,
        documentLength: 100,
        parseTree: mockParseTree,
      });

      const retrieved = cache.getParseTree(uri, version);
      expect(retrieved).toBe(mockParseTree);
    });

    it('should return null when parseTree not cached', () => {
      const uri = 'file:///test.cls';
      cache.merge(uri, {
        documentVersion: 1,
        documentLength: 100,
      });

      expect(cache.getParseTree(uri, 1)).toBeNull();
    });

    it('should return null when version does not match', () => {
      const uri = 'file:///test.cls';
      const mockParseTree = { type: 'CompilationUnitContext' };
      cache.merge(uri, {
        documentVersion: 1,
        documentLength: 100,
        parseTree: mockParseTree,
      });

      expect(cache.getParseTree(uri, 2)).toBeNull();
    });
  });
});
