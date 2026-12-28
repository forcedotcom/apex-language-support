/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { Range, SymbolLocation } from './symbol';
import { getLogger } from '@salesforce/apex-lsp-shared';

/**
 * Represents the context in which a symbol reference is used
 */
export enum ReferenceContext {
  METHOD_CALL = 0,
  CLASS_REFERENCE = 1, // For class names in dotted expressions
  TYPE_DECLARATION = 2,
  FIELD_ACCESS = 3,
  CONSTRUCTOR_CALL = 4,
  VARIABLE_USAGE = 5,
  PARAMETER_TYPE = 6,
  VARIABLE_DECLARATION = 7,
  GENERIC_PARAMETER_TYPE = 8,
  CAST_TYPE_REFERENCE = 9,
  INSTANCEOF_TYPE_REFERENCE = 10,
  CHAIN_STEP = 11, // Ambiguous node that could be multiple reference types
  NAMESPACE = 12, // Explicitly resolved namespace
  RETURN_TYPE = 13, // For return type references in method declarations
  PROPERTY_REFERENCE = 14, // For property names in property declarations
  LITERAL = 15, // For literal values (Integer, Long, Decimal, String, Boolean, Null)
  INHERITANCE = 16, // For a class's `extends` superclass (subclass → superclass edge)
  INTERFACE_IMPLEMENTATION = 17, // For `implements` / interface `extends` (implementor → interface edge)
  KEYWORD_USAGE = 18,
  SOQL_FROM_TYPE = 19, // For sObject names in SOQL FROM clauses
  TRIGGER_TARGET_SOBJECT = 20, // For sObject names in trigger headers
}

/** True when the parser has established that a token must resolve to a type. */
export function isExplicitTypeReferenceContext(
  context: ReferenceContext,
): boolean {
  return (
    context === ReferenceContext.TYPE_DECLARATION ||
    context === ReferenceContext.PARAMETER_TYPE ||
    context === ReferenceContext.RETURN_TYPE ||
    context === ReferenceContext.CONSTRUCTOR_CALL ||
    context === ReferenceContext.GENERIC_PARAMETER_TYPE ||
    context === ReferenceContext.CAST_TYPE_REFERENCE ||
    context === ReferenceContext.INSTANCEOF_TYPE_REFERENCE ||
    context === ReferenceContext.INHERITANCE ||
    context === ReferenceContext.INTERFACE_IMPLEMENTATION ||
    context === ReferenceContext.SOQL_FROM_TYPE ||
    context === ReferenceContext.TRIGGER_TARGET_SOBJECT
  );
}

export type MemberAccessSemanticContext = {
  kind: 'member-access';
  receiverRange: Range;
  operatorRange: Range;
  memberRange?: Range;
  incomplete: boolean;
};

/** Parser-owned shape for a collection element used as an expression receiver. */
export type IndexedAccessSemanticContext = {
  kind: 'indexed-access';
  receiverRange: Range;
  indexRange: Range;
  accessRange: Range;
};

export type DmlSemanticContext = {
  kind: 'dml';
  operation: 'insert' | 'update' | 'delete' | 'undelete' | 'upsert' | 'merge';
  operandRole: 'target' | 'master' | 'duplicate';
  statementRange: Range;
  operandRange: Range;
  isOperandRoot: boolean;
  upsertFieldRange?: Range;
};

export type InvocationSemanticContext = {
  kind: 'invocation';
  callRange: Range;
  argumentRanges: Range[];
  separatorRanges: Range[];
  resultTarget?: {
    kind: 'declared-variable' | 'assignment';
    targetRange: Range;
    targetIdentifier?: string;
    expectedType?: string;
    expectedTypeShape?: SemanticTypeShape;
  };
};

/** Compact parser-owned structure used for semantic type comparisons. */
export type SemanticTypeShape = {
  name: string;
  isArray: boolean;
  isCollection: boolean;
  typeParameters?: SemanticTypeShape[];
  keyType?: SemanticTypeShape;
};

export type OverrideCompletionSemanticContext = {
  kind: 'override-completion';
  keywordRange: Range;
};

export type SymbolReferenceSemanticContext = {
  memberAccess?: MemberAccessSemanticContext;
  indexedAccess?: IndexedAccessSemanticContext;
  dml?: DmlSemanticContext;
  invocation?: InvocationSemanticContext;
  overrideCompletion?: OverrideCompletionSemanticContext;
  /**
   * Marks a legacy flat receiver reference stamped at the member token of an
   * assignment LHS (`recv.field = x`) rather than on the receiver's own token.
   * Member-ownership analysis (field rename) reads it positionally; occurrence
   * scans for the receiver name must NOT treat it as an occurrence, because its
   * range is not the receiver token (W-25371142).
   */
  coLocatedReceiver?: boolean;
  /**
   * Set on every node of a dotted chain that was built from a TYPE position
   * (field/local/parameter/return type, supertype, for-each variable type,
   * `new` creator, catch type, `X.class` literal).
   * Such a node can only be a type or namespace segment — never a member or
   * variable — so rename can treat it as certain instead of a deferred
   * "head" (W-25371142).
   */
  typePosition?: boolean;
};

