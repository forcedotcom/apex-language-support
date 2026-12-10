/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { CompilerService } from '../../../../src/parser/compilerService';
import { FullSymbolCollectorListener } from '../../../../src/parser/listeners/FullSymbolCollectorListener';
import { SymbolTable } from '../../../../src/types/symbol';
import type { ApexSymbol } from '../../../../src/types/symbol';
import { haveEquivalentParameterTypes } from '../../../../src/semantics/validation/utils/methodSignatureUtils';

const methodsOf = (source: string): Map<string, ApexSymbol> => {
  const table = new SymbolTable();
  const compiled = new CompilerService().compile(
    source,
    'file:///src/Sig.cls',
    new FullSymbolCollectorListener(table),
    { collectReferences: true, resolveReferences: true },
  );
  const result = compiled.result as SymbolTable;
  return new Map(
    result
      .getAllSymbols()
      .filter((s) => s.kind === 'method')
      .map((s) => [s.name.toLowerCase(), s]),
  );
};

const pair = (
  paramsA: string,
  paramsB: string,
  nameA = 'a',
  nameB = 'b',
): boolean => {
  const methods = methodsOf(
    `public class Sig { public void ${nameA}(${paramsA}) {} public void ${nameB}(${paramsB}) {} }`,
  );
  return haveEquivalentParameterTypes(methods.get(nameA)!, methods.get(nameB)!);
};

describe('haveEquivalentParameterTypes', () => {
  it('treats String and System.String as equivalent', () => {
    expect(pair('String s', 'System.String s')).toBe(true);
  });

  it('distinguishes different types', () => {
    expect(pair('Integer n', 'String s')).toBe(false);
  });

  it('distinguishes generic type arguments', () => {
    expect(pair('List<Integer> l', 'List<String> l')).toBe(false);
  });

  it('matches generic arguments spelled with and without qualifier', () => {
    expect(pair('List<String> l', 'List<System.String> l')).toBe(true);
  });

  it('distinguishes map value types', () => {
    expect(pair('Map<String,Integer> m', 'Map<String,Long> m')).toBe(false);
  });

  it('normalizes arrays to List', () => {
    expect(pair('String[] s', 'List<String> s')).toBe(true);
  });

  it('returns false for different arity', () => {
    expect(pair('String s', 'String s, Integer n')).toBe(false);
  });

  it('ignores method names', () => {
    expect(pair('String s', 'String s', 'foo', 'bar')).toBe(true);
  });

  it('returns false for non-method symbols', () => {
    const table = new SymbolTable();
    const compiled = new CompilerService().compile(
      'public class Sig { Integer f; }',
      'file:///src/Sig.cls',
      new FullSymbolCollectorListener(table),
      {},
    );
    const field = (compiled.result as SymbolTable)
      .getAllSymbols()
      .find((s) => s.kind === 'field')!;
    expect(haveEquivalentParameterTypes(field, field)).toBe(false);
  });
});
