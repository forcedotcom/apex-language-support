/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { Effect } from 'effect';
import {
  CompilerService,
  FullSymbolCollectorListener,
  SymbolTable,
  type ApexSymbol,
  type ISymbolManager,
} from '@salesforce/apex-lsp-parser-ast';
import type { CheckMemberConflicts } from '@salesforce/apex-lsp-shared';
import { RenameAssistService } from '../../../src/services/dataOwner/RenameAssistService';

const parse = (content: string, uri: string): SymbolTable => {
  const table = new SymbolTable();
  const compiled = new CompilerService().compile(
    content,
    uri,
    new FullSymbolCollectorListener(table),
    { collectReferences: true, resolveReferences: true },
  );
  const result = compiled.result as SymbolTable;
  result.setMetadata({ parseCompleteness: 'complete' });
  return result;
};

interface TypeFixture {
  readonly table: SymbolTable;
  readonly type: ApexSymbol;
}

const typeFixture = (name: string, content: string): TypeFixture => {
  const table = parse(content, `file:///${name}.cls`);
  expect(table.getDetailLevel()).toBe('full');
  const type = table
    .getAllSymbols()
    .find(
      (s) => (s.kind === 'class' || s.kind === 'interface') && s.name === name,
    )!;
  return { table, type };
};

const buildService = (
  fixtures: TypeFixture[],
  family: {
    ancestors?: TypeFixture[];
    descendants?: TypeFixture[];
    /** Per-type overrides of the (otherwise global) hierarchy answers. */
    subtypesOf?: (type: ApexSymbol) => TypeFixture[];
    supertypesOf?: (type: ApexSymbol) => TypeFixture[];
  },
) => {
  const symbolManager = {
    isWorkspaceLoadSessionActive: () => false,
    findSymbolByFQN: async (fqn: string) =>
      fixtures.find((f) => f.type.name === fqn)?.type ?? null,
    getSymbolTableForFile: async (uri: string) =>
      fixtures.find((f) => f.table.getAllSymbols()[0]?.fileUri === uri)?.table,
    findSupertypes: async (t: ApexSymbol) =>
      (family.supertypesOf
        ? family.supertypesOf(t)
        : (family.ancestors ?? [])
      ).map((f) => f.type),
    findSubtypes: async (t: ApexSymbol) =>
      (family.subtypesOf
        ? family.subtypesOf(t)
        : (family.descendants ?? [])
      ).map((f) => f.type),
    findSymbolByName: async (name: string) =>
      fixtures.flatMap((f) =>
        f.table
          .getAllSymbols()
          .filter((s) => s.kind === 'method' && s.name === name),
      ),
    getContainingType: async (symbol: ApexSymbol) =>
      fixtures.find((f) => f.type.fileUri === symbol.fileUri)?.type ?? null,
    constructFQN: async (s: ApexSymbol) => s.name,
  } as unknown as ISymbolManager;
  return new RenameAssistService({
    symbolManager,
    storageManager: {} as never,
  });
};

const run = (
  svc: RenameAssistService,
  req: Partial<CheckMemberConflicts> & { newName: string },
) =>
  Effect.runPromise(
    svc.checkMemberConflicts({
      definingTypeFqn: 'Child',
      memberKind: 'method',
      isRenamedMemberPrivate: false,
      ...req,
    } as CheckMemberConflicts),
  );

const child = (body: string) =>
  typeFixture('Child', `public class Child extends Parent { ${body} }`);

