/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import {
  findConstantExtractionForCodeAction,
  findConstantExtractionFromExpression,
  findExpressionForCodeAction,
  findMethodCallForCodeAction,
  nextExtractNameForCodeAction,
  parseForCodeActions,
} from '../../src/utils/codeActionParse';
import { LspRange } from '../../src/utils/expressionRangeFinder';

/**
 * Locate the 0-based line/character of a substring within a source, returning a
 * range covering exactly that substring.
 */
const rangeOf = (source: string, needle: string): LspRange => {
  const lines = source.split('\n');
  for (let line = 0; line < lines.length; line++) {
    const character = lines[line].indexOf(needle);
    if (character !== -1) {
      return {
        start: { line, character },
        end: { line, character: character + needle.length },
      };
    }
  }
  throw new Error(`substring not found in source: ${needle}`);
};

describe('parseForCodeActions', () => {
  const uri = 'file:///test/CodeActionParse.cls';

  it('parses valid source into a usable context for the finders', () => {
    const source = [
      'public class Sample {',
      '  public void run() {',
      '    Integer total = 1 + 2 * 3;',
      '  }',
      '}',
    ].join('\n');

    const context = parseForCodeActions(source, uri);
    expect(context).not.toBeNull();

    const found = findExpressionForCodeAction(
      context,
      rangeOf(source, '2 * 3'),
    );
    expect(found).not.toBeNull();
    // Verbatim source text (whitespace preserved), not the collapsed getText().
    expect(found!.expressionText).toBe('2 * 3');
    // Char span points at the expression's own source offsets.
    expect(source.substring(found!.expressionStart, found!.expressionEnd)).toBe(
      '2 * 3',
    );
  });

  it('returns null on empty source', () => {
    const context = parseForCodeActions('', uri);
    // Empty input yields no usable expression even if a (trivial) tree parses.
    const found = context
      ? findExpressionForCodeAction(context, rangeOf('x', 'x'))
      : null;
    expect(found).toBeNull();
  });

  it('degrades gracefully (never throws) on garbage input', () => {
    const source = 'public class @@@ { void ( { %%% }';
    expect(() => parseForCodeActions(source, uri)).not.toThrow();
    const context = parseForCodeActions(source, uri);
    // No well-formed expression is recoverable from the garbage.
    const found = findExpressionForCodeAction(context, {
      start: { line: 0, character: 20 },
      end: { line: 0, character: 23 },
    });
    expect(found).toBeNull();
  });

  it('null context short-circuits every accessor', () => {
    const range = rangeOf('x', 'x');
    expect(findExpressionForCodeAction(null, range)).toBeNull();
    expect(findConstantExtractionForCodeAction(null, range)).toBeNull();
    expect(findMethodCallForCodeAction(null, range)).toBeNull();
    expect(findExpressionForCodeAction(undefined, range)).toBeNull();
    // The from-expression accessor also tolerates a null/undefined handle.
    expect(findConstantExtractionFromExpression(null)).toBeNull();
    expect(findConstantExtractionFromExpression(undefined)).toBeNull();
  });

  it('derives the constant extraction from an already-found expression (no re-walk)', () => {
    const source = [
      'public class Sample {',
      '  public void run() {',
      "    String greeting = 'hello';",
      '  }',
      '}',
    ].join('\n');

    const context = parseForCodeActions(source, uri);
    const found = findExpressionForCodeAction(
      context,
      rangeOf(source, "'hello'"),
    );
    expect(found).not.toBeNull();

    // Reusing `found` yields the same descriptor the range-based accessor would,
    // without walking the tree a second time.
    const fromExpression = findConstantExtractionFromExpression(found);
    const fromRange = findConstantExtractionForCodeAction(
      context,
      rangeOf(source, "'hello'"),
    );
    expect(fromExpression).toEqual(fromRange);
    expect(fromExpression!.isLiteral).toBe(true);
    expect(fromExpression!.isInner).toBe(false);
  });

  it('reuses a single parse across all three finders (one context, no reparse)', () => {
    const source = [
      'public class Sample {',
      '  public void run() {',
      "    String greeting = 'hello';",
      '  }',
      '}',
    ].join('\n');

    // Parse once; feed the same context to every accessor.
    const context = parseForCodeActions(source, uri);
    expect(context).not.toBeNull();

    const expr = findExpressionForCodeAction(
      context,
      rangeOf(source, "'hello'"),
    );
    const constant = findConstantExtractionForCodeAction(
      context,
      rangeOf(source, "'hello'"),
    );

    expect(expr).not.toBeNull();
    expect(expr!.expressionText).toBe("'hello'");
    expect(constant).not.toBeNull();
    expect(constant!.isLiteral).toBe(true);
    expect(constant!.isInner).toBe(false);
  });

  it('describes a method call at a range via the shared context', () => {
    const source = [
      'public class Sample {',
      '  public void run() {',
      '    Integer r = compute(42);',
      '  }',
      '}',
    ].join('\n');

    const context = parseForCodeActions(source, uri);
    const call = findMethodCallForCodeAction(
      context,
      rangeOf(source, 'compute'),
    );

    expect(call).not.toBeNull();
    expect(call!.methodName).toBe('compute');
    expect(call!.receiver).toBeUndefined();
    expect(call!.returnContext).toBe('variable-initializer');
  });

  it('chooses extraction names from parser-owned declarations', () => {
    const source = [
      'public class Sample {',
      '  public void run() {',
      '    Integer v1 = 1;',
      '    Integer value = 2;',
      '  }',
      '}',
    ].join('\n');

    const context = parseForCodeActions(source, uri);

    expect(nextExtractNameForCodeAction(context)).toBe('v2');
    expect(nextExtractNameForCodeAction(null)).toBeNull();
  });
});

