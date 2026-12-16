/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

/**
 * Cursor / occurrence resolution substrate: given a cursor position over an
 * already-loaded symbol table, resolve the symbol under it, classify a
 * reference, locate a declaration, scan occurrence candidates, and disambiguate
 * declaration ranges from a standalone parse.
 *
 * These operate on the symbol manager passed in (svc) and pure parse data — no
 * enrichment, service-acquisition or cross-file query dependencies — so this is
 * a mid-layer module that both the references and rename services import.
 */

import {
  CompilerService,
  FullSymbolCollectorListener,
  ReferenceContext,
  SymbolKind,
  SymbolTable,
  findOccurrencesInFile,
  isExplicitTypeReferenceContext,
  type ApexSymbol,
  type ISymbolManager,
  type SymbolReference,
} from '@salesforce/apex-lsp-parser-ast';
import { getLogger } from '@salesforce/apex-lsp-shared';

/** The slice of the request services that cursor resolution reads. */
export type SymbolManagerHost = { readonly symbolManager: ISymbolManager };

type ParserPosition = { line: number; character: number };

type CursorReference = SymbolReference & {
  _originalChainedRef?: SymbolReference;
  _chainNode?: SymbolReference;
};

const positionInIdentifierRange = (
  position: ParserPosition,
  reference: SymbolReference,
): boolean => positionInRange(position, reference.location?.identifierRange);

const positionInRange = (
  position: ParserPosition,
  range:
    | {
        startLine: number;
        startColumn: number;
        endLine: number;
        endColumn: number;
      }
    | undefined,
): boolean => {
  if (!range) return false;
  if (position.line < range.startLine || position.line > range.endLine) {
    return false;
  }
  if (
    position.line === range.startLine &&
    position.character < range.startColumn
  ) {
    return false;
  }
  return !(
    position.line === range.endLine && position.character > range.endColumn
  );
};

const identifierRangeSize = (reference: SymbolReference): number => {
  const range = reference.location.identifierRange;
  return (
    (range.endLine - range.startLine) * 1_000_000 +
    range.endColumn -
    range.startColumn
  );
};

export const referenceIdentity = (reference: SymbolReference): string =>
  [
    reference.name.toLowerCase(),
    String(reference.context),
    reference.resolvedSymbolId ?? '',
    reference.resolvedTypeId ?? '',
  ].join('\u001f');

/**
 * Select the parser reference whose own identifier token contains the cursor.
 * `getReferencesAtPosition` also returns enclosing chain references and
 * synthetic chain nodes, so array order is not semantic. A resolved identity
 * wins over unresolved duplicates at the same narrowest range. Conflicting
 * identities remain ambiguous rather than selecting whichever was inserted
 * first.
 */
export function exactCursorReference(
  references: readonly SymbolReference[],
  position: ParserPosition,
): { reference: CursorReference | null; ambiguous: boolean } {
  const exact = references.filter((reference) =>
    positionInIdentifierRange(position, reference),
  );
  if (exact.length === 0) return { reference: null, ambiguous: false };

  const smallest = Math.min(...exact.map(identifierRangeSize));
  const narrowest = exact.filter(
    (reference) => identifierRangeSize(reference) === smallest,
  ) as CursorReference[];
  const resolvedIds = new Set(
    narrowest
      .map((reference) => reference.resolvedSymbolId)
      .filter((id): id is string => Boolean(id)),
  );
  if (resolvedIds.size > 1) return { reference: null, ambiguous: true };
  if (resolvedIds.size === 1) {
    const resolvedId = [...resolvedIds][0];
    return {
      reference:
        narrowest.find(
          (reference) => reference.resolvedSymbolId === resolvedId,
        ) ?? null,
      ambiguous: false,
    };
  }

  const identities = new Set(narrowest.map(referenceIdentity));
  if (identities.size > 1) return { reference: null, ambiguous: true };
  return { reference: narrowest[0] ?? null, ambiguous: false };
}

const namespaceText = (symbol: ApexSymbol): string => {
  if (typeof symbol.namespace === 'string') return symbol.namespace;
  return symbol.namespace?.toString?.() ?? '';
};

const leafName = (name: string): string =>
  name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : name;

/** Chain nodes strictly before the selected member, in source order. */
const chainPrefix = (reference: CursorReference): SymbolReference[] => {
  const chain = reference._originalChainedRef?.chainNodes;
  if (!chain?.length) return [];

  const selected = reference._chainNode ?? reference;
  const selectedRange = selected.location.identifierRange;
  const index = chain.findIndex((node) => {
    const range = node.location.identifierRange;
    return (
      node.name.toLowerCase() === selected.name.toLowerCase() &&
      range.startLine === selectedRange.startLine &&
      range.startColumn === selectedRange.startColumn &&
      range.endLine === selectedRange.endLine &&
      range.endColumn === selectedRange.endColumn
    );
  });
  return index <= 0 ? [] : chain.slice(0, index);
};

