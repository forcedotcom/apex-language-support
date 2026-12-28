/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { CommonTokenStream, Token } from 'antlr4';
import {
  ApexParseTreeWalker,
  BlockContext,
  CompilationUnitContext,
  TriggerUnitContext,
} from '@apexdevtools/apex-parser';
import { getLogger } from '@salesforce/apex-lsp-shared';
import { Effect } from 'effect';

import { BaseApexParserListener } from './listeners/BaseApexParserListener';
import {
  ANONYMOUS_APEX_PREFIX_LENGTH,
  prepareApexParse,
} from './apexSourceParse';
import { yieldToEventLoop } from '../utils/effectUtils';
import {
  ApexError,
  ApexErrorListener,
  ApexLexerErrorListener,
} from './listeners/ApexErrorListener';
import {
  ApexComment,
  ApexCommentCollectorListener,
  CommentAssociation,
} from './listeners/ApexCommentCollectorListener';
import { CommentAssociator } from '../utils/CommentAssociator';
import {
  SymbolKind,
  SymbolTable,
  type Range,
  type SymbolTableMutationMetrics,
} from '../types/symbol';
import type { SymbolReference } from '../types/symbolReference';
import { referenceKey } from '../symbols/ops/referenceIdentityKey';
import { isBlockSymbol } from '../utils/symbolNarrowing';
import { NamespaceResolutionService } from '../namespace/NamespaceResolutionService';
import { ApexSymbolCollectorListener } from './listeners/ApexSymbolCollectorListener';
import { FullSymbolCollectorListener } from './listeners/FullSymbolCollectorListener';
import { ApexReferenceCollectorListener } from './listeners/ApexReferenceCollectorListener';
import { ApexReferenceResolver } from './references/ApexReferenceResolver';
import { type SymbolCollectionLevel } from '../types/SymbolCollectionLevel';
import { VisibilitySymbolListener } from './listeners/VisibilitySymbolListener';
import { BlockContentListener } from './listeners/BlockContentListener';
import { StructureListener } from './listeners/StructureListener';
import { DEFAULT_SALESFORCE_API_VERSION } from '../constants/constants';

/** A lexer token: its exact spelling plus its position (1-based line, 0-based column). */
export type SourceToken = Range & { text: string };

/**
 * Every default-channel token in `stream` (whitespace, comments and EOF are
 * excluded). Fills the stream first, so it is cheap when the parser has already
 * consumed it.
 */
const collectSourceTokens = (stream: CommonTokenStream): SourceToken[] => {
  stream.fill();
  const result: SourceToken[] = [];
  for (const t of stream.tokens) {
    if (t.text == null || t.channel !== 0 || t.type === Token.EOF) continue;
    result.push({
      startLine: t.line,
      startColumn: t.column,
      endLine: t.line,
      endColumn: t.column + t.text.length,
      text: t.text,
    });
  }
  return result;
};

export interface CompilationResult<T> {
  fileName: string;
  result: T | null;
  errors: ApexError[];
  warnings: string[];
  /** Cached parse tree for reuse by validators and enrichment */
  parseTree?: CompilationUnitContext | TriggerUnitContext | BlockContext;
  /**
   * Every default-channel lexer token, present only when
   * {@link CompilationOptions.collectTokens} was set. Taken from the token
   * stream the parser already built, so no second lex is needed.
   */
  tokens?: SourceToken[];
  /** Aggregate parser/listener timings for a layered compilation invocation. */
  layeredMetrics?: LayeredCompilationMetrics;
}

export interface LayeredCompilationMetrics {
  parseTreeMs: number;
  clearReferencesMs: number;
  structureWalkMs: number;
  listenerWalkMsByLayer: Partial<Record<SymbolCollectionLevel, number>>;
  blockContentWalkMs: number;
  methodBlockRebindMs: number;
  detailLevelUpdateMs: number;
  referenceCollectionMs: number;
  sameFileResolutionMs: number;
  occurrenceCollectionMs: number;
  namespaceResolutionMs: number;
  fullListenerSymbolTableMutations?: SymbolTableMutationMetrics;
  blockContentSymbolTableMutations?: SymbolTableMutationMetrics;
  fullListenerCallbackMetrics?: ListenerCallbackMetrics;
  fullListenerLocalVariableMetrics?: Readonly<
    ReturnType<ApexSymbolCollectorListener['getLocalVariableMetrics']>
  >;
  fullListenerExpressionListMetrics?: Readonly<
    ReturnType<ApexSymbolCollectorListener['getExpressionListMetrics']>
  >;
  fullListenerChainFinalizationMetrics?: Readonly<
    ReturnType<ApexSymbolCollectorListener['getChainFinalizationMetrics']>
  >;
  fullListenerTypeRefMetrics?: Readonly<
    ReturnType<ApexSymbolCollectorListener['getTypeRefMetrics']>
  >;
}

export interface ListenerCallbackMetrics {
  elapsedMsByFamily: Record<string, number>;
  countByFamily: Record<string, number>;
  elapsedMsByDominantSubfamily: Record<string, number>;
  countByDominantSubfamily: Record<string, number>;
  elapsedMsByTypeOrExpressionCallback: Record<string, number>;
  countByTypeOrExpressionCallback: Record<string, number>;
}

const createSymbolTableMutationMetrics = (): SymbolTableMutationMetrics => ({
  addSymbolMs: 0,
  semanticSymbolAddCount: 0,
  blockSymbolAddCount: 0,
  addReferenceMs: 0,
  referenceAddCount: 0,
});

