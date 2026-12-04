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

  it('rename: notifies the server first, then pushes the new file from disk', async () => {
    const { core, sync, next, order } = setup({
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
    expect(order).toEqual([
      'next',
      'sendWorkspaceBatch',
      'processWorkspaceBatches',
    ]);
    const [params] = core.sendWorkspaceBatch.mock.calls[0] as unknown as [
      Record<string, unknown>,
    ];
    // URIs travel as strings (never vscode.Uri objects).
    expect(params.fileMetadata).toEqual([
      { uri: `${WS}/classes/Renamed.cls`, version: 1, namespace: undefined },
    ]);
    expect(typeof params.compressedData).toBe('string');
    expect(core.processWorkspaceBatches).toHaveBeenCalledWith({
      sessionId: params.sessionId,
      totalBatches: 1,
    });
    expect(pushedFiles()).toEqual([
      { uri: `${WS}/classes/Renamed.cls`, content: 'public class Renamed {}' },
    ]);
  });

  it('folder rename: pushes every Apex file under the new folder, skipping non-Apex files', async () => {
    const { sync, next } = setup({
      [`${WS}/moved/A.cls`]: 'public class A {}',
      [`${WS}/moved/A.cls-meta.xml`]: '<ApexClass/>',
      [`${WS}/moved/nested/T.trigger`]:
        'trigger T on Account (before insert) {}',
      [`${WS}/moved/nested/readme.md`]: '# notes',
      [`${WS}/moved/node_modules/X.cls`]: 'public class X {}',
    });

    await sync.middleware.workspace.didRenameFiles!(
      {
        files: [{ oldUri: uri(`${WS}/original`), newUri: uri(`${WS}/moved`) }],
      },
      next,
    );

    expect(pushedFiles().map((f) => f.uri)).toEqual([
      `${WS}/moved/A.cls`,
      `${WS}/moved/nested/T.trigger`,
    ]);
  });

  it('create: notifies first, then pushes the created Apex file', async () => {
    const { sync, next, order } = setup({
      [`${WS}/classes/Fresh.cls`]: 'public class Fresh {}',
    });

    await sync.middleware.workspace.didCreateFiles!(
      { files: [uri(`${WS}/classes/Fresh.cls`)] },
      next,
    );

    expect(order[0]).toBe('next');
    expect(pushedFiles()).toEqual([
      { uri: `${WS}/classes/Fresh.cls`, content: 'public class Fresh {}' },
    ]);
  });

  it('ignores non-Apex files and files outside the workspace', async () => {
    const { core, sync, next } = setup({
      [`${WS}/classes/A.cls-meta.xml`]: '<ApexClass/>',
      'memfs:/elsewhere/B.cls': 'public class B {}',
    });

    await sync.middleware.workspace.didCreateFiles!(
      {
        files: [
          uri(`${WS}/classes/A.cls-meta.xml`),
          uri('memfs:/elsewhere/B.cls'),
        ],
      },
      next,
    );

    expect(next).toHaveBeenCalled();
    expect(core.sendWorkspaceBatch).not.toHaveBeenCalled();
  });

  it('close: sends the close first, then re-pushes the on-disk text', async () => {
    const { sync, next, order } = setup({
      [`${WS}/classes/Edited.cls`]: 'public class Edited { /* on disk */ }',
    });
    const document = { uri: uri(`${WS}/classes/Edited.cls`) };

    await sync.middleware.didClose!(document as never, next);
    await sync.whenIdle();

    expect(order).toEqual([
      'next',
      'sendWorkspaceBatch',
      'processWorkspaceBatches',
    ]);
    expect(pushedFiles()).toEqual([
      {
        uri: `${WS}/classes/Edited.cls`,
        content: 'public class Edited { /* on disk */ }',
      },
    ]);
  });

  it.each([
    ['untitled buffer', 'untitled:Untitled-1'],
    ['non-workspace scheme', 'apexlib://resources/StandardApexLibrary/A.cls'],
    ['non-Apex document', `${WS}/classes/A.cls-meta.xml`],
  ])('close: does not push a %s', async (_label, value) => {
    const { core, sync, next } = setup({ [value]: 'x' });

    await sync.middleware.didClose!({ uri: uri(value) } as never, next);
    await sync.whenIdle();

    expect(next).toHaveBeenCalled();
    expect(core.sendWorkspaceBatch).not.toHaveBeenCalled();
  });

  it('close of a file that no longer exists on disk pushes nothing', async () => {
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
  });
});