/** The chain node before the selected member, or undefined for a head/non-chain. */
const chainReceiver = (
  reference: CursorReference,
): SymbolReference | undefined => chainPrefix(reference).at(-1);

const referenceOwnerIds = (reference: CursorReference): Set<string> => {
  const ownerIds = new Set<string>();
  const receiver = chainReceiver(reference);
  if (!receiver) return ownerIds;
  if (receiver.resolvedTypeId) ownerIds.add(receiver.resolvedTypeId);
  if (receiver.resolvedSymbolId) ownerIds.add(receiver.resolvedSymbolId);
  return ownerIds;
};

// Resolved on first use, not at module load, so importing this module never
// depends on the parser package's exports being available yet.
let nonTypeKinds: ReadonlySet<unknown> | undefined;
/** Symbol kinds that can never be the target of a type-context reference. */
const getNonTypeKinds = (): ReadonlySet<unknown> =>
  (nonTypeKinds ??= new Set<SymbolKind>([
    SymbolKind.Field,
    SymbolKind.Property,
    SymbolKind.Variable,
    SymbolKind.Parameter,
    SymbolKind.Method,
    SymbolKind.EnumValue,
    SymbolKind.Block,
  ]));

async function resolveReferenceSymbol(
  svc: SymbolManagerHost,
  reference: CursorReference,
): Promise<ApexSymbol | null> {
  if (reference.resolvedSymbolId) {
    const resolved = await svc.symbolManager.getSymbol(
      reference.resolvedSymbolId,
    );
    if (resolved) return resolved;
  }

  const qualifiedName = reference.name.includes('.')
    ? reference.name
    : undefined;
  if (qualifiedName) {
    const exactFqn = await svc.symbolManager.findSymbolByFQN(qualifiedName);
    if (exactFqn) return exactFqn;
  }

  const leaf = leafName(reference.name);
  let candidates = await svc.symbolManager.findSymbolByName(leaf);

  if (qualifiedName) {
    const qualifier = qualifiedName.slice(0, qualifiedName.lastIndexOf('.'));
    candidates = candidates.filter(
      (candidate) =>
        candidate.fqn?.toLowerCase() === qualifiedName.toLowerCase() ||
        namespaceText(candidate).toLowerCase() === qualifier.toLowerCase(),
    );
  }

  // The name index is case-insensitive and spans every kind, so a type token
  // (`List<PropT>`) whose declaring type is not loaded would otherwise match a
  // same-named member (`propT`). Where the parser established that the token
  // names a type, a member or local is never its target (W-25227672).
  if (isExplicitTypeReferenceContext(reference.context)) {
    candidates = candidates.filter(
      (candidate) => !getNonTypeKinds().has(candidate.kind),
    );
  }

  const ownerIds = referenceOwnerIds(reference);
  if (ownerIds.size > 0) {
    candidates = candidates.filter(
      (candidate) => candidate.parentId && ownerIds.has(candidate.parentId),
    );
  }

  return candidates.length === 1 ? candidates[0] : null;
}

const TYPE_KINDS = new Set(['class', 'interface', 'enum']);

const sameRange = (
  a: OccurrenceRange | undefined,
  b: OccurrenceRange | undefined,
): boolean =>
  !!a &&
  !!b &&
  a.startLine === b.startLine &&
  a.startColumn === b.startColumn &&
  a.endLine === b.endLine &&
  a.endColumn === b.endColumn;

/**
 * Call-site arity of the selected METHOD_CALL reference (W-24093717). The
 * parser records `argumentCount` on at least one of the duplicate references at
 * the call token, or on the synthetic chain node behind it. Exactly one distinct value is the arity; none is unknown
 * (`undefined`); conflicting values are ambiguous (`null`).
 */
function callArityAt(
  references: readonly SymbolReference[],
  selected: CursorReference,
): number | null | undefined {
  const range = selected.location.identifierRange;
  const values = new Set<number>();
  for (const ref of references as readonly CursorReference[]) {
    if (!sameRange(ref.location?.identifierRange, range)) continue;
    // `_originalChainedRef` is the WHOLE chain, whose argumentCount is the
    // LAST call's, so it must never supply the arity of a member node.
    for (const candidate of [ref, ref._chainNode]) {
      if (typeof candidate?.argumentCount === 'number') {
        values.add(candidate.argumentCount);
      }
    }
  }
  if (values.size > 1) return null;
  return values.size === 1 ? [...values][0] : undefined;
}

