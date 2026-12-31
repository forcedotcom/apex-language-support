/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { textFingerprint } from '../../src/utils/TextFingerprint';

describe('textFingerprint', () => {
  it('is stable for identical text', () => {
    const text = 'public class A { public void m() {} }';
    expect(textFingerprint(text)).toBe(textFingerprint(`${text}`));
  });

  it('distinguishes same-length edits', () => {
    expect(textFingerprint('public void m() {}')).not.toBe(
      textFingerprint('public void n() {}'),
    );
    expect(textFingerprint('ab')).not.toBe(textFingerprint('ba'));
  });

  it('distinguishes length changes and empty text', () => {
    expect(textFingerprint('')).not.toBe(textFingerprint(' '));
    expect(textFingerprint('class A {}')).not.toBe(
      textFingerprint('class A {}\n'),
    );
  });
});
