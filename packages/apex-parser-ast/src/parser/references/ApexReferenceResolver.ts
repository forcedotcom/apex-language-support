/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { getLogger } from '@salesforce/apex-lsp-shared';
import {
  SymbolTable,
  ApexSymbol,
  SymbolKind,
  ScopeSymbol,
  VariableSymbol,
} from '../../types/symbol';
import {
  SymbolReference,
  ReferenceContext,
  isExplicitTypeReferenceContext,
} from '../../types/symbolReference';
import {
  isChainedSymbolReference,
  isBlockSymbol,
} from '../../utils/symbolNarrowing';
import { isStandardLibraryTypeInfo } from '../../types/typeInfo';

interface SameFileSymbolIndex {
  readonly symbolsById: Map<string, ApexSymbol>;
  readonly symbolsByName: Map<string, ApexSymbol[]>;
  readonly symbolsByExactName: Map<string, ApexSymbol[]>;
  readonly symbolsByParentId: Map<string | null, ApexSymbol[]>;
  readonly symbolsByDeclarationLine: Map<number, ApexSymbol[]>;
  readonly scopesByLine: Map<number, ScopeSymbol[]>;
  readonly referencesByLine: Map<number, SymbolReference[]>;
}

const symbolNameKey = (name: string): string => name.toLowerCase();

const isValueSymbol = (symbol: ApexSymbol): boolean =>
  symbol.kind === SymbolKind.Variable ||
  symbol.kind === SymbolKind.Parameter ||
  symbol.kind === SymbolKind.Field ||
  symbol.kind === SymbolKind.Property;

/**
 * Service that resolves symbol references to their definitions.
 * Works with any SymbolTable, regardless of how symbols were collected.
 * Can be used by layered listeners or the full symbol collector.
 */
export class ApexReferenceResolver {
  private readonly logger = getLogger();

