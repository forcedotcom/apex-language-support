/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { CompilerService } from '../../src/parser/compilerService';
import { FullSymbolCollectorListener } from '../../src/parser/listeners/FullSymbolCollectorListener';
import { SymbolTable } from '../../src/types/symbol';

const SRC = [
  'public class Foo {',
  "  String s = 'Foo';",
  '  // Foo in a comment',
  '  Foo make() { return new Foo(); }',
  '}',
].join('\n');

const compile = (collectTokens: boolean) =>
  new CompilerService().compile(
    SRC,
    'file:///t/Foo.cls',
    new FullSymbolCollectorListener(new SymbolTable()),
    { collectTokens },
  );

describe('compile collectTokens (W-23631144)', () => {
  it('records no tokens unless asked', () => {
    expect(compile(false).tokens).toBeUndefined();
  });

  it('records the lexer tokens with exact positions, excluding strings and comments', () => {
    const tokens = compile(true).tokens ?? [];
    expect(tokens.length).toBeGreaterThan(0);
    const foos = tokens
      .filter((t) => t.text.toLowerCase() === 'foo')
      .map((t) => `${t.startLine}:${t.startColumn}-${t.endColumn}`);
    // class name, return type, `new Foo` — not the string or the comment
    expect(foos).toEqual(['1:13-16', '4:2-5', '4:26-29']);
  });

  it('excludes whitespace, comments and EOF', () => {
    const texts = (compile(true).tokens ?? []).map((t) => t.text);
    expect(texts.some((t) => /^\s+$/.test(t))).toBe(false);
    expect(texts.some((t) => t.startsWith('//'))).toBe(false);
    expect(texts).not.toContain('<EOF>');
  });
});
