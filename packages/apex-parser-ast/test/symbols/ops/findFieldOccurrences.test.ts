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
import { findFieldOccurrences } from '../../../src/symbols/ops/findFieldOccurrences';

describe('findFieldOccurrences', () => {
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

  it('finds implicit-this field usages in the declaring class', () => {
    const src = `public class Account {
    public Integer total;

    public void increment() {
        total = total + 1;
    }
}`;
    const table = parseSource(src, 'file:///test/Account.cls');

    const result = findFieldOccurrences(
      table,
      'file:///test/Account.cls',
      { name: 'total', kind: 'field' },
      'Account',
    );

    // Declaration (line 2) + 2 usages in increment() (line 5: assign LHS and RHS).
    expect(result.occurrences.length).toBeGreaterThanOrEqual(2);
    expect(result.skipped.length).toBe(0);

    // Verify all occurrences are for 'total'.
    result.occurrences.forEach((occ) => {
      expect(occ.uri).toBe('file:///test/Account.cls');
    });
  });

  it('finds qualified field access (assignment form)', () => {
    const src = `public class Caller {
    public void test() {
        Account acct = new Account();
        acct.total = 10;
    }
}`;
    const table = parseSource(src, 'file:///test/Caller.cls');

    const result = findFieldOccurrences(
      table,
      'file:///test/Caller.cls',
      { name: 'total', kind: 'field' },
      'Account',
    );

    // The assignment `acct.total = 10` should be found (receiver type = Account).
    expect(result.occurrences.length).toBeGreaterThanOrEqual(1);

    const occ = result.occurrences[0];
    expect(occ.uri).toBe('file:///test/Caller.cls');
    // Line 4 (1-based) = `acct.total = 10;`
    expect(occ.identifierRange.startLine).toBe(4);
  });

  it('finds qualified field access (read form)', () => {
    const src = `public class Caller {
    public void test() {
        Account acct = new Account();
        Integer x = acct.total;
    }
}`;
    const table = parseSource(src, 'file:///test/Caller.cls');

    const result = findFieldOccurrences(
      table,
      'file:///test/Caller.cls',
      { name: 'total', kind: 'field' },
      'Account',
    );

    // The read `= acct.total` should be found (receiver type = Account).
    expect(result.occurrences.length).toBeGreaterThanOrEqual(1);

    const occ = result.occurrences[0];
    expect(occ.uri).toBe('file:///test/Caller.cls');
    // Line 4 (1-based) = `Integer x = acct.total;`
    expect(occ.identifierRange.startLine).toBe(4);
  });

  describe('receivers the parser does not expose (W-25371142 review)', () => {
    const uri = 'file:///test/Rv.cls';
    const run = (src: string, decl: string) =>
      findFieldOccurrences(
        parseSource(src, uri),
        uri,
        { name: 'f', kind: 'field' },
        decl,
      );

    it('declines `coll.get(i).f` instead of treating it as a bare implicit-this `f`', () => {
      const other = run(
        'public class Other { Integer f; void m(List<Address> a) { Integer y = a.get(0).f; } }',
        'Address',
      );
      expect(other.skipped).toEqual([]);
      expect(other.occurrences).toEqual([]);
      expect(other.unsafe).toHaveLength(1);

      const inDeclaring = run(
        'public class Address { Integer f; void m(List<Other> o) { Integer y = o.get(0).f; } }',
        'Address',
      );
      expect(inDeclaring.occurrences).toEqual([]);
      expect(inDeclaring.unsafe).toHaveLength(1);
    });

    it('finds the field in an indexed write `h.f[1] = 2`', () => {
      const r = run(
        'public class Holder { List<Integer> f; void m(Holder h) { h.f[1] = 2; } }',
        'Holder',
      );
      expect(r.unsafe).toEqual([]);
      expect(r.occurrences).toHaveLength(1);
    });
  });

  describe('indexed and cast receivers (W-25371142 gap #6)', () => {
    const uri = 'file:///test/Idx.cls';
    const target = { name: 'cnt', kind: 'field' };
    const run = (src: string) =>
      findFieldOccurrences(parseSource(src, uri), uri, target, 'T');

    it('attributes `ts[0].cnt = 5` to the ELEMENT type of the indexed list', () => {
      const result = run(
        `public class Idx {
    public class T { public Integer cnt; }
    public void go(List<T> ts) {
        ts[0].cnt = 5;
    }
}`.replace('class Idx', 'class Idx'),
      );
      expect(result.unsafe).toEqual([]);
      expect(result.occurrences).toHaveLength(1);
    });

    it('attributes a read `ts[0].cnt` to the element type', () => {
      const result = run(`public class T {
    public Integer cnt;
    public void go(List<T> ts) {
        Integer x = ts[0].cnt;
    }
}`);
      expect(result.unsafe).toEqual([]);
      expect(result.occurrences).toHaveLength(1);
    });

    it('attributes a read through an array type `T[]` to the element type', () => {
      const result = run(`public class T {
    public Integer cnt;
    public void go(T[] ts) {
        Integer x = ts[1].cnt;
    }
}`);
      expect(result.unsafe).toEqual([]);
      expect(result.occurrences).toHaveLength(1);
    });

    it('does not mis-attribute an indexed receiver of ANOTHER element type', () => {
      const result = findFieldOccurrences(
        parseSource(
          `public class Idx {
    public class Other { public Integer cnt; }
    public void go(List<Other> os) {
        Integer x = os[0].cnt;
    }
}`,
          uri,
        ),
        uri,
        target,
        'Idx.T',
      );
      expect(result.occurrences).toEqual([]);
      expect(result.unsafe).toEqual([]);
    });

    it('a cast of a field read `(Integer) t.cnt` is a plain receiver, not a chain', () => {
      const result = run(`public class T {
    public Integer cnt;
    public void go(T t) {
        Integer x = (Integer) t.cnt;
    }
}`);
      expect(result.unsafe).toEqual([]);
      expect(result.occurrences).toHaveLength(1);
    });
  });

  describe('non-extendable declaring type (W-25371142 gap #10)', () => {
    // dreamhouse-lwc: `private static final String STREET` in a non-virtual
    // test class vs `address.street = STREET;` where `address` is a type from
    // another file. Apex names are case-insensitive, so `street` matches the
    // target by name; the receiver type is declared elsewhere.
    const src = `public class GeoTest {
    private static final String STREET = '1 Main';
    public void t() {
        GeoService.GeoAddress address = new GeoService.GeoAddress();
        address.street = STREET;
    }
}`;
    const uri = 'file:///test/GeoTest.cls';
    const target = { name: 'STREET', kind: 'field' };

    it('skips a cross-file receiver when the declaring type cannot be extended', () => {
      const table = parseSource(src, uri);
      const result = findFieldOccurrences(table, uri, target, 'GeoTest', false);

      expect(result.unsafe).toEqual([]);
      expect(result.skipped.map((s) => s.reason)).toEqual([
        expect.stringContaining('receiver-type-mismatch-non-extendable'),
      ]);
      // The real bare `STREET` usage (RHS) is still an occurrence.
      expect(result.occurrences).toHaveLength(1);
      expect(result.occurrences[0].identifierRange.startColumn).toBe(25);
    });

    it('still declines when the declaring type is extendable (virtual/abstract/interface)', () => {
      const table = parseSource(src, uri);
      const result = findFieldOccurrences(table, uri, target, 'GeoTest', true);

      expect(result.unsafe).toHaveLength(1);
      expect(result.unsafe[0].reason).toContain('receiver-subtype-unprovable');
    });

    it("stays conservative when the receiver shares the declaring type's simple name", () => {
      const table = parseSource(
        `public class GeoTest {
    private static final String STREET = '1 Main';
    public void t() {
        Address address = new Address();
        address.street = STREET;
    }
}`,
        uri,
      );
      const result = findFieldOccurrences(
        table,
        uri,
        target,
        'ns.Address',
        false,
      );
      expect(
        result.skipped.filter((x) => x.reason.startsWith('receiver-type')),
      ).toEqual([]);
      expect(result.unsafe).toHaveLength(1);
    });

    it('defaults to the conservative (extendable) behaviour', () => {
      const table = parseSource(src, uri);
      const result = findFieldOccurrences(table, uri, target, 'GeoTest');

      expect(result.unsafe).toHaveLength(1);
      expect(result.skipped).toEqual([]);
    });
  });

  it('flags a non-local mismatched receiver as unsafe (cannot prove unrelated cross-file)', () => {
    // `Other` is NOT declared in this candidate file, so its supertype chain is
    // unknown here — it COULD be `Other extends Account` in Other.cls, making
    // `other.total` an inherited `Account.total`. This parse cannot refute that,
    // so it must be `unsafe` (→ decline), NOT a proven skip (W-23631086 review
    // finding #1: a cross-file subtype receiver must never be silently dropped
    // while the declaration renames).
    const src = `public class Caller {
    public void test() {
        Other other = new Other();
        other.total = 99;
    }
}`;
    const table = parseSource(src, 'file:///test/Caller.cls');

    const result = findFieldOccurrences(
      table,
      'file:///test/Caller.cls',
      { name: 'total', kind: 'field' },
      'Account', // Looking for Account.total, not Other.total
    );

    expect(result.occurrences.length).toBe(0);
    expect(result.skipped.length).toBe(0);
    expect(result.unsafe.length).toBeGreaterThanOrEqual(1);
    expect(result.unsafe[0].reason).toContain('receiver-subtype-unprovable');
  });

  it('skips chained field access as unresolvable or mismatched', () => {
    const src = `public class Caller {
    public void test() {
        Container a = new Container();
        a.inner.total = 5;
    }
}`;
    const table = parseSource(src, 'file:///test/Caller.cls');

    const result = findFieldOccurrences(
      table,
      'file:///test/Caller.cls',
      { name: 'total', kind: 'field' },
      'Account',
    );

    // Chained `a.inner.total` emits co-located receivers for BOTH the root `a`
    // and the immediate receiver `inner`, so it is classified as a chained access
    // (`chained-receiver-unprovable`) and declined — never a real Account.total
    // occurrence and never a safe skip.
    expect(result.occurrences.length).toBe(0);
    expect(result.skipped.length).toBe(0);
    expect(result.unsafe.length).toBeGreaterThanOrEqual(1);
    expect(
      result.unsafe.some((n) => n.reason.includes('chained-receiver')),
    ).toBe(true);
  });

  it('safely skips implicit-this usage in an UNRELATED type with no superclass', () => {
    // `Other` extends nothing, so its bare `total` cannot be an inherited
    // Account.total — it is a genuinely unrelated field. Safe to skip (the
    // caller still renames Account.total elsewhere); NOT unsafe.
    const src = `public class Other {
    public Integer total;

    public void use() {
        total = 99;
    }
}`;
    const table = parseSource(src, 'file:///test/Other.cls');

    const result = findFieldOccurrences(
      table,
      'file:///test/Other.cls',
      { name: 'total', kind: 'field' },
      'Account', // Looking for Account.total, not Other.total
    );

    expect(result.occurrences.length).toBe(0);
    expect(result.unsafe.length).toBe(0);
    expect(result.skipped.length).toBeGreaterThanOrEqual(1);
    expect(result.skipped[0].reason).toContain('implicit-this-unrelated-type');
  });

  it('flags implicit-this usage in a SUBCLASS (has superclass) as unsafe', () => {
    // `Sub extends Account` COULD inherit Account.total, and this single-file
    // parse can't prove the chain, so a bare `total` in Sub is unsafe → decline.
    const src = `public class Sub extends Account {
    public void use() {
        total = 99;
    }
}`;
    const table = parseSource(src, 'file:///test/Sub.cls');

    const result = findFieldOccurrences(
      table,
      'file:///test/Sub.cls',
      { name: 'total', kind: 'field' },
      'Account',
    );

    expect(result.occurrences.length).toBe(0);
    expect(result.unsafe.length).toBeGreaterThanOrEqual(1);
    expect(result.unsafe[0].reason).toContain(
      'implicit-this-possible-inherited',
    );
  });

  it('handles method argument form of qualified field access', () => {
    const src = `public class Caller {
    public void test() {
        Account acct = new Account();
        process(acct.total);
    }
    public void process(Integer x) {}
}`;
    const table = parseSource(src, 'file:///test/Caller.cls');

    const result = findFieldOccurrences(
      table,
      'file:///test/Caller.cls',
      { name: 'total', kind: 'field' },
      'Account',
    );

    // The method arg `process(acct.total)` should be found (receiver type = Account).
    expect(result.occurrences.length).toBeGreaterThanOrEqual(1);

    const occ = result.occurrences[0];
    expect(occ.uri).toBe('file:///test/Caller.cls');
    // Line 4 (1-based) = `process(acct.total);`
    expect(occ.identifierRange.startLine).toBe(4);
  });

  // --- Adversarial-review regressions (W-23631084) ---------------------------

  it('does NOT rename a local variable that shadows the field name', () => {
    // A local `total` shadowing the field `total`: its usages are VARIABLE_USAGE
    // (which findOccurrencesInFile surfaces for the `field` kind), but they are
    // LOCAL, not implicit-this field access. Renaming them would corrupt code.
    const src = `public class Account {
    public Integer total;

    public void compute() {
        Integer total = 0;
        total = total + 1;
    }
}`;
    const table = parseSource(src, 'file:///test/Account.cls');
    const result = findFieldOccurrences(
      table,
      'file:///test/Account.cls',
      { name: 'total', kind: 'field' },
      'Account',
    );

    // None of the local usages are treated as field occurrences.
    expect(result.occurrences.length).toBe(0);
    expect(
      result.skipped.every((s) => s.reason === 'local-variable-shadow'),
    ).toBe(true);
    expect(result.skipped.length).toBeGreaterThan(0);
  });

  it('renames explicit this.field occurrences', () => {
    const src = `public class Account {
    public Integer total;

    public void inc() {
        this.total = this.total + 1;
    }
}`;
    const table = parseSource(src, 'file:///test/Account.cls');
    const result = findFieldOccurrences(
      table,
      'file:///test/Account.cls',
      { name: 'total', kind: 'field' },
      'Account',
    );

    // Both `this.total` usages resolve (receiver `this` → enclosing type Account).
    expect(result.occurrences.length).toBe(2);
    expect(
      result.occurrences.every((o) => o.identifierRange.startLine === 5),
    ).toBe(true);
  });

  // --- W-23631084 review regressions: inherited-field references ------------
  // A single-file standalone parse cannot resolve a subclass→superclass
  // relationship, so a reference that MIGHT be the inherited field must be
  // flagged `unsafe` (→ caller declines) rather than silently skipped while the
  // declaration is renamed (which would emit a broken partial edit).

  it('flags super.field in a subclass as unsafe when renaming the ancestor field', () => {
    // `super.total` in Child refers to Account.total (Account declares it). This
    // file alone cannot prove Child extends Account, so `super` must NOT be
    // attributed to the enclosing type (Child) and dismissed — it is unsafe.
    const src = `public class Child extends Account {
    public void bump() {
        super.total = super.total + 1;
    }
}`;
    const table = parseSource(src, 'file:///test/Child.cls');
    const result = findFieldOccurrences(
      table,
      'file:///test/Child.cls',
      { name: 'total', kind: 'field' },
      'Account',
    );

    // No confirmed occurrences, and the super.total references are unsafe (never
    // safely skipped) so the caller declines rather than renaming Account.total
    // and leaving super.total dangling. (The parser emits `super` mostly as a
    // CLASS_REFERENCE, so some occurrences reach the implicit-this branch and
    // others the unresolvable-receiver branch — both are `unsafe`; what matters
    // is that NONE are safely skipped and NONE are confirmed occurrences.)
    expect(result.occurrences.length).toBe(0);
    expect(result.skipped.length).toBe(0);
    expect(result.unsafe.length).toBeGreaterThanOrEqual(1);
  });

  it('flags a bare inherited field read/write in a subclass as unsafe', () => {
    // Bare `total` in Child (extends Account) legitimately resolves to
    // Account.total. The enclosing type is Child, not Account, and this parse
    // can't prove the inheritance — so it is unsafe, not a safe skip.
    const src = `public class Child extends Account {
    public void bump() {
        total = 1;
        Integer x = total;
    }
}`;
    const table = parseSource(src, 'file:///test/Child.cls');
    const result = findFieldOccurrences(
      table,
      'file:///test/Child.cls',
      { name: 'total', kind: 'field' },
      'Account',
    );

    expect(result.occurrences.length).toBe(0);
    expect(result.unsafe.length).toBeGreaterThanOrEqual(1);
    expect(
      result.unsafe.every((u) =>
        u.reason.startsWith('implicit-this-possible-inherited'),
      ),
    ).toBe(true);
  });

  it('does NOT match an inner class field when renaming the outer field', () => {
    // Outer and Inner both declare `total`. A bare `total` inside Inner.f() must
    // resolve to Inner (innermost enclosing type), not Outer.
    const src = `public class Outer {
    public Integer total;

    public class Inner {
        public Integer total;

        public void f() {
            total = 5;
        }
    }
}`;
    const table = parseSource(src, 'file:///test/Outer.cls');
    const result = findFieldOccurrences(
      table,
      'file:///test/Outer.cls',
      { name: 'total', kind: 'field' },
      'Outer',
    );

    // Inner.f()'s `total` is Inner-scoped → not an Outer.total occurrence, so it
    // is never renamed. Inner declares no superclass, so it cannot inherit
    // Outer.total — the bare `total` is a genuinely unrelated field, safely
    // skipped (not unsafe), and the rename is NOT declined.
    expect(result.occurrences.length).toBe(0);
    expect(result.unsafe.length).toBe(0);
  });

  // --- W-23631086 review finding #1: subtype receiver must not be a proven skip
  // A qualified receiver whose resolved type is a locally-visible SUBCLASS of the
  // declaring type is an INHERITED reference to the target field. Standalone we
  // can't prove the chain does NOT reach the declaring type, so it must be
  // `unsafe` (→ decline), NOT `skipped` (which would rename the declaration and
  // leave the subtype access dangling).

  it('flags a direct-subclass qualified receiver as unsafe (not a proven skip)', () => {
    // Child extends Base (both visible here as inner types). `c.total` where
    // c: Child is a possible inherited Base.total access. Renaming Base.total
    // must NOT silently drop it.
    const src = `public class Holder {
    public class Child extends Base {}

    public void use() {
        Child c = new Child();
        c.total = 1;
    }
}`;
    const table = parseSource(src, 'file:///test/Holder.cls');
    const result = findFieldOccurrences(
      table,
      'file:///test/Holder.cls',
      { name: 'total', kind: 'field' },
      'Base',
    );

    expect(result.occurrences.length).toBe(0);
    expect(result.skipped.length).toBe(0);
    expect(result.unsafe.length).toBeGreaterThanOrEqual(1);
    expect(result.unsafe[0].reason).toContain('receiver-subtype-unprovable');
  });

  it('flags a transitive-subclass qualified receiver as unsafe', () => {
    // GrandChild extends Child (which itself extends something, unknown here).
    // GrandChild declares a superclass → its ancestry could reach Base →
    // unprovable → unsafe.
    const src = `public class Holder {
    public class GrandChild extends Child {}

    public void use() {
        GrandChild g = new GrandChild();
        g.total = 1;
    }
}`;
    const table = parseSource(src, 'file:///test/Holder.cls');
    const result = findFieldOccurrences(
      table,
      'file:///test/Holder.cls',
      { name: 'total', kind: 'field' },
      'Base',
    );

    expect(result.occurrences.length).toBe(0);
    expect(result.unsafe.length).toBeGreaterThanOrEqual(1);
    expect(result.unsafe[0].reason).toContain('receiver-subtype-unprovable');
  });

  it('still safely skips a mismatched receiver with NO superclass', () => {
    // `Other` (declared locally, extends nothing) cannot inherit Account.total,
    // so `other.total` is a proven-unrelated field access → safe skip, NOT
    // unsafe. This is the disambiguation that keeps the cross-file rename usable.
    const src = `public class Holder {
    public class Other {}

    public void use() {
        Other other = new Other();
        other.total = 1;
    }
}`;
    const table = parseSource(src, 'file:///test/Holder.cls');
    const result = findFieldOccurrences(
      table,
      'file:///test/Holder.cls',
      { name: 'total', kind: 'field' },
      'Account',
    );

    expect(result.occurrences.length).toBe(0);
    expect(result.unsafe.length).toBe(0);
    expect(result.skipped.length).toBeGreaterThanOrEqual(1);
    expect(result.skipped[0].reason).toContain('receiver-type-mismatch');
  });

  // --- W-23631086 review finding #2: FQN-anchored nested-type disambiguation
  // `OuterOne.Inner.total` and `OuterTwo.Inner.total` share the short type name
  // `Inner`; only an FQN anchor distinguishes them. The producer sends the
  // graph FQN (which carries a block-scope name duplication like
  // `outerone.outerone.inner`); the op normalizes that to compare equal to its
  // own block-free `outerone.inner`.

  it('matches a nested inner-class field by FQN (block-artifact-insensitive)', () => {
    const src = `public class OuterOne {
    public class Inner {
        public Integer total;
        public void f() { total = 1; }
    }
}`;
    const table = parseSource(src, 'file:///test/OuterOne.cls');
    // Producer sends the graph FQN with the block-scope name duplication.
    const result = findFieldOccurrences(
      table,
      'file:///test/OuterOne.cls',
      { name: 'total', kind: 'field' },
      'outerone.outerone.inner',
    );

    // The declaration + the bare `total` inside Inner.f() are OuterOne.Inner's.
    expect(result.occurrences.length).toBeGreaterThanOrEqual(1);
    expect(result.unsafe.length).toBe(0);
  });

  it('does NOT match a different outer class`s same-named inner-class field', () => {
    // OuterTwo.Inner.total must NOT match when renaming OuterOne.Inner.total.
    const src = `public class OuterTwo {
    public class Inner {
        public Integer total;
        public void f() { total = 1; }
    }
}`;
    const table = parseSource(src, 'file:///test/OuterTwo.cls');
    const result = findFieldOccurrences(
      table,
      'file:///test/OuterTwo.cls',
      { name: 'total', kind: 'field' },
      'outerone.outerone.inner', // renaming OuterOne.Inner.total
    );

    // OuterTwo.Inner is a different FQN → the bare `total` is unrelated. Inner
    // declares no superclass → safe skip, not unsafe.
    expect(result.occurrences.length).toBe(0);
    expect(result.unsafe.length).toBe(0);
    expect(result.skipped.length).toBeGreaterThanOrEqual(1);
  });

  // --- W-23631086 review finding #4: static field access (`Type.total`) --------
  // `Account.total` emits a co-located class qualifier at the field token; the
  // op recognizes a non-variable receiver as a static type qualifier.

  it('matches a static field access `Type.total` of the declaring type', () => {
    const src = `public class Caller {
    public void t() {
        Integer x = Account.total;
        Account.total = 5;
    }
}`;
    const table = parseSource(src, 'file:///test/Caller.cls');
    const result = findFieldOccurrences(
      table,
      'file:///test/Caller.cls',
      { name: 'total', kind: 'field' },
      'Account',
    );

    // Both static accesses (read + assign) are occurrences of Account.total.
    expect(result.occurrences.length).toBe(2);
    expect(result.unsafe.length).toBe(0);
  });

  it('flags a static field access of a non-local DIFFERENT type as unsafe', () => {
    const src = `public class Caller {
    public void t() {
        Integer x = Other.total;
    }
}`;
    const table = parseSource(src, 'file:///test/Caller.cls');
    const result = findFieldOccurrences(
      table,
      'file:///test/Caller.cls',
      { name: 'total', kind: 'field' },
      'Account',
    );

    // `Other.total` is a static access of a type not declared here. Static
    // members ARE inherited in Apex, so if `Other extends Account` in Other.cls
    // this IS `Account.total`. Its hierarchy is unknown standalone → unprovable
    // → unsafe (→ decline), not a silent skip (W-23631086 review finding #1).
    expect(result.occurrences.length).toBe(0);
    expect(result.skipped.length).toBe(0);
    expect(result.unsafe.length).toBeGreaterThanOrEqual(1);
    expect(result.unsafe[0].reason).toContain('receiver-subtype-unprovable');
  });

  // --- W-23631084 P1: IN-FILE-resolvable static qualifier (`Type.field`) --------
  // When the static qualifier type resolves WITHIN this standalone-parsed file the
  // parser emits it as a CLASS_REFERENCE (not a VARIABLE_USAGE) co-located at the
  // field-access start position. Before the fix that receiver was invisible to the
  // VARIABLE_USAGE receiver index, so the access fell through to the bare
  // implicit-`this` branch and was classified by the ENCLOSING type — dropping a
  // real occurrence (Manifestation A) or renaming an unrelated sibling's static
  // field (Manifestation B).

  it('finds an inner-class access of the OUTER type static field (Manifestation A)', () => {
    // `Account.total` inside the nested Helper IS Account.total (Account is the
    // declaring type). The qualifier `Account` resolves in-file to a CLASS_REFERENCE
    // co-located at the `total` token; without the static-qualifier index this fell
    // to Case 2 and was skipped as `implicit-this-unrelated-type:Helper`.
    const src = `public class Account {
    public static Integer total;
    public class Helper {
        void m() { Account.total = 5; }
    }
}`;
    const table = parseSource(src, 'file:///test/Account.cls');
    const result = findFieldOccurrences(
      table,
      'file:///test/Account.cls',
      { name: 'total', kind: 'field' },
      'Account',
    );

    // The declaration + the `Account.total` static access inside Helper.
    expect(result.occurrences.length).toBeGreaterThanOrEqual(1);
    expect(result.skipped.length).toBe(0);
    expect(result.unsafe.length).toBe(0);
    // The static access inside Helper (line 4) is among the occurrences.
    expect(
      result.occurrences.some((o) => o.identifierRange.startLine === 4),
    ).toBe(true);
  });

  it('does NOT rename an unrelated sibling static access (Manifestation B)', () => {
    // Renaming Root.Foo.total. `Account.total` targets Root.Account (a DIFFERENT
    // type), so it must be a proven SKIP (never renamed, never declining the whole
    // rename); only `this.total` (Foo's own field) is a real occurrence. Before the
    // fix, the sibling `Account.total` was mis-attributed to the enclosing Foo (the
    // declaring type) and wrongly renamed.
    const src = `public class Root {
    public class Account { public static Integer total; }
    public class Foo {
        Integer total;
        void m() { Account.total = 3; this.total = 9; }
    }
}`;
    const table = parseSource(src, 'file:///test/Root.cls');
    const result = findFieldOccurrences(
      table,
      'file:///test/Root.cls',
      { name: 'total', kind: 'field' },
      'Root.Foo',
    );

    // `Account.total` (Root.Account) is provably a different type's static field →
    // skipped, NOT unsafe and NOT renamed.
    expect(result.unsafe.length).toBe(0);
    expect(
      result.skipped.some((s) =>
        s.reason.startsWith('static-qualifier-unrelated-type'),
      ),
    ).toBe(true);
    // Only `this.total` (Foo's own field) survives as an occurrence — the sibling
    // `Account.total` was renamed before the fix (2 occurrences), now it is not.
    expect(result.occurrences.length).toBe(1);
  });

  it('matches a same-type static self-reference (`Account.total` inside Account)', () => {
    // A static access of the enclosing/declaring type via its own name resolves
    // in-file to the declaring type → occurrence.
    const src = `public class Account {
    public static Integer total;
    public void t() {
        Account.total = 5;
    }
}`;
    const table = parseSource(src, 'file:///test/Account.cls');
    const result = findFieldOccurrences(
      table,
      'file:///test/Account.cls',
      { name: 'total', kind: 'field' },
      'Account',
    );

    expect(result.occurrences.length).toBeGreaterThanOrEqual(1);
    expect(result.skipped.length).toBe(0);
    expect(result.unsafe.length).toBe(0);
    expect(
      result.occurrences.some((o) => o.identifierRange.startLine === 4),
    ).toBe(true);
  });

  it('declines a chained static access `Outer.Inner.total` (regression guard)', () => {
    // A multi-hop static chain must remain UNSAFE — the single-static-qualifier
    // branch must not swallow it; chain detection (chainNodes length ≥ 3) fires
    // first.
    const src = `public class Caller {
    public class Outer { public class Inner { public static Integer total; } }
    public void t() {
        Integer x = Outer.Inner.total;
    }
}`;
    const table = parseSource(src, 'file:///test/Caller.cls');
    const result = findFieldOccurrences(
      table,
      'file:///test/Caller.cls',
      { name: 'total', kind: 'field' },
      'Caller.Outer.Inner',
    );

    expect(result.occurrences.length).toBe(0);
    expect(result.skipped.length).toBe(0);
    expect(
      result.unsafe.some((u) => u.reason.startsWith('chained-receiver')),
    ).toBe(true);
  });

  it('flags a cross-file subclass receiver (declaration not in this file) as unsafe', () => {
    // The reviewer's exact reproduction: a plain caller file with `Child c;
    // c.total` where `Child` is declared ELSEWHERE (Child.cls, `Child extends
    // Base`). Standalone, findLocalType('Child') is null, so we cannot prove
    // Child is outside Base's subtype cone. Renaming `Base.total` must NOT drop
    // `c.total` as a proven skip — it is unsafe → the whole rename declines.
    const src = `public class Caller {
    public void use(Child c) {
        c.total = 1;
        Integer x = c.total;
    }
}`;
    const table = parseSource(src, 'file:///test/Caller.cls');
    const result = findFieldOccurrences(
      table,
      'file:///test/Caller.cls',
      { name: 'total', kind: 'field' },
      'Base',
    );

    expect(result.occurrences.length).toBe(0);
    expect(result.skipped.length).toBe(0);
    expect(result.unsafe.length).toBeGreaterThanOrEqual(1);
    expect(
      result.unsafe.every((u) =>
        u.reason.startsWith('receiver-subtype-unprovable'),
      ),
    ).toBe(true);
  });

  // --- W-23631086 re-review P1: chained receivers must not be classified by the
  // ROOT receiver. `a.inner.total` emits co-located receivers for BOTH `a` (root)
  // and `inner` (immediate); classifying by `a` (a local Container with no
  // superclass) would treat a real `inner.total` (inner: Account) as unrelated
  // and skip it. A chained access must be `unsafe` → decline.

  it('flags a chained field access as unsafe (root receiver must not classify it)', () => {
    // `inner` is the immediate receiver and is typed Account (the declaring
    // type), so `a.inner.total` IS Account.total — it must NOT be dropped as a
    // Container mismatch while renaming Account.total.
    const src = `public class Caller {
    public class Container {
        public Account inner;
    }
    public void t() {
        Container a = new Container();
        a.inner.total = 5;
    }
}`;
    const table = parseSource(src, 'file:///test/Caller.cls');
    const result = findFieldOccurrences(
      table,
      'file:///test/Caller.cls',
      { name: 'total', kind: 'field' },
      'Account',
    );

    expect(result.occurrences.length).toBe(0);
    expect(result.skipped.length).toBe(0);
    expect(result.unsafe.length).toBeGreaterThanOrEqual(1);
    expect(
      result.unsafe.every((u) => u.reason.startsWith('chained-receiver')),
    ).toBe(true);
  });

  it('declines a chained access whose leaf receiver IS the declaring type', () => {
    // Same shape, renaming the field on the type the leaf receiver resolves to.
    // The occurrence is real but unprovable standalone → unsafe (never skipped).
    const src = `public class Caller {
    public class Wrapper {
        public Account acct;
    }
    public void t() {
        Wrapper w = new Wrapper();
        w.acct.total = 7;
    }
}`;
    const table = parseSource(src, 'file:///test/Caller.cls');
    const result = findFieldOccurrences(
      table,
      'file:///test/Caller.cls',
      { name: 'total', kind: 'field' },
      'Account',
    );

    expect(result.occurrences.length).toBe(0);
    expect(result.skipped.length).toBe(0);
    expect(result.unsafe.length).toBeGreaterThanOrEqual(1);
  });

  // --- W-23631084 re-review P1: chain detection must count the RAW co-located
  // receivers, not distinct identifier text. Name dedup and field-name exclusion
  // each collapse a genuine chain to one apparent receiver and re-open the
  // root-receiver misclassification.

  it('declines a repeated-name chain (a.a.total) — name dedup must not collapse it', () => {
    // Container has `Account a`; the local is also `a`, so BOTH chain receivers
    // are named `a`. A name-deduped receiver set would leave one `a` (Container,
    // no superclass) and wrongly skip, dropping the real `a.a.total` (Account)
    // while renaming Account.total. The raw count is 2 → chain → unsafe.
    const src = `public class Caller {
    public class Container {
        public Account a;
    }
    public void t() {
        Container a = new Container();
        a.a.total = 5;
    }
}`;
    const table = parseSource(src, 'file:///test/Caller.cls');
    const result = findFieldOccurrences(
      table,
      'file:///test/Caller.cls',
      { name: 'total', kind: 'field' },
      'Account',
    );

    expect(result.occurrences.length).toBe(0);
    expect(result.skipped.length).toBe(0);
    expect(result.unsafe.length).toBeGreaterThanOrEqual(1);
    expect(
      result.unsafe.every((u) => u.reason.startsWith('chained-receiver')),
    ).toBe(true);
  });

  it('declines a chain whose immediate receiver is named like the field (a.total.total)', () => {
    // Container has `Account total`; the immediate receiver `total` is named like
    // the target field. A field-name exclusion would drop it, leaving only the
    // root `a` (Container, no superclass) and wrongly skip, dropping the real
    // `a.total.total` (Account). The raw count keeps both → chain → unsafe.
    const src = `public class Caller {
    public class Container {
        public Account total;
    }
    public void t() {
        Container a = new Container();
        a.total.total = 5;
    }
}`;
    const table = parseSource(src, 'file:///test/Caller.cls');
    const result = findFieldOccurrences(
      table,
      'file:///test/Caller.cls',
      { name: 'total', kind: 'field' },
      'Account',
    );

    // The final `.total` (on the Account) is the chained, unprovable reference.
    expect(
      result.unsafe.some((u) => u.reason.startsWith('chained-receiver')),
    ).toBe(true);
    // It must NOT be silently skipped as a Container mismatch.
    expect(
      result.skipped.some((s) => s.reason.startsWith('chained-receiver')),
    ).toBe(false);
    expect(result.occurrences.length).toBe(0);
  });

  // --- W-23631084 re-review P1 (second finding): a chained access must decline
  // in EVERY access form, not just the assignment-LHS write. For a READ /
  // argument / return / condition / `this.`-rooted chain the parser stamps only
  // the ROOT (or nothing) as a co-located receiver, so a count-only heuristic
  // would mis-classify the leaf by its root receiver — dropping a real reference
  // (dangling) or renaming an unrelated one (corruption). Detection uses the
  // parser's whole-expression `chainNodes` (length ≥ 3) which is form-independent.

  // Each case declares `Container.inner : Account` so that `a.inner.total` (or
  // `this.inner.total`) IS a genuine `Account.total` reference that must NOT be
  // dropped while renaming Account.total. The root `a`/`this` resolves to
  // Container/enclosing (no relation to Account), which is exactly the misleading
  // classification the fix must avoid.
  const chainReadForms: Array<{ label: string; body: string }> = [
    { label: 'read RHS', body: 'Integer x = a.inner.total;' },
    { label: 'method argument', body: 'sink(a.inner.total);' },
    { label: 'binary expression', body: 'Integer x = a.inner.total + 1;' },
    { label: 'ternary', body: 'Integer x = true ? a.inner.total : 0;' },
  ];
  for (const form of chainReadForms) {
    it(`declines a chained access in ${form.label} form (not just write LHS)`, () => {
      const src = `public class Caller {
    public class Container {
        public Account inner;
    }
    public void sink(Integer i) {}
    public void t() {
        Container a = new Container();
        ${form.body}
    }
}`;
      const table = parseSource(src, 'file:///test/Caller.cls');
      const result = findFieldOccurrences(
        table,
        'file:///test/Caller.cls',
        { name: 'total', kind: 'field' },
        'Account',
      );

      expect(result.occurrences.length).toBe(0);
      // Must be classified unsafe (decline), never a silent skip.
      expect(
        result.skipped.some((s) => s.reason.startsWith('chained-receiver')),
      ).toBe(false);
      expect(
        result.unsafe.some((u) => u.reason.startsWith('chained-receiver')),
      ).toBe(true);
    });
  }

  it('declines a `this.`-rooted chained read (this.inner.total)', () => {
    // `this.inner.total` co-locates NO receiver VARIABLE_USAGE at the field token
    // (the root is `this`), so a count-only heuristic would treat it as an
    // implicit-this access on the enclosing type and drop it. The length-≥3
    // chainNodes signal catches it.
    const src = `public class Caller {
    public Account inner;
    public void t() {
        Integer x = this.inner.total;
    }
}`;
    const table = parseSource(src, 'file:///test/Caller.cls');
    const result = findFieldOccurrences(
      table,
      'file:///test/Caller.cls',
      { name: 'total', kind: 'field' },
      'Account',
    );

    expect(result.occurrences.length).toBe(0);
    expect(
      result.skipped.some((s) => s.reason.startsWith('chained-receiver')),
    ).toBe(false);
    expect(
      result.unsafe.some((u) => u.reason.startsWith('chained-receiver')),
    ).toBe(true);
  });

  it('declines a chained read whose ROOT type IS the declaring type (no over-rename)', () => {
    // Root `a` is Account (the declaring type) but the immediate receiver `inner`
    // is a Container, so `a.inner.total` is Container.total, NOT Account.total.
    // Classifying by the root would wrongly RENAME this unrelated token
    // (corruption). It must decline as a chain instead.
    const src = `public class Caller {
    public class Container {
        public Integer total;
    }
    public void t() {
        Account a = new Account();
        Integer x = a.inner.total;
    }
}`;
    const table = parseSource(src, 'file:///test/Caller.cls');
    const result = findFieldOccurrences(
      table,
      'file:///test/Caller.cls',
      { name: 'total', kind: 'field' },
      'Account',
    );

    // Never a genuine occurrence — must not rename an unrelated Container.total.
    expect(result.occurrences.length).toBe(0);
    expect(
      result.unsafe.some((u) => u.reason.startsWith('chained-receiver')),
    ).toBe(true);
  });

  // --- W-23631084 re-review P1: a NON-VARIABLE immediate receiver (method /
  // constructor result, cast) is a qualified access, NOT implicit-`this`. Its
  // receiver type can't be established standalone, so it must decline — never be
  // dropped (dangling) or rewritten (corruption).

  it('declines a method-result receiver read (getAccount().total)', () => {
    // `getAccount().total` in an unrelated Caller: renaming Account.total, this
    // IS a real Account.total reference. It has no co-located VARIABLE_USAGE
    // receiver (the receiver is a method result), so it must NOT be dropped as an
    // implicit-`this` access on Caller. Decline.
    const src = `public class Caller {
    public Account getAccount() { return null; }
    public void t() {
        Integer x = getAccount().total;
    }
}`;
    const table = parseSource(src, 'file:///test/Caller.cls');
    const result = findFieldOccurrences(
      table,
      'file:///test/Caller.cls',
      { name: 'total', kind: 'field' },
      'Account',
    );

    expect(result.occurrences.length).toBe(0);
    expect(
      result.skipped.some((s) => s.reason.startsWith('implicit-this')),
    ).toBe(false);
    expect(
      result.unsafe.some(
        (u) => u.reason === 'non-variable-receiver-unprovable',
      ),
    ).toBe(true);
  });

  it('does NOT rename a method-result receiver inside the declaring type (getOther().total)', () => {
    // Inside Account, `getOther().total` is Other.total (via the method result),
    // NOT Account.total. Classifying by the enclosing type (Account == declaring)
    // would wrongly RENAME this unrelated token. It must decline instead.
    const src = `public class Account {
    public Other getOther() { return null; }
    public void t() {
        Integer x = getOther().total;
    }
}`;
    const table = parseSource(src, 'file:///test/Account.cls');
    const result = findFieldOccurrences(
      table,
      'file:///test/Account.cls',
      { name: 'total', kind: 'field' },
      'Account',
    );

    // Must NOT rewrite the unrelated Other.total token.
    expect(result.occurrences.length).toBe(0);
    expect(
      result.unsafe.some(
        (u) => u.reason === 'non-variable-receiver-unprovable',
      ),
    ).toBe(true);
  });

  it('declines a cast-result receiver read (((Account)o).total)', () => {
    // A cast receiver: the operand `o` is Object, cast to Account. Its provable
    // relation to the declaring type is not establishable standalone → decline.
    const src = `public class Caller {
    public void t(Object o) {
        Integer x = ((Account) o).total;
    }
}`;
    const table = parseSource(src, 'file:///test/Caller.cls');
    const result = findFieldOccurrences(
      table,
      'file:///test/Caller.cls',
      { name: 'total', kind: 'field' },
      'Account',
    );

    expect(result.occurrences.length).toBe(0);
    expect(
      result.skipped.some((s) => s.reason.startsWith('implicit-this')),
    ).toBe(false);
    expect(
      result.unsafe.some(
        (u) => u.reason === 'non-variable-receiver-unprovable',
      ),
    ).toBe(true);
  });

  // --- W-23631084 re-review P1: a CONSTRUCTOR-result field receiver
  // (`new Account().total`) was entirely absent from the semantic model — the
  // parser dropped the `.total` leaf, so no candidate surfaced and the rename
  // could dangle it. The parser now represents it structurally as a chain whose
  // receiver hop is the constructor at its real range, so the field leaf is a
  // chain leaf with a NON-VARIABLE receiver — classified exactly like the
  // method-result and cast cases (`non-variable-receiver-unprovable`), never a
  // multi-hop `chained-receiver` (the emission is a clean 2-node chain). It must
  // decline in every access form and never be dropped or renamed.

  it('declines a constructor-result receiver read (new Account().total)', () => {
    const src = `public class Caller {
    public void t() {
        Integer x = new Account().total;
    }
}`;
    const table = parseSource(src, 'file:///test/Caller.cls');
    const result = findFieldOccurrences(
      table,
      'file:///test/Caller.cls',
      { name: 'total', kind: 'field' },
      'Account',
    );

    expect(result.occurrences.length).toBe(0);
    expect(result.skipped.length).toBe(0);
    expect(
      result.unsafe.some(
        (u) => u.reason === 'non-variable-receiver-unprovable',
      ),
    ).toBe(true);
  });

  it('declines a constructor-result receiver write (new Account().total = 5)', () => {
    const src = `public class Caller {
    public void t() {
        new Account().total = 5;
    }
}`;
    const table = parseSource(src, 'file:///test/Caller.cls');
    const result = findFieldOccurrences(
      table,
      'file:///test/Caller.cls',
      { name: 'total', kind: 'field' },
      'Account',
    );

    expect(result.occurrences.length).toBe(0);
    expect(result.skipped.length).toBe(0);
    expect(
      result.unsafe.some(
        (u) => u.reason === 'non-variable-receiver-unprovable',
      ),
    ).toBe(true);
  });

  it('does NOT rename a constructor-result receiver inside the declaring type (new Other().total)', () => {
    // Inside Account, `new Other().total` is Other.total via the constructor
    // result, NOT Account.total. It must decline, never be renamed as an
    // occurrence of Account.total (corruption).
    const src = `public class Account {
    public void t() {
        Integer x = new Other().total;
    }
}`;
    const table = parseSource(src, 'file:///test/Account.cls');
    const result = findFieldOccurrences(
      table,
      'file:///test/Account.cls',
      { name: 'total', kind: 'field' },
      'Account',
    );

    expect(result.occurrences.length).toBe(0);
    expect(
      result.unsafe.some(
        (u) => u.reason === 'non-variable-receiver-unprovable',
      ),
    ).toBe(true);
  });

  it('declines a constructor-result receiver on a local nested type', () => {
    // The declaring type is declared locally (nested); `new Account().total`
    // still resolves through a constructor result whose member access cannot be
    // attributed standalone → decline.
    const src = `public class Holder {
    public class Account {
        public Integer total;
    }
    public void t() {
        Integer x = new Account().total;
    }
}`;
    const table = parseSource(src, 'file:///test/Holder.cls');
    const result = findFieldOccurrences(
      table,
      'file:///test/Holder.cls',
      { name: 'total', kind: 'field' },
      'Holder.Account',
    );

    expect(result.occurrences.length).toBe(0);
    expect(
      result.unsafe.some(
        (u) => u.reason === 'non-variable-receiver-unprovable',
      ),
    ).toBe(true);
  });

  // --- W-23631086 re-review P1: findLocalType must not prove a hierarchy
  // mismatch by an AMBIGUOUS leaf name. Two nested `Child` types where one
  // extends the declaring type: matching the first (no-superclass) one would let
  // the real subclass receiver be skipped.

  it('flags a repeated-inner-name subclass receiver as unsafe (no leaf-name false skip)', () => {
    // OuterOne.Child (no superclass) is declared BEFORE OuterTwo.Child extends
    // Base. `c` is OuterTwo.Child, so `c.total` may inherit Base.total. A leaf
    // lookup would pick OuterOne.Child and wrongly skip; the FQN/ambiguity guard
    // must classify it unsafe.
    const src = `public class Holder {
    public class OuterOne {
        public class Child {}
    }
    public class OuterTwo {
        public class Child extends Base {}
    }
    public void t() {
        OuterTwo.Child c = new OuterTwo.Child();
        c.total = 5;
    }
}`;
    const table = parseSource(src, 'file:///test/Holder.cls');
    const result = findFieldOccurrences(
      table,
      'file:///test/Holder.cls',
      { name: 'total', kind: 'field' },
      'Base',
    );

    expect(result.occurrences.length).toBe(0);
    expect(result.skipped.length).toBe(0);
    expect(result.unsafe.length).toBeGreaterThanOrEqual(1);
  });

  it('does not attribute a single-line nested-class bare usage to the outer type', () => {
    // Outer and Inner both declare `total`. When outer + nested class sit on ONE
    // line, both symbol ranges have line-span 0; a line-span selector would pick
    // the FIRST (outer) type and wrongly count Inner.f()'s bare `total` as an
    // Outer.total usage. Column-aware innermost selection must resolve the bare
    // access to Inner, so Outer.total sees 0 occurrences (W-23631084 review).
    // Single logical line (no newline) so outer + nested class share line 1.
    const src =
      'public class Outer { public Integer total; ' +
      'public class Inner { public Integer total; ' +
      'public void f() { total = 5; } } }';
    const table = parseSource(src, 'file:///test/Outer.cls');

    const result = findFieldOccurrences(
      table,
      'file:///test/Outer.cls',
      { name: 'total', kind: 'field' },
      'Outer',
    );

    // The bare `total = 5` inside Inner.f() must NOT be attributed to Outer.total.
    expect(result.occurrences.length).toBe(0);
  });

  it('attributes a single-line nested-class bare usage to the inner type', () => {
    // Companion to the Outer case: renaming Inner.total must find the bare
    // `total = 5` inside Inner.f().
    // Single logical line (no newline) so outer + nested class share line 1.
    const src =
      'public class Outer { public Integer total; ' +
      'public class Inner { public Integer total; ' +
      'public void f() { total = 5; } } }';
    const table = parseSource(src, 'file:///test/Outer.cls');

    const result = findFieldOccurrences(
      table,
      'file:///test/Outer.cls',
      { name: 'total', kind: 'field' },
      'Outer.Inner',
    );

    // Inner's declaration + the bare `total = 5` in Inner.f() are Inner.total.
    expect(result.occurrences.length).toBeGreaterThanOrEqual(1);
    expect(result.skipped.length).toBe(0);
  });
});