const scopeCallbackPattern = new RegExp(
  [
    'Block',
    'IfStatement',
    'WhileStatement',
    'ForStatement',
    'ForControl',
    'ForUpdate',
    'TryStatement',
    'CatchClause',
    'FinallyBlock',
    'SwitchStatement',
    'WhenControl',
    'DoWhileStatement',
    'RunAsStatement',
  ].join('|'),
);

const expressionCallbackPattern = new RegExp(
  [
    'IdPrimary',
    'PrimaryExpression',
    'AssignExpression',
    'ArrayExpression',
    'CastExpression',
    'SubExpression',
    'InstanceOfExpression',
    'ExpressionList',
    'ParExpression',
    'Arguments',
  ].join('|'),
);

const queryDmlCallbackPattern = new RegExp(
  [
    'Query',
    'Soql',
    'FromNameList',
    'InsertStatement',
    'UpdateStatement',
    'DeleteStatement',
    'UndeleteStatement',
    'UpsertStatement',
    'MergeStatement',
  ].join('|'),
);

const listenerCallbackFamily = (property: string): string | undefined => {
  if (!/^(enter|exit)/.test(property)) return undefined;
  if (
    /^(enter|exit)(EveryRule|CompilationUnit|AnonymousUnit|TriggerUnit)$/.test(
      property,
    )
  ) {
    return 'walker';
  }
  if (
    /(Class|Interface|Enum|Method|Constructor|FormalParameter|Field|Property|VariableDeclarator)/.test(
      property,
    )
  ) {
    return 'declaration';
  }
  if (scopeCallbackPattern.test(property)) {
    return 'scope';
  }
  if (/(TypeRef|TypeList|TypeName|TypeArguments)/.test(property)) {
    return 'type';
  }
  if (
    /(MethodCallExpression|MethodCall|DotMethodCall|DotExpression)/.test(
      property,
    )
  ) {
    return 'call';
  }
  if (expressionCallbackPattern.test(property)) {
    return 'expression';
  }
  if (queryDmlCallbackPattern.test(property)) {
    return 'query_dml';
  }
  return 'other';
};

const listenerCallbackDominantSubfamily = (
  property: string,
  family: string,
): string | undefined => {
  if (family === 'declaration') {
    if (
      /(ClassDeclaration|InterfaceDeclaration|EnumDeclaration)/.test(property)
    ) {
      return 'declaration.type';
    }
    if (
      /(MethodDeclaration|ConstructorDeclaration|InterfaceMethodDeclaration)/.test(
        property,
      )
    ) {
      return 'declaration.method_constructor';
    }
    if (/(FormalParameter|FormalParameters)/.test(property)) {
      return 'declaration.parameter';
    }
    if (
      /(FieldDeclaration|PropertyDeclaration|ClassBodyDeclaration)/.test(
        property,
      )
    ) {
      return 'declaration.field_property';
    }
    if (
      /(LocalVariableDeclaration|VariableDeclarator|VariableDeclarators)/.test(
        property,
      )
    ) {
      return 'declaration.local_variable';
    }
  }
  if (family === 'query_dml') {
    if (/(Query|Soql)/.test(property)) return 'query_dml.query';
    if (/FromNameList/.test(property)) return 'query_dml.from';
    if (
      /(Insert|Update|Delete|Undelete|Upsert|Merge)Statement/.test(property)
    ) {
      return 'query_dml.dml';
    }
  }
  return undefined;
};

const createListenerCallbackMetrics = (): ListenerCallbackMetrics => ({
  elapsedMsByFamily: {},
  countByFamily: {},
  elapsedMsByDominantSubfamily: {},
  countByDominantSubfamily: {},
  elapsedMsByTypeOrExpressionCallback: {},
  countByTypeOrExpressionCallback: {},
});

const measureListenerCallbacks = <
  T extends BaseApexParserListener<SymbolTable>,
>(
  listener: T,
  metrics: ListenerCallbackMetrics,
): T =>
  new Proxy(listener, {
    get(target, property, receiver) {
      const value = Reflect.get(target, property, receiver);
      if (typeof property !== 'string' || typeof value !== 'function') {
        return value;
      }
      const family = listenerCallbackFamily(property);
      if (!family) return value;
      const dominantSubfamily = listenerCallbackDominantSubfamily(
        property,
        family,
      );
      return (...args: unknown[]) => {
        const startedAt = performance.now();
        try {
          return value.apply(target, args);
        } finally {
          const elapsedMs = performance.now() - startedAt;
          metrics.elapsedMsByFamily[family] =
            (metrics.elapsedMsByFamily[family] ?? 0) + elapsedMs;
          metrics.countByFamily[family] =
            (metrics.countByFamily[family] ?? 0) + 1;
          if (dominantSubfamily) {
            metrics.elapsedMsByDominantSubfamily[dominantSubfamily] =
              (metrics.elapsedMsByDominantSubfamily[dominantSubfamily] ?? 0) +
              elapsedMs;
            metrics.countByDominantSubfamily[dominantSubfamily] =
              (metrics.countByDominantSubfamily[dominantSubfamily] ?? 0) + 1;
          }
          if (family === 'type' || family === 'expression') {
            metrics.elapsedMsByTypeOrExpressionCallback[property] =
              (metrics.elapsedMsByTypeOrExpressionCallback[property] ?? 0) +
              elapsedMs;
            metrics.countByTypeOrExpressionCallback[property] =
              (metrics.countByTypeOrExpressionCallback[property] ?? 0) + 1;
          }
        }
      };
    },
  }) as T;