  /**
   * Resolve all same-file references in a SymbolTable
   * @param symbolTable The symbol table containing references to resolve
   * @param fileUri Optional file URI for filtering (if not provided, uses symbolTable's fileUri)
   * @returns Resolution result with counts
   */
  resolveSameFileReferences(
    symbolTable: SymbolTable,
    fileUri?: string,
  ): {
    resolvedCount: number;
    correctedCount: number;
  } {
    const typeReferences = symbolTable.getAllReferences();
    const index = this.buildSameFileSymbolIndex(symbolTable, typeReferences);
    let correctedCount = 0;
    let resolvedCount = 0;

    // Step 1: Correct reference contexts (VARIABLE_USAGE -> CLASS_REFERENCE, etc.)
    for (const ref of typeReferences) {
      if (ref.context !== ReferenceContext.VARIABLE_USAGE) {
        continue;
      }

      const shouldBeClassRef = this.shouldBeClassReference(ref, index);
      if (shouldBeClassRef) {
        this.logger.debug(
          () =>
            `[ApexReferenceResolver] Upgrading VARIABLE_USAGE "${ref.name}" ` +
            'to CLASS_REFERENCE',
        );
        ref.context = ReferenceContext.CLASS_REFERENCE;
        correctedCount++;
      }
    }

    // Step 2: Resolve all same-file references to their symbol definitions
    for (const ref of typeReferences) {
      // Skip if already resolved
      if (ref.resolvedSymbolId) {
        continue;
      }

      // Get scope hierarchy for this reference's position
      const position = {
        line: ref.location.identifierRange.startLine,
        character: ref.location.identifierRange.startColumn,
      };
      const scopeHierarchy = this.getScopeHierarchy(position, index);
      const containingScope =
        scopeHierarchy.length > 0
          ? scopeHierarchy[scopeHierarchy.length - 1]
          : null;

      // Resolve based on context
      const resolvedSymbol = this.resolveSameFileReference(
        ref,
        containingScope,
        scopeHierarchy,
        index,
      );

      // For chained references with variable method calls (e.g., "base64Data.toString()"),
      // only set resolvedSymbolId on the chained reference if we resolved the full chain
      if (resolvedSymbol) {
        const isVariableMethodCall =
          isChainedSymbolReference(ref) &&
          ref.chainNodes &&
          ref.chainNodes.length >= 2 &&
          resolvedSymbol.kind === SymbolKind.Variable;

        if (!isVariableMethodCall) {
          ref.resolvedSymbolId = resolvedSymbol.id;
          resolvedCount++;
        }
      }

      // If this is a TYPE_DECLARATION reference that was resolved, update variable/field/property/parameter
      // symbols that use this type to set their type.resolvedSymbol
      if (
        ref.context === ReferenceContext.TYPE_DECLARATION &&
        resolvedSymbol &&
        (resolvedSymbol.kind === SymbolKind.Class ||
          resolvedSymbol.kind === SymbolKind.Interface ||
          resolvedSymbol.kind === SymbolKind.Enum)
      ) {
        this.updateTypeResolvedSymbolForDeclarations(
          ref,
          resolvedSymbol,
          scopeHierarchy,
          index,
          fileUri || symbolTable.getFileUri(),
        );
      }

      // For chained references, ensure chain nodes are also resolved
      if (isChainedSymbolReference(ref) && ref.chainNodes) {
        for (const chainNode of ref.chainNodes) {
          // Qualified member hops cannot bind through lexical scope. Their
          // owner is the preceding receiver, resolved by the chain resolver.
          if (
            chainNode !== ref.chainNodes[0] &&
            (chainNode.context === ReferenceContext.FIELD_ACCESS ||
              chainNode.context === ReferenceContext.CHAIN_STEP)
          ) {
            continue;
          }
          if (!chainNode.resolvedSymbolId) {
            const nodePosition = {
              line: chainNode.location.identifierRange.startLine,
              character: chainNode.location.identifierRange.startColumn,
            };
            const nodeScopeHierarchy = this.getScopeHierarchy(
              nodePosition,
              index,
            );
            const nodeContainingScope =
              nodeScopeHierarchy.length > 0
                ? nodeScopeHierarchy[nodeScopeHierarchy.length - 1]
                : null;

            const nodeResolvedSymbol = this.resolveSameFileReference(
              chainNode,
              nodeContainingScope,
              nodeScopeHierarchy,
              index,
            );

            if (nodeResolvedSymbol) {
              chainNode.resolvedSymbolId = nodeResolvedSymbol.id;
            }
          }
        }
      }
    }

    if (correctedCount > 0) {
      this.logger.debug(
        () =>
          `[ApexReferenceResolver] Corrected ${correctedCount} reference ` +
          'context(s)',
      );
    }

    if (resolvedCount > 0) {
      this.logger.debug(
        () =>
          `[ApexReferenceResolver] Resolved ${resolvedCount} same-file ` +
          'reference(s) to their symbol definitions',
      );
    }

    return { resolvedCount, correctedCount };
  }

  /**
   * Determine if a VARIABLE_USAGE reference should be CLASS_REFERENCE
   * Uses the symbol table's own symbols to check if the name is a class
   */
  private shouldBeClassReference(
    ref: SymbolReference,
    index: SameFileSymbolIndex,
  ): boolean {
    // Chain syntax is not class evidence when the identifier has a lexical
    // value binding. Do not descend into unrelated child/sibling scopes.
    const binding = this.resolveVariableAtPosition(
      ref.name,
      ref.location.identifierRange.startLine,
      ref.location.identifierRange.startColumn,
      index,
    );
    if (binding) {
      return false;
    }

    // Check if this is a qualifier in a qualified call or base expression in a chain
    const isQualifierOrBase =
      this.isQualifierInQualifiedCall(ref, index) ||
      this.isBaseExpressionInChain(ref, index);

    if (isQualifierOrBase) {
      return true;
    }

    // Check if this name resolves to a class in the current symbol table
    const classCandidates = (
      index.symbolsByExactName.get(ref.name) ?? []
    ).filter(
      (symbol) =>
        symbol.kind === SymbolKind.Class ||
        symbol.kind === SymbolKind.Interface,
    );

    return classCandidates.length > 0;
  }

