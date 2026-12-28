/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { Effect } from 'effect';
import { ParserRuleContext } from 'antlr4';
import {
  ApexParseTreeWalker,
  CompilationUnitContext,
  TriggerUnitContext,
  BlockContext,
  NewExpressionContext,
  MethodCallExpressionContext,
  IdPrimaryContext,
  PrimaryExpressionContext,
  DotExpressionContext,
  DotMethodCallContext,
} from '@apexdevtools/apex-parser';
import type {
  SymbolTable,
  ApexSymbol,
  TypeSymbol,
  MethodSymbol,
} from '../../../types/symbol';
import { SymbolKind, SymbolVisibility } from '../../../types/symbol';
import type {
  ValidationResult,
  ValidationErrorInfo,
  ValidationWarningInfo,
} from '../ValidationResult';
import type { ValidationOptions } from '../ValidationTier';
import { ValidationTier } from '../ValidationTier';
import { ValidationError, type Validator } from '../ValidatorRegistry';
import { localizeTyped } from '../../../i18n/messageInstance';
import { ErrorCodes } from '../../../generated/ErrorCodes';
import {
  isBlockSymbol,
  isVariableSymbol,
  isClassSymbol,
  isMethodSymbol,
  isConstructorSymbol,
  isEnumSymbol,
  isInterfaceSymbol,
  isReferenceableApexType,
} from '../../../utils/symbolNarrowing';
import type { ISymbolManager as ISymbolManagerInterface } from '../../../types/ISymbolManager';
import { BaseApexParserListener } from '../../../parser/listeners/BaseApexParserListener';
import {
  isContextType,
  getTypeNameFromCreatedName,
} from '../../../utils/contextTypeGuards';
import { ReferenceContext } from '../../../types/symbolReference';
import { extractBaseTypeForResolution } from '../utils/typeUtils';
import { parseApexSource } from '../../../parser/apexSourceParse';

/**
 * Information about a new expression found in the parse tree
 */
interface NewExpressionInfo {
  typeName: string;
  line: number;
  column: number;
  ctx: NewExpressionContext;
}

/**
 * Information about a method call found in the parse tree
 */
interface MethodCallInfo {
  methodName: string;
  line: number;
  column: number;
  ctx: MethodCallExpressionContext | DotMethodCallContext | null;
  receiverName?: string; // Name of the receiver variable (e.g., "obj" in "obj.method()")
  /** True if receiver is a dot expression (obj.field), required for addError */
  receiverIsFieldAccess?: boolean;
  /** Chain of names for reference fallback, e.g. ['a','Name','addError'] */
  receiverChain?: string[];
  /** True if ?. (safe navigation) is used before this method call */
  hasSafeNavigationBeforeCall?: boolean;
}

/**
 * Listener to detect new expressions and method calls
 */
class MethodCallListener extends BaseApexParserListener<void> {
  private newExpressions: NewExpressionInfo[] = [];
  private methodCalls: MethodCallInfo[] = [];

  enterNewExpression(ctx: NewExpressionContext): void {
    // Extract type name from new expression
    // NewExpressionContext structure: creator() -> createdName() -> typeName() or idCreatedNamePair()
    const creator = ctx.creator();
    if (creator) {
      const createdName = creator.createdName();
      if (createdName) {
        const typeName = getTypeNameFromCreatedName(createdName);

        if (typeName) {
          const start = ctx.start;
          this.newExpressions.push({
            typeName: typeName.trim(),
            line: start.line,
            column: start.column,
            ctx,
          });
        }
      }
    }
  }

