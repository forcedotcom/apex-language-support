/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import type { SymbolReference } from '../../types/symbolReference';

/**
 * Identity of a reference occurrence: name, context and identifier range.
 * Used to keep main and occurrence reference lists disjoint and to
 * deduplicate occurrence references across table merges.
 */
export const referenceKey = (ref: SymbolReference): string => {
  const r = ref.location.identifierRange;
  return `${ref.name}|${ref.context}|${r.startLine}:${r.startColumn}-${r.endLine}:${r.endColumn}`;
};