/**
 * True when a precise-resolver method guess is backed by a RESOLVED receiver
 * type: the receiver's declared type (from its resolved variable/field/method
 * symbol, or its own name for a type qualifier) names a loaded type that is, or
 * inherits from, the guessed method's declaring type. An unknown receiver type
 * makes the precise resolver guess any same-named method, so it is not
 * trusted. A call with no chain receiver (implicit `this`) is accepted.
 */
async function receiverTypeBacksMethod(
  svc: SymbolManagerHost,
  references: readonly SymbolReference[],
  selected: CursorReference,
  method: ApexSymbol,
): Promise<boolean> {
  // The selected duplicate may not be the one carrying the chain; the chain
  // holder is whichever reference at the same token has it.
  const holder = (references as readonly CursorReference[]).find(
    (ref) =>
      ref._originalChainedRef &&
      sameRange(
        ref.location?.identifierRange,
        selected.location.identifierRange,
      ),
  );
  const chainHolder = holder ?? selected;
  const prefix = chainPrefix(chainHolder);
  const receiver = prefix.at(-1);
  if (!receiver) return true;
  if (receiver.context === ReferenceContext.KEYWORD_USAGE) return true;
  const owner = await svc.symbolManager.getContainingType(method);
  if (!owner) return false;

  // A resolved type id (when the parser stamped one) is an exact identity.
  let exactType: ApexSymbol | null = null;
  let qualified: string | undefined;
  if (receiver.resolvedTypeId) {
    exactType = await svc.symbolManager.getSymbol(receiver.resolvedTypeId);
  }
  if (!exactType && receiver.resolvedSymbolId) {
    const symbol = await svc.symbolManager.getSymbol(receiver.resolvedSymbolId);
    const typed = symbol as {
      type?: { name?: string; originalTypeString?: string };
      returnType?: { name?: string; originalTypeString?: string };
    } | null;
    const declared = typed?.type ?? typed?.returnType;
    // The written type (`OuterB.Dup`) keeps the qualifier that `name` drops.
    qualified = declared?.originalTypeString || declared?.name;
  } else if (
    !exactType &&
    (receiver.context === ReferenceContext.CHAIN_STEP ||
      receiver.context === ReferenceContext.CLASS_REFERENCE)
  ) {
    // A type qualifier chain `OuterA.Dup.area()`: the receiver node is only
    // `Dup`; the qualifier is the preceding nodes.
    qualified = prefix.map((node) => node.name).join('.');
  }

  let receiverType: ApexSymbol | undefined;
  if (exactType) {
    receiverType = exactType;
  } else {
    if (!qualified) return false;
    const wanted = qualified.replace(/<.*$/s, '').toLowerCase();
    const sameLeaf = (
      await svc.symbolManager.findSymbolByName(leafName(wanted))
    ).filter((c) => TYPE_KINDS.has(String(c.kind).toLowerCase()));
    const matches = new Map<string, ApexSymbol>();
    for (const c of sameLeaf) {
      if (typeMatchesQualifiedName(c, wanted)) matches.set(c.id, c);
    }
    // Several loaded types for the name (or none) cannot be told apart from
    // symbol data, so fail closed rather than guess.
    if (matches.size !== 1) return false;
    receiverType = [...matches.values()][0];
  }
  if (receiverType.id === owner.id) return true;
  const supers = await svc.symbolManager.findSupertypes(receiverType);
  return supers.some((t) => t.id === owner.id);
}

/**
 * True when `wanted` (lower-case, possibly dotted) names `type`: it equals the
 * type's fully qualified name, with or without the type's namespace prefix.
 * An unqualified `wanted` matches a top-level type only; an inner type must be
 * written qualified.
 */
function typeMatchesQualifiedName(type: ApexSymbol, wanted: string): boolean {
  const fqn = (type.fqn ?? type.name).toLowerCase();
  if (wanted === fqn) return true;
  const ns = (type as { namespace?: unknown }).namespace;
  const nsName = (
    typeof ns === 'string' ? ns : (ns as { name?: string } | null)?.name
  )?.toLowerCase();
  return (
    !!nsName && (wanted === `${nsName}.${fqn}` || fqn === `${nsName}.${wanted}`)
  );
}

