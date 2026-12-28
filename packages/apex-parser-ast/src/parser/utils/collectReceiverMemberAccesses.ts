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
  SubExpressionContext,
} from '@apexdevtools/apex-parser';
import { isContextType } from '../../utils/contextTypeGuards';
import type { SymbolLocation } from '../../types/symbol';
import { extractHeadIdentifierUsages } from './extractHeadIdentifierUsages';

/** A member access nested inside a receiver expression, on its own token. */
export interface ReceiverMemberAccess {
  /** The member's name (`payload` in `a.payload`). */
  readonly name: string;
  /** The member token's own location. */
  readonly location: SymbolLocation;
  /** The receiver chain's head identifier (`a`), when one exists. */
  readonly headName: string;
}

/**
 * Every member access (`a.payload`, `a.b.payload`) nested inside a RECEIVER
 * expression — looking through parentheses, casts and index bases — each at its
 * own token.
 *
 * A dotted assignment LHS whose receiver is not a plain `a.b` id chain
 * (`((Wrapper) a.payload).count = 5`, `(a.payload).count = 5`) cannot use the
 * id-chain capture, and the chain listeners suppress the LHS range, so without
 * this walk the nested member would have no reference at all and a field rename
 * would leave it behind (PR #915 review C1). Method-call hops carry no
 * `anyId` and contribute no member, but their receivers are still walked.
 *
 * @param locate maps a parse-tree node to the listener's reference location
 */
export const collectReceiverMemberAccesses = (
  receiver: unknown,
  locate: (ctx: ParserRuleContext) => SymbolLocation,
): ReceiverMemberAccess[] => {
  const walk = (expr: unknown): ReceiverMemberAccess[] => {
    const expression = expr as ParserRuleContext | null | undefined;
    if (!expression) return [];
    if (
      isContextType(expression, SubExpressionContext) ||
      isContextType(expression, CastExpressionContext)
    ) {
      return walk(expression.expression());
    }
    if (isContextType(expression, ArrayExpressionContext)) {
      return walk(expression.expression(0));
    }
    if (isContextType(expression, DotExpressionContext)) {
      const inner = walk(expression.expression());
      const member = expression.anyId?.();
      if (!member) return inner;
      const head =
        extractHeadIdentifierUsages(expression.expression(), locate)[0]?.name ??
        '';
      return [
        ...inner,
        { name: member.getText(), location: locate(member), headName: head },
      ];
    }
    return [];
  };
  return walk(receiver);
};