export interface CompilationResultWithComments<T> extends CompilationResult<T> {
  comments: ApexComment[];
}

export interface CompilationResultWithAssociations<
  T,
> extends CompilationResultWithComments<T> {
  commentAssociations: CommentAssociation[];
}

export type RawParseTree =
  CompilationUnitContext | TriggerUnitContext | BlockContext;

export interface ParseTreeResult {
  fileName: string;
  parseTree: RawParseTree;
  errorListener: ApexErrorListener;
}

interface AnonymousUnitHooks {
  enterAnonymousUnit?: (ctx: BlockContext) => void;
  exitAnonymousUnit?: () => void;
}

interface InternalParseResult extends ParseTreeResult {
  tokenStream: CommonTokenStream;
}

function isParseTreeResult(
  tree: ParseTreeResult | RawParseTree,
): tree is ParseTreeResult {
  return (tree as ParseTreeResult).errorListener !== undefined;
}

export interface CompilationOptions {
  projectNamespace?: string;
  includeComments?: boolean;
  includeSingleLineComments?: boolean;
  associateComments?: boolean;
  enableReferenceCorrection?: boolean; // New option, defaults to true
  collectReferences?: boolean; // Collect references using ApexReferenceCollectorListener
  resolveReferences?: boolean; // Resolve references using ApexReferenceResolver
  /** Record the lexer tokens on the result (see CompilationResult.tokens). */
  collectTokens?: boolean;
  /**
   * Run the references-only body pass for Visibility (public-api/protected/
   * private) tables so qualified call sites in method bodies are recorded.
   * Defaults to true. Internal A/B seam for parity tests and the blast-radius
   * benchmark; production callers leave it unset.
   */
  collectBodyOccurrences?: boolean;
}

export interface LayeredCompilationOptions extends CompilationOptions {
  cacheParseTree?: boolean; // Cache parse tree for reuse (default: true)
  enforceDependencies?: boolean; // Auto-include dependencies (default: true)
}

/**
 * Walk a listener over a root parse tree. Anonymous Apex (.apex) is parsed as
 * a bare `block` root, which the walker never reports as an anonymous unit, so
 * fire the unit hooks here for listeners that implement them.
 */
const walkRoot = (
  listener: Parameters<typeof ApexParseTreeWalker.DEFAULT.walk>[0] &
    AnonymousUnitHooks,
  parseTree: CompilationUnitContext | TriggerUnitContext | BlockContext,
): void => {
  const anonymousRoot =
    parseTree instanceof BlockContext ? parseTree : undefined;
  if (anonymousRoot) listener.enterAnonymousUnit?.(anonymousRoot);
  ApexParseTreeWalker.DEFAULT.walk(listener, parseTree);
  if (anonymousRoot) listener.exitAnonymousUnit?.();
};

/**
 * Record the method-body call sites a declaration-level (Visibility) table
 * does not already hold as that table's occurrence references.
 *
 * Qualified calls such as `T.m()` / `t.m()` in bodies are owned by
 * BlockContentListener, which at full detail also adds locals and scopes. Run
 * it references-only into a scratch table and keep the references the main
 * list lacks, so find-references sees every parser-collected call site while
 * the main reference list (reverse index, cross-file resolution, hover, wire
 * payloads for other features) stays declaration-level.
 */
const collectBodyOccurrences = (
  table: SymbolTable,
  parseTree: RawParseTree,
  fileName: string,
): void => {
  try {
    const scratch = new SymbolTable();
    const listener = new BlockContentListener(scratch, {
      referencesOnly: true,
    });
    listener.setCurrentFileUri(fileName);
    walkRoot(listener, parseTree);
    const held = new Set(table.getAllReferences().map(referenceKey));
    const occurrences: SymbolReference[] = [];
    for (const ref of scratch.getAllReferences()) {
      const key = referenceKey(ref);
      if (held.has(key)) continue;
      held.add(key);
      occurrences.push(ref);
    }
    table.setOccurrenceReferences(occurrences);
    table.setMetadata({ occurrencesIncomplete: false });
  } catch (error) {
    // Best-effort pass: keep the declaration-level table (hover, definition
    // and the rest depend on it) and flag it so find-references reports
    // partial instead of silently missing body call sites.
    getLogger().warn(
      () => `Failed to collect body occurrences for ${fileName}: ${error}`,
    );
    table.setOccurrenceReferences([]);
    table.setMetadata({ occurrencesIncomplete: true });
  }
};

export class CompilerService {
  private projectNamespace?: string;
  private readonly logger = getLogger();
  private readonly namespaceResolutionService =
    new NamespaceResolutionService();

  constructor(projectNamespace?: string) {
    this.projectNamespace = projectNamespace;
    this.logger.debug(
      () =>
        `CompilerService initialized with namespace: ${projectNamespace || 'none'}`,
    );
  }

