/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

/**
 * Type rename and prepareRename (W-23631144): a top-level class/interface/enum
 * (or one of its constructors) under the cursor. Produces text edits for the
 * declaration, every constructor declaration, and every workspace reference,
 * plus — when the client supports it (W-23631139) — two `RenameFile` operations
 * for the `.cls` and `.cls-meta.xml` files, on the `documentChanges` shape.
 *
 * Soundness: occurrences are classified from each candidate's own parse (parser
 * owned, never raw-text). A top-level type's name is unique in the workspace, so
 * the only way a same-named token can mean something else is a nested type,
 * member or local with that name; if ANY loaded file declares one, the rename is
 * declined rather than risk a wrong edit.
 *
 * Nested (inner) types (W-25227671) are renamed too, with text edits only (no
 * file of their own): their declaration and constructors, unqualified uses in
 * the declaring file, and `Outer.Inner` uses anywhere. Anything that could be a
 * different same-named type — a duplicate outer, an unqualified use elsewhere in
 * a file that inherits, an inner type of the same name another file declares
 * that the declaring file could inherit — declines.
 */

import { getLogger } from '@salesforce/apex-lsp-shared';
import {
  CompilerService,
  FullSymbolCollectorListener,
  SymbolTable,
  SymbolKind,
  ErrorType,
  validateRenameName,
  lexMentionsIdentifier,
  isExplicitTypeReferenceContext,
  type SourceToken,
  type ApexSymbol,
} from '@salesforce/apex-lsp-parser-ast';
import type {
  FindOccurrenceCandidatesResult,
  WorkerAssistancePort,
} from '../assistance/WorkerAssistancePort';
import {
  targetSymbolForCursor,
  resolveCursorSymbol,
  exactCursorReference,
  type OccurrenceRange,
  type SymbolManagerHost,
} from '../cursor/cursorResolution';
import {
  recompileCursorFileAtFullDetail,
  loadReferencedTypesForFile,
} from '../cursor/crossFileResolution';
import type { PositionReq, RenameReq } from '../cursor/requestTypes';
import {
  canBeRenamed,
  type WorkspaceEditResult,
  type RenameErrorResult,
} from './renameTypes';
import { selectTypeRenameStrategy } from './renameFileCapability';
import {
  decline,
  invalidParams,
  validateNewTypeName,
} from './typeRenameValidation';
import {
  scanTypeOccurrences,
  hasOverlappingRanges,
  declaresSymbolNamed,
  isTypeSymbolKind,
  rangeKey,
  type TypeOccurrenceScan,
} from './typeOccurrences';

const CLS_SUFFIX = '.cls';
const META_SUFFIX = '.cls-meta.xml';

type LspRange = {
  start: { line: number; character: number };
  end: { line: number; character: number };
};
type TextEdit = { range: LspRange; newText: string };

const toLspRange = (r: OccurrenceRange): LspRange => ({
  start: { line: r.startLine - 1, character: r.startColumn },
  end: { line: r.endLine - 1, character: r.endColumn },
});

/**
 * The `.cls` → `.cls-meta.xml` file-rename pairs for a top-level type, or `null`
 * when the declaring URI is not a `.cls` file (e.g. an anonymous/virtual
 * document) so no file rename applies. jorje emits BOTH operations
 * unconditionally (`TypeRenameHandler.getDocumentChanges`).
 */
export function fileRenamesForType(
  declaringUri: string,
  newName: string,
): Array<{ oldUri: string; newUri: string }> | null {
  if (!declaringUri.toLowerCase().endsWith(CLS_SUFFIX)) return null;
  const dir = declaringUri.slice(0, declaringUri.lastIndexOf('/') + 1);
  return [
    {
      oldUri: declaringUri,
      newUri: `${dir}${newName}${CLS_SUFFIX}`,
    },
    {
      oldUri: `${declaringUri}${META_SUFFIX.slice(CLS_SUFFIX.length)}`,
      newUri: `${dir}${newName}${META_SUFFIX}`,
    },
  ];
}

/**
 * Assemble the WorkspaceEdit. With file-rename support: `documentChanges` with
 * the text edits FIRST (they address the old URIs) followed by the two
 * `RenameFile` ops. Otherwise the plain `changes` map (text edits only).
 */