  /**
   * Check if a reference is a qualifier in a qualified method call
   */
  private isQualifierInQualifiedCall(
    ref: SymbolReference,
    index: SameFileSymbolIndex,
  ): boolean {
    const sameLineRefs =
      index.referencesByLine.get(ref.location.identifierRange.startLine) ?? [];

    for (const otherRef of sameLineRefs) {
      if (
        otherRef.context === ReferenceContext.METHOD_CALL &&
        otherRef.location.identifierRange.startColumn >
          ref.location.identifierRange.endColumn
      ) {
        if (isChainedSymbolReference(otherRef)) {
          const chainNodes = otherRef.chainNodes;
          if (
            chainNodes &&
            chainNodes.length >= 2 &&
            chainNodes[0].name === ref.name
          ) {
            return true;
          }
        }
      }
    }

    return false;
  }

  /**
   * Check if a reference is the base expression in a chained expression
   */
  private isBaseExpressionInChain(
    ref: SymbolReference,
    index: SameFileSymbolIndex,
  ): boolean {
    const sameLineRefs =
      index.referencesByLine.get(ref.location.identifierRange.startLine) ?? [];

    for (const otherRef of sameLineRefs) {
      if (isChainedSymbolReference(otherRef)) {
        const chainNodes = otherRef.chainNodes;
        if (chainNodes && chainNodes.length > 0) {
          const firstNode = chainNodes[0];
          const refRange = ref.location.identifierRange;
          const nodeRange = firstNode.location.identifierRange;
          if (
            firstNode.name === ref.name &&
            nodeRange.startLine === refRange.startLine &&
            nodeRange.startColumn === refRange.startColumn &&
            nodeRange.endColumn === refRange.endColumn
          ) {
            return true;
          }
        }
      }
    }

    return false;
  }

  /**
   * Resolve a same-file symbol reference to its definition
   */
  private resolveSameFileReference(
    ref: SymbolReference,
    containingScope: ScopeSymbol | null,
    scopeHierarchy: ScopeSymbol[],
    index: SameFileSymbolIndex,
  ): ApexSymbol | null {
    // Check for chained references first (before switch statement)
    // Chained references can have any context (METHOD_CALL, FIELD_ACCESS, etc.)
    // based on the final node, so we need to check before the switch
    if (isChainedSymbolReference(ref)) {
      return this.resolveChainedReference(
        ref,
        containingScope,
        scopeHierarchy,
        index,
      );
    }

    switch (ref.context) {
      case ReferenceContext.VARIABLE_USAGE:
        return this.resolveVariableUsage(
          ref,
          containingScope,
          scopeHierarchy,
          index,
        );

      case ReferenceContext.METHOD_CALL:
        return this.resolveMethodCall(ref, containingScope, index);

      case ReferenceContext.FIELD_ACCESS:
        return this.resolveFieldAccess(ref, containingScope, index);

      case ReferenceContext.CONSTRUCTOR_CALL:
        return this.resolveConstructorCall(ref, index);

      case ReferenceContext.CLASS_REFERENCE:
      case ReferenceContext.TYPE_DECLARATION:
      case ReferenceContext.PARAMETER_TYPE:
      case ReferenceContext.RETURN_TYPE:
      case ReferenceContext.GENERIC_PARAMETER_TYPE:
      case ReferenceContext.CAST_TYPE_REFERENCE:
      case ReferenceContext.INSTANCEOF_TYPE_REFERENCE:
      case ReferenceContext.INHERITANCE:
      case ReferenceContext.INTERFACE_IMPLEMENTATION:
      case ReferenceContext.SOQL_FROM_TYPE:
        return this.resolveTypeReference(ref, index);

      case ReferenceContext.TRIGGER_TARGET_SOBJECT:
        return (
          (index.symbolsByExactName.get(ref.name) ?? []).find(
            (symbol) => symbol.kind === SymbolKind.SObject,
          ) ?? null
        );

      case ReferenceContext.VARIABLE_DECLARATION:
      case ReferenceContext.PROPERTY_REFERENCE:
        return this.resolveDeclarationReference(
          ref,
          containingScope,
          scopeHierarchy,
          index,
        );

      default:
        if (isExplicitTypeReferenceContext(ref.context)) {
          return null;
        }
        return this.lookup(ref.name, containingScope, index);
    }
  }

