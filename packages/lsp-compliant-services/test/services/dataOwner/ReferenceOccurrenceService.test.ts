/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { Effect } from 'effect';
import { vi } from 'vitest';
import {
  ApexSymbolManager,
  CompilerService,
  SymbolTable,
  VisibilitySymbolListener,
} from '@salesforce/apex-lsp-parser-ast';
import { ReferenceOccurrenceService } from '../../../src/services/dataOwner/ReferenceOccurrenceService';
import type { ApexStorageManager } from '../../../src/storage/ApexStorageManager';

const TARGET = 'file:///t/Target.cls';
const CALLER = 'file:///t/Caller.cls';

const CALLER_SRC = [
  'public class Caller {',
  '  public Integer count;',
  '  public void run() {',
  '    Target.compute();',
  '    helper();',
  '    // compute is only a comment here',
  "    String s = 'compute';",
  '    Integer n = this.count;',
  '  }',
  '  private void helper() {',
  '    Target.COMPUTE();',
  '  }',
  '}',
].join('\n');

/** Compile at the detail level the data owner holds for workspace files. */
const compilePublicApi = (content: string, uri: string): SymbolTable => {
  const compiled = new CompilerService().compile(
    content,
    uri,
    new VisibilitySymbolListener('public-api', new SymbolTable()),
    { collectReferences: true, resolveReferences: true },
  );
  const table = compiled.result as SymbolTable;
  // Mirror CompilationWorkerHandler's metadata stamp.
  table.setMetadata({
    fileUri: uri,
    documentVersion: 1,
    hasErrors: compiled.errors.length > 0,
  });
  return table;
};

const setup = async (
  files: Array<{ uri: string; content: string }>,
  stored: string[] = files.map((f) => f.uri),
) => {
  const symbolManager = new ApexSymbolManager();
  for (const f of files) {
    await Effect.runPromise(
      symbolManager.addSymbolTable(compilePublicApi(f.content, f.uri), f.uri),
    );
  }
  // Stored text versions; tests bump one to model text stored after the table.
  const storedVersions = new Map(stored.map((uri) => [uri, 1]));
  const storage = {
    getAllDocumentVersions: async () =>
      [...storedVersions].map(([uri, version]) => ({ uri, version })),
  };
  const storageManager = {
    getStorage: () => storage,
  } as unknown as ApexStorageManager;
  const current = new Map<string, boolean>();
  const service = new ReferenceOccurrenceService({
    symbolManager,
    storageManager,
    readiness: {
      isCurrent: (uri, hasTable) => hasTable && (current.get(uri) ?? true),
      pendingLatch: () => undefined,
    },
  });
  return { service, symbolManager, current, storedVersions };
};

const scan = async (
  service: ReferenceOccurrenceService,
  req: {
    symbolName: string;
    symbolKind?: string;
    excludeUris?: string[];
  },
  onlyUris?: ReadonlySet<string>,
) => Effect.runPromise(service.scan({ excludeUris: [], ...req }, onlyUris));

const starts = (r: Awaited<ReturnType<typeof scan>>) =>
  r.occurrences
    .map(
      (o) => `${o.identifierRange.startLine}:${o.identifierRange.startColumn}`,
    )
    .sort();

