/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { Effect } from 'effect';
import {
  ApexParseTreeWalker,
  PrimaryExpressionContext,
  SuperPrimaryContext,
  ThisPrimaryContext,
} from '@apexdevtools/apex-parser';
import type {
  SymbolTable,
  SymbolLocation,
  ApexSymbol,
  TypeSymbol,
  VariableSymbol,
} from '../../../types/symbol';
import { SymbolKind } from '../../../types/symbol';
import {
  ReferenceContext,
  type SymbolReference,
} from '../../../types/symbolReference';
import {
  isChainedSymbolReference,
  isMethodSymbol,
  isBlockSymbol,
  isClassOrInterfaceSymbol,
  isFieldSymbol,
  isPropertySymbol,
} from '../../../utils/symbolNarrowing';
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
import { ISymbolManager } from '../ArtifactLoadingHelper';
import { BaseApexParserListener } from '../../../parser/listeners/BaseApexParserListener';
import { parseApexSource } from '../../../parser/apexSourceParse';

interface SuperThisLocation {
  isSuper: boolean;
  line: number;
  column: number;
}

/**
 * Listener to find super and this references in the parse tree
 */
class SuperThisListener extends BaseApexParserListener<void> {
  private locations: SuperThisLocation[] = [];
  private staticContextRanges: Array<{ startLine: number; endLine: number }> =
    [];

  enterPrimaryExpression(ctx: PrimaryExpressionContext): void {
    const primary = ctx.primary();
    if (
      primary instanceof SuperPrimaryContext ||
      primary instanceof ThisPrimaryContext
    ) {
      this.locations.push({
        isSuper: primary instanceof SuperPrimaryContext,
        line: ctx.start.line,
        column: ctx.start.column,
      });
    }
  }

  setStaticContextRanges(
    ranges: Array<{ startLine: number; endLine: number }>,
  ) {
    this.staticContextRanges = ranges;
  }

  getLocationsInStaticContext(): SuperThisLocation[] {
    return this.locations.filter((loc) =>
      this.staticContextRanges.some(
        (range) => loc.line >= range.startLine && loc.line <= range.endLine,
      ),
    );
  }

  getResult(): void {
    return undefined as void;
  }
}

/**
 * Find if a location is inside a static method or static block
 */
function findStaticContextRanges(
  allSymbols: ApexSymbol[],
): Array<{ startLine: number; endLine: number }> {
  const ranges: Array<{ startLine: number; endLine: number }> = [];

  for (const symbol of allSymbols) {
    if (isMethodSymbol(symbol)) {
      const method = symbol;
      if (method.modifiers?.isStatic && method.location) {
        // Use symbolRange to include full method body (super/this can appear inside body)
        const start = method.location.symbolRange?.startLine;
        const end = method.location.symbolRange?.endLine;
        if (start && end) ranges.push({ startLine: start, endLine: end });
      }
    }
    if (isBlockSymbol(symbol)) {
      const block = symbol;
      if (block.modifiers?.isStatic && block.location) {
        const start =
          block.location.symbolRange?.startLine ??
          block.location.identifierRange?.startLine;
        const end =
          block.location.symbolRange?.endLine ??
          block.location.identifierRange?.endLine;
        if (start && end) ranges.push({ startLine: start, endLine: end });
      }
    }
  }

  return ranges;
}

/**
 * Find containing method/block for a call location to determine static context
 */
function isInStaticContext(
  callLine: number,
  staticRanges: readonly { startLine: number; endLine: number }[],
): boolean {
  return staticRanges.some(
    (range) => callLine >= range.startLine && callLine <= range.endLine,
  );
}

/**
 * Determine if a method/field call uses static receiver (ClassName.member) vs instance (obj.member)
 */
function isStaticReceiver(ref: {
  chainNodes?: Array<{ context: ReferenceContext }>;
  context: ReferenceContext;
  name?: string;
}): boolean {
  if (ref.chainNodes && ref.chainNodes.length > 0) {
    const firstNode = ref.chainNodes[0];
    return firstNode?.context === ReferenceContext.CLASS_REFERENCE;
  }
  return false;
}

