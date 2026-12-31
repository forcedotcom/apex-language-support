/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { DocumentSymbolResultStore } from '../../src/services/DocumentSymbolResultStore';

describe('DocumentSymbolResultStore', () => {
  let store: DocumentSymbolResultStore;

  beforeEach(() => {
    store = new DocumentSymbolResultStore(50, 60000);
  });

  it('returns hit for same uri, version, and content', () => {
    const uri = 'file:///same.cls';
    const version = 7;
    const symbols = [{ name: 'MyClass' }] as any;

    store.set(uri, version, 'public class MyClass {}', symbols);

    expect(store.get(uri, version, 'public class MyClass {}')).toEqual(symbols);
  });

  it('returns miss for same uri with different version', () => {
    const uri = 'file:///stale.cls';
    store.set(uri, 3, 'public class Old {}', [{ name: 'Old' }] as any);

    expect(store.get(uri, 4, 'public class Old {}')).toBeUndefined();
  });

  it('returns miss when a reopened version has different content', () => {
    const uri = 'file:///reopened.cls';
    store.set(uri, 1, 'public class Old {}', [{ name: 'Old' }] as any);

    expect(store.get(uri, 1, 'public class New {}')).toBeUndefined();
  });

  it('invalidates by uri', () => {
    const uri = 'file:///invalidate.cls';
    store.set(uri, 2, 'public class X {}', [{ name: 'X' }] as any);

    store.invalidate(uri);

    expect(store.get(uri, 2, 'public class X {}')).toBeUndefined();
  });
});
