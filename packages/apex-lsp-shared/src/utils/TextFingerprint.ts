/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

/**
 * Compact identity for a document's text: its length plus two independent
 * 32-bit hashes (FNV-1a and a Murmur-style multiply/xor), computed in a single
 * pass over UTF-16 code units.
 *
 * Use it where a long-lived key must distinguish document snapshots without
 * retaining a copy of the text. It is an identity check only, not a
 * cryptographic digest.
 */
export function textFingerprint(text: string): string {
  let fnv = 0x811c9dc5;
  let mix = 0x9747b28c;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    fnv = Math.imul(fnv ^ c, 0x01000193);
    mix = Math.imul(mix ^ c, 0x5bd1e995);
    mix ^= mix >>> 15;
  }
  return (
    `${text.length.toString(36)}:` +
    `${(fnv >>> 0).toString(16).padStart(8, '0')}` +
    `${(mix >>> 0).toString(16).padStart(8, '0')}`
  );
}
