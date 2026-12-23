/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import {
  ApexSymbol,
  SymbolResolutionStrategy,
  SymbolTable,
} from '../types/symbol';
import {
  ReferenceResult,
  DependencyAnalysis,
  ReferenceType,
  SymbolTableRegistrationResult,
} from '../symbols/ApexSymbolRefManager';
import { type EnumValue } from '@salesforce/apex-lsp-shared';
import { FQNOptions } from '../utils/FQNUtils';
import { SymbolReference } from '../types/symbolReference';
import type {
  ApexComment,
  CommentAssociation,
} from '../parser/listeners/ApexCommentCollectorListener';
import type { GraphData, FileGraphData, TypeGraphData } from '../types/graph';
import { Effect } from 'effect';
import type { SymbolCollectionLevel } from './SymbolCollectionLevel';
import type { SymbolProvider } from '../namespace/NamespaceUtils';

/**
 * Context for symbol resolution
 */
export interface SymbolResolutionContext {
  sourceFile: string;
  sourceSymbol?: ApexSymbol;
  importStatements: string[];
  namespaceContext: string;
  currentScope: string;
  scopeChain: string[];
  expectedType?: string;
  parameterTypes: string[];
  returnType?: string;
  accessModifier: 'public' | 'private' | 'protected' | 'global';
  isStatic: boolean;
  relationshipType?: EnumValue<typeof ReferenceType>;
  inheritanceChain: string[];
  interfaceImplementations: string[];
  /** Whether parser-owned state was sufficient to describe the cursor. */
  semanticState?: 'complete' | 'incomplete';
}

/**
 * Result of symbol resolution
 */
export interface SymbolResolutionResult {
  symbol: ApexSymbol | null;
  fileUri: string;
  confidence: number;
  isAmbiguous: boolean;
  candidates?: ApexSymbol[];
  resolutionContext?: string;
}

/**
 * Interface defining the contract for symbol managers
 * This allows for both production and test implementations
 */
export interface ISymbolManager extends SymbolProvider {
  /** Accepted table-state revision; absence disables completed hover reuse. */
  getSymbolTableRevision?(): number;

  addSymbol(symbol: ApexSymbol, fileUri: string): Promise<void>;

  getSymbol(symbolId: string): Promise<ApexSymbol | null>;

  findSymbolByName(name: string): Promise<ApexSymbol[]>;

  findSymbolByFQN(fqn: string): Promise<ApexSymbol | null>;

  findFQNForStandardClass(className: string): Promise<string | null>;

  findSymbolsInFile(fileUri: string): Promise<ApexSymbol[]>;

  /** Find current parser-table methods declared by a type and its class blocks. */
  findMethodsInType?(
    type: ApexSymbol,
    methodName: string,
  ): Promise<ApexSymbol[]>;

  findFilesForSymbol(name: string): Promise<string[]>;

  resolveCrossFileReferencesForFile(
    fileUri: string,
  ): Effect.Effect<void, never, never>;

  /**
   * Drain all deferred cross-file references into graph edges synchronously
   * (no scheduler). Returns the number of deferred references resolved.
   */
  drainAllDeferredReferences(): Effect.Effect<number, never, never>;

  resolveSymbol(
    name: string,
    context: SymbolResolutionContext,
  ): Promise<SymbolResolutionResult>;

  getAllReferencesInFile(fileUri: string): Promise<SymbolReference[]>;

  getAllSymbolsForCompletion(): Promise<ApexSymbol[]>;

  /**
   * Return declarations visible at an LSP cursor position in a single file.
   * Results are derived exclusively from the current symbol table's lexical
   * scopes and declaration ranges.
   */
  getVisibleSymbolsAtPosition(
    fileUri: string,
    position: { line: number; character: number },
  ): Promise<ApexSymbol[]>;

  /**
   * Find symbols whose name starts with the given prefix (case-insensitive).
   * Returns up to `limit` symbols for efficient completion.
   * @param prefix The prefix to search for
   * @param limit Maximum number of symbols to return (default: 100)
   * @returns Symbols matching the prefix
   */
  findSymbolsByPrefix(prefix: string, limit?: number): Promise<ApexSymbol[]>;

  findReferencesTo(symbol: ApexSymbol): Promise<ReferenceResult[]>;

  findReferencesFrom(symbol: ApexSymbol): Promise<ReferenceResult[]>;

  findRelatedSymbols(
    symbol: ApexSymbol,
    relationshipType: EnumValue<typeof ReferenceType>,
  ): Promise<ApexSymbol[]>;

  /**
   * Find all transitive subtypes of a type — every class/interface that directly
   * or indirectly extends or implements it (subclasses, implementors,
   * sub-interfaces, and their descendants); the queried type is not included.
   * Canonical implementor/subclass query, backed by the maintained inheritance
   * graph edges so all callers share one inheritance source of truth.
   */
  findSubtypes(type: ApexSymbol): Promise<ApexSymbol[]>;

