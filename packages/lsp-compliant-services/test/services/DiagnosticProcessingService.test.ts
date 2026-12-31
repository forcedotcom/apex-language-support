/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import type { Mock } from 'vitest';
import { vi } from 'vitest';
import {
  DiagnosticSeverity,
  DocumentDiagnosticParams,
} from 'vscode-languageserver';
import {
  LoggerInterface,
  getLogger,
  enableConsoleLogging,
  setLogLevel,
} from '@salesforce/apex-lsp-shared';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { readFileSync } from 'fs';
import { join } from 'path';

import { DiagnosticProcessingService } from '../../src/services/DiagnosticProcessingService';
import { ApexStorageManager } from '../../src/storage/ApexStorageManager';
import {
  ApexSymbolManager,
  CompilerService,
  ErrorCodes,
  FullSymbolCollectorListener,
  ResourceLoader,
  STANDARD_APEX_LIBRARY_URI,
  SymbolTable,
} from '@salesforce/apex-lsp-parser-ast';
import { Effect } from 'effect';
import { cleanupTestResources } from '../helpers/test-cleanup';
import { getDocumentStateCache } from '../../src/services/DocumentStateCache';

// Only mock storage - use real implementations for everything else
vi.mock('../../src/storage/ApexStorageManager');

describe('DiagnosticProcessingService', () => {
  let logger: LoggerInterface;
  let mockStorage: any;
  let symbolManager: ApexSymbolManager;
  let service: DiagnosticProcessingService;

  beforeAll(async () => {
    enableConsoleLogging();
    setLogLevel('error');
    (ResourceLoader as any).instance = null;
    const loader = ResourceLoader.getInstance();
    await loader.initialize();
  });

  afterAll(async () => {
    await cleanupTestResources();
  });

  beforeEach(async () => {
    logger = getLogger();

    mockStorage = {
      getDocument: vi.fn(),
    };

    (ApexStorageManager.getInstance as Mock).mockReturnValue({
      getStorage: vi.fn().mockReturnValue(mockStorage),
    });

    // Use real symbol manager
    symbolManager = new ApexSymbolManager();

    // Pre-compile all artifacts so findMissingArtifact is not needed during validation.
    const resourceLoader = ResourceLoader.getInstance();
    const stdlibClasses = ['System/Integer.cls', 'System/String.cls'];
    for (const cls of stdlibClasses) {
      const table = await resourceLoader.getSymbolTable(cls);
      if (table) {
        const uri = `${STANDARD_APEX_LIBRARY_URI}/${cls}`;
        await Effect.runPromise(symbolManager.addSymbolTable(table, uri));
      }
    }
    const compilerService = new CompilerService();
    const fixturesDir = join(__dirname, '../fixtures/classes');
    const testClassContent = readFileSync(
      join(fixturesDir, 'TestClass.cls'),
      'utf8',
    );
    const testClassTable = new SymbolTable();
    const listener = new FullSymbolCollectorListener(testClassTable);
    compilerService.compile(
      testClassContent,
      'file:///TestClass.cls',
      listener,
    );
    await Effect.runPromise(
      symbolManager.addSymbolTable(testClassTable, 'file:///TestClass.cls'),
    );

    // Clear the document state cache to avoid test interference
    const cache = getDocumentStateCache();
    cache.clear();

    service = new DiagnosticProcessingService(logger, symbolManager);
  });

  describe('processDiagnostic', () => {
    it('should return empty array when document not found', async () => {
      const params: DocumentDiagnosticParams = {
        textDocument: { uri: 'file:///test.cls' },
      };

      mockStorage.getDocument.mockResolvedValue(null);

      const result = await service.processDiagnostic(params);

      expect(result).toEqual([]);
    });

    it('should process document and return diagnostics', async () => {
      // Use real fixture with syntax errors
      const fixturesDir = join(__dirname, '../fixtures/classes');
      const syntaxErrorPath = join(fixturesDir, 'SyntaxErrorClass.cls');
      const syntaxErrorContent = readFileSync(syntaxErrorPath, 'utf8');

      const params: DocumentDiagnosticParams = {
        textDocument: { uri: 'file:///SyntaxErrorClass.cls' },
      };

      const document = TextDocument.create(
        'file:///SyntaxErrorClass.cls',
        'apex',
        1,
        syntaxErrorContent,
      );

      mockStorage.getDocument.mockResolvedValue(document);

      // Wait for validators to initialize
      await new Promise((resolve) => setTimeout(resolve, 100));

      const result = await service.processDiagnostic(params);

      // Should have at least one diagnostic (syntax error)
      expect(result).toBeDefined();
      expect(Array.isArray(result)).toBe(true);
      expect(result.length).toBeGreaterThan(0);
      expect(result[0].message).toBeDefined();
    });

    it('skips document-open cache polling when the caller has already gated readiness', async () => {
      const document = TextDocument.create(
        'file:///DiagnosticReady.cls',
        'apex',
        1,
        'public class DiagnosticReady {',
      );
      mockStorage.getDocument.mockResolvedValue(document);
      const cacheLookup = vi.spyOn(getDocumentStateCache(), 'getSymbolResult');

      const result = await service.processDiagnostic(
        { textDocument: { uri: document.uri } },
        { waitForDocumentCache: false },
      );

      expect(result.length).toBeGreaterThan(0);
      expect(cacheLookup).toHaveBeenCalledTimes(1);
    });

    it('should report syntax errors with ErrorCode (not generic SYNTAX_ERROR)', async () => {
      const fixturesDir = join(__dirname, '../fixtures/classes');
      const syntaxErrorPath = join(fixturesDir, 'SyntaxErrorClass.cls');
      const syntaxErrorContent = readFileSync(syntaxErrorPath, 'utf8');

      const params: DocumentDiagnosticParams = {
        textDocument: { uri: 'file:///SyntaxErrorClass.cls' },
      };

      const document = TextDocument.create(
        'file:///SyntaxErrorClass.cls',
        'apex',
        1,
        syntaxErrorContent,
      );

      mockStorage.getDocument.mockResolvedValue(document);

      await new Promise((resolve) => setTimeout(resolve, 100));

      const result = await service.processDiagnostic(params);

      expect(result.length).toBeGreaterThan(0);
      // Code should be a dot-separated ErrorCode (e.g. missing.syntax, unexpected.syntax.error)
      // not the generic SYNTAX_ERROR
      const syntaxDiagnostics = result.filter(
        (d) =>
          d.code &&
          d.code !== 'SYNTAX_ERROR' &&
          (d.code as string).includes('.'),
      );
      expect(syntaxDiagnostics.length).toBeGreaterThan(0);
      expect([
        ErrorCodes.MISSING_SYNTAX,
        ErrorCodes.MISMATCHED_SYNTAX,
        ErrorCodes.UNEXPECTED_SYNTAX_ERROR,
      ]).toContain(syntaxDiagnostics[0].code);
    });

    it('returns parser diagnostics without semantic validation for syntax-incomplete code', async () => {
      const uri = 'file:///SyntaxIncomplete.cls';
      const document = TextDocument.create(
        uri,
        'apex',
        1,
        'public class SyntaxIncomplete { public void broken( { }',
      );
      mockStorage.getDocument.mockResolvedValue(document);
      const runSemanticValidators = vi.spyOn(
        service as any,
        'runSemanticValidators',
      );

      const diagnostics = await service.processDiagnostic(
        { textDocument: { uri } },
        { queuePrerequisiteEnrichment: false },
      );

      expect(diagnostics).not.toEqual([]);
      expect(runSemanticValidators).not.toHaveBeenCalled();
    });

    it('keeps a syntax-incomplete 10k-LOC document parser-only', async () => {
      const uri = 'file:///BrokenHugeService.cls';
      const source = readFileSync(
        join(
          __dirname,
          '../../../apex-parser-ast/test/fixtures/performance/large-files/BrokenHugeService.cls',
        ),
        'utf8',
      );
      mockStorage.getDocument.mockResolvedValue(
        TextDocument.create(uri, 'apex', 1, source),
      );
      const runSemanticValidators = vi.spyOn(
        service as any,
        'runSemanticValidators',
      );

      const diagnostics = await service.processDiagnostic(
        { textDocument: { uri } },
        { queuePrerequisiteEnrichment: false },
      );

      expect(diagnostics).not.toEqual([]);
      expect(runSemanticValidators).not.toHaveBeenCalled();
    });

    it('does not validate current diagnostics against a stale table', async () => {
      const uri = 'file:///StaleIncomplete.cls';
      const document = TextDocument.create(
        uri,
        'apex',
        2,
        'public class StaleIncomplete {}',
      );
      mockStorage.getDocument.mockResolvedValue(document);
      getDocumentStateCache().merge(uri, {
        diagnostics: [],
        documentVersion: document.version,
        documentLength: document.getText().length,
      });
      const staleTable = new SymbolTable();
      staleTable.setMetadata({
        documentVersion: 1,
        parseCompleteness: 'incomplete',
      });
      const staleSymbolManager = {
        getSymbolTableForFile: vi.fn().mockResolvedValue(staleTable),
        getSymbolTableRevision: vi.fn().mockReturnValue(1),
        getDetailLevelForFile: vi.fn().mockResolvedValue('full'),
      };
      const staleService = new DiagnosticProcessingService(
        logger,
        staleSymbolManager as never,
      );
      const runSemanticValidators = vi
        .spyOn(staleService as any, 'runSemanticValidators')
        .mockResolvedValue([]);

      await expect(
        staleService.processDiagnostic(
          { textDocument: { uri } },
          { queuePrerequisiteEnrichment: false, waitForDocumentCache: false },
        ),
      ).resolves.toEqual([]);

      expect(runSemanticValidators).not.toHaveBeenCalled();
    });

    describe('full (cache-miss) path with an owner table from another version', () => {
      const VOID_RETURN = 'Void method must not return a value';
      const classSource = (body: string) =>
        `public class OwnerVersion {\n  ${body}\n}`;

      /** Registers an owner table compiled from `source` at `version`. */
      const registerOwnerTable = async (
        uri: string,
        source: string,
        version: number,
      ) => {
        const table = new SymbolTable();
        new CompilerService().compile(
          source,
          uri,
          new FullSymbolCollectorListener(table),
          { collectReferences: true, resolveReferences: true },
        );
        await Effect.runPromise(
          symbolManager.addSymbolTable(table, uri, version),
        );
      };

      const pull = (uri: string) =>
        service.processDiagnostic(
          { textDocument: { uri } },
          {
            queuePrerequisiteEnrichment: false,
            waitForDocumentCache: false,
            semanticGraphRevision: 7,
          },
        );

      it('does not report a stale-table semantic error on a newer clean version', async () => {
        const uri = 'file:///OwnerVersionStaleClean.cls';
        await registerOwnerTable(uri, classSource('public void m() { }'), 1);
        mockStorage.getDocument.mockResolvedValue(
          TextDocument.create(
            uri,
            'apex',
            2,
            classSource('public Integer m() { Integer q = 1; return q + 1; }'),
          ),
        );

        const diagnostics = await pull(uri);

        expect(diagnostics.map((d) => d.message)).not.toContain(VOID_RETURN);
        const state = getDocumentStateCache().getCurrentState(uri);
        expect(state?.diagnosticState).toEqual(
          expect.objectContaining({
            sourceVersion: 2,
            completeness: 'partial',
            invalidationReason: 'prerequisite-pending',
            outstandingPrerequisites: ['symbol-table'],
          }),
        );
        // Nothing semantic may be cached for v2 from the v1 table.
        expect(
          getDocumentStateCache().getFreshSemanticDiagnostics(uri, 2, 7),
        ).toBeNull();
      });

      it('does not keep a fixed stale-table semantic error on a newer version', async () => {
        const uri = 'file:///OwnerVersionStaleError.cls';
        await registerOwnerTable(
          uri,
          classSource('public void m() { Integer q = 1; return q; }'),
          1,
        );
        mockStorage.getDocument.mockResolvedValue(
          TextDocument.create(
            uri,
            'apex',
            2,
            classSource('public Integer m() { Integer q = 1; return q; }'),
          ),
        );

        const diagnostics = await pull(uri);

        expect(diagnostics.map((d) => d.message)).not.toContain(VOID_RETURN);
        expect(
          getDocumentStateCache().getFreshSemanticDiagnostics(uri, 2, 7),
        ).toBeNull();
      });

      it('still validates semantically when the owner table matches the document version', async () => {
        const uri = 'file:///OwnerVersionCurrent.cls';
        const source = classSource(
          'public void m() { Integer q = 1; return q; }',
        );
        await registerOwnerTable(uri, source, 2);
        mockStorage.getDocument.mockResolvedValue(
          TextDocument.create(uri, 'apex', 2, source),
        );

        const diagnostics = await pull(uri);

        expect(diagnostics.map((d) => d.message)).toContain(VOID_RETURN);
      });
    });

    it('should preserve parser-owned semantic diagnostic details', async () => {
      const source = [
        'public class InvalidListInitializer {',
        '    public void testCollections() {',
        "        List<String> list1 = new List<String>('test');",
        '    }',
        '}',
      ].join('\n');
      const uri = 'file:///InvalidListInitializer.cls';
      const params: DocumentDiagnosticParams = { textDocument: { uri } };

      mockStorage.getDocument.mockResolvedValue(
        TextDocument.create(uri, 'apex', 1, source),
      );

      const diagnostics = await service.processDiagnostic(params);

      expect(diagnostics).toContainEqual(
        expect.objectContaining({
          code: ErrorCodes.INVALID_LIST_INITIALIZER,
          message:
            'Invalid initializer type String found for List<String>: expected an Integer or a List of type String',
          severity: DiagnosticSeverity.Error,
          range: {
            start: { line: 2, character: 29 },
            end: { line: 2, character: 53 },
          },
          source: 'apex-semantic-validator',
        }),
      );
    });

    it('should return empty array when no errors found', async () => {
      // Use real fixture with valid code
      const fixturesDir = join(__dirname, '../fixtures/classes');
      const testClassPath = join(fixturesDir, 'TestClass.cls');
      const testClassContent = readFileSync(testClassPath, 'utf8');

      const params: DocumentDiagnosticParams = {
        textDocument: { uri: 'file:///TestClass.cls' },
      };

      const document = TextDocument.create(
        'file:///TestClass.cls',
        'apex',
        1,
        testClassContent,
      );

      mockStorage.getDocument.mockResolvedValue(document);

      const result = await service.processDiagnostic(params);

      // Valid code should have no errors (or only warnings)
      expect(result).toBeDefined();
      expect(Array.isArray(result)).toBe(true);
      // May have warnings but should not have errors
      const errors = result.filter((d) => d.severity === 1);
      expect(errors.length).toBe(0);
    });

    it('does not add graph-analysis findings to document diagnostics', async () => {
      const uri = 'file:///GraphOnly.cls';
      mockStorage.getDocument.mockResolvedValue(
        TextDocument.create(uri, 'apex', 1, 'public class GraphOnly {}'),
      );
      const analyzeDependencies = vi.spyOn(
        symbolManager,
        'analyzeDependencies',
      );

      const diagnostics = await service.processDiagnostic({
        textDocument: { uri },
      });

      expect(analyzeDependencies).not.toHaveBeenCalled();
      expect(diagnostics).not.toContainEqual(
        expect.objectContaining({
          code: expect.stringMatching(
            /^(CIRCULAR_DEPENDENCY|HIGH_IMPACT_SYMBOL)$/,
          ),
        }),
      );
    });

    it('should handle compilation errors gracefully', async () => {
      // Use real fixture with syntax errors
      const fixturesDir = join(__dirname, '../fixtures/classes');
      const syntaxErrorPath = join(fixturesDir, 'SyntaxErrorClass.cls');
      const syntaxErrorContent = readFileSync(syntaxErrorPath, 'utf8');

      const params: DocumentDiagnosticParams = {
        textDocument: { uri: 'file:///SyntaxErrorClass.cls' },
      };

      const document = TextDocument.create(
        'file:///SyntaxErrorClass.cls',
        'apex',
        1,
        syntaxErrorContent,
      );

      mockStorage.getDocument.mockResolvedValue(document);

      const result = await service.processDiagnostic(params);

      // Should return diagnostics array even with errors
      expect(result).toBeDefined();
      expect(Array.isArray(result)).toBe(true);
    });

    it('should suppress diagnostics for standard Apex library URIs', async () => {
      const params: DocumentDiagnosticParams = {
        textDocument: {
          uri: 'apexlib://resources/StandardApexLibrary/System/System.cls',
        },
      };

      const document = TextDocument.create(
        'apexlib://resources/StandardApexLibrary/System/System.cls',
        'apex',
        1,
        'public class System { }',
      );

      mockStorage.getDocument.mockResolvedValue(document);

      const result = await service.processDiagnostic(params);

      expect(result).toEqual([]);
    });

    it('should not suppress diagnostics for user code URIs', async () => {
      // Use real fixture with syntax errors
      const fixturesDir = join(__dirname, '../fixtures/classes');
      const syntaxErrorPath = join(fixturesDir, 'SyntaxErrorClass.cls');
      const syntaxErrorContent = readFileSync(syntaxErrorPath, 'utf8');

      const params: DocumentDiagnosticParams = {
        textDocument: { uri: 'file:///Users/test/SyntaxErrorClass.cls' },
      };

      const document = TextDocument.create(
        'file:///Users/test/SyntaxErrorClass.cls',
        'apex',
        1,
        syntaxErrorContent,
      );

      mockStorage.getDocument.mockResolvedValue(document);

      // Wait for validators to initialize
      await new Promise((resolve) => setTimeout(resolve, 100));

      const result = await service.processDiagnostic(params);

      // Should have at least one diagnostic (syntax error)
      expect(result).toBeDefined();
      expect(Array.isArray(result)).toBe(true);
      expect(result.length).toBeGreaterThan(0);
      expect(result[0].message).toBeDefined();
      expect(mockStorage.getDocument).toHaveBeenCalledWith(
        params.textDocument.uri,
      );
    });
  });
});