  private createParseTree(
    fileContent: string,
    fileName: string = 'unknown.cls',
  ): InternalParseResult {
    this.logger.debug(() => `Creating parse tree for ${fileName}`);
    const errorListener = new ApexErrorListener(fileName);
    const { lexer, tokenStream, parser, isAnonymous, parse } = prepareApexParse(
      fileContent,
      fileName,
    );

    parser.removeErrorListeners();
    lexer.removeErrorListeners();
    parser.addErrorListener(errorListener);
    lexer.addErrorListener(
      new ApexLexerErrorListener(
        errorListener,
        isAnonymous ? ANONYMOUS_APEX_PREFIX_LENGTH : 0,
      ),
    );

    // parse() also shifts line-1 token columns for anonymous Apex (see
    // prepareApexParse) so parser errors, symbols and references use
    // raw-document columns.
    const parseTree = parse();

    return { fileName, parseTree, errorListener, tokenStream };
  }

  public compile<T>(
    fileContent: string,
    fileName: string = 'unknown.cls',
    listener: BaseApexParserListener<T>,
    options: CompilationOptions = {},
  ):
    | CompilationResult<T>
    | CompilationResultWithComments<T>
    | CompilationResultWithAssociations<T> {
    this.logger.debug(() => `Starting compilation of ${fileName}`);
    try {
      const { parseTree, errorListener, tokenStream } = this.createParseTree(
        fileContent,
        fileName,
      );

      let commentCollector: ApexCommentCollectorListener | null = null;
      if (options.includeComments !== false) {
        commentCollector = new ApexCommentCollectorListener(
          options.includeSingleLineComments || false,
        );
      }

      listener.setErrorListener(errorListener);
      if (typeof listener.setCurrentFileUri === 'function') {
        listener.setCurrentFileUri(fileName);
      }

      const namespace = options.projectNamespace || this.projectNamespace;
      if (namespace && typeof listener.setProjectNamespace === 'function') {
        this.logger.debug(() => `Setting project namespace to: ${namespace}`);
        listener.setProjectNamespace(namespace);
      }

      if (commentCollector) {
        commentCollector.setTokenStream(tokenStream);
      }

      // Set reference correction flag BEFORE walking the tree
      // This ensures the listener uses the correct setting during parsing
      if (
        listener instanceof ApexSymbolCollectorListener ||
        listener instanceof ApexSymbolCollectorListener ||
        listener instanceof FullSymbolCollectorListener
      ) {
        listener.setEnableReferenceCorrection(
          options.enableReferenceCorrection !== false,
        );
      }

      // Run StructureListener first when listener produces SymbolTable
      // (VisibilitySymbolListener path; FullSymbolCollectorListener has its own structure pass)
      const result = listener.getResult();
      if (
        result instanceof SymbolTable &&
        !(listener instanceof FullSymbolCollectorListener)
      ) {
        const structureListener = new StructureListener(result);
        structureListener.setCurrentFileUri(fileName);
        ApexParseTreeWalker.DEFAULT.walk(structureListener, parseTree);
      }

      walkRoot(listener, parseTree);

      // Optionally collect references using dedicated listener
      const collectReferences = options.collectReferences === true;
      const resolveReferences =
        options.resolveReferences !== false && collectReferences;

      if (collectReferences && listener.getResult() instanceof SymbolTable) {
        const symbolTable = listener.getResult() as SymbolTable;
        const referenceCollector = new ApexReferenceCollectorListener(
          symbolTable,
        );
        referenceCollector.setErrorListener(errorListener);
        referenceCollector.setCurrentFileUri(fileName);
        if (
          namespace &&
          typeof referenceCollector.setProjectNamespace === 'function'
        ) {
          referenceCollector.setProjectNamespace(namespace);
        }

        // Walk parse tree again to collect references
        walkRoot(referenceCollector, parseTree);

        // Declaration-level (Visibility) tables keep method-body call sites
        // in separate occurrence storage (see collectBodyOccurrences).
        if (
          listener instanceof VisibilitySymbolListener &&
          options.collectBodyOccurrences !== false
        ) {
          collectBodyOccurrences(symbolTable, parseTree, fileName);
        }

        // Optionally resolve references
        if (resolveReferences) {
          const resolver = new ApexReferenceResolver();
          resolver.resolveSameFileReferences(symbolTable, fileName);
        }
      }

      if (
        listener instanceof ApexSymbolCollectorListener ||
        listener instanceof ApexSymbolCollectorListener ||
        listener instanceof FullSymbolCollectorListener
      ) {
        const symbolTable = listener.getResult();
        const compilationContext = this.createCompilationContext(
          namespace,
          fileName,
        );
        const symbolProvider = this.createSymbolProvider();
        this.namespaceResolutionService.resolveDeferredReferences(
          symbolTable,
          compilationContext,
          symbolProvider,
        );
      }

      const baseResult = {
        fileName,
        result: listener.getResult(),
        errors: errorListener.getErrors(),
        warnings: listener.getWarnings(),
        parseTree,
        ...(options.collectTokens
          ? { tokens: collectSourceTokens(tokenStream) }
          : {}),
      };

      let comments: ApexComment[] = [];
      if (commentCollector) {
        // Anonymous Apex is wrapped in a synthetic block. Preserve the legacy
        // parser-walk order (including the synthetic trailing brace's token
        // behavior) for this public compilation result.
        if (parseTree instanceof BlockContext) {
          ApexParseTreeWalker.DEFAULT.walk(commentCollector, parseTree);
        } else {
          commentCollector.collectFromTokenStream(tokenStream);
        }
        comments = commentCollector.getResult();
      }

      if (options.includeComments !== false) {
        if (
          options.associateComments &&
          baseResult.result instanceof SymbolTable
        ) {
          const symbolTable = baseResult.result as SymbolTable;
          const symbols = symbolTable.getAllSymbols();
          const associator = new CommentAssociator();
          const commentAssociations = associator.associateComments(
            comments,
            symbols,
          );

          const resultWithAssociations: CompilationResultWithAssociations<T> = {
            ...baseResult,
            comments,
            commentAssociations,
          };
          this.logger.debug(
            () =>
              `Compilation completed for ${fileName}. Found ${comments.length} comments, ` +
              `${commentAssociations.length} associations, ${resultWithAssociations.errors.length} errors, ` +
              `${resultWithAssociations.warnings.length} warnings`,
          );
          return resultWithAssociations;
        } else {
          const resultWithComments: CompilationResultWithComments<T> = {
            ...baseResult,
            comments,
          };
          this.logger.debug(
            () =>
              `Compilation completed for ${fileName}. Found ${comments.length} comments, ` +
              `${resultWithComments.errors.length} errors, ${resultWithComments.warnings.length} warnings`,
          );
          return resultWithComments;
        }
      } else {
        if (baseResult.errors.length > 0) {
          this.logger.debug(
            () =>
              `Compilation completed with ${baseResult.errors.length} errors in ${fileName}`,
          );
        } else if (baseResult.warnings.length > 0) {
          this.logger.debug(
            () =>
              `Compilation completed with ${baseResult.warnings.length} warnings in ${fileName}`,
          );
        } else {
          this.logger.debug(
            () => `Compilation completed successfully for ${fileName}`,
          );
        }
        return baseResult;
      }
    } catch (error) {
      this.logger.error(
        () => `Unexpected error during compilation of ${fileName}`,
      );
      const errorObject: ApexError = {
        type: 'semantic' as any,
        severity: 'error' as any,
        message: error instanceof Error ? error.message : String(error),
        line: 0,
        column: 0,
        fileUri: fileName,
      };
      const baseErrorResult = {
        fileName,
        result: null,
        errors: [errorObject],
        warnings: [],
      };
      if (options.includeComments !== false) {
        return { ...baseErrorResult, comments: [] };
      }
      return baseErrorResult;
    }
  }

