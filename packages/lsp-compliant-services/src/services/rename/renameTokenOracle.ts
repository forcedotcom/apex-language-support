/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

/**
 * Lexer-token oracle shared by the local and field renames (W-25371142).
 *
 * A rename edit replaces a range with the new name. If the range is not exactly
 * a lexer token spelling the old name, the edit corrupts source text. The Apex
 * lexer is the parser-owned authority on where such tokens are, so every edit
 * range is checked against it. Nothing here reads raw source text.
 */

import type { SourceToken } from '@salesforce/apex-lsp-parser-ast';

type EditRange = {
  startLine: number;
  startColumn: number;
  endLine: number;
  endColumn: number;
};

const key = (r: EditRange): string =>
  `${r.startLine}:${r.startColumn}:${r.endLine}:${r.endColumn}`;

/**
 * Edit ranges that are not exactly an identifier token spelling `name`
 * (case-insensitive, as Apex identifiers are). Empty when every range is safe.
 * When no tokens were recorded the oracle cannot vouch for any range, so every
 * range is reported.
 */
export const offTokenRanges = <R extends EditRange>(
  ranges: readonly R[],
  tokens: readonly SourceToken[] | null | undefined,
  name: string,
): R[] => {
  if (!tokens) return [...ranges];
  const lower = name.toLowerCase();
  const spelled = new Set(
    tokens.filter((t) => t.text.toLowerCase() === lower).map(key),
  );
  return ranges.filter((r) => !spelled.has(key(r)));
};