describe('RenameAssistService.checkMemberConflicts method signatures', () => {
  it('flags an ancestor method whose param type is spelled qualified (System.String vs String)', async () => {
    const parent = typeFixture(
      'Parent',
      'public virtual class Parent { public void shout(System.String s) {} }',
    );
    const kid = child('public void whisper(String s) {}');
    const svc = buildService([kid, parent], { ancestors: [parent] });
    await expect(
      run(svc, {
        newName: 'shout',
        currentName: 'whisper',
        signature: ['String'],
      }),
    ).resolves.toMatchObject({ conflict: true, reason: 'ancestor' });
  });

  it('flags a descendant method spelled differently when the renamed method is not private', async () => {
    const parent = typeFixture(
      'Parent',
      'public virtual class Parent { public void origin(String s) {} }',
    );
    const kid = child('public void target(System.String s) {}');
    const svc = buildService([kid, parent], { descendants: [kid] });
    await expect(
      run(svc, {
        definingTypeFqn: 'Parent',
        newName: 'target',
        currentName: 'origin',
        signature: ['String'],
      }),
    ).resolves.toMatchObject({ conflict: true, reason: 'descendant' });
  });

  it('does not flag an ancestor same-name method with a different signature', async () => {
    const parent = typeFixture(
      'Parent',
      'public virtual class Parent { public void shout(Integer n) {} }',
    );
    const kid = child('public void whisper(String s) {}');
    const svc = buildService([kid, parent], { ancestors: [parent] });
    await expect(
      run(svc, {
        newName: 'shout',
        currentName: 'whisper',
        signature: ['String'],
      }),
    ).resolves.toMatchObject({ conflict: false });
  });

  it('does not flag a generic overload differing only in type arguments (List<Integer> vs List<String>)', async () => {
    const parent = typeFixture(
      'Parent',
      'public virtual class Parent { public void shout(List<String> l) {} }',
    );
    const kid = child('public void whisper(List<Integer> l) {}');
    const svc = buildService([kid, parent], { ancestors: [parent] });
    await expect(
      run(svc, {
        newName: 'shout',
        currentName: 'whisper',
        signature: ['List<Integer>'],
      }),
    ).resolves.toMatchObject({ conflict: false });
  });

  it('falls back to string signature matching when currentName is absent', async () => {
    const parent = typeFixture(
      'Parent',
      'public virtual class Parent { public void shout(System.String s) {} }',
    );
    const kid = child('public void whisper(String s) {}');
    const svc = buildService([kid, parent], { ancestors: [parent] });
    await expect(
      run(svc, { newName: 'shout', signature: ['String'] }),
    ).resolves.toMatchObject({ conflict: false });
  });
});

describe('RenameAssistService.resolveMethodRenameFamily override spelling (W-24093717)', () => {
  const family = (
    svc: RenameAssistService,
    signature: string[],
    methodName = 'area',
  ) =>
    Effect.runPromise(
      svc.resolveMethodRenameFamily({
        _tag: 'ResolveMethodRenameFamily',
        definingTypeFqn: 'Base',
        methodName,
        signature,
        isStatic: false,
      }),
    );

  const base = (member: string) =>
    typeFixture('Base', `public virtual class Base { ${member} }`);
  const kid = (member: string) =>
    typeFixture('Kid', `public class Kid extends Base { ${member} }`);

  it('includes an override site whose parameter is spelled System.Integer', async () => {
    const b = base('public virtual Double area(Integer n) { return 0; }');
    const k = kid(
      'public override Double area(System.Integer n) { return 1; }',
    );
    const svc = buildService([b, k], { descendants: [k] });
    const result = await family(svc, ['Integer']);
    expect(result.overrideSites.map((s) => s.typeFqn).sort()).toEqual([
      'Base',
      'Kid',
    ]);
    expect(
      result.overrideSites.find((s) => s.typeFqn === 'Kid')?.signature,
    ).toEqual(['System.Integer']);
  });

  it('includes an array/List-spelled override', async () => {
    const b = base('public virtual void dep(String[] s) { }');
    const k = kid('public override void dep(List<String> s) { }');
    const svc = buildService([b, k], { descendants: [k] });
    const result = await family(svc, ['String[]'], 'dep');
    expect(result.overrideSites.map((s) => s.typeFqn).sort()).toEqual([
      'Base',
      'Kid',
    ]);
    expect(
      result.overrideSites.find((s) => s.typeFqn === 'Kid')?.signature,
    ).toEqual(['List<String>']);
  });

  it("fails when an override's parameter type is uncertain (Outer.Inner vs Inner)", async () => {
    const b = base('public virtual void act(Inner i) { }');
    const k = kid('public override void act(Base.Inner i) { }');
    const svc = buildService([b, k], { descendants: [k] });
    const failure = await Effect.runPromise(
      Effect.flip(
        svc.resolveMethodRenameFamily({
          _tag: 'ResolveMethodRenameFamily',
          definingTypeFqn: 'Base',
          methodName: 'act',
          signature: ['Inner'],
          isStatic: false,
        }),
      ),
    );
    expect(failure).toMatchObject({ _tag: 'ResolveMethodRenameFamilyError' });
    expect(failure.message).toContain('cannot be verified');
    expect(failure.message).toContain('Kid');
  });

  it('does not mark arity ambiguous for differently spelled equal overrides', async () => {
    const b = base('public virtual Double area(Integer n) { return 0; }');
    const k = kid(
      'public override Double area(System.Integer n) { return 1; }',
    );
    const svc = buildService([b, k], { descendants: [k] });
    const result = await family(svc, ['Integer']);
    expect(result.targetArityAmbiguous).toBe(false);
  });

  it('still marks arity ambiguous for genuinely different same-arity overloads', async () => {
    const b = base(
      'public virtual Double area(Integer n) { return 0; } public virtual Double area(String s) { return 0; }',
    );
    const svc = buildService([b], {});
    const result = await family(svc, ['Integer']);
    expect(result.targetArityAmbiguous).toBe(true);
  });
});