/** Parser-classified root shape of one positional call-site argument. */
export type CallArgumentSemantic =
  | {
      kind: 'literal';
      literalType: NonNullable<SymbolReference['literalType']>;
    }
  | { kind: 'identifier'; name: string }
  | { kind: 'unresolved' };

/**
 * Enhanced SymbolReference interface
 * Tracks all code references (methods, fields, types, variables, etc.) hierarchically.
 *
 * SymbolReference is used throughout the parser to track references to:
 * - Method calls (METHOD_CALL)
 * - Field access (FIELD_ACCESS)
 * - Variable usage (VARIABLE_USAGE)
 * - Type declarations (TYPE_DECLARATION)
 * - Constructor calls (CONSTRUCTOR_CALL)
 * - And other code references
 *
 * The parser uses a hierarchical approach with separate stacks:
 * - scopeStack: Tracks lexical scopes (class, method, block) for symbol resolution
 * - methodCallStack: Tracks method/constructor call hierarchy for parameter tracking
 * These stacks operate independently and track different concerns.
 */
export interface SymbolReference {
  /** The referenced name (e.g., "createFile") */
  name: string;
  /** Exact position in source */
  location: SymbolLocation;
  /** How it's being used */
  context: ReferenceContext;
  /** Parent method/class context */
  parentContext?: string;
  /** ID of the resolved symbol (if resolved, undefined otherwise) */
  resolvedSymbolId?: string;
  /** Optional access semantics for reads/writes (assignments) */
  access?: 'read' | 'write' | 'readwrite';
  /** Optional: indicates static access when known from parsing */
  isStatic?: boolean;
  /** Parser-owned structural context orthogonal to the reference kind. */
  semanticContext?: SymbolReferenceSemanticContext;
  /** Deterministic evidence that this type reference denotes an sObject. */
  isSObject?: boolean;
  /** Optional: literal value for LITERAL context (string, number, boolean, or null) */
  literalValue?: string | number | boolean | null;
  /** Optional: literal type for LITERAL context */
  literalType?: 'Integer' | 'Long' | 'Decimal' | 'String' | 'Boolean' | 'Null';
  /** Optional: chain nodes for chained expressions (e.g., obj.field1.field2) */
  chainNodes?: SymbolReference[];
  /**
   * Optional: call-site argument type strings for METHOD_CALL / CONSTRUCTOR_CALL
   * references, positional and in source order (e.g. `['String', 'List<Integer>']`
   * for `f('x', myIntList)`). Holds each argument's `originalTypeString` so a
   * generic instantiation like `List<Integer>` is NOT collapsed to `List`
   * (F11-1). This is the call-site signature key that lets a signature-aware
   * `findReferencesTo` separate references to one overload from its same-named
   * siblings (F11-2); name-only keying cannot. Undefined when the parser cannot
   * statically determine an argument's type (the reference then falls back to
   * name-only keying, preserving today's behavior for non-overloaded methods).
   */
  argumentTypes?: string[];
  /** Parser-owned root facts for positional call arguments, in source order. */
  argumentSemantics?: CallArgumentSemantic[];
  /**
   * Optional: number of call-site arguments for a METHOD_CALL / CONSTRUCTOR_CALL
   * reference (the call's own arity, e.g. `2` for `f('x', y)`). Unlike
   * {@link argumentTypes} this is statically knowable at parse time without type
   * resolution, so it is the discriminator that lets a signature-aware
   * `findReferencesTo` separate references to one *arity-distinct* overload from
   * its same-named siblings (F11-2). Undefined for non-call references and for
   * references parsed before this field existed (callers then fall back to
   * name-only keying, preserving today's behavior). Same-arity overloads remain
   * unified until call-site type capture lands (documented follow-up).
   */
  argumentCount?: number;
  /** Optional: ID of the resolved type (if type is known, undefined otherwise) */
  resolvedTypeId?: string;
  /** Optional: which tier resolved this reference */
  resolutionTier?: 'TIER_1' | 'TIER_2';
  /** Optional: whether this reference and all dependencies are fully resolved */
  isFullyResolved?: boolean;
  /** Optional: semantically validated access (TIER 2 validation) */
  validatedAccess?: 'read' | 'write' | 'readwrite' | 'invalid';
  /** Optional: access validation state */
  accessValidationState?:
    'syntax_only' | 'partially_validated' | 'fully_validated';
}

/**
 * A symbol reference that represents a chained expression
 * The final node (FIELD_ACCESS/METHOD_CALL) contains chainNodes array
 * @deprecated Use SymbolReference with chainNodes property instead
 */
export interface ChainedSymbolReference extends SymbolReference {
  /** All nodes in the chain, including the base expression and all steps */
  readonly chainNodes: SymbolReference[];
}