  /**
   * Resolve a VARIABLE_USAGE reference using scope-based lookup
   */
  private resolveVariableUsage(
    ref: SymbolReference,
    containingScope: ScopeSymbol | null,
    scopeHierarchy: ScopeSymbol[],
    index: SameFileSymbolIndex,
  ): ApexSymbol | null {
    const innermostToOutermost = [...scopeHierarchy].reverse();

    for (const scope of innermostToOutermost) {
      const symbolsInScope = (
        index.symbolsByParentId.get(scope.id) ?? []
      ).filter(
        (s) =>
          s.name?.toLowerCase() === ref.name.toLowerCase() &&
          (s.kind === SymbolKind.Variable ||
            s.kind === SymbolKind.Parameter ||
            s.kind === SymbolKind.Field),
      );

      if (symbolsInScope.length > 0) {
        const prioritized = symbolsInScope.sort((a, b) => {
          const aIsVar =
            a.kind === SymbolKind.Variable || a.kind === SymbolKind.Parameter;
          const bIsVar =
            b.kind === SymbolKind.Variable || b.kind === SymbolKind.Parameter;
          if (aIsVar && !bIsVar) return -1;
          if (!aIsVar && bIsVar) return 1;
          return 0;
        });
        return prioritized[0];
      }
    }

    return (
      (index.symbolsByName.get(symbolNameKey(ref.name)) ?? []).find(
        (symbol) =>
          symbol.kind === SymbolKind.Field ||
          symbol.kind === SymbolKind.Property,
      ) || null
    );
  }

  /**
   * Resolve a METHOD_CALL reference
   */
  private resolveMethodCall(
    ref: SymbolReference,
    containingScope: ScopeSymbol | null,
    index: SameFileSymbolIndex,
  ): ApexSymbol | null {
    let currentScope = containingScope;
    while (currentScope) {
      if (currentScope.scopeType === 'class') {
        const methods = (
          index.symbolsByParentId.get(currentScope.id) ?? []
        ).filter(
          (s) =>
            s.name === ref.name &&
            (s.kind === SymbolKind.Method || s.kind === SymbolKind.Constructor),
        );
        if (methods.length > 0) {
          return (
            methods.find((m) => m.kind === SymbolKind.Method) || methods[0]
          );
        }
      }

      if (currentScope.parentId) {
        const parent = index.symbolsById.get(currentScope.parentId);
        currentScope = parent && isBlockSymbol(parent) ? parent : null;
      } else {
        currentScope = null;
      }
    }

    const allMethods = (index.symbolsByExactName.get(ref.name) ?? []).filter(
      (s) => s.kind === SymbolKind.Method || s.kind === SymbolKind.Constructor,
    );
    return allMethods.length > 0 ? allMethods[0] : null;
  }

  /**
   * Resolve a FIELD_ACCESS reference
   */
  private resolveFieldAccess(
    ref: SymbolReference,
    containingScope: ScopeSymbol | null,
    index: SameFileSymbolIndex,
  ): ApexSymbol | null {
    let currentScope = containingScope;
    while (currentScope) {
      if (currentScope.scopeType === 'class') {
        const fields = (
          index.symbolsByParentId.get(currentScope.id) ?? []
        ).filter(
          (s) =>
            s.name === ref.name &&
            (s.kind === SymbolKind.Field || s.kind === SymbolKind.Property),
        );
        if (fields.length > 0) {
          return fields[0];
        }
      }

      if (currentScope.parentId) {
        const parent = index.symbolsById.get(currentScope.parentId);
        currentScope = parent && isBlockSymbol(parent) ? parent : null;
      } else {
        currentScope = null;
      }
    }

    return null;
  }

  /**
   * Resolve a CONSTRUCTOR_CALL reference
   */
  private resolveConstructorCall(
    ref: SymbolReference,
    index: SameFileSymbolIndex,
  ): ApexSymbol | null {
    const classSymbol = (index.symbolsByExactName.get(ref.name) ?? []).find(
      (s) =>
        s.kind === SymbolKind.Class ||
        s.kind === SymbolKind.Interface ||
        s.kind === SymbolKind.Enum,
    );

    if (!classSymbol) {
      return null;
    }

    const constructor = (
      index.symbolsByParentId.get(classSymbol.id) ?? []
    ).find((s) => s.name === ref.name && s.kind === SymbolKind.Constructor);

    return constructor || null;
  }

