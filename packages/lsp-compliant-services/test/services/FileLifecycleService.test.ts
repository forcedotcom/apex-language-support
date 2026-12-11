/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { vi } from 'vitest';
import { TextDocument } from 'vscode-languageserver-textdocument';
import {
  FileLifecycleService,
  evictFilesFromRequestWorker,
} from '../../src/services/FileLifecycleService';
import { DocumentLifecycleState } from '../../src/services/DocumentLifecycleState';
import { getDocumentStateCache } from '../../src/services/DocumentStateCache';
import { fullDetailCursorBySymbolManager } from '../../src/services/cursor/fullDetailCursorCache';

function makeStore(uris: string[]) {
  const docs = new Map<string, TextDocument>(
    uris.map((uri) => [uri, TextDocument.create(uri, 'apex', 1, `// ${uri}`)]),
  );
  return {
    docs,
    storage: {
      getAllDocumentContents: vi.fn(async () =>
        [...docs.entries()].map(([uri, doc]) => ({
          uri,
          content: doc.getText(),
        })),
      ),
      deleteDocument: vi.fn(async (uri: string) => docs.delete(uri)),
      setDocument: vi.fn(async (uri: string, doc: TextDocument) => {
        docs.set(uri, doc);
        return true;
      }),
    },
  };
}

describe('FileLifecycleService (W-23631139)', () => {
  let lifecycle: DocumentLifecycleState;
  let removeFile: ReturnType<typeof vi.fn<(uri: string) => Promise<void>>>;
  let onEvicted: ReturnType<typeof vi.fn<(uri: string) => void>>;

  const make = (uris: string[]) => {
    const store = makeStore(uris);
    const service = new FileLifecycleService({
      symbolManager: { removeFile } as never,
      storageManager: { getStorage: () => store.storage as never },
      lifecycle,
      onEvicted,
    });
    return { store, service };
  };

  beforeEach(() => {
    DocumentLifecycleState.resetInstance();
    lifecycle = DocumentLifecycleState.getInstance();
    removeFile = vi.fn<(uri: string) => Promise<void>>(async () => undefined);
    onEvicted = vi.fn<(uri: string) => void>();
  });

  afterEach(() => DocumentLifecycleState.resetInstance());

  it('evicts a deleted file from storage, the graph, caches and process hooks', async () => {
    const uri = 'file:///ws/A.cls';
    const { store, service } = make([uri, 'file:///ws/B.cls']);
    lifecycle.markWorkspaceDocument(uri);
    getDocumentStateCache().merge(uri, { documentVersion: 1 } as never);

    const outcome = await service.deleteFiles([uri]);

    expect(outcome).toEqual({ evictedUris: [uri], admittedUris: [] });
    expect(store.docs.has(uri)).toBe(false);
    expect(store.docs.has('file:///ws/B.cls')).toBe(true);
    expect(removeFile).toHaveBeenCalledWith(uri);
    expect(onEvicted).toHaveBeenCalledWith(uri);
    expect(getDocumentStateCache().get(uri, 1)).toBeNull();
    expect(lifecycle.isWorkspaceDocument(uri)).toBe(false);
    expect(lifecycle.isDeleted(uri)).toBe(true);
  });

  it('expands a folder delete to the stored URIs nested under it only', async () => {
    const { store, service } = make([
      'file:///ws/feature/A.cls',
      'file:///ws/feature/sub/B.cls',
      'file:///ws/feature2/C.cls',
      'file:///ws/featureX.cls',
    ]);

    const outcome = await service.deleteFiles(['file:///ws/feature']);

    expect([...outcome.evictedUris].sort()).toEqual(
      [
        'file:///ws/feature',
        'file:///ws/feature/A.cls',
        'file:///ws/feature/sub/B.cls',
      ].sort(),
    );
    expect([...store.docs.keys()].sort()).toEqual([
      'file:///ws/feature2/C.cls',
      'file:///ws/featureX.cls',
    ]);
    // Late arrivals under the folder are refused too.
    expect(lifecycle.isDeleted('file:///ws/feature/New.cls')).toBe(true);
    expect(lifecycle.isDeleted('file:///ws/feature2/C.cls')).toBe(false);
  });

  it('is idempotent and ignores non-workspace schemes', async () => {
    const { service } = make([]);
    await expect(
      service.deleteFiles(['file:///ws/Unknown.cls']),
    ).resolves.toEqual({
      evictedUris: ['file:///ws/Unknown.cls'],
      admittedUris: [],
    });
    await expect(
      service.deleteFiles([
        'apexlib://resources/System/String.cls',
        'apex-sobject://Account.cls',
        'sf-org-metadata:/org/Foo.cls',
      ]),
    ).resolves.toEqual({ evictedUris: [], admittedUris: [] });
    expect(lifecycle.isDeleted('apexlib://resources/System/String.cls')).toBe(
      false,
    );
  });

  it('evicts catalog source documents and catalog-backed sObjects only', async () => {
    const catalogSource = 'sf-org-metadata:/orgs/00D/ApexClass/Remote.cls';
    const catalogSObject = 'apex-sobject://graph/remote__c';
    const workspaceSource = 'file:///ws/Local.cls';
    const store = makeStore([catalogSource, workspaceSource]);
    const service = new FileLifecycleService({
      symbolManager: {
        removeFile,
        getAllFileUris: () => [catalogSObject, workspaceSource],
        getSymbolTableForFile: vi.fn(async (uri: string) =>
          uri === catalogSObject
            ? {
                getRoots: () => [
                  {
                    definitionTarget: {
                      uri: 'sf-org-metadata:/orgs/00D/CustomObject/Remote__c.object',
                    },
                  },
                ],
              }
            : { getRoots: () => [] },
        ),
      } as never,
      storageManager: { getStorage: () => store.storage as never },
      lifecycle,
      onEvicted,
    });

    await expect(service.evictUriScheme('sf-org-metadata')).resolves.toEqual({
      evictedUris: [catalogSObject, catalogSource],
      admittedUris: [],
    });
    expect(store.docs.has(catalogSource)).toBe(false);
    expect(store.docs.has(workspaceSource)).toBe(true);
    expect(removeFile).toHaveBeenCalledWith(catalogSource);
    expect(removeFile).toHaveBeenCalledWith(catalogSObject);
    expect(removeFile).not.toHaveBeenCalledWith(workspaceSource);
    expect(onEvicted).toHaveBeenCalledWith(catalogSObject);
  });

  it('survives graph removal errors', async () => {
    removeFile.mockRejectedValue(new Error('boom'));
    const { store, service } = make(['file:///ws/A.cls']);
    await service.deleteFiles(['file:///ws/A.cls']);
    expect(store.docs.size).toBe(0);
  });

  it('rename evicts old URIs strictly before admitting new ones', async () => {
    const order: string[] = [];
    removeFile.mockImplementation(async (uri: string) => {
      order.push(`remove:${uri}`);
    });
    const admit = vi.spyOn(lifecycle, 'admit').mockImplementation((uri) => {
      order.push(`admit:${uri}`);
      return false;
    });
    const { service } = make(['file:///ws/Foo.cls']);

    const outcome = await service.renameFiles([
      { oldUri: 'file:///ws/Foo.cls', newUri: 'file:///ws/foo.cls' },
    ]);

    expect(outcome).toEqual({
      evictedUris: ['file:///ws/Foo.cls'],
      admittedUris: ['file:///ws/foo.cls'],
    });
    expect(order).toEqual([
      'remove:file:///ws/Foo.cls',
      'admit:file:///ws/foo.cls',
    ]);
    admit.mockRestore();
    // Case-only rename: the old spelling stays tombstoned, the new is live.
    expect(lifecycle.isDeleted('file:///ws/Foo.cls')).toBe(true);
    expect(lifecycle.isDeleted('file:///ws/foo.cls')).toBe(false);
  });

  it('rename onto a previously deleted URI re-admits it', async () => {
    const { service } = make(['file:///ws/A.cls', 'file:///ws/B.cls']);
    await service.deleteFiles(['file:///ws/B.cls']);
    await service.renameFiles([
      { oldUri: 'file:///ws/A.cls', newUri: 'file:///ws/B.cls' },
    ]);
    expect(lifecycle.isDeleted('file:///ws/B.cls')).toBe(false);
    expect(lifecycle.isDeleted('file:///ws/A.cls')).toBe(true);
  });

  it('create re-admits a deleted file (and a file inside a deleted folder)', async () => {
    const { service } = make([]);
    await service.deleteFiles(['file:///ws/A.cls', 'file:///ws/dir']);

    expect(service.createFiles(['file:///ws/A.cls'])).toEqual({
      evictedUris: [],
      admittedUris: ['file:///ws/A.cls'],
    });
    expect(lifecycle.isDeleted('file:///ws/A.cls')).toBe(false);

    service.createFiles(['file:///ws/dir/New.cls']);
    expect(lifecycle.isDeleted('file:///ws/dir/New.cls')).toBe(false);
  });

  it('creating one file in a deleted folder keeps its deleted siblings blocked', async () => {
    const { service } = make(['file:///ws/dir/Old.cls']);
    await service.deleteFiles(['file:///ws/dir']);

    service.createFiles(['file:///ws/dir/New.cls']);

    // A late workspace batch carrying the deleted sibling must still be refused.
    expect(lifecycle.isDeleted('file:///ws/dir/New.cls')).toBe(false);
    expect(lifecycle.isDeleted('file:///ws/dir/Old.cls')).toBe(true);
  });
});