  /**
   * Find all transitive supertypes of a type — its superclass chain plus every
   * interface it (or an ancestor) implements/extends; the queried type is not
   * included.
   */
  findSupertypes(type: ApexSymbol): Promise<ApexSymbol[]>;

  analyzeDependencies(symbol: ApexSymbol): Promise<DependencyAnalysis>;

  detectCircularDependencies(): Promise<string[][]>;

  getStats(): Promise<{
    totalSymbols: number;
    totalFiles: number;
    totalReferences: number;
    circularDependencies: number;
    cacheHitRate: number;
  }>;

  clear(): Promise<void>;

  removeFile(fileUri: string): Promise<void>;

  addSymbolTable(
    symbolTable: SymbolTable,
    fileUri: string,
    documentVersion?: number,
    hasErrors?: boolean,
    options?: { supersede?: boolean },
  ): Effect.Effect<void, never, never>;

  registerSymbolTableForFile(
    symbolTable: SymbolTable,
    fileUri: string,
    options?: {
      mergeReferences?: boolean;
      hasErrors?: boolean;
      supersede?: boolean;
    },
  ): Effect.Effect<SymbolTableRegistrationResult, never, never>;

  getSymbolTableForFile(fileUri: string): Promise<SymbolTable | undefined>;

  optimizeMemory(): Promise<void>;

  createResolutionContext(
    documentText: string,
    position: any,
    sourceFile: string,
  ): Promise<SymbolResolutionContext>;

  constructFQN(symbol: ApexSymbol, options?: FQNOptions): Promise<string>;

  getContainingType(symbol: ApexSymbol): Promise<ApexSymbol | null>;

  getAncestorChain(symbol: ApexSymbol): Promise<ApexSymbol[]>;

  setCommentAssociations(
    fileUri: string,
    associations: CommentAssociation[],
  ): Promise<void>;

  getBlockCommentsForSymbol(symbol: ApexSymbol): Promise<ApexComment[]>;

  getReferencesAtPosition(
    fileUri: string,
    position: { line: number; character: number },
  ): Promise<SymbolReference[]>;

  getIncompleteMemberAccessAtPosition(
    fileUri: string,
    position: { line: number; character: number },
  ): Promise<SymbolReference | null>;

  getInvocationAtPosition?(
    fileUri: string,
    position: { line: number; character: number },
  ): Promise<SymbolReference | null>;

  getOverrideCompletionAtPosition?(
    fileUri: string,
    position: { line: number; character: number },
  ): Promise<SymbolReference | null>;

  getSymbolAtPosition(
    fileUri: string,
    position: { line: number; character: number },
    strategy?: SymbolResolutionStrategy,
  ): Promise<ApexSymbol | null>;

  /** Resolve the semantic receiver represented by an exact `this`/`super`. */
  getReceiverKeywordTargetAtPosition?(
    fileUri: string,
    position: { line: number; character: number },
  ): Promise<ApexSymbol | null>;

  getSymbolAtPositionWithinScope(
    fileUri: string,
    position: { line: number; character: number },
  ): Promise<ApexSymbol | null>;

  createResolutionContextWithRequestType(
    documentText: string,
    position: { line: number; character: number },
    sourceFile: string,
    requestType?: string,
  ): Promise<
    SymbolResolutionContext & {
      requestType?: string;
      position?: { line: number; character: number };
    }
  >;

  getGraphData(): Promise<GraphData>;

  getGraphDataForFile(fileUri: string): Promise<FileGraphData>;

  getGraphDataByType(symbolType: string): Promise<TypeGraphData>;

  getDetailLevelForFile(fileUri: string): Promise<SymbolCollectionLevel | null>;

  enrichToLevel(
    fileUri: string,
    targetSymbolCollectionLevel: SymbolCollectionLevel,
    documentText: string,
  ): Effect.Effect<void, never, never>;

  resolveWithEnrichment<T>(
    fileUri: string,
    documentText: string,
    resolver: () => Promise<T | null> | T | null,
  ): Effect.Effect<T | null, never, never>;

  isStandardLibraryType(name: string): Promise<boolean>;

  /**
   * Begin a workspace load session - defers cross-file resolution
   * until endWorkspaceLoadSession() is called. All addSymbolTable operations
   * during this session will queue resolution instead of executing immediately.
   * @param sessionId Unique identifier for this workspace load session
   */
  beginWorkspaceLoadSession(sessionId: string): void;

  /**
   * End workspace load session and process all deferred resolutions.
   * @param sessionId Must match the session started with beginWorkspaceLoadSession
   * @returns Promise that resolves to the count of files resolved
   */
  endWorkspaceLoadSession(sessionId: string): Promise<number>;

  /**
   * Check if a workspace load session is currently active.
   * @returns true if beginWorkspaceLoadSession was called and endWorkspaceLoadSession has not
   */
  isWorkspaceLoadSessionActive(): boolean;
}
