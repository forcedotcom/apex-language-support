/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import type { Mock } from 'vitest';
import { vi } from 'vitest';
import { Effect } from 'effect';
import { TextDocument } from 'vscode-languageserver-textdocument';
import {
  ApexSymbolManager,
  CompilerService,
  SymbolTable,
  type MethodSymbol,
} from '@salesforce/apex-lsp-parser-ast';
import { getLogger } from '@salesforce/apex-lsp-shared';
import { LayerEnrichmentService } from '../../src/services/LayerEnrichmentService';
import { ApexStorageManager } from '../../src/storage/ApexStorageManager';
import { getDocumentStateCache } from '../../src/services/DocumentStateCache';

vi.mock('../../src/storage/ApexStorageManager');

describe('LayerEnrichmentService', () => {
  const service = new LayerEnrichmentService({} as never, {} as never);

  it.each([
    ['public-api', ['protected', 'private', 'full']],
    ['private', ['full']],
  ] as const)(
    'adds the full body layer when enriching %s detail',
    (currentLevel, expectedLayers) => {
      expect((service as any).getLayersToApply(currentLevel, 'full')).toEqual(
        expectedLayers,
      );
    },
  );

  describe('registered table from another document version', () => {
    const uri = 'file:///LayeredVersion.cls';
    const source = (method: string) =>
      `public class LayeredVersion {\n  ${method}\n}`;
    let symbolManager: ApexSymbolManager;
    let mockStorage: { getDocument: Mock };

    beforeEach(async () => {
      getDocumentStateCache().clear();
      symbolManager = new ApexSymbolManager();
      mockStorage = { getDocument: vi.fn() };
      (ApexStorageManager.getInstance as Mock).mockReturnValue({
        getStorage: vi.fn().mockReturnValue(mockStorage),
      });

      // The registered table still describes v1, already enriched to full
      // detail (as after an earlier v1 diagnostics pull).
      const v1 = new CompilerService().compileLayered(
        source('public void m() { }'),
        uri,
        ['public-api', 'protected', 'private', 'full'],
        undefined,
        { collectReferences: true, resolveReferences: true },
      ).result as SymbolTable;
      expect(v1.getDetailLevel()).toBe('full');
      await Effect.runPromise(symbolManager.addSymbolTable(v1, uri, 1));
    });

    const methodReturnType = async () => {
      const table = await symbolManager.getSymbolTableForFile(uri);
      const method = table
        ?.getAllSymbols()
        .find((s) => s.kind === 'method' && s.name === 'm') as
        MethodSymbol | undefined;
      return {
        version: table?.getMetadata().documentVersion,
        returnType: method?.returnType?.name,
      };
    };

    it('does not layer the current text onto the older table', async () => {
      mockStorage.getDocument.mockResolvedValue(
        TextDocument.create(
          uri,
          'apex',
          2,
          source('public Integer m() { Integer q = 1; return q + 1; }'),
        ),
      );

      await new LayerEnrichmentService(getLogger(), symbolManager).enrichFiles(
        [uri],
        'full',
        'same-file',
      );

      // A table labelled v2 must be built from v2 text only.
      await expect(methodReturnType()).resolves.toEqual({
        version: 2,
        returnType: 'Integer',
      });
    });

    it('still layers onto a table at the same document version', async () => {
      mockStorage.getDocument.mockResolvedValue(
        TextDocument.create(uri, 'apex', 1, source('public void m() { }')),
      );
      const existing = await symbolManager.getSymbolTableForFile(uri);
      const compileLayered = vi.spyOn(
        CompilerService.prototype,
        'compileLayered',
      );

      await new LayerEnrichmentService(getLogger(), symbolManager).enrichFiles(
        [uri],
        'full',
        'same-file',
      );

      expect(compileLayered).toHaveBeenCalledWith(
        expect.any(String),
        uri,
        expect.any(Array),
        existing,
        expect.any(Object),
        undefined,
      );
      await expect(methodReturnType()).resolves.toEqual({
        version: 1,
        returnType: 'void',
      });
      compileLayered.mockRestore();
    });
  });
});