/**
 * The resolver may bind a call to the first same-named method in the owning
 * type regardless of call arity. Re-pick the overload whose parameter count
 * equals the call's argument count: first among the declaring type's own
 * overloads, then (when it has none of that arity) among its supertypes,
 * transitively and nearest-first, so a call to an inherited overload binds the
 * ancestor's method rather than the subtype's wrong-arity one. Several
 * same-arity overloads at the chosen level return the first in declaration
 * order (the data owner reports `targetArityAmbiguous`, so a rename of such an
 * untyped call still declines). No same-arity method anywhere in the hierarchy
 * returns null rather than a wrong overload.
 */
async function refineMethodByArity(
  svc: SymbolManagerHost,
  method: ApexSymbol,
  arity: number | undefined,
): Promise<ApexSymbol | null> {
  if (arity === undefined || method.kind !== 'method') return method;
  const parameterCount = (m: ApexSymbol): number =>
    (m as { parameters?: unknown[] }).parameters?.length ?? 0;
  if (parameterCount(method) === arity) return method;
  const type = await svc.symbolManager.getContainingType(method);
  if (!type) return null;
  const sameName = (
    await svc.symbolManager.findSymbolByName(method.name)
  ).filter((c) => c.kind === 'method' && parameterCount(c) === arity);
  if (sameName.length === 0) return null;
  const owners = new Map<string, string | undefined>();
  for (const candidate of sameName) {
    owners.set(
      candidate.id,
      (await svc.symbolManager.getContainingType(candidate))?.id,
    );
  }
  const hierarchy = [type, ...(await svc.symbolManager.findSupertypes(type))];
  for (const level of hierarchy) {
    const matches = sameName.filter((c) => owners.get(c.id) === level.id);
    if (matches.length > 0) return matches[0];
  }
  return null;
}

/**
 * Resolve a declaration or the exact parser reference under the cursor, and
 * also return the exact reference that was selected (null for a declaration
 * cursor or an ambiguous cursor) so callers that need the reference's token
 * range do not repeat the reference lookup.
 */
export async function resolveCursorSymbolAndReference(
  svc: SymbolManagerHost,
  uri: string,
  position: ParserPosition,
): Promise<{ symbol: ApexSymbol | null; reference: SymbolReference | null }> {
  const resolved = await resolveCursorSymbolAndReferenceByIdentity(
    svc,
    uri,
    position,
  );
  if (!resolved.symbol) return resolved;
  const symbol = await disambiguateDuplicateId(
    svc,
    uri,
    position,
    resolved.symbol,
  );
  return symbol === resolved.symbol ? resolved : { ...resolved, symbol };
}

/**
 * Member symbol ids for a nested type are built from the class-body block
 * scope, not the full owner path, so two same-leaf nested types in one file
 * (not compilable Apex, but accepted by the parser) give their same-named
 * members IDENTICAL ids and an id lookup returns whichever came first. When a
 * symbol's id is shared inside its own file, pick the duplicate the CURSOR
 * actually denotes from parse ranges only: the one whose identifier token
 * contains the cursor, else the one whose nearest enclosing type body does.
 * Anything else, including a usage from another file, FAILS CLOSED (null) so
 * no rename or reference is ever attributed to the wrong type.
 */
async function disambiguateDuplicateId(
  svc: SymbolManagerHost,
  uri: string,
  position: ParserPosition,
  symbol: ApexSymbol,
): Promise<ApexSymbol | null> {
  const table = await svc.symbolManager.getSymbolTableForFile(symbol.fileUri);
  if (!table) return symbol;
  const duplicates = table.getAllSymbols().filter((s) => s.id === symbol.id);
  if (duplicates.length <= 1) return symbol;
  if (symbol.fileUri !== uri) return null;

  const byDeclaration = duplicates.filter((s) =>
    positionInRange(position, s.location?.identifierRange),
  );
  if (byDeclaration.length === 1) return byDeclaration[0];

  const enclosingTypeBody = (s: ApexSymbol) => {
    let parentId = s.parentId;
    for (let hops = 0; parentId && hops < 50; hops++) {
      const parent = table.getSymbolById(parentId);
      if (!parent) return undefined;
      if (TYPE_KINDS.has(String(parent.kind).toLowerCase())) {
        return parent.location?.symbolRange;
      }
      parentId = parent.parentId;
    }
    return undefined;
  };
  const byOwner = duplicates.filter((s) =>
    positionInRange(position, enclosingTypeBody(s)),
  );
  return byOwner.length === 1 ? byOwner[0] : null;
}

