/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { vi } from 'vitest';
import {
  dispatchProcessOnCreateFiles,
  dispatchProcessOnDeleteDocument,
  dispatchProcessOnRenameFiles,
  DocumentDeleteProcessingService,
  DiagnosticRefreshService,
  DocumentLifecycleState,
  LSPQueueManager,
} from '../src';
import { Effect } from 'effect';
import { HandlerFactory } from '../src/factories/HandlerFactory';

describe('workspace file-operation dispatch (W-23631139)', () => {
  let dispatch: ReturnType<typeof vi.fn>;
  let handleDocumentDelete: ReturnType<typeof vi.fn>;

  const useDispatcher = (available: boolean) => {
    vi.spyOn(LSPQueueManager, 'getInstance').mockReturnValue({
      getWorkerDispatcher: () => ({
        isAvailable: () => available,
        canDispatch: () => true,
        dispatchesToDataOwner: (type: string) => type.startsWith('files'),
        dispatch,
      }),
    } as never);
  };

  beforeEach(() => {
    DocumentLifecycleState.resetInstance();
    dispatch = vi.fn(async () => ({ evictedUris: [], admittedUris: [] }));
    handleDocumentDelete = vi.fn(async () => undefined);
    vi.spyOn(HandlerFactory, 'createDidDeleteDocumentHandler').mockReturnValue({
      handleDocumentDelete,
    } as never);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    DocumentLifecycleState.resetInstance();
  });

  it('routes a delete to the data owner AND cleans this process, tombstoning at receipt', async () => {
    useDispatcher(true);
    const event = { files: [{ uri: 'file:///ws/A.cls' }] };

    await dispatchProcessOnDeleteDocument(event);

    expect(dispatch).toHaveBeenCalledWith('filesDeleted', event);
    expect(handleDocumentDelete).toHaveBeenCalledWith(event);
    expect(
      DocumentLifecycleState.getInstance().isDeleted('file:///ws/A.cls'),
    ).toBe(true);
  });

  it('asks the client to re-pull diagnostics after delete and rename, not create', async () => {
    useDispatcher(true);
    const signal = vi
      .spyOn(DiagnosticRefreshService.prototype, 'signalWorkspaceFilesChanged')
      .mockReturnValue(Effect.void);

    await dispatchProcessOnDeleteDocument({
      files: [{ uri: 'file:///ws/A.cls' }],
    });
    expect(signal).toHaveBeenCalledTimes(1);

    await dispatchProcessOnRenameFiles({
      files: [{ oldUri: 'file:///ws/B.cls', newUri: 'file:///ws/C.cls' }],
    });
    expect(signal).toHaveBeenCalledTimes(2);

    await dispatchProcessOnCreateFiles({
      files: [{ uri: 'file:///ws/D.cls' }],
    });
    expect(signal).toHaveBeenCalledTimes(2);
  });

  it('falls back to the local path only when workers are off', async () => {
    useDispatcher(false);
    const event = { files: [{ uri: 'file:///ws/A.cls' }] };

    await dispatchProcessOnDeleteDocument(event);

    expect(dispatch).not.toHaveBeenCalled();
    expect(handleDocumentDelete).toHaveBeenCalledWith(event);
  });

  it('still cleans locally when the worker dispatch fails', async () => {
    useDispatcher(true);
    dispatch.mockRejectedValue(new Error('worker gone'));
    const event = { files: [{ uri: 'file:///ws/A.cls' }] };

    await expect(dispatchProcessOnDeleteDocument(event)).resolves.toBe(
      undefined,
    );
    expect(handleDocumentDelete).toHaveBeenCalledWith(event);
  });

  it('routes rename and create, applying them locally too', async () => {
    useDispatcher(true);
    const rename = vi.spyOn(
      DocumentDeleteProcessingService.prototype,
      'renameFiles',
    );
    const create = vi.spyOn(
      DocumentDeleteProcessingService.prototype,
      'createFiles',
    );
    const renameEvent = {
      files: [{ oldUri: 'file:///ws/A.cls', newUri: 'file:///ws/B.cls' }],
    };

    await dispatchProcessOnRenameFiles(renameEvent);
    await dispatchProcessOnCreateFiles({
      files: [{ uri: 'file:///ws/A.cls' }],
    });

    expect(dispatch).toHaveBeenCalledWith('filesRenamed', renameEvent);
    expect(dispatch).toHaveBeenCalledWith('filesCreated', {
      files: [{ uri: 'file:///ws/A.cls' }],
    });
    expect(rename).toHaveBeenCalledWith(renameEvent.files);
    expect(create).toHaveBeenCalledWith(['file:///ws/A.cls']);
    expect(
      DocumentLifecycleState.getInstance().isDeleted('file:///ws/A.cls'),
    ).toBe(false);
  });
});
