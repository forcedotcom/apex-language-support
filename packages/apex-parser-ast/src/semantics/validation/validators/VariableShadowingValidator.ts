/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { Effect } from 'effect';
import type { SymbolTable, ApexSymbol } from '../../../types/symbol';
import { SymbolKind } from '../../../types/symbol';
import {
  isMethodSymbol,
  isConstructorSymbol,
  isClassOrInterfaceSymbol,
  isFieldSymbol,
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

/**
 * Validates that variables do not shadow variables/fields in outer scopes.
 *
 * **Key Distinction: Duplicate vs Shadowing**
 * - **Duplicate (same scope)**: Handled by DuplicateSymbolValidator as ERRORS
 * - **Shadowing (different scopes)**: A variable in an inner scope has the same
 *   name as a variable/field in an outer scope. Example: `String myField = 'x';`
 *   inside a method when class field `myField` exists. This is typically a WARNING
 *   in other languages to alert developers of potential confusion.
 *
 * **Difference from DuplicateSymbolValidator:**
 * - This validator checks CROSS-SCOPE shadowing (warnings)
 * - DuplicateSymbolValidator checks SAME-SCOPE duplicates (errors)
 * - Variable shadowing is about cross-scope conflicts (inner vs outer scope)
 * - Duplicate detection is about same-scope conflicts (within same method/block)
 *
 * This validator checks for cross-scope shadowing (WARNINGS):
 * 1. Variables shadowing class fields → WARNING
 * 2. Inner block variables shadowing outer block variables → WARNING
 * 3. For-loop variables shadowing existing variables → WARNING
 * 4. Catch block exception variables shadowing existing variables → WARNING
 *
 * **Historical Note:** The old Jorje semantics library treated both duplicates
 * and shadowing as "duplicate variable" errors. This validator now only handles
 * cross-scope shadowing as warnings, while same-scope duplicates are handled
 * by DuplicateSymbolValidator as errors.
 *
 * This is a TIER 1 (IMMEDIATE) validation - fast, same-file only.
 *
 * Warning Messages:
 * - "Duplicate variable: {name}" (uses duplicate.variable code for compatibility)
 *
 * @see SEMANTIC_SYMBOL_RULES.md:149-155
 * @see APEX_SEMANTIC_VALIDATION_IMPLEMENTATION_PLAN.md Gap #6
 */

export const VariableShadowingValidator: Validator = {
  id: 'variable-shadowing',
  name: 'Variable Shadowing Validator',
  tier: ValidationTier.IMMEDIATE,
  priority: 1,
  prerequisites: {
    requiredDetailLevel: 'full',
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

      const allSymbols = symbolTable.getAllSymbols();
      const lookup = createShadowingLookup(allSymbols);

      // Check each variable for cross-scope shadowing (WARNINGS only)
      for (const variable of lookup.variables) {
        // Skip method parameters - they are at the top of method scope
        // and cannot shadow variables from outer (class) scopes
        if (variable.kind === SymbolKind.Parameter) {
          continue;
        }

        // Get the parent symbol (method, block, or other scope)
        const parent = variable.parentId
          ? (lookup.symbolById.get(variable.parentId) ?? null)
          : null;

        if (!parent) {
          continue; // Skip orphaned variables
        }

        // Check for shadowing in outer scopes (WARNING)
        const shadowedSymbol = findShadowedSymbol(variable, parent, lookup);

        if (shadowedSymbol) {
          yield* Effect.logDebug(
            `VariableShadowingValidator: Reporting WARNING (shadowing) for variable '${variable.name}' ` +
              `(id=${variable.id}, kind=${variable.kind}) shadowing '${shadowedSymbol.name}' ` +
              `(id=${shadowedSymbol.id}, kind=${shadowedSymbol.kind}) in outer scope.`,
          );

          // Shadowing across scopes is a warning (not an error)
          const code = ErrorCodes.DUPLICATE_VARIABLE;
          warnings.push({
            message: localizeTyped(code, variable.name),
            location: variable.location,
            code,
          });
        }
      }

      yield* Effect.logDebug(
        `VariableShadowingValidator: checked ${lookup.variables.length} variables, ` +
          `found ${warnings.length} shadowing warnings`,
      );

      return {
        isValid: errors.length === 0,
        errors,
        warnings,
      };
    }),
};

/** Parser-table-derived indexes reused for every local-variable shadowing check. */
interface ShadowingLookup {
  readonly symbolById: ReadonlyMap<string, ApexSymbol>;
  readonly variables: readonly ApexSymbol[];
  readonly symbolsByLowerName: ReadonlyMap<string, readonly ApexSymbol[]>;
  readonly fieldsByClassAndLowerName: ReadonlyMap<
    string,
    ReadonlyMap<string, readonly ApexSymbol[]>
  >;
  readonly containingMethodBySymbolId: ReadonlyMap<string, ApexSymbol | null>;
  readonly containingClassBySymbolId: ReadonlyMap<string, ApexSymbol | null>;
}