async function resolveCursorSymbolAndReferenceByIdentity(
  svc: SymbolManagerHost,
  uri: string,
  position: ParserPosition,
): Promise<{ symbol: ApexSymbol | null; reference: SymbolReference | null }> {
  const references = await svc.symbolManager.getReferencesAtPosition(
    uri,
    position,
  );
  const selected = exactCursorReference(references ?? [], position);
  if (selected.ambiguous) return { symbol: null, reference: null };
  if (selected.reference) {
    const reference = selected.reference;
    const isCall = reference.context === ReferenceContext.METHOD_CALL;
    let arity: number | undefined;
    if (isCall) {
      const found = callArityAt(references ?? [], reference);
      // Conflicting arities at the call token: stay ambiguous.
      if (found === null) return { symbol: null, reference };
      arity = found;
    }
    const finish = async (
      symbol: ApexSymbol,
    ): Promise<{ symbol: ApexSymbol | null; reference: SymbolReference }> => ({
      symbol: isCall ? await refineMethodByArity(svc, symbol, arity) : symbol,
      reference,
    });

    const resolved = await resolveReferenceSymbol(svc, reference);
    if (resolved) return finish(resolved);

    // Some declaration tokens also carry a parser reference. Accept the
    // precise result only when its declaration range is the cursor token in
    // this file; a usage resolves to a declaration elsewhere (or at another
    // range) and therefore cannot reintroduce the old order-dependent fallback.
    const declaration = await svc.symbolManager.getSymbolAtPosition(
      uri,
      position,
      'precise',
    );
    if (
      declaration?.fileUri === uri &&
      positionInRange(position, declaration.location?.identifierRange)
    ) {
      return { symbol: declaration, reference };
    }
    // A cross-file method call has no resolved id, and the by-name lookup is
    // ambiguous across overloads. The precise resolver (the one hover uses)
    // still finds the owning type's method from the symbol graph; accept it
    // only as a method of the same name whose declaring type is backed by the
    // receiver's RESOLVED type (an unknown receiver type makes it guess), then
    // refine by call arity.
    if (
      isCall &&
      declaration?.kind === 'method' &&
      declaration.name.toLowerCase() ===
        leafName(reference.name).toLowerCase() &&
      (await receiverTypeBacksMethod(
        svc,
        references ?? [],
        reference,
        declaration,
      ))
    ) {
      return finish(declaration);
    }
    return { symbol: null, reference };
  }

  return {
    symbol: await svc.symbolManager.getSymbolAtPosition(
      uri,
      position,
      'precise',
    ),
    reference: null,
  };
}

/** Resolve a declaration or the exact parser reference under the cursor. */
export async function resolveCursorSymbol(
  svc: SymbolManagerHost,
  uri: string,
  position: ParserPosition,
): Promise<ApexSymbol | null> {
  return (await resolveCursorSymbolAndReference(svc, uri, position)).symbol;
}

/**
 * Resolve the symbol under the cursor and return the file URI it is DECLARED
 * in. Find References on a usage must load callers of the TARGET symbol, which
 * may live in a different file than the cursor (e.g. the cursor is on a
 * `RefUtil` usage in CallerA, but the references span CallerB too). The target's
 * dependents hang off its declaring file, so the handler loads dependents for
 * THIS uri rather than the cursor file.
 *
 * Requires the cursor file to already be compiled at full detail locally (so
 * the position resolves). Returns null when no symbol resolves or it carries no
 * fileUri, in which case the caller falls back to the cursor file.
 */