describe('ReferenceOccurrenceService', () => {
  it('finds public and private method-body call sites, case-insensitively, but not comments or strings', async () => {
    const { service } = await setup([{ uri: CALLER, content: CALLER_SRC }]);

    const result = await scan(service, {
      symbolName: 'compute',
      symbolKind: 'method',
    });

    expect(result.occurrences.every((o) => o.uri === CALLER)).toBe(true);
    // Line 4 (public body) and line 11 (private helper, mixed casing).
    expect(starts(result)).toEqual(['11:11', '4:11']);
    expect(result.pending).toEqual([]);
    expect(result.documentCount).toBe(1);
    expect(result.scannedTableCount).toBe(1);
  });

  it('skips excluded uris', async () => {
    const { service } = await setup([{ uri: CALLER, content: CALLER_SRC }]);

    const result = await scan(service, {
      symbolName: 'compute',
      symbolKind: 'method',
      excludeUris: [CALLER],
    });

    expect(result.occurrences).toEqual([]);
    expect(result.scannedTableCount).toBe(0);
  });

  it('does not report a file that was deleted from storage while its table lingers', async () => {
    const { service } = await setup([{ uri: CALLER, content: CALLER_SRC }], []);

    const result = await scan(service, {
      symbolName: 'compute',
      symbolKind: 'method',
    });

    expect(result.occurrences).toEqual([]);
    expect(result.documentCount).toBe(0);
  });

  it('reports a stored document with no table as pending', async () => {
    const { service } = await setup([], [CALLER]);

    const result = await scan(service, {
      symbolName: 'compute',
      symbolKind: 'method',
    });

    expect(result.pending.map((p) => p.uri)).toEqual([CALLER]);
    expect(result.occurrences).toEqual([]);
  });

  it('reports a stale table as pending and rescans only the requested uris', async () => {
    const { service, current } = await setup([
      { uri: CALLER, content: CALLER_SRC },
      { uri: TARGET, content: 'public class Target { void compute() {} }' },
    ]);
    current.set(CALLER, false);

    const first = await scan(service, {
      symbolName: 'compute',
      symbolKind: 'method',
    });
    expect(first.pending.map((p) => p.uri)).toEqual([CALLER]);
    expect(first.occurrences).toEqual([]);

    current.set(CALLER, true);
    const retry = await scan(
      service,
      { symbolName: 'compute', symbolKind: 'method' },
      new Set([CALLER]),
    );
    expect(retry.pending).toEqual([]);
    expect(starts(retry)).toEqual(['11:11', '4:11']);
    expect(retry.scannedTableCount).toBe(1);
  });

  it('reports a table older than the stored text as pending, then rescans it after the commit', async () => {
    const edited = CALLER_SRC.replace(
      'Target.compute();',
      '\n\nTarget.compute();',
    );
    const { service, symbolManager, storedVersions } = await setup([
      { uri: CALLER, content: CALLER_SRC },
    ]);
    storedVersions.set(CALLER, 2);

    const first = await scan(service, {
      symbolName: 'compute',
      symbolKind: 'method',
    });
    expect(first.pending.map((p) => p.uri)).toEqual([CALLER]);
    expect(first.occurrences).toEqual([]);
    expect(first.scannedTableCount).toBe(0);

    await Effect.runPromise(
      symbolManager.addSymbolTable(compilePublicApi(edited, CALLER), CALLER, 2),
    );
    const retry = await scan(
      service,
      { symbolName: 'compute', symbolKind: 'method' },
      new Set([CALLER]),
    );
    expect(retry.pending).toEqual([]);
    expect(starts(retry)).toEqual(['13:11', '6:7']);
  });

  it('reports a table newer than the stored text as pending (version reset)', async () => {
    const { service, storedVersions } = await setup([
      { uri: CALLER, content: CALLER_SRC },
    ]);
    storedVersions.set(CALLER, 0);

    const result = await scan(service, {
      symbolName: 'compute',
      symbolKind: 'method',
    });

    expect(result.pending.map((p) => p.uri)).toEqual([CALLER]);
    expect(result.occurrences).toEqual([]);
  });

  it('treats a table with no recorded version as unproven', async () => {
    const { service, symbolManager } = await setup([
      { uri: CALLER, content: CALLER_SRC },
    ]);
    const table = await symbolManager.getSymbolTableForFile(CALLER);
    const metadata = table!.getMetadata();
    vi.spyOn(table!, 'getMetadata').mockReturnValue({
      ...metadata,
      documentVersion: undefined,
    } as unknown as typeof metadata);

    const result = await scan(service, {
      symbolName: 'compute',
      symbolKind: 'method',
    });

    expect(result.pending.map((p) => p.uri)).toEqual([CALLER]);
  });

  it('counts a table with parse errors as degraded but still uses its occurrences', async () => {
    const broken = [
      'public class Broken {',
      '  public void run() {',
      '    Target.compute();',
      '    Integer x = ;',
      '  }',
      '}',
    ].join('\n');
    const { service } = await setup([{ uri: CALLER, content: broken }]);

    const result = await scan(service, {
      symbolName: 'compute',
      symbolKind: 'method',
    });

    expect(result.degradedTableCount).toBe(1);
    expect(result.occurrences.length).toBeGreaterThanOrEqual(1);
  });

  it('counts a table whose body occurrence pass failed as degraded', async () => {
    const { service, symbolManager } = await setup([
      { uri: CALLER, content: CALLER_SRC },
    ]);
    const table = await symbolManager.getSymbolTableForFile(CALLER);
    table!.setMetadata({ occurrencesIncomplete: true });

    const result = await scan(service, {
      symbolName: 'compute',
      symbolKind: 'method',
    });

    expect(result.scannedTableCount).toBe(1);
    expect(result.degradedTableCount).toBe(1);
  });

  it('drops a v1 call site when v2 is a broken re-parse and marks the table degraded', async () => {
    const v1 = [
      'public class Caller {',
      '  public void run() {',
      '    Target.compute();',
      '  }',
      '}',
    ].join('\n');
    const v2 = [
      'public class Caller {',
      '  public void run() {',
      '    Integer x = ;',
      '  }',
      '}',
    ].join('\n');
    const { service, symbolManager, storedVersions } = await setup([
      { uri: CALLER, content: v1 },
    ]);
    const before = await scan(service, {
      symbolName: 'compute',
      symbolKind: 'method',
    });
    expect(before.occurrences).toHaveLength(1);
    expect(before.degradedTableCount).toBe(0);

    // A re-parse of edited source carries a newer document version; same-version
    // registrations merge and keep earlier occurrence references. The stored
    // text moved to v2 too, so the v2 table is the current one.
    storedVersions.set(CALLER, 2);
    await Effect.runPromise(
      symbolManager.addSymbolTable(compilePublicApi(v2, CALLER), CALLER, 2),
    );
    const after = await scan(service, {
      symbolName: 'compute',
      symbolKind: 'method',
    });
    expect(after.occurrences).toHaveLength(0);
    expect(after.degradedTableCount).toBe(1);
  });

  it('does not match a same-named field access when the target is a method', async () => {
    const src = [
      'public class Caller {',
      '  public Integer status;',
      '  public void run() {',
      '    Integer a = this.status;',
      '    Integer b = status();',
      '  }',
      '}',
    ].join('\n');
    const { service } = await setup([{ uri: CALLER, content: src }]);

    const result = await scan(service, {
      symbolName: 'status',
      symbolKind: 'method',
    });

    expect(starts(result)).toEqual(['5:16']);
  });
});