export function buildTypeRenameEdit(
  editsByUri: ReadonlyMap<string, TextEdit[]>,
  fileRenames: Array<{ oldUri: string; newUri: string }> | null,
  withFileRename: boolean,
): WorkspaceEditResult {
  if (!withFileRename || !fileRenames) {
    const changes: Record<string, TextEdit[]> = {};
    for (const [uri, edits] of editsByUri) changes[uri] = edits;
    return { changes };
  }
  const documentChanges: NonNullable<WorkspaceEditResult['documentChanges']> =
    [];
  for (const [uri, edits] of editsByUri) {
    documentChanges.push({ textDocument: { uri, version: null }, edits });
  }
  for (const r of fileRenames) {
    documentChanges.push({
      kind: 'rename',
      oldUri: r.oldUri,
      newUri: r.newUri,
    });
  }
  return { documentChanges };
}

/**
 * prepareRename for a top-level type or constructor: the identifier range under
 * the cursor + the current type name.
 */
export async function resolvePrepareRenameForType(
  svc: SymbolManagerHost,
  port: WorkerAssistancePort,
  req: PositionReq,
): Promise<{ range: LspRange; placeholder: string } | null> {
  const uri = req.textDocument.uri;
  try {
    const cursorTextAvailable = typeof req.content === 'string';
    // The recompile lexes the live text anyway; take its tokens instead of
    // lexing the file a second time.
    const tokensOut: { tokens?: SourceToken[] } = {};
    const recompiled = await recompileCursorFileAtFullDetail(
      svc,
      uri,
      req.content,
      { resolveCrossFileReferences: false, tokensOut },
    );
    if (!recompiled && !cursorTextAvailable) return null;
    await loadReferencedTypesForFile(svc, uri, port.transport);

    const parserPosition = {
      line: req.position.line + 1,
      character: req.position.character,
    };
    const typeSym = await resolveRenameableType(svc, uri, parserPosition);
    if (!typeSym) return null;

    // Prefer the lexer token under the cursor: the parser's reference ranges for
    // qualified forms (`Foo.BAR`) can span a whole chain. Fall back to the
    // reference/declaration range only when no live text was supplied.
    const cursorRange =
      typeof req.content === 'string'
        ? ((tokensOut.tokens ?? []).find(
            (t) =>
              t.text.toLowerCase() === typeSym.name.toLowerCase() &&
              containsCursor(t, parserPosition),
          ) ?? null)
        : await cursorIdentifierRange(svc, uri, parserPosition);
    if (!cursorRange) return null;
    return { range: toLspRange(cursorRange), placeholder: typeSym.name };
  } catch (err) {
    getLogger().warn(() => `[PREPARE_RENAME] type failed for ${uri}: ${err}`);
    return null;
  }
}

/** Half-open containment: a cursor AT endColumn is one past the identifier. */
const containsCursor = (
  r: OccurrenceRange,
  p: { line: number; character: number },
): boolean =>
  (r.startLine < p.line ||
    (r.startLine === p.line && r.startColumn <= p.character)) &&
  (r.endLine > p.line || (r.endLine === p.line && r.endColumn > p.character));

const cursorIdentifierRange = async (
  svc: SymbolManagerHost,
  uri: string,
  p: { line: number; character: number },
): Promise<OccurrenceRange | null> => {
  const refs = await svc.symbolManager.getReferencesAtPosition(uri, p);
  const fromRef = (refs ?? [])
    .map((r) => r.location?.identifierRange)
    .find((ir) => !!ir && containsCursor(ir, p));
  if (fromRef) return fromRef;
  const decl = await svc.symbolManager.getSymbolAtPosition(uri, p, 'precise');
  const ir = decl?.location?.identifierRange;
  return ir && containsCursor(ir, p) ? ir : null;
};

/**
 * The type that lexically contains `symbol`, found by walking `parentId` through
 * the symbol's OWN file table (parser output). `null` when the chain ends with
 * no type (a top-level type, or a symbol outside any type).
 *
 * The shared graph's `getContainingType` is not used as the primary source: after
 * a rename moves a file (`Foo.cls` → `Bar.cls`) a request-pool worker can hold
 * stale/duplicate graph state for the renamed class, and the lookup then returns
 * `null` for a constructor whose owning class is plainly in the same file — which
 * made a second rename of the same type fail intermittently. The graph is only a
 * fallback for when the file table cannot answer.
 */
