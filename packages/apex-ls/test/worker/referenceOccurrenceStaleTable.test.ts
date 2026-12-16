/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { Effect } from 'effect';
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
  clearReadiness,
  dataOwnerReferenceReadiness,
  ingestPending,
  readinessLatches,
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
  table.setMetadata({ fileUri: URI });
  return table;
};

/**
 * Real symbolsAreCurrent (through the data owner's readiness) and a real
 * scan: no latch and no ingest marker, so only the stored-vs-table version
 * comparison can tell that a table does not match the stored text.
 */
describe('reference scan trusts a table only when it matches the stored text', () => {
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

  beforeEach(() => {
    storedVersion = 1;
    symbolManager = new ApexSymbolManager();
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
    clearReadiness(URI);
    ingestPending.clear();
    readinessLatches.clear();
    getDocumentStateCache().clear();
  });

  it('a table older than the stored text is pending and contributes no ranges', async () => {
    await Effect.runPromise(symbolManager.addSymbolTable(compileAt(1), URI, 1));
    storedVersion = 2;

    const result = await scan();

    expect(result.pending).toHaveLength(1);
    expect(result.scannedTableCount).toBe(0);
    expect(result.occurrences).toEqual([]);
  });

  it('a table newer than the stored text (version reset) is pending too', async () => {
    await Effect.runPromise(symbolManager.addSymbolTable(compileAt(3), URI, 3));
    storedVersion = 1;

    const result = await scan();

    expect(result.pending).toHaveLength(1);
    expect(result.occurrences).toEqual([]);
  });

  it('a table at the stored version, even a high one, is current', async () => {
    await Effect.runPromise(symbolManager.addSymbolTable(compileAt(3), URI, 3));
    storedVersion = 3;

    const result = await scan();

    expect(result.pending).toEqual([]);
    expect(result.scannedTableCount).toBe(1);
    expect(result.occurrences).toHaveLength(1);
  });
});
