/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

/**
 * W-25227672: a cursor on a type token (`List<PropT>`) in a consumer file whose
 * declaring file (PropT.cls) is not yet in the request worker's graph must
 * rename the TYPE (after loading it from the data owner) or decline. It must
 * never resolve, by case-insensitive name, to the same-file property `propT`.
 */

import {
  ApexSymbolManager,
  CompilerService,
  FullSymbolCollectorListener,
  SymbolTable,
} from '@salesforce/apex-lsp-parser-ast';
import { getLogger } from '@salesforce/apex-lsp-shared';
import { Effect } from 'effect';
import type { AssistanceProxy } from '../../../src/services/WorkspaceLoadCoordinator';
import { createWorkerAssistancePort } from '../../../src/services/assistance/WorkerAssistancePort';
import {
  hasCompleteLocalSymbolTable,
  loadReferencedTypesForFile,
} from '../../../src/services/cursor/crossFileResolution';
import { resolveCursorSymbol } from '../../../src/services/cursor/cursorResolution';
import { RenameProcessingService } from '../../../src/services/RenameProcessingService';

const PROPT_URI = 'file:///t/PropT.cls';
const USER_URI = 'file:///t/PropTUser.cls';
const PROPT_SRC = 'public class PropT {}';
const USER_SRC = [
  'public class PropTUser {',
  '  public PropT propT { get; set; }',
  '  public List<PropT> propTs { get; set; }',
  '  public Map<PropT, String> m { get; set; }',
  '  public Map<String, PropT> r { get; set; }',
  '  public PropTUser() {',
  '    this.propT = new PropT();',
  '  }',
  '}',
].join('\n');

const compile = (content: string, uri: string): SymbolTable => {
  const compiled = new CompilerService().compile(
    content,
    uri,
    new FullSymbolCollectorListener(new SymbolTable()),
    { collectReferences: true, resolveReferences: true },
  );
  return compiled.result as SymbolTable;
};

/** The structured-clone wire shape a data owner returns in `entries`. */
const wireTable = (table: SymbolTable, uri: string): unknown =>
  structuredClone({
    symbols: table.getAllSymbols(),
    references: table.getAllReferences(),
    metadata: { fileUri: uri, parseCompleteness: 'complete' },
    fileUri: uri,
  });

/**
 * Data-owner stand-in: answers QuerySymbolByName with PropT.cls (when
 * `declaringFileKnown`), and FindOccurrenceCandidates with both files.
 */
const makeTransport = (declaringFileKnown: boolean) => {
  const queriedNames: string[][] = [];
  const transport: AssistanceProxy = async (method, params) => {
    const p = params as { names?: string[]; name?: string };
    if (method === 'dataOwner:QuerySymbolByName') {
      const names = p.names ?? (p.name ? [p.name] : []);
      queriedNames.push(names);
      const wanted = names.some((n) => n.toLowerCase() === 'propt');
      if (!declaringFileKnown || !wanted) return { matches: [], entries: {} };
      return {
        matches: [{ name: 'PropT', fileUri: PROPT_URI }],
        entries: {
          [PROPT_URI]: wireTable(compile(PROPT_SRC, PROPT_URI), PROPT_URI),
        },
      };
    }
    if (method === 'dataOwner:FindOccurrenceCandidates') {
      return {
        candidates: [
          { uri: PROPT_URI, content: PROPT_SRC },
          { uri: USER_URI, content: USER_SRC },
        ],
      };
    }
    if (method === 'dataOwner:CheckMemberConflicts') return { conflict: false };
    return null;
  };
  return { transport, queriedNames };
};

/** `line:col-endCol` of every edit for a uri, in position order. */
const editsFor = (result: unknown, uri: string): string[] => {
  const changes = (
    result as {
      changes?: Record<
        string,
        Array<{
          range: {
            start: { line: number; character: number };
            end: { line: number; character: number };
          };
        }>
      >;
    } | null
  )?.changes;
  return (changes?.[uri] ?? [])
    .map(
      (e) =>
        `${e.range.start.line}:${e.range.start.character}-${e.range.end.character}`,
    )
    .sort();
};