/**
 * Optional fields of a {@link SymbolReference}, supplied as a single options
 * object to {@link EnhancedSymbolReference}'s constructor.
 *
 * Replaces the former 13-parameter positional optional tail (Peter Hale's #497
 * review note): a new optional field is added here by name rather than by
 * widening — and threading `undefined` placeholders through — a long positional
 * list. The three always-present fields (`name`, `location`, `context`) stay
 * positional; everything else lives here.
 */
export interface SymbolReferenceOptions {
  resolvedSymbolId?: string;
  parentContext?: string;
  access?: 'read' | 'write' | 'readwrite';
  isStatic?: boolean;
  semanticContext?: SymbolReferenceSemanticContext;
  isSObject?: boolean;
  literalValue?: string | number | boolean | null;
  literalType?: 'Integer' | 'Long' | 'Decimal' | 'String' | 'Boolean' | 'Null';
  chainNodes?: SymbolReference[];
  resolvedTypeId?: string;
  resolutionTier?: 'TIER_1' | 'TIER_2';
  isFullyResolved?: boolean;
  validatedAccess?: 'read' | 'write' | 'readwrite' | 'invalid';
  accessValidationState?:
    'syntax_only' | 'partially_validated' | 'fully_validated';
  argumentTypes?: string[];
  /** Call-site arity (see {@link SymbolReference.argumentCount}). */
  argumentCount?: number;
  argumentSemantics?: CallArgumentSemantic[];
}

/**
 * Enhanced SymbolReference implementation with computed properties
 */
export class EnhancedSymbolReference implements SymbolReference {
  private _logger = getLogger();

  public resolvedSymbolId?: string;
  public parentContext?: string;
  public access?: 'read' | 'write' | 'readwrite';
  public isStatic?: boolean;
  public semanticContext?: SymbolReferenceSemanticContext;
  public isSObject?: boolean;
  public literalValue?: string | number | boolean | null;
  public literalType?:
    'Integer' | 'Long' | 'Decimal' | 'String' | 'Boolean' | 'Null';
  public chainNodes?: SymbolReference[];
  public resolvedTypeId?: string;
  public resolutionTier?: 'TIER_1' | 'TIER_2';
  public isFullyResolved?: boolean;
  public validatedAccess?: 'read' | 'write' | 'readwrite' | 'invalid';
  public accessValidationState?:
    'syntax_only' | 'partially_validated' | 'fully_validated';
  public argumentTypes?: string[];
  /**
   * Call-site arity (see {@link SymbolReference.argumentCount}). Like the other
   * optional fields it is set via the options object; it remains separately
   * assignable so the parser listener can stamp it after construction once the
   * argument list is counted.
   */
  public argumentCount?: number;
  /** Parser-owned call argument facts consumed by semantic resolution. */
  public argumentSemantics?: CallArgumentSemantic[];

  constructor(
    public name: string,
    public location: SymbolLocation,
    public context: ReferenceContext,
    options: SymbolReferenceOptions = {},
  ) {
    this.resolvedSymbolId = options.resolvedSymbolId;
    this.parentContext = options.parentContext;
    this.access = options.access;
    this.isStatic = options.isStatic;
    this.semanticContext = options.semanticContext;
    this.isSObject = options.isSObject;
    this.literalValue = options.literalValue;
    this.literalType = options.literalType;
    this.chainNodes = options.chainNodes;
    this.resolvedTypeId = options.resolvedTypeId;
    this.resolutionTier = options.resolutionTier;
    this.isFullyResolved = options.isFullyResolved;
    this.validatedAccess = options.validatedAccess;
    this.accessValidationState = options.accessValidationState;
    this.argumentTypes = options.argumentTypes;
    this.argumentCount = options.argumentCount;
    this.argumentSemantics = options.argumentSemantics;
  }

  // Custom JSON serialization to avoid circular references
  toJSON(): any {
    const base: any = {
      name: this.name,
      location: this.location,
      context: this.context,
      resolvedSymbolId: this.resolvedSymbolId,
      parentContext: this.parentContext,
      access: this.access,
      isStatic: this.isStatic,
      semanticContext: this.semanticContext,
      isSObject: this.isSObject,
      literalValue: this.literalValue,
      literalType: this.literalType,
      chainNodes: this.chainNodes,
      resolvedTypeId: this.resolvedTypeId,
      resolutionTier: this.resolutionTier,
      isFullyResolved: this.isFullyResolved,
      validatedAccess: this.validatedAccess,
      accessValidationState: this.accessValidationState,
      argumentTypes: this.argumentTypes,
      argumentCount: this.argumentCount,
      argumentSemantics: this.argumentSemantics,
    };

    // Add chained expression info without circular references
    if (this.chainNodes) {
      base.referenceChainSize = this.chainNodes.length;
      base.referenceChainNames = this.chainNodes.map(
        (node: SymbolReference) => node.name,
      );
    }

    return base;
  }
}

/**
 * Factory for creating SymbolReference instances
 */
export class SymbolReferenceFactory {
  // Cache for parsed type names to avoid repeated string splitting
  private static typeNameCache = new Map<string, string[]>();