  public compileMultiple<T>(
    files: { content: string; fileName: string }[],
    listener: BaseApexParserListener<T>,
    options: CompilationOptions = {},
  ): Effect.Effect<
    (CompilationResult<T> | CompilationResultWithComments<T>)[],
    never,
    never
  > {
    // Create configs for each file
    const configs = files.map((file) => ({
      content: file.content,
      fileName: file.fileName,
      listener: listener.createNewInstance
        ? listener.createNewInstance()
        : listener,
      options,
    }));
    return this.compileMultipleWithConfigs(configs);
  }

  public compileMultipleWithConfigs<T>(
    fileCompilationConfigs: ReadonlyArray<{
      content: string;
      fileName: string;
      listener: BaseApexParserListener<T>;
      options?: CompilationOptions;
    }>,
    _concurrency = 50, // Parameter kept for API compatibility but not used
  ): Effect.Effect<
    (CompilationResult<T> | CompilationResultWithComments<T>)[],
    never,
    never
  > {
    const self = this;
    return Effect.gen(function* () {
      const startTime = Date.now();
      const results: {
        index: number;
        result: CompilationResult<T> | CompilationResultWithComments<T>;
      }[] = [];

      // Yield interval to reduce setImmediate overhead for large batches
      // Yields every N files instead of every file to minimize callback queue buildup
      const YIELD_INTERVAL = 10;

      // Process files sequentially with yielding to avoid CPU issues
      // This approach avoids Effect.all overhead while still allowing event loop to process other tasks
      for (let i = 0; i < fileCompilationConfigs.length; i++) {
        const config = fileCompilationConfigs[i];

        // Compile single file with error handling
        const compileResult = yield* Effect.exit(
          Effect.sync(() =>
            self.compile(
              config.content,
              config.fileName,
              config.listener,
              config.options || {},
            ),
          ),
        );

        // Process result
        if (compileResult._tag === 'Success') {
          results.push({
            index: i,
            result: compileResult.value,
          });
        } else {
          const error = compileResult.cause;
          const errorObject: ApexError = {
            type: 'semantic' as any,
            severity: 'error' as any,
            message: String(error),
            line: 0,
            column: 0,
            fileUri: config.fileName,
          };
          const errorResult = {
            fileName: config.fileName,
            result: null,
            errors: [errorObject],
            warnings: [],
          };
          const includeComments = config.options?.includeComments !== false;
          results.push({
            index: i,
            result: includeComments
              ? ({
                  ...errorResult,
                  comments: [],
                } as CompilationResultWithComments<T>)
              : (errorResult as CompilationResult<T>),
          });
        }

        // Yield to event loop every YIELD_INTERVAL files (except last) to prevent blocking
        // Reduced frequency minimizes setImmediate callback overhead for large batches
        // This matches the pattern used in DocumentProcessingService for consistency
        if (
          (i + 1) % YIELD_INTERVAL === 0 &&
          i + 1 < fileCompilationConfigs.length
        ) {
          yield* yieldToEventLoop;
        }
      }

      // Results are already in order, just extract them
      const compiled = results.map((r) => r.result);
      const completedCount = results.filter(
        (item) => item.result.errors.length === 0,
      ).length;
      const rejectedCount = results.length - completedCount;

      const endTime = Date.now();
      const duration = (endTime - startTime) / 1000;
      self.logger.debug(
        () =>
          `Sequential compilation completed in ${duration.toFixed(2)}s: ` +
          `${completedCount} files compiled successfully, ` +
          `${rejectedCount} files failed, ${compiled.length} total results`,
      );

      return compiled;
    });
  }