  enterMethodCallExpression(ctx: MethodCallExpressionContext): void {
    const methodCall = ctx.methodCall();
    if (methodCall) {
      const id = methodCall.id?.();
      if (id) {
        const methodName = id.getText() || '';
        const start = ctx.start;

        // Check if this method call is part of a dot expression (e.g., obj.method())
        let receiverName: string | undefined;
        let receiverIsFieldAccess = false;
        let hasSafeNavigationBeforeCall = false;
        const parent = ctx.parentCtx;
        if (parent instanceof DotExpressionContext) {
          const dotExpr = parent as DotExpressionContext;
          const baseExpression = dotExpr.expression();
          if (baseExpression) {
            receiverName = this.extractReceiverName(baseExpression);
            // addError requires receiver to be obj.field (DotExpression), not obj (IdPrimary)
            receiverIsFieldAccess =
              baseExpression instanceof DotExpressionContext;
          }
          hasSafeNavigationBeforeCall = !!dotExpr.QUESTIONDOT?.();
        }

        this.methodCalls.push({
          methodName: methodName.trim(),
          line: start.line,
          column: start.column,
          ctx,
          receiverName,
          receiverIsFieldAccess,
          hasSafeNavigationBeforeCall,
        });
      }
    }
  }

  enterDotMethodCall(ctx: DotMethodCallContext): void {
    const anyId = ctx.anyId?.();
    if (anyId) {
      const methodName = anyId.getText() || '';
      const start = ctx.start;

      let receiverName: string | undefined;
      let receiverIsFieldAccess = false;
      let hasSafeNavigationBeforeCall = false;
      const parent = ctx.parentCtx;
      if (parent instanceof DotExpressionContext) {
        const dotExpr = parent as DotExpressionContext;
        const baseExpression = dotExpr.expression();
        if (baseExpression) {
          receiverName = this.extractReceiverName(baseExpression);
          receiverIsFieldAccess =
            baseExpression instanceof DotExpressionContext;
        }
        hasSafeNavigationBeforeCall = !!dotExpr.QUESTIONDOT?.();
      }

      this.methodCalls.push({
        methodName: methodName.trim(),
        line: start.line,
        column: start.column,
        ctx,
        receiverName,
        receiverIsFieldAccess,
        hasSafeNavigationBeforeCall,
      });
    }
  }

  /**
   * Extract receiver name from an expression (for dot expressions like obj.method())
   */
  private extractReceiverName(expr: ParserRuleContext): string | undefined {
    if (!expr) return undefined;

    // Handle IdPrimaryContext (simple identifier like "obj")
    if (isContextType(expr, IdPrimaryContext)) {
      const idPrimary = expr as IdPrimaryContext;
      const id = idPrimary.id?.();
      return id?.getText() || undefined;
    }

    // Handle PrimaryExpressionContext wrapping IdPrimaryContext
    if (isContextType(expr, PrimaryExpressionContext)) {
      const primaryExpr = expr as PrimaryExpressionContext;
      const primary = primaryExpr.primary?.();
      if (primary && isContextType(primary, IdPrimaryContext)) {
        const idPrimary = primary as IdPrimaryContext;
        const id = idPrimary.id?.();
        return id?.getText() || undefined;
      }
    }

    return undefined;
  }

  getNewExpressions(): NewExpressionInfo[] {
    return this.newExpressions;
  }

  getMethodCalls(): MethodCallInfo[] {
    return this.methodCalls;
  }

  getResult(): void {
    return undefined as void;
  }
}

/**
 * Find a type (class, interface, or enum) by name
 */
async function findTypeByName(
  typeName: string,
  allSymbols: ApexSymbol[],
  symbolManager?: ISymbolManagerInterface,
): Promise<TypeSymbol | null> {
  const normalizedName = typeName.toLowerCase().trim();
  const baseName =
    normalizedName.split('<')[0].split('.').pop() || normalizedName;

  const sameFile = allSymbols.find(
    (s) => isReferenceableApexType(s) && s.name.toLowerCase() === baseName,
  ) as TypeSymbol | undefined;

  if (sameFile) return sameFile;

  if (symbolManager?.findSymbolByName) {
    const symbols = await symbolManager.findSymbolByName(typeName);
    const found = symbols?.find(
      (s: ApexSymbol) =>
        isReferenceableApexType(s) && s.name.toLowerCase() === baseName,
    );
    if (found) return found as TypeSymbol;
  }

  return null;
}

/**
 * Find a class by name in the symbol table, optionally checking symbol manager for cross-file classes
 */