async function containingTypeOf(
  svc: SymbolManagerHost,
  symbol: ApexSymbol,
): Promise<ApexSymbol | null> {
  const fileUri = (symbol as { fileUri?: string }).fileUri;
  const table = fileUri
    ? await svc.symbolManager.getSymbolTableForFile(fileUri)
    : undefined;
  if (table) {
    let current: ApexSymbol = symbol;
    for (let depth = 0; depth < 64; depth++) {
      const parentId = current.parentId;
      if (!parentId) return null;
      const parent = table.getSymbolById(parentId);
      if (!parent) break; // chain not fully in this table: ask the graph
      if (isTypeSymbolKind(parent.kind)) return parent;
      current = parent;
    }
  }
  return svc.symbolManager.getContainingType(symbol);
}

type RenameableType = {
  name: string;
  fileUri: string;
  symbol: ApexSymbol;
  /**
   * The top-level type declaring a nested (inner) target, or `null` for a
   * top-level target. Apex allows one level of nesting only.
   */
  outerName: string | null;
};

/**
 * Resolve the cursor to a renamable type in a user-owned source — a top-level
 * type or a type nested directly in one: a type cursor maps to itself, a
 * constructor cursor to its containing type (constructor→type dispatch,
 * matching jorje's `getRenameHandler`).
 */
async function resolveRenameableType(
  svc: SymbolManagerHost,
  uri: string,
  parserPosition: { line: number; character: number },
): Promise<RenameableType | null> {
  const symbol = await resolveCursorSymbol(svc, uri, parserPosition);
  if (!symbol?.name) return null;
  let typeSym = symbol;
  if (symbol.kind === SymbolKind.Constructor) {
    const containing = await containingTypeOf(svc, symbol);
    if (!containing) return null;
    typeSym = containing;
  }
  if (!isTypeSymbolKind(typeSym.kind)) return null;
  const { fileUri } = typeSym;
  if (!fileUri || !canBeRenamed(typeSym)) return null;
  const outer = await containingTypeOf(svc, typeSym);
  if (!outer)
    return { name: typeSym.name, fileUri, symbol: typeSym, outerName: null };
  // A nested type: its outer must be a top-level type in the same file (deeper
  // nesting is not valid Apex, so the parse cannot be trusted there).
  if (
    !outer.name ||
    outer.fileUri !== fileUri ||
    (await containingTypeOf(svc, outer))
  ) {
    return null;
  }
  return {
    name: typeSym.name,
    fileUri,
    symbol: typeSym,
    outerName: outer.name,
  };
}

/**
 * The cursor resolved to no symbol. When the parser classified the token under
 * it as a type reference, the cursor is a type cursor whose declaration is not
 * in the loaded semantic state (e.g. its declaring file is not yet indexed).
 * Claim it with a decline rather than fall through: no other kind may take a
 * type token, and an unexplained `null` hides why nothing was renamed
 * (W-25227672). Any other unresolved cursor is not ours (`null`).
 */
async function declineUnresolvedTypeCursor(
  svc: SymbolManagerHost,
  uri: string,
  parserPosition: { line: number; character: number },
): Promise<RenameErrorResult | null> {
  const references = await svc.symbolManager.getReferencesAtPosition(
    uri,
    parserPosition,
  );
  const { reference } = exactCursorReference(references ?? [], parserPosition);
  if (!reference || !isExplicitTypeReferenceContext(reference.context)) {
    return null;
  }
  const name = reference.name.slice(reference.name.lastIndexOf('.') + 1);
  return decline(
    `Cannot rename '${name}': the type could not be resolved from the loaded ` +
      'sources (its declaring file may not be indexed yet). Try again once ' +
      'the workspace has finished loading.',
  );
}

/** A decline whose reason is that the rename could not be proven safe. */
const declineUnsafe = (typeName: string, detail: string): RenameErrorResult =>
  decline(`Cannot safely rename '${typeName}': ${detail}`);

type Candidate = { uri: string; content: string };

/**
 * The workspace candidates with the cursor document's live text substituted (or
 * prepended when the workspace does not hold it), de-duplicated by URI.
 */
