/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

/**
 * Per-file occurrence classification for renameType (W-23631144).
 *
 * The completeness oracle is the Apex LEXER: every identifier token spelling the
 * type's name (case-insensitive) must be accounted for, either as a type
 * reference to rewrite, as provably something else (a variable, field, method,
 * member leaf), or the file is reported UNSAFE so the rename declines instead of
 * emitting a partial or wrong edit. Parser references supply the semantics
 * (context, symbol binding); the lexer supplies exact token positions, which also
 * discards the parser's mis-ranged duplicate references for qualified forms
 * (`Foo.BAR`, `Foo.getInstance().run()`), whose ranges can span a whole chain or
 * land on a different token.
 */

import {
  ReferenceContext,
  SymbolKind,
  type ApexSymbol,
  type SourceToken,
  type SymbolReference,
  type SymbolTable,
  type TypeSymbol,
} from '@salesforce/apex-lsp-parser-ast';
import type { OccurrenceRange } from '../cursor/cursorResolution';

export type TypeOccurrenceScan = {
  /** Token ranges certain to be references to the type: rewrite these. */
  edits: OccurrenceRange[];
  /**
   * Unqualified chain heads (`Foo.bar`) the parser left unresolved. They are the
   * type unless the workspace has an inheritable non-type member of the same name
   * (`foo.bar()` on an inherited field), which only the caller can know after
   * scanning every file. Rewrite them when that is not the case.
   */
  deferredHeads: OccurrenceRange[];
  /**
   * Nested-type rename only: `Outer.Foo` chain heads (`Outer.Foo.bar()`). They
   * are the inner type unless the outer type has a same-named member or a
   * superclass (`Outer.foo` a static field), which only the declaring file's
   * scan knows (`outerMayHaveMember`). Rewrite them when that is not the case.
   */
  qualifiedHeads: OccurrenceRange[];
  /**
   * Nested-type rename, declaring file only: true when the outer type declares a
   * field/property/method named like the type, or has a superclass that could.
   */
  outerMayHaveMember: boolean;
  /** Reasons this file cannot be renamed safely (empty when safe). */
  unsafe: string[];
  /** True when the file declares a field/property/method named like the type. */
  declaresNonTypeMember: boolean;
  /** True when the file declares a TOP-LEVEL type named like the type. */
  declaresTopLevelType: boolean;
  /**
   * Nested-type rename only: true when the file declares a top-level type named
   * like the target's OUTER type (a duplicate outer outside the declaring file).
   */
  declaresTopLevelOuter: boolean;
  /** True when the file declares a NESTED type named like the type. */
  declaresNestedType: boolean;
  /** True when any type declared in the file has an `extends` superclass. */
  hasSuperclass: boolean;
  /**
   * The type's own identifier and each direct constructor identifier, all
   * rewritten as edits. `null` unless the file declares exactly one top-level
   * type of that name (so the declaration cannot be located unambiguously).
   * For a nested target: `null` unless this is the declaring file and it
   * declares exactly one type of that name, nested directly in the outer type.
   */
  declarations: OccurrenceRange[] | null;
};

/**
 * A nested (inner) type target. Apex allows one level of nesting, so the
 * target's outer type is top-level and unique in the workspace (the caller
 * declines on a duplicate outer).
 */
export type NestedTypeTarget = {
  /** The simple name of the top-level type that declares the target. */
  outerName: string;
  /** Whether the file being scanned is the one declaring the target. */
  isDeclaringFile: boolean;
};

/** A stable identity for a range, for de-duplication and lookups. */
export const rangeKey = (r: OccurrenceRange): string =>
  `${r.startLine}:${r.startColumn}:${r.endLine}:${r.endColumn}`;

type ContextClass = 'type' | 'head' | 'nonType';

/**
 * How a parser reference context bears on a type name. Evaluated per call (not
 * as module-level sets) so importing this module never reads the parser
 * package's enum before it is available.
 */
const classifyContext = (
  context: ReferenceContext,
): ContextClass | undefined => {
  switch (context) {
    // Type-position contexts: unambiguous type references.
    case ReferenceContext.TYPE_DECLARATION:
    case ReferenceContext.CONSTRUCTOR_CALL:
    case ReferenceContext.PARAMETER_TYPE:
    case ReferenceContext.RETURN_TYPE:
    case ReferenceContext.GENERIC_PARAMETER_TYPE:
    case ReferenceContext.CAST_TYPE_REFERENCE:
    case ReferenceContext.INSTANCEOF_TYPE_REFERENCE:
    case ReferenceContext.INHERITANCE:
    case ReferenceContext.INTERFACE_IMPLEMENTATION:
      return 'type';
    // Chain-head contexts: a type, or a same-named non-type, by binding.
    case ReferenceContext.CLASS_REFERENCE:
    case ReferenceContext.CHAIN_STEP:
    case ReferenceContext.NAMESPACE:
      return 'head';
    case ReferenceContext.METHOD_CALL:
    case ReferenceContext.FIELD_ACCESS:
    case ReferenceContext.PROPERTY_REFERENCE:
    case ReferenceContext.VARIABLE_USAGE:
    case ReferenceContext.VARIABLE_DECLARATION:
      return 'nonType';
    default:
      return undefined;
  }
};

