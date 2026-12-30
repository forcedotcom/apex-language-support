/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { TextDocument } from 'vscode-languageserver-textdocument';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CompilerService,
  SymbolTable,
  VisibilitySymbolListener,
  ApexReferenceResolver,
} from '@salesforce/apex-lsp-parser-ast';
import { ApexSettingsManager } from '@salesforce/apex-lsp-shared';
import { Effect } from 'effect';

import { DefaultApexDocumentSymbolProvider } from '../../src/documentSymbol/ApexDocumentSymbolProvider';
import { ApexFoldingRangeProvider } from '../../src/foldingRange/ApexFoldingRangeProvider';
import { SemanticTokensProcessingService } from '../../src/services/SemanticTokensProcessingService';
import type { ApexStorageInterface } from '../../src/storage/ApexStorageInterface';
import { createMockLogger } from '../utils/mockLogger';

const URI = 'file:///DemandTrace.cls';
const SOURCE = `public class DemandTrace {
  public static Account load(Id id) {
    Account result = [SELECT Id, Name FROM Account WHERE Id = :id];
    return result;
  }
}`;

type Trace = {
  consumer: string;
  operation: 'compile' | 'same-file-resolution';
  listener: string;
  detail?: string;
  collectReferences?: boolean;
  resolveReferences?: boolean;
  includeComments?: boolean;
};

const detailLevel = (listener: unknown): string | undefined =>
  listener instanceof VisibilitySymbolListener
    ? listener.getDetailLevel()
    : undefined;

describe('document semantic-demand trace', () => {
  let document: TextDocument;
  let storage: ApexStorageInterface;
  let traces: Trace[];
  let consumer = 'unassigned';

  beforeEach(() => {
    ApexSettingsManager.resetInstance();
    ApexSettingsManager.getInstance();
    document = TextDocument.create(URI, 'apex', 1, SOURCE);
    storage = {
      getDocument: vi.fn().mockResolvedValue(document),
    } as unknown as ApexStorageInterface;
    traces = [];
    consumer = 'unassigned';
    const compile = CompilerService.prototype.compile;
    vi.spyOn(CompilerService.prototype, 'compile').mockImplementation(function (
      this: CompilerService,
      fileContent,
      fileName,
      listener,
      options = {},
    ) {
      traces.push({
        consumer,
        operation: 'compile',
        listener: listener.constructor.name,
        detail: detailLevel(listener),
        collectReferences: options.collectReferences,
        resolveReferences: options.resolveReferences,
        includeComments: options.includeComments,
      });
      return compile.call(this, fileContent, fileName, listener, options);
    });
    const compileLayered = CompilerService.prototype.compileLayered;
    vi.spyOn(CompilerService.prototype, 'compileLayered').mockImplementation(
      function (
        this: CompilerService,
        fileContent,
        fileName,
        layers,
        existingSymbolTable,
        options = {},
        cachedParseTree,
      ) {
        traces.push({
          consumer,
          operation: 'compile',
          listener: 'layered',
          detail: layers.at(-1),
          collectReferences: options.collectReferences,
          resolveReferences: options.resolveReferences,
          includeComments: options.includeComments,
        });
        return compileLayered.call(
          this,
          fileContent,
          fileName,
          layers,
          existingSymbolTable,
          options,
          cachedParseTree,
        );
      },
    );
    vi.spyOn(
      ApexReferenceResolver.prototype,
      'resolveSameFileReferences',
    ).mockImplementation(function () {
      traces.push({
        consumer,
        operation: 'same-file-resolution',
        listener: '',
      });
      return { resolvedCount: 0, correctedCount: 0 };
    });
  });

  it('records the compilation products materialized for the initial request wave', async () => {
    const compiler = new CompilerService();

    consumer = 'workspace-load / document-open seed';
    compiler.compile(
      SOURCE,
      URI,
      new VisibilitySymbolListener('public-api', new SymbolTable()),
      {
        includeComments: false,
        collectReferences: true,
        resolveReferences: true,
      },
    );
    consumer = 'semanticTokens';
    await new SemanticTokensProcessingService(
      createMockLogger(),
      storage,
    ).processSemanticTokens(URI);

    consumer = 'documentSymbol';
    await Effect.runPromise(
      new DefaultApexDocumentSymbolProvider(storage).provideDocumentSymbols({
        textDocument: { uri: URI },
      }),
    );

    consumer = 'foldingRange';
    await Effect.runPromise(
      new ApexFoldingRangeProvider(storage).getFoldingRanges(URI),
    );

    process.stdout.write(`[document-demand-trace] ${JSON.stringify(traces)}\n`);

    expect(traces).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          consumer: 'workspace-load / document-open seed',
          operation: 'compile',
          listener: 'VisibilitySymbolListener',
          detail: 'public-api',
          collectReferences: true,
          resolveReferences: true,
        }),
        expect.objectContaining({
          consumer: 'semanticTokens',
          operation: 'compile',
          listener: 'FullSymbolCollectorListener',
          collectReferences: false,
          resolveReferences: false,
        }),
        expect.objectContaining({
          consumer: 'documentSymbol',
          operation: 'compile',
          listener: 'layered',
          detail: 'private',
          collectReferences: false,
          resolveReferences: false,
        }),
        expect.objectContaining({
          consumer: 'foldingRange',
          operation: 'compile',
          listener: 'ApexFoldingRangeListener',
        }),
        expect.objectContaining({
          consumer: 'workspace-load / document-open seed',
          operation: 'same-file-resolution',
        }),
      ]),
    );
    expect(
      traces.some(
        ({ consumer: traceConsumer, operation }) =>
          (traceConsumer === 'semanticTokens' ||
            traceConsumer === 'documentSymbol') &&
          operation === 'same-file-resolution',
      ),
    ).toBe(false);
  });
});
