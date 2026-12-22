/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { enableConsoleLogging, setLogLevel } from '@salesforce/apex-lsp-shared';
import { ApexSymbolManager } from '../../src/symbols/ApexSymbolManager';
import { CompilerService } from '../../src/parser/compilerService';
import { ApexSymbolCollectorListener } from '../../src/parser/listeners/ApexSymbolCollectorListener';
import { FullSymbolCollectorListener } from '../../src/parser/listeners/FullSymbolCollectorListener';
import { ReferenceContext } from '../../src/types/symbolReference';
import {
  initialize as schedulerInitialize,
  shutdown as schedulerShutdown,
  reset as schedulerReset,
} from '../../src/queue/priority-scheduler-utils';
import { Effect } from 'effect';
import * as fs from 'fs';
import * as path from 'path';

describe('ApexSymbolManager - Symbol Resolution Fixes (Parser/AST)', () => {
  let symbolManager: ApexSymbolManager;
  let compilerService: CompilerService;

  beforeAll(async () => {
    // Initialize scheduler before all tests
    await Effect.runPromise(
      schedulerInitialize({
        queueCapacity: 100,
        maxHighPriorityStreak: 50,
        idleSleepMs: 1,
      }),
    );
  });

  afterAll(async () => {
    // Shutdown the scheduler first to stop the background loop
    try {
      await Effect.runPromise(schedulerShutdown());
    } catch (_error) {
      // Ignore errors - scheduler might not be initialized or already shut down
    }
    // Reset scheduler state after shutdown
    try {
      await Effect.runPromise(schedulerReset());
    } catch (_error) {
      // Ignore errors - scheduler might not be initialized
    }
  });

  beforeEach(() => {
    enableConsoleLogging();
    setLogLevel('error'); // Set to 'debug' to see debug messages for troubleshooting
    symbolManager = new ApexSymbolManager();
    compilerService = new CompilerService();
  });

  afterEach(async () => {
    await symbolManager.clear();
  });

  /**
   * Load a fixture file from the symbol-resolution fixtures directory
   */
  const loadFixture = (filename: string): string => {
    const fixturePath = path.join(
      __dirname,
      '../fixtures/symbol-resolution',
      filename,
    );
    return fs.readFileSync(fixturePath, 'utf8');
  };

  /**
   * Compile and add multiple fixture files to the symbol manager
   */
  const compileAndAddFixtures = async (filenames: string[]): Promise<void> => {
    for (const filename of filenames) {
      const sourceCode = loadFixture(filename);
      const fileUri = `file:///test/${filename}`;
      const listener = new ApexSymbolCollectorListener(undefined, 'full');
      const result = compilerService.compile(sourceCode, fileUri, listener);

      if (result.result) {
        await Effect.runPromise(
          symbolManager.addSymbolTable(result.result, fileUri),
        );
      }
    }
    // Wait for reference processing
    await new Promise((resolve) => setTimeout(resolve, 100));
  };

  /**
   * Find the line and character position of a search string in source code
   * @param occurrenceIndex If provided (1-based), finds the nth occurrence (e.g., 2 for second occurrence)
   */
  const findPosition = (
    sourceCode: string,
    searchString: string,
    occurrenceIndex: number = 1,
  ): { line: number; character: number } => {
    const lines = sourceCode.split('\n');
    const targetLineIndex = lines.findIndex((line) =>
      line.includes(searchString),
    );
    expect(targetLineIndex).toBeGreaterThanOrEqual(0);
    // Convert 0-based array index to 1-based line number
    const targetLine = targetLineIndex + 1;
    const targetLineText = lines[targetLineIndex];

    // Find the nth occurrence (1-based)
    let character = -1;
    let currentIndex = 0;
    let searchStart = 0;
    while (currentIndex < occurrenceIndex) {
      const foundIndex = targetLineText.indexOf(searchString, searchStart);
      if (foundIndex < 0) {
        break;
      }
      currentIndex++;
      if (currentIndex === occurrenceIndex) {
        character = foundIndex;
        break;
      }
      searchStart = foundIndex + 1;
    }

    expect(character).toBeGreaterThanOrEqual(0);
    return { line: targetLine, character };
  };

  describe('this.methodName() symbol resolution', () => {
    it('prefers the resolved method over an unknown chained-return placeholder', async () => {
      const sourceCode = loadFixture('ChainedThisMethodCall.cls');
      const fileUri = 'file:///test/ChainedThisMethodCall.worker.cls';
      const result = compilerService.compile(
        sourceCode,
        fileUri,
        new FullSymbolCollectorListener(),
        { collectReferences: true, resolveReferences: true },
      );
      await Effect.runPromise(
        symbolManager.addSymbolTable(result.result!, fileUri),
      );

      const lines = sourceCode.split('\n');
      const lineIndex = lines.findIndex((line) =>
        line.includes('this.locateAccountRecordTypeAutoDeletionService()'),
      );
      const methodStart = lines[lineIndex].indexOf(
        'locateAccountRecordTypeAutoDeletionService',
      );
      const symbol = await symbolManager.getSymbolAtPosition(
        fileUri,
        { line: lineIndex + 1, character: methodStart + 20 },
        'precise',
      );

      expect(symbol?.name).toBe('locateAccountRecordTypeAutoDeletionService');
      expect(symbol?.kind).toBe('method');
      expect(symbol?.fileUri).toBe(fileUri);
    });

    it('resolves this, super, and omitted receivers through the class hierarchy case-insensitively', async () => {
      const baseUri = 'file:///test/ReceiverBase.cls';
      const childUri = 'file:///test/ReceiverChild.cls';
      const baseSource = [
        'public virtual class ReceiverBase {',
        '  protected virtual void inheritedWork() {}',
        '}',
      ].join('\n');
      const childSource = [
        'public class ReceiverChild extends ReceiverBase {',
        '  private String instanceId;',
        '  ReceiverChild(String instanceId) {',
        '    this.instanceId = instanceId;',
        '  }',
        '  protected override void inheritedWork() {}',
        '  void run() {',
        '    this.INHERITEDWORK();',
        '    super.inheritedWork();',
        '    inheritedWork();',
        '  }',
        '}',
      ].join('\n');

      for (const [uri, source] of [
        [baseUri, baseSource],
        [childUri, childSource],
      ] as const) {
        const result = compilerService.compile(
          source,
          uri,
          new FullSymbolCollectorListener(),
          { collectReferences: true, resolveReferences: true },
        );
        await Effect.runPromise(
          symbolManager.addSymbolTable(result.result!, uri),
        );
      }

      const childLines = childSource.split('\n');
      const resolveOnLine = async (lineIndex: number, token: string) =>
        symbolManager.getSymbolAtPosition(
          childUri,
          {
            line: lineIndex + 1,
            character: childLines[lineIndex].indexOf(token) + 2,
          },
          'precise',
        );

      const explicitThis = await resolveOnLine(7, 'INHERITEDWORK');
      const explicitSuper = await resolveOnLine(8, 'inheritedWork');
      const omittedThis = await resolveOnLine(9, 'inheritedWork');
      const explicitField = await resolveOnLine(3, 'instanceId');
      const thisPosition = {
        line: 8,
        character: childLines[7].indexOf('this') + 2,
      };
      const superPosition = {
        line: 9,
        character: childLines[8].indexOf('super') + 2,
      };
      const fieldPosition = {
        line: 4,
        character: childLines[3].indexOf('instanceId') + 2,
      };
      const thisKeyword =
        await symbolManager.getReceiverKeywordTargetAtPosition(
          childUri,
          thisPosition,
        );
      const superKeyword =
        await symbolManager.getReceiverKeywordTargetAtPosition(
          childUri,
          superPosition,
        );

      expect(explicitThis?.fileUri).toBe(childUri);
      expect(explicitThis?.name).toBe('inheritedWork');
      expect(explicitSuper?.fileUri).toBe(baseUri);
      expect(explicitSuper?.name).toBe('inheritedWork');
      expect(omittedThis?.fileUri).toBe(childUri);
      expect(omittedThis?.name).toBe('inheritedWork');
      expect(explicitField?.kind).toBe('field');
      expect(thisKeyword?.fileUri).toBe(childUri);
      expect(thisKeyword?.name).toBe('ReceiverChild');
      expect(superKeyword?.fileUri).toBe(baseUri);
      expect(superKeyword?.name).toBe('ReceiverBase');
      await expect(
        symbolManager.getSymbolAtPosition(childUri, thisPosition, 'precise'),
      ).resolves.toBeNull();
      await expect(
        symbolManager.getSymbolAtPosition(childUri, superPosition, 'precise'),
      ).resolves.toBeNull();
      await expect(
        symbolManager.getReceiverKeywordTargetAtPosition(
          childUri,
          fieldPosition,
        ),
      ).resolves.toBeNull();
    });

    it('resolves receiver keywords when the member chain spans lines', async () => {
      const fileUri = 'file:///test/MultilineReceiver.cls';
      const source = [
        'public class MultilineReceiver {',
        '  String value;',
        '  void run() {',
        '    this',
        '      .value = super',
        '      .toString();',
        '  }',
        '}',
      ].join('\n');
      const result = compilerService.compile(
        source,
        fileUri,
        new FullSymbolCollectorListener(),
        { collectReferences: true, resolveReferences: true },
      );
      await Effect.runPromise(
        symbolManager.addSymbolTable(result.result!, fileUri),
      );

      const lines = source.split('\n');
      const thisTarget = await symbolManager.getReceiverKeywordTargetAtPosition(
        fileUri,
        { line: 4, character: lines[3].indexOf('this') + 2 },
      );

      expect(thisTarget?.name).toBe('MultilineReceiver');
    });

    it('prefers a scoped value over a same-named enum for variable usage', async () => {
      const fileUri = 'file:///test/EnumShadow.cls';
      const source = [
        'public class EnumShadow {',
        '  enum Status { OPEN, CLOSED }',
        '  void run() {',
        '    Status Status = null;',
        '    System.debug(Status);',
        '  }',
        '}',
      ].join('\n');
      const result = compilerService.compile(
        source,
        fileUri,
        new FullSymbolCollectorListener(),
        { collectReferences: true, resolveReferences: true },
      );
      await Effect.runPromise(
        symbolManager.addSymbolTable(result.result!, fileUri),
      );

      const usageLine = source.split('\n')[4];
      const resolved = await symbolManager.getSymbolAtPosition(
        fileUri,
        { line: 5, character: usageLine.lastIndexOf('Status') + 2 },
        'precise',
      );

      expect(resolved?.name).toBe('Status');
      expect(resolved?.kind).toBe('variable');
    });

    it('resolves an inner enum at both its declaration and same-file usage', async () => {
      const fileUri = 'file:///test/InnerEnum.cls';
      const source = [
        'public class InnerEnum {',
        '  public enum StatusType { ACTIVE, INACTIVE }',
        '  public void update(StatusType status) {}',
        '}',
      ].join('\n');
      const result = compilerService.compile(
        source,
        fileUri,
        new FullSymbolCollectorListener(),
        { collectReferences: true, resolveReferences: true },
      );
      await Effect.runPromise(
        symbolManager.addSymbolTable(result.result!, fileUri),
      );

      const declaration = await symbolManager.getSymbolAtPosition(
        fileUri,
        { line: 2, character: 16 },
        'precise',
      );
      const usage = await symbolManager.getSymbolAtPosition(
        fileUri,
        { line: 3, character: 24 },
        'precise',
      );

      expect(declaration?.name).toBe('StatusType');
      expect(declaration?.kind).toBe('enum');
      expect(usage?.id).toBe(declaration?.id);
    });

    it('should resolve method name in this.methodName() expression', async () => {
      const sourceCode = loadFixture('ThisMethodCall.cls');
      const fileUri = 'file:///test/ThisMethodCall.cls';

      const listener = new ApexSymbolCollectorListener(undefined, 'full');
      const result = compilerService.compile(sourceCode, fileUri, listener);

      if (result.result) {
        await Effect.runPromise(
          symbolManager.addSymbolTable(result.result, fileUri),
        );
      }

      // Wait for reference processing
      await new Promise((resolve) => setTimeout(resolve, 100));

      // Calculate position: find the method name in the source code
      const position = findPosition(
        sourceCode,
        'locateAccountRecordTypeAutoDeletionService',
      );

      // Test symbol resolution on method name in "this.locateAccountRecordTypeAutoDeletionService()"
      const symbol = await symbolManager.getSymbolAtPosition(
        fileUri,
        position,
        'precise',
      );

      expect(symbol).toBeDefined();
      expect(symbol?.name).toBe('locateAccountRecordTypeAutoDeletionService');
      expect(symbol?.kind).toBe('method');
      expect(symbol?.fileUri).toBe(fileUri);
    });

    it('should resolve method name in chained this.methodName().anotherMethod() expression', async () => {
      // Compile both files - TestClass and AccountRecordTypeAutoDeletionService
      await compileAndAddFixtures([
        'ChainedThisMethodCall.cls',
        'AccountRecordTypeAutoDeletionService.cls',
      ]);

      const sourceCode = loadFixture('ChainedThisMethodCall.cls');
      const fileUri = 'file:///test/ChainedThisMethodCall.cls';

      // Calculate positions - find the method calls in chained expression
      // Need to find the call (with "this.") not the declaration
      const lines = sourceCode.split('\n');
      const firstMethodLineIndex = lines.findIndex((line) =>
        line.includes('this.locateAccountRecordTypeAutoDeletionService()'),
      );
      expect(firstMethodLineIndex).toBeGreaterThanOrEqual(0);
      const firstMethodLine = firstMethodLineIndex + 1;
      const firstMethodLineText = lines[firstMethodLineIndex];
      const firstMethodStart = firstMethodLineText.indexOf(
        'locateAccountRecordTypeAutoDeletionService',
      );
      const firstMethodPosition = {
        line: firstMethodLine,
        character: firstMethodStart,
      };

      const secondMethodLineIndex = lines.findIndex((line) =>
        line.includes('.getAccountRecordTypeAutoDeletionModel()'),
      );
      expect(secondMethodLineIndex).toBeGreaterThanOrEqual(0);
      const secondMethodLine = secondMethodLineIndex + 1;
      const secondMethodLineText = lines[secondMethodLineIndex];
      const secondMethodStart = secondMethodLineText.indexOf(
        'getAccountRecordTypeAutoDeletionModel',
      );
      const secondMethodPosition = {
        line: secondMethodLine,
        character: secondMethodStart,
      };

      // Diagnostic: Check what references are found at the position
      const referencesAtPosition = await symbolManager.getReferencesAtPosition(
        fileUri,
        firstMethodPosition,
      );
      console.log(
        `[DEBUG] Found ${referencesAtPosition.length} references at position ` +
          `${firstMethodPosition.line}:${firstMethodPosition.character}`,
      );
      const chainedRefs = referencesAtPosition.filter(
        (ref) =>
          (ref as any).chainNodes && Array.isArray((ref as any).chainNodes),
      );
      console.log(`[DEBUG] Found ${chainedRefs.length} chained references`);
      chainedRefs.forEach((ref, idx) => {
        const chainNodes = (ref as any).chainNodes;
        console.log(
          `[DEBUG] Chained reference ${idx}: name="${ref.name}", ` +
            `has ${chainNodes.length} nodes`,
        );
        chainNodes.forEach((node: any, nodeIdx: number) => {
          console.log(
            `[DEBUG]   Node ${nodeIdx}: name="${node.name}", context=${node.context}, ` +
              `location=${node.location?.identifierRange?.startLine}:${node.location?.identifierRange?.startColumn}`,
          );
        });
      });

      // Test symbol resolution on first method name
      const symbol1 = await symbolManager.getSymbolAtPosition(
        fileUri,
        firstMethodPosition,
        'precise',
      );

      expect(symbol1).toBeDefined();
      expect(symbol1?.name).toBe('locateAccountRecordTypeAutoDeletionService');
      expect(symbol1?.kind).toBe('method');

      // Test symbol resolution on second method name
      const symbol2 = await symbolManager.getSymbolAtPosition(
        fileUri,
        secondMethodPosition,
        'precise',
      );

      expect(symbol2).toBeDefined();
      expect(symbol2?.name).toBe('getAccountRecordTypeAutoDeletionModel');
      expect(symbol2?.kind).toBe('method');
    });
  });

  describe('new ClassName() symbol resolution', () => {
    it('should resolve class name in new ClassName() expression', async () => {
      // Compile both files - TestClass and AccountAutoDeletionSettingsVMapper
      await compileAndAddFixtures([
        'NewExpression.cls',
        'AccountAutoDeletionSettingsVMapper.cls',
      ]);

      const sourceCode = loadFixture('NewExpression.cls');
      const fileUri = 'file:///test/NewExpression.cls';

      // Calculate position: find the class name after "new " in the source code
      const lines = sourceCode.split('\n');
      const targetLineIndex = lines.findIndex((line) =>
        line.includes('new AccountAutoDeletionSettingsVMapper'),
      );
      expect(targetLineIndex).toBeGreaterThanOrEqual(0);
      const targetLine = targetLineIndex + 1;
      const targetLineText = lines[targetLineIndex];
      const newPos = targetLineText.indexOf('new ');
      const classNameStart = targetLineText.indexOf(
        'AccountAutoDeletionSettingsVMapper',
        newPos,
      );
      const position = { line: targetLine, character: classNameStart };

      // Test symbol resolution on class name in "new AccountAutoDeletionSettingsVMapper()"
      const symbol = await symbolManager.getSymbolAtPosition(
        fileUri,
        position,
        'precise',
      );

      expect(symbol).toBeDefined();
      expect(symbol?.name).toBe('AccountAutoDeletionSettingsVMapper');
      expect(symbol?.kind).toBe('class');
    });

    it('should resolve class name in new List<ClassName>() expression', async () => {
      // Compile both files - TestClass and DualListboxValueVModel
      await compileAndAddFixtures([
        'NewGenericExpression.cls',
        'DualListboxValueVModel.cls',
      ]);

      const sourceCode = loadFixture('NewGenericExpression.cls');
      const fileUri = 'file:///test/NewGenericExpression.cls';

      // Resolve cross-file references to ensure the class is indexed and available
      await Effect.runPromise(
        symbolManager.resolveCrossFileReferencesForFile(fileUri),
      );

      // Calculate position: find DualListboxValueVModel in the generic type parameter
      // Find the occurrence in the constructor call (second occurrence), not the type declaration
      // The first occurrence is in "List<DualListboxValueVModel> list" (type declaration)
      // The second occurrence is in "new List<DualListboxValueVModel>()" (constructor call)
      const position = findPosition(sourceCode, 'DualListboxValueVModel', 2);

      // Diagnostic: Check what references are found at the position
      const referencesAtPosition = await symbolManager.getReferencesAtPosition(
        fileUri,
        position,
      );
      console.log(
        `[DEBUG] Found ${referencesAtPosition.length} references at position ${position.line}:${position.character}`,
      );
      referencesAtPosition.forEach((ref, idx) => {
        console.log(
          `[DEBUG] Reference ${idx}: name="${ref.name}", context=${ref.context}, ` +
            `location=${ref.location.identifierRange.startLine}:${ref.location.identifierRange.startColumn}-` +
            `${ref.location.identifierRange.endLine}:${ref.location.identifierRange.endColumn}`,
        );
      });

      // Verify the class exists in the symbol manager
      const classSymbols = await symbolManager.findSymbolByName(
        'DualListboxValueVModel',
      );
      console.log(
        `[DEBUG] Found ${classSymbols.length} symbols with name 'DualListboxValueVModel'`,
      );
      classSymbols.forEach((s, idx) => {
        console.log(
          `[DEBUG] Symbol ${idx}: name="${s.name}", kind=${s.kind}, fileUri=${s.fileUri}`,
        );
      });

      // Test symbol resolution on class name in generic type
      const symbol = await symbolManager.getSymbolAtPosition(
        fileUri,
        position,
        'precise',
      );

      expect(symbol).toBeDefined();
      expect(symbol?.name).toBe('DualListboxValueVModel');
      expect(symbol?.kind).toBe('class');
    });
  });

  describe('cross-file ambiguity classification', () => {
    it('does not resolve an ambiguous class reference when the parser records a colocated value call', async () => {
      const targetUri = 'file:///test/AmbiguousReceiverTarget.cls';
      const consumerUri = 'file:///test/AmbiguousReceiverConsumer.cls';
      const targetResult = compilerService.compile(
        'public class AmbiguousReceiverTarget { public void next() {} }',
        targetUri,
        new FullSymbolCollectorListener(),
        { collectReferences: true, resolveReferences: true },
      );
      const consumerResult = compilerService.compile(
        [
          'public class AmbiguousReceiverConsumer {',
          '  public AmbiguousReceiverTarget receiver() { return null; }',
          '  public void run() { receiver().next(); }',
          '}',
        ].join('\n'),
        consumerUri,
        new FullSymbolCollectorListener(),
        { collectReferences: true, resolveReferences: true },
      );
      await Effect.runPromise(
        symbolManager.addSymbolTable(targetResult.result!, targetUri),
      );
      await Effect.runPromise(
        symbolManager.addSymbolTable(consumerResult.result!, consumerUri),
      );

      const table = await symbolManager.getSymbolTableForFile(consumerUri);
      const receiverValueReference = table
        ?.getAllReferences()
        .find(
          (reference) =>
            reference.name === 'receiver' &&
            reference.context === ReferenceContext.METHOD_CALL,
        );
      expect(receiverValueReference).toBeDefined();
      const colocatedValueReference = {
        ...receiverValueReference!,
        name: 'AmbiguousReceiverTarget',
        resolvedSymbolId: undefined,
      };
      const ambiguousClassReference = {
        ...colocatedValueReference,
        context: ReferenceContext.CLASS_REFERENCE,
      };
      table!.addTypeReference(colocatedValueReference);
      table!.addTypeReference(ambiguousClassReference);

      await Effect.runPromise(
        symbolManager.resolveCrossFileReferencesForFile(consumerUri),
      );

      expect(ambiguousClassReference.resolvedSymbolId).toBeUndefined();
    });

    it('resolves cross-file generic parameter and declaration types', async () => {
      const targetUri = 'file:///test/GenericTarget.cls';
      const consumerUri = 'file:///test/GenericConsumer.cls';
      const targetResult = compilerService.compile(
        'public class GenericTarget {}',
        targetUri,
        new FullSymbolCollectorListener(),
        { collectReferences: true, resolveReferences: true },
      );
      const consumerResult = compilerService.compile(
        [
          'public class GenericConsumer {',
          '  List<GenericTarget> targets;',
          '  public GenericTarget build(GenericTarget input) {',
          '    GenericTarget local = input;',
          '    return input;',
          '  }',
          '}',
        ].join('\n'),
        consumerUri,
        new FullSymbolCollectorListener(),
        { collectReferences: true, resolveReferences: true },
      );
      await Effect.runPromise(
        symbolManager.addSymbolTable(targetResult.result!, targetUri),
      );
      await Effect.runPromise(
        symbolManager.addSymbolTable(consumerResult.result!, consumerUri),
      );

      await Effect.runPromise(
        symbolManager.resolveCrossFileReferencesForFile(consumerUri),
      );

      const references = (await symbolManager.getSymbolTableForFile(
        consumerUri,
      ))!.getAllReferences();
      const genericParameter = references.find(
        (reference) =>
          reference.name === 'GenericTarget' &&
          reference.context === ReferenceContext.GENERIC_PARAMETER_TYPE,
      );
      const declarationReferences = references.filter(
        (reference) =>
          reference.name === 'GenericTarget' &&
          reference.context === ReferenceContext.TYPE_DECLARATION,
      );

      expect(genericParameter?.resolvedSymbolId).toBeDefined();
      expect(declarationReferences.length).toBeGreaterThan(0);
      expect(
        declarationReferences.every(
          (reference) => reference.resolvedSymbolId !== undefined,
        ),
      ).toBe(true);
    });
  });

  describe('method declaration symbol resolution', () => {
    it('should resolve method name when hovering on method name in declaration', async () => {
      const sourceCode = loadFixture('MethodDeclaration.cls');
      const fileUri = 'file:///test/MethodDeclaration.cls';

      const listener = new ApexSymbolCollectorListener(undefined, 'full');
      const result = compilerService.compile(sourceCode, fileUri, listener);

      if (result.result) {
        await Effect.runPromise(
          symbolManager.addSymbolTable(result.result, fileUri),
        );
      }

      // Wait for reference processing
      await new Promise((resolve) => setTimeout(resolve, 100));

      // Calculate position: find getInstance in the method declaration
      const position = findPosition(sourceCode, 'getInstance');

      // Test symbol resolution on method name in declaration
      const symbol = await symbolManager.getSymbolAtPosition(
        fileUri,
        position,
        'precise',
      );

      expect(symbol).toBeDefined();
      expect(symbol?.name).toBe('getInstance');
      expect(symbol?.kind).toBe('method');
      expect(symbol?.fileUri).toBe(fileUri);
    });

    it('should resolve method name when hovering on method name in private method declaration', async () => {
      const sourceCode = loadFixture('PrivateMethodDeclaration.cls');
      const fileUri = 'file:///test/PrivateMethodDeclaration.cls';

      const listener = new ApexSymbolCollectorListener(undefined, 'full');
      const result = compilerService.compile(sourceCode, fileUri, listener);

      if (result.result) {
        await Effect.runPromise(
          symbolManager.addSymbolTable(result.result, fileUri),
        );
      }

      // Wait for reference processing
      await new Promise((resolve) => setTimeout(resolve, 100));

      // Calculate position: find privateMethod in the method declaration
      const position = findPosition(sourceCode, 'privateMethod');

      // Test symbol resolution on private method name in declaration
      const symbol = await symbolManager.getSymbolAtPosition(
        fileUri,
        position,
        'precise',
      );

      expect(symbol).toBeDefined();
      expect(symbol?.name).toBe('privateMethod');
      expect(symbol?.kind).toBe('method');
    });
  });

  describe('assignment LHS symbol resolution', () => {
    it('should resolve private static field when hovering on assignment LHS', async () => {
      // Compile both files - TestClass and AccountAutoDeletionSettingsVMapper
      await compileAndAddFixtures([
        'AssignmentLHS.cls',
        'AccountAutoDeletionSettingsVMapper.cls',
      ]);

      const sourceCode = loadFixture('AssignmentLHS.cls');
      const fileUri = 'file:///test/AssignmentLHS.cls';

      // Calculate position: find instance in assignment (instance = new ...)
      const lines = sourceCode.split('\n');
      const targetLineIndex = lines.findIndex((line) =>
        line.includes('instance = new'),
      );
      expect(targetLineIndex).toBeGreaterThanOrEqual(0);
      const targetLine = targetLineIndex + 1;
      const targetLineText = lines[targetLineIndex];
      const instanceStart = targetLineText.indexOf('instance');
      const instancePosition = { line: targetLine, character: instanceStart };

      // Test symbol resolution on instance in assignment LHS
      const symbol = await symbolManager.getSymbolAtPosition(
        fileUri,
        instancePosition,
        'precise',
      );

      expect(symbol).toBeDefined();
      expect(symbol?.name).toBe('instance');
      expect(symbol?.kind).toBe('field');
      expect(symbol?.modifiers?.isStatic).toBe(true);
      expect(symbol?.modifiers?.visibility).toBe('private');
    });

    it('should resolve private static field when hovering on assignment LHS in if condition', async () => {
      // Compile both files - TestClass and AccountAutoDeletionSettingsVMapper
      await compileAndAddFixtures([
        'AssignmentLHSInCondition.cls',
        'AccountAutoDeletionSettingsVMapper.cls',
      ]);

      const sourceCode = loadFixture('AssignmentLHSInCondition.cls');
      const fileUri = 'file:///test/AssignmentLHSInCondition.cls';

      // Calculate position: find instance in if condition (if (instance == null))
      const lines = sourceCode.split('\n');
      const targetLineIndex = lines.findIndex((line) =>
        line.includes('if (instance == null)'),
      );
      expect(targetLineIndex).toBeGreaterThanOrEqual(0);
      const targetLine = targetLineIndex + 1;
      const targetLineText = lines[targetLineIndex];
      const instanceStart = targetLineText.indexOf('instance');
      const instancePosition = { line: targetLine, character: instanceStart };

      // Test symbol resolution on instance in if condition
      const symbol = await symbolManager.getSymbolAtPosition(
        fileUri,
        instancePosition,
        'precise',
      );

      expect(symbol).toBeDefined();
      expect(symbol?.name).toBe('instance');
      expect(symbol?.kind).toBe('field');
      expect(symbol?.modifiers?.isStatic).toBe(true);
      expect(symbol?.modifiers?.visibility).toBe('private');
    });
  });

  describe('on-demand enrichment for private symbols', () => {
    it('should enrich SymbolTable when hovering on private field that was not initially indexed', async () => {
      // Compile both files - TestClass and AccountAutoDeletionSettingsVMapper
      await compileAndAddFixtures([
        'OnDemandEnrichment.cls',
        'AccountAutoDeletionSettingsVMapper.cls',
      ]);

      const sourceCode = loadFixture('OnDemandEnrichment.cls');
      const fileUri = 'file:///test/OnDemandEnrichment.cls';

      // Calculate position: find instance in if condition
      const lines = sourceCode.split('\n');
      const targetLineIndex = lines.findIndex((line) =>
        line.includes('if (instance == null)'),
      );
      expect(targetLineIndex).toBeGreaterThanOrEqual(0);
      const targetLine = targetLineIndex + 1;
      const targetLineText = lines[targetLineIndex];
      const instanceStart = targetLineText.indexOf('instance');
      const instancePosition = { line: targetLine, character: instanceStart };

      // Test symbol resolution on private field - should work even if initially only public-api was indexed
      const symbol = await symbolManager.getSymbolAtPosition(
        fileUri,
        instancePosition,
        'precise',
      );

      expect(symbol).toBeDefined();
      expect(symbol?.name).toBe('instance');
      expect(symbol?.kind).toBe('field');
      expect(symbol?.modifiers?.visibility).toBe('private');
    });
  });

  describe('cross-file enum symbol resolution', () => {
    it('resolves a closed public enum qualifier and value in its consumer', async () => {
      const producerUri = 'file:///test/VisibilityMix.cls';
      const nestedProducerUri = 'file:///test/MyNested.cls';
      const consumerUri = 'file:///test/VisibilityConsumer.cls';
      const producerSource =
        'public enum VisibilityMix { PUBLIC_VALUE, INTERNAL_VALUE }';
      const nestedProducerSource = [
        'public with sharing class MyNested {',
        '  public enum MyNestedEnum { X, Y, Z }',
        '}',
      ].join('\n');
      const consumerSource = [
        'public class VisibilityConsumer {',
        '  void run() {',
        '    VisibilityMix value = VisibilityMix.PUBLIC_VALUE;',
        '    MyNested.MyNestedEnum nestedValue = MyNested.MyNestedEnum.Z;',
        '  }',
        '}',
      ].join('\n');

      const producerResult = compilerService.compileLayered(
        producerSource,
        producerUri,
        ['public-api'],
      );
      await Effect.runPromise(
        symbolManager.addSymbolTable(producerResult.result!, producerUri),
      );
      const nestedProducerResult = compilerService.compileLayered(
        nestedProducerSource,
        nestedProducerUri,
        ['public-api'],
      );
      await Effect.runPromise(
        symbolManager.addSymbolTable(
          nestedProducerResult.result!,
          nestedProducerUri,
        ),
      );

      const consumerResult = compilerService.compile(
        consumerSource,
        consumerUri,
        new FullSymbolCollectorListener(),
        { collectReferences: true, resolveReferences: true },
      );
      await Effect.runPromise(
        symbolManager.addSymbolTable(consumerResult.result!, consumerUri),
      );
      await Effect.runPromise(
        symbolManager.resolveCrossFileReferencesForFile(consumerUri),
      );

      const line = consumerSource.split('\n')[2];
      const qualifierStart = line.lastIndexOf('VisibilityMix');
      const valueStart = line.indexOf('PUBLIC_VALUE');
      const nestedLine = consumerSource.split('\n')[3];
      const nestedEnumStart = nestedLine.lastIndexOf('MyNestedEnum');
      const nestedValueStart = nestedLine.indexOf('Z');
      const qualifier = await symbolManager.getSymbolAtPosition(
        consumerUri,
        { line: 3, character: qualifierStart + 2 },
        'precise',
      );
      const value = await symbolManager.getSymbolAtPosition(
        consumerUri,
        { line: 3, character: valueStart + 2 },
        'precise',
      );
      const nestedEnum = await symbolManager.getSymbolAtPosition(
        consumerUri,
        { line: 4, character: nestedEnumStart + 2 },
        'precise',
      );
      const nestedValue = await symbolManager.getSymbolAtPosition(
        consumerUri,
        { line: 4, character: nestedValueStart + 1 },
        'precise',
      );

      expect(qualifier).toMatchObject({
        name: 'VisibilityMix',
        kind: 'enum',
        fileUri: producerUri,
      });
      expect(value).toMatchObject({
        name: 'PUBLIC_VALUE',
        kind: 'enumValue',
        fileUri: producerUri,
      });
      expect(nestedEnum).toMatchObject({
        name: 'MyNestedEnum',
        kind: 'enum',
        fileUri: nestedProducerUri,
      });
      expect(nestedValue).toMatchObject({
        name: 'Z',
        kind: 'enumValue',
        fileUri: nestedProducerUri,
      });
    });
  });

  describe('identifierRange accuracy', () => {
    it('should have accurate identifierRange for method references in this.methodName()', async () => {
      const sourceCode = loadFixture('IdentifierRangeMethod.cls');
      const fileUri = 'file:///test/IdentifierRangeMethod.cls';

      const listener = new ApexSymbolCollectorListener(undefined, 'full');
      const result = compilerService.compile(sourceCode, fileUri, listener);

      if (result.result) {
        await Effect.runPromise(
          symbolManager.addSymbolTable(result.result, fileUri),
        );
      }

      // Wait for reference processing
      await new Promise((resolve) => setTimeout(resolve, 100));

      // Calculate position: find the method name in the source code
      const position = findPosition(
        sourceCode,
        'locateAccountRecordTypeAutoDeletionService',
      );

      // Get references at the method name position
      const symbolTable = result.result;
      const references = symbolTable?.getReferencesAtPosition(position);

      expect(references).toBeDefined();
      expect(references?.length).toBeGreaterThan(0);

      // Verify the reference has accurate identifierRange
      const methodRef = references?.find(
        (ref) => ref.name === 'locateAccountRecordTypeAutoDeletionService',
      );
      expect(methodRef).toBeDefined();
      expect(methodRef?.location.identifierRange.startLine).toBe(position.line);
      expect(methodRef?.location.identifierRange.endLine).toBe(position.line);
      // The identifierRange should cover only the method name, not the entire expression
      expect(methodRef?.location.identifierRange.startColumn).toBeDefined();
      expect(methodRef?.location.identifierRange.endColumn).toBeDefined();
      expect(methodRef!.location.identifierRange.endColumn).toBeGreaterThan(
        methodRef!.location.identifierRange.startColumn,
      );
    });

    it('should have accurate identifierRange for constructor call references', async () => {
      // Compile both files - TestClass and AccountAutoDeletionSettingsVMapper
      await compileAndAddFixtures([
        'IdentifierRangeConstructor.cls',
        'AccountAutoDeletionSettingsVMapper.cls',
      ]);

      const sourceCode = loadFixture('IdentifierRangeConstructor.cls');
      const fileUri = 'file:///test/IdentifierRangeConstructor.cls';

      // Compile to get symbol table for reference lookup
      const listener = new ApexSymbolCollectorListener(undefined, 'full');
      const result = compilerService.compile(sourceCode, fileUri, listener);

      // Calculate position: find the class name after "new " in the source code
      const lines = sourceCode.split('\n');
      const targetLineIndex = lines.findIndex((line) =>
        line.includes('new AccountAutoDeletionSettingsVMapper'),
      );
      expect(targetLineIndex).toBeGreaterThanOrEqual(0);
      const targetLine = targetLineIndex + 1;
      const targetLineText = lines[targetLineIndex];
      const newPos = targetLineText.indexOf('new ');
      const classNameStart = targetLineText.indexOf(
        'AccountAutoDeletionSettingsVMapper',
        newPos,
      );
      const position = { line: targetLine, character: classNameStart };

      // Get references at the class name position in new expression
      const symbolTable = result.result;
      const references = symbolTable?.getReferencesAtPosition(position);

      expect(references).toBeDefined();
      expect(references?.length).toBeGreaterThan(0);

      // Verify the reference has accurate identifierRange
      const constructorRef = references?.find(
        (ref) => ref.name === 'AccountAutoDeletionSettingsVMapper',
      );
      expect(constructorRef).toBeDefined();
      expect(constructorRef?.location.identifierRange.startLine).toBe(
        position.line,
      );
      expect(constructorRef?.location.identifierRange.endLine).toBe(
        position.line,
      );
      // The identifierRange should cover only the class name, not the entire new expression
      expect(
        constructorRef?.location.identifierRange.startColumn,
      ).toBeDefined();
      expect(constructorRef?.location.identifierRange.endColumn).toBeDefined();
      expect(
        constructorRef!.location.identifierRange.endColumn,
      ).toBeGreaterThan(constructorRef!.location.identifierRange.startColumn);
    });
  });
});
