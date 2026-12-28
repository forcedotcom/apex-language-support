/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { CompilerService } from '../../../src/parser/compilerService';
import { FullSymbolCollectorListener } from '../../../src/parser/listeners/FullSymbolCollectorListener';
import { SymbolTable } from '../../../src/types/symbol';
import { findMethodOccurrences } from '../../../src/symbols/ops/findMethodOccurrences';

describe('findMethodOccurrences', () => {
  function parseSource(src: string, uri: string): SymbolTable {
    const table = new SymbolTable();
    const listener = new FullSymbolCollectorListener(table);
    const compiler = new CompilerService();
    const result = compiler.compile(src, uri, listener, {
      collectReferences: true,
      resolveReferences: true,
    });
    return result?.result instanceof SymbolTable ? result.result : table;
  }

  // --- Receiver forms -------------------------------------------------------

  it('matches a bare implicit-this call in the declaring type', () => {
    const src = `public class Svc {
    public void foo() {}
    public void run() {
        foo();
    }
}`;
    const table = parseSource(src, 'file:///t/Svc.cls');
    const result = findMethodOccurrences(
      table,
      'file:///t/Svc.cls',
      { name: 'foo', kind: 'method', signature: [] },
      'Svc',
    );

    expect(result.unsafe.length).toBe(0);
    expect(
      result.occurrences.some((o) => o.identifierRange.startLine === 4),
    ).toBe(true);
  });

  it('matches an explicit this.foo() call', () => {
    const src = `public class Svc {
    public void foo() {}
    public void run() {
        this.foo();
    }
}`;
    const table = parseSource(src, 'file:///t/Svc.cls');
    const result = findMethodOccurrences(
      table,
      'file:///t/Svc.cls',
      { name: 'foo', kind: 'method', signature: [] },
      'Svc',
    );

    expect(result.unsafe.length).toBe(0);
    // `this.foo()` resolves to the enclosing type (Svc) → occurrence on line 4.
    expect(
      result.occurrences.some((o) => o.identifierRange.startLine === 4),
    ).toBe(true);
  });

  it('matches an instance-variable-qualified call obj.foo()', () => {
    const src = `public class Caller {
    public void run(Svc s) {
        s.foo();
    }
}`;
    const table = parseSource(src, 'file:///t/Caller.cls');
    const result = findMethodOccurrences(
      table,
      'file:///t/Caller.cls',
      { name: 'foo', kind: 'method', signature: [] },
      'Svc',
    );

    // `s` is declared Svc → receiver in family → occurrence. No decline.
    expect(result.unsafe.length).toBe(0);
    expect(
      result.occurrences.some((o) => o.identifierRange.startLine === 3),
    ).toBe(true);
  });

  it('matches a static call Type.foo() of the declaring type', () => {
    const src = `public class Caller {
    public void run() {
        Svc.foo();
    }
}`;
    const table = parseSource(src, 'file:///t/Caller.cls');
    const result = findMethodOccurrences(
      table,
      'file:///t/Caller.cls',
      { name: 'foo', kind: 'method', signature: [] },
      'Svc',
    );

    expect(result.unsafe.length).toBe(0);
    expect(
      result.occurrences.some((o) => o.identifierRange.startLine === 3),
    ).toBe(true);
  });

  // --- Not matched: unrelated receiver --------------------------------------

  it('does NOT match a call in an unrelated class (receiver type not in family)', () => {
    // `Other` has no superclass/interfaces and is outside the family, so a bare
    // `foo()` inside it is a proven-unrelated method — safely skipped, never a
    // decline.
    const src = `public class Other {
    public void foo() {}
    public void run() {
        foo();
    }
}`;
    const table = parseSource(src, 'file:///t/Other.cls');
    const result = findMethodOccurrences(
      table,
      'file:///t/Other.cls',
      { name: 'foo', kind: 'method', signature: [] },
      'Svc', // renaming Svc.foo, not Other.foo
    );

    expect(result.occurrences.length).toBe(0);
    expect(result.unsafe.length).toBe(0);
    expect(
      result.skipped.some((s) =>
        s.reason.startsWith('implicit-this-unrelated-type'),
      ),
    ).toBe(true);
  });

  it('safely skips an instance call on an unrelated local type', () => {
    const src = `public class Caller {
    public class Other {
        public void foo() {}
    }
    public void run() {
        Other o = new Other();
        o.foo();
    }
}`;
    const table = parseSource(src, 'file:///t/Caller.cls');
    const result = findMethodOccurrences(
      table,
      'file:///t/Caller.cls',
      { name: 'foo', kind: 'method', signature: [] },
      'Svc',
    );

    expect(result.occurrences.length).toBe(0);
    expect(result.unsafe.length).toBe(0);
    expect(
      result.skipped.some((s) => s.reason.startsWith('receiver-type-mismatch')),
    ).toBe(true);
  });

  // --- Overloads ------------------------------------------------------------

  it('separates arity-distinct overloads (0-arg target ignores 1-arg call)', () => {
    const src = `public class Svc {
    public void foo() {}
    public void foo(Integer a) {}
    public void run() {
        foo();
        foo(1);
    }
}`;
    const table = parseSource(src, 'file:///t/Svc.cls');
    const result = findMethodOccurrences(
      table,
      'file:///t/Svc.cls',
      { name: 'foo', kind: 'method', signature: [] }, // the 0-arg overload
      'Svc',
    );

    expect(result.unsafe.length).toBe(0);
    // The `foo(1)` call (arity 1) is a different overload → skipped by arity.
    expect(
      result.skipped.some((s) => s.reason.startsWith('arity-mismatch')),
    ).toBe(true);
    // The bare `foo()` (arity 0) is an occurrence; the declaration is too.
    expect(
      result.occurrences.some((o) => o.identifierRange.startLine === 5),
    ).toBe(true);
    expect(
      result.occurrences.some((o) => o.identifierRange.startLine === 6),
    ).toBe(false);
  });

  it('matches a single-overload arity-only call with an UNTYPED argument', () => {
    // Only one `foo` at arity 1; the parser cannot statically type `x`, so the
    // call is untyped. Arity alone is sufficient → still a match (the rename
    // must not decline on ordinary code).
    const src = `public class Svc {
    public void foo(Integer a) {}
    public void run(Integer x) {
        foo(x);
    }
}`;
    const table = parseSource(src, 'file:///t/Svc.cls');
    const result = findMethodOccurrences(
      table,
      'file:///t/Svc.cls',
      { name: 'foo', kind: 'method', signature: ['Integer'] },
      'Svc',
    );

    expect(result.unsafe.length).toBe(0);
    expect(
      result.occurrences.some((o) => o.identifierRange.startLine === 4),
    ).toBe(true);
  });

  it('declines an untyped call when multiple same-arity overloads exist', () => {
    // Two `foo` overloads at arity 1 and an untyped call `foo(x)` — cannot
    // disambiguate which overload it binds → unsafe → decline.
    const src = `public class Svc {
    public void foo(Integer a) {}
    public void foo(String a) {}
    public void run(Object x) {
        foo(x);
    }
}`;
    const table = parseSource(src, 'file:///t/Svc.cls');
    const result = findMethodOccurrences(
      table,
      'file:///t/Svc.cls',
      { name: 'foo', kind: 'method', signature: ['Integer'] },
      'Svc',
    );

    expect(
      result.unsafe.some((u) => u.reason === 'ambiguous-overload-untyped'),
    ).toBe(true);
  });

  // --- Family cone ----------------------------------------------------------

  it('matches an override call on a family member when familyFqns provided', () => {
    // `Child c; c.foo()` — Child is a family member (subtype). With familyFqns
    // supplied, the override call site is an occurrence.
    const src = `public class Caller {
    public void run(Child c) {
        c.foo();
    }
}`;
    const table = parseSource(src, 'file:///t/Caller.cls');
    const result = findMethodOccurrences(
      table,
      'file:///t/Caller.cls',
      { name: 'foo', kind: 'method', signature: [] },
      'Base',
      { familyFqns: new Set(['Child']) },
    );

    expect(result.unsafe.length).toBe(0);
    expect(
      result.occurrences.some((o) => o.identifierRange.startLine === 3),
    ).toBe(true);
  });

  it('without familyFqns, only the declaring type matches (family call skipped)', () => {
    const src = `public class Caller {
    public class Child {
        public void foo() {}
    }
    public void run() {
        Child c = new Child();
        c.foo();
    }
}`;
    const table = parseSource(src, 'file:///t/Caller.cls');
    const result = findMethodOccurrences(
      table,
      'file:///t/Caller.cls',
      { name: 'foo', kind: 'method', signature: [] },
      'Base', // Child not in family (no familyFqns)
    );

    // Child (local, no superclass/interfaces) is provably unrelated → skip.
    expect(result.occurrences.length).toBe(0);
    expect(result.unsafe.length).toBe(0);
    expect(
      result.skipped.some((s) => s.reason.startsWith('receiver-type-mismatch')),
    ).toBe(true);
  });

  // --- Unsafe receiver forms ------------------------------------------------

  it('declines a multi-hop chained call a.b.foo()', () => {
    const src = `public class Svc {
    public void foo() {}
    public Svc a() { return null; }
    public Svc b() { return null; }
    public void run() {
        a().b().foo();
    }
}`;
    const table = parseSource(src, 'file:///t/Svc.cls');
    const result = findMethodOccurrences(
      table,
      'file:///t/Svc.cls',
      { name: 'foo', kind: 'method', signature: [] },
      'Svc',
    );

    expect(
      result.unsafe.some((u) => u.reason === 'multi-hop-receiver-unprovable'),
    ).toBe(true);
    // The multi-hop `.foo()` (line 6) is never a confirmed occurrence.
    expect(
      result.occurrences.some((o) => o.identifierRange.startLine === 6),
    ).toBe(false);
  });

  it('renames a super.foo() call from a FAMILY type (provably the target)', () => {
    // `super.foo()` inside Child, which is IN the family cone: the ancestor's
    // `foo` is the target override set → occurrence, not a decline (review P3).
    const src = `public class Child extends Base {
    public void run() {
        super.foo();
    }
}`;
    const table = parseSource(src, 'file:///t/Child.cls');
    const result = findMethodOccurrences(
      table,
      'file:///t/Child.cls',
      { name: 'foo', kind: 'method', signature: [] },
      'Base',
      { familyFqns: new Set(['Child']) },
    );

    expect(result.unsafe.length).toBe(0);
    expect(
      result.occurrences.some((o) => o.identifierRange.startLine === 3),
    ).toBe(true);
  });

  it('declines a super.foo() call from a type OUTSIDE the family', () => {
    // Stranger is not in the family cone, so we cannot prove its ancestor's
    // `foo` is the target standalone → unsafe.
    const src = `public class Stranger extends Something {
    public void run() {
        super.foo();
    }
}`;
    const table = parseSource(src, 'file:///t/Stranger.cls');
    const result = findMethodOccurrences(
      table,
      'file:///t/Stranger.cls',
      { name: 'foo', kind: 'method', signature: [] },
      'Base',
      { familyFqns: new Set(['Child']) },
    );

    expect(result.occurrences.length).toBe(0);
    expect(
      result.unsafe.some((u) => u.reason === 'super-receiver-unprovable'),
    ).toBe(true);
  });

  it('declines an untyped same-arity call in a CALLER file when the family is arity-ambiguous', () => {
    // The caller declares no `foo` overloads, so it cannot detect same-arity
    // ambiguity locally (argumentTypes are never populated). The family-wide flag
    // (computed on the complete graph) must force the decline here, else the call
    // — which may bind a DIFFERENT overload — would be silently rewritten (P1).
    const src = `public class Caller {
    public void run(Svc s, Object x) {
        s.foo(x);
    }
}`;
    const table = parseSource(src, 'file:///t/Caller.cls');
    const result = findMethodOccurrences(
      table,
      'file:///t/Caller.cls',
      { name: 'foo', kind: 'method', signature: ['Integer'] },
      'Svc',
      { familyFqns: new Set(['Svc']), familyArityAmbiguous: true },
    );

    expect(result.occurrences.length).toBe(0);
    expect(
      result.unsafe.some((u) => u.reason === 'ambiguous-overload-untyped'),
    ).toBe(true);
  });

  it('declines a method-result receiver getSvc().foo()', () => {
    const src = `public class Caller {
    public Svc getSvc() { return null; }
    public void run() {
        getSvc().foo();
    }
}`;
    const table = parseSource(src, 'file:///t/Caller.cls');
    const result = findMethodOccurrences(
      table,
      'file:///t/Caller.cls',
      { name: 'foo', kind: 'method', signature: [] },
      'Svc',
    );

    expect(result.occurrences.length).toBe(0);
    expect(
      result.unsafe.some(
        (u) => u.reason === 'non-variable-receiver-unprovable',
      ),
    ).toBe(true);
  });

  it('flags a bare call in a SUBCLASS-like type (has superclass) as unsafe', () => {
    // Sub extends Base and is NOT in the family set here, so a bare `foo()` in
    // Sub could be an inherited Base.foo — unprovable standalone → unsafe.
    const src = `public class Sub extends Base {
    public void run() {
        foo();
    }
}`;
    const table = parseSource(src, 'file:///t/Sub.cls');
    const result = findMethodOccurrences(
      table,
      'file:///t/Sub.cls',
      { name: 'foo', kind: 'method', signature: [] },
      'Base', // Sub not in family
    );

    expect(result.occurrences.length).toBe(0);
    expect(
      result.unsafe.some((u) =>
        u.reason.startsWith('implicit-this-possible-inherited'),
      ),
    ).toBe(true);
  });

  // --- No-body declarations (interface / abstract) --------------------------

  it('matches an interface method declaration (no body)', () => {
    // The interface method `area()` has no body; the op must still surface its
    // declaration/reference set without error.
    const src = `public interface Shape {
    Double area();
}`;
    const table = parseSource(src, 'file:///t/Shape.cls');
    const result = findMethodOccurrences(
      table,
      'file:///t/Shape.cls',
      { name: 'area', kind: 'method', signature: [] },
      'Shape',
    );

    // No call sites and no crash; nothing is flagged unsafe.
    expect(result.unsafe.length).toBe(0);
  });

  it('handles an abstract (no-body) method plus a concrete call', () => {
    const src = `public abstract class Base {
    public abstract void foo();
    public void run() {
        foo();
    }
}`;
    const table = parseSource(src, 'file:///t/Base.cls');
    const result = findMethodOccurrences(
      table,
      'file:///t/Base.cls',
      { name: 'foo', kind: 'method', signature: [] },
      'Base',
    );

    // The bare `foo()` inside Base resolves to the enclosing (declaring) type.
    expect(result.unsafe.length).toBe(0);
    expect(
      result.occurrences.some((o) => o.identifierRange.startLine === 4),
    ).toBe(true);
  });
  describe('unrelatedFqns (data-owner proof, W-24093717)', () => {
    const callerSrc = `public class Caller {
    public void run(Shape s) {
        s.area();
    }
}`;
    const run = (
      src: string,
      unrelated?: string[],
      familyFqns: string[] = ['UnrelatedArea'],
      declaring = 'UnrelatedArea',
    ) =>
      findMethodOccurrences(
        parseSource(src, 'file:///t/Caller.cls'),
        'file:///t/Caller.cls',
        { name: 'area', kind: 'method', signature: [] },
        declaring,
        {
          familyFqns: new Set(familyFqns),
          unrelatedFqns: unrelated ? new Set(unrelated) : undefined,
        },
      );

    it('skips a cross-file receiver the data owner proved unrelated', () => {
      const result = run(callerSrc, ['Shape']);
      expect(result.unsafe).toEqual([]);
      expect(result.occurrences).toEqual([]);
      expect(result.skipped.map((n) => n.reason)).toEqual([
        'receiver-type-proven-unrelated:shape',
      ]);
    });

    it('stays unsafe without the option (behavior unchanged)', () => {
      const result = run(callerSrc);
      expect(result.skipped).toEqual([]);
      expect(result.unsafe.map((n) => n.reason)).toEqual([
        'receiver-subtype-unprovable:shape',
      ]);
    });

    it('stays unsafe for a receiver not in the proven set', () => {
      const result = run(callerSrc, ['Other']);
      expect(result.unsafe).toHaveLength(1);
    });

    it('keeps a local same-name type unsafe: it shadows the graph name', () => {
      const src = `public class Caller {
    public class Shape extends Base { }
    public void run(Shape s) {
        s.area();
    }
}`;
      const result = run(src, ['Shape']);
      expect(result.skipped).toEqual([]);
      expect(result.unsafe).toHaveLength(1);
    });

    it('skips an implicit-this call inside a type proven unrelated', () => {
      const src = `public class HidingStatics extends BaseStatics {
    public static String area() { return 'h'; }
    public String show() { return area(); }
}`;
      const table = parseSource(src, 'file:///t/HidingStatics.cls');
      const result = findMethodOccurrences(
        table,
        'file:///t/HidingStatics.cls',
        { name: 'area', kind: 'method', signature: [] },
        'BaseStatics',
        {
          familyFqns: new Set(['BaseStatics']),
          unrelatedFqns: new Set(['HidingStatics']),
        },
      );
      expect(result.unsafe).toEqual([]);
      expect(result.skipped.map((n) => n.reason)).toContain(
        'implicit-this-proven-unrelated:HidingStatics',
      );
    });
  });

  // --- Chained calls: per-call argument count (W-24093717) -------------------

  describe('chained calls use each call own arity', () => {
    const lines = (r: ReturnType<typeof findMethodOccurrences>): number[] =>
      r.occurrences.map((o) => o.identifierRange.startLine).sort();

    it('finds getInstance() in Foo.getInstance().doIt(1)', () => {
      const src = `public class Caller {
    public void run() {
        Foo x = Foo.getInstance();
        Foo.getInstance().doIt(1);
    }
}`;
      const table = parseSource(src, 'file:///t/Caller.cls');
      const result = findMethodOccurrences(
        table,
        'file:///t/Caller.cls',
        { name: 'getInstance', kind: 'method', signature: [] },
        'Foo',
      );
      expect(lines(result)).toEqual([3, 4]);
      expect(
        result.skipped.some((s) => s.reason.startsWith('arity-mismatch')),
      ).toBe(false);
    });

    const overloadSrc = `public class Caller {
    public void run() {
        Sf.inst().go(1);
    }
}`;

    it('renaming inst(Integer) does not include the 0-arg inst() in a chain', () => {
      const table = parseSource(overloadSrc, 'file:///t/Caller.cls');
      const result = findMethodOccurrences(
        table,
        'file:///t/Caller.cls',
        { name: 'inst', kind: 'method', signature: ['Integer'] },
        'Sf',
      );
      expect(result.occurrences).toHaveLength(0);
      expect(
        result.skipped.some((s) => s.reason === 'arity-mismatch:0!=1'),
      ).toBe(true);
    });

    it('renaming inst() includes the 0-arg inst() in a chain', () => {
      const table = parseSource(overloadSrc, 'file:///t/Caller.cls');
      const result = findMethodOccurrences(
        table,
        'file:///t/Caller.cls',
        { name: 'inst', kind: 'method', signature: [] },
        'Sf',
      );
      expect(lines(result)).toEqual([3]);
    });

    it('handles a three-hop chain A.f().g(1).h(1,2) per call', () => {
      const src = `public class Caller {
    public void run() {
        A.f().g(1).h(1, 2);
    }
}`;
      const table = parseSource(src, 'file:///t/Caller.cls');
      const find = (name: string, signature: string[]) =>
        findMethodOccurrences(
          table,
          'file:///t/Caller.cls',
          { name, kind: 'method', signature },
          'A',
        );
      // f() has 0 args: matches f(), not f(Integer).
      expect(
        find('f', []).skipped.some((s) =>
          s.reason.startsWith('arity-mismatch'),
        ),
      ).toBe(false);
      expect(
        find('f', ['Integer']).skipped.some(
          (s) => s.reason === 'arity-mismatch:0!=1',
        ),
      ).toBe(true);
      // g(1) has 1 arg even though the last call has 2.
      expect(
        find('g', ['Integer']).skipped.some((s) =>
          s.reason.startsWith('arity-mismatch'),
        ),
      ).toBe(false);
      expect(
        find('g', []).skipped.some((s) => s.reason === 'arity-mismatch:1!=0'),
      ).toBe(true);
      // h(1, 2) last call keeps its own arity.
      expect(
        find('h', ['Integer', 'Integer']).skipped.some((s) =>
          s.reason.startsWith('arity-mismatch'),
        ),
      ).toBe(false);
    });

    it('does not match a middle call whose arity only coincides with the last call', () => {
      // inst(Integer) vs chain `Sf.inst().go(1)`: last call has 1 arg (coincides
      // with the target arity) but the member call inst() has 0.
      const src = `public class Caller {
    public void run() {
        Sf.inst().inst(1);
    }
}`;
      const table = parseSource(src, 'file:///t/Caller.cls');
      const result = findMethodOccurrences(
        table,
        'file:///t/Caller.cls',
        { name: 'inst', kind: 'method', signature: ['Integer'] },
        'Sf',
      );
      // Only the trailing inst(1) may be a candidate; the head inst() is skipped.
      expect(
        result.skipped.some((s) => s.reason === 'arity-mismatch:0!=1'),
      ).toBe(true);
    });
  });

  describe('isolated declaring type (W-25371142 gap #10)', () => {
    // `Other` lives in another file; its `ping()` is a different method that
    // shares the target's spelling.
    const src = `public class Svc {
    public void ping() {}
    public void run() {
        Other.Thing o = new Other.Thing();
        o.ping();
        ping();
    }
}`;
    const uri = 'file:///t/Svc.cls';
    const target = { name: 'ping', kind: 'method' as const, signature: [] };

    it('skips a cross-file receiver when the declaring type is isolated', () => {
      const result = findMethodOccurrences(
        parseSource(src, uri),
        uri,
        target,
        'Svc',
        { declaringTypeIsolated: true },
      );
      expect(result.unsafe).toEqual([]);
      expect(result.skipped.map((s) => s.reason)).toEqual([
        expect.stringContaining(
          'receiver-type-mismatch-isolated-declaring-type',
        ),
      ]);
      // the bare `ping()` (implicit this) is still the target
      expect(result.occurrences).toHaveLength(1);
    });

    it('declines the same receiver when the declaring type may have a family', () => {
      const result = findMethodOccurrences(
        parseSource(src, uri),
        uri,
        target,
        'Svc',
      );
      expect(result.unsafe).toHaveLength(1);
      expect(result.unsafe[0].reason).toContain('receiver-subtype-unprovable');
    });
  });
});