/**
 * Anonymous Apex is parsed as `{<source>}`, so token character offsets run one
 * ahead of the document. The finders must report raw-document offsets.
 */
describe('parseForCodeActions on anonymous Apex (.apex)', () => {
  const uri = 'file:///test/Script.apex';
  const source = ['Integer x = 1 + 2;', 'Integer y = 3 + 4;'].join('\n');

  it('reports raw-document offsets for a line-1 expression', () => {
    const context = parseForCodeActions(source, uri);
    const found = findExpressionForCodeAction(
      context,
      rangeOf(source, '1 + 2'),
    );

    expect(found).not.toBeNull();
    expect(found!.expressionStart).toBe(12);
    expect(found!.expressionEnd).toBe(17);
    expect(found!.statementStart).toBe(0);
    expect(found!.indent).toBe('');
    expect(found!.expressionText).toBe('1 + 2');
    expect(source.substring(found!.expressionStart, found!.expressionEnd)).toBe(
      '1 + 2',
    );
  });

  it('reports raw-document offsets for a line-2 expression', () => {
    const context = parseForCodeActions(source, uri);
    const found = findExpressionForCodeAction(
      context,
      rangeOf(source, '3 + 4'),
    );

    expect(found).not.toBeNull();
    expect(found!.expressionStart).toBe(31);
    expect(found!.expressionEnd).toBe(36);
    expect(found!.statementStart).toBe(19);
    expect(found!.expressionText).toBe('3 + 4');
  });

  it('measures line-1 indentation from the document, not the synthetic brace', () => {
    const indented = '  Integer x = 1 + 2;';
    const context = parseForCodeActions(indented, uri);
    const found = findExpressionForCodeAction(
      context,
      rangeOf(indented, '1 + 2'),
    );

    expect(found).not.toBeNull();
    expect(found!.indent).toBe('  ');
    expect(found!.statementStart).toBe(2);
    expect(found!.expressionStart).toBe(14);
  });

  it('keeps .cls offsets unchanged', () => {
    const cls = 'class A { void m() { Integer x = 1 + 2; } }';
    const context = parseForCodeActions(cls, 'file:///test/A.cls');
    const found = findExpressionForCodeAction(context, rangeOf(cls, '1 + 2'));

    expect(found).not.toBeNull();
    expect(found!.expressionStart).toBe(33);
    expect(found!.expressionEnd).toBe(38);
    expect(found!.statementStart).toBe(21);
  });
});
