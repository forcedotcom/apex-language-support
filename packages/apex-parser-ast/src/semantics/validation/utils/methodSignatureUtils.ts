/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

/**
 * Shared utility functions for method signature validation.
 *
 * Architecture:
 * - Listeners (during compilation): Synchronous, TIER 1 (IMMEDIATE) checks only
 *   - Cannot call Effect-based validators directly
 *   - Use these utilities for same-file duplicate detection
 *   - Aligned with ValidationTier.IMMEDIATE (fast, same-file only)
 *
 * - Validators (during semantic validation): Effect-based, can do TIER 1 or TIER 2
 *   - Receive ValidationOptions.tier to know which phase they're in
 *   - TIER 1: Same-file checks (like listeners)
 *   - TIER 2: Cross-file checks with artifact loading
 *   - Use these utilities for consistent signature comparison
 *
 * This ensures:
 * 1. No code duplication between listener and validator
 * 2. Consistent duplicate detection logic
 * 3. Listener stays synchronous (no Effect dependencies)
 * 4. Validators can adapt behavior based on options.tier
 */

import type { MethodSymbol, ApexSymbol } from '../../../types/symbol';
import { SymbolKind } from '../../../types/symbol';
import type { TypeInfo } from '../../../types/typeInfo';
import { isMethodSymbol } from '../../../utils/symbolNarrowing';
import { ValidationTier } from '../ValidationTier';

/**
 * Check if two methods have identical signatures.
 *
 * Signatures are identical if:
 * 1. Method names are equal (case-insensitive) - Apex is case-insensitive
 * 2. Parameter counts are equal
 * 3. Parameter types are equal
 *
 * Type comparison behavior depends on the validation tier:
 * - TIER 1 (IMMEDIATE): Uses originalTypeString comparison only (exact match).
 *   If originalTypeString doesn't match exactly, it's NOT considered a duplicate
 *   (conservative approach). This is fast and avoids hardcoding namespace knowledge.
 * - TIER 2 (THOROUGH): Uses resolved type information (type.name) to determine
 *   semantic equality. This catches cases like String vs System.String but requires
 *   full type resolution.
 *
 * This function is used by validators during semantic validation.
 *
 * @param method1 - First method to compare
 * @param method2 - Second method to compare
 * @param tier - Validation tier (IMMEDIATE or THOROUGH)
 * @returns True if the methods have identical signatures
 */
export function areMethodSignaturesIdentical(
  method1: MethodSymbol | ApexSymbol,
  method2: MethodSymbol | ApexSymbol,
  tier: ValidationTier = ValidationTier.IMMEDIATE,
): boolean {
  // Ensure both are MethodSymbols
  if (!isMethodSymbol(method1) || !isMethodSymbol(method2)) {
    return false;
  }

  // 1. Compare names (case-insensitive) - Apex is case-insensitive
  if (method1.name.toLowerCase() !== method2.name.toLowerCase()) {
    return false;
  }

  // 2. Compare parameter counts
  const params1 = method1.parameters || [];
  const params2 = method2.parameters || [];
  if (params1.length !== params2.length) {
    return false;
  }

  // 3. Compare parameter types based on tier
  for (let i = 0; i < params1.length; i++) {
    let param1Type: string;
    let param2Type: string;

    if (tier === ValidationTier.THOROUGH) {
      // TIER 2: Use resolved type information (type.name) for semantic equality
      // This catches cases like String vs System.String through type resolution
      param1Type =
        params1[i].type?.name?.toLowerCase() ||
        params1[i].type?.originalTypeString?.toLowerCase() ||
        '';
      param2Type =
        params2[i].type?.name?.toLowerCase() ||
        params2[i].type?.originalTypeString?.toLowerCase() ||
        '';
    } else {
      // TIER 1: Use originalTypeString only (exact match, conservative)
      // If originalTypeString doesn't match exactly, it's NOT a duplicate
      param1Type = params1[i].type?.originalTypeString?.toLowerCase() || '';
      param2Type = params2[i].type?.originalTypeString?.toLowerCase() || '';

      // If either originalTypeString is missing, fall back to name
      // (but this should be rare - originalTypeString should always be set)
      if (!param1Type && params1[i].type?.name) {
        param1Type = params1[i].type.name.toLowerCase();
      }
      if (!param2Type && params2[i].type?.name) {
        param2Type = params2[i].type.name.toLowerCase();
      }
    }

    if (param1Type !== param2Type) {
      return false;
    }
  }

  return true;
}