const withLiveBuffer = (
  candidates: readonly Candidate[],
  uri: string,
  live: string | undefined,
): Candidate[] => {
  const seen = new Set<string>();
  const merged: Candidate[] = [];
  for (const c of candidates) {
    if (seen.has(c.uri)) continue;
    seen.add(c.uri);
    merged.push(
      c.uri === uri && live !== undefined ? { ...c, content: live } : c,
    );
  }
  if (live !== undefined && !seen.has(uri)) {
    merged.unshift({ uri, content: live });
  }
  return merged;
};

type CandidateScan =
  | { skip: true }
  | { error: RenameErrorResult }
  | { parsed: SymbolTable; occurrences: TypeOccurrenceScan };

/**
 * Parse one candidate file and classify every token spelling the type. Declines
 * on a parse that could hide a reference, on a duplicate top-level declaration
 * of the type in another file, and on anything the scan cannot prove safe.
 */
const scanCandidateFile = (
  candidate: Candidate,
  type: { name: string; fileUri: string; outerName: string | null },
): CandidateScan => {
  const typeName = type.name;
  const isDeclaringFile = candidate.uri === type.fileUri;
  const compiled = new CompilerService().compile(
    candidate.content,
    candidate.uri,
    new FullSymbolCollectorListener(new SymbolTable()),
    { collectReferences: true, resolveReferences: true, collectTokens: true },
  );
  const syntaxErrors = (compiled?.errors ?? []).filter(
    (e) => e.type === ErrorType.Syntax,
  ).length;
  if (!(compiled?.result instanceof SymbolTable) || syntaxErrors > 0) {
    // A file that cannot mention the type (by LEXER token) is safe to skip.
    if (
      !isDeclaringFile &&
      !lexMentionsIdentifier(candidate.content, typeName)
    ) {
      return { skip: true };
    }
    return {
      error: declineUnsafe(
        typeName,
        `${candidate.uri} did not parse cleanly, so a reference could be ` +
          'missed (a broken partial edit).',
      ),
    };
  }
  const parsed: SymbolTable = compiled.result;
  const { outerName } = type;
  const occurrences = scanTypeOccurrences(
    parsed,
    compiled.tokens ?? null,
    typeName,
    outerName === null ? undefined : { outerName, isDeclaringFile },
  );

  // A nested target is `Outer.Foo`, which is only unambiguous while `Outer` is
  // unique; a same-named TOP-LEVEL type elsewhere is a different type.
  if (
    outerName !== null &&
    !isDeclaringFile &&
    occurrences.declaresTopLevelOuter
  ) {
    return {
      error: declineUnsafe(
        typeName,
        `${candidate.uri} also declares a top-level type named ` +
          `'${outerName}' (a duplicate of ${type.fileUri}), so it cannot be ` +
          `determined which '${outerName}.${typeName}' the references target.`,
      ),
    };
  }
  // A DIFFERENT file that also declares a top-level type with this name is a
  // duplicate (Apex cannot deploy two). The server learns about file renames and
  // deletes (workspace.fileOperations), so a moved file's old URI is evicted
  // rather than lingering; what remains is a real duplicate, and we cannot tell
  // which declaration the references target. Decline instead of guessing, with
  // the location so the user can resolve it.
  if (
    outerName === null &&
    !isDeclaringFile &&
    occurrences.declaresTopLevelType
  ) {
    return {
      error: declineUnsafe(
        typeName,
        `${candidate.uri} also declares a top-level type named '${typeName}' ` +
          `(a duplicate of ${type.fileUri}), so it cannot be determined which ` +
          'one the references target. Remove or rename the duplicate and try ' +
          'again. If the second file is an unrelated copy inside the opened ' +
          'folder (another project, a build output or a scratch checkout), ' +
          'open the SFDX project folder on its own instead of a parent folder.',
      ),
    };
  }
  if (occurrences.unsafe.length > 0) {
    return {
      error: declineUnsafe(
        typeName,
        `in ${candidate.uri}, ${occurrences.unsafe.slice(0, 3).join('; ')}. ` +
          'Renaming could produce a broken or partial edit.',
      ),
    };
  }
  return { parsed, occurrences };
};

/**
 * Resolve a rename of the top-level type (or constructor) under the cursor.
 * Returns `null` when the cursor is not on a type/constructor (falls through),
 * a `RenameErrorResult` when it is but the rename is invalid/unsafe.
 */
