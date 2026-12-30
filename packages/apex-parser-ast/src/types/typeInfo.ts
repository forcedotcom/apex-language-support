/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { Namespace, Namespaces } from '../namespace/NamespaceUtils';

/**
 * Interface representing information about an Apex type
 */
export interface TypeInfo {
  /** The fully qualified name of the type */
  name: string;

  /** If this is an array type */
  isArray: boolean;

  /** If this is a collection type (List, Set, Map) */
  isCollection: boolean;

  /** If this is a primitive type (Integer, String, Boolean, etc.) */
  isPrimitive: boolean;

  /**
   * True for types that come from the standard Apex library (primitives, collections, System types).
   * Prefer {@link isStandardLibraryTypeInfo} when you need resolvedSymbol / apexlib URIs.
   */
  isBuiltIn?: boolean;

  /** The namespace if applicable */
  namespace?: Namespace;

  /** Generic type parameters if applicable */
  typeParameters?: TypeInfo[];

  /** For Map types, the key type */
  keyType?: TypeInfo;

  /** Original type string as seen in source code */
  originalTypeString: string;

  /**
   * Resolved type if this is a type reference
   * e.g., if there's a type alias or inner class reference
   */
  resolvedType?: TypeInfo;

  /** Source location information */
  location?: {
    startLine: number;
    startColumn: number;
    endLine: number;
    endColumn: number;
  };

  /**
   * Indicates if namespace resolution is needed for this type
   * This is true when the type name is ambiguous or requires
   * runtime resolution based on context
   */
  needsNamespaceResolution?: boolean;

  /**
   * Resolved symbol after namespace resolution
   * This is set by the NamespaceResolutionService during deferred resolution
   */
  resolvedSymbol?: any;

  /**
   * Confidence level of the resolution (0-1)
   * This is set by the NamespaceResolutionService during deferred resolution
   */
  resolutionConfidence?: number;

  /**
   * Reference ID of the TYPE_DECLARATION reference that represents this type
   * This links the variable/field/property/parameter to its type reference
   * Set during symbol collection when the TYPE_DECLARATION reference is created
   */
  typeReferenceId?: string;

  /**
   * Get the namespace of this type
   */
  getNamespace(): Namespace | null;
}

/**
 * Installs the runtime namespace accessor without making it part of a worker
 * payload. TypeInfo is parser-owned data, while this method is a local runtime
 * convenience that structured clone cannot transport.
 */
export function withTypeInfoNamespaceAccessor<
  T extends Omit<TypeInfo, 'getNamespace'>,
>(typeInfo: T, getNamespace: () => Namespace | null): TypeInfo {
  Object.defineProperty(typeInfo, 'getNamespace', {
    value: getNamespace,
    enumerable: false,
  });
  return typeInfo as unknown as TypeInfo;
}

/** Restores the local runtime accessor after a parser DTO crosses a worker boundary. */
export function rehydrateTypeInfoNamespaceAccessor(
  typeInfo: TypeInfo,
): TypeInfo {
  const namespace = typeInfo.namespace as unknown;
  if (
    namespace &&
    !(namespace instanceof Namespace) &&
    typeof namespace === 'object' &&
    'global' in namespace &&
    'module' in namespace &&
    typeof namespace.global === 'string' &&
    typeof namespace.module === 'string'
  ) {
    typeInfo.namespace = Namespaces.create(namespace.global, namespace.module);
  }
  if (!Object.hasOwn(typeInfo, 'getNamespace')) {
    Object.defineProperty(typeInfo, 'getNamespace', {
      value: () => typeInfo.namespace ?? null,
      enumerable: false,
    });
  }
  if (typeInfo.typeParameters) {
    typeInfo.typeParameters.forEach(rehydrateTypeInfoNamespaceAccessor);
  }
  if (typeInfo.keyType) rehydrateTypeInfoNamespaceAccessor(typeInfo.keyType);
  if (typeInfo.resolvedType) {
    rehydrateTypeInfoNamespaceAccessor(typeInfo.resolvedType);
  }
  return typeInfo;
}

/**
 * Helper function to create a TypeInfo object for a primitive type
 */
export function createPrimitiveType(name: string): TypeInfo {
  return withTypeInfoNamespaceAccessor(
    {
      name,
      isArray: false,
      isCollection: false,
      isPrimitive: true,
      isBuiltIn: true, // Primitive types are built-in
      originalTypeString: name,
    },
    () => null,
  );
}

/**
 * Helper function to create a TypeInfo object for a collection type
 */
export function createCollectionType(
  name: string,
  typeParameters: TypeInfo[] = [],
): TypeInfo {
  return withTypeInfoNamespaceAccessor(
    {
      name,
      isArray: false,
      isCollection: true,
      isPrimitive: false,
      isBuiltIn: true, // List, Set, Map are built-in types
      typeParameters,
      originalTypeString: buildTypeString(name, typeParameters),
    },
    () => null,
  );
}

/**
 * Helper function to create a TypeInfo object for an array type
 */
export function createArrayType(elementType: TypeInfo): TypeInfo {
  return withTypeInfoNamespaceAccessor(
    {
      name: `${elementType.name}[]`,
      isArray: true,
      isCollection: false,
      isPrimitive: false,
      isBuiltIn: elementType.isBuiltIn, // Arrays of built-in types are also built-in
      typeParameters: [elementType],
      originalTypeString: `${elementType.originalTypeString}[]`,
    },
    () => elementType.getNamespace(),
  );
}

/**
 * Helper function to create a TypeInfo object for a Map type
 */
export function createMapType(
  keyType: TypeInfo,
  valueType: TypeInfo,
): TypeInfo {
  return withTypeInfoNamespaceAccessor(
    {
      name: 'Map',
      isArray: false,
      isCollection: true,
      isPrimitive: false,
      isBuiltIn: true, // Map is a built-in type
      keyType,
      typeParameters: [valueType],
      originalTypeString: `Map<${keyType.originalTypeString}, ${valueType.originalTypeString}>`,
    },
    () => null,
  );
}

/**
 * Helper function to build type string with generics
 */
/** True if the type is standard library (legacy isBuiltIn flag or resolved apexlib symbol). */
export function isStandardLibraryTypeInfo(type: TypeInfo | undefined): boolean {
  if (!type) return false;
  if (type.isBuiltIn) return true;
  const sym = type.resolvedSymbol as { fileUri?: string } | undefined;
  return !!sym?.fileUri?.startsWith('apexlib://');
}

function buildTypeString(
  baseName: string,
  typeParameters: TypeInfo[] = [],
): string {
  if (typeParameters.length === 0) {
    return baseName;
  }

  const typeArgs = typeParameters.map((t) => t.originalTypeString).join(', ');
  return `${baseName}<${typeArgs}>`;
}