function createShadowingLookup(
  allSymbols: readonly ApexSymbol[],
): ShadowingLookup {
  const symbolById = new Map(allSymbols.map((symbol) => [symbol.id, symbol]));
  const variables: ApexSymbol[] = [];
  const symbolsByLowerName = new Map<string, ApexSymbol[]>();
  const fieldsByClassAndLowerName = new Map<
    string,
    Map<string, ApexSymbol[]>
  >();
  const containingMethodBySymbolId = new Map<string, ApexSymbol | null>();
  const containingClassBySymbolId = new Map<string, ApexSymbol | null>();

  const findContaining = (
    symbol: ApexSymbol,
    predicate: (candidate: ApexSymbol) => boolean,
    cache: Map<string, ApexSymbol | null>,
  ): ApexSymbol | null => {
    const cached = cache.get(symbol.id);
    if (cached !== undefined) return cached;

    const visited: ApexSymbol[] = [];
    let current: ApexSymbol | undefined = symbol;
    let container: ApexSymbol | null = null;
    while (current) {
      visited.push(current);
      if (predicate(current)) {
        container = current;
        break;
      }
      current = current.parentId ? symbolById.get(current.parentId) : undefined;
    }
    for (const visitedSymbol of visited) {
      cache.set(visitedSymbol.id, container);
    }
    return container;
  };

  for (const symbol of allSymbols) {
    const lowerName = symbol.name.toLowerCase();
    const symbols = symbolsByLowerName.get(lowerName) ?? [];
    symbols.push(symbol);
    symbolsByLowerName.set(lowerName, symbols);

    if (
      symbol.kind === SymbolKind.Parameter ||
      symbol.kind === SymbolKind.Variable
    ) {
      variables.push(symbol);
    }
  }

  for (const field of allSymbols.filter(isFieldSymbol)) {
    const containingClass = findContaining(
      field,
      isClassOrInterfaceSymbol,
      containingClassBySymbolId,
    );
    if (!containingClass) continue;
    const fieldsByLowerName =
      fieldsByClassAndLowerName.get(containingClass.id) ?? new Map();
    const fields = fieldsByLowerName.get(field.name.toLowerCase()) ?? [];
    fields.push(field);
    fieldsByLowerName.set(field.name.toLowerCase(), fields);
    fieldsByClassAndLowerName.set(containingClass.id, fieldsByLowerName);
  }

  for (const symbol of allSymbols) {
    findContaining(
      symbol,
      (candidate) =>
        isMethodSymbol(candidate) || isConstructorSymbol(candidate),
      containingMethodBySymbolId,
    );
    findContaining(symbol, isClassOrInterfaceSymbol, containingClassBySymbolId);
  }

  return {
    symbolById,
    variables,
    symbolsByLowerName,
    fieldsByClassAndLowerName,
    containingMethodBySymbolId,
    containingClassBySymbolId,
  };
}

/**
 * Find a symbol (variable or field) with the same name in outer scopes (WARNING case)
 * This checks for shadowing across different scopes (inner scope shadowing outer scope).
 * Same-scope duplicates are handled by DuplicateSymbolValidator and should be skipped here.
 */
function findShadowedSymbol(
  variable: ApexSymbol,
  currentParent: ApexSymbol,
  lookup: ShadowingLookup,
): ApexSymbol | null {
  const variableName = variable.name.toLowerCase();

  const containingMethod =
    lookup.containingMethodBySymbolId.get(variable.id) ?? null;
  const containingClass =
    lookup.containingClassBySymbolId.get(variable.id) ?? null;

  // First check for class fields (local variable shadowing class field)
  if (containingClass) {
    const shadowedField = lookup.fieldsByClassAndLowerName
      .get(containingClass.id)
      ?.get(variableName)?.[0];

    if (shadowedField) {
      return shadowedField;
    }
  }

  // Walk up the parent chain looking for variables in outer scopes
  // Start from the parent and walk up, but skip same-scope symbols
  let current: ApexSymbol | null = currentParent;

  while (current) {
    // Check for variables/parameters in outer scopes (different method or outer block)
    const varsInOuterScope = (
      lookup.symbolsByLowerName.get(variableName) ?? []
    ).filter((s) => {
      if (
        s.id === variable.id || // Don't match self
        (s.kind !== SymbolKind.Parameter && s.kind !== SymbolKind.Variable) ||
        s.name.toLowerCase() !== variableName
      ) {
        return false;
      }

      // Skip if symbol is in the same method scope (handled by DuplicateSymbolValidator)
      const symbolMethod = lookup.containingMethodBySymbolId.get(s.id) ?? null;
      if (
        symbolMethod &&
        containingMethod &&
        symbolMethod.id === containingMethod.id
      ) {
        return false; // Same method scope - handled by DuplicateSymbolValidator
      }

      // CRITICAL: Variables in different methods should NEVER shadow each other
      // They are siblings at the same level, not nested scopes
      // Only check for shadowing if:
      // 1. Both are in methods but different methods -> NOT shadowing (siblings)
      // 2. One is in a method and one is not -> check if outer scope
      // 3. Neither is in a method -> check if outer scope
      if (
        symbolMethod &&
        containingMethod &&
        symbolMethod.id !== containingMethod.id
      ) {
        // Different methods - these are siblings, not shadowing
        return false;
      }

      // Check if symbol is in current scope or a descendant of current
      return (
        s.parentId === current!.id ||
        isDescendantOf(s, current!, lookup.symbolById)
      );
    });

    if (varsInOuterScope.length > 0) {
      return varsInOuterScope[0];
    }

    // Move up to parent scope
    if (current.parentId) {
      current = lookup.symbolById.get(current.parentId) ?? null;
    } else {
      break;
    }
  }

  return null;
}

/**
 * Check if a symbol is a descendant of another symbol
 */
function isDescendantOf(
  symbol: ApexSymbol,
  ancestor: ApexSymbol,
  symbolById: ReadonlyMap<string, ApexSymbol>,
): boolean {
  let current: ApexSymbol | null = symbol;

  while (current) {
    if (current.parentId === ancestor.id) {
      return true;
    }
    if (current.parentId) {
      current = symbolById.get(current.parentId) ?? null;
    } else {
      break;
    }
  }

  return false;
}
