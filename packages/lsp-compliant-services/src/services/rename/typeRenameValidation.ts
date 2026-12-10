/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

/**
 * New-name validation for renameType (W-23631147): the Exception naming pair and
 * top-level type-name conflicts. Kept apart from the rename loop in
 * `typeRename.ts`; both only ever decline or pass.
 */

import {
  getLogger,
  type DataOwnerQuerySymbolByName,
} from '@salesforce/apex-lsp-shared';
import {
  ErrorCodes,
  localizeTyped,
  SymbolKind,
  type ApexSymbol,
  type SerializedSymbolTableData,
  type TypeSymbol,
} from '@salesforce/apex-lsp-parser-ast';
import type { WorkerAssistancePort } from '../assistance/WorkerAssistancePort';
import type { SymbolManagerHost } from '../cursor/cursorResolution';
import type { RenameErrorResult } from './renameTypes';
import { isTypeSymbolKind } from './typeOccurrences';

/** The few symbol fields these checks read (data-owner entries are plain objects). */
type SymbolStub = { name?: string; kind?: unknown; parentId?: string | null };
type WireQueryResult = typeof DataOwnerQuerySymbolByName.success.Type;
/** Wire result (all fields optional: a null/partial reply is tolerated), with `entries` refined from `Unknown`. */
type DataOwnerQuery = Partial<Omit<WireQueryResult, 'entries'>> & {
  entries?: Record<string, SerializedSymbolTableData>;
};

export const decline = (message: string): RenameErrorResult => {
  getLogger().warn(() => `[RENAME] declined type rename — ${message}`);
  return { error: { code: -32600, message } }; // InvalidRequest
};

/** An InvalidParams (-32602) result: the requested new name is not acceptable. */
export const invalidParams = (message: string): RenameErrorResult => ({
  error: { code: -32602, message },
});

/** Everything the data owner knows under a simple name; errors propagate. */
const queryDataOwnerByName = async (
  port: WorkerAssistancePort,
  name: string,
): Promise<DataOwnerQuery | null | undefined> =>
  (await port.transport('dataOwner:QuerySymbolByName', { name }, true)) as
    DataOwnerQuery | null | undefined;

/** A top-level (no parent) symbol named `lower` whose kind satisfies `kindOk`. */
const isTopLevelNamed = (
  s: SymbolStub,
  lower: string,
  kindOk: (kind: unknown) => boolean,
): boolean =>
  s.name?.toLowerCase() === lower && kindOk(s.kind) && s.parentId == null;

type ExceptionLineage = 'exception' | 'not-exception' | 'unknown';

/**
 * Resolve a superclass by simple name to its (top-level) class symbol. The
 * request-pool worker's graph is only a partial subset, so a miss there is
 * answered by the data owner, which holds every workspace symbol table.
 */
async function resolveSuperClass(
  svc: SymbolManagerHost,
  port: WorkerAssistancePort,
  superName: string,
): Promise<TypeSymbol | 'unresolved'> {
  const lower = superName.toLowerCase();
  const isTopLevelClass = (s: SymbolStub): boolean =>
    isTopLevelNamed(s, lower, (kind) => kind === SymbolKind.Class);

  const local = (await svc.symbolManager.findSymbolByName(superName)).filter(
    isTopLevelClass,
  );
  if (local.length === 1) return local[0] as TypeSymbol;
  if (local.length > 1) return 'unresolved';

  try {
    const response = await queryDataOwnerByName(port, superName);
    const found = Object.values(response?.entries ?? {}).flatMap((entry) =>
      (entry.symbols ?? []).filter(isTopLevelClass),
    );
    return found.length === 1
      ? (found[0] as unknown as TypeSymbol)
      : 'unresolved';
  } catch {
    return 'unresolved';
  }
}

/**
 * Whether a class derives from `Exception`, walking the superclass chain
 * (parser-produced symbols only; no text scanning). `unknown` when a link cannot
 * be resolved, so callers fail closed.
 */
async function classExceptionLineage(
  svc: SymbolManagerHost,
  port: WorkerAssistancePort,
  cls: TypeSymbol,
): Promise<ExceptionLineage> {
  const seen = new Set<string>();
  let current = cls;
  for (;;) {
    const superName = current.superClass;
    if (!superName) return 'not-exception';
    const lower = superName.toLowerCase();
    if (lower === 'exception' || lower === 'system.exception') {
      return 'exception';
    }
    if (seen.has(lower) || superName.includes('.')) return 'unknown';
    seen.add(lower);
    const next = await resolveSuperClass(svc, port, superName);
    if (next === 'unresolved') return 'unknown';
    current = next;
  }
}