function positionContainedIn(
  inner: {
    identifierRange?: {
      startLine: number;
      startColumn: number;
      endLine: number;
      endColumn: number;
    };
  },
  outer: {
    identifierRange?: {
      startLine: number;
      startColumn: number;
      endLine: number;
      endColumn: number;
    };
  },
): boolean {
  const ir = inner.identifierRange;
  const or = outer.identifierRange;
  if (!ir || !or) return false;
  if (ir.startLine < or.startLine || ir.endLine > or.endLine) return false;
  if (ir.startLine === or.startLine && ir.startColumn < or.startColumn)
    return false;
  if (ir.endLine === or.endLine && ir.endColumn > or.endColumn) return false;
  return true;
}

/**
 * Validates static context rules:
 * - INVALID_STATIC_METHOD_CONTEXT: Static method referenced from non-static context via instance
 * - INVALID_STATIC_VARIABLE_CONTEXT: Static field referenced from non-static context via instance
 * - INVALID_NON_STATIC_METHOD_CONTEXT: Non-static method from static context
 * - INVALID_NON_STATIC_VARIABLE_CONTEXT: Non-static field from static context
 * - INVALID_SUPER_STATIC_CONTEXT: super in static context
 * - INVALID_THIS_STATIC_CONTEXT: this in static context
 */