/**
 * Check if a method or constructor signature matches an existing one by comparing
 * name and parameter types from string representations.
 *
 * Used by the listener during compilation when we have:
 * - Existing method/constructor symbols (with type info)
 * - Current method or constructor being parsed (with parameter type strings from context)
 *
 * @param existingMethod - Method or constructor symbol already in symbol table
 * @param methodName - Name of method/constructor being checked (case-insensitive comparison)
 * @param parameterTypeStrings - Array of parameter type strings from parser context
 * @returns True if signatures match
 */
export function doesSignatureMatch(
  existingMethod: ApexSymbol,
  methodName: string,
  parameterTypeStrings: string[],
): boolean {
  // Accept both methods and constructors (constructors are MethodSymbols with Constructor kind)
  if (
    existingMethod.kind !== SymbolKind.Method &&
    existingMethod.kind !== SymbolKind.Constructor
  ) {
    return false;
  }

  // Cast to MethodSymbol to access parameters property
  // Both methods and constructors are MethodSymbols
  const methodSymbol = existingMethod as MethodSymbol;

  // 1. Compare names (case-insensitive)
  if (methodSymbol.name.toLowerCase() !== methodName.toLowerCase()) {
    return false;
  }

  // 2. Compare parameter counts
  const existingParams = methodSymbol.parameters || [];
  if (existingParams.length !== parameterTypeStrings.length) {
    return false;
  }

  // 3. Compare parameter types (case-insensitive)
  // Listener is always TIER 1, so use originalTypeString comparison only (exact match)
  // This is conservative: if originalTypeString doesn't match exactly, it's NOT a duplicate
  for (let i = 0; i < existingParams.length; i++) {
    const existingType =
      existingParams[i].type?.originalTypeString?.toLowerCase() ||
      existingParams[i].type?.name?.toLowerCase() ||
      '';
    const currentType = parameterTypeStrings[i]?.toLowerCase() || '';

    if (existingType !== currentType) {
      return false;
    }
  }

  return true;
}

const equivalenceKey = (t: TypeInfo): string =>
  t.isArray ? 'list' : (t.name || t.originalTypeString || '').toLowerCase();

const typeArgumentsOf = (t: TypeInfo): TypeInfo[] => t.typeParameters ?? [];

const areTypeInfosEquivalent = (a?: TypeInfo, b?: TypeInfo): boolean => {
  if (!a || !b) {
    return !a && !b;
  }
  const keyA = equivalenceKey(a);
  const keyB = equivalenceKey(b);
  if (keyA !== keyB) {
    return false;
  }
  if (a.keyType || b.keyType) {
    if (!areTypeInfosEquivalent(a.keyType, b.keyType)) {
      return false;
    }
  }
  const argsA = typeArgumentsOf(a);
  const argsB = typeArgumentsOf(b);
  return (
    argsA.length === argsB.length &&
    argsA.every((arg, i) => areTypeInfosEquivalent(arg, argsB[i]))
  );
};

/**
 * Parameter-list equivalence for rename conflict checks: like THOROUGH
 * (qualifier-insensitive leaf name: String ≡ System.String) but generic-aware
 * (List<Integer> ≢ List<String>) and name-agnostic. Arrays normalize to List
 * (Apex `T[]` IS `List<T>`). Over-matches distinct same-leaf qualified types
 * (A.Inner vs B.Inner) — acceptable for a conflict check (fails toward decline).
 *
 * Reads only parse-time `TypeInfo`; no cross-file resolution.
 */