export async function declaringFileForCursorSymbol(
  svc: SymbolManagerHost,
  uri: string,
  position: { line: number; character: number },
): Promise<string | null> {
  try {
    // LSP (0-based line) → parser (1-based line, 0-based column).
    const parserPosition = {
      line: position.line + 1,
      character: position.character,
    };

    const symbol = await resolveCursorSymbol(svc, uri, parserPosition);
    const fileUri = (symbol as { fileUri?: string } | null)?.fileUri;
    return fileUri && fileUri !== uri ? fileUri : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Lazy role-specific service containers (bootstrapped on first dispatch)
// ---------------------------------------------------------------------------
/**
 * Identifier coordinates in parser space (1-based line, 0-based column).
 */
export type OccurrenceRange = {
  startLine: number;
  startColumn: number;
  endLine: number;
  endColumn: number;
};

/**
 * A single occurrence of a symbol: the file URI plus the matched identifier's
 * range (parser coordinates). Shared by find-references and rename.
 */
export type CursorOccurrence = {
  uri: string;
  identifierRange: OccurrenceRange;
};

/**
 * Phase-2 of find-references (W-23272674, standalone-scan pivot): given the
 * candidate files surfaced by the phase-1 lexical prefilter, parse EACH ONE at
 * full detail into its OWN throwaway SymbolTable and scan that table for
 * genuine code references to the target — WITHOUT ingesting anything into the
 * shared ApexSymbolManager.
 *
 * This replaces the former shared-graph approach (recompile each candidate via
 * `addSymbolTable`, then read the reverse index). That path was proven
 * infeasible: `addSymbolTable`'s cost scales with total loaded graph size, so a
 * single small candidate cost ~8s against a loaded workspace and blew the
 * request timeout. A standalone parse+scan is ~40x faster (parse ~160ms + scan
 * ~1ms per file) and, because comments and string literals never parse as
 * references, inherently rejects the false positives that make the IDE's native
 * text search noisy. See memory project-findreferences-standalone-pivot.
 *
 * @returns Flat list of occurrence matches across all candidates (parser
 *   coordinates: 1-based line, 0-based column).
 */
export async function scanCandidatesForOccurrences(
  candidates: Array<{ uri: string; content: string }>,
  target: { name: string; kind?: string },
  metrics?: {
    uniqueScanCount: number;
    contentChars: number;
    failureCount: number;
    parserMs: number;
    occurrenceScanMs: number;
  },
): Promise<CursorOccurrence[]> {
  const out: CursorOccurrence[] = [];

  // De-dupe candidate URIs so a file mentioned twice is scanned once.
  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (seen.has(candidate.uri)) continue;
    seen.add(candidate.uri);
    if (metrics) {
      metrics.uniqueScanCount++;
      metrics.contentChars += candidate.content.length;
    }
    let phaseStart = performance.now();
    let parsing = true;
    let failed = false;
    try {
      const table = new SymbolTable();
      const listener = new FullSymbolCollectorListener(table);
      const result = new CompilerService().compile(
        candidate.content,
        candidate.uri,
        listener,
        { collectReferences: true, resolveReferences: true },
      );
      const compiledTable =
        result?.result instanceof SymbolTable ? result.result : undefined;
      // Compilation catches internal failures and may also return a recovered
      // table. Count unreliable results, but retain the existing best-effort
      // parser-owned occurrences (including a partially populated listener).
      failed =
        !compiledTable ||
        (result?.errors.length ?? 0) > 0 ||
        compiledTable.getMetadata().hasErrors === true ||
        compiledTable.getMetadata().parseCompleteness === 'incomplete';
      const st = compiledTable ?? table;
      if (metrics) metrics.parserMs += performance.now() - phaseStart;
      parsing = false;
      phaseStart = performance.now();
      const matches = findOccurrencesInFile(st, candidate.uri, target);
      for (const m of matches) {
        out.push({ uri: m.uri, identifierRange: m.identifierRange });
      }
    } catch (err) {
      failed = true;
      // A candidate that fails to parse contributes no matches rather than
      // failing the whole request; the others still resolve.
      getLogger().warn(
        () => `[REFERENCES] phase2 scan failed for ${candidate.uri}: ${err}`,
      );
    } finally {
      if (metrics) {
        if (failed) metrics.failureCount++;
        if (parsing) metrics.parserMs += performance.now() - phaseStart;
        else metrics.occurrenceScanMs += performance.now() - phaseStart;
      }
    }
  }
  return out;
}

/**
 * Resolve the target symbol under the cursor to its NAME and kind, for the
 * workspace-wide find-references rebuild. Only name+kind are needed here — no
 * declaring-file lookup, type prefetch, or dependent loading (phase-2 does the
 * symbolic match). The cursor is resolved from its exact parser reference and
 * semantic identity; ambiguous name-only matches produce no target.
 *
 * The cursor file must already be compiled at full detail (so in-body usages
 * resolve) before this runs.
 */
export async function targetSymbolForCursor(
  svc: SymbolManagerHost,
  uri: string,
  position: { line: number; character: number },
): Promise<{ name: string; kind?: string } | null> {
  try {
    // LSP (0-based line) → parser (1-based line, 0-based column).
    const parserPosition = {
      line: position.line + 1,
      character: position.character,
    };

    const symbol = await resolveCursorSymbol(svc, uri, parserPosition);
    if (symbol?.name) {
      return {
        name: symbol.name,
        kind: typeof symbol.kind === 'string' ? symbol.kind : undefined,
      };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * A declaration's file URI and identifier range (parser coordinates: 1-based
 * line, 0-based column), as returned by {@link declarationLocationForCursor}.
 */
type DeclarationLocation = {
  uri: string;
  identifierRange: OccurrenceRange;
};

/**
 * Resolve the DECLARATION location of the symbol under the cursor, for
 * find-references with `includeDeclaration`. Uses the same precise
 * position→symbol resolution as {@link targetSymbolForCursor}; when the cursor
 * is on a usage rather than the declaration, resolves the usage's reference to
 * its declaring symbol by name. Returns the declaration's identifier range in
 * parser coordinates (1-based line, 0-based column), or null when it can't be
 * determined (the caller then simply omits the declaration).
 */
export async function declarationLocationForCursor(
  svc: SymbolManagerHost,
  uri: string,
  position: { line: number; character: number },
): Promise<DeclarationLocation | null> {
  try {
    const parserPosition = {
      line: position.line + 1,
      character: position.character,
    };

    const asDecl = (sym: unknown): DeclarationLocation | null => {
      const s = sym as {
        fileUri?: string;
        location?: { identifierRange?: DeclarationLocation['identifierRange'] };
      } | null;
      const ir = s?.location?.identifierRange;
      if (!s?.fileUri || !ir) return null;
      return { uri: s.fileUri, identifierRange: ir };
    };

    // The exact parser reference resolves to its declaration; a cursor with no
    // reference can still be directly on a declaration symbol.
    const precise = await resolveCursorSymbol(svc, uri, parserPosition);
    const fromPrecise = asDecl(precise);
    if (fromPrecise) return fromPrecise;
    return null;
  } catch {
    return null;
  }
}
type DeclParseTable = {
  getSymbolById?: (
    id: string,
  ) =>
    | { id?: string; name?: string; kind?: unknown; parentId?: string }
    | undefined;
};

/**
 * Owning TYPE FQN path (leaf-last, lowercased) for a member symbol from a
 * standalone parse: walk its parent chain, collecting enclosing TYPE names and
 * skipping the generated class-body BLOCK symbols. Shared by field/method
 * declaration disambiguation.
 */
function ownerTypePathFromParse(
  table: DeclParseTable,
  member: { parentId?: string },
): string[] {
  const path: string[] = [];
  const seen = new Set<string>();
  let cur = member.parentId
    ? table.getSymbolById?.(member.parentId)
    : undefined;
  let hops = 0;
  while (cur && hops < 50) {
    if (cur.id) {
      if (seen.has(cur.id)) break;
      seen.add(cur.id);
    }
    const kind = String(cur.kind).toLowerCase();
    if (
      cur.name &&
      (kind === 'class' ||
        kind === 'interface' ||
        kind === 'enum' ||
        kind === 'trigger')
    ) {
      path.unshift(cur.name.toLowerCase());
    }
    cur = cur.parentId ? table.getSymbolById?.(cur.parentId) : undefined;
    hops++;
  }
  return path;
}

/** True when `suffix` is a non-empty tail of `path` (lowercased segment arrays). */
function isFqnPathSuffix(path: string[], suffix: string[]): boolean {
  if (suffix.length === 0 || suffix.length > path.length) return false;
  for (let i = 1; i <= suffix.length; i++) {
    if (path[path.length - i] !== suffix[suffix.length - i]) return false;
  }
  return true;
}

/**
 * Among same-named declaration `members` (fields, or method overloads already
 * narrowed by signature), the UNIQUE one whose owning-type FQN is a suffix of
 * `declaringTypeFqn` (namespace-tolerant — the graph FQN may carry a namespace
 * the standalone parse can't see). Returns its identifier range, or null when
 * there is no unique match so the caller FAILS CLOSED (declines): two types in
 * different branches can share a leaf name (`A.Dup` vs `B.Dup`), so a leaf-only
 * comparison could rewrite the wrong declaration.
 */
function uniqueDeclarationRangeByOwningFqn(
  table: DeclParseTable,
  members: Array<{
    parentId?: string;
    location?: { identifierRange?: OccurrenceRange };
  }>,
  declaringTypeFqn: string,
): OccurrenceRange | null {
  const requestedPath = declaringTypeFqn
    .split('.')
    .map((s) => s.toLowerCase())
    .filter(Boolean);
  if (requestedPath.length === 0) return null;
  const matches = members.filter((m) =>
    isFqnPathSuffix(requestedPath, ownerTypePathFromParse(table, m)),
  );
  if (matches.length === 1) return matches[0].location!.identifierRange!;
  return null;
}

/**
 * Field/property declaration range from a STANDALONE parse of the declaring file
 * (W-23631087). The graph symbol's `identifierRange` can span the field's TYPE
 * token under full ingestion (renaming `Integer` instead of the field), so the
 * declaration must come from the same parse findFieldOccurrences uses for usages.
 * The OWNING TYPE FQN of the match is verified against `declaringTypeFqn` for
 * every match, including a unique one; a field owned by a different type, or
 * genuine ambiguity among same-named fields (nested/sibling types), fails
 * closed to null so the caller declines.
 *
 * Exported for unit testing (the disambiguation logic is otherwise reachable
 * only through the full worker topology).
 */
export function fieldDeclarationRangeFromParse(
  table: {
    getAllSymbols?: () => Array<{
      id?: string;
      name?: string;
      kind?: unknown;
      parentId?: string;
      location?: { identifierRange?: OccurrenceRange };
    }>;
  } & DeclParseTable,
  fieldName: string,
  declaringTypeFqn: string,
): OccurrenceRange | null {
  const targetName = fieldName.toLowerCase();
  const fields = (table.getAllSymbols?.() ?? []).filter((s) => {
    const kind = String(s?.kind).toLowerCase();
    return (
      s?.name?.toLowerCase() === targetName &&
      (kind === 'field' || kind === 'property') &&
      !!s.location?.identifierRange
    );
  });
  if (fields.length === 0) return null;
  // Every match set (including a single field) is verified against the owning
  // type FQN: a unique same-named field owned by a DIFFERENT type must fail
  // closed rather than be renamed (W-24133328).
  return uniqueDeclarationRangeByOwningFqn(table, fields, declaringTypeFqn);
}

/**
 * Decide how a field rename must proceed once occurrences are gathered but
 * BEFORE the declaration edit is assembled (W-23631087 re-review, P1). A field
 * rename must ALWAYS rewrite the declaration alongside its usages; the Stage 6
 * scan gathers usages ONLY (never the declaration). So:
 *
 *   - declaration resolved            → `proceed` (append the declaration edit)
 *   - no declaration, no usages       → `nothing-to-rename` (return null)
 *   - no declaration, but usages found → `decline-partial` — emitting the usage
 *     edits alone would leave the declaration untouched (a broken partial edit),
 *     so FAIL CLOSED and decline.
 *
 * Pure + exported so the fail-closed policy is unit-tested directly (the inline
 * branch is otherwise reachable only when the shared resolver fails to locate a
 * declaration it earlier resolved for context — hard to force end-to-end).
 */
export function fieldRenameDeclarationDecision(
  hasDeclaration: boolean,
  occurrenceCount: number,
): 'proceed' | 'nothing-to-rename' | 'decline-partial' {
  if (hasDeclaration) return 'proceed';
  if (occurrenceCount === 0) return 'nothing-to-rename';
  return 'decline-partial';
}

/**
 * Method declaration name-token range from a STANDALONE parse of the declaring
 * file (W-23631132) — the method analogue of {@link fieldDeclarationRangeFromParse}.
 * The graph range can span the RETURN-TYPE token under full ingestion, so the
 * declaration must come from the same parse the occurrence scan uses. Overloads
 * are disambiguated by signature (parameter type strings); works for no-body
 * (abstract/interface) declarations since it reads the method symbol, not a body.
 */
export function methodDeclarationRangeFromParse(
  table: {
    getAllSymbols?: () => Array<{
      id?: string;
      name?: string;
      kind?: unknown;
      parentId?: string;
      parameters?: Array<{
        type?: { name?: string; originalTypeString?: string };
      }>;
      location?: { identifierRange?: OccurrenceRange };
    }>;
  } & DeclParseTable,
  methodName: string,
  declaringTypeFqn: string,
  signature?: string[],
): OccurrenceRange | null {
  const targetName = methodName.toLowerCase();
  let methods = (table.getAllSymbols?.() ?? []).filter((s) => {
    const kind = String(s?.kind).toLowerCase();
    return (
      s?.name?.toLowerCase() === targetName &&
      kind === 'method' &&
      !!s.location?.identifierRange
    );
  });
  if (methods.length === 0) return null;
  // Disambiguate overloads by parameter-type signature (case-insensitive).
  if (methods.length > 1 && signature) {
    const sigMatches = methods.filter((m) => {
      const params = m.parameters ?? [];
      if (params.length !== signature.length) return false;
      return params.every(
        (p, i) =>
          (p.type?.originalTypeString ?? p.type?.name ?? '').toLowerCase() ===
          signature[i].toLowerCase(),
      );
    });
    if (sigMatches.length >= 1) methods = sigMatches;
  }
  if (methods.length === 1) return methods[0].location!.identifierRange!;
  // Multiple same-name (+ same-signature) methods across nested/sibling types in
  // one file — disambiguate by owning-type FQN; ambiguity fails closed to null so
  // the caller declines rather than guessing methods[0] and rewriting the wrong
  // declaration (review P2).
  return uniqueDeclarationRangeByOwningFqn(table, methods, declaringTypeFqn);
}