export const StaticContextValidator: Validator = {
  id: 'static-context',
  name: 'Static Context Validator',
  tier: ValidationTier.THOROUGH,
  priority: 12,
  prerequisites: {
    requiredDetailLevel: 'full',
    requiresReferences: true,
    requiresCrossFileResolution: true,
  },

  validate: (
    symbolTable: SymbolTable,
    options: ValidationOptions,
  ): Effect.Effect<ValidationResult, ValidationError, ISymbolManager> =>
    Effect.gen(function* () {
      const errors: ValidationErrorInfo[] = [];
      const warnings: ValidationWarningInfo[] = [];

      const symbolManager = yield* ISymbolManager;
      const allReferences = symbolTable.getAllReferences();
      const allSymbols = symbolTable.getAllSymbols();

      // Prefer top-level class (parentId null) when file has inner classes
      const containingClass = (allSymbols.find(
        (s) => isClassOrInterfaceSymbol(s) && s.parentId === null,
      ) ?? allSymbols.find((s) => isClassOrInterfaceSymbol(s))) as
        TypeSymbol | undefined;

      if (!containingClass) {
        return { isValid: true, errors, warnings };
      }

      // These ranges and references are parser-owned facts for this immutable
      // validation snapshot. Build the lookup structures once rather than
      // rescanning symbols/references for every access.
      const staticRanges = findStaticContextRanges(allSymbols);
      const variableLikeReferencesByLine = new Map<number, SymbolReference[]>();
      for (const reference of allReferences) {
        if (
          reference.context !== ReferenceContext.VARIABLE_USAGE &&
          reference.context !== ReferenceContext.FIELD_ACCESS &&
          reference.context !== ReferenceContext.CHAIN_STEP &&
          reference.name?.toLowerCase() !== 'this'
        ) {
          continue;
        }
        const line =
          reference.location?.identifierRange?.startLine ??
          reference.location?.symbolRange?.startLine;
        if (line === undefined) continue;
        const references = variableLikeReferencesByLine.get(line) ?? [];
        references.push(reference);
        variableLikeReferencesByLine.set(line, references);
      }

      // 1. Check super/this in static context (requires parse tree)
      if (options.sourceContent) {
        if (staticRanges.length > 0) {
          const fileUri = symbolTable.getFileUri() || 'unknown.cls';

          try {
            const parseTree = parseApexSource(options.sourceContent, fileUri);

            const listener = new SuperThisListener();
            listener.setStaticContextRanges(staticRanges);

            ApexParseTreeWalker.DEFAULT.walk(listener, parseTree);

            const locationsInStatic = listener.getLocationsInStaticContext();
            for (const loc of locationsInStatic) {
              // Exclude constructor calls - ConstructorValidator handles those
              // We detect super/this as primary - if followed by .method() it's still invalid in static
              errors.push({
                message: localizeTyped(
                  loc.isSuper
                    ? ErrorCodes.INVALID_SUPER_STATIC_CONTEXT
                    : ErrorCodes.INVALID_THIS_STATIC_CONTEXT,
                ),
                location: {
                  symbolRange: {
                    startLine: loc.line,
                    startColumn: loc.column,
                    endLine: loc.line,
                    endColumn: loc.column + (loc.isSuper ? 5 : 4),
                  },
                  identifierRange: {
                    startLine: loc.line,
                    startColumn: loc.column,
                    endLine: loc.line,
                    endColumn: loc.column + (loc.isSuper ? 5 : 4),
                  },
                },
                code: loc.isSuper
                  ? ErrorCodes.INVALID_SUPER_STATIC_CONTEXT
                  : ErrorCodes.INVALID_THIS_STATIC_CONTEXT,
              });
            }
          } catch {
            // Parse failed - skip super/this check
          }
        }
      }

      // 2. Check METHOD_CALL and FIELD_ACCESS for static context violations
      const callLine = (ref: { location?: SymbolLocation }) =>
        ref.location?.identifierRange?.startLine ??
        ref.location?.symbolRange?.startLine;

      // Get both individual METHOD_CALL references and chained references that end with METHOD_CALL
      const methodCalls = allReferences.filter((r) => {
        if (r.context === ReferenceContext.METHOD_CALL) {
          return true;
        }
        // Also include chained references where the final node is a METHOD_CALL
        if (
          isChainedSymbolReference(r) &&
          r.chainNodes &&
          r.chainNodes.length > 0
        ) {
          const lastNode = r.chainNodes[r.chainNodes.length - 1];
          return lastNode?.context === ReferenceContext.METHOD_CALL;
        }
        return false;
      });
      const { fieldAccesses: chainFieldAccesses, chainRefByFieldRef } =
        extractFieldAccessesFromChains(allReferences);
      const directFieldAccesses = allReferences.filter(
        (reference) =>
          reference.context === ReferenceContext.FIELD_ACCESS &&
          !isStandaloneFieldAccessCoveredByChain(reference, chainFieldAccesses),
      );
      const fieldAccesses = [...directFieldAccesses, ...chainFieldAccesses];
      const methodValidationStart = performance.now();

      for (const ref of methodCalls) {
        const line = callLine(ref);
        if (!line) continue;

        const isStaticContext = isInStaticContext(line, staticRanges);

        // For chained references, check the first node to determine receiver type
        let receiverIsStatic = false;
        let isChainedRef = false;

        if (
          isChainedSymbolReference(ref) &&
          ref.chainNodes &&
          ref.chainNodes.length > 0
        ) {
          isChainedRef = true;
          const firstNode = ref.chainNodes[0];
          // If first node is VARIABLE_USAGE or FIELD_ACCESS, it's an instance receiver
          // If first node resolves to a Class/Interface, it's a static receiver
          if (firstNode?.resolvedSymbolId) {
            const firstNodeId = firstNode.resolvedSymbolId;
            const firstSymbol = yield* Effect.promise(() =>
              symbolManager.getSymbol(firstNodeId),
            );
            if (firstSymbol) {
              receiverIsStatic = isClassOrInterfaceSymbol(firstSymbol);
            } else {
              // Symbol ID exists but symbol not found - this shouldn't happen, but default to instance
              receiverIsStatic = false;
            }
          } else {
            // No resolution yet - check context, but be conservative
            // If context is CLASS_REFERENCE but we're in a chain, it might still be a variable
            // Default to instance receiver unless we're certain it's a class
            receiverIsStatic = false; // Conservative: assume instance unless proven static
          }
        } else {
          receiverIsStatic = isStaticReceiver(ref);
        }

        if (!ref.resolvedSymbolId) continue;

        const resolvedId = ref.resolvedSymbolId;
        if (!resolvedId) continue;
        const symbol = yield* Effect.promise(() =>
          symbolManager.getSymbol(resolvedId),
        );
        if (!symbol || !isMethodSymbol(symbol)) continue;

        const method = symbol;
        const methodIsStatic = method.modifiers?.isStatic ?? false;

        // Skip when calling instance method on instance (e.g. response.getStatusCode())
        // Check multiple ways to detect instance receiver:
        // 1. isStatic was explicitly set to true during enrichment = static call
        // 2. receiverIsStatic is true = static call (ClassName.method)
        // 3. For chained refs: if first node is VARIABLE_USAGE/FIELD_ACCESS, it's an instance call
        // 4. Otherwise, if it's a qualified call (has '.' or chainNodes), it's an instance call
        const isQualifiedCall =
          (ref.chainNodes && ref.chainNodes.length > 0) ||
          (ref.name && ref.name.includes('.'));

        // For chained references, check if first node is a variable/field access
        let hasInstanceReceiver = false;
        if (isChainedRef && ref.chainNodes && ref.chainNodes.length > 0) {
          const firstNode = ref.chainNodes[0];

          // Check if first node resolves to a variable/field (instance receiver)
          // Even if context is CLASS_REFERENCE, if it resolves to a VariableSymbol, it's an instance call
          if (firstNode?.resolvedSymbolId) {
            const firstNodeId = firstNode.resolvedSymbolId;
            const firstSymbol = yield* Effect.promise(() =>
              symbolManager.getSymbol(firstNodeId),
            );
            if (firstSymbol) {
              hasInstanceReceiver =
                firstSymbol.kind === SymbolKind.Variable ||
                firstSymbol.kind === SymbolKind.Field ||
                firstSymbol.kind === SymbolKind.Property;
            }
          }

          // Fallback: check context if not resolved
          if (!hasInstanceReceiver) {
            hasInstanceReceiver =
              firstNode?.context === ReferenceContext.VARIABLE_USAGE ||
              firstNode?.context === ReferenceContext.FIELD_ACCESS ||
              firstNode?.context === ReferenceContext.CHAIN_STEP;
          }
        } else {
          // Check if there's a variable/field reference at the same line before this method call
          // This indicates it's a qualified call like request.setEndpoint()
          let hasVariableBeforeMethod = false;
          if (!isQualifiedCall && line) {
            const variableRefs = variableLikeReferencesByLine.get(line) ?? [];
            // Check if any variable ref is before this method call on the same line
            const methodCol =
              ref.location?.identifierRange?.startColumn ??
              ref.location?.symbolRange?.startColumn ??
              0;
            hasVariableBeforeMethod = variableRefs.some((vr) => {
              const varCol =
                vr.location?.identifierRange?.startColumn ??
                vr.location?.symbolRange?.startColumn ??
                0;
              return varCol < methodCol;
            });
          }
          hasInstanceReceiver = isQualifiedCall || hasVariableBeforeMethod;
        }

        const finalHasInstanceReceiver =
          ref.isStatic === true
            ? false // Explicitly marked as static during enrichment
            : receiverIsStatic
              ? false // Receiver is a class reference (static call)
              : hasInstanceReceiver
                ? true // Instance receiver detected
                : false; // Unqualified call, use static context

        if (
          isStaticContext &&
          !methodIsStatic &&
          !receiverIsStatic &&
          !finalHasInstanceReceiver
        ) {
          const methodName =
            isChainedRef && ref.chainNodes?.length
              ? (ref.chainNodes[ref.chainNodes.length - 1]?.name ?? ref.name)
              : ref.name;

          errors.push({
            message: localizeTyped(
              ErrorCodes.INVALID_NON_STATIC_METHOD_CONTEXT,
              methodName,
            ),
            location: ref.location,
            code: ErrorCodes.INVALID_NON_STATIC_METHOD_CONTEXT,
          });
        } else if (
          !isStaticContext &&
          methodIsStatic &&
          !receiverIsStatic &&
          finalHasInstanceReceiver
        ) {
          const lastChainNode =
            ref.chainNodes && ref.chainNodes.length > 0
              ? ref.chainNodes[ref.chainNodes.length - 1]
              : undefined;
          const methodName = lastChainNode?.name ?? ref.name;
          errors.push({
            message: localizeTyped(
              ErrorCodes.INVALID_STATIC_METHOD_CONTEXT,
              methodName,
            ),
            location: ref.location,
            code: ErrorCodes.INVALID_STATIC_METHOD_CONTEXT,
          });
        }
      }

      const methodValidationMs = performance.now() - methodValidationStart;
      const fieldValidationStart = performance.now();

      for (const ref of fieldAccesses) {
        const line = callLine(ref);
        if (!line) continue;

        const isStaticContext = isInStaticContext(line, staticRanges);
        const receiverIsStatic = isStaticReceiver(ref);

        // Skip when field is accessed on an instance (e.g. v1.b or property.Id)
        // When we have receiver.field and receiver is not a class (CLASS_REFERENCE),
        // we're accessing a field on an instance - valid even in static context.
        // For refs from extractFieldAccessesFromChains, ref is a chain node (no chainNodes);
        // use chainRefByFieldRef to get the parent chain.
        const chainRef = chainRefByFieldRef?.get(ref) ?? ref;
        const firstNode = chainRef.chainNodes?.[0];
        let firstNodeIsInstanceKind = false;
        if (firstNode?.resolvedSymbolId) {
          const firstNodeId = firstNode.resolvedSymbolId;
          const firstSymbol = yield* Effect.promise(() =>
            symbolManager.getSymbol(firstNodeId),
          );
          firstNodeIsInstanceKind =
            !!firstSymbol &&
            (firstSymbol.kind === SymbolKind.Variable ||
              firstSymbol.kind === SymbolKind.Field ||
              firstSymbol.kind === SymbolKind.Parameter ||
              firstSymbol.kind === SymbolKind.Property);
        }
        let hasInstanceReceiver =
          chainRef.chainNodes &&
          chainRef.chainNodes.length > 1 &&
          (firstNode?.context !== ReferenceContext.CLASS_REFERENCE ||
            firstNodeIsInstanceKind);
        // Fallback: base of chain is a variable (chainNodes may be [field] or [base,field])
        if (
          !hasInstanceReceiver &&
          chainRef.chainNodes &&
          chainRef.chainNodes.length >= 1
        ) {
          const receiverName =
            (chainRef.name?.includes('.')
              ? chainRef.name.split('.')[0]
              : null) ?? firstNode?.name;
          if (receiverName) {
            const firstAsVar =
              symbolTable.lookup(receiverName, null) ??
              symbolTable
                .getVariableLikeSymbolsByName(receiverName)
                .find(
                  (symbol) =>
                    symbol.kind === SymbolKind.Variable ||
                    symbol.kind === SymbolKind.Parameter ||
                    symbol.kind === SymbolKind.Field,
                );
            hasInstanceReceiver =
              !!firstAsVar &&
              (firstAsVar.kind === SymbolKind.Variable ||
                firstAsVar.kind === SymbolKind.Parameter ||
                firstAsVar.kind === SymbolKind.Field);
          }
        }
        if (hasInstanceReceiver) {
          continue; // Instance receiver - field is on receiver's type, not containing class
        }
        // Fallback: direct FIELD_ACCESS ref may overlap a chained ref (e.g. duplicate from
        // different listener). If ref is contained in a chain with instance receiver, skip.
        if (!chainRefByFieldRef?.has(ref)) {
          const overlappingChain = allReferences.find(
            (r) =>
              isChainedSymbolReference(r) &&
              r.chainNodes &&
              r.chainNodes.length > 1 &&
              r.chainNodes[0]?.context !== ReferenceContext.CLASS_REFERENCE &&
              ref.location &&
              r.location &&
              positionContainedIn(ref.location, r.location),
          );
          if (overlappingChain) continue;
        }

        if (!ref.resolvedSymbolId) continue;

        const refId = ref.resolvedSymbolId;
        const symbol = yield* Effect.promise(() =>
          symbolManager.getSymbol(refId),
        );
        if (!symbol || (!isFieldSymbol(symbol) && !isPropertySymbol(symbol)))
          continue;

        const field = symbol as VariableSymbol;
        const fieldIsStatic = field.modifiers?.isStatic ?? false;

        // Skip when field belongs to a different type than containing class (e.g. address.street
        // where street is on GeocodingService.GeocodingAddress, not GeocodingServiceTest)
        if (field.parentId) {
          const parentId = field.parentId;
          const fieldParent =
            (yield* Effect.promise(() => symbolManager.getSymbol(parentId))) ??
            allSymbols.find((s) => s.id === parentId);
          if (
            fieldParent &&
            isClassOrInterfaceSymbol(fieldParent) &&
            fieldParent.id !== containingClass.id
          ) {
            continue; // Field is on another type - instance access, valid
          }
        }

        if (isStaticContext && !fieldIsStatic && !receiverIsStatic) {
          const fieldName = ref.chainNodes?.length
            ? (ref.chainNodes[ref.chainNodes.length - 1]?.name ?? ref.name)
            : ref.name;
          errors.push({
            message: localizeTyped(
              ErrorCodes.INVALID_NON_STATIC_VARIABLE_CONTEXT,
              fieldName,
              containingClass.name,
            ),
            location: ref.location,
            code: ErrorCodes.INVALID_NON_STATIC_VARIABLE_CONTEXT,
          });
        } else if (
          !isStaticContext &&
          fieldIsStatic &&
          !receiverIsStatic &&
          ref.chainNodes &&
          ref.chainNodes.length > 0
        ) {
          const typeName = ref.chainNodes[0]?.name ?? containingClass.name;
          const fieldName =
            ref.chainNodes[ref.chainNodes.length - 1]?.name ?? ref.name;
          errors.push({
            message: localizeTyped(
              ErrorCodes.INVALID_STATIC_VARIABLE_CONTEXT,
              fieldName,
              typeName,
            ),
            location: ref.location,
            code: ErrorCodes.INVALID_STATIC_VARIABLE_CONTEXT,
          });
        }
      }

      yield* Effect.annotateCurrentSpan({
        'diagnostic.static_context.method_call_count': methodCalls.length,
        'diagnostic.static_context.method_validation_ms':
          Math.round(methodValidationMs),
        'diagnostic.static_context.field_access_count': fieldAccesses.length,
        'diagnostic.static_context.field_validation_ms': Math.round(
          performance.now() - fieldValidationStart,
        ),
      });

      return {
        isValid: errors.length === 0,
        errors,
        warnings,
      };
    }),
};

