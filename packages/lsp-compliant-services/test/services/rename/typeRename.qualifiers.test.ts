/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { resolveTypeRename } from '../../../src/services/rename/typeRename';
import { makePort, makeRealHost, positionOf } from './renameTestHarness';

/**
 * PR #915 review C3: renaming a top-level type was declined workspace-wide when
 * ANY file declared a member spelled like the type and a `new Outer.Inner()` /
 * `catch (Outer.X e)` qualifier was the only thing deferring the rename.
 */
describe('type rename: constructor and catch qualifiers (PR #915 review C3)', () => {
  const OUTER_URI = 'file:///t/Outer.cls';
  const OUTER_SRC =
    'public class Outer {\n  public class Inner {}\n  public class MyEx extends Exception {}\n}';
  const UNRELATED_URI = 'file:///t/Unrelated.cls';
  // A non-type member spelled like the type: the trigger for the false decline.
  const UNRELATED_SRC = 'public class Unrelated {\n  public Integer Outer;\n}';
  const USER_URI = 'file:///t/User.cls';

  const rename = (userSrc: string) => {
    const port = makePort();
    port.findOccurrenceCandidates.mockResolvedValue({
      candidates: [
        { uri: OUTER_URI, content: OUTER_SRC },
        { uri: USER_URI, content: userSrc },
        { uri: UNRELATED_URI, content: UNRELATED_SRC },
      ],
    });
    return resolveTypeRename(makeRealHost(), port, {
      textDocument: { uri: OUTER_URI },
      position: positionOf(OUTER_SRC, 'Outer', 0, 1),
      content: OUTER_SRC,
      newName: 'Renamed',
    }) as Promise<any>;
  };

  const userEdits = (result: any): string[] => {
    const edits =
      result.changes?.[USER_URI] ??
      result.documentChanges?.find((d: any) => d.textDocument?.uri === USER_URI)
        ?.edits ??
      [];
    return edits.map(
      (e: any) => `${e.range.start.line + 1}:${e.range.start.character}`,
    );
  };

  it('control: a field of type `Outer.Inner` renames', async () => {
    const result = await rename('public class User {\n  Outer.Inner fld;\n}');
    expect(result.error).toBeUndefined();
    expect(userEdits(result)).toContain('2:2');
  });

  it('renames `Outer` in `new Outer.Inner()` despite a member named Outer elsewhere', async () => {
    const result = await rename(
      'public class User {\n  Object o = new Outer.Inner();\n}',
    );
    expect(result.error).toBeUndefined();
    expect(userEdits(result)).toContain('2:17');
  });

  it('renames `Outer` in `catch (Outer.MyEx e)` despite a member named Outer elsewhere', async () => {
    const result = await rename(
      'public class User {\n  void m() {\n    try {} catch (Outer.MyEx e) {}\n  }\n}',
    );
    expect(result.error).toBeUndefined();
    expect(userEdits(result)).toContain('3:18');
  });

  it('still declines an expression chain `Outer.Inner.go()` (head could be an inherited member)', async () => {
    const result = await rename(
      'public class User {\n  void m() { Object o = Outer.Inner.go(); }\n}',
    );
    expect(result.changes).toBeUndefined();
    expect(result.documentChanges).toBeUndefined();
    expect(result.error.message).toMatch(/inherited member named 'Outer'/);
  });
});