export function haveEquivalentParameterTypes(
  method1: ApexSymbol,
  method2: ApexSymbol,
): boolean {
  const isCallable = (s: ApexSymbol): boolean =>
    s.kind === SymbolKind.Method || s.kind === SymbolKind.Constructor;
  if (!isCallable(method1) || !isCallable(method2)) {
    return false;
  }
  const params1 = (method1 as MethodSymbol).parameters ?? [];
  const params2 = (method2 as MethodSymbol).parameters ?? [];
  if (params1.length !== params2.length) {
    return false;
  }
  return params1.every((p, i) =>
    areTypeInfosEquivalent(p.type, params2[i].type),
  );
}

type OverrideComparison = 'same' | 'different' | 'uncertain';

const IMPLICIT_QUALIFIERS = new Set(['', 'system', 'schema']);

/**
 * Parse-time qualifier of a type (`System` in `System.Integer`, `Outer` in
 * `Outer.Inner`), lowercased; implicit namespaces collapse to ''.
 */
const qualifierOf = (t: TypeInfo): string => {
  const ns = t.namespace as unknown;
  const raw =
    typeof ns === 'string'
      ? ns
      : ((ns as { name?: string } | undefined | null)?.name ?? '');
  const lower = raw.toLowerCase();
  return IMPLICIT_QUALIFIERS.has(lower) ? '' : lower;
};

const combine = (
  a: OverrideComparison,
  b: OverrideComparison,
): OverrideComparison =>
  a === 'different' || b === 'different'
    ? 'different'
    : a === 'uncertain' || b === 'uncertain'
      ? 'uncertain'
      : 'same';

const compareTypeInfos = (a?: TypeInfo, b?: TypeInfo): OverrideComparison => {
  if (!a || !b) return !a && !b ? 'same' : 'different';
  if (equivalenceKey(a) !== equivalenceKey(b)) return 'different';
  let result: OverrideComparison =
    qualifierOf(a) === qualifierOf(b) ? 'same' : 'uncertain';
  if (a.keyType || b.keyType) {
    result = combine(result, compareTypeInfos(a.keyType, b.keyType));
  }
  const argsA = typeArgumentsOf(a);
  const argsB = typeArgumentsOf(b);
  if (argsA.length !== argsB.length) return 'different';
  argsA.forEach((arg, i) => {
    result = combine(result, compareTypeInfos(arg, argsB[i]));
  });
  return result;
};

/**
 * Override-site parameter comparison for rename family discovery. Unlike
 * {@link haveEquivalentParameterTypes}, which over-matches same-leaf qualified
 * types because a conflict check fails toward decline, an override site that
 * is wrongly MATCHED gets renamed and one wrongly missed is silently left
 * behind, so qualifier differences are reported as `'uncertain'`:
 *
 * - `'same'`: equal leaf types (arrays as `List`) with equal or implicit
 *   (`''`, `System`, `Schema`) qualifiers throughout.
 * - `'different'`: a differing leaf type, generic argument, or arity.
 * - `'uncertain'`: same leaf types but differing explicit qualifiers
 *   (`Outer.Inner` vs `Inner`, `A.Inner` vs `B.Inner`); the caller must decline.
 *
 * Reads only parse-time `TypeInfo`; no cross-file resolution.
 */
export function compareOverrideParameterTypes(
  method1: ApexSymbol,
  method2: ApexSymbol,
): OverrideComparison {
  const isCallable = (s: ApexSymbol): boolean =>
    s.kind === SymbolKind.Method || s.kind === SymbolKind.Constructor;
  if (!isCallable(method1) || !isCallable(method2)) return 'different';
  const params1 = (method1 as MethodSymbol).parameters ?? [];
  const params2 = (method2 as MethodSymbol).parameters ?? [];
  if (params1.length !== params2.length) return 'different';
  return params1.reduce<OverrideComparison>(
    (acc, p, i) => combine(acc, compareTypeInfos(p.type, params2[i].type)),
    'same',
  );
}
