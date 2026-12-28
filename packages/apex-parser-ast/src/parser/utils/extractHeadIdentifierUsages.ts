/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import type { ParserRuleContext } from 'antlr4';
import {
  ArrayExpressionContext,
  CastExpressionContext,
  DotExpressionContext,
  IdPrimaryContext,
  PrimaryExpressionContext,
  SubExpressionContext,
} from '@apexdevtools/apex-parser';
import { isContextType } from '../../utils/contextTypeGuards';
import type { SymbolLocation } from '../../types/symbol';

/** A variable-like head identifier together with its own token location. */
export interface HeadIdentifierUsage {
  readonly name: string;
  readonly location: SymbolLocation;
}

/**
 * Head-identifier usages of an expression, each with its OWN token location.
 *
 * Walks the parse tree and yields only variable-like heads (`IdPrimary`,
 * `this`). Member names (`anyId`) and method names (`dotMethodCall` /
 * `methodCall`) are never yielded: the chain machinery owns member ranges.
 * Replaces emitting one whole-expression-ranged VARIABLE_USAGE per extracted
 * name (W-25371142 gap #2).
 *
 * @param locate maps a parse-tree node to the listener's reference location
 */
export const extractHeadIdentifierUsages = (
  expr: unknown,
  locate: (ctx: ParserRuleContext) => SymbolLocation,
): HeadIdentifierUsage[] => {
  const expression = expr as ParserRuleContext | null | undefined;
  if (!expression) return [];

  if (isContextType(expression, IdPrimaryContext)) {
    const idNode = expression.id();
    return idNode ? [{ name: idNode.getText(), location: locate(idNode) }] : [];
  }
  if (isContextType(expression, DotExpressionContext)) {
    // Member / method name is intentionally dropped; only the receiver head.
    return extractHeadIdentifierUsages(expression.expression(), locate);
  }
  if (isContextType(expression, ArrayExpressionContext)) {
    return extractHeadIdentifierUsages(expression.expression(0), locate);
  }
  if (isContextType(expression, CastExpressionContext)) {
    return extractHeadIdentifierUsages(expression.expression(), locate);
  }
  if (isContextType(expression, SubExpressionContext)) {
    return extractHeadIdentifierUsages(expression.expression(), locate);
  }
  if (isContextType(expression, PrimaryExpressionContext)) {
    const primary = expression.primary?.();
    if (!primary) return [];
    if ((primary as { THIS?: () => unknown }).THIS?.()) {
      return [{ name: 'this', location: locate(primary) }];
    }
    if (isContextType(primary, IdPrimaryContext)) {
      return extractHeadIdentifierUsages(primary, locate);
    }
  }
  return [];
};
