/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { vi } from 'vitest';
import * as vscode from 'vscode';
import type { WorkspaceFileBatch } from '@salesforce/apex-lsp-shared';
import {
  createWorkspaceFileSync,
  isApexSourceUri,
} from '../src/workspaceFileSync';
import { createLanguageClientMiddleware } from '../src/languageClientMiddleware';

const compressedBatches: WorkspaceFileBatch[] = [];

vi.mock('@salesforce/apex-lsp-client', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@salesforce/apex-lsp-client')>();
  return {
    ...actual,
    compressWorkspaceFileBatch: (batch: WorkspaceFileBatch) => {
      compressedBatches.push(batch);
      return actual.compressWorkspaceFileBatch(batch);
    },
  };
});

const FILE = 1;
const DIRECTORY = 2;

const uri = (value: string): vscode.Uri => vscode.Uri.parse(value);

/** In-memory workspace: path → file content, folders implied by paths. */
const makeFs = (files: Record<string, string>) => {
  const exists = (path: string) =>
    path in files || Object.keys(files).some((f) => f.startsWith(`${path}/`));
  return {
    readFile: vi.fn(async (target: vscode.Uri) => {
      const content = files[target.toString()];
      if (content === undefined) {
        throw new Error(`ENOENT ${target.toString()}`);
      }
      return new TextEncoder().encode(content);
    }),
    stat: vi.fn(async (target: vscode.Uri) => {
      const key = target.toString();
      if (!exists(key)) {
        throw new Error(`ENOENT ${key}`);
      }
      return { type: key in files ? FILE : DIRECTORY } as vscode.FileStat;
    }),
    readDirectory: vi.fn(async (target: vscode.Uri) => {
      const prefix = `${target.toString()}/`;
      const children = new Map<string, number>();
      for (const path of Object.keys(files)) {
        if (!path.startsWith(prefix)) continue;
        const [name, ...rest] = path.slice(prefix.length).split('/');
        children.set(name, rest.length > 0 ? DIRECTORY : FILE);
      }
      return [...children.entries()] as [string, vscode.FileType][];
    }),
  };
};

const makeCore = () => ({
  sendWorkspaceBatch: vi.fn(async () => ({
    success: true,
    enqueuedCount: 1,
  })),
  processWorkspaceBatches: vi.fn(async () => ({ success: true })),
});

const WS = 'memfs:/ws';

const setup = (
  files: Record<string, string>,
  opts: { core?: boolean } = {},
) => {
  const fs = makeFs(files);
  const core = makeCore();
  const order: string[] = [];
  core.sendWorkspaceBatch.mockImplementation(async () => {
    order.push('sendWorkspaceBatch');
    return { success: true, enqueuedCount: 1 };
  });
  core.processWorkspaceBatches.mockImplementation(async () => {
    order.push('processWorkspaceBatches');
    return { success: true };
  });
  const sync = createWorkspaceFileSync({
    getCore: () => (opts.core === false ? undefined : (core as never)),
    fs: fs as never,
    joinPath: (base, name) => uri(`${base.toString()}/${name}`),
    isInWorkspace: (target) => target.toString().startsWith(`${WS}/`),
    namespaceOf: async () => () => undefined,
  });
  const next = vi.fn(async () => {
    order.push('next');
  });
  return { fs, core, sync, next, order };
};

const pushedFiles = () =>
  compressedBatches.flatMap((batch) =>
    batch.files.map((file) => ({ uri: file.uri, content: file.content })),
  );

