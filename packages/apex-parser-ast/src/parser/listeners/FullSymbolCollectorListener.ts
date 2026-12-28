/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { getLogger } from '@salesforce/apex-lsp-shared';
import {
  ApexParseTreeWalker,
  CompilationUnitContext,
  TriggerUnitContext,
  BlockContext,
} from '@apexdevtools/apex-parser';

import { BaseApexParserListener } from './BaseApexParserListener';
import { ApexErrorListener } from './ApexErrorListener';
import { ApexSymbolCollectorListener } from './ApexSymbolCollectorListener';
import { ApexReferenceCollectorListener } from './ApexReferenceCollectorListener';
import { BlockContentListener } from './BlockContentListener';
import { StructureListener } from './StructureListener';
import { ApexReferenceResolver } from '../references/ApexReferenceResolver';
import { SymbolTable } from '../../types/symbol';

interface SemanticError {
  type: 'semantic';
  severity: 'error' | 'warning';
  message: string;
  line: number;
  column: number;
  fileUri: string;
}

export interface FullSymbolCollectorListenerOptions {
  /**
   * Collect local variables, nested method scopes, and body expression
   * references. Declaration-only consumers can disable this while retaining
   * the full collector's declaration and range behavior.
   */
  readonly collectBlockContent?: boolean;
  /**
   * Controls the body pass independently of declaration collection. Defaults
   * to `full`; `references-only` retains parser-owned body references without
   * collecting local symbols or block scopes.
   */
  readonly blockContentMode?: 'full' | 'references-only' | 'none';
}

/**
 * Full symbol collector listener that uses ApexSymbolCollectorListener with 'full' detail level
 * + reference collector + resolver to achieve feature parity with the original ApexSymbolCollectorListener.
 *
 * This wrapper internally uses:
 * - ApexSymbolCollectorListener with 'full' detail level (collects all symbols with correct scope context)
 * - ApexReferenceCollectorListener (declaration reference collection via delegation)
 * - BlockContentListener (block-level symbol table population as separate pass)
 * - ApexReferenceResolver (reference resolution)
 *
 */
export class FullSymbolCollectorListener extends BaseApexParserListener<SymbolTable> {
  private readonly logger = getLogger();
  private symbolTable: SymbolTable;
  private currentFilePath: string = '';
  protected projectNamespace: string | undefined = undefined;
  private enableReferenceCorrection: boolean = true;
  private readonly blockContentMode: 'full' | 'references-only' | 'none';
  protected errorListener: ApexErrorListener | null = null;

  // Internal listeners
  private structureListener: StructureListener;
  private symbolCollector: ApexSymbolCollectorListener;
  private referenceCollector: ApexReferenceCollectorListener;
  private blockContentListener: BlockContentListener;
  private referenceResolver: ApexReferenceResolver;

  // Track if we've been walked (to know when to apply reference collection/resolution)
  private hasBeenWalked: boolean = false;
  private parseTree:
    CompilationUnitContext | TriggerUnitContext | BlockContext | null = null;

  /**
   * Creates a new instance of the FullSymbolCollectorListener.
   * @param symbolTable Optional existing symbol table to use. If not provided, a new one will be created.
   * @param options Collection options for consumers with narrower needs.
   */
  constructor(
    symbolTable?: SymbolTable,
    options: FullSymbolCollectorListenerOptions = {},
  ) {
    super();
    this.symbolTable = symbolTable || new SymbolTable();
    this.blockContentMode =
      options.blockContentMode ??
      (options.collectBlockContent === false ? 'none' : 'full');

    this.structureListener = new StructureListener(this.symbolTable);
    this.symbolCollector = new ApexSymbolCollectorListener(
      this.symbolTable,
      'full',
    );
    this.referenceCollector = new ApexReferenceCollectorListener(
      this.symbolTable,
    );
    this.blockContentListener = new BlockContentListener(this.symbolTable, {
      referencesOnly: this.blockContentMode === 'references-only',
    });
    this.referenceResolver = new ApexReferenceResolver();
  }

  /**
   * Set the project namespace for this compilation
   */
  setProjectNamespace(namespace: string): void {
    this.projectNamespace = namespace;
    this.symbolCollector.setProjectNamespace(namespace);
    this.logger.debug(() => `Set project namespace to: ${namespace}`);
  }