  // Cache for chained symbol references to avoid repeated creation
  private static chainedSymbolCache = new Map<string, ChainedSymbolReference>();

  /**
   * Parse a type name into parts with caching
   * @param typeName The type name to parse
   * @returns Array of type name parts
   */
  private static parseTypeName(typeName: string): string[] {
    if (this.typeNameCache.has(typeName)) {
      return this.typeNameCache.get(typeName)!;
    }

    const parts = typeName.split('.');
    this.typeNameCache.set(typeName, parts);
    return parts;
  }

  /**
   * Clear all caches (useful for testing or memory management)
   */
  static clearCaches(): void {
    this.typeNameCache.clear();
    this.chainedSymbolCache.clear();
  }

  /**
   * Get cache statistics for monitoring
   */
  static getCacheStats(): {
    typeNameCacheSize: number;
    chainedSymbolCacheSize: number;
  } {
    return {
      typeNameCacheSize: this.typeNameCache.size,
      chainedSymbolCacheSize: this.chainedSymbolCache.size,
    };
  }

  /**
   * Create a method call reference
   *
   * @param argumentTypes Optional positional call-site argument type strings
   *   (each argument's `originalTypeString`, in source order). Carried on the
   *   reference as its signature key for overload-aware reference separation
   *   (F11-2/F11-1). Omit when arg types are not statically known.
   */
  static createMethodCallReference(
    methodName: string,
    location: SymbolLocation,
    parentContext?: string,
    isStatic?: boolean,
    argumentTypes?: string[],
  ): SymbolReference {
    const reference = new EnhancedSymbolReference(
      methodName,
      location,
      ReferenceContext.METHOD_CALL,
      {
        // resolvedSymbolId set during second-pass resolution
        parentContext,
        isStatic,
        argumentTypes,
      },
    );

    // Note: For simple qualified references, we don't need complex chain structures
    // The qualifier information is stored in the reference itself

    return reference;
  }

  /**
   * Create a hierarchical method call reference with full structure
   */
  static createHierarchicalMethodCallReference(
    qualifierName: string,
    methodName: string,
    methodLocation: SymbolLocation,
    parentContext?: string,
    isStatic?: boolean,
  ): SymbolReference {
    const methodRef = new EnhancedSymbolReference(
      methodName,
      methodLocation,
      ReferenceContext.METHOD_CALL,
      {
        // resolvedSymbolId set during second-pass resolution
        parentContext,
        isStatic,
      },
    );

    return methodRef;
  }

  /**
   * Create a type declaration reference
   */
  static createTypeDeclarationReference(
    typeName: string,
    location: SymbolLocation,
    parentContext?: string,
    preciseLocations?: SymbolLocation[],
  ): SymbolReference {
    // Check if this is a dotted type name that needs chain resolution
    if (typeName.includes('.')) {
      // For dotted type names, create individual chain nodes
      const parts = this.parseTypeName(typeName);
      const chainNodes: SymbolReference[] = [];

      // Create chain nodes for each part
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        const isLast = i === parts.length - 1;

        // Use precise location if available, otherwise fall back to the base location
        const partLocation =
          preciseLocations && preciseLocations[i]
            ? preciseLocations[i]
            : location;

        const nodeRef = new EnhancedSymbolReference(
          part,
          partLocation,
          isLast
            ? ReferenceContext.CLASS_REFERENCE
            : ReferenceContext.NAMESPACE,
          {
            // resolvedSymbolId set during second-pass resolution
            parentContext,
            semanticContext: { typePosition: true },
          },
        );

        chainNodes.push(nodeRef);
      }

      // Create a chained symbol reference
      return this.createChainedTypeReference(
        chainNodes,
        typeName,
        location,
        parentContext,
      );
    }