export async function resolveTypeRename(
  svc: SymbolManagerHost,
  port: WorkerAssistancePort,
  req: RenameReq,
): Promise<WorkspaceEditResult | RenameErrorResult | null> {
  const uri = req.textDocument.uri;
  try {
    const cursorTextAvailable = typeof req.content === 'string';
    const recompiled = await recompileCursorFileAtFullDetail(
      svc,
      uri,
      req.content,
      { resolveCrossFileReferences: false },
    );
    if (!recompiled && !cursorTextAvailable) return null;
    await loadReferencedTypesForFile(svc, uri, port.transport);

    const parserPosition = {
      line: req.position.line + 1,
      character: req.position.character,
    };
    const target = await targetSymbolForCursor(svc, uri, req.position);
    if (!target?.name) {
      return declineUnresolvedTypeCursor(svc, uri, parserPosition);
    }
    if (target.kind !== 'constructor' && !isTypeSymbolKind(target.kind)) {
      return null;
    }
    const typeSym = await resolveRenameableType(svc, uri, parserPosition);
    if (!typeSym) {
      // A type/constructor cursor we will not rename (stdlib, unresolved
      // nesting, …): claim it so it is not retried as another kind, but say why.
      return decline(
        `Cannot rename '${target.name}': only top-level and nested types ` +
          'declared in user-owned Apex sources can be renamed.',
      );
    }
    const typeName = typeSym.name;
    const isNested = typeSym.outerName !== null;

    const validation = validateRenameName(req.newName, SymbolKind.Class);
    if (!validation.ok) return invalidParams(validation.message);
    if (req.newName === typeName) return null;

    // Changing only the case cannot affect the Exception suffix rule, and a
    // same-named type in another file is caught as a duplicate declaration.
    const caseOnlyRename = typeName.toLowerCase() === req.newName.toLowerCase();
    if (!caseOnlyRename) {
      const newNameError = await validateNewTypeName(
        svc,
        port,
        typeSym.symbol,
        req.newName,
      );
      if (newNameError) return newNameError;
    }

    const strategy = selectTypeRenameStrategy(req.workspaceEditCapabilities);
    if (strategy === 'text-edits-only' && !isNested) {
      getLogger().warn(
        () =>
          `[RENAME] client lacks RenameFile support; renaming '${typeName}' ` +
          'references only — the .cls/.cls-meta.xml files must be renamed manually',
      );
    }

    let scan: FindOccurrenceCandidatesResult | null | undefined;
    try {
      scan = await port.findOccurrenceCandidates({
        symbolName: typeName,
        skipTextFilter: true,
      });
    } catch (err) {
      return decline(
        `Cannot verify references to '${typeName}': the workspace document ` +
          `set could not be retrieved. (${err})`,
      );
    }
    const candidates = withLiveBuffer(
      scan?.candidates ?? [],
      uri,
      typeof req.content === 'string' ? req.content : undefined,
    );

    const editsByUri = new Map<string, Map<string, OccurrenceRange>>();
    const addEdit = (editUri: string, r: OccurrenceRange): void => {
      let ranges = editsByUri.get(editUri);
      if (!ranges) editsByUri.set(editUri, (ranges = new Map()));
      ranges.set(rangeKey(r), r);
    };

    let declarationLocated = false;
    let workspaceHasNonTypeMember = false;
    const deferredHeads: Array<{ uri: string; ranges: OccurrenceRange[] }> = [];
    // Nested target only (see the checks after the loop).
    const qualifiedHeads: Array<{ uri: string; ranges: OccurrenceRange[] }> =
      [];
    let outerMayHaveMember = false;
    let declaringFileHasSuperclass = false;
    let otherNestedDeclaration: string | null = null;
    for (const candidate of candidates) {
      const outcome = scanCandidateFile(candidate, typeSym);
      if ('skip' in outcome) continue;
      if ('error' in outcome) return outcome.error;
      const { parsed, occurrences } = outcome;
      const isDeclaringFile = candidate.uri === typeSym.fileUri;
      if (isDeclaringFile) {
        declarationLocated = occurrences.declarations !== null;
        outerMayHaveMember = occurrences.outerMayHaveMember;
        declaringFileHasSuperclass = occurrences.hasSuperclass;
      } else if (occurrences.declaresNestedType) {
        otherNestedDeclaration ??= candidate.uri;
      }
      // The new name must not already be declared in any file that will be
      // edited (a nested type, member or local there would capture or collide
      // with the renamed references). The declaring file always has edits.
      if (
        !caseOnlyRename &&
        occurrences.edits.length +
          occurrences.deferredHeads.length +
          occurrences.qualifiedHeads.length >
          0 &&
        declaresSymbolNamed(parsed, req.newName)
      ) {
        return decline(
          `Cannot rename '${typeName}' to '${req.newName}': ${candidate.uri} ` +
            `already declares a symbol named '${req.newName}'.`,
        );
      }
      workspaceHasNonTypeMember ||= occurrences.declaresNonTypeMember;
      for (const r of occurrences.edits) addEdit(candidate.uri, r);
      if (occurrences.deferredHeads.length > 0) {
        deferredHeads.push({
          uri: candidate.uri,
          ranges: occurrences.deferredHeads,
        });
      }
      if (occurrences.qualifiedHeads.length > 0) {
        qualifiedHeads.push({
          uri: candidate.uri,
          ranges: occurrences.qualifiedHeads,
        });
      }
    }

    if (!declarationLocated) {
      return declineUnsafe(
        typeName,
        'its declaration could not be located in a loaded, parseable source.',
      );
    }

    if (isNested) {
      // An inner class of the declaring file that extends a type from another
      // file could see that type's same-named inner type instead.
      if (otherNestedDeclaration && declaringFileHasSuperclass) {
        return declineUnsafe(
          typeName,
          `${otherNestedDeclaration} also declares a nested type named ` +
            `'${typeName}', which a type in ${typeSym.fileUri} could inherit, ` +
            'so references cannot be told apart.',
        );
      }
      // `Outer.Foo.bar()` is the inner type unless `Outer.foo` is a member.
      if (qualifiedHeads.length > 0) {
        if (outerMayHaveMember) {
          return declineUnsafe(
            typeName,
            `${qualifiedHeads[0].uri} refers to '${typeSym.outerName}.` +
              `${typeName}' in a position that could also be a member of ` +
              `'${typeSym.outerName}' named '${typeName}'.`,
          );
        }
        for (const q of qualifiedHeads) {
          for (const r of q.ranges) addEdit(q.uri, r);
        }
      }
    }

    // An unqualified `Foo.bar` head the parser left unresolved is the type —
    // unless some file declares a same-named field/property/method that an
    // inheriting class could be using (`foo.bar()`), which this scan cannot tell
    // apart. Only then do those heads make the rename unsafe.
    if (deferredHeads.length > 0) {
      if (workspaceHasNonTypeMember) {
        const sample = deferredHeads[0];
        return declineUnsafe(
          typeName,
          `${sample.uri} refers to '${typeName}' in a position that could also ` +
            `be an inherited member named '${typeName}', which this rename ` +
            'cannot rule out.',
        );
      }
      for (const d of deferredHeads) {
        for (const r of d.ranges) addEdit(d.uri, r);
      }
    }
    let editCount = 0;
    const textEdits = new Map<string, TextEdit[]>();
    for (const [editUri, ranges] of editsByUri) {
      const list = [...ranges.values()];
      if (hasOverlappingRanges(list)) {
        return declineUnsafe(
          typeName,
          `conflicting edits were produced for ${editUri}.`,
        );
      }
      editCount += list.length;
      textEdits.set(
        editUri,
        list.map((r) => ({ range: toLspRange(r), newText: req.newName })),
      );
    }

    // A case-only rename (`Foo` → `foo`) would emit RenameFile ops between paths
    // that are the same file on case-insensitive filesystems, which clients
    // handle inconsistently. Apex names are case-insensitive, so the text edits
    // alone are a complete, valid rename; skip the file rename.
    // A nested type has no file of its own.
    const fileRenames =
      caseOnlyRename || isNested
        ? null
        : fileRenamesForType(typeSym.fileUri, req.newName);
    getLogger().info(
      () =>
        `[RENAME] type '${typeName}' → '${req.newName}': ` +
        `${editCount} edit(s), file rename ${
          strategy === 'with-file-rename' && fileRenames ? 'yes' : 'no'
        }`,
    );
    return buildTypeRenameEdit(
      textEdits,
      fileRenames,
      strategy === 'with-file-rename',
    );
  } catch (err) {
    getLogger().warn(() => `[RENAME] type rename failed for ${uri}: ${err}`);
    return null;
  }
}