describe('cold-state type cursor (W-25227672)', () => {
  let symbolManager: ApexSymbolManager;

  beforeEach(async () => {
    symbolManager = new ApexSymbolManager();
    // Cold: only the consumer file is in the request worker's graph.
    await Effect.runPromise(
      symbolManager.addSymbolTable(compile(USER_SRC, USER_URI), USER_URI),
    );
  });

  it('does not treat a same-named property as a local copy of a type', async () => {
    const svc = { symbolManager };
    // The case-insensitive name index returns the property `propT` …
    const byName = await symbolManager.findSymbolByName('PropT');
    expect(byName.map((s) => s.kind)).toEqual(['property']);
    // … which must not satisfy a lookup for the TYPE `PropT` …
    expect(await hasCompleteLocalSymbolTable(svc, 'PropT', 'type')).toBe(false);
    // … while an untyped lookup (e.g. a chain head that may be a variable)
    // keeps accepting any local symbol.
    expect(await hasCompleteLocalSymbolTable(svc, 'PropT')).toBe(true);
  });

  it('queries the data owner for a type name shadowed by a same-named member', async () => {
    const { transport, queriedNames } = makeTransport(true);
    const ingested = await loadReferencedTypesForFile(
      { symbolManager },
      USER_URI,
      transport,
    );
    expect(queriedNames.flat()).toContain('PropT');
    expect(ingested).toBe(1);
    const symbol = await resolveCursorSymbol({ symbolManager }, USER_URI, {
      line: 3,
      character: 16,
    });
    expect(symbol).toMatchObject({ kind: 'class', fileUri: PROPT_URI });
  });

  it.each([
    ['a List<> type argument', 3, 16],
    ['a plain property type', 2, 11],
    ['a Map<> key type', 4, 15],
    ['a Map<> value type', 5, 23],
  ])(
    'does not resolve a type cursor on %s to the same-named property',
    async (_label, line, character) => {
      const symbol = await resolveCursorSymbol({ symbolManager }, USER_URI, {
        line,
        character,
      });
      expect(symbol?.kind).not.toBe('property');
    },
  );

  it.each([
    ['a List<> type argument', 2, 16],
    ['a plain property type', 1, 11],
    ['a Map<> key type', 3, 15],
    ['a Map<> value type', 4, 23],
  ])(
    'renames the type, not the property, from a cold cursor on %s',
    async (_label, line, character) => {
      const { transport, queriedNames } = makeTransport(true);
      const service = new RenameProcessingService(getLogger(), symbolManager);
      service.setAssistancePort(createWorkerAssistancePort(transport));

      const result = await service.resolveRename({
        textDocument: { uri: USER_URI },
        position: { line, character },
        content: USER_SRC,
        newName: 'PropT2',
      });

      expect(queriedNames.flat()).toContain('PropT');
      expect((result as { error?: unknown })?.error).toBeUndefined();
      expect(editsFor(result, PROPT_URI)).toEqual(['0:13-18']);
      expect(editsFor(result, USER_URI)).toEqual([
        '1:9-14',
        '2:14-19',
        '3:13-18',
        '4:21-26',
        '6:21-26',
      ]);
    },
  );

  it('declines, with no edits, when the type cannot be resolved', async () => {
    const { transport } = makeTransport(false);
    const service = new RenameProcessingService(getLogger(), symbolManager);
    service.setAssistancePort(createWorkerAssistancePort(transport));

    const result = (await service.resolveRename({
      textDocument: { uri: USER_URI },
      position: { line: 2, character: 16 },
      content: USER_SRC,
      newName: 'PropT2',
    })) as { error?: { code: number; message: string } } | null;

    expect(result?.error?.code).toBe(-32600);
    expect(result?.error?.message).toContain("'PropT'");
    expect(result?.error?.message).toContain('could not be resolved');
    expect(result).not.toHaveProperty('changes');
  });

  it('prepareRename does not offer the property for a cold type cursor', async () => {
    const { transport } = makeTransport(false);
    const service = new RenameProcessingService(getLogger(), symbolManager);
    service.setAssistancePort(createWorkerAssistancePort(transport));

    const prepared = await service.resolvePrepareRename({
      textDocument: { uri: USER_URI },
      position: { line: 2, character: 16 },
      content: USER_SRC,
    });

    expect(prepared).toBeNull();
  });
});
