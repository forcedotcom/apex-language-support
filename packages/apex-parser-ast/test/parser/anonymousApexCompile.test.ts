/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { CompilerService } from '../../src/parser/compilerService';
import { FullSymbolCollectorListener } from '../../src/parser/listeners/FullSymbolCollectorListener';
import { SymbolKind, SymbolTable } from '../../src/types/symbol';

/**
 * Anonymous Apex (.apex) is parsed as a bare block wrapped in a synthetic `{ }`.
 * These tests pin that FullSymbolCollectorListener still collects symbols for
 * it and that locations match the raw (unwrapped) document positions.
 */
describe('anonymous Apex compile with FullSymbolCollectorListener', () => {
  const compile = (source: string, fileName: string) => {
    const table = new SymbolTable();
    const result = new CompilerService().compile(
      source,
      fileName,
      new FullSymbolCollectorListener(table),
    );
    return { table, result };
  };

  const source = [
    'Integer count = 1;',
    'count = count + 1;',
    'for (Integer i = 0; i < 3; i++) { count += i; }',
  ].join('\n');

  it('collects variable symbols for a .apex script', () => {
    const { table } = compile(source, 'file:///test/Script.apex');
    const names = table
      .getAllSymbols()
      .filter((s) => s.kind === SymbolKind.Variable)
      .map((s) => s.name);
    expect(names).toContain('count');
    expect(names).toContain('i');
  });

  it('reports line-1 columns that match the raw source', () => {
    const { table } = compile(source, 'file:///test/Script.apex');
    const count = table
      .getAllSymbols()
      .find((s) => s.kind === SymbolKind.Variable && s.name === 'count');
    expect(count?.location.identifierRange.startLine).toBe(1);
    expect(count?.location.identifierRange.startColumn).toBe(8);
    expect(count?.location.identifierRange.endColumn).toBe(13);
  });

  it('leaves line-2+ columns unchanged', () => {
    const { table } = compile(source, 'file:///test/Script.apex');
    const i = table
      .getAllSymbols()
      .find((s) => s.kind === SymbolKind.Variable && s.name === 'i');
    expect(i?.location.identifierRange.startLine).toBe(3);
    // 'for (Integer i' -> `i` at column 13
    expect(i?.location.identifierRange.startColumn).toBe(13);
  });

  it('reports a line-1 syntax error at the raw column', () => {
    const { result } = compile('Integer = ;', 'file:///test/Bad.apex');
    const syntax = result.errors.filter((e) => e.type === 'syntax');
    expect(syntax.length).toBeGreaterThan(0);
    const first = syntax[0]!;
    expect(first.line).toBe(1);
    expect(first.column).toBeGreaterThanOrEqual(0);
    expect(first.column).toBeLessThanOrEqual('Integer = ;'.length);
  });

  it('keeps .cls columns unchanged', () => {
    const { table } = compile(
      'public class A { Integer count; }',
      'file:///test/A.cls',
    );
    const count = table
      .getAllSymbols()
      .find((s) => s.kind === SymbolKind.Field && s.name === 'count');
    expect(count?.location.identifierRange.startLine).toBe(1);
    expect(count?.location.identifierRange.startColumn).toBe(25);
  });

  it('keeps .trigger compile unaffected', () => {
    const { table } = compile(
      'trigger T on Account (before insert) { Integer n = 1; }',
      'file:///test/T.trigger',
    );
    const trigger = table
      .getAllSymbols()
      .find((s) => s.kind === SymbolKind.Trigger && s.name === 'T');
    expect(trigger?.location.identifierRange.startLine).toBe(1);
    expect(trigger?.location.identifierRange.startColumn).toBe(8);
  });
});