  private createCompilationContext(
    namespace: string | undefined,
    fileName: string,
  ): any {
    return {
      namespace: namespace ? { toString: () => namespace } : null,
      version: DEFAULT_SALESFORCE_API_VERSION,
      sourceType: 'FILE',
      referencingType: null,
      enclosingTypes: [],
      parentTypes: [],
      isStaticContext: false,
    };
  }

  private createSymbolProvider(): any {
    return {
      find: (referencingType: any, fullName: string) => null,
      findScalarKeywordType: (_name: string) => null,
      findSObjectType: (name: string) => null,
      findUserType: (name: string, namespace?: string) => null,
      findExternalType: (name: string, packageName: string) => null,
      findInDefaultNamespaceOrder: (name: string, referencingType: any) => null,
      findInImplicitFileNamespaceSlot: (
        name: string,
        slot: number,
        referencingType: any,
      ) => null,
      findInExplicitNamespace: (
        namespaceName: string,
        typeName: string,
        referencingType: any,
      ) => null,
      isBuiltInNamespace: (namespaceName: string) => false,
      isSObjectContainerNamespace: (namespaceName: string) => false,
    };
  }

  /**
   * Compile using layered listeners for incremental symbol collection
   * @param fileContent The source code content
   * @param fileName The file name/URI
   * @param layers The detail levels to apply ('public-api', 'protected', 'private')
   * @param existingSymbolTable Optional existing SymbolTable to enrich
   * @param options Compilation options including dependency enforcement
   * @returns Compilation result with enriched SymbolTable
   */
  public compileLayered(
    fileContent: string,
    fileName: string = 'unknown.cls',
    layers: SymbolCollectionLevel[],
    existingSymbolTable?: SymbolTable,
    options: LayeredCompilationOptions = {},
    cachedParseTree?: ParseTreeResult | RawParseTree,
  ): CompilationResult<SymbolTable> {
    this.logger.debug(
      () =>
        `Starting layered compilation of ${fileName} with layers: ${layers.join(', ')}`,
    );

    try {
      const layeredMetrics: LayeredCompilationMetrics = {
        parseTreeMs: 0,
        clearReferencesMs: 0,
        structureWalkMs: 0,
        listenerWalkMsByLayer: {},
        blockContentWalkMs: 0,
        methodBlockRebindMs: 0,
        detailLevelUpdateMs: 0,
        referenceCollectionMs: 0,
        sameFileResolutionMs: 0,
        occurrenceCollectionMs: 0,
        namespaceResolutionMs: 0,
      };
      // Enforce dependencies: if layer n is requested, include all layers < n
      const enforceDependencies = options.enforceDependencies !== false; // Default: true
      const requestedLayers = enforceDependencies
        ? this.ensureDependencies(layers)
        : layers;

      this.logger.debug(
        () =>
          `Layers after dependency enforcement: ${requestedLayers.join(', ')}`,
      );

      // Create or reuse parse tree
      const parseTreeStartedAt = performance.now();
      let parseTreeResult: ParseTreeResult;
      if (cachedParseTree) {
        if (isParseTreeResult(cachedParseTree)) {
          parseTreeResult = cachedParseTree;
        } else {
          parseTreeResult = {
            fileName,
            parseTree: cachedParseTree,
            errorListener: new ApexErrorListener(fileName),
          };
        }
      } else {
        parseTreeResult = this.createParseTree(fileContent, fileName);
      }
      layeredMetrics.parseTreeMs = performance.now() - parseTreeStartedAt;
      const { parseTree, errorListener } = parseTreeResult;

      if (cachedParseTree) {
        this.logger.debug(() => `Reusing cached parse tree for ${fileName}`);
      }

      // Start with existing SymbolTable or create new one
      const symbolTable = existingSymbolTable || new SymbolTable();
      symbolTable.setFileUri(fileName);

      const namespace = options.projectNamespace || this.projectNamespace;

      // Enriching an existing table re-collects every reference from this same
      // parse tree below. Start from an empty list so the layer listeners and
      // the full-detail pass do not stack duplicates on the references the
      // table already holds. Kept as-is when nothing re-collects (no
      // collectReferences) or when the table is already full detail but this
      // pass stops short of it: re-collecting would drop the body-level
      // references the richer table holds.
      if (
        existingSymbolTable &&
        options.collectReferences === true &&
        (requestedLayers[requestedLayers.length - 1] === 'full' ||
          existingSymbolTable.getDetailLevel() !== 'full')
      ) {
        const clearReferencesStartedAt = performance.now();
        symbolTable.clearReferences();
        layeredMetrics.clearReferencesMs =
          performance.now() - clearReferencesStartedAt;
      }

      // Step 0: Establish block structure (must run first)
      const structureListener = new StructureListener(symbolTable);
      structureListener.setCurrentFileUri(fileName);
      const structureWalkStartedAt = performance.now();
      ApexParseTreeWalker.DEFAULT.walk(structureListener, parseTree);
      layeredMetrics.structureWalkMs =
        performance.now() - structureWalkStartedAt;

      // Apply listeners in order (public-api -> protected -> private)
      for (const layer of requestedLayers) {
        const listener = this.createListenerForLayer(layer, symbolTable);

        listener.setErrorListener(errorListener);
        listener.setCurrentFileUri(fileName);

        if (namespace && typeof listener.setProjectNamespace === 'function') {
          listener.setProjectNamespace(namespace);
        }

        // Walk the same parse tree with this listener
        const listenerWalkStartedAt = performance.now();
        const listenerMutationMetrics =
          layer === 'full' ? createSymbolTableMutationMetrics() : undefined;
        const listenerCallbackMetrics =
          layer === 'full' ? createListenerCallbackMetrics() : undefined;
        const listenerForWalk = listenerCallbackMetrics
          ? measureListenerCallbacks(listener, listenerCallbackMetrics)
          : listener;
        if (listenerMutationMetrics) {
          symbolTable.measureMutations(listenerMutationMetrics, () =>
            walkRoot(listenerForWalk, parseTree),
          );
          layeredMetrics.fullListenerSymbolTableMutations =
            listenerMutationMetrics;
          layeredMetrics.fullListenerCallbackMetrics = listenerCallbackMetrics;
          if (listener instanceof ApexSymbolCollectorListener) {
            layeredMetrics.fullListenerLocalVariableMetrics =
              listener.getLocalVariableMetrics();
            layeredMetrics.fullListenerExpressionListMetrics =
              listener.getExpressionListMetrics();
            layeredMetrics.fullListenerChainFinalizationMetrics =
              listener.getChainFinalizationMetrics();
            layeredMetrics.fullListenerTypeRefMetrics =
              listener.getTypeRefMetrics();
          }
        } else {
          walkRoot(listenerForWalk, parseTree);
        }
        layeredMetrics.listenerWalkMsByLayer[layer] =
          performance.now() - listenerWalkStartedAt;

        this.logger.debug(
          () =>
            `Applied ${layer} listener to ${fileName}, symbols: ${symbolTable.getAllSymbols().length}`,
        );
      }

      // CRITICAL: After all layers are applied, update all symbols' _detailLevel
      // to reflect the highest layer that was applied. This ensures that even if
      // a symbol was only collected in the public-api layer (because it's public),
      // its _detailLevel reflects that higher layers (protected, private) were applied.
      const highestLayer = requestedLayers[requestedLayers.length - 1];

      // Full detail adds method-body locals and block contents. Private detail
      // is declaration-only: it includes public, protected/default, and private
      // declarations without paying the cost of body semantic capture.
      if (highestLayer === 'full') {
        try {
          const blockContentListener = new BlockContentListener(symbolTable);
          blockContentListener.setCurrentFileUri(fileName);
          const blockContentWalkStartedAt = performance.now();
          const blockContentMutationMetrics =
            createSymbolTableMutationMetrics();
          symbolTable.measureMutations(blockContentMutationMetrics, () =>
            ApexParseTreeWalker.DEFAULT.walk(blockContentListener, parseTree),
          );
          layeredMetrics.blockContentSymbolTableMutations =
            blockContentMutationMetrics;
          layeredMetrics.blockContentWalkMs =
            performance.now() - blockContentWalkStartedAt;
        } catch (error) {
          this.logger.warn(
            () => `Failed to apply BlockContentListener: ${error}`,
          );
        }
      }
      // Structure blocks predate semantic collection. Rebind method blocks by
      // parser position after layered collection so overloads keep their own owner.
      const methodBlockRebindStartedAt = performance.now();
      for (const block of symbolTable.getAllSymbols()) {
        if (!isBlockSymbol(block) || block.scopeType !== 'method') {
          continue;
        }
        const owner = symbolTable
          .getAllSymbols()
          .find(
            (symbol) =>
              (symbol.kind === SymbolKind.Method ||
                symbol.kind === SymbolKind.Constructor) &&
              symbol.location.symbolRange.startLine ===
                block.location.symbolRange.startLine &&
              symbol.location.symbolRange.startColumn ===
                block.location.symbolRange.startColumn,
          );
        if (owner) {
          block.parentId = owner.id;
        }
      }
      layeredMetrics.methodBlockRebindMs =
        performance.now() - methodBlockRebindStartedAt;
      const targetSymbolCollectionLevel = highestLayer;
      // INVARIANT: All symbols are updated to targetSymbolCollectionLevel HERE, after all listeners
      // have run (including BlockContentListener at line ~586). This single write is the
      // authoritative source of truth for detailLevel on every symbol. It intentionally
      // overwrites any premature _detailLevel values that individual listeners may have set
      // (e.g. ApexSymbolCollectorListener defaults new symbols to 'full' in its constructor).
      // Callers that read symbolTable.getDetailLevel() are safe because:
      //   (a) This loop runs before compileLayered returns (synchronous).
      //   (b) LayerEnrichmentService calls symbolManager.addSymbolTable() only after
      //       compileLayered returns, so no external reader can observe a partially-updated table.
      const detailLevelUpdateStartedAt = performance.now();
      for (const symbol of symbolTable.getAllSymbols()) {
        if (symbol._detailLevel) {
          symbol._detailLevel =
            targetSymbolCollectionLevel as SymbolCollectionLevel;
        }
      }
      layeredMetrics.detailLevelUpdateMs =
        performance.now() - detailLevelUpdateStartedAt;
      this.logger.debug(
        () =>
          `Updated all symbols in ${fileName} to _detailLevel=${targetSymbolCollectionLevel}`,
      );

      // Optionally collect references using dedicated listener
      const collectReferences = options.collectReferences === true;
      const resolveReferences =
        options.resolveReferences !== false && collectReferences;

      if (collectReferences) {
        const referenceCollector = new ApexReferenceCollectorListener(
          symbolTable,
        );
        referenceCollector.setErrorListener(errorListener);
        referenceCollector.setCurrentFileUri(fileName);
        if (
          namespace &&
          typeof referenceCollector.setProjectNamespace === 'function'
        ) {
          referenceCollector.setProjectNamespace(namespace);
        }

        // Walk parse tree again to collect references
        const referenceCollectionStartedAt = performance.now();
        walkRoot(referenceCollector, parseTree);
        layeredMetrics.referenceCollectionMs =
          performance.now() - referenceCollectionStartedAt;

        // Full detail records body call sites in the main reference list, so
        // any occurrence references from an earlier declaration-level
        // compile are redundant. Below full, re-derive them from this parse.
        if (highestLayer === 'full') {
          symbolTable.setOccurrenceReferences([]);
          symbolTable.setMetadata({ occurrencesIncomplete: false });
        } else if (options.collectBodyOccurrences !== false) {
          const occurrenceCollectionStartedAt = performance.now();
          collectBodyOccurrences(symbolTable, parseTree, fileName);
          layeredMetrics.occurrenceCollectionMs =
            performance.now() - occurrenceCollectionStartedAt;
        }

        // Optionally resolve references
        if (resolveReferences) {
          const sameFileResolutionStartedAt = performance.now();
          const resolver = new ApexReferenceResolver();
          resolver.resolveSameFileReferences(symbolTable, fileName);
          layeredMetrics.sameFileResolutionMs =
            performance.now() - sameFileResolutionStartedAt;
        }
      }

      // Handle namespace resolution if needed (similar to regular compile)
      const compilationContext = this.createCompilationContext(
        namespace,
        fileName,
      );
      const symbolProvider = this.createSymbolProvider();
      const namespaceResolutionStartedAt = performance.now();
      this.namespaceResolutionService.resolveDeferredReferences(
        symbolTable,
        compilationContext,
        symbolProvider,
      );
      layeredMetrics.namespaceResolutionMs =
        performance.now() - namespaceResolutionStartedAt;

      const result: CompilationResult<SymbolTable> = {
        fileName,
        result: symbolTable,
        errors: errorListener.getErrors(),
        warnings: [],
        layeredMetrics,
      };

      this.logger.debug(
        () =>
          `Layered compilation completed for ${fileName}: ` +
          `${result.errors.length} errors, ` +
          `detail levels applied: ${requestedLayers.join(', ')}`,
      );

      return result;
    } catch (error) {
      this.logger.error(
        () => `Unexpected error during layered compilation of ${fileName}`,
      );
      const errorObject: ApexError = {
        type: 'semantic' as any,
        severity: 'error' as any,
        message: error instanceof Error ? error.message : String(error),
        line: 0,
        column: 0,
        fileUri: fileName,
      };
      return {
        fileName,
        result: existingSymbolTable || null,
        errors: [errorObject],
        warnings: [],
      };
    }
  }

