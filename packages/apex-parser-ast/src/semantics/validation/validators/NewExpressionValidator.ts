/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { Effect } from 'effect';
import type {
  SymbolTable,
  TypeSymbol,
  ApexSymbol,
  VariableSymbol,
  ScopeSymbol,
} from '../../../types/symbol';
import { SymbolKind } from '../../../types/symbol';
import {
  inTypeSymbolGroup,
  isBlockSymbol,
  isClassOrInterfaceSymbol,
  isFieldSymbol,
  isMethodSymbol,
  isPropertySymbol,
} from '../../../utils/symbolNarrowing';
import { ReferenceContext } from '../../../types/symbolReference';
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

/**
 * Extract the simple type name from a constructor call type (e.g., "Outer.Inner" -> "Inner")
 */
function extractInnerTypeName(typeName: string): string {
  const parts = typeName.split('.');
  return parts[parts.length - 1].trim();
}

/**
 * Check if a type extends Exception (directly or indirectly)
 */
async function extendsException(
  typeSymbol: TypeSymbol,
  allSymbols: ApexSymbol[],
  symbolManager: { findSymbolByName: (name: string) => Promise<ApexSymbol[]> },
): Promise<boolean> {
  const visited = new Set<string>();
  let current: TypeSymbol | undefined = typeSymbol;

  while (current && !visited.has(current.id)) {
    visited.add(current.id);
    if (current.superClass) {
      const superName: string = current.superClass.toLowerCase();
      if (superName === 'exception') {
        return true;
      }
      const superSymbols = await symbolManager.findSymbolByName(
        current.superClass,
      );
      const fromAll: TypeSymbol[] = allSymbols.filter(
        (s): s is TypeSymbol =>
          isClassOrInterfaceSymbol(s) && s.name.toLowerCase() === superName,
      );
      const superSymbol: TypeSymbol | undefined = [
        ...fromAll,
        ...superSymbols,
      ].find(isClassOrInterfaceSymbol);
      current = superSymbol;
    } else if (
      current.interfaces?.some((i) => i.toLowerCase() === 'exception')
    ) {
      return true;
    } else {
      break;
    }
  }
  return false;
}

/**
 * Check if a class name ends with "Exception"
 */
function endsWithException(className: string): boolean {
  return className.toLowerCase().endsWith('exception');
}

/**
 * Validates new expression name conflicts:
 * - NEW_INNER_TYPE_NAME_CONFLICT_INTERFACE
 * - NEW_INNER_TYPE_NAME_CONFLICT_OUTER
 * - NEW_INNER_TYPE_NAME_CONFLICT_SUPER_TYPE
 * - NEW_NAME_CONFLICT_INNER
 * - NEW_NAME_CONFLICT_LOCAL
 * - NEW_NAME_MEMBER_CONFLICT
 */