  /**
   * Resolve a type reference (CLASS_REFERENCE, TYPE_DECLARATION, etc.)
   */
  private resolveTypeReference(
    ref: SymbolReference,
    index: SameFileSymbolIndex,
  ): ApexSymbol | null {
    return (
      (index.symbolsByExactName.get(ref.name) ?? []).find(
        (s) =>
          s.kind === SymbolKind.Class ||
          s.kind === SymbolKind.Interface ||
          s.kind === SymbolKind.Enum ||
          s.kind === SymbolKind.SObject,
      ) || null
    );
  }

  /**
   * Resolve a declaration reference (VARIABLE_DECLARATION, PROPERTY_REFERENCE)
   */
  private resolveDeclarationReference(
    ref: SymbolReference,
    containingScope: ScopeSymbol | null,
    _scopeHierarchy: ScopeSymbol[],
    index: SameFileSymbolIndex,
  ): ApexSymbol | null {
    if (ref.context === ReferenceContext.VARIABLE_DECLARATION) {
      const variables = (
        index.symbolsByParentId.get(containingScope?.id ?? null) ?? []
      ).filter(
        (s) =>
          s.name?.toLowerCase() === ref.name.toLowerCase() &&
          (s.kind === SymbolKind.Variable ||
            s.kind === SymbolKind.Parameter ||
            s.kind === SymbolKind.Field),
      );
      return variables.length > 0 ? variables[0] : null;
    }

    if (ref.context === ReferenceContext.PROPERTY_REFERENCE) {
      const properties = (
        index.symbolsByParentId.get(containingScope?.id ?? null) ?? []
      ).filter((s) => s.name === ref.name && s.kind === SymbolKind.Property);
      return properties.length > 0 ? properties[0] : null;
    }

    return null;
  }