async function findClassByName(
  className: string,
  allSymbols: ApexSymbol[],
  symbolManager?: ISymbolManagerInterface,
): Promise<TypeSymbol | null> {
  const normalizedName = className.toLowerCase().trim();

  const classSymbol = allSymbols.find(
    (s) => isClassSymbol(s) && s.name.toLowerCase() === normalizedName,
  ) as TypeSymbol | undefined;

  if (classSymbol) {
    return classSymbol;
  }

  if (symbolManager && typeof symbolManager.findSymbolByName === 'function') {
    const symbols = await symbolManager.findSymbolByName(className);
    const crossFileClass = symbols.find(
      (s: ApexSymbol) =>
        isClassSymbol(s) && s.name.toLowerCase() === normalizedName,
    ) as TypeSymbol | undefined;

    if (crossFileClass) {
      return crossFileClass;
    }
  }

  return null;
}

/**
 * Build valid parent IDs for methods/constructors in a class.
 * Methods and constructors use classBlock.id (StructureListener format), not class symbol id.
 */
function buildValidParentIdsForClass(
  classSymbol: TypeSymbol,
  symbols: ApexSymbol[],
): Set<string> {
  const valid = new Set<string>([classSymbol.id]);
  const classBlocks = symbols.filter(
    (s) =>
      isBlockSymbol(s) &&
      s.scopeType === 'class' &&
      s.name === classSymbol.name &&
      (s.fileUri === classSymbol.fileUri || !classSymbol.fileUri),
  );
  for (const b of classBlocks) {
    valid.add(b.id);
  }
  return valid;
}

function methodParentIdMatches(
  parentId: string | null,
  classSymbol: TypeSymbol,
  validParentIds: Set<string>,
): boolean {
  if (!parentId) return false;
  if (validParentIds.has(parentId)) return true;
  if (parentId.startsWith(classSymbol.id + ':')) return true;
  return false;
}

/**
 * Find a method by name in a class
 * Also checks symbol manager for cross-file classes
 */
async function findMethodInClass(
  methodName: string,
  classSymbol: TypeSymbol,
  symbolTable: SymbolTable,
  allSymbols: ApexSymbol[],
  symbolManager?: ISymbolManagerInterface,
): Promise<MethodSymbol | null> {
  const normalizedName = methodName.toLowerCase().trim();
  if (symbolManager?.findMethodsInType) {
    const methods = await symbolManager.findMethodsInType(
      classSymbol,
      normalizedName,
    );
    const method = methods.find(isMethodSymbol);
    if (method) return method;
  }

  const sameTableMethods = symbolTable.getMethodsForTypeByName(
    classSymbol.id,
    normalizedName,
  );
  if (sameTableMethods.length > 0) return sameTableMethods[0];

  const validParentIds = buildValidParentIdsForClass(classSymbol, allSymbols);

  let methods = allSymbols.filter(
    (s) =>
      isMethodSymbol(s) &&
      s.name.toLowerCase() === normalizedName &&
      methodParentIdMatches(s.parentId, classSymbol, validParentIds),
  ) as MethodSymbol[];

  if (
    methods.length === 0 &&
    symbolManager &&
    typeof symbolManager.findSymbolsInFile === 'function'
  ) {
    const classFileUri = classSymbol.fileUri;
    if (classFileUri) {
      const fileSymbols = await symbolManager.findSymbolsInFile(classFileUri);
      const fileValidParentIds = buildValidParentIdsForClass(
        classSymbol,
        fileSymbols,
      );
      methods = fileSymbols.filter(
        (s: ApexSymbol) =>
          isMethodSymbol(s) &&
          s.name.toLowerCase() === normalizedName &&
          methodParentIdMatches(s.parentId, classSymbol, fileValidParentIds),
      ) as MethodSymbol[];
    }
  }

  return methods.length > 0 ? methods[0] : null;
}

/**
 * Find a method by name in a class hierarchy (including superclasses)
 * Also checks symbol manager for cross-file classes
 */