/**
 * ExceptionValidator's naming pair, applied to the NEW name (jorje
 * `TypeRenameHandler.isIdentifierNameInvalid`): a class deriving from
 * `Exception` must end in `Exception`; a class that does not must not. Classes
 * only, matching ExceptionValidator. InvalidParams (-32602) on a violation;
 * InvalidRequest (-32600) when the superclass chain cannot be resolved.
 */
export async function checkExceptionNamingRule(
  svc: SymbolManagerHost,
  port: WorkerAssistancePort,
  typeSymbol: ApexSymbol,
  newName: string,
): Promise<RenameErrorResult | null> {
  if (typeSymbol.kind !== SymbolKind.Class) return null;
  const lineage = await classExceptionLineage(
    svc,
    port,
    typeSymbol as TypeSymbol,
  );
  if (lineage === 'unknown') {
    return decline(
      `Cannot verify the Exception naming rule for '${newName}': the ` +
        `superclass chain of '${typeSymbol.name}' could not be resolved.`,
    );
  }
  const isException = lineage === 'exception';
  if (isException === newName.toLowerCase().endsWith('exception')) return null;
  // Same localized text the NewExpressionValidator reports for this rule.
  return invalidParams(
    localizeTyped(
      isException
        ? ErrorCodes.NEW_NAME_INVALID_EXCEPTION
        : ErrorCodes.NEW_NAME_CANNOT_END_EXCEPTION,
    ),
  );
}

/**
 * Reject a rename onto the name of an existing top-level type anywhere the
 * data-owner knows (workspace and standard library), case-insensitively.
 * The declaring file is excluded so a rename never conflicts with itself.
 * Nested types/members sharing the name are not conflicts. Fails closed
 * (decline) when the data-owner query is unavailable.
 */
export async function checkTypeNameConflict(
  svc: SymbolManagerHost,
  port: WorkerAssistancePort,
  currentName: string,
  declaringUri: string,
  newName: string,
): Promise<RenameErrorResult | null> {
  // The data owner only knows symbols it has loaded, so the standard library is
  // checked separately: a user type named `Database` would hijack every
  // `Database.insert(...)` in the workspace.
  try {
    if (await svc.symbolManager.isStandardLibraryType(newName)) {
      return decline(
        `Cannot rename '${currentName}' to '${newName}': '${newName}' is a ` +
          'standard library type name.',
      );
    }
  } catch (err) {
    return decline(
      `Cannot verify that '${newName}' is not a standard library type. (${err})`,
    );
  }
  let response: DataOwnerQuery | null | undefined;
  try {
    response = await queryDataOwnerByName(port, newName);
  } catch (err) {
    return decline(
      `Cannot verify that '${newName}' is not already a type name: the ` +
        `workspace symbol lookup failed. (${err})`,
    );
  }
  const lower = newName.toLowerCase();
  for (const m of response?.matches ?? []) {
    if (m.name?.toLowerCase() !== lower || m.fileUri === declaringUri) continue;
    if (m.kind !== undefined && !isTypeSymbolKind(m.kind)) continue;
    const symbols = response?.entries?.[m.fileUri]?.symbols;
    const isTopLevelType = symbols
      ? symbols.some((s) => isTopLevelNamed(s, lower, isTypeSymbolKind))
      : true; // table unavailable: cannot prove it is nested, fail closed
    if (isTopLevelType) {
      return decline(
        `Cannot rename '${currentName}' to '${newName}': a type named ` +
          `'${m.name}' already exists (${m.fileUri}).`,
      );
    }
  }
  return null;
}

/**
 * The asynchronous checks on a new type name, run before any workspace scan: the
 * Exception naming pair, then top-level type-name conflicts. `null` when the
 * name is acceptable.
 */
export async function validateNewTypeName(
  svc: SymbolManagerHost,
  port: WorkerAssistancePort,
  type: ApexSymbol,
  newName: string,
): Promise<RenameErrorResult | null> {
  return (
    (await checkExceptionNamingRule(svc, port, type, newName)) ??
    (await checkTypeNameConflict(svc, port, type.name, type.fileUri, newName))
  );
}