export const NewExpressionValidator: Validator = {
  id: 'new-expression',
  name: 'New Expression Validator',
  tier: ValidationTier.THOROUGH,
  priority: 14,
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

      const constructorCalls = allReferences.filter(
        (r) => r.context === ReferenceContext.CONSTRUCTOR_CALL,
      );

      const containingClass = allSymbols.find(isClassOrInterfaceSymbol);

      if (!containingClass) {
        return { isValid: true, errors, warnings };
      }

      const symbolById = new Map(
        allSymbols.map((symbol) => [symbol.id, symbol]),
      );
      const innerTypesByParentAndLowerName = new Map<string, TypeSymbol[]>();
      const classBlocksByParentId = new Map<string, ScopeSymbol>();
      const membersByParentAndLowerName = new Map<string, ApexSymbol[]>();
      const localsByExactName = new Map<string, VariableSymbol[]>();
      for (const symbol of allSymbols) {
        if (inTypeSymbolGroup(symbol) && symbol.parentId) {
          const key = `${symbol.parentId}:${symbol.name.toLowerCase()}`;
          const types = innerTypesByParentAndLowerName.get(key) ?? [];
          types.push(symbol);
          innerTypesByParentAndLowerName.set(key, types);
        }
        if (
          isBlockSymbol(symbol) &&
          symbol.scopeType === 'class' &&
          symbol.parentId
        ) {
          classBlocksByParentId.set(symbol.parentId, symbol);
        }
        if (
          (isFieldSymbol(symbol) ||
            isPropertySymbol(symbol) ||
            isMethodSymbol(symbol)) &&
          symbol.parentId
        ) {
          const key = `${symbol.parentId}:${symbol.name.toLowerCase()}`;
          const members = membersByParentAndLowerName.get(key) ?? [];
          members.push(symbol);
          membersByParentAndLowerName.set(key, members);
        }
        if (
          symbol.kind === SymbolKind.Variable ||
          symbol.kind === SymbolKind.Parameter
        ) {
          const locals = localsByExactName.get(symbol.name) ?? [];
          locals.push(symbol as VariableSymbol);
          localsByExactName.set(symbol.name, locals);
        }
      }

      let typeResolutionMs = 0;
      let exceptionHierarchyMs = 0;
      let conflictValidationMs = 0;
      for (const ref of constructorCalls) {
        const typeName = ref.name;
        const innerName = extractInnerTypeName(typeName);

        const typeResolutionStart = performance.now();
        let resolvedType = symbolTable
          .getTypeSymbolsByName(innerName)
          .find(inTypeSymbolGroup) as TypeSymbol | undefined;
        if (!resolvedType && innerName !== typeName) {
          resolvedType = symbolTable
            .getTypeSymbolsByName(typeName)
            .find(inTypeSymbolGroup) as TypeSymbol | undefined;
        }

        if (!resolvedType) {
          const symbols = yield* Effect.promise(() =>
            symbolManager.findSymbolByName(typeName),
          );
          resolvedType = symbols.find((s: ApexSymbol): s is TypeSymbol =>
            inTypeSymbolGroup(s),
          );
        }
        typeResolutionMs += performance.now() - typeResolutionStart;

        if (!resolvedType) continue;

        // Exception name validation: Exception types must end in "Exception", non-Exception must not
        const exceptionHierarchyStart = performance.now();
        const isExceptionType = yield* Effect.promise(() =>
          extendsException(resolvedType, allSymbols, symbolManager),
        );
        exceptionHierarchyMs += performance.now() - exceptionHierarchyStart;
        if (isExceptionType && !endsWithException(innerName)) {
          errors.push({
            message: localizeTyped(ErrorCodes.NEW_NAME_INVALID_EXCEPTION),
            location: ref.location,
            code: ErrorCodes.NEW_NAME_INVALID_EXCEPTION,
          });
        } else if (!isExceptionType && endsWithException(innerName)) {
          errors.push({
            message: localizeTyped(ErrorCodes.NEW_NAME_CANNOT_END_EXCEPTION),
            location: ref.location,
            code: ErrorCodes.NEW_NAME_CANNOT_END_EXCEPTION,
          });
        }

        // Inner class parentId may point to class block; traverse to get outer type symbol
        const conflictValidationStart = performance.now();
        let outerType: TypeSymbol | null = resolvedType.parentId
          ? ((symbolById.get(resolvedType.parentId) as
              TypeSymbol | undefined) ?? null)
          : null;
        if (outerType && isBlockSymbol(outerType)) {
          const block = outerType as ScopeSymbol;
          const typeSymbol = block.parentId
            ? symbolById.get(block.parentId)
            : undefined;
          outerType =
            typeSymbol && inTypeSymbolGroup(typeSymbol) ? typeSymbol : null;
        }

        if (!outerType && typeName.includes('.')) {
          const outerName = typeName.split('.')[0];
          outerType =
            (symbolTable
              .getTypeSymbolsByName(outerName)
              .find(isClassOrInterfaceSymbol) as TypeSymbol | undefined) ??
            null;
        }

        if (outerType) {
          if (innerName.toLowerCase() === outerType.name.toLowerCase()) {
            errors.push({
              message: localizeTyped(
                ErrorCodes.NEW_INNER_TYPE_NAME_CONFLICT_OUTER,
              ),
              location: ref.location,
              code: ErrorCodes.NEW_INNER_TYPE_NAME_CONFLICT_OUTER,
            });
          }
          if (
            outerType.superClass &&
            innerName.toLowerCase() === outerType.superClass.toLowerCase()
          ) {
            errors.push({
              message: localizeTyped(
                ErrorCodes.NEW_INNER_TYPE_NAME_CONFLICT_SUPER_TYPE,
              ),
              location: ref.location,
              code: ErrorCodes.NEW_INNER_TYPE_NAME_CONFLICT_SUPER_TYPE,
            });
          }
          for (const iface of outerType.interfaces ?? []) {
            if (innerName.toLowerCase() === iface.toLowerCase()) {
              errors.push({
                message: localizeTyped(
                  ErrorCodes.NEW_INNER_TYPE_NAME_CONFLICT_INTERFACE,
                ),
                location: ref.location,
                code: ErrorCodes.NEW_INNER_TYPE_NAME_CONFLICT_INTERFACE,
              });
              break;
            }
          }

          const otherInnerTypes = (
            innerTypesByParentAndLowerName.get(
              `${outerType.id}:${innerName.toLowerCase()}`,
            ) ?? []
          ).filter(
            (type) =>
              isClassOrInterfaceSymbol(type) && type.id !== resolvedType.id,
          );
          if (otherInnerTypes.length > 0) {
            errors.push({
              message: localizeTyped(ErrorCodes.NEW_NAME_CONFLICT_INNER),
              location: ref.location,
              code: ErrorCodes.NEW_NAME_CONFLICT_INNER,
            });
          }

          const outerClassBlock = classBlocksByParentId.get(outerType.id);
          const innerClassBlock = classBlocksByParentId.get(resolvedType.id);
          const memberParentIds = [
            outerType.id,
            resolvedType.id,
            outerClassBlock?.id,
            innerClassBlock?.id,
          ].filter(Boolean) as string[];
          const members = memberParentIds.flatMap(
            (parentId) =>
              membersByParentAndLowerName.get(
                `${parentId}:${innerName.toLowerCase()}`,
              ) ?? [],
          );
          if (members.length > 0) {
            errors.push({
              message: localizeTyped(
                ErrorCodes.NEW_NAME_MEMBER_CONFLICT,
                outerType.name,
              ),
              location: ref.location,
              code: ErrorCodes.NEW_NAME_MEMBER_CONFLICT,
            });
          }
        }

        const refLine =
          ref.location?.identifierRange?.startLine ??
          ref.location?.symbolRange.startLine;
        const locals = localsByExactName.get(innerName) ?? [];
        for (const local of locals) {
          const locLine =
            local.location?.identifierRange?.startLine ??
            local.location?.symbolRange.startLine;
          if (refLine && locLine && refLine >= locLine) {
            errors.push({
              message: localizeTyped(ErrorCodes.NEW_NAME_CONFLICT_LOCAL),
              location: ref.location,
              code: ErrorCodes.NEW_NAME_CONFLICT_LOCAL,
            });
            break;
          }
        }
        conflictValidationMs += performance.now() - conflictValidationStart;
      }

      yield* Effect.annotateCurrentSpan({
        'diagnostic.new_expression.constructor_count': constructorCalls.length,
        'diagnostic.new_expression.type_resolution_ms':
          Math.round(typeResolutionMs),
        'diagnostic.new_expression.exception_hierarchy_ms':
          Math.round(exceptionHierarchyMs),
        'diagnostic.new_expression.conflict_validation_ms':
          Math.round(conflictValidationMs),
      });

      return {
        isValid: errors.length === 0,
        errors,
        warnings,
      };
    }),
};