  /**
   * Set the current file path for this compilation
   */
  setCurrentFileUri(fileUri: string): void {
    this.currentFilePath = fileUri;
    this.symbolTable.setFileUri(fileUri);
    this.structureListener.setCurrentFileUri(fileUri);
    this.symbolCollector.setCurrentFileUri(fileUri);
    this.referenceCollector.setCurrentFileUri(fileUri);
    this.blockContentListener.setCurrentFileUri(fileUri);
    this.logger.debug(() => `Set current file path to: ${fileUri}`);
  }

  /**
   * Set whether to enable reference correction
   * @param enabled Whether to enable reference correction (defaults to true)
   */
  setEnableReferenceCorrection(enabled: boolean): void {
    this.enableReferenceCorrection = enabled;
    this.symbolCollector.setEnableReferenceCorrection(enabled);
    this.logger.debug(
      () => `Reference correction ${enabled ? 'enabled' : 'disabled'}`,
    );
  }

  /**
   * Set the error listener
   */
  setErrorListener(errorListener: ApexErrorListener): void {
    this.errorListener = errorListener;
    this.symbolCollector.setErrorListener(errorListener);
    this.referenceCollector.setErrorListener(errorListener);
    this.blockContentListener.setErrorListener(errorListener);
  }

  /**
   * Get the collected symbol table
   */
  getResult(): SymbolTable {
    return this.symbolTable;
  }

  /**
   * Get all semantic errors (delegates to ApexErrorListener)
   */
  getErrors(): SemanticError[] {
    if (!this.errorListener) {
      return [];
    }
    const errors = this.errorListener.getErrors();
    return errors.map((error) => ({
      type: 'semantic' as const,
      severity:
        error.severity === 'error'
          ? 'error'
          : ('warning' as 'error' | 'warning'),
      message: error.message,
      line: error.line,
      column: error.column,
      fileUri: this.currentFilePath,
    }));
  }

  /**
   * Get all semantic warnings (delegates to ApexErrorListener)
   */
  getWarnings(): string[] {
    if (!this.errorListener) {
      return [];
    }
    const errors = this.errorListener.getErrors();
    return errors.filter((e) => e.severity === 'warning').map((e) => e.message);
  }

  /**
   * Create a new instance of this listener with a fresh SymbolTable
   */
  createNewInstance(): BaseApexParserListener<SymbolTable> {
    const newTable = new SymbolTable();
    return new FullSymbolCollectorListener(newTable, {
      blockContentMode: this.blockContentMode,
    });
  }

  /**
   * Apply all listeners to the parse tree
   * This is called from exitCompilationUnit/exitTriggerUnit after the parse tree is complete
   */
  private applyAllListeners(): void {
    if (!this.parseTree || this.hasBeenWalked) {
      return;
    }

    // Step 0: Establish block structure (must run first)
    ApexParseTreeWalker.DEFAULT.walk(this.structureListener, this.parseTree);

    // Apply enhanced ApexSymbolCollectorListener with 'full' detail level
    ApexParseTreeWalker.DEFAULT.walk(this.symbolCollector, this.parseTree);
    if (this.parseTree instanceof BlockContext) {
      // Anonymous root: the walker does not fire exitAnonymousUnit, so run the
      // collector's second pass (reference context correction) explicitly.
      this.symbolCollector.exitAnonymousUnit();
    }

    if (this.blockContentMode !== 'none') {
      // Block-level content (local variables, block scopes, expression references)
      ApexParseTreeWalker.DEFAULT.walk(
        this.blockContentListener,
        this.parseTree,
      );
    }

    // Apply reference resolver if enabled
    if (this.enableReferenceCorrection) {
      this.referenceResolver.resolveSameFileReferences(
        this.symbolTable,
        this.currentFilePath,
      );
    }

    this.hasBeenWalked = true;
  }

  // Capture parse tree when entering compilation/trigger units
  // Track modifiers/annotations during walk, then apply all listeners when exiting

  enterCompilationUnit(ctx: CompilationUnitContext): void {
    this.parseTree = ctx;
    this.hasBeenWalked = false;
  }

  exitCompilationUnit(): void {
    // Apply all listeners (walks parse tree with each listener)
    // This will process all symbols and collect references
    this.applyAllListeners();
  }

  enterTriggerUnit(ctx: TriggerUnitContext): void {
    this.parseTree = ctx;
    this.hasBeenWalked = false;
  }

  exitTriggerUnit(): void {
    // Apply all listeners (walks parse tree with each listener)
    this.applyAllListeners();
  }

  enterAnonymousUnit(ctx: BlockContext): void {
    this.parseTree = ctx;
    this.hasBeenWalked = false;
  }

  exitAnonymousUnit(): void {
    // Apply all listeners (walks parse tree with each listener)
    this.applyAllListeners();
  }
}
