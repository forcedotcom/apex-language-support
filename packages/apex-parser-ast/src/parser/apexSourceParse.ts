/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { CommonTokenStream, ParserRuleContext } from 'antlr4';
import {
  ApexLexer,
  ApexParser,
  ApexParserFactory,
  BlockContext,
  CompilationUnitContext,
  TriggerUnitContext,
} from '@apexdevtools/apex-parser';

/** Root of an Apex parse: class/interface/enum unit, trigger unit or anonymous block. */
export type ApexParseRoot =
  CompilationUnitContext | TriggerUnitContext | BlockContext;

/**
 * Anonymous Apex (`.apex`) has no grammar entry rule of its own, so its source
 * is wrapped as `{<source>}` and parsed with `parser.block()`. This is the
 * number of synthetic characters that wrap adds before the raw document text.
 */
export const ANONYMOUS_APEX_PREFIX_LENGTH = 1;

/** True when `fileName` denotes a trigger (parsed with the `triggerUnit` rule). */
export const isTriggerFileName = (fileName: string): boolean =>
  fileName.endsWith('.trigger');

/** True when `fileName` denotes anonymous Apex (parsed as a wrapped block). */
export const isAnonymousApexFileName = (fileName: string): boolean =>
  fileName.endsWith('.apex');

/** A lexer/parser pair ready to parse `fileContent` as the right entry rule. */
export interface PreparedApexParse {
  readonly lexer: ApexLexer;
  readonly tokenStream: CommonTokenStream;
  readonly parser: ApexParser;
  readonly isTrigger: boolean;
  readonly isAnonymous: boolean;
  /** Run the entry rule. Attach any error listeners before calling. */
  parse(): ApexParseRoot;
}

/**
 * Build the lexer/parser for `fileContent`, choosing the entry rule from
 * `fileName` (`.trigger` → triggerUnit, `.apex` → wrapped block, otherwise
 * compilationUnit). This is the single place that knows about the anonymous
 * Apex wrap; callers that need a parse tree must go through here so every tree
 * for a document reports the same positions.
 *
 * Position mechanics only: for anonymous Apex, `parse()` shifts the `column`
 * of every line-1 token (except the synthetic brace) back by one before the
 * parser runs, so parser errors, symbols and references use raw-document
 * columns. Character offsets (`token.start`/`token.stop`) are deliberately left
 * relative to the wrapped stream so `token.text` and `CharStream.getText` keep
 * working; convert them with {@link anonymousPrefixLengthOf}.
 */
export const prepareApexParse = (
  fileContent: string,
  fileName: string,
): PreparedApexParse => {
  const isTrigger = isTriggerFileName(fileName);
  const isAnonymous = isAnonymousApexFileName(fileName);
  const lexer = ApexParserFactory.createLexer(
    isAnonymous ? `{${fileContent}}` : fileContent,
  );
  const tokenStream = new CommonTokenStream(lexer);
  const parser = new ApexParser(tokenStream);

  const parse = (): ApexParseRoot => {
    if (isTrigger) {
      return parser.triggerUnit();
    }
    if (!isAnonymous) {
      return parser.compilationUnit();
    }
    // Token 0 is the synthetic brace itself.
    tokenStream.fill();
    for (const token of tokenStream.tokens) {
      if (token.tokenIndex > 0 && token.line === 1 && token.column > 0) {
        token.column -= 1;
      }
    }
    return parser.block();
  };

  return { lexer, tokenStream, parser, isTrigger, isAnonymous, parse };
};

/**
 * Parse `fileContent` with the entry rule implied by `fileName`. Used by
 * validators that need a tree when no cached one was supplied.
 *
 * @param options.suppressErrorListeners remove ANTLR's default console error
 *   listeners first (syntax errors are reported by the main compile, not here).
 */
export const parseApexSource = (
  fileContent: string,
  fileName: string,
  options: { suppressErrorListeners?: boolean } = {},
): ApexParseRoot => {
  const prepared = prepareApexParse(fileContent, fileName);
  if (options.suppressErrorListeners) {
    prepared.parser.removeErrorListeners();
    prepared.lexer.removeErrorListeners();
  }
  return prepared.parse();
};

/**
 * Number of synthetic characters that precede the raw document text in the
 * character stream backing `ctx`'s tokens: {@link ANONYMOUS_APEX_PREFIX_LENGTH}
 * when the tree is an anonymous Apex parse (its root is a bare `block`), else 0.
 *
 * Subtract this from `token.start`/`token.stop` to get raw-document offsets;
 * add it to a document offset to index the token's `CharStream`.
 */
export const anonymousPrefixLengthOf = (ctx: ParserRuleContext): number => {
  let root: ParserRuleContext = ctx;
  while (root.parentCtx) {
    root = root.parentCtx as ParserRuleContext;
  }
  return root instanceof BlockContext ? ANONYMOUS_APEX_PREFIX_LENGTH : 0;
};
