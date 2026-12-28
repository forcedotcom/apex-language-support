/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { ApexSymbolRefManager } from '../../src/symbols/ApexSymbolRefManager';
import {
  SymbolTable,
  SymbolKind,
  SymbolLocation,
  SymbolFactory,
} from '../../src/types/symbol';
import {
  SymbolReferenceFactory,
  type SymbolReference,
} from '../../src/types/symbolReference';

describe('ApexSymbolRefManager Version-Aware Replace Semantics', () => {
  let symbolRefManager: ApexSymbolRefManager;
  const testFileUri = 'file:///test/TestClass.cls';

  beforeEach(() => {
    symbolRefManager = new ApexSymbolRefManager();
    ApexSymbolRefManager.setInstance(symbolRefManager);
  });

  afterEach(() => {
    symbolRefManager.clear();
  });

  const createLocation = (
    startLine: number,
    startColumn: number = 0,
    endLine: number = startLine,
    endColumn: number = 100,
  ): SymbolLocation => ({
    symbolRange: { startLine, startColumn, endLine, endColumn },
    identifierRange: { startLine, startColumn, endLine, endColumn },
  });

  function createSymbol(name: string, kind: SymbolKind, line: number) {
    return SymbolFactory.createFullSymbol(
      name,
      kind,
      createLocation(line),
      testFileUri,
      { visibility: 'public' },
      null,
    );
  }

  function createTableWithSymbols(
    metadata: { version?: number; hasErrors?: boolean } = {},
    ...symbols: Array<{ name: string; kind: SymbolKind; line: number }>
  ): SymbolTable {
    const table = new SymbolTable();
    table.setMetadata({
      fileUri: testFileUri,
      documentVersion: metadata.version ?? 1,
      hasErrors: metadata.hasErrors ?? false,
      parseCompleteness: 'complete',
    });
    for (const s of symbols) {
      table.addSymbol(createSymbol(s.name, s.kind, s.line));
    }
    return table;
  }

  describe('Newer version replaces', () => {
    it('should discard old symbols when a newer version is registered', () => {
      const tableV1 = createTableWithSymbols(
        { version: 1 },
        { name: 'SymbolA', kind: SymbolKind.Class, line: 1 },
        { name: 'SymbolB', kind: SymbolKind.Class, line: 10 },
      );
      symbolRefManager.registerSymbolTable(tableV1, testFileUri);

      const tableV2 = createTableWithSymbols(
        { version: 2 },
        {
          name: 'SymbolC',
          kind: SymbolKind.Class,
          line: 1,
        },
      );
      symbolRefManager.registerSymbolTable(tableV2, testFileUri);

      const registered = symbolRefManager.getSymbolTableForFile(testFileUri);
      expect(registered).toBe(tableV2);

      const allSymbols = registered!.getAllSymbols();
      const names = allSymbols.map((s) => s.name);
      expect(names).toContain('SymbolC');
      expect(names).not.toContain('SymbolA');
      expect(names).not.toContain('SymbolB');
    });
  });

  describe('Same/unknown version merges', () => {
    it('should merge symbols when same version is registered', () => {
      const tableV1a = createTableWithSymbols(
        { version: 1 },
        { name: 'SymbolA', kind: SymbolKind.Class, line: 1 },
        { name: 'SymbolB', kind: SymbolKind.Class, line: 10 },
      );
      symbolRefManager.registerSymbolTable(tableV1a, testFileUri);

      const tableV1b = createTableWithSymbols(
        { version: 1 },
        {
          name: 'SymbolC',
          kind: SymbolKind.Class,
          line: 20,
        },
      );
      symbolRefManager.registerSymbolTable(tableV1b, testFileUri);

      const registered = symbolRefManager.getSymbolTableForFile(testFileUri);
      const allSymbols = registered!.getAllSymbols();
      const names = allSymbols.map((s) => s.name);
      // Merge preserves old symbols not in new table
      expect(names).toContain('SymbolA');
      expect(names).toContain('SymbolB');
      expect(names).toContain('SymbolC');
    });

    it('should merge symbols when no version is provided', () => {
      const table1 = createTableWithSymbols(
        { version: 1 },
        { name: 'SymbolA', kind: SymbolKind.Class, line: 1 },
        { name: 'SymbolB', kind: SymbolKind.Class, line: 10 },
      );
      symbolRefManager.registerSymbolTable(table1, testFileUri);

      const table2 = createTableWithSymbols(
        { version: 1 },
        {
          name: 'SymbolC',
          kind: SymbolKind.Class,
          line: 20,
        },
      );
      symbolRefManager.registerSymbolTable(table2, testFileUri);

      const registered = symbolRefManager.getSymbolTableForFile(testFileUri);
      const allSymbols = registered!.getAllSymbols();
      const names = allSymbols.map((s) => s.name);
      expect(names).toContain('SymbolA');
      expect(names).toContain('SymbolB');
      expect(names).toContain('SymbolC');
    });
  });

  describe('Incomplete parse falls back to merge', () => {
    it('should preserve existing symbols when new parse produces zero symbols', () => {
      const tableV1 = createTableWithSymbols(
        { version: 1 },
        { name: 'SymbolA', kind: SymbolKind.Class, line: 1 },
        { name: 'SymbolB', kind: SymbolKind.Class, line: 10 },
      );
      symbolRefManager.registerSymbolTable(tableV1, testFileUri);

      // Newer version with zero symbols (failed parse)
      const emptyTable = new SymbolTable();
      emptyTable.setMetadata({
        fileUri: testFileUri,
        documentVersion: 2,
        hasErrors: true,
        parseCompleteness: 'incomplete',
      });
      symbolRefManager.registerSymbolTable(emptyTable, testFileUri, {
        hasErrors: true,
        hasHardIncompleteParse: true,
      });

      const registered = symbolRefManager.getSymbolTableForFile(testFileUri);
      const allSymbols = registered!.getAllSymbols();
      const names = allSymbols.map((s) => s.name);
      // Symbols preserved via merge fallback
      expect(names).toContain('SymbolA');
      expect(names).toContain('SymbolB');
    });

    it('should preserve existing symbols when new parse has errors and fewer symbols', () => {
      const tableV1 = createTableWithSymbols(
        { version: 1 },
        { name: 'SymbolA', kind: SymbolKind.Class, line: 1 },
        { name: 'SymbolB', kind: SymbolKind.Method, line: 5 },
        { name: 'SymbolC', kind: SymbolKind.Method, line: 10 },
      );
      symbolRefManager.registerSymbolTable(tableV1, testFileUri);

      // Newer version with errors and fewer symbols (mid-file syntax error)
      const partialTable = createTableWithSymbols(
        { version: 2, hasErrors: true },
        {
          name: 'SymbolA',
          kind: SymbolKind.Class,
          line: 1,
        },
      );
      symbolRefManager.registerSymbolTable(partialTable, testFileUri, {
        hasErrors: true,
        hasHardIncompleteParse: true,
      });

      const registered = symbolRefManager.getSymbolTableForFile(testFileUri);
      const allSymbols = registered!.getAllSymbols();
      const names = allSymbols.map((s) => s.name);
      // All symbols preserved via merge fallback (error + fewer symbols)
      expect(names).toContain('SymbolA');
      expect(names).toContain('SymbolB');
      expect(names).toContain('SymbolC');
    });

    it('should replace when hasErrors is true but symbol count is not fewer', () => {
      const tableV1 = createTableWithSymbols(
        { version: 1 },
        {
          name: 'SymbolA',
          kind: SymbolKind.Class,
          line: 1,
        },
      );
      symbolRefManager.registerSymbolTable(tableV1, testFileUri);

      // Newer version with errors but same/more symbols — replace is safe
      const tableV2 = createTableWithSymbols(
        { version: 2, hasErrors: true },
        { name: 'SymbolB', kind: SymbolKind.Class, line: 1 },
        { name: 'SymbolC', kind: SymbolKind.Method, line: 5 },
      );
      symbolRefManager.registerSymbolTable(tableV2, testFileUri, {
        hasErrors: true,
      });

      const registered = symbolRefManager.getSymbolTableForFile(testFileUri);
      const allSymbols = registered!.getAllSymbols();
      const names = allSymbols.map((s) => s.name);
      expect(names).toContain('SymbolB');
      expect(names).toContain('SymbolC');
      expect(names).not.toContain('SymbolA');
    });
  });

  describe('Version tracking', () => {
    it('should reject out-of-order version as stale', () => {
      const tableV1 = createTableWithSymbols(
        { version: 1 },
        {
          name: 'SymbolA',
          kind: SymbolKind.Class,
          line: 1,
        },
      );
      symbolRefManager.registerSymbolTable(tableV1, testFileUri);

      // Jump to v3
      const tableV3 = createTableWithSymbols(
        { version: 3 },
        {
          name: 'SymbolB',
          kind: SymbolKind.Class,
          line: 1,
        },
      );
      symbolRefManager.registerSymbolTable(tableV3, testFileUri);

      // v2 arrives late — should be rejected as stale.
      const tableV2 = createTableWithSymbols(
        { version: 2 },
        {
          name: 'SymbolC',
          kind: SymbolKind.Class,
          line: 10,
        },
      );
      const result = symbolRefManager.registerSymbolTable(tableV2, testFileUri);
      expect(result.decision).toBe('rejected-stale');

      const registered = symbolRefManager.getSymbolTableForFile(testFileUri);
      const allSymbols = registered!.getAllSymbols();
      const names = allSymbols.map((s) => s.name);
      // v2 rejected, canonical table remains v3.
      expect(names).toContain('SymbolB');
      expect(names).not.toContain('SymbolC');
    });
  });
  describe('supersede option (trusted commit replaces the table)', () => {
    const callSite = (line: number): SymbolReference =>
      SymbolReferenceFactory.createMethodCallReference(
        'doWork',
        createLocation(line, 4, line, 10),
        'Target',
        'caller',
      );

    const tableWithCallSite = (version: number, line: number): SymbolTable => {
      const table = createTableWithSymbols(
        { version },
        { name: `Sym${version}x${line}`, kind: SymbolKind.Class, line: 1 },
      );
      for (const symbol of table.getAllSymbols()) {
        symbol._detailLevel = 'public-api';
      }
      table.setOccurrenceReferences([callSite(line)]);
      return table;
    };

    it('replaces a newer-versioned table instead of rejecting it as stale', () => {
      symbolRefManager.registerSymbolTable(
        tableWithCallSite(5, 20),
        testFileUri,
      );
      const incoming = tableWithCallSite(1, 3);
      const result = symbolRefManager.registerSymbolTable(
        incoming,
        testFileUri,
        { supersede: true },
      );
      expect(result.decision).toBe('accepted-replace');
      const registered = symbolRefManager.getSymbolTableForFile(testFileUri)!;
      expect(registered.getMetadata().documentVersion).toBe(1);
      expect(registered.getAllSymbols().map((s) => s.name)).toEqual(['Sym1x3']);
      expect(
        registered
          .getOccurrenceReferences()
          .map((r) => r.location.identifierRange.startLine),
      ).toEqual([3]);
    });

    it('does not union old occurrences when the version is unchanged', () => {
      symbolRefManager.registerSymbolTable(
        tableWithCallSite(1, 20),
        testFileUri,
      );
      symbolRefManager.registerSymbolTable(
        tableWithCallSite(1, 3),
        testFileUri,
        { supersede: true },
      );
      const registered = symbolRefManager.getSymbolTableForFile(testFileUri)!;
      expect(
        registered
          .getOccurrenceReferences()
          .map((r) => r.location.identifierRange.startLine),
      ).toEqual([3]);
      expect(registered.getAllSymbols().map((s) => s.name)).toEqual(['Sym1x3']);
    });

    it('keeps the existing table when a superseding parse is incomplete', () => {
      symbolRefManager.registerSymbolTable(
        tableWithCallSite(1, 20),
        testFileUri,
      );
      const broken = createTableWithSymbols({ version: 1, hasErrors: true });
      broken.setMetadata({ parseCompleteness: 'incomplete' });
      const result = symbolRefManager.registerSymbolTable(broken, testFileUri, {
        supersede: true,
      });
      expect(result.decision).toBe('accepted-fallback-merge');
      expect(
        symbolRefManager
          .getSymbolTableForFile(testFileUri)!
          .getAllSymbols()
          .map((s) => s.name),
      ).toContain('Sym1x20');
    });

    it('without the option behaviour is unchanged (stale rejected, same version merges)', () => {
      symbolRefManager.registerSymbolTable(
        tableWithCallSite(5, 20),
        testFileUri,
      );
      const stale = symbolRefManager.registerSymbolTable(
        tableWithCallSite(1, 3),
        testFileUri,
      );
      expect(stale.decision).toBe('rejected-stale');

      symbolRefManager.registerSymbolTable(
        tableWithCallSite(5, 3),
        testFileUri,
      );
      const lines = symbolRefManager
        .getSymbolTableForFile(testFileUri)!
        .getOccurrenceReferences()
        .map((r) => r.location.identifierRange.startLine)
        .sort((a, b) => a - b);
      expect(lines).toEqual([3, 20]);
    });
  });
});