describe('evictFilesFromRequestWorker (W-23631139)', () => {
  it('drops local symbols, cursor cache entries and local copies, including nested copies', async () => {
    const store = makeStore([
      'file:///ws/dir/A.cls',
      'file:///ws/dir/B.cls',
      'file:///ws/Other.cls',
    ]);
    const symbolManager = { removeFile: vi.fn(async () => undefined) };
    const cursorCache = new Map([
      ['file:///ws/dir/A.cls', { content: '', sourceVersion: 1, table: {} }],
      ['file:///ws/Other.cls', { content: '', sourceVersion: 1, table: {} }],
    ]);
    fullDetailCursorBySymbolManager.set(symbolManager as never, cursorCache);

    const evicted = await evictFilesFromRequestWorker(
      {
        symbolManager: symbolManager as never,
        storageManager: { getStorage: () => store.storage as never },
      },
      ['file:///ws/dir'],
    );

    expect(evicted).toBe(3);
    expect([...store.docs.keys()]).toEqual(['file:///ws/Other.cls']);
    expect(symbolManager.removeFile).toHaveBeenCalledWith(
      'file:///ws/dir/A.cls',
    );
    expect(symbolManager.removeFile).toHaveBeenCalledWith(
      'file:///ws/dir/B.cls',
    );
    expect([...cursorCache.keys()]).toEqual(['file:///ws/Other.cls']);
  });

  it('is a no-op for an empty list', async () => {
    const store = makeStore(['file:///ws/A.cls']);
    await expect(
      evictFilesFromRequestWorker(
        {
          symbolManager: { removeFile: vi.fn() } as never,
          storageManager: { getStorage: () => store.storage as never },
        },
        [],
      ),
    ).resolves.toBe(0);
    expect(store.docs.size).toBe(1);
  });
});
