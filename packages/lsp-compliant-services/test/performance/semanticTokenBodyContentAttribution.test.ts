/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { readFileSync } from 'fs';
import { join } from 'path';
import { TextDocument } from 'vscode-languageserver-textdocument';
import { describe, expect, it } from 'vitest';
import {
  CompilerService,
  FullSymbolCollectorListener,
  type SymbolReference,
} from '@salesforce/apex-lsp-parser-ast';

import {
  collectDeclarationSemanticTokenSpans,
  collectReferenceSemanticTokenSpans,
} from '../../src/utils/semanticTokenMapper';
import { encodeSemanticTokenSpans } from '../../src/utils/semanticTokenEncoder';
import { SEMANTIC_TOKEN_LEGEND } from '../../src/utils/semanticTokenLegend';

const hugeServiceSource = readFileSync(
  join(
    __dirname,
    '../../../apex-parser-ast/test/fixtures/performance/large-files/HugeService.cls',
  ),
  'utf8',
);

const collectTable = (
  source: string,
  blockContentMode: 'full' | 'references-only' | 'none',
) => {
  const uri = 'file:///SemanticTokenAttribution.cls';
  const document = TextDocument.create(uri, 'apex', 1, source);
  const result = new CompilerService().compile(
    source,
    uri,
    new FullSymbolCollectorListener(undefined, { blockContentMode }),
    {
      includeComments: false,
      enableReferenceCorrection: false,
      collectReferences: false,
      resolveReferences: false,
    },
  );
  const table = result.result!;
  return { document, table };
};

const collectTokens = (
  source: string,
  blockContentMode: 'full' | 'references-only' | 'none',
) => {
  const { document, table } = collectTable(source, blockContentMode);
  return encodeSemanticTokenSpans([
    ...collectDeclarationSemanticTokenSpans(table, document),
    ...collectReferenceSemanticTokenSpans(table, document),
  ]).data;
};

function* leaves(reference: SymbolReference): Generator<SymbolReference> {
  if (reference.chainNodes?.length) {
    for (const node of reference.chainNodes) yield* leaves(node);
    return;
  }
  yield reference;
}

const referenceKey = (reference: SymbolReference) => {
  const range = reference.location.identifierRange;
  return [
    reference.name,
    reference.context,
    range.startLine,
    range.startColumn,
    range.endLine,
    range.endColumn,
  ].join(':');
};

const decode = (data: readonly number[]) => {
  let line = 0;
  let character = 0;
  return data.reduce<
    { line: number; character: number; length: number; type: number }[]
  >((tokens, value, index) => {
    if (index % 5 !== 0) return tokens;
    line += value;
    character = value === 0 ? character + data[index + 1] : data[index + 1];
    tokens.push({
      line,
      character,
      length: data[index + 2],
      type: data[index + 3],
    });
    return tokens;
  }, []);
};

describe('semantic-token body-content attribution', () => {
  it('reports token coverage retained without block-content collection', () => {
    const withBody = collectTable(hugeServiceSource, 'full');
    const withoutBody = collectTable(hugeServiceSource, 'none');
    const referencesOnly = collectTokens(hugeServiceSource, 'references-only');
    const withBodyContent = encodeSemanticTokenSpans([
      ...collectDeclarationSemanticTokenSpans(
        withBody.table,
        withBody.document,
      ),
      ...collectReferenceSemanticTokenSpans(withBody.table, withBody.document),
    ]).data;
    const withoutBodyContent = encodeSemanticTokenSpans([
      ...collectDeclarationSemanticTokenSpans(
        withoutBody.table,
        withoutBody.document,
      ),
      ...collectReferenceSemanticTokenSpans(
        withoutBody.table,
        withoutBody.document,
      ),
    ]).data;
    const tokenKey = ({
      line,
      character,
      length,
      type,
    }: ReturnType<typeof decode>[number]) =>
      `${line}:${character}:${length}:${type}`;
    const fullTokens = decode(withBodyContent);
    const noBodyTokens = decode(withoutBodyContent);
    const fullKeys = new Set(fullTokens.map(tokenKey));
    const noBodyKeys = new Set(noBodyTokens.map(tokenKey));
    const countByType = (tokens: ReturnType<typeof decode>) => {
      const counts = new Map<string, number>();
      for (const token of tokens) {
        const type = SEMANTIC_TOKEN_LEGEND.tokenTypes[token.type];
        counts.set(type, (counts.get(type) ?? 0) + 1);
      }
      return Object.fromEntries(counts);
    };
    const onlyFull = fullTokens.filter(
      (token) => !noBodyKeys.has(tokenKey(token)),
    );
    const onlyNoBody = noBodyTokens.filter(
      (token) => !fullKeys.has(tokenKey(token)),
    );
    const noBodyReferenceLeaves = new Set(
      [...withoutBody.table.getAllReferences()]
        .flatMap((reference) => [...leaves(reference)])
        .map(referenceKey),
    );
    const fullOnlyReferenceContexts = new Map<number, number>();
    for (const reference of withBody.table.getAllReferences()) {
      for (const leaf of leaves(reference)) {
        if (noBodyReferenceLeaves.has(referenceKey(leaf))) continue;
        fullOnlyReferenceContexts.set(
          leaf.context,
          (fullOnlyReferenceContexts.get(leaf.context) ?? 0) + 1,
        );
      }
    }

    process.stdout.write(
      `[semantic-token-body-attribution] ${JSON.stringify({
        withBodyContent: withBodyContent.length / 5,
        withoutBodyContent: withoutBodyContent.length / 5,
        removed: (withBodyContent.length - withoutBodyContent.length) / 5,
        onlyFull: onlyFull.length,
        onlyFullByType: countByType(onlyFull),
        onlyNoBody: onlyNoBody.length,
        onlyNoBodyByType: countByType(onlyNoBody),
        fullOnlyReferenceContexts: Object.fromEntries(
          fullOnlyReferenceContexts,
        ),
        referencesOnlyMatchesFull:
          JSON.stringify(referencesOnly) === JSON.stringify(withBodyContent),
      })}\n`,
    );

    expect(withBodyContent.length).toBeGreaterThan(0);
    expect(withoutBodyContent.length).toBeGreaterThan(0);
    expect(referencesOnly).toEqual(withBodyContent);
  }, 120_000);

  it('measures recovered local-token coverage without block-content collection', () => {
    const recoveredSource = `public class RecoveredTokens {
  void run() {
    List<Account> accounts = new List<Account>();
    for (Account account : accounts) {
      System.debug(account.Name);
    }
`;
    const withBodyContent = collectTokens(recoveredSource, 'full');
    const withoutBodyContent = collectTokens(recoveredSource, 'none');
    const referencesOnly = collectTokens(recoveredSource, 'references-only');

    process.stdout.write(
      `[semantic-token-recovered-body-attribution] ${JSON.stringify({
        withBodyContent: withBodyContent.length / 5,
        withoutBodyContent: withoutBodyContent.length / 5,
        removed: (withBodyContent.length - withoutBodyContent.length) / 5,
      })}\n`,
    );

    expect(withBodyContent.length).toBeGreaterThan(0);
    expect(withoutBodyContent.length).toBeGreaterThan(0);
    expect(referencesOnly).toEqual(withBodyContent);
  });
});