describe('workspace file sync middleware (W-23631139)', () => {
  beforeEach(() => {
    compressedBatches.length = 0;
  });

  it('recognises only .cls / .trigger sources', () => {
    expect(isApexSourceUri(uri(`${WS}/A.cls`))).toBe(true);
    expect(isApexSourceUri(uri(`${WS}/T.TRIGGER`))).toBe(true);
    expect(isApexSourceUri(uri(`${WS}/A.cls-meta.xml`))).toBe(false);
    expect(isApexSourceUri(uri(`${WS}/script.apex`))).toBe(false);
  });

  const serverRenameResponse = (newUri: string) => ({
    documentChanges: [
      { kind: 'rename', oldUri: `${WS}/classes/Original.cls`, newUri },
    ],
  });

  const respondToRename = async (
    sync: ReturnType<typeof setup>['sync'],
    result: unknown,
    method = 'textDocument/rename',
  ) =>
    sync.middleware.sendRequest!(
      method,
      {},
      {} as never,
      (async () => result) as never,
    );

  it('server-issued type rename: notifies first, then pushes the correlated destination', async () => {
    const { core, sync, next, order } = setup({
      [`${WS}/classes/Renamed.cls`]: 'public class Renamed {}',
    });
    const target = `${WS}/classes/Renamed.cls`;
    const response = serverRenameResponse(target);
    // The middleware observes the response without altering it.
    await expect(respondToRename(sync, response)).resolves.toBe(response);
    const event = {
      files: [
        { oldUri: uri(`${WS}/classes/Original.cls`), newUri: uri(target) },
      ],
    };

    await sync.middleware.workspace.didRenameFiles!(event, next);

    expect(next).toHaveBeenCalledWith(event);
    expect(order).toEqual([
      'next',
      'sendWorkspaceBatch',
      'processWorkspaceBatches',
    ]);
    const [params] = core.sendWorkspaceBatch.mock.calls[0] as unknown as [
      Record<string, unknown>,
    ];
    expect(params.fileMetadata).toEqual([
      { uri: target, version: 1, namespace: undefined },
    ]);
    expect(String(params.sessionId)).toContain('server-rename');
    expect(pushedFiles()).toEqual([
      { uri: target, content: 'public class Renamed {}' },
    ]);
  });

  it('server-issued rename destination is consumed once', async () => {
    const { core, sync, next } = setup({
      [`${WS}/classes/Renamed.cls`]: 'public class Renamed {}',
    });
    const target = `${WS}/classes/Renamed.cls`;
    await respondToRename(sync, serverRenameResponse(target));
    const event = {
      files: [
        { oldUri: uri(`${WS}/classes/Original.cls`), newUri: uri(target) },
      ],
    };

    await sync.middleware.workspace.didRenameFiles!(event, next);
    await sync.middleware.workspace.didRenameFiles!(event, next);

    expect(core.sendWorkspaceBatch).toHaveBeenCalledTimes(1);
  });

  it('server-issued rename that never materialises expires', async () => {
    let clock = 0;
    const fs = makeFs({
      [`${WS}/classes/Renamed.cls`]: 'public class Renamed {}',
    });
    const core = makeCore();
    const sync = createWorkspaceFileSync({
      getCore: () => core as never,
      fs: fs as never,
      isInWorkspace: () => true,
      namespaceOf: async () => () => undefined,
      now: () => clock,
    });
    const target = `${WS}/classes/Renamed.cls`;
    await sync.middleware.sendRequest!(
      'textDocument/rename',
      {},
      {} as never,
      (async () => serverRenameResponse(target)) as never,
    );
    clock = 10 * 60 * 1000;

    await sync.middleware.workspace.didRenameFiles!(
      {
        files: [
          { oldUri: uri(`${WS}/classes/Original.cls`), newUri: uri(target) },
        ],
      },
      vi.fn(async () => undefined),
    );

    expect(core.sendWorkspaceBatch).not.toHaveBeenCalled();
  });

  it('non-rename responses do not record destinations', async () => {
    const { core, sync, next } = setup({
      [`${WS}/classes/Renamed.cls`]: 'public class Renamed {}',
    });
    const target = `${WS}/classes/Renamed.cls`;
    await respondToRename(
      sync,
      serverRenameResponse(target),
      'textDocument/hover',
    );

    await sync.middleware.workspace.didRenameFiles!(
      {
        files: [
          { oldUri: uri(`${WS}/classes/Original.cls`), newUri: uri(target) },
        ],
      },
      next,
    );

    expect(core.sendWorkspaceBatch).not.toHaveBeenCalled();
  });

  it('Explorer rename (no server-issued edit): forwards for eviction but leaves the destination lazy', async () => {
    const { core, fs, sync, next } = setup({
      [`${WS}/classes/Renamed.cls`]: 'public class Renamed {}',
    });
    const event = {
      files: [
        {
          oldUri: uri(`${WS}/classes/Original.cls`),
          newUri: uri(`${WS}/classes/Renamed.cls`),
        },
      ],
    };

    await sync.middleware.workspace.didRenameFiles!(event, next);

    expect(next).toHaveBeenCalledWith(event);
    expect(fs.readFile).not.toHaveBeenCalled();
    expect(core.sendWorkspaceBatch).not.toHaveBeenCalled();
  });

  it('Explorer folder rename leaves every contained Apex file lazy', async () => {
    const { core, fs, sync, next } = setup({
      [`${WS}/moved/A.cls`]: 'public class A {}',
    });

    await sync.middleware.workspace.didRenameFiles!(
      {
        files: [{ oldUri: uri(`${WS}/original`), newUri: uri(`${WS}/moved`) }],
      },
      next,
    );

    expect(next).toHaveBeenCalled();
    expect(fs.readFile).not.toHaveBeenCalled();
    expect(core.sendWorkspaceBatch).not.toHaveBeenCalled();
  });

  it('server rename only ingests the .cls; the .cls-meta.xml destination is ignored', async () => {
    const { sync, next } = setup({
      [`${WS}/classes/Renamed.cls`]: 'public class Renamed {}',
      [`${WS}/classes/Renamed.cls-meta.xml`]: '<ApexClass/>',
    });
    await sync.middleware.sendRequest!(
      'textDocument/rename',
      {},
      {} as never,
      (async () => ({
        documentChanges: [
          { kind: 'rename', oldUri: 'x', newUri: `${WS}/classes/Renamed.cls` },
          {
            kind: 'rename',
            oldUri: 'y',
            newUri: `${WS}/classes/Renamed.cls-meta.xml`,
          },
        ],
      })) as never,
    );

    await sync.middleware.workspace.didRenameFiles!(
      {
        files: [
          {
            oldUri: uri(`${WS}/classes/Original.cls`),
            newUri: uri(`${WS}/classes/Renamed.cls`),
          },
          {
            oldUri: uri(`${WS}/classes/Original.cls-meta.xml`),
            newUri: uri(`${WS}/classes/Renamed.cls-meta.xml`),
          },
        ],
      },
      next,
    );

    expect(pushedFiles().map((f) => f.uri)).toEqual([
      `${WS}/classes/Renamed.cls`,
    ]);
  });

  it('Explorer create / drop: forwards the notification without reading or ingesting', async () => {
    const { core, fs, sync, next, order } = setup({
      [`${WS}/classes/Fresh.cls`]: 'public class Fresh {}',
      [`${WS}/dropped/D.cls`]: 'public class D {}',
    });

    await sync.middleware.workspace.didCreateFiles!(
      { files: [uri(`${WS}/classes/Fresh.cls`), uri(`${WS}/dropped`)] },
      next,
    );

    expect(order).toEqual(['next']);
    expect(fs.readFile).not.toHaveBeenCalled();
    expect(core.sendWorkspaceBatch).not.toHaveBeenCalled();
  });

  it('external terminal / Finder mutations never reach this path (no notification, no calls)', () => {
    const { core, fs } = setup({ [`${WS}/classes/Term.cls`]: 'x' });
    expect(fs.readFile).not.toHaveBeenCalled();
    expect(core.sendWorkspaceBatch).not.toHaveBeenCalled();
  });

  it('close: forwards the lifecycle notification without re-pushing disk text', async () => {
    const { sync, next, order } = setup({
      [`${WS}/classes/Edited.cls`]: 'public class Edited { /* on disk */ }',
    });
    const document = { uri: uri(`${WS}/classes/Edited.cls`) };

    await sync.middleware.didClose!(document as never, next);
    expect(order).toEqual(['next']);
    expect(pushedFiles()).toEqual([]);
  });

  it.each([
    ['untitled buffer', 'untitled:Untitled-1'],
    ['non-workspace scheme', 'apexlib://resources/StandardApexLibrary/A.cls'],
    ['non-Apex document', `${WS}/classes/A.cls-meta.xml`],
  ])('close: forwards a %s without pushing it', async (_label, value) => {
    const { core, sync, next } = setup({ [value]: 'x' });

    await sync.middleware.didClose!({ uri: uri(value) } as never, next);
    await sync.whenIdle();

    expect(next).toHaveBeenCalled();
    expect(core.sendWorkspaceBatch).not.toHaveBeenCalled();
  });

  it('close of a deleted file does not read or push it', async () => {
    const { core, sync, next } = setup({});

    await sync.middleware.didClose!(
      { uri: uri(`${WS}/classes/Gone.cls`) } as never,
      next,
    );
    await sync.whenIdle();

    expect(core.sendWorkspaceBatch).not.toHaveBeenCalled();
  });

  it('does nothing beyond forwarding when no client is running', async () => {
    const { fs, sync, next } = setup(
      { [`${WS}/classes/A.cls`]: 'public class A {}' },
      { core: false },
    );

    await sync.middleware.workspace.didCreateFiles!(
      { files: [uri(`${WS}/classes/A.cls`)] },
      next,
    );

    expect(next).toHaveBeenCalled();
    expect(fs.readFile).not.toHaveBeenCalled();
  });

  it('server rename: does nothing beyond forwarding when no client is running', async () => {
    const { fs, sync, next } = setup(
      { [`${WS}/classes/A.cls`]: 'public class A {}' },
      { core: false },
    );
    await respondToRename(sync, serverRenameResponse(`${WS}/classes/A.cls`));

    await sync.middleware.workspace.didRenameFiles!(
      {
        files: [
          {
            oldUri: uri(`${WS}/classes/O.cls`),
            newUri: uri(`${WS}/classes/A.cls`),
          },
        ],
      },
      next,
    );

    expect(next).toHaveBeenCalled();
    expect(fs.readFile).not.toHaveBeenCalled();
  });

  it('is composed into the language client middleware', () => {
    const { sync } = setup({});
    const middleware = createLanguageClientMiddleware(
      undefined,
      sync.middleware,
    );
    expect(middleware.didClose).toBe(sync.middleware.didClose);
    expect(middleware.workspace?.didRenameFiles).toBe(
      sync.middleware.workspace.didRenameFiles,
    );
    expect(middleware.workspace?.didCreateFiles).toBe(
      sync.middleware.workspace.didCreateFiles,
    );
    expect(middleware.provideHover).toBeDefined();
    expect(middleware.sendRequest).toBeDefined();
  });
});