async function findMethodInClassHierarchy(
  methodName: string,
  classSymbol: TypeSymbol,
  symbolTable: SymbolTable,
  allSymbols: ApexSymbol[],
  symbolManager?: ISymbolManagerInterface,
): Promise<MethodSymbol | null> {
  let method = await findMethodInClass(
    methodName,
    classSymbol,
    symbolTable,
    allSymbols,
    symbolManager,
  );
  if (method) {
    return method;
  }

  if (classSymbol.superClass) {
    const superClass = await findClassByName(
      classSymbol.superClass,
      allSymbols,
      symbolManager,
    );
    if (superClass) {
      return findMethodInClassHierarchy(
        methodName,
        superClass,
        symbolTable,
        allSymbols,
        symbolManager,
      );
    }
  }

  return null;
}

/**
 * Find the containing class for a method call (TIER 1: same-file only)
 * If a method call location is provided, find the class that contains that location
 */
function findContainingClassForCall(
  allSymbols: ApexSymbol[],
  fileUri: string,
  methodCallLine?: number,
): TypeSymbol | null {
  const classes = allSymbols.filter(
    (s) => isClassSymbol(s) && s.fileUri === fileUri,
  ) as TypeSymbol[];

  if (classes.length === 0) {
    return null;
  }

  // If method call line is provided, find the class that contains that line
  if (methodCallLine !== undefined) {
    for (const classSymbol of classes) {
      if (classSymbol.location?.symbolRange) {
        const classStart = classSymbol.location.symbolRange.startLine;
        const classEnd = classSymbol.location.symbolRange.endLine;
        if (methodCallLine >= classStart && methodCallLine <= classEnd) {
          return classSymbol;
        }
      }
    }
  }

  // Fallback: return the first class (or last if multiple, assuming it's the one with the call)
  return classes.length > 0 ? classes[classes.length - 1] : null;
}

/**
 * Validates method calls and new expressions.
 *
 * Rules:
 * - Cannot instantiate abstract classes with `new`
 * - Cannot call abstract methods directly (not through override)
 * - Cannot call protected constructors from invalid context
 *
 * This is a TIER 1 (IMMEDIATE) validation - fast, same-file only.
 */
