/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import {
  declaringFileForCursorSymbol,
  resolveCursorSymbolAndReference,
  targetSymbolForCursor,
  type SymbolManagerHost,
} from '../../../src/services/cursor/cursorResolution';
import { recompileCursorFileAtFullDetail } from '../../../src/services/cursor/crossFileResolution';
import { makeRealHost, positionOf } from '../rename/renameTestHarness';

type Files = ReadonlyArray<readonly [string, string]>;

const load = async (files: Files): Promise<SymbolManagerHost> => {
  const svc = makeRealHost();
  for (const [u, c] of files) {
    await recompileCursorFileAtFullDetail(svc, u, c, {
      resolveCrossFileReferences: false,
    });
  }
  return svc;
};

const outerA = 'public class OuterA { public class Dup {} }';
const outerB =
  'public class OuterB { public virtual class Dup { public static Integer area() { return 1; } } }';
const other =
  'public class Other { public static Integer area() { return 2; } }';
const callerUri = 'file:///QualifiedCaller.cls';
const base: Files = [
  ['file:///OuterA.cls', outerA],
  ['file:///OuterB.cls', outerB],
  ['file:///Other.cls', other],
];

const caller = (body: string): string =>
  `public class QualifiedCaller { public Integer go() { ${body} } }`;

const resolve = async (files: Files, src: string) => {
  const svc = await load([...files, [callerUri, src]]);
  const at = positionOf(src, 'area', 0, 1);
  const { symbol } = await resolveCursorSymbolAndReference(svc, callerUri, {
    line: at.line + 1,
    character: at.character,
  });
  return {
    symbol,
    target: await targetSymbolForCursor(svc, callerUri, at),
    file: await declaringFileForCursorSymbol(svc, callerUri, at),
  };
};

describe('cursor resolution: qualified receiver identity (W-24093717)', () => {
  it('fails closed for OuterA.Dup.area() when only OuterB.Dup has area', async () => {
    const r = await resolve(base, caller('return OuterA.Dup.area();'));
    expect(r.symbol).toBeNull();
    expect(r.target).toBeNull();
    expect(r.file).toBeNull();
  });

  it('still resolves a correctly qualified OuterB.Dup.area()', async () => {
    const r = await resolve(base, caller('return OuterB.Dup.area();'));
    expect(r.symbol?.name).toBe('area');
    expect(r.symbol?.fileUri).toBe('file:///OuterB.cls');
    expect(r.target).toEqual({ name: 'area', kind: 'method' });
    expect(r.file).toBe('file:///OuterB.cls');
  });

  it('resolves a qualified-type variable receiver', async () => {
    const r = await resolve(
      base,
      caller('OuterB.Dup x = null; return x.area();'),
    );
    expect(r.symbol?.fileUri).toBe('file:///OuterB.cls');
  });

  it('fails closed for a variable typed with the wrong qualified type', async () => {
    const r = await resolve(
      base,
      caller('OuterA.Dup x = null; return x.area();'),
    );
    expect(r.symbol).toBeNull();
  });

  it('fails closed for an unqualified leaf shared by two inner types', async () => {
    const files: Files = [
      ...base,
      [
        'file:///OuterC.cls',
        'public class OuterC { public virtual class Dup { public static Integer area() { return 3; } } }',
      ],
    ];
    const r = await resolve(files, caller('Dup x = null; return x.area();'));
    expect(r.symbol).toBeNull();
  });

  it('resolves a subtype receiver through its qualified name', async () => {
    const files: Files = [
      ...base,
      [
        'file:///OuterD.cls',
        'public class OuterD { public class Sub extends OuterB.Dup {} }',
      ],
    ];
    const r = await resolve(
      files,
      caller('OuterD.Sub x = null; return x.area();'),
    );
    expect(r.symbol?.fileUri).toBe('file:///OuterB.cls');
  });

  it('fails closed when only an inner type of the unknown name is loaded', async () => {
    const files: Files = [
      [
        'file:///Shape.cls',
        'public virtual class Shape { public virtual Double area() { return 0; } }',
      ],
      [
        'file:///Holder.cls',
        'public class Holder { public class Mystery extends Shape {} }',
      ],
      [
        'file:///Lonely.cls',
        'public class Lonely { public Double area() { return 1; } }',
      ],
    ];
    const r = await resolve(
      files,
      caller('Mystery x = null; return x.area();'),
    );
    expect(r.symbol).toBeNull();
  });
});
