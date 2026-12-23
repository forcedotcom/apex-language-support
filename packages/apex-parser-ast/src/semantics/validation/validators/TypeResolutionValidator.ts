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
} from '../../../types/symbol';
import {
  inTypeSymbolGroup,
  isInterfaceSymbol,
  isReferenceableApexType,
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
import {
  ArtifactLoadingHelper,
  ISymbolManager,
} from '../ArtifactLoadingHelper';
import { extractBaseTypeName } from '../utils/typeUtils';

/**
 * Validates type resolution for:
 * - INVALID_UNRESOLVED_TYPE: Type reference cannot be resolved
 * - INVALID_CLASS: Type resolves to something that is not a class (e.g., interface where class required)
 *
 * This validator checks TYPE_DECLARATION, PARAMETER_TYPE, RETURN_TYPE, CONSTRUCTOR_CALL,
 * CAST_TYPE_REFERENCE, INSTANCEOF_TYPE_REFERENCE, and GENERIC_PARAMETER_TYPE contexts.
 *
 * TIER 1: Same-file resolution only.
 * TIER 2: Cross-file resolution via ISymbolManager.
 */
export const TypeResolutionValidator: Validator = {
  id: 'type-resolution',
  name: 'Type Resolution Validator',
  tier: ValidationTier.THOROUGH,
  priority: 5, // Run before TypeVisibilityValidator
  prerequisites: {
    requiredDetailLevel: 'full',
    requiresReferences: true,
    requiresCrossFileResolution: true,
  },

  validate: (
    symbolTable: SymbolTable,
    options: ValidationOptions,
  ): Effect.Effect<
    ValidationResult,
    ValidationError,
    ISymbolManager | ArtifactLoadingHelper
  > =>
    Effect.gen(function* () {
      const errors: ValidationErrorInfo[] = [];
      const warnings: ValidationWarningInfo[] = [];

      const symbolManager = yield* ISymbolManager;
      const allReferences = symbolTable.getAllReferences();
      const allSymbols = symbolTable.getAllSymbols();
      const sameFileTypesByBaseName = new Map<string, TypeSymbol[]>();
      for (const symbol of allSymbols) {
        if (!inTypeSymbolGroup(symbol)) continue;
        const types =
          sameFileTypesByBaseName.get(symbol.name.toLowerCase()) ?? [];
        types.push(symbol);
        sameFileTypesByBaseName.set(symbol.name.toLowerCase(), types);
      }
      const resolvedTypesByName = new Map<string, TypeSymbol | null>();

      const resolveType = (typeName: string) =>
        Effect.gen(function* () {
          const cacheKey = typeName.toLowerCase();
          const cached = resolvedTypesByName.get(cacheKey);
          if (cached !== undefined) return cached;

          const sameFileCandidates =
            sameFileTypesByBaseName.get(extractBaseTypeName(typeName)) ?? [];
          const sameFileType =
            sameFileCandidates.find(isReferenceableApexType) ??
            sameFileCandidates[0] ??
            null;
          if (sameFileType || options.tier !== ValidationTier.THOROUGH) {
            resolvedTypesByName.set(cacheKey, sameFileType);
            return sameFileType;
          }

          const symbols = yield* Effect.promise(() =>
            symbolManager.findSymbolByName(typeName),
          );
          const typeCandidates = symbols.filter(
            (symbol: ApexSymbol): symbol is TypeSymbol =>
              inTypeSymbolGroup(symbol),
          );
          const found =
            typeCandidates.find(isReferenceableApexType) ??
            typeCandidates[0] ??
            null;
          if (found) {
            resolvedTypesByName.set(cacheKey, found);
            return found;
          }

          const fqnSymbol = yield* Effect.promise(() =>
            symbolManager.findSymbolByFQN(typeName),
          );
          const resolved =
            fqnSymbol && inTypeSymbolGroup(fqnSymbol) ? fqnSymbol : null;
          resolvedTypesByName.set(cacheKey, resolved);
          return resolved;
        });

      const typeRefContexts = [
        ReferenceContext.TYPE_DECLARATION,
        ReferenceContext.PARAMETER_TYPE,
        ReferenceContext.RETURN_TYPE,
        ReferenceContext.CONSTRUCTOR_CALL,
        ReferenceContext.CAST_TYPE_REFERENCE,
        ReferenceContext.INSTANCEOF_TYPE_REFERENCE,
        ReferenceContext.GENERIC_PARAMETER_TYPE,
      ];

      const typeRefs = allReferences.filter((ref) =>
        typeRefContexts.includes(ref.context),
      );

      // Class-required contexts: extends, implements, constructor call
      const classRequiredContexts = new Set([
        ReferenceContext.CONSTRUCTOR_CALL,
        // TYPE_DECLARATION for variable types can be interface too; PARAMETER_TYPE/RETURN_TYPE can be interface
        // INVALID_CLASS typically applies to extends (super class) - that's in ClassHierarchyValidator
        // For CONSTRUCTOR_CALL we need a class
      ]);

      // First pass: collect all type names that need resolution
      const unresolvedTypeNames: string[] = [];
      let firstPassResolutionMs = 0;
      for (const ref of typeRefs) {
        const typeName = ref.name;
        const resolutionStart = performance.now();
        const resolved = yield* resolveType(typeName);
        firstPassResolutionMs += performance.now() - resolutionStart;
        if (!resolved) unresolvedTypeNames.push(typeName);
      }

      // Attempt artifact loading for unresolved types before generating errors
      // Track types where loading was attempted but artifacts weren't available
      const attemptedButUnavailable = new Set<string>();
      if (unresolvedTypeNames.length > 0 && options.allowArtifactLoading) {
        const helper = yield* ArtifactLoadingHelper;
        const loadResult = yield* helper.loadMissingArtifacts(
          unresolvedTypeNames,
          options,
        );
        // Types that failed or were skipped (maxArtifacts limit) cannot be confirmed
        // as non-existent without org access. Suppress errors for both to avoid
        // false positives — the client should be asked first; if it can't provide
        // the type, we accept the uncertainty rather than report a bogus error.
        for (const typeName of [...loadResult.failed, ...loadResult.skipped]) {
          attemptedButUnavailable.add(typeName.toLowerCase());
        }
        // Artifact loading may have made formerly unresolved names available.
        // Re-resolve the parser references against the refreshed manager state.
        resolvedTypesByName.clear();
      }

      // Second pass: validate with potentially newly loaded types
      let secondPassResolutionMs = 0;
      for (const ref of typeRefs) {
        const typeName = ref.name;
        const baseName = extractBaseTypeName(typeName);
        let typeSymbol: TypeSymbol | null = null;

        const resolutionStart = performance.now();
        typeSymbol = yield* resolveType(typeName);
        secondPassResolutionMs += performance.now() - resolutionStart;

        if (!typeSymbol) {
          // If artifact loading was attempted for this type but it couldn't be
          // fetched (e.g. org not connected), suppress the error. We cannot
          // confirm the type doesn't exist without org access — showing a false
          // positive violates the "no false positives" tenant.
          if (attemptedButUnavailable.has(baseName)) {
            continue;
          }
          errors.push({
            message: localizeTyped(
              ErrorCodes.INVALID_UNRESOLVED_TYPE,
              typeName,
            ),
            location: ref.location,
            code: ErrorCodes.INVALID_UNRESOLVED_TYPE,
          });
          continue;
        }

        // `typeRef` accepts an identifier syntactically, but only parser-resolved
        // Apex types may satisfy it. A trigger has its own triggerUnit declaration
        // and is never a valid variable, parameter, return, cast, generic, or
        // constructor type.
        if (!isReferenceableApexType(typeSymbol)) {
          errors.push({
            message: localizeTyped(ErrorCodes.INVALID_CLASS, typeName),
            location: ref.location,
            code: ErrorCodes.INVALID_CLASS,
          });
          continue;
        }

        // INVALID_CLASS: When class is required but type is interface or enum
        if (classRequiredContexts.has(ref.context)) {
          if (isInterfaceSymbol(typeSymbol)) {
            errors.push({
              message: localizeTyped(ErrorCodes.INVALID_CLASS, typeName),
              location: ref.location,
              code: ErrorCodes.INVALID_CLASS,
            });
          }
          // Enum and Class are both constructable in certain contexts
          // Abstract class is handled by MethodCallValidator (INVALID_NEW_ABSTRACT)
        }
      }

      yield* Effect.annotateCurrentSpan({
        'diagnostic.type_resolution.reference_count': typeRefs.length,
        'diagnostic.type_resolution.unresolved_count':
          unresolvedTypeNames.length,
        'diagnostic.type_resolution.first_pass_ms': Math.round(
          firstPassResolutionMs,
        ),
        'diagnostic.type_resolution.second_pass_ms': Math.round(
          secondPassResolutionMs,
        ),
      });

      return {
        isValid: errors.length === 0,
        errors,
        warnings,
      };
    }),
};