export const MethodCallValidator: Validator = {
  id: 'method-call',
  name: 'Method Call Validator',
  tier: ValidationTier.IMMEDIATE,
  priority: 10, // Run after MethodOverrideValidator
  prerequisites: {
    requiredDetailLevel: 'public-api',
    requiresReferences: false,
    requiresCrossFileResolution: false,
  },

  validate: (
    symbolTable: SymbolTable,
    options: ValidationOptions,
  ): Effect.Effect<ValidationResult, ValidationError> =>
    Effect.gen(function* () {
      const errors: ValidationErrorInfo[] = [];
      const warnings: ValidationWarningInfo[] = [];

      // Source content is required for this validator
      if (!options.sourceContent) {
        yield* Effect.logDebug(
          'MethodCallValidator: sourceContent not provided, skipping validation',
        );
        return {
          isValid: true,
          errors: [],
          warnings: [],
        };
      }

      const sourceContent = options.sourceContent;
      const fileUri = symbolTable.getFileUri() || 'unknown.cls';

      try {
        // Use cached parse tree if available, otherwise parse source content
        const parseStart = performance.now();
        let parseTree:
          CompilationUnitContext | TriggerUnitContext | BlockContext;
        if (options.parseTree) {
          parseTree = options.parseTree;
        } else {
          parseTree = parseApexSource(sourceContent, fileUri);
        }
        const parseMs = performance.now() - parseStart;

        // Walk the parse tree to find new expressions and method calls
        const parseTreeWalkStart = performance.now();
        const listener = new MethodCallListener();

        ApexParseTreeWalker.DEFAULT.walk(listener, parseTree);
        const parseTreeWalkMs = performance.now() - parseTreeWalkStart;

        const allSymbols = symbolTable.getAllSymbols();
        let newExpressions = listener.getNewExpressions();
        let methodCalls = listener.getMethodCalls();

        // If parsing didn't find method calls (e.g., due to syntax errors),
        // fall back to using references from the symbol table
        if (methodCalls.length === 0) {
          const allReferences = symbolTable.getAllReferences();
          const methodCallReferences = allReferences.filter(
            (ref) => ref.context === ReferenceContext.METHOD_CALL,
          );

          // Convert references to MethodCallInfo format
          methodCalls = methodCallReferences.map((ref) => {
            let methodName = ref.name;
            let receiverName: string | undefined;
            let receiverIsFieldAccess = false;
            const receiverChain: string[] = [];

            // Extract receiver from chain nodes if available (e.g., obj.method())
            if (ref.chainNodes && ref.chainNodes.length > 0) {
              // For chained calls, the method name is the last node
              const lastNode = ref.chainNodes[ref.chainNodes.length - 1];
              if (lastNode && lastNode.name) {
                methodName = lastNode.name;
              }
              // Receiver is everything before the method; field access = 2+ parts (obj.field)
              for (let i = 0; i < ref.chainNodes.length - 1; i++) {
                const node = ref.chainNodes[i];
                if (node?.name) {
                  receiverChain.push(node.name);
                  if (i === 0) receiverName = node.name;
                }
              }
              receiverIsFieldAccess = receiverChain.length >= 2;
            } else if (methodName.includes('.')) {
              // Fallback: extract receiver and method name from dotted name
              const parts = methodName.split('.');
              if (parts.length >= 2) {
                receiverName = parts[parts.length - 2];
                methodName = parts[parts.length - 1];
                receiverIsFieldAccess = parts.length >= 3;
              }
            }

            const location = ref.location;
            return {
              methodName: methodName.trim(),
              line:
                location?.identifierRange?.startLine ??
                location?.symbolRange?.startLine ??
                0,
              column:
                location?.identifierRange?.startColumn ??
                location?.symbolRange?.startColumn ??
                0,
              ctx: null,
              receiverName,
              receiverIsFieldAccess,
              receiverChain,
            };
          });
        }

        // Check 1: INVALID_NEW_ABSTRACT - Cannot instantiate abstract classes
        // Check 1b: SOBJECT_NOT_CONSTRUCTABLE - Generic SObject cannot be constructed
        // Check 1c: TYPE_NOT_CONSTRUCTABLE - Enum, interface, or non-constructable type
        const symbolManager = options.symbolManager;
        let constructabilityTypeLookupMs = 0;
        const newExprLocation = (expr: NewExpressionInfo) => ({
          symbolRange: {
            startLine: expr.line,
            startColumn: expr.column,
            endLine: expr.line,
            endColumn: expr.column + expr.typeName.length,
          },
          identifierRange: {
            startLine: expr.line,
            startColumn: expr.column,
            endLine: expr.line,
            endColumn: expr.column + expr.typeName.length,
          },
        });

        const constructabilityStart = performance.now();
        for (const newExpr of newExpressions) {
          const baseTypeName = newExpr.typeName
            .split('<')[0]
            .trim()
            .toLowerCase();
          const isGenericSObject =
            baseTypeName === 'sobject' || baseTypeName === 'schema.sobject';

          if (isGenericSObject) {
            errors.push({
              message: localizeTyped(
                ErrorCodes.SOBJECT_NOT_CONSTRUCTABLE,
                newExpr.typeName,
              ),
              location: newExprLocation(newExpr),
              code: ErrorCodes.SOBJECT_NOT_CONSTRUCTABLE,
            });
            continue;
          }

          const typeLookupStart = performance.now();
          const typeSymbol = yield* Effect.promise(() =>
            findTypeByName(newExpr.typeName, allSymbols, symbolManager),
          );
          constructabilityTypeLookupMs += performance.now() - typeLookupStart;

          if (typeSymbol) {
            if (typeSymbol.modifiers?.isAbstract) {
              errors.push({
                message: localizeTyped(
                  ErrorCodes.INVALID_NEW_ABSTRACT,
                  newExpr.typeName,
                ),
                location: newExprLocation(newExpr),
                code: ErrorCodes.INVALID_NEW_ABSTRACT,
              });
            } else if (
              isEnumSymbol(typeSymbol) ||
              isInterfaceSymbol(typeSymbol)
            ) {
              errors.push({
                message: localizeTyped(
                  ErrorCodes.TYPE_NOT_CONSTRUCTABLE,
                  newExpr.typeName,
                ),
                location: newExprLocation(newExpr),
                code: ErrorCodes.TYPE_NOT_CONSTRUCTABLE,
              });
            }
          } else {
            // Type not found - check if it's a primitive (Integer, String, etc.)
            const primitives = new Set([
              'integer',
              'long',
              'decimal',
              'string',
              'boolean',
              'id',
              'blob',
              'date',
              'datetime',
              'time',
              'object',
            ]);
            if (primitives.has(baseTypeName)) {
              errors.push({
                message: localizeTyped(
                  ErrorCodes.TYPE_NOT_CONSTRUCTABLE,
                  newExpr.typeName,
                ),
                location: newExprLocation(newExpr),
                code: ErrorCodes.TYPE_NOT_CONSTRUCTABLE,
              });
            }
          }
        }
        const constructabilityMs = performance.now() - constructabilityStart;

        // Check 2: INVALID_ABSTRACT_METHOD_CALL - Cannot call abstract methods directly
        // Note: This is a simplified check - in practice, we'd need to check if the call
        // is through an override or if it's a direct call
        // Find a default containing class for fallback (used in Check 3)
        const defaultContainingClassStart = performance.now();
        const defaultContainingClass = findContainingClassForCall(
          allSymbols,
          fileUri,
        );
        let containingClassLookupMs =
          performance.now() - defaultContainingClassStart;
        let receiverLookupMs = 0;
        let targetClassLookupMs = 0;
        let methodHierarchyLookupMs = 0;
        let methodPolicyMs = 0;

        const methodCallValidationStart = performance.now();
        for (const methodCall of methodCalls) {
          const containingClassStart = performance.now();
          const containingClass =
            findContainingClassForCall(allSymbols, fileUri, methodCall.line) ||
            defaultContainingClass;
          containingClassLookupMs += performance.now() - containingClassStart;
          if (containingClass) {
            let methodSymbol: MethodSymbol | null = null;
            let targetClass: TypeSymbol | null = null;

            // If method call has a receiver (e.g., obj.method()), resolve receiver type
            if (methodCall.receiverName) {
              // Find the receiver variable/field in the symbol table
              const receiverLookupStart = performance.now();
              const receiverSymbol = allSymbols.find(
                (s) =>
                  (s.kind === SymbolKind.Variable ||
                    s.kind === SymbolKind.Parameter ||
                    s.kind === SymbolKind.Field) &&
                  s.name.toLowerCase() ===
                    methodCall.receiverName!.toLowerCase() &&
                  s.fileUri === fileUri,
              );
              receiverLookupMs += performance.now() - receiverLookupStart;

              if (receiverSymbol && isVariableSymbol(receiverSymbol)) {
                if (receiverSymbol.type?.name) {
                  const baseType = extractBaseTypeForResolution(
                    receiverSymbol.type.name,
                  );
                  const targetClassLookupStart = performance.now();
                  targetClass = yield* Effect.promise(() =>
                    findClassByName(baseType, allSymbols, symbolManager),
                  );
                  targetClassLookupMs +=
                    performance.now() - targetClassLookupStart;
                }
              }
            }

            if (!targetClass) {
              targetClass = containingClass;
            }

            if (targetClass) {
              const methodHierarchyLookupStart = performance.now();
              methodSymbol = yield* Effect.promise(() =>
                findMethodInClassHierarchy(
                  methodCall.methodName,
                  targetClass!,
                  symbolTable,
                  allSymbols,
                  symbolManager,
                ),
              );
              methodHierarchyLookupMs +=
                performance.now() - methodHierarchyLookupStart;
            }

            const abstractMethodPolicyStart = performance.now();
            if (methodSymbol && methodSymbol.modifiers?.isAbstract) {
              // Check if this is a direct call (not through override)
              // For TIER 1, we can only check same-file cases
              // If method is abstract and we're calling it directly, it's an error
              errors.push({
                message: localizeTyped(
                  ErrorCodes.INVALID_ABSTRACT_METHOD_CALL,
                  methodCall.methodName,
                ),
                location: {
                  symbolRange: {
                    startLine: methodCall.line,
                    startColumn: methodCall.column,
                    endLine: methodCall.line,
                    endColumn: methodCall.column + methodCall.methodName.length,
                  },
                  identifierRange: {
                    startLine: methodCall.line,
                    startColumn: methodCall.column,
                    endLine: methodCall.line,
                    endColumn: methodCall.column + methodCall.methodName.length,
                  },
                },
                code: ErrorCodes.INVALID_ABSTRACT_METHOD_CALL,
              });
            }
            methodPolicyMs += performance.now() - abstractMethodPolicyStart;
          }

          // SObject method checks: addError, getSObjectType, deepClone
          const methodLocation = () => ({
            symbolRange: {
              startLine: methodCall.line,
              startColumn: methodCall.column,
              endLine: methodCall.line,
              endColumn: methodCall.column + methodCall.methodName.length,
            },
            identifierRange: {
              startLine: methodCall.line,
              startColumn: methodCall.column,
              endLine: methodCall.line,
              endColumn: methodCall.column + methodCall.methodName.length,
            },
          });

          const sObjectPolicyStart = performance.now();
          const methodLower = methodCall.methodName.toLowerCase();
          const SAFE_NAV_DISALLOWED_METHODS = ['adderror', 'getsobjecttype'];
          if (
            methodCall.receiverIsFieldAccess &&
            methodCall.hasSafeNavigationBeforeCall &&
            SAFE_NAV_DISALLOWED_METHODS.includes(methodLower)
          ) {
            const code =
              methodLower === 'adderror'
                ? ErrorCodes.SAFE_NAVIGATION_INVALID_BETWEEN_SOBJECT_FIELD_AND_ADD_ERROR
                : ErrorCodes.SAFE_NAVIGATION_INVALID_BETWEEN_SOBJECT_FIELD_AND_METHOD;
            errors.push({
              message:
                methodLower === 'adderror'
                  ? localizeTyped(code)
                  : localizeTyped(code, methodCall.methodName),
              location: methodLocation(),
              code,
            });
          } else if (methodLower === 'adderror') {
            if (!methodCall.receiverIsFieldAccess) {
              errors.push({
                message: localizeTyped(
                  ErrorCodes.METHOD_INVALID_ADD_ERROR_NOT_SOBJECT_FIELD,
                ),
                location: methodLocation(),
                code: ErrorCodes.METHOD_INVALID_ADD_ERROR_NOT_SOBJECT_FIELD,
              });
            }
          } else if (methodLower === 'recalculateformulas') {
            const receiverType =
              methodCall.receiverChain?.[0]?.toLowerCase() ??
              methodCall.receiverName?.toLowerCase();
            if (receiverType === 'sobject') {
              errors.push({
                message: localizeTyped(
                  ErrorCodes.DEPRECATE_SOBJECT_RECALCULATEFORMULAS,
                ),
                location: methodLocation(),
                code: ErrorCodes.DEPRECATE_SOBJECT_RECALCULATEFORMULAS,
              });
            }
          }
          methodPolicyMs += performance.now() - sObjectPolicyStart;
        }
        const methodCallValidationMs =
          performance.now() - methodCallValidationStart;

        // Check 3: INVALID_NEW_PROTECTED_METHOD - Cannot call protected constructors from invalid context
        // Note: This is a simplified check - protected constructors can only be called
        // from subclasses or the same class
        let protectedConstructorClassLookupMs = 0;
        let protectedConstructorPolicyMs = 0;
        const protectedConstructorStart = performance.now();
        for (const newExpr of newExpressions) {
          const classLookupStart = performance.now();
          const classSymbol = yield* Effect.promise(() =>
            findClassByName(newExpr.typeName, allSymbols, symbolManager),
          );
          protectedConstructorClassLookupMs +=
            performance.now() - classLookupStart;
          if (classSymbol) {
            // Find constructors for this class
            const protectedConstructorPolicyStart = performance.now();
            const constructors = allSymbols.filter(
              (s) =>
                isConstructorSymbol(s) &&
                s.name === classSymbol.name &&
                (s.parentId === classSymbol.id ||
                  (s.parentId && s.parentId.startsWith(classSymbol.id + ':'))),
            ) as MethodSymbol[];

            // Check if any constructor is protected
            const hasProtectedConstructor = constructors.some(
              (ctor) =>
                ctor.modifiers?.visibility === SymbolVisibility.Protected,
            );

            if (hasProtectedConstructor && defaultContainingClass) {
              // Check if containing class is a subclass of the class being instantiated
              const isSubclass =
                defaultContainingClass.superClass?.toLowerCase() ===
                classSymbol.name.toLowerCase();

              if (
                !isSubclass &&
                defaultContainingClass.name !== classSymbol.name
              ) {
                // Protected constructor called from non-subclass - error
                errors.push({
                  message: localizeTyped(
                    ErrorCodes.INVALID_NEW_PROTECTED_METHOD,
                  ),
                  location: {
                    symbolRange: {
                      startLine: newExpr.line,
                      startColumn: newExpr.column,
                      endLine: newExpr.line,
                      endColumn: newExpr.column + newExpr.typeName.length,
                    },
                    identifierRange: {
                      startLine: newExpr.line,
                      startColumn: newExpr.column,
                      endLine: newExpr.line,
                      endColumn: newExpr.column + newExpr.typeName.length,
                    },
                  },
                  code: ErrorCodes.INVALID_NEW_PROTECTED_METHOD,
                });
              }
            }
            protectedConstructorPolicyMs +=
              performance.now() - protectedConstructorPolicyStart;
          }
        }
        const protectedConstructorMs =
          performance.now() - protectedConstructorStart;

        yield* Effect.logDebug(
          `MethodCallValidator: checked ${newExpressions.length} new expressions ` +
            `and ${methodCalls.length} method calls, found ${errors.length} violations`,
        );
        yield* Effect.annotateCurrentSpan({
          'diagnostic.method_call.new_expression_count': newExpressions.length,
          'diagnostic.method_call.method_call_count': methodCalls.length,
          'diagnostic.method_call.parse_ms': Math.round(parseMs),
          'diagnostic.method_call.parse_tree_walk_ms':
            Math.round(parseTreeWalkMs),
          'diagnostic.method_call.constructability_ms':
            Math.round(constructabilityMs),
          'diagnostic.method_call.constructability_type_lookup_ms': Math.round(
            constructabilityTypeLookupMs,
          ),
          'diagnostic.method_call.method_validation_ms': Math.round(
            methodCallValidationMs,
          ),
          'diagnostic.method_call.containing_class_lookup_ms': Math.round(
            containingClassLookupMs,
          ),
          'diagnostic.method_call.receiver_lookup_ms':
            Math.round(receiverLookupMs),
          'diagnostic.method_call.target_class_lookup_ms':
            Math.round(targetClassLookupMs),
          'diagnostic.method_call.method_hierarchy_lookup_ms': Math.round(
            methodHierarchyLookupMs,
          ),
          'diagnostic.method_call.method_policy_ms': Math.round(methodPolicyMs),
          'diagnostic.method_call.protected_constructor_ms': Math.round(
            protectedConstructorMs,
          ),
          'diagnostic.method_call.protected_constructor_class_lookup_ms':
            Math.round(protectedConstructorClassLookupMs),
          'diagnostic.method_call.protected_constructor_policy_ms': Math.round(
            protectedConstructorPolicyMs,
          ),
        });

        return {
          isValid: errors.length === 0,
          errors,
          warnings,
        };
      } catch (error) {
        yield* Effect.logWarning(
          `MethodCallValidator: Error during validation: ${error}`,
        );
        return {
          isValid: true,
          errors: [],
          warnings: [],
        };
      }
    }),
};