  /**
   * Resolve a chained reference (with chainNodes property)
   */
  private resolveChainedReference(
    ref: SymbolReference,
    containingScope: ScopeSymbol | null,
    _scopeHierarchy: ScopeSymbol[],
    index: SameFileSymbolIndex,
  ): ApexSymbol | null {
    if (!isChainedSymbolReference(ref) || !ref.chainNodes) {
      return null;
    }

    if (ref.chainNodes.length >= 2) {
      const firstNode = ref.chainNodes[0];
      const lastNode = ref.chainNodes[ref.chainNodes.length - 1];

      const requiresType = isExplicitTypeReferenceContext(lastNode.context);

      // Expression chains may begin with a scoped value. Type chains may not.
      const nodePosition = {
        line: firstNode.location.identifierRange.startLine,
        character: firstNode.location.identifierRange.startColumn,
      };
      const nodeScopeHierarchy = this.getScopeHierarchy(nodePosition, index);
      const nodeContainingScope =
        nodeScopeHierarchy.length > 0
          ? nodeScopeHierarchy[nodeScopeHierarchy.length - 1]
          : null;

      let firstNodeSymbol = requiresType
        ? null
        : this.lookup(firstNode.name, nodeContainingScope, index);
      if (
        firstNodeSymbol &&
        (firstNodeSymbol.kind === SymbolKind.Variable ||
          firstNodeSymbol.kind === SymbolKind.Parameter ||
          firstNodeSymbol.kind === SymbolKind.Field ||
          firstNodeSymbol.kind === SymbolKind.Property)
      ) {
        firstNode.resolvedSymbolId = firstNodeSymbol.id;

        const variableType =
          firstNodeSymbol.kind === SymbolKind.Variable ||
          firstNodeSymbol.kind === SymbolKind.Parameter
            ? (firstNodeSymbol as VariableSymbol).type
            : (firstNodeSymbol as any).type;

        if (
          variableType &&
          lastNode.context === ReferenceContext.METHOD_CALL &&
          !isStandardLibraryTypeInfo(variableType)
        ) {
          const typeName = variableType.name;
          const typeSymbol = (
            index.symbolsByExactName.get(typeName) ?? []
          ).find(
            (s) =>
              s.kind === SymbolKind.Class || s.kind === SymbolKind.Interface,
          );

          if (typeSymbol) {
            const typeClassBlock = (
              index.symbolsByParentId.get(typeSymbol.id) ?? []
            ).find((s) => isBlockSymbol(s) && s.scopeType === 'class') as
              ScopeSymbol | undefined;

            if (typeClassBlock) {
              const methodSymbol = (
                index.symbolsByParentId.get(typeClassBlock.id) ?? []
              ).find(
                (s) => s.kind === SymbolKind.Method && s.name === lastNode.name,
              );
              if (methodSymbol) {
                lastNode.resolvedSymbolId = methodSymbol.id;
                return methodSymbol;
              }
            }
          }
        }

        return firstNodeSymbol;
      }

      // If not a variable, try to resolve as a class/type
      // For chained references, try to resolve the full type name first
      // (e.g., "System.Url" for constructor calls or type references)
      let qualifierSymbol: ApexSymbol | null = null;

      // For constructor calls and type references, try resolving the full name
      if (
        lastNode.context === ReferenceContext.CLASS_REFERENCE ||
        isExplicitTypeReferenceContext(lastNode.context)
      ) {
        // Try to resolve the full qualified type name (e.g., "System.Url")
        const fullTypeName = ref.name; // Should contain the full name like "System.Url"
        qualifierSymbol = this.resolveTypeReference(
          { ...firstNode, name: fullTypeName } as SymbolReference,
          index,
        );
      }

      // If full name resolution failed, try resolving just the first node
      if (!qualifierSymbol) {
        qualifierSymbol = this.resolveTypeReference(firstNode, index);
      }

      if (!qualifierSymbol) {
        return null;
      }

      firstNode.resolvedSymbolId = qualifierSymbol.id;

      // Only a direct member belongs to the first type. Multi-hop chains must
      // resolve each receiver before binding the terminal member at runtime.
      if (ref.chainNodes.length > 2) {
        return null;
      }

      const classBlock = (
        index.symbolsByParentId.get(qualifierSymbol.id) ?? []
      ).find((s) => isBlockSymbol(s) && s.scopeType === 'class') as
        ScopeSymbol | undefined;

      if (!classBlock) {
        return null;
      }

      if (lastNode.context === ReferenceContext.METHOD_CALL) {
        const methodSymbol = (
          index.symbolsByParentId.get(classBlock.id) ?? []
        ).find((s) => s.kind === SymbolKind.Method && s.name === lastNode.name);
        if (methodSymbol) {
          lastNode.resolvedSymbolId = methodSymbol.id;
          return methodSymbol;
        }
      } else if (lastNode.context === ReferenceContext.FIELD_ACCESS) {
        const fieldSymbol = (
          index.symbolsByParentId.get(classBlock.id) ?? []
        ).find(
          (s) =>
            (s.kind === SymbolKind.Field || s.kind === SymbolKind.Property) &&
            s.name === lastNode.name,
        );
        if (fieldSymbol) {
          lastNode.resolvedSymbolId = fieldSymbol.id;
          return fieldSymbol;
        }
      } else if (lastNode.context === ReferenceContext.CONSTRUCTOR_CALL) {
        // For chained constructor calls like "new System.Url()"
        // The last node is the constructor call, resolve to the constructor symbol
        const constructorSymbol = (
          index.symbolsByParentId.get(qualifierSymbol.id) ?? []
        ).find(
          (s) => s.kind === SymbolKind.Constructor && s.name === lastNode.name,
        );
        if (constructorSymbol) {
          lastNode.resolvedSymbolId = constructorSymbol.id;
          return constructorSymbol;
        }
        // If constructor not found, return the class symbol
        return qualifierSymbol;
      } else if (
        lastNode.context === ReferenceContext.CLASS_REFERENCE ||
        lastNode.context === ReferenceContext.TYPE_DECLARATION
      ) {
        // For chained type references like "Namespace.Exception" in catch clauses
        // The last node is the class reference, return the resolved type symbol
        return qualifierSymbol;
      }

      return qualifierSymbol;
    } else if (ref.chainNodes.length === 1) {
      const nodePosition = {
        line: ref.chainNodes[0].location.identifierRange.startLine,
        character: ref.chainNodes[0].location.identifierRange.startColumn,
      };
      const nodeScopeHierarchy = this.getScopeHierarchy(nodePosition, index);
      const nodeContainingScope =
        nodeScopeHierarchy.length > 0
          ? nodeScopeHierarchy[nodeScopeHierarchy.length - 1]
          : null;

      const variableSymbol = this.lookup(
        ref.chainNodes[0].name,
        nodeContainingScope,
        index,
      );
      if (
        variableSymbol &&
        (variableSymbol.kind === SymbolKind.Variable ||
          variableSymbol.kind === SymbolKind.Parameter ||
          variableSymbol.kind === SymbolKind.Field ||
          variableSymbol.kind === SymbolKind.Property)
      ) {
        ref.chainNodes[0].resolvedSymbolId = variableSymbol.id;
        return variableSymbol;
      }

      const resolved = this.resolveTypeReference(ref.chainNodes[0], index);
      if (resolved) {
        ref.chainNodes[0].resolvedSymbolId = resolved.id;
      }
      return resolved;
    }

    return null;
  }