/** True for a class, interface or enum symbol kind. */
export const isTypeSymbolKind = (kind: unknown): boolean =>
  kind === SymbolKind.Class ||
  kind === SymbolKind.Interface ||
  kind === SymbolKind.Enum;

type Entry = {
  ref: SymbolReference;
  chainIndex: number | null;
  /** The chain this entry is a node of (when `chainIndex` is set). */
  chain?: readonly SymbolReference[];
};

/** A constructor's parent is the type's block scope whose parent is the type. */
const isDirectMemberOf = (
  symbols: readonly ApexSymbol[],
  member: ApexSymbol,
  typeId: string,
): boolean => {
  if (!member.parentId) return false;
  if (member.parentId === typeId) return true;
  const parent = symbols.find((s) => s.id === member.parentId);
  return parent?.kind === SymbolKind.Block && parent.parentId === typeId;
};

/**
 * The type lexically containing `symbol` in its own file table (walking
 * `parentId` through block scopes), or `undefined` when there is none.
 */
const containingTypeIn = (
  symbolById: ReadonlyMap<string, ApexSymbol>,
  symbol: ApexSymbol,
): ApexSymbol | undefined => {
  let parentId = symbol.parentId;
  for (let depth = 0; parentId && depth < 64; depth++) {
    const parent = symbolById.get(parentId);
    if (!parent) return undefined;
    if (isTypeSymbolKind(parent.kind)) return parent;
    parentId = parent.parentId;
  }
  return undefined;
};

/**
 * Classify every identifier token named `typeName` in one parsed file.
 *
 * Without `nested`, the target is a top-level type and any nested type of the
 * same name makes the file unsafe. With `nested`, the target is the inner type
 * `outerName.typeName`: in the declaring file unqualified uses are the target
 * (an inner type shadows a same-named top-level type inside its outer type);
 * elsewhere only `outerName.typeName` is, and an unqualified use in a file whose
 * types inherit from something is unsafe (it could reach the inner type through
 * inheritance, which a per-file parse cannot rule out).
 *
 * @param allTokens The file's lexer tokens from the compile (`collectTokens`), or
 *   `null` when none were recorded (the scan then declines as unsafe).
 */
