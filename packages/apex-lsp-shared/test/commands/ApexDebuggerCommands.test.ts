/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { describe, expect, it } from 'vitest';
import {
  getDebuggerCommandUri,
  getEvictableUriScheme,
} from '../../src/commands/ApexDebuggerCommands';

describe('getDebuggerCommandUri', () => {
  it('accepts exactly one URI string argument', () => {
    expect(getDebuggerCommandUri(['file:///workspace/Example.cls'])).toBe(
      'file:///workspace/Example.cls',
    );
  });

  it.each([undefined, [], [42], ['file:///workspace/Example.cls', 'extra']])(
    'rejects an invalid command argument list: %p',
    (arguments_) => {
      expect(() => getDebuggerCommandUri(arguments_)).toThrow(
        'requires exactly one document URI string argument',
      );
    },
  );
});

describe('getEvictableUriScheme', () => {
  it('accepts the registered org metadata scheme', () => {
    expect(getEvictableUriScheme(['sf-org-metadata'])).toBe('sf-org-metadata');
  });

  it.each([undefined, [], [42], ['file'], ['sf-org-metadata', 'extra']])(
    'rejects an invalid eviction command argument list: %p',
    (arguments_) => {
      expect(() => getEvictableUriScheme(arguments_)).toThrow(
        'requires exactly one registered URI scheme',
      );
    },
  );
});