    // For simple type names, create a regular type declaration reference
    return new EnhancedSymbolReference(
      typeName,
      location,
      ReferenceContext.TYPE_DECLARATION,
      {
        // resolvedSymbolId set during second-pass resolution
        parentContext,
      },
    );
  }

  /**
   * Create a reference for a class's `extends` superclass.
   *
   * Modeled on {@link createTypeDeclarationReference} but tagged
   * {@link ReferenceContext.INHERITANCE} so the resolver emits a
   * subclass → superclass graph edge ({@link ReferenceType.INHERITANCE}) that
   * `findReferencesTo(superclass)` can return — enabling go-to-implementation
   * to discover subclasses declared in unopened files.
   */
  static createInheritanceReference(
    typeName: string,
    location: SymbolLocation,
    parentContext?: string,
    preciseLocations?: SymbolLocation[],
  ): SymbolReference {
    return this.createTypeRelationshipReference(
      typeName,
      location,
      ReferenceContext.INHERITANCE,
      parentContext,
      preciseLocations,
    );
  }

  /**
   * Create a reference for an `implements` clause (class) or interface `extends`
   * clause (interface extending interface).
   *
   * Modeled on {@link createTypeDeclarationReference} but tagged
   * {@link ReferenceContext.INTERFACE_IMPLEMENTATION} so the resolver emits an
   * implementor → interface graph edge
   * ({@link ReferenceType.INTERFACE_IMPLEMENTATION}) that
   * `findReferencesTo(interface)` can return.
   */
  static createInterfaceImplementationReference(
    typeName: string,
    location: SymbolLocation,
    parentContext?: string,
    preciseLocations?: SymbolLocation[],
  ): SymbolReference {
    return this.createTypeRelationshipReference(
      typeName,
      location,
      ReferenceContext.INTERFACE_IMPLEMENTATION,
      parentContext,
      preciseLocations,
    );
  }

  /**
   * Shared builder for inheritance/implementation references. Mirrors the
   * dotted-vs-simple handling of {@link createTypeDeclarationReference}, but
   * stamps the final node with the supplied relationship `context` so the
   * resolver maps it to the correct graph edge type.
   */
  private static createTypeRelationshipReference(
    typeName: string,
    location: SymbolLocation,
    context:
      ReferenceContext.INHERITANCE | ReferenceContext.INTERFACE_IMPLEMENTATION,
    parentContext?: string,
    preciseLocations?: SymbolLocation[],
  ): SymbolReference {
    // For dotted names (e.g. Namespace.Type) reuse the chain-aware builder,
    // then override the final node's context to the relationship type so the
    // resolved edge is INHERITANCE / INTERFACE_IMPLEMENTATION rather than a
    // plain type reference.
    if (typeName.includes('.')) {
      const ref = this.createTypeDeclarationReference(
        typeName,
        location,
        parentContext,
        preciseLocations,
      ) as EnhancedSymbolReference;
      ref.context = context;
      return ref;
    }

    return new EnhancedSymbolReference(typeName, location, context, {
      // resolvedSymbolId set during second-pass resolution
      parentContext,
    });
  }

  /**
   * Create a field access reference
   */
  static createFieldAccessReference(
    fieldName: string,
    location: SymbolLocation,
    objectName: string,
    parentContext?: string,
    access?: 'read' | 'write' | 'readwrite',
  ): SymbolReference {
    const fieldRef = new EnhancedSymbolReference(
      fieldName,
      location,
      ReferenceContext.FIELD_ACCESS,
      {
        // resolvedSymbolId set during second-pass resolution
        parentContext,
        access,
      },
    );

    // Note: For simple field access, we don't need complex chain structures
    // The qualifier information is stored in the reference itself

    return fieldRef;
  }

  /**
   * Create a hierarchical field access reference with full structure
   */
  static createHierarchicalFieldAccessReference(
    qualifierName: string,
    fieldName: string,
    fieldLocation: SymbolLocation,
    parentContext?: string,
    access?: 'read' | 'write' | 'readwrite',
  ): SymbolReference {
    const fieldRef = new EnhancedSymbolReference(
      fieldName,
      fieldLocation,
      ReferenceContext.FIELD_ACCESS,
      {
        // resolvedSymbolId set during second-pass resolution
        parentContext,
        access,
      },
    );

    // Note: For simple hierarchical field access, we don't need complex chain structures
    // The qualifier information is stored in the reference itself

    return fieldRef;
  }

  /**
   * Create a constructor call reference
   */
  static createConstructorCallReference(
    typeName: string,
    location: SymbolLocation,
    parentContext?: string,
    preciseLocations?: SymbolLocation[],
  ): SymbolReference {
    // Check if this is a dotted type name that needs chain resolution
    if (typeName.includes('.')) {
      // For dotted type names, create individual chain nodes
      const parts = this.parseTypeName(typeName);
      const chainNodes: SymbolReference[] = [];

      // Create chain nodes for each part
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        const isLast = i === parts.length - 1;

        // Use precise location if available, otherwise fall back to the base location
        const partLocation =
          preciseLocations && preciseLocations[i]
            ? preciseLocations[i]
            : location;

        const nodeRef = new EnhancedSymbolReference(
          part,
          partLocation,
          isLast
            ? ReferenceContext.CONSTRUCTOR_CALL
            : ReferenceContext.NAMESPACE,
          {
            // resolvedSymbolId set during second-pass resolution
            parentContext,
            // Every caller is a `new` creator: each segment is a type or
            // namespace name, never a variable or member (PR #915 review C3).
            semanticContext: { typePosition: true },
          },
        );

        chainNodes.push(nodeRef);
      }

      // Create a chained constructor call reference
      const finalNode = chainNodes[chainNodes.length - 1];
      const baseLocation = chainNodes[0]?.location || location;
      const finalLocation = finalNode.location || location;

      const finalRef = new EnhancedSymbolReference(
        typeName, // Name contains the full type name (e.g., "System.Url")
        {
          symbolRange: {
            startLine: baseLocation.symbolRange.startLine,
            startColumn: baseLocation.symbolRange.startColumn,
            endLine: finalLocation.symbolRange.endLine,
            endColumn: finalLocation.symbolRange.endColumn,
          },
          identifierRange: {
            startLine: baseLocation.identifierRange.startLine,
            startColumn: baseLocation.identifierRange.startColumn,
            endLine: finalLocation.identifierRange.endLine,
            endColumn: finalLocation.identifierRange.endColumn,
          },
        },
        ReferenceContext.CONSTRUCTOR_CALL, // Final context is CONSTRUCTOR_CALL
        {
          // resolvedSymbolId set during second-pass resolution
          parentContext,
          isStatic: false, // Not static by default
          chainNodes, // Attach chainNodes to final node
        },
      );

      return finalRef;
    }

    // For simple type names, create a regular constructor call reference
    return new EnhancedSymbolReference(
      typeName,
      location,
      ReferenceContext.CONSTRUCTOR_CALL,
      {
        // resolvedSymbolId set during second-pass resolution
        parentContext,
      },
    );
  }

  /**
   * Create a class reference
   */
  static createClassReference(
    className: string,
    location: SymbolLocation,
    parentContext?: string,
    preciseLocations?: SymbolLocation[],
    options?: { typePosition?: boolean },
  ): SymbolReference {
    // Check if this is a dotted type name that needs chain resolution
    if (className.includes('.')) {
      // For dotted type names, create individual chain nodes
      const parts = this.parseTypeName(className);
      const chainNodes: SymbolReference[] = [];

      // Create chain nodes for each part
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        const isLast = i === parts.length - 1;

        // Use precise location if available, otherwise fall back to the base location
        const partLocation =
          preciseLocations && preciseLocations[i]
            ? preciseLocations[i]
            : location;

        const nodeRef = new EnhancedSymbolReference(
          part,
          partLocation,
          isLast
            ? ReferenceContext.CLASS_REFERENCE
            : ReferenceContext.NAMESPACE,
          {
            // resolvedSymbolId set during second-pass resolution
            parentContext,
            // Only callers that name a pure TYPE position opt in (catch type,
            // `X.class`). Expression qualifiers must stay deferred heads: the
            // head may be a variable or an inherited member (PR #915 review C3).
            ...(options?.typePosition
              ? { semanticContext: { typePosition: true } }
              : {}),
          },
        );

        chainNodes.push(nodeRef);
      }

      // Create a chained class reference
      const finalNode = chainNodes[chainNodes.length - 1];
      const baseLocation = chainNodes[0]?.location || location;
      const finalLocation = finalNode.location || location;

      const finalRef = new EnhancedSymbolReference(
        className, // Name contains the full type name (e.g., "Namespace.Exception")
        {
          symbolRange: {
            startLine: baseLocation.symbolRange.startLine,
            startColumn: baseLocation.symbolRange.startColumn,
            endLine: finalLocation.symbolRange.endLine,
            endColumn: finalLocation.symbolRange.endColumn,
          },
          identifierRange: {
            startLine: baseLocation.identifierRange.startLine,
            startColumn: baseLocation.identifierRange.startColumn,
            endLine: finalLocation.identifierRange.endLine,
            endColumn: finalLocation.identifierRange.endColumn,
          },
        },
        ReferenceContext.CLASS_REFERENCE, // Final context is CLASS_REFERENCE
        {
          // resolvedSymbolId set during second-pass resolution
          parentContext,
          isStatic: false, // Not static by default
          chainNodes, // Attach chainNodes to final node
        },
      );

      return finalRef;
    }

    // For simple type names, create a regular class reference
    return new EnhancedSymbolReference(
      className,
      location,
      ReferenceContext.CLASS_REFERENCE,
      {
        // resolvedSymbolId set during second-pass resolution
        parentContext,
      },
    );
  }

  /**
   * Create a variable usage reference
   */
  static createVariableUsageReference(
    variableName: string,
    location: SymbolLocation,
    parentContext?: string,
    access?: 'read' | 'write' | 'readwrite',
  ): SymbolReference {
    return new EnhancedSymbolReference(
      variableName,
      location,
      ReferenceContext.VARIABLE_USAGE,
      {
        // resolvedSymbolId set during second-pass resolution
        parentContext,
        access,
      },
    );
  }

  /**
   * Create a variable declaration reference
   */
  static createVariableDeclarationReference(
    variableName: string,
    location: SymbolLocation,
    parentContext?: string,
  ): SymbolReference {
    return new EnhancedSymbolReference(
      variableName,
      location,
      ReferenceContext.VARIABLE_DECLARATION,
      {
        // resolvedSymbolId set during second-pass resolution
        parentContext,
      },
    );
  }

  /**
   * Create a parameter type reference
   */
  static createParameterTypeReference(
    typeName: string,
    location: SymbolLocation,
    parentContext?: string,
    preciseLocations?: SymbolLocation[],
  ): SymbolReference {
    // Check if this is a dotted type name that needs chain resolution
    if (typeName.includes('.')) {
      // For dotted type names, create individual chain nodes
      const parts = this.parseTypeName(typeName);
      const chainNodes: SymbolReference[] = [];

      // Create chain nodes for each part
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        const isLast = i === parts.length - 1;

        // Use precise location if available, otherwise fall back to the base location
        const partLocation =
          preciseLocations && preciseLocations[i]
            ? preciseLocations[i]
            : location;

        const nodeRef = new EnhancedSymbolReference(
          part,
          partLocation,
          isLast
            ? ReferenceContext.CLASS_REFERENCE
            : ReferenceContext.CLASS_REFERENCE,
          {
            // resolvedSymbolId set during second-pass resolution
            parentContext,
            semanticContext: { typePosition: true },
          },
        );

        chainNodes.push(nodeRef);
      }

      // Create a chained symbol reference
      return this.createChainedTypeReference(
        chainNodes,
        typeName,
        location,
        parentContext,
      );
    }

    // For simple type names, create a simple PARAMETER_TYPE reference
    return new EnhancedSymbolReference(
      typeName,
      location,
      ReferenceContext.PARAMETER_TYPE,
      {
        // resolvedSymbolId set during second-pass resolution
        parentContext,
      },
    );
  }

  /**
   * Create a generic parameter type reference
   */
  static createGenericParameterTypeReference(
    typeName: string,
    location: SymbolLocation,
    parentContext?: string,
    preciseLocations?: SymbolLocation[],
  ): SymbolReference {
    const parts = typeName.includes('.') ? this.parseTypeName(typeName) : [];
    // Chain only with one parser location per segment; a shared fallback
    // location would put a segment's node on another segment's token.
    if (parts.length > 1 && preciseLocations?.length === parts.length) {
      const chainNodes = parts.map(
        (part, i) =>
          new EnhancedSymbolReference(
            part,
            preciseLocations[i],
            i === parts.length - 1
              ? ReferenceContext.GENERIC_PARAMETER_TYPE
              : ReferenceContext.NAMESPACE,
            { parentContext },
          ),
      );
      return this.createChainedTypeReference(
        chainNodes,
        typeName,
        location,
        parentContext,
      );
    }
    return new EnhancedSymbolReference(
      typeName,
      location,
      ReferenceContext.GENERIC_PARAMETER_TYPE,
      {
        // resolvedSymbolId set during second-pass resolution
        parentContext,
      },
    );
  }

  /**
   * Create a cast type reference
   */
  static createCastTypeReference(
    typeName: string,
    location: SymbolLocation,
    parentContext?: string,
  ): SymbolReference {
    return new EnhancedSymbolReference(
      typeName,
      location,
      ReferenceContext.CAST_TYPE_REFERENCE,
      {
        // resolvedSymbolId set during second-pass resolution
        parentContext,
      },
    );
  }

  /**
   * Create an instanceof type reference
   */
  static createInstanceOfTypeReference(
    typeName: string,
    location: SymbolLocation,
    parentContext?: string,
  ): SymbolReference {
    return new EnhancedSymbolReference(
      typeName,
      location,
      ReferenceContext.INSTANCEOF_TYPE_REFERENCE,
      {
        // resolvedSymbolId set during second-pass resolution
        parentContext,
      },
    );
  }

  /**
   * Create a complex hierarchical reference from multiple parts
   * e.g., "System.EncodingUtil.urlEncode" -> chain of [System, EncodingUtil, urlEncode]
   */
  static createComplexHierarchicalReference(
    parts: string[],
    locations: SymbolLocation[],
    context: ReferenceContext,
    parentContext?: string,
    isStatic?: boolean,
    access?: 'read' | 'write' | 'readwrite',
  ): SymbolReference {
    if (parts.length === 0) {
      throw new Error('Cannot create hierarchical reference with empty parts');
    }

    if (parts.length === 1) {
      // Single part - no hierarchy needed
      return new EnhancedSymbolReference(parts[0], locations[0], context, {
        // resolvedSymbolId set during second-pass resolution
        parentContext,
        access,
        isStatic,
      });
    }

    // Create the main reference (the last part)
    const mainRef = new EnhancedSymbolReference(
      parts[parts.length - 1],
      locations[locations.length - 1],
      context,
      {
        // resolvedSymbolId set during second-pass resolution
        parentContext,
        access,
        isStatic,
      },
    );

    return mainRef;
  }

  /**
   * Create a chained expression reference
   * Creates the final node (FIELD_ACCESS/METHOD_CALL) with chainNodes property
   * The final node represents the complete chain with all nodes stored in chainNodes array
   */
  static createChainedExpressionReference(
    chainNodes: SymbolReference[],
    chainedExpression: SymbolReference,
    parentContext?: string,
  ): SymbolReference {
    if (chainNodes.length === 0) {
      throw new Error('Chain nodes array cannot be empty');
    }

    // The final node is the last node in the chain
    const finalNode = chainNodes[chainNodes.length - 1];

    // Compute combined location from chain nodes
    const baseLocation = chainNodes[0]?.location;
    const finalLocation = finalNode.location;

    if (!baseLocation || !finalLocation) {
      throw new Error('Chain nodes must have valid locations');
    }

    // Create the final node reference with chainNodes property
    // Use the final node's context (FIELD_ACCESS, METHOD_CALL, etc.)
    const finalRef = new EnhancedSymbolReference(
      chainedExpression.name, // Name contains the full expression
      {
        symbolRange: {
          startLine: baseLocation.symbolRange.startLine,
          startColumn: baseLocation.symbolRange.startColumn,
          endLine: finalLocation.symbolRange.endLine,
          endColumn: finalLocation.symbolRange.endColumn,
        },
        identifierRange: {
          startLine: baseLocation.identifierRange.startLine,
          startColumn: baseLocation.identifierRange.startColumn,
          endLine: finalLocation.identifierRange.endLine,
          endColumn: finalLocation.identifierRange.endColumn,
        },
      },
      finalNode.context, // Use final node's context (FIELD_ACCESS, METHOD_CALL, etc.)
      {
        // resolvedSymbolId set during second-pass resolution
        parentContext,
        access: finalNode.access, // Use final node's access
        isStatic: finalNode.isStatic,
        chainNodes, // Attach chainNodes to final node
      },
    );

    return finalRef;
  }

  /**
   * Create a chained type reference for dotted type names
   * This method handles dotted type references like "System.Url" in type declarations,
   * creating a final node (CLASS_REFERENCE) with chainNodes property
   */
  static createChainedTypeReference(
    chainNodes: SymbolReference[],
    fullTypeName: string,
    location: SymbolLocation,
    parentContext?: string,
  ): SymbolReference {
    if (chainNodes.length === 0) {
      throw new Error('Chain nodes array cannot be empty');
    }

    // The final node is the last node in the chain (should be CLASS_REFERENCE)
    const finalNode = chainNodes[chainNodes.length - 1];

    // Compute combined location from chain nodes or use provided location
    const baseLocation = chainNodes[0]?.location || location;
    const finalLocation = finalNode.location || location;

    if (!baseLocation || !finalLocation) {
      throw new Error('Chain nodes must have valid locations');
    }

    // Create the final node reference with chainNodes property
    const finalRef = new EnhancedSymbolReference(
      fullTypeName, // Name contains the full type name (e.g., "System.Url")
      {
        symbolRange: {
          startLine: baseLocation.symbolRange.startLine,
          startColumn: baseLocation.symbolRange.startColumn,
          endLine: finalLocation.symbolRange.endLine,
          endColumn: finalLocation.symbolRange.endColumn,
        },
        identifierRange: {
          startLine: baseLocation.identifierRange.startLine,
          startColumn: baseLocation.identifierRange.startColumn,
          endLine: finalLocation.identifierRange.endLine,
          endColumn: finalLocation.identifierRange.endColumn,
        },
      },
      finalNode.context, // Use final node's context (typically CLASS_REFERENCE)
      {
        // resolvedSymbolId set during second-pass resolution
        parentContext,
        isStatic: false, // Not static by default
        chainNodes, // Attach chainNodes to final node
      },
    );

    return finalRef;
  }

  /**
   * Create a return type reference for method declarations
   * This handles return types like "System.URL" in method signatures
   */
  static createReturnTypeReference(
    typeName: string,
    location: SymbolLocation,
    parentContext?: string,
    preciseLocations?: SymbolLocation[],
  ): SymbolReference {
    // Check if this is a dotted type name that needs chain resolution
    if (typeName.includes('.')) {
      // For dotted type names, create individual chain nodes
      const parts = this.parseTypeName(typeName);
      const chainNodes: SymbolReference[] = [];

      // Create chain nodes for each part
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        const isLast = i === parts.length - 1;

        // Use precise location if available, otherwise fall back to the base location
        const partLocation =
          preciseLocations && preciseLocations[i]
            ? preciseLocations[i]
            : location;

        const nodeRef = new EnhancedSymbolReference(
          part,
          partLocation,
          isLast
            ? ReferenceContext.CLASS_REFERENCE
            : ReferenceContext.NAMESPACE,
          {
            // resolvedSymbolId set during second-pass resolution
            parentContext,
            semanticContext: { typePosition: true },
          },
        );

        chainNodes.push(nodeRef);
      }

      // Create a chained symbol reference
      return this.createChainedTypeReference(
        chainNodes,
        typeName,
        location,
        parentContext,
      );
    }

    // For simple type names, create a regular return type reference
    return new EnhancedSymbolReference(
      typeName,
      location,
      ReferenceContext.RETURN_TYPE,
      {
        // resolvedSymbolId set during second-pass resolution
        parentContext,
      },
    );
  }

  /**
   * Create a property reference for property names in property declarations
   */
  static createPropertyReference(
    propertyName: string,
    location: SymbolLocation,
  ): SymbolReference {
    return {
      name: propertyName,
      context: ReferenceContext.PROPERTY_REFERENCE,
      location,
      resolvedSymbolId: undefined, // Will be set during second-pass resolution
    };
  }
}