  /**
   * Update type.resolvedSymbol for variable/field/property/parameter declarations
   */
  private updateTypeResolvedSymbolForDeclarations(
    ref: SymbolReference,
    resolvedTypeSymbol: ApexSymbol,
    scopeHierarchy: ScopeSymbol[],
    index: SameFileSymbolIndex,
    fileUri: string,
  ): void {
    const typeName = ref.name;
    const refLine = ref.location.identifierRange.startLine;

    const candidateSymbols: ApexSymbol[] = [];
    for (let line = refLine - 2; line <= refLine + 2; line++) {
      for (const symbol of index.symbolsByDeclarationLine.get(line) ?? []) {
        if (
          !isValueSymbol(symbol) ||
          symbol.fileUri !== fileUri ||
          !scopeHierarchy.some((scope) => symbol.parentId === scope.id)
        ) {
          continue;
        }
        candidateSymbols.push(symbol);
      }
    }

    for (const symbol of candidateSymbols) {
      let typeInfo: any;
      if (
        symbol.kind === SymbolKind.Variable ||
        symbol.kind === SymbolKind.Parameter
      ) {
        typeInfo = (symbol as VariableSymbol).type;
      } else if (
        symbol.kind === SymbolKind.Field ||
        symbol.kind === SymbolKind.Property
      ) {
        typeInfo = (symbol as any).type;
      }

      if (typeInfo && typeInfo.name === typeName && !typeInfo.resolvedSymbol) {
        typeInfo.resolvedSymbol = resolvedTypeSymbol;
        this.logger.debug(
          () =>
            '[ApexReferenceResolver] Set type.resolvedSymbol ' +
            `for ${symbol.kind} "${symbol.name}" to ${resolvedTypeSymbol.kind} "${resolvedTypeSymbol.name}"`,
        );
      }
    }
  }

  private buildSameFileSymbolIndex(
    symbolTable: SymbolTable,
    references: SymbolReference[],
  ): SameFileSymbolIndex {
    const symbolsById = new Map<string, ApexSymbol>();
    const symbolsByName = new Map<string, ApexSymbol[]>();
    const symbolsByExactName = new Map<string, ApexSymbol[]>();
    const symbolsByParentId = new Map<string | null, ApexSymbol[]>();
    const symbolsByDeclarationLine = new Map<number, ApexSymbol[]>();
    const scopesByLine = new Map<number, ScopeSymbol[]>();
    const referencesByLine = new Map<number, SymbolReference[]>();

    const addToIndex = <T>(
      index: Map<string | number | null, T[]>,
      key: string | number | null,
      value: T,
    ): void => {
      const values = index.get(key);
      if (values) {
        values.push(value);
      } else {
        index.set(key, [value]);
      }
    };

    for (const symbol of symbolTable.getAllSymbols()) {
      symbolsById.set(symbol.id, symbol);
      addToIndex(symbolsByName, symbolNameKey(symbol.name), symbol);
      addToIndex(symbolsByExactName, symbol.name, symbol);
      addToIndex(symbolsByParentId, symbol.parentId ?? null, symbol);
      addToIndex(
        symbolsByDeclarationLine,
        symbol.location.identifierRange.startLine,
        symbol,
      );
      if (isBlockSymbol(symbol)) {
        const scope = symbol as ScopeSymbol;
        const range = scope.location.symbolRange;
        for (let line = range.startLine; line <= range.endLine; line++) {
          addToIndex(scopesByLine, line, scope);
        }
      }
    }

    for (const reference of references) {
      addToIndex(
        referencesByLine,
        reference.location.identifierRange.startLine,
        reference,
      );
    }

    return {
      symbolsById,
      symbolsByName,
      symbolsByExactName,
      symbolsByParentId,
      symbolsByDeclarationLine,
      scopesByLine,
      referencesByLine,
    };
  }

