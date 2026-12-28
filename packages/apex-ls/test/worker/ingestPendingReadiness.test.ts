/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { Deferred, Effect } from 'effect';
import {
  ApexSymbolManager,
  CompilerService,
  SymbolTable,
  VisibilitySymbolListener,
} from '@salesforce/apex-lsp-parser-ast';
import {
  getDocumentStateCache,
  ReferenceOccurrenceService,
  type ApexStorageManager,
} from '@salesforce/apex-lsp-compliant-services';
import {
  armReadiness,
  clearIngestPending,
  clearReadiness,
  dataOwnerReferenceReadiness,
  failIngestSession,
  ingestPending,
  markIngestPending,
  readinessLatches,
  resolveReadiness,
  settleIngest,
} from '../../src/worker/dataOwnerQueue';

const URI = 'file:///t/Caller.cls';
const SRC = [
  'public class Caller {',
  '  public void run() {',
  '    Target.compute();',
  '  }',
  '}',
].join('\n');

const compileAt = (version: number): SymbolTable => {
  const compiled = new CompilerService().compile(
    SRC,
    URI,
    new VisibilitySymbolListener('public-api', new SymbolTable()),
    { collectReferences: true, resolveReferences: true },
  );
  const table = compiled.result as SymbolTable;
  table.setMetadata({ fileUri: URI, documentVersion: version });
  return table;
};

describe('ingest-pending readiness (real symbol manager, real scan)', () => {
  let symbolManager: ApexSymbolManager;
  let storedVersion = 1;
  let service: ReferenceOccurrenceService;

  const scan = () =>
    Effect.runPromise(
      service.scan({
        symbolName: 'compute',
        symbolKind: 'method',
        excludeUris: [],
      }),
    );

  beforeEach(async () => {
    storedVersion = 1;
    symbolManager = new ApexSymbolManager();
    await Effect.runPromise(symbolManager.addSymbolTable(compileAt(1), URI, 1));
    getDocumentStateCache().merge(URI, {
      documentVersion: 1,
      symbolCollectionLevel: 'public-api',
      timestamp: Date.now(),
    });
    const storageManager = {
      getStorage: () => ({
        getAllDocumentVersions: async () => [
          { uri: URI, version: storedVersion },
        ],
      }),
    } as unknown as ApexStorageManager;
    service = new ReferenceOccurrenceService({
      symbolManager,
      storageManager,
      readiness: dataOwnerReferenceReadiness,
    });
  });

  afterEach(() => {
    clearIngestPending(URI);
    clearReadiness(URI);
    ingestPending.clear();
    readinessLatches.clear();
    getDocumentStateCache().clear();
  });

  it('scans a committed table as current when nothing is pending', async () => {
    const result = await scan();
    expect(result.pending).toEqual([]);
    expect(result.occurrences).toHaveLength(1);
  });

  it('withholds the table while an ingest marker is outstanding, with an awaitable Deferred', async () => {
    markIngestPending(URI, 1, 'session-a');

    const result = await scan();

    expect(result.occurrences).toEqual([]);
    expect(result.scannedTableCount).toBe(0);
    expect(result.pending).toHaveLength(1);
    expect(result.pending[0]!.uri).toBe(URI);
    expect(result.pending[0]!.deferred).toBeDefined();
  });

  it('settleIngest by the owning session makes the table current and releases waiters', async () => {
    markIngestPending(URI, 1, 'session-a');
    const deferred = (await scan()).pending[0]!.deferred!;

    settleIngest(URI, 'session-b'); // not the owner: no effect
    expect((await scan()).pending).toHaveLength(1);

    settleIngest(URI, 'session-a');
    expect(Effect.runSync(Deferred.isDone(deferred))).toBe(true);
    const result = await scan();
    expect(result.pending).toEqual([]);
    expect(result.occurrences).toHaveLength(1);
  });

  it('a re-mark reuses the unsettled Deferred so earlier waiters are not released early', async () => {
    markIngestPending(URI, 1, 'session-a');
    const first = (await scan()).pending[0]!.deferred!;

    markIngestPending(URI, 1, 'session-b');

    expect(Effect.runSync(Deferred.isDone(first))).toBe(false);
    expect((await scan()).pending[0]!.deferred).toBe(first);
    // The newer session now owns the marker.
    settleIngest(URI, 'session-a');
    expect((await scan()).pending).toHaveLength(1);
    settleIngest(URI, 'session-b');
    expect((await scan()).pending).toEqual([]);
  });

  it('failIngestSession releases waiters but keeps the file pending with nothing to await', async () => {
    markIngestPending(URI, 1, 'session-a');
    const deferred = (await scan()).pending[0]!.deferred!;

    failIngestSession('session-a');

    expect(Effect.runSync(Deferred.isDone(deferred))).toBe(true);
    const result = await scan();
    expect(result.occurrences).toEqual([]);
    expect(result.pending).toHaveLength(1);
    expect(result.pending[0]!.deferred).toBeUndefined();
  });

  it('failIngestSession(uri) only touches that file and other sessions are untouched', () => {
    markIngestPending(URI, 1, 'session-a');
    markIngestPending('file:///t/Other.cls', 1, 'session-b');

    failIngestSession('session-a', 'file:///t/Other.cls');

    expect(ingestPending.get(URI)!.settled).toBe(false);
    expect(ingestPending.get('file:///t/Other.cls')!.settled).toBe(false);
    failIngestSession('session-a');
    expect(ingestPending.get(URI)!.settled).toBe(true);
    expect(ingestPending.get('file:///t/Other.cls')!.settled).toBe(false);
  });

  it('latch interplay: a table lagging an armed version is pending on the latch Deferred until the merge', async () => {
    storedVersion = 2;
    armReadiness(URI, 2);

    const pending = await scan();
    expect(pending.occurrences).toEqual([]);
    expect(pending.pending[0]!.deferred).toBe(
      readinessLatches.get(URI)!.deferred,
    );

    await Effect.runPromise(symbolManager.addSymbolTable(compileAt(2), URI, 2));
    getDocumentStateCache().merge(URI, {
      documentVersion: 2,
      symbolCollectionLevel: 'public-api',
      timestamp: Date.now(),
    });
    resolveReadiness(URI, 2);

    const current = await scan();
    expect(current.pending).toEqual([]);
    expect(current.occurrences).toHaveLength(1);
  });
});