function extractFieldAccessesFromChains(refs: SymbolReference[]): {
  fieldAccesses: SymbolReference[];
  chainRefByFieldRef: Map<SymbolReference, SymbolReference>;
} {
  const fieldAccesses: SymbolReference[] = [];
  const chainRefByFieldRef = new Map<SymbolReference, SymbolReference>();
  for (const ref of refs) {
    if (isChainedSymbolReference(ref) && ref.chainNodes) {
      for (const node of ref.chainNodes) {
        if (node.context === ReferenceContext.FIELD_ACCESS) {
          fieldAccesses.push(node);
          chainRefByFieldRef.set(node, ref);
        }
      }
    }
  }
  return { fieldAccesses, chainRefByFieldRef };
}

/** Prefer parser-owned chains over a co-located compatibility leaf reference. */
function isStandaloneFieldAccessCoveredByChain(
  reference: SymbolReference,
  chainFieldAccesses: readonly SymbolReference[],
): boolean {
  if (isChainedSymbolReference(reference)) return false;
  return chainFieldAccesses.some(
    (chainField) =>
      chainField.name.toLowerCase() === reference.name.toLowerCase() &&
      chainField.location.identifierRange.startLine ===
        reference.location.identifierRange.startLine &&
      chainField.location.identifierRange.startColumn ===
        reference.location.identifierRange.startColumn,
  );
}