  private getScopeHierarchy(
    position: { line: number; character: number },
    index: SameFileSymbolIndex,
  ): ScopeSymbol[] {
    const containingScopes = (
      index.scopesByLine.get(position.line) ?? []
    ).filter((scope) => {
      const range = scope.location.symbolRange;
      const afterStart =
        position.line > range.startLine ||
        (position.line === range.startLine &&
          position.character >= range.startColumn);
      const beforeEnd =
        position.line < range.endLine ||
        (position.line === range.endLine &&
          position.character <= range.endColumn);
      return afterStart && beforeEnd;
    });
    const containingBlock = containingScopes.reduce<ScopeSymbol | undefined>(
      (smallest, current) => {
        if (!smallest) return current;
        const smallestRange = smallest.location.symbolRange;
        const currentRange = current.location.symbolRange;
        const smallestSize =
          (smallestRange.endLine - smallestRange.startLine) * 1000 +
          (smallestRange.endColumn - smallestRange.startColumn);
        const currentSize =
          (currentRange.endLine - currentRange.startLine) * 1000 +
          (currentRange.endColumn - currentRange.startColumn);
        return currentSize < smallestSize ? current : smallest;
      },
      undefined,
    );

    const hierarchy: ScopeSymbol[] = [];
    let current: ApexSymbol | undefined = containingBlock;
    while (current) {
      if (isBlockSymbol(current)) {
        hierarchy.unshift(current);
      }
      current = current.parentId
        ? index.symbolsById.get(current.parentId)
        : undefined;
    }
    return hierarchy;
  }

  /** SymbolTable.lookup semantics, backed by per-pass indexes. */
  private lookup(
    name: string,
    startingScope: ScopeSymbol | null,
    index: SameFileSymbolIndex,
  ): ApexSymbol | null {
    let scope = startingScope;
    while (scope) {
      const match = (index.symbolsByParentId.get(scope.id) ?? []).find(
        (symbol) => symbol.name === name,
      );
      if (match) {
        return match;
      }
      const parent = scope.parentId
        ? index.symbolsById.get(scope.parentId)
        : undefined;
      scope = parent && isBlockSymbol(parent) ? parent : null;
    }
    const root = (index.symbolsByParentId.get(null) ?? []).find(
      (symbol) => symbol.name === name,
    );
    if (root) {
      return root;
    }

    const searchChildren = (currentScope: ScopeSymbol): ApexSymbol | null => {
      const children = (
        index.symbolsByParentId.get(currentScope.id) ?? []
      ).filter((symbol): symbol is ScopeSymbol => isBlockSymbol(symbol));
      for (const child of children) {
        const childMatch = (index.symbolsByParentId.get(child.id) ?? []).find(
          (symbol) => symbol.name === name,
        );
        if (childMatch) {
          return childMatch;
        }
        const descendantMatch = searchChildren(child);
        if (descendantMatch) {
          return descendantMatch;
        }
      }
      return null;
    };

    return startingScope ? searchChildren(startingScope) : null;
  }

  private resolveVariableAtPosition(
    name: string,
    line: number,
    column: number,
    index: SameFileSymbolIndex,
  ): ApexSymbol | null {
    const scopes = this.getScopeHierarchy({ line, character: column }, index);
    const nameKey = symbolNameKey(name);
    for (let i = scopes.length - 1; i >= 0; i--) {
      const match = (index.symbolsByParentId.get(scopes[i].id) ?? []).find(
        (symbol) =>
          isValueSymbol(symbol) && symbolNameKey(symbol.name) === nameKey,
      );
      if (match) {
        return match;
      }
    }
    return (
      (index.symbolsByParentId.get(null) ?? []).find(
        (symbol) =>
          isValueSymbol(symbol) && symbolNameKey(symbol.name) === nameKey,
      ) ?? null
    );
  }
}
