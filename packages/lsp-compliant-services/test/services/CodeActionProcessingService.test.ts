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
  CodeActionParams,
  CodeAction,
  CodeActionKind,
  Range,
  Diagnostic,
} from 'vscode-languageserver-protocol';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { getLogger } from '@salesforce/apex-lsp-shared';
import {
  ApexSymbolManager,
  CompilerService,
  FullSymbolCollectorListener,
  SymbolKind,
  SymbolTable,
  SymbolVisibility,
} from '@salesforce/apex-lsp-parser-ast';
import { Effect } from 'effect';

import { CodeActionProcessingService } from '../../src/services/CodeActionProcessingService';
import { ApexStorageManager } from '../../src/storage/ApexStorageManager';

// Logger is handled by the shared library's global logging system

// Mock ApexStorageManager
vi.mock('../../src/storage/ApexStorageManager', () => ({
  ApexStorageManager: {
    getInstance: vi.fn(),
  },
}));

describe('CodeActionProcessingService', () => {
  let service: CodeActionProcessingService;
  let mockStorage: any;
  let mockDocument: TextDocument;
  let logger: any;

  beforeEach(() => {
    // Reset mocks
    vi.clearAllMocks();

    // Setup logger
    logger = getLogger();

    // Setup mock storage
    mockStorage = {
      getDocument: vi.fn(),
    };

    (ApexStorageManager.getInstance as Mock).mockReturnValue({
      getStorage: vi.fn().mockReturnValue(mockStorage),
    });

    // Setup mock document
    mockDocument = {
      uri: 'file:///test/TestClass.cls',
      getText: vi.fn().mockReturnValue(`
        public class TestClass {
          public void doSomething() {
            String testVar = 'test';
            // Cursor position here
          }
        }
      `),
      offsetAt: vi.fn().mockReturnValue(100),
      positionAt: vi.fn(),
      lineCount: vi.fn().mockReturnValue(10),
    } as any;

    // Create service instance
    service = new CodeActionProcessingService(logger);
  });

  describe('processCodeAction', () => {
    it('should return code actions for valid request', async () => {
      // Arrange
      const params: CodeActionParams = {
        textDocument: { uri: 'file:///test/TestClass.cls' },
        range: {
          start: { line: 5, character: 10 },
          end: { line: 5, character: 15 },
        },
        context: {
          diagnostics: [],
          only: undefined,
          triggerKind: 1,
        },
      };

      mockStorage.getDocument.mockResolvedValue(mockDocument);

      // Act
      const result = await service.processCodeAction(params);

      // Assert
      expect(result).toBeDefined();
      expect(Array.isArray(result)).toBe(true);
      expect(mockStorage.getDocument).toHaveBeenCalledWith(
        params.textDocument.uri,
      );
    });

    it('should handle document not found', async () => {
      // Arrange
      const params: CodeActionParams = {
        textDocument: { uri: 'file:///test/NonexistentClass.cls' },
        range: {
          start: { line: 5, character: 10 },
          end: { line: 5, character: 15 },
        },
        context: {
          diagnostics: [],
          only: undefined,
          triggerKind: 1,
        },
      };

      mockStorage.getDocument.mockResolvedValue(null);

      // Act
      const result = await service.processCodeAction(params);

      // Assert
      expect(result).toEqual([]);
      expect(mockStorage.getDocument).toHaveBeenCalledWith(
        params.textDocument.uri,
      );
    });

    it('should handle errors gracefully', async () => {
      // Arrange
      const params: CodeActionParams = {
        textDocument: { uri: 'file:///test/TestClass.cls' },
        range: {
          start: { line: 5, character: 10 },
          end: { line: 5, character: 15 },
        },
        context: {
          diagnostics: [],
          only: undefined,
          triggerKind: 1,
        },
      };

      mockStorage.getDocument.mockRejectedValue(new Error('Storage error'));

      // Act
      const result = await service.processCodeAction(params);

      // Assert
      expect(result).toEqual([]);
    });

    it('should handle diagnostic-based actions', async () => {
      // Arrange
      const diagnostics: Diagnostic[] = [
        {
          range: {
            start: { line: 5, character: 10 },
            end: { line: 5, character: 15 },
          },
          message: 'Circular dependency detected',
          severity: 2,
          code: 'CIRCULAR_DEPENDENCY',
          source: 'apex-symbol-manager',
        },
        {
          range: {
            start: { line: 6, character: 10 },
            end: { line: 6, character: 15 },
          },
          message: 'High impact symbol',
          severity: 1,
          code: 'HIGH_IMPACT_SYMBOL',
          source: 'apex-symbol-manager',
        },
      ];

      const params: CodeActionParams = {
        textDocument: { uri: 'file:///test/TestClass.cls' },
        range: {
          start: { line: 5, character: 10 },
          end: { line: 5, character: 15 },
        },
        context: {
          diagnostics,
          only: undefined,
          triggerKind: 1,
        },
      };

      mockStorage.getDocument.mockResolvedValue(mockDocument);

      // Act
      const result = await service.processCodeAction(params);

      // Assert
      expect(result).toBeDefined();
      expect(Array.isArray(result)).toBe(true);
      // Should include diagnostic-based actions
      expect(result.length).toBeGreaterThan(0);
    });
  });

  describe('context analysis', () => {
    it('derives context from the symbol manager result', async () => {
      const symbolManager = (service as any).symbolManager;
      vi.spyOn(symbolManager, 'getSymbolAtPosition').mockResolvedValue({
        name: 'testVar',
        kind: SymbolKind.Variable,
        parentId: 'method-scope',
        modifiers: {
          visibility: SymbolVisibility.Private,
          isStatic: true,
        },
      });

      const context = await (service as any).analyzeCodeActionContext(
        mockDocument,
        {
          textDocument: { uri: mockDocument.uri },
          range: {
            start: { line: 3, character: 10 },
            end: { line: 3, character: 15 },
          },
          context: { diagnostics: [] },
        },
      );

      expect(context).toEqual(
        expect.objectContaining({
          symbolName: 'testVar',
          symbolKind: SymbolKind.Variable,
          currentScope: 'method-scope',
          isStatic: true,
          accessModifier: SymbolVisibility.Private,
        }),
      );
      expect(symbolManager.getSymbolAtPosition).toHaveBeenCalledWith(
        mockDocument.uri,
        { line: 4, character: 10 },
        'precise',
      );
    });
  });

  describe('code action generation', () => {
    it('should generate refactoring actions', async () => {
      // Arrange
      const context = {
        document: mockDocument,
        range: {
          start: { line: 5, character: 10 },
          end: { line: 5, character: 15 },
        },
        diagnostics: [],
        symbolName: 'doSomething',
        symbolKind: 'method',
        currentScope: 'method-scope',
        isStatic: false,
        accessModifier: 'public',
      };

      // Act
      const actions = await (service as any).getRefactoringActions(context);

      // Assert
      expect(Array.isArray(actions)).toBe(true);
    });

    it('should generate quick fix actions', async () => {
      // Arrange
      const context = {
        document: mockDocument,
        range: {
          start: { line: 5, character: 10 },
          end: { line: 5, character: 15 },
        },
        diagnostics: [],
        symbolName: 'doSomething',
        symbolKind: 'method',
        currentScope: 'method-scope',
        isStatic: false,
        accessModifier: 'public',
      };

      // Act
      const actions = await (service as any).getQuickFixActions(context);

      // Assert
      expect(Array.isArray(actions)).toBe(true);
    });

    it('should generate diagnostic actions', async () => {
      // Arrange
      const context = {
        document: mockDocument,
        range: {
          start: { line: 5, character: 10 },
          end: { line: 5, character: 15 },
        },
        diagnostics: [
          {
            range: {
              start: { line: 5, character: 10 },
              end: { line: 5, character: 15 },
            },
            message: 'Circular dependency detected',
            severity: 2,
            code: 'CIRCULAR_DEPENDENCY',
            source: 'apex-symbol-manager',
          },
        ],
        symbolName: 'doSomething',
        symbolKind: 'method',
        currentScope: 'method-scope',
        isStatic: false,
        accessModifier: 'public',
      };

      // Act
      const actions = await (service as any).getDiagnosticActions(context);

      // Assert
      expect(Array.isArray(actions)).toBe(true);
      expect(actions.length).toBeGreaterThan(0);
    });

    it('should generate relationship actions', async () => {
      // Arrange
      const context = {
        document: mockDocument,
        range: {
          start: { line: 5, character: 10 },
          end: { line: 5, character: 15 },
        },
        diagnostics: [],
        symbolName: 'doSomething',
        symbolKind: 'method',
        currentScope: 'method-scope',
        isStatic: false,
        accessModifier: 'public',
      };

      // Act
      const actions = await (service as any).getRelationshipActions(context);

      // Assert
      expect(Array.isArray(actions)).toBe(true);
    });

    it('keeps import and relationship actions bound to the exact selected symbol', async () => {
      const selected = {
        id: 'selected',
        name: 'Duplicate',
        fqn: 'ns2.Duplicate',
        kind: SymbolKind.Class,
        fileUri: 'file:///ns2/Duplicate.cls',
        modifiers: { visibility: SymbolVisibility.Public },
      } as any;
      const sameName = {
        ...selected,
        id: 'other',
        fqn: 'ns1.Duplicate',
        fileUri: 'file:///ns1/Duplicate.cls',
      };
      const symbolManager = {
        findSymbolByName: vi.fn().mockResolvedValue([sameName, selected]),
        findReferencesTo: vi
          .fn()
          .mockImplementation((symbol) =>
            Promise.resolve(symbol === selected ? [{}] : [{}, {}]),
          ),
        analyzeDependencies: vi.fn().mockResolvedValue({
          dependencies: [],
          dependents: [],
        }),
      } as any;
      const exactService = new CodeActionProcessingService(
        logger,
        symbolManager,
      );
      const context = {
        document: mockDocument,
        range: {
          start: { line: 1, character: 1 },
          end: { line: 1, character: 10 },
        },
        diagnostics: [],
        symbolName: selected.name,
        selectedSymbol: selected,
      };

      const quickFixes = await (exactService as any).getQuickFixActions(
        context,
      );
      const relationships = await (exactService as any).getRelationshipActions(
        context,
      );

      expect(quickFixes.map((action: CodeAction) => action.title)).toEqual([
        "Add import for 'ns2.Duplicate'",
      ]);
      expect(relationships.map((action: CodeAction) => action.title)).toEqual([
        'Show all references (1)',
      ]);
      expect(symbolManager.findReferencesTo).toHaveBeenCalledWith(selected);
      expect(symbolManager.findSymbolByName).not.toHaveBeenCalled();
    });
  });

  describe('extract refactorings (eager WorkspaceEdit)', () => {
    const uri = 'file:///test/Extract.cls';

    /**
     * Build a real TextDocument (so positionAt/offsetAt behave correctly) and
     * return the LSP range covering the first occurrence of `selection`.
     */
    const setupDocument = (
      source: string,
      selection: string,
    ): { params: CodeActionParams } => {
      const doc = TextDocument.create(uri, 'apex', 1, source);
      const startOffset = source.indexOf(selection);
      const range: Range = {
        start: doc.positionAt(startOffset),
        end: doc.positionAt(startOffset + selection.length),
      };
      (mockStorage.getDocument as Mock).mockResolvedValue(doc);
      return {
        params: {
          textDocument: { uri },
          range,
          context: { diagnostics: [], only: undefined, triggerKind: 1 },
        },
      };
    };

    const findAction = (
      actions: CodeAction[],
      title: string,
    ): CodeAction | undefined => actions.find((a) => a.title === title);

    it('offers Extract local variable for an expression selection', async () => {
      const source = [
        'public class Extract {',
        '  public void doWork() {',
        '    Integer total = 1 + 2;',
        '  }',
        '}',
      ].join('\n');
      const { params } = setupDocument(source, '1 + 2');

      const result = await service.processCodeAction(params);
      const action = findAction(result, 'Extract local variable');

      expect(action).toBeDefined();
      expect(action?.kind).toBe(CodeActionKind.RefactorExtract);
      const edits = action?.edit?.changes?.[uri];
      expect(edits).toHaveLength(2);
      // First edit inserts a declaration; second replaces the selection.
      // Type is inferred (story 01.1): `1 + 2` promotes to Integer.
      expect(edits?.[0].newText).toMatch(/Integer v1 = 1 \+ 2;/);
      expect(edits?.[0].newText.endsWith('\n')).toBe(true);
      expect(edits?.[1].newText).toBe('v1');
      expect(edits?.[1].range).toEqual(params.range);
    });

    // Anonymous Apex is parsed as `{<source>}`; the edits must still target the
    // raw document on every line, not one character to the right.
    it.each([
      { selection: '1 + 2', line: 0, start: 12, end: 17 },
      { selection: '3 + 4', line: 1, start: 12, end: 17 },
    ])(
      'replaces exactly the line-$line selection in an anonymous Apex script',
      async ({ selection, line, start, end }) => {
        const apexUri = 'file:///test/Script.apex';
        const source = 'Integer x = 1 + 2;\nInteger y = 3 + 4;';
        const doc = TextDocument.create(apexUri, 'apex', 1, source);
        const offset = source.indexOf(selection);
        const range: Range = {
          start: doc.positionAt(offset),
          end: doc.positionAt(offset + selection.length),
        };
        (mockStorage.getDocument as Mock).mockResolvedValue(doc);

        const result = await service.processCodeAction({
          textDocument: { uri: apexUri },
          range,
          context: { diagnostics: [], only: undefined, triggerKind: 1 },
        });
        const edits = findAction(result, 'Extract local variable')?.edit
          ?.changes?.[apexUri];

        expect(edits).toHaveLength(2);
        expect(edits?.[0].newText).toBe(`Integer v1 = ${selection};\n`);
        expect(edits?.[0].range).toEqual({
          start: { line, character: 0 },
          end: { line, character: 0 },
        });
        expect(edits?.[1].newText).toBe('v1');
        expect(edits?.[1].range).toEqual({
          start: { line, character: start },
          end: { line, character: end },
        });
      },
    );

    it('infers a constructed (new) type for Extract local variable', async () => {
      // Story 01.1: `new Account()` -> Account, replacing the Object placeholder.
      const source = [
        'public class Extract {',
        '  public void doWork() {',
        '    Account a = new Account();',
        '  }',
        '}',
      ].join('\n');
      const { params } = setupDocument(source, 'new Account()');

      const result = await service.processCodeAction(params);
      const action = findAction(result, 'Extract local variable');

      const edits = action?.edit?.changes?.[uri];
      expect(edits?.[0].newText).toMatch(/Account v1 = new Account\(\);/);
      // The old Object placeholder / TODO comment is gone.
      expect(edits?.[0].newText).not.toMatch(/Object/);
      expect(edits?.[0].newText).not.toMatch(/TODO/);
    });

    it('falls back to Object when the type cannot be inferred', async () => {
      // Story 01.1: a chained/qualified access is deferred to the cross-file
      // seam (absent in this same-file test) -> Object fallback, no TODO noise.
      const source = [
        'public class Extract {',
        '  public void doWork() {',
        '    Object x = foo.bar.baz;',
        '  }',
        '}',
      ].join('\n');
      const { params } = setupDocument(source, 'foo.bar.baz');

      const result = await service.processCodeAction(params);
      const action = findAction(result, 'Extract local variable');

      const edits = action?.edit?.changes?.[uri];
      expect(edits?.[0].newText).toMatch(/Object v1 = foo\.bar\.baz;/);
      expect(edits?.[0].newText).not.toMatch(/TODO/);
    });

    /**
     * The core invariant the extract fix guarantees: the range replaced by the
     * generated name must be exactly the expression captured in the inserted
     * declaration. If they diverge, applying both edits corrupts the statement.
     */
    const assertReplaceMatchesDeclaration = (
      source: string,
      action: CodeAction | undefined,
    ): string => {
      expect(action).toBeDefined();
      const edits = action?.edit?.changes?.[uri];
      expect(edits).toHaveLength(2);
      const declaration = edits![0].newText;
      // Declaration is `<indent><Type> v<n> = <expr>;\n`; capture <expr>.
      // <Type> is the inferred Apex type (story 01.1), no longer always Object.
      const captured = declaration.match(/^\s*\S+ v\d+ = ([\s\S]+?);\s*$/)?.[1];
      expect(captured).toBeDefined();
      expect(edits![1].newText).toBe('v1');
      const doc = TextDocument.create(uri, 'apex', 1, source);
      const start = doc.offsetAt(edits![1].range.start);
      const end = doc.offsetAt(edits![1].range.end);
      // The replaced source text is exactly the captured expression.
      expect(source.substring(start, end)).toBe(captured);
      return captured!;
    };

    it('replaces the whole enclosing expression for a sub-selection', async () => {
      // Regression (#2): the finder returns the tightest expression ENCLOSING
      // the selection. `1 + 2` is not a subtree of `1 + 2 * 3` (precedence
      // binds `2 * 3` first), so the minimal enclosing expression is the whole
      // `1 + 2 * 3`. The replacement must span that whole expression, not the
      // `1 + 2` the user highlighted — else the statement becomes `= v1 * 3;`.
      const source = [
        'public class Extract {',
        '  public void doWork() {',
        '    Integer total = 1 + 2 * 3;',
        '  }',
        '}',
      ].join('\n');
      const { params } = setupDocument(source, '1 + 2');

      const result = await service.processCodeAction(params);
      const captured = assertReplaceMatchesDeclaration(
        source,
        findAction(result, 'Extract local variable'),
      );
      // Proves we exercised the enclosing case: the captured expression is
      // strictly larger than the raw `1 + 2` selection.
      expect(captured).toBe('1 + 2 * 3');
    });

    it('replaces the whole expression for a zero-width (cursor) selection', async () => {
      // Regression (#2): a cursor-only invocation (start === end) must not leave
      // the expression in place and merely insert the name — the replace range
      // must be the (non-empty) expression the declaration captures.
      const source = [
        'public class Extract {',
        '  public void doWork() {',
        '    Integer total = 1 + 2 * 3;',
        '  }',
        '}',
      ].join('\n');
      const doc = TextDocument.create(uri, 'apex', 1, source);
      const caretOffset = source.indexOf('2 * 3') + 1;
      const caret = doc.positionAt(caretOffset);
      (mockStorage.getDocument as Mock).mockResolvedValue(doc);
      const params: CodeActionParams = {
        textDocument: { uri },
        range: { start: caret, end: caret },
        context: { diagnostics: [], only: undefined, triggerKind: 1 },
      };

      const result = await service.processCodeAction(params);
      const action = findAction(result, 'Extract local variable');

      assertReplaceMatchesDeclaration(source, action);
      // The replacement range must be non-empty (a zero-width range would
      // duplicate the expression instead of replacing it).
      const replaceRange = action?.edit?.changes?.[uri]?.[1].range;
      expect(replaceRange).not.toEqual({ start: caret, end: caret });
    });

    it('does not offer extract actions for a non-expression selection', async () => {
      const source = [
        'public class Extract {',
        '  public void doWork() {',
        '    Integer total = 1 + 2;',
        '  }',
        '}',
      ].join('\n');
      // Select across the whole statement (not a single expression).
      const { params } = setupDocument(source, 'Integer total = 1 + 2;');

      const result = await service.processCodeAction(params);

      expect(findAction(result, 'Extract local variable')).toBeUndefined();
      expect(findAction(result, 'Extract constant')).toBeUndefined();
    });

    it('offers Extract constant for a literal selection', async () => {
      const source = [
        'public class Extract {',
        '  public void doWork() {',
        "    String greeting = 'hello';",
        '  }',
        '}',
      ].join('\n');
      const { params } = setupDocument(source, "'hello'");

      const result = await service.processCodeAction(params);
      const constant = findAction(result, 'Extract constant');

      expect(constant).toBeDefined();
      expect(constant?.kind).toBe(CodeActionKind.RefactorExtract);
      const edits = constant?.edit?.changes?.[uri];
      expect(edits).toHaveLength(2);
      // Type is inferred (story 01.1): a string literal -> String.
      expect(edits?.[0].newText).toMatch(
        /private static final String v1 = 'hello';/,
      );
      expect(edits?.[1].newText).toBe('v1');
    });

    it('offers Extract constant for a prefix-of-literal (negative number)', async () => {
      const source = [
        'public class Extract {',
        '  public void doWork() {',
        '    Integer x = -5;',
        '  }',
        '}',
      ].join('\n');
      const { params } = setupDocument(source, '-5');

      const result = await service.processCodeAction(params);
      const constant = findAction(result, 'Extract constant');

      expect(constant).toBeDefined();
      // `-5` is a prefix-of-literal integer -> Integer (story 01.1).
      expect(constant?.edit?.changes?.[uri]?.[0].newText).toMatch(
        /private static final Integer v1 = -5;/,
      );
    });

    it('does not offer Extract constant for a non-literal expression', async () => {
      const source = [
        'public class Extract {',
        '  public void doWork() {',
        '    Integer total = 1 + 2;',
        '  }',
        '}',
      ].join('\n');
      const { params } = setupDocument(source, '1 + 2');

      const result = await service.processCodeAction(params);

      // Variable extraction is still offered, but constant is not.
      expect(findAction(result, 'Extract local variable')).toBeDefined();
      expect(findAction(result, 'Extract constant')).toBeUndefined();
    });

    /**
     * The extracted constant's leading indentation (the whitespace before the
     * `private ... final` modifiers on the inserted line) must match the
     * existing member indentation — measured from the enclosing member's
     * physical line indent, so it reflects the file's actual indent width
     * (two spaces, four spaces, tabs, ...) rather than a fixed unit or the
     * `class` keyword's column (which shifts with visibility/sharing
     * modifiers). Returns that leading indent.
     */
    const constantIndentOf = (action: CodeAction | undefined): string => {
      expect(action).toBeDefined();
      const newText = action?.edit?.changes?.[uri]?.[0].newText ?? '';
      // Declaration is inserted as `\n<indent>private ...`.
      const match = newText.match(/^\n([ \t]*)private\b/);
      expect(match).not.toBeNull();
      return match![1];
    };

    it('indents the constant one level under a top-level `public class`', async () => {
      const source = [
        'public class Extract {',
        '  public void doWork() {',
        "    String greeting = 'hello';",
        '  }',
        '}',
      ].join('\n');
      const { params } = setupDocument(source, "'hello'");

      const result = await service.processCodeAction(params);
      const constant = findAction(result, 'Extract constant');

      // Members here are indented two spaces, so the constant matches at two.
      expect(constantIndentOf(constant)).toBe('  ');
    });

    it('indents the constant one level despite sharing/visibility modifiers', async () => {
      // Regression (W-23544057): indent was derived from the `class` keyword's
      // column, so `public with sharing class` produced ~18+ spaces of leading
      // whitespace. Measuring the sibling member's physical line indent (two
      // spaces here) is correct regardless of the modifiers before `class`.
      const source = [
        'public with sharing class Extract {',
        '  public void doWork() {',
        "    String greeting = 'hello';",
        '  }',
        '}',
      ].join('\n');
      const { params } = setupDocument(source, "'hello'");

      const result = await service.processCodeAction(params);
      const constant = findAction(result, 'Extract constant');

      expect(constantIndentOf(constant)).toBe('  ');
    });

    it('indents the constant one level under the inner class line', async () => {
      const source = [
        'public class Outer {',
        '  public class Inner {',
        '    public void doWork() {',
        "      String greeting = 'hi';",
        '    }',
        '  }',
        '}',
      ].join('\n');
      const { params } = setupDocument(source, "'hi'");

      const result = await service.processCodeAction(params);
      const constant = findAction(result, 'Extract constant');

      // The inner member (`    public void doWork()`) is indented four spaces,
      // so the constant matches at four.
      expect(constantIndentOf(constant)).toBe('    ');
    });

    it('matches four-space member indentation under a top-level class', async () => {
      // Real-world Apex commonly indents members four spaces; the constant must
      // line up with the members rather than assume a two-space unit.
      const source = [
        'public with sharing class Extract {',
        '    public void doWork() {',
        "        String greeting = 'hello';",
        '    }',
        '}',
      ].join('\n');
      const { params } = setupDocument(source, "'hello'");

      const result = await service.processCodeAction(params);
      const constant = findAction(result, 'Extract constant');

      expect(constantIndentOf(constant)).toBe('    ');
    });

    it('uses private final (no static) for inner-class constants', async () => {
      const source = [
        'public class Outer {',
        '  public class Inner {',
        '    public void doWork() {',
        "      String greeting = 'hi';",
        '    }',
        '  }',
        '}',
      ].join('\n');
      const { params } = setupDocument(source, "'hi'");

      const result = await service.processCodeAction(params);
      const constant = findAction(result, 'Extract constant');

      expect(constant).toBeDefined();
      const newText = constant?.edit?.changes?.[uri]?.[0].newText ?? '';
      // Type is inferred (story 01.1): a string literal -> String.
      expect(newText).toMatch(/private final String v1 = 'hi';/);
      expect(newText).not.toMatch(/static/);
    });

    it('avoids name collisions with existing identifiers', async () => {
      const source = [
        'public class Extract {',
        '  public void doWork() {',
        '    Integer v1 = 10;',
        '    Integer total = 1 + 2;',
        '  }',
        '}',
      ].join('\n');
      const { params } = setupDocument(source, '1 + 2');

      const result = await service.processCodeAction(params);
      const action = findAction(result, 'Extract local variable');

      expect(action).toBeDefined();
      // v1 already exists, so the generated name must skip it.
      expect(action?.edit?.changes?.[uri]?.[1].newText).toBe('v2');
    });

    it('does not throw and offers no extract actions on syntax-error input', async () => {
      const source = 'public class Extract { public void ( { @@@ }';
      const { params } = setupDocument(source, '@@@');

      const result = await service.processCodeAction(params);

      expect(Array.isArray(result)).toBe(true);
      expect(findAction(result, 'Extract local variable')).toBeUndefined();
      expect(findAction(result, 'Extract constant')).toBeUndefined();
    });
  });

  describe('performance', () => {
    it('should handle requests efficiently', async () => {
      // Arrange
      const params: CodeActionParams = {
        textDocument: { uri: 'file:///test/TestClass.cls' },
        range: {
          start: { line: 5, character: 10 },
          end: { line: 5, character: 15 },
        },
        context: {
          diagnostics: [],
          only: undefined,
          triggerKind: 1,
        },
      };

      mockStorage.getDocument.mockResolvedValue(mockDocument);

      const startTime = Date.now();

      // Act
      const result = await service.processCodeAction(params);

      const endTime = Date.now();

      // Assert
      expect(result).toBeDefined();
      expect(Array.isArray(result)).toBe(true);
      expect(endTime - startTime).toBeLessThan(1000); // Should complete within 1 second
    });
  });

  describe('Declare Missing Method quick fix (W-23389336)', () => {
    const CALLER_URI = 'file:///test/Caller.cls';
    const TARGET_URI = 'file:///test/Target.cls';

    /**
     * Build a service backed by a real ApexSymbolManager populated with the
     * given fixtures, plus a storage mock that returns the caller document.
     */
    const buildService = async (
      callerSource: string,
      fixtures: Array<{ uri: string; source: string }>,
    ): Promise<{
      service: CodeActionProcessingService;
      document: TextDocument;
    }> => {
      const sm = new ApexSymbolManager();
      const compilerService = new CompilerService();

      for (const fixture of fixtures) {
        const table = new SymbolTable();
        compilerService.compile(
          fixture.source,
          fixture.uri,
          new FullSymbolCollectorListener(table),
          {},
        );
        await Effect.runPromise(sm.addSymbolTable(table, fixture.uri));
      }

      const callerDoc = TextDocument.create(
        CALLER_URI,
        'apex',
        1,
        callerSource,
      );
      (ApexStorageManager.getInstance as Mock).mockReturnValue({
        getStorage: vi.fn().mockReturnValue({
          getDocument: vi
            .fn()
            .mockImplementation((uri: string) =>
              Promise.resolve(uri === CALLER_URI ? callerDoc : null),
            ),
        }),
      });

      return {
        service: new CodeActionProcessingService(getLogger(), sm),
        document: callerDoc,
      };
    };

    /** Find the range of a needle substring in a source (0-based LSP range). */
    const rangeOf = (source: string, needle: string): Range => {
      const lines = source.split('\n');
      for (let line = 0; line < lines.length; line++) {
        const character = lines[line].indexOf(needle);
        if (character !== -1) {
          return {
            start: { line, character },
            end: { line, character: character + needle.length },
          };
        }
      }
      throw new Error(`needle not found: ${needle}`);
    };

    const methodNotFoundDiagnostic = (range: Range): Diagnostic => ({
      range,
      message: 'Method does not exist or incorrect signature: computeValue',
      severity: 1,
      code: 'invalid.method.not.found',
      source: 'apex-semantic-validator',
    });

    const TARGET_SOURCE = [
      'public class Target {',
      '  public String existing() {',
      '    return null;',
      '  }',
      '}',
    ].join('\n');

    it('offers a stub with inferred signature into the target file (happy path, instance call)', async () => {
      const callerSource = [
        'public class Caller {',
        '  public void run() {',
        '    Target t = new Target();',
        "    Integer r = t.computeValue(42, 'label');",
        '  }',
        '}',
      ].join('\n');
      const callRange = rangeOf(callerSource, 'computeValue');

      const { service, document } = await buildService(callerSource, [
        { uri: TARGET_URI, source: TARGET_SOURCE },
        { uri: CALLER_URI, source: callerSource },
      ]);

      const params: CodeActionParams = {
        textDocument: { uri: CALLER_URI },
        range: callRange,
        context: {
          diagnostics: [methodNotFoundDiagnostic(callRange)],
          triggerKind: 1,
        },
      };

      const actions = await service.processCodeAction(params);
      const declare = actions.find((a) =>
        a.title.startsWith("Declare method 'computeValue'"),
      );

      expect(declare).toBeDefined();
      expect(declare!.title).toBe("Declare method 'computeValue' in Target");
      expect(declare!.kind).toBe('quickfix');

      // Multi-file: edit targets the Target file via documentChanges.
      const documentChanges = declare!.edit?.documentChanges as any[];
      expect(documentChanges).toBeDefined();
      expect(documentChanges[0].textDocument.uri).toBe(TARGET_URI);

      const newText: string = documentChanges[0].edits[0].newText;
      // Return type inferred from `Integer r = ...`; params typed from literals;
      // instance call -> no static modifier.
      expect(newText).toContain(
        'public Integer computeValue(Integer param1, String param2)',
      );
      expect(newText).not.toContain('static');

      // Uses the document (caller) but writes into Target — no reliance on
      // reading the (unloaded) target document.
      expect(document.uri).toBe(CALLER_URI);
    });

    it('resolves a shadowed receiver at the call range instead of by file-wide name', async () => {
      const wrongUri = 'file:///test/WrongTarget.cls';
      const callerSource = [
        'public class Caller {',
        '  WrongTarget target;',
        '  public void run() {',
        '    Target target = new Target();',
        '    Integer r = target.computeValue(42);',
        '  }',
        '}',
      ].join('\n');
      const callRange = rangeOf(callerSource, 'computeValue');

      const { service } = await buildService(callerSource, [
        { uri: wrongUri, source: 'public class WrongTarget {}' },
        { uri: TARGET_URI, source: TARGET_SOURCE },
        { uri: CALLER_URI, source: callerSource },
      ]);

      const actions = await service.processCodeAction({
        textDocument: { uri: CALLER_URI },
        range: callRange,
        context: {
          diagnostics: [methodNotFoundDiagnostic(callRange)],
          triggerKind: 1,
        },
      });

      expect(
        actions.find((action) =>
          action.title.startsWith("Declare method 'computeValue'"),
        )?.title,
      ).toBe("Declare method 'computeValue' in Target");
    });

    it('resolves a chained field receiver from parser-owned chain facts', async () => {
      const callerSource = [
        'public class Caller {',
        '  Target target;',
        '  public void run() {',
        '    Integer r = this.target.computeValue(42);',
        '  }',
        '}',
      ].join('\n');
      const callRange = rangeOf(callerSource, 'computeValue');

      const { service } = await buildService(callerSource, [
        { uri: TARGET_URI, source: TARGET_SOURCE },
        { uri: CALLER_URI, source: callerSource },
      ]);

      const actions = await service.processCodeAction({
        textDocument: { uri: CALLER_URI },
        range: callRange,
        context: {
          diagnostics: [methodNotFoundDiagnostic(callRange)],
          triggerKind: 1,
        },
      });

      expect(
        actions.find((action) =>
          action.title.startsWith("Declare method 'computeValue'"),
        )?.title,
      ).toBe("Declare method 'computeValue' in Target");
    });

    it('uses the exact resolved receiver type when duplicate simple names exist', async () => {
      const ns1Target = {
        id: 'ns1-target',
        name: 'Target',
        fqn: 'ns1.Target',
        kind: SymbolKind.Class,
        fileUri: 'file:///ns1/Target.cls',
        modifiers: { isBuiltIn: false },
      } as any;
      const ns2Target = {
        ...ns1Target,
        id: 'ns2-target',
        fqn: 'ns2.Target',
        fileUri: 'file:///ns2/Target.cls',
      };
      const receiverVariable = {
        id: 'receiver',
        name: 'target',
        kind: SymbolKind.Variable,
        fileUri: CALLER_URI,
        type: {
          name: 'Target',
          originalTypeString: 'Target',
          resolvedSymbol: ns2Target,
        },
      } as any;
      const symbolManager = {
        getSymbolAtPosition: vi.fn().mockResolvedValue(receiverVariable),
        findSymbolByFQN: vi.fn().mockResolvedValue(null),
        findSymbolByName: vi.fn().mockResolvedValue([ns1Target, ns2Target]),
      } as any;
      const exactService = new CodeActionProcessingService(
        getLogger(),
        symbolManager,
      );

      const target = await (exactService as any).resolveReceiverType(
        {
          document: TextDocument.create(CALLER_URI, 'apex', 1, ''),
        },
        {
          name: 'target',
          range: {
            start: { line: 2, character: 16 },
            end: { line: 2, character: 22 },
          },
          kind: 'value',
          declaredTypeName: 'Target',
        },
      );

      expect(target?.typeSymbol).toBe(ns2Target);
      expect(target?.fileUri).toBe('file:///ns2/Target.cls');
      expect(symbolManager.findSymbolByName).not.toHaveBeenCalled();
    });

    it('targets the innermost containing class for an implicit-this call', async () => {
      const callerSource = [
        'public class Caller {',
        '  public class Inner {',
        '    public void run() {',
        '      Integer r = computeValue(42);',
        '    }',
        '  }',
        '}',
      ].join('\n');
      const callRange = rangeOf(callerSource, 'computeValue');
      const { service } = await buildService(callerSource, [
        { uri: CALLER_URI, source: callerSource },
      ]);

      const actions = await service.processCodeAction({
        textDocument: { uri: CALLER_URI },
        range: callRange,
        context: {
          diagnostics: [methodNotFoundDiagnostic(callRange)],
          triggerKind: 1,
        },
      });
      const declare = actions.find((action) =>
        action.title.startsWith("Declare method 'computeValue'"),
      );

      expect(declare?.title).toBe("Declare method 'computeValue' in Inner");
      expect(
        (declare?.edit?.documentChanges as any[])[0].textDocument.uri,
      ).toBe(CALLER_URI);
    });

    it('inserts the stub before the closing brace, inside the class body', async () => {
      // Regression: symbolRange.endColumn points one past the `}`, so inserting
      // at endColumn emitted the stub AFTER the closing brace (invalid Apex).
      // Apply the edit to the target source and assert the stub lands inside
      // the class body, before the final `}`.
      const callerSource = [
        'public class Caller {',
        '  public void run() {',
        '    Target t = new Target();',
        '    Integer r = t.computeValue(42);',
        '  }',
        '}',
      ].join('\n');
      const callRange = rangeOf(callerSource, 'computeValue');

      const { service } = await buildService(callerSource, [
        { uri: TARGET_URI, source: TARGET_SOURCE },
        { uri: CALLER_URI, source: callerSource },
      ]);

      const actions = await service.processCodeAction({
        textDocument: { uri: CALLER_URI },
        range: callRange,
        context: {
          diagnostics: [methodNotFoundDiagnostic(callRange)],
          triggerKind: 1,
        },
      });

      const declare = actions.find((a) =>
        a.title.startsWith("Declare method 'computeValue'"),
      );
      expect(declare).toBeDefined();

      const edit = (declare!.edit?.documentChanges as any[])[0].edits[0];
      // Apply the single TextEdit to the Target source.
      const targetDoc = TextDocument.create(
        TARGET_URI,
        'apex',
        1,
        TARGET_SOURCE,
      );
      const applied = TextDocument.applyEdits(targetDoc, [edit]);

      // The generated stub must sit INSIDE the class body, i.e. at brace depth
      // >= 1. The bug inserted it one char past the closing `}`, placing it at
      // depth 0 (outside the class). Depth = (opens - closes) before the stub.
      const methodIndex = applied.indexOf('computeValue');
      expect(methodIndex).toBeGreaterThan(-1);
      const before = applied.slice(0, methodIndex);
      const depth =
        (before.match(/\{/g) || []).length - (before.match(/\}/g) || []).length;
      expect(depth).toBeGreaterThanOrEqual(1);
      // Overall braces stay balanced after the insert.
      const opens = (applied.match(/\{/g) || []).length;
      const closes = (applied.match(/\}/g) || []).length;
      expect(opens).toBe(closes);
    });

    it('marks the stub static when the call is on the type name', async () => {
      const callerSource = [
        'public class Caller {',
        '  public void run() {',
        '    Integer r = Target.computeValue(42);',
        '  }',
        '}',
      ].join('\n');
      const callRange = rangeOf(callerSource, 'computeValue');

      const { service } = await buildService(callerSource, [
        { uri: TARGET_URI, source: TARGET_SOURCE },
        { uri: CALLER_URI, source: callerSource },
      ]);

      const actions = await service.processCodeAction({
        textDocument: { uri: CALLER_URI },
        range: callRange,
        context: {
          diagnostics: [methodNotFoundDiagnostic(callRange)],
          triggerKind: 1,
        },
      });

      const declare = actions.find((a) =>
        a.title.startsWith("Declare method 'computeValue'"),
      );
      expect(declare).toBeDefined();
      const newText: string = (declare!.edit?.documentChanges as any[])[0]
        .edits[0].newText;
      expect(newText).toContain(
        'public static Integer computeValue(Integer param1)',
      );
    });

    it('does not offer the fix when the receiver is an interface', async () => {
      const interfaceSource = [
        'public interface Target {',
        '  String existing();',
        '}',
      ].join('\n');
      const callerSource = [
        'public class Caller {',
        '  public void run(Target t) {',
        '    Integer r = t.computeValue(42);',
        '  }',
        '}',
      ].join('\n');
      const callRange = rangeOf(callerSource, 'computeValue');

      const { service } = await buildService(callerSource, [
        { uri: TARGET_URI, source: interfaceSource },
        { uri: CALLER_URI, source: callerSource },
      ]);

      const actions = await service.processCodeAction({
        textDocument: { uri: CALLER_URI },
        range: callRange,
        context: {
          diagnostics: [methodNotFoundDiagnostic(callRange)],
          triggerKind: 1,
        },
      });

      expect(
        actions.find((a) => a.title.startsWith('Declare method')),
      ).toBeUndefined();
    });

    it('does not offer the fix when the receiver is an enum', async () => {
      const enumSource = ['public enum Target {', '  A, B, C', '}'].join('\n');
      const callerSource = [
        'public class Caller {',
        '  public void run() {',
        '    Integer r = Target.computeValue(42);',
        '  }',
        '}',
      ].join('\n');
      const callRange = rangeOf(callerSource, 'computeValue');

      const { service } = await buildService(callerSource, [
        { uri: TARGET_URI, source: enumSource },
        { uri: CALLER_URI, source: callerSource },
      ]);

      const actions = await service.processCodeAction({
        textDocument: { uri: CALLER_URI },
        range: callRange,
        context: {
          diagnostics: [methodNotFoundDiagnostic(callRange)],
          triggerKind: 1,
        },
      });

      expect(
        actions.find((a) => a.title.startsWith('Declare method')),
      ).toBeUndefined();
    });

    it('does not offer the fix when the receiver is not a user class (unresolved/builtin)', async () => {
      const callerSource = [
        'public class Caller {',
        '  public void run() {',
        '    Integer r = System.computeValue(42);',
        '  }',
        '}',
      ].join('\n');
      const callRange = rangeOf(callerSource, 'computeValue');

      // Only the caller is registered; `System` does not resolve to a user class.
      const { service } = await buildService(callerSource, [
        { uri: CALLER_URI, source: callerSource },
      ]);

      const actions = await service.processCodeAction({
        textDocument: { uri: CALLER_URI },
        range: callRange,
        context: {
          diagnostics: [methodNotFoundDiagnostic(callRange)],
          triggerKind: 1,
        },
      });

      expect(
        actions.find((a) => a.title.startsWith('Declare method')),
      ).toBeUndefined();
    });

    it('does not offer the fix for a void-context call', async () => {
      const callerSource = [
        'public class Caller {',
        '  public void run() {',
        '    Target t = new Target();',
        '    t.computeValue(42);',
        '  }',
        '}',
      ].join('\n');
      const callRange = rangeOf(callerSource, 'computeValue');

      const { service } = await buildService(callerSource, [
        { uri: TARGET_URI, source: TARGET_SOURCE },
        { uri: CALLER_URI, source: callerSource },
      ]);

      const actions = await service.processCodeAction({
        textDocument: { uri: CALLER_URI },
        range: callRange,
        context: {
          diagnostics: [methodNotFoundDiagnostic(callRange)],
          triggerKind: 1,
        },
      });

      expect(
        actions.find((a) => a.title.startsWith('Declare method')),
      ).toBeUndefined();
    });

    it('does not throw and offers nothing on syntax-error input', async () => {
      const callerSource = [
        'public class Caller {',
        '  public void run() {',
        '    Integer r = t.computeValue(42', // missing ) and ; and receiver decl
        '  ',
      ].join('\n');
      const callRange = {
        start: { line: 2, character: 18 },
        end: { line: 2, character: 30 },
      };

      const { service } = await buildService(callerSource, [
        { uri: TARGET_URI, source: TARGET_SOURCE },
      ]);

      const params: CodeActionParams = {
        textDocument: { uri: CALLER_URI },
        range: callRange,
        context: {
          diagnostics: [methodNotFoundDiagnostic(callRange)],
          triggerKind: 1,
        },
      };

      await expect(service.processCodeAction(params)).resolves.toBeDefined();
      const actions = await service.processCodeAction(params);
      expect(Array.isArray(actions)).toBe(true);
      expect(
        actions.find((a) => a.title.startsWith('Declare method')),
      ).toBeUndefined();
    });
  });
});