export function scanTypeOccurrences(
  table: SymbolTable,
  allTokens: readonly SourceToken[] | null,
  typeName: string,
  nested?: NestedTypeTarget,
): TypeOccurrenceScan {
  const result: TypeOccurrenceScan = {
    edits: [],
    deferredHeads: [],
    qualifiedHeads: [],
    outerMayHaveMember: false,
    unsafe: [],
    declaresNonTypeMember: false,
    declaresTopLevelType: false,
    declaresTopLevelOuter: false,
    declaresNestedType: false,
    hasSuperclass: false,
    declarations: null,
  };
  const lower = typeName.toLowerCase();
  const outerLower = nested?.outerName.toLowerCase();

  const symbols = table.getAllSymbols();
  const symbolById = new Map(symbols.map((s) => [s.id, s]));
  const topLevelTypes: ApexSymbol[] = [];
  const typesNamed: ApexSymbol[] = [];
  const constructors: ApexSymbol[] = [];
  for (const s of symbols) {
    if (isTypeSymbolKind(s.kind)) {
      if ((s as TypeSymbol).superClass) result.hasSuperclass = true;
      if (
        outerLower !== undefined &&
        s.parentId == null &&
        s.name?.toLowerCase() === outerLower
      ) {
        result.declaresTopLevelOuter = true;
      }
    }
    if (s.name?.toLowerCase() !== lower) continue;
    if (s.kind === SymbolKind.Constructor) constructors.push(s);
    if (isTypeSymbolKind(s.kind)) {
      typesNamed.push(s);
      if (s.parentId == null) {
        result.declaresTopLevelType = true;
        if (s.location?.identifierRange) topLevelTypes.push(s);
      } else {
        result.declaresNestedType = true;
        if (!nested) {
          result.unsafe.push(
            `a nested type named '${typeName}' is declared, so references cannot be told apart`,
          );
        }
      }
    } else if (
      s.kind === SymbolKind.Field ||
      s.kind === SymbolKind.Property ||
      s.kind === SymbolKind.Method
    ) {
      result.declaresNonTypeMember = true;
    }
  }

  const declarationsOf = (type: ApexSymbol): OccurrenceRange[] => [
    type.location.identifierRange,
    ...constructors
      .filter(
        (c) =>
          c.location?.identifierRange && isDirectMemberOf(symbols, c, type.id),
      )
      .map((c) => c.location.identifierRange),
  ];
  if (!nested) {
    if (topLevelTypes.length === 1) {
      result.declarations = declarationsOf(topLevelTypes[0]);
    }
  } else if (nested.isDeclaringFile) {
    if (typesNamed.length > 1) {
      result.unsafe.push(
        `more than one type named '${typeName}' is declared, so references cannot be told apart`,
      );
    } else if (typesNamed.length === 1) {
      const type = typesNamed[0];
      const outer = containingTypeIn(symbolById, type);
      if (
        type.location?.identifierRange &&
        outer !== undefined &&
        outer.parentId == null &&
        outer.name?.toLowerCase() === outerLower
      ) {
        result.declarations = declarationsOf(type);
        result.outerMayHaveMember =
          !!(outer as TypeSymbol).superClass ||
          symbols.some(
            (s) =>
              s.name?.toLowerCase() === lower &&
              (s.kind === SymbolKind.Field ||
                s.kind === SymbolKind.Property ||
                s.kind === SymbolKind.Method) &&
              isDirectMemberOf(symbols, s, outer.id),
          );
      }
    }
  }
  const targetTypeId =
    nested?.isDeclaringFile && result.declarations
      ? typesNamed[0].id
      : undefined;

  const tokens =
    allTokens === null
      ? null
      : allTokens.filter((t) => t.text.toLowerCase() === lower);
  if (tokens === null) {
    result.unsafe.push('the file could not be tokenized');
    return result;
  }
  if (tokens.length === 0) return result;

  // Index same-named parser references, and declarations that are not the
  // target (non-type symbols, other types), by token range.
  const refsAt = new Map<string, Entry[]>();
  const addRef = (
    ref: SymbolReference,
    chainIndex: number | null,
    chain?: readonly SymbolReference[],
  ): void => {
    if (ref.name?.toLowerCase() !== lower) return;
    const ir = ref.location?.identifierRange;
    if (!ir) return;
    const k = rangeKey(ir);
    const list = refsAt.get(k) ?? [];
    list.push({ ref, chainIndex, chain });
    refsAt.set(k, list);
  };
  for (const ref of table.getAllReferences()) {
    addRef(ref, null);
    const chain = ref.chainNodes ?? [];
    chain.forEach((c, i) => addRef(c, i, chain));
  }
  const otherDeclAt = new Set<string>();
  for (const s of symbols) {
    if (s.name?.toLowerCase() !== lower || isTypeSymbolKind(s.kind)) continue;
    if (s.kind === SymbolKind.Constructor || s.kind === SymbolKind.Block) {
      continue;
    }
    const ir = s.location?.identifierRange;
    if (ir) otherDeclAt.add(rangeKey(ir));
  }
  const seeds = new Set((result.declarations ?? []).map(rangeKey));
  // Same-named type and constructor declarations that are NOT the target's
  // (another file's own inner type): declarations of a different type. In
  // top-level mode any such type already made the file unsafe above.
  for (const s of [...typesNamed, ...constructors]) {
    const ir = s.location?.identifierRange;
    if (ir && !seeds.has(rangeKey(ir))) otherDeclAt.add(rangeKey(ir));
  }

  // `Outer.Foo` with the chain head naming the target's outer type and not
  // bound to a non-type symbol in this file (a variable spelled like Outer).
  const isQualifiedByOuter = (e: Entry): boolean => {
    const head = e.chain?.[0];
    if (e.chainIndex !== 1 || head?.name?.toLowerCase() !== outerLower) {
      return false;
    }
    const id = (head as { resolvedSymbolId?: string }).resolvedSymbolId;
    const bound = id ? symbolById.get(id) : undefined;
    return !bound || isTypeSymbolKind(bound.kind);
  };

  for (const token of tokens) {
    const k = rangeKey(token);
    if (seeds.has(k)) {
      result.edits.push(token);
      continue;
    }
    const entries = refsAt.get(k) ?? [];

    // Bound to a non-type symbol (local, parameter, field …): not the type.
    const boundNonTypes = entries.flatMap((e) => {
      const id = (e.ref as { resolvedSymbolId?: string }).resolvedSymbolId;
      const bound = id ? symbolById.get(id) : undefined;
      return bound && !isTypeSymbolKind(bound.kind) ? [bound] : [];
    });
    if (boundNonTypes.length > 0 || otherDeclAt.has(k)) {
      // Apex names are case-insensitive, so `Foo foo = Foo.make();` binds the
      // `Foo` head to the local `foo`. A token spelled exactly like the type but
      // bound to a differently spelled variable is the parser guessing between
      // the type and the variable; renaming either way risks a partial edit.
      if (
        token.text === typeName &&
        boundNonTypes.some((b) => b.name !== token.text)
      ) {
        result.unsafe.push(
          `'${typeName}' at ${token.startLine}:${token.startColumn} could be the type or a same-named variable`,
        );
      }
      continue;
    }

    // Type-position contexts are unambiguous and chain heads are the type unless
    // bound otherwise; either, when qualified (`ns.Foo`, `Outer.Foo`), may name a
    // different type.
    // A chain node built from a pure type position (`Outer.Foo fld;`, a
    // parameter / return / cast / for-each type, `Outer.Foo.class`) can only be
    // a type or namespace segment, never a member of `Outer` — so it is a
    // certain type reference, not a deferred chain head (W-25371142).
    const classOf = (e: Entry): ContextClass | undefined =>
      e.ref.semanticContext?.typePosition
        ? 'type'
        : classifyContext(e.ref.context);
    const ofClass = (c: ContextClass): Entry[] =>
      entries.filter((e) => classOf(e) === c);
    const typeEntries = ofClass('type');
    const group = typeEntries.length > 0 ? typeEntries : ofClass('head');
    if (group.length > 0) {
      const isType = typeEntries.length > 0;
      const qualified = group.filter((e) => (e.chainIndex ?? 0) > 0);
      if (qualified.length > 0) {
        if (nested && qualified.every(isQualifiedByOuter)) {
          // `Outer.Foo`: a type position is certainly the inner type; a chain
          // head (`Outer.Foo.bar()`) is unless Outer has a same-named member.
          (isType ? result.edits : result.qualifiedHeads).push(token);
        } else {
          result.unsafe.push(
            `qualified ${isType ? 'type ' : ''}reference at ` +
              `${token.startLine}:${token.startColumn}`,
          );
        }
      } else if (nested && !nested.isDeclaringFile) {
        // Outside the declaring file an unqualified name is not the inner
        // type, unless the file's own type inherits it.
        if (typesNamed.length === 0 && result.hasSuperclass) {
          result.unsafe.push(
            `'${typeName}' at ${token.startLine}:${token.startColumn} could ` +
              `be '${nested.outerName}.${typeName}' reached through inheritance`,
          );
        }
      } else if (
        targetTypeId !== undefined &&
        group.some((e) => {
          const id = (e.ref as { resolvedSymbolId?: string }).resolvedSymbolId;
          const bound = id ? symbolById.get(id) : undefined;
          return !!bound && bound.id !== targetTypeId;
        })
      ) {
        result.unsafe.push(
          `'${typeName}' at ${token.startLine}:${token.startColumn} resolves ` +
            'to a different type',
        );
      } else {
        (isType ? result.edits : result.deferredHeads).push(token);
      }
      continue;
    }

    // A bare variable, member leaf or call that happens to share the spelling.
    if (ofClass('nonType').length > 0) continue;

    result.unsafe.push(
      `unclassified '${typeName}' token at ${token.startLine}:${token.startColumn}`,
    );
  }
  return result;
}

/** True when any two ranges overlap (a sign of conflicting edit sources). */
export function hasOverlappingRanges(
  ranges: readonly OccurrenceRange[],
): boolean {
  const sorted = [...ranges].sort(
    (a, b) => a.startLine - b.startLine || a.startColumn - b.startColumn,
  );
  for (let i = 1; i < sorted.length; i++) {
    const p = sorted[i - 1];
    const c = sorted[i];
    if (
      c.startLine < p.endLine ||
      (c.startLine === p.endLine && c.startColumn < p.endColumn)
    ) {
      return true;
    }
  }
  return false;
}

/** True when `table` declares any non-block symbol named `name` (case-insensitive). */
export function declaresSymbolNamed(table: SymbolTable, name: string): boolean {
  const lower = name.toLowerCase();
  return table
    .getAllSymbols()
    .some(
      (sym) =>
        sym.kind !== SymbolKind.Block && sym.name?.toLowerCase() === lower,
    );
}