  /**
   * Ensure all required dependency layers are included
   * Layer 1 (public-api) has no dependencies
   * Layer 2 (protected) requires Layer 1
   * Layer 3 (private) requires Layers 1 and 2
   */
  private ensureDependencies(
    requestedLayers: SymbolCollectionLevel[],
  ): SymbolCollectionLevel[] {
    const layerOrder: Record<SymbolCollectionLevel, number> = {
      'public-api': 1,
      protected: 2,
      private: 3,
      full: 4,
    };

    const includedLayers = new Set<SymbolCollectionLevel>();

    // Add all requested layers and their dependencies
    for (const layer of requestedLayers) {
      const layerNum = layerOrder[layer] || 0;

      // Include all layers < layerNum
      for (const [level, num] of Object.entries(layerOrder)) {
        if (num < layerNum) {
          includedLayers.add(level as SymbolCollectionLevel);
        }
      }

      // Include the requested layer itself
      includedLayers.add(layer);
    }

    // Return in order
    const ordered: SymbolCollectionLevel[] = [];
    if (includedLayers.has('public-api')) ordered.push('public-api');
    if (includedLayers.has('protected')) ordered.push('protected');
    if (includedLayers.has('private')) ordered.push('private');
    if (includedLayers.has('full')) ordered.push('full');

    return ordered;
  }

  /**
   * Create the appropriate listener for a given detail level
   */
  private createListenerForLayer(
    layer: SymbolCollectionLevel,
    symbolTable: SymbolTable,
  ): BaseApexParserListener<SymbolTable> {
    switch (layer) {
      case 'public-api':
        return new VisibilitySymbolListener('public-api', symbolTable);
      case 'protected':
        return new VisibilitySymbolListener('protected', symbolTable);
      case 'private':
        return new VisibilitySymbolListener('private', symbolTable);
      case 'full':
        // For 'full', use ApexSymbolCollectorListener with 'full' detail level
        // This collects all symbols (public, protected, private) in a single walk
        return new ApexSymbolCollectorListener(symbolTable, 'full');
      default:
        throw new Error(`Unknown detail level: ${layer}`);
    }
  }
}