describe('RenameAssistService.resolveMethodRenameFamily unrelated types and static hiding (W-24093717)', () => {
  const familyOf = (
    svc: RenameAssistService,
    definingTypeFqn: string,
    methodName: string,
    isStatic = false,
  ) =>
    Effect.runPromise(
      svc.resolveMethodRenameFamily({
        _tag: 'ResolveMethodRenameFamily',
        definingTypeFqn,
        methodName,
        signature: [],
        isStatic,
      }),
    );

  it('reports unrelated same-named declarers and their subtypes, not the family', async () => {
    const target = typeFixture(
      'UnrelatedArea',
      'public class UnrelatedArea { public Double area() { return 1; } }',
    );
    const shape = typeFixture(
      'Shape',
      'public virtual class Shape { public virtual Double area() { return 0; } }',
    );
    const circle = typeFixture(
      'Circle',
      'public class Circle extends Shape { public override Double area() { return 3; } }',
    );
    const svc = buildService([target, shape, circle], {
      subtypesOf: (t) => (t.name === 'Shape' ? [circle] : []),
      supertypesOf: (t) => (t.name === 'Circle' ? [shape] : []),
    });
    const result = await familyOf(svc, 'UnrelatedArea', 'area');
    expect(result.familyFqns).toEqual(['UnrelatedArea']);
    expect([...(result.unrelatedTypeFqns ?? [])].sort()).toEqual([
      'Circle',
      'Shape',
    ]);
  });

  it('does not report an interface co-implemented by a family descendant as unrelated', async () => {
    const iface = typeFixture(
      'Iface',
      'public interface Iface { Double foo(); }',
    );
    const base = typeFixture(
      'Base',
      'public virtual class Base { public virtual Double foo() { return 0; } }',
    );
    const kid = typeFixture(
      'Kid',
      'public class Kid extends Base implements Iface { public override Double foo() { return 1; } }',
    );
    const svc = buildService([iface, base, kid], {
      subtypesOf: (t) =>
        t.name === 'Base' ? [kid] : t.name === 'Iface' ? [kid] : [],
      supertypesOf: (t) => (t.name === 'Kid' ? [base, iface] : []),
    });
    const result = await familyOf(svc, 'Base', 'foo');
    expect(result.familyFqns).toEqual(expect.arrayContaining(['Base', 'Kid']));
    expect(result.unrelatedTypeFqns ?? []).not.toContain('Iface');
  });

  it('excludes a static hider and its subtypes from the static family', async () => {
    const base = typeFixture(
      'BaseStatics',
      "public virtual class BaseStatics { public static String label() { return 'b'; } }",
    );
    const hiding = typeFixture(
      'HidingStatics',
      "public virtual class HidingStatics extends BaseStatics { public static String label() { return 'h'; } }",
    );
    const hidingKid = typeFixture(
      'HidingKid',
      'public class HidingKid extends HidingStatics { }',
    );
    const plain = typeFixture(
      'PlainKid',
      'public class PlainKid extends BaseStatics { }',
    );
    const svc = buildService([base, hiding, hidingKid, plain], {
      descendants: [hiding, hidingKid, plain],
      subtypesOf: (t) =>
        t.name === 'BaseStatics'
          ? [hiding, hidingKid, plain]
          : t.name === 'HidingStatics'
            ? [hidingKid]
            : [],
      supertypesOf: () => [],
    });
    const result = await familyOf(svc, 'BaseStatics', 'label', true);
    expect([...result.familyFqns].sort()).toEqual(['BaseStatics', 'PlainKid']);
    expect([...(result.unrelatedTypeFqns ?? [])].sort()).toEqual([
      'HidingKid',
      'HidingStatics',
    ]);
  });

  it('omits unrelatedTypeFqns when too many types declare the name', async () => {
    const target = typeFixture(
      'Target',
      'public class Target { public Double common() { return 1; } }',
    );
    const others = Array.from({ length: 201 }, (_, i) =>
      typeFixture(
        `Other${i}`,
        `public class Other${i} { public Double common() { return ${i}; } }`,
      ),
    );
    const svc = buildService([target, ...others], {
      subtypesOf: () => [],
      supertypesOf: () => [],
    });
    const result = await familyOf(svc, 'Target', 'common');
    expect(result.unrelatedTypeFqns).toBeUndefined();
    expect(result.familyFqns).toEqual(['Target']);
  });
});
