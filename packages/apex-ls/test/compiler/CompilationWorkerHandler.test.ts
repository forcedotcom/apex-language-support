/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { Effect, Schema } from 'effect';
import { vi } from 'vitest';
import { SymbolTable } from '@salesforce/apex-lsp-parser-ast';
import {
  CompileApexFile,
  CompileApexFileSuccess,
  disableLogging,
  InitializeCompilationWorker,
  setLoggerFactory,
  type LoggerInterface,
} from '@salesforce/apex-lsp-shared';
import {
  createCompilationWorkerHandlers,
  reconstructCompiledSymbolTable,
} from '../../src/compiler/CompilationWorkerHandler';
import {
  initWorkerTracing,
  shutdownWorkerTracing,
} from '@salesforce/apex-lsp-shared/observability/workerTracing';
import * as http from 'node:http';

const URI = 'file:///workspace/WorkerFixture.cls';
const SOURCE = `public class WorkerFixture {
  public String visibleMethod() { return 'visible'; }
  private String privateMethod() { return 'private'; }
}`;

describe('CompilationWorkerHandler', () => {
  it('exports compiler child spans with the supplied trace parent', async () => {
    const receivedBodies: string[] = [];
    const collector = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk) => chunks.push(chunk));
      req.on('end', () => {
        receivedBodies.push(Buffer.concat(chunks).toString('utf8'));
        res.writeHead(200).end();
      });
    });
    await new Promise<void>((resolve) => collector.listen(0, resolve));
    const address = collector.address();
    const port = typeof address === 'object' && address ? address.port : 0;

    try {
      await initWorkerTracing(`http://127.0.0.1:${port}`, 'compiler-test');
      const handlers = createCompilationWorkerHandlers();
      await Effect.runPromise(
        handlers.CompileApexFile(
          new CompileApexFile({
            uri: URI,
            content: SOURCE,
            languageId: 'apex',
            version: 1,
            detailLevel: 'private',
            collectReferences: true,
            traceContext:
              '00-a4da210590970d819e83f75404da6e0c-335350cc5528d5b6-01',
          }),
        ),
      );

      await vi.waitFor(() => expect(receivedBodies.length).toBeGreaterThan(0));
      const spans = JSON.parse(receivedBodies[0]).resourceSpans[0].scopeSpans[0]
        .spans as Array<{ name: string; parentSpanId?: string }>;
      expect(
        spans.find(({ name }) => name === 'compiler.compile'),
      ).toMatchObject({
        parentSpanId: '335350cc5528d5b6',
      });
      expect(
        spans.find(({ name }) => name === 'compiler.serializeSymbols'),
      ).toMatchObject({ parentSpanId: '335350cc5528d5b6' });
    } finally {
      await shutdownWorkerTracing();
      await new Promise<void>((resolve) => collector.close(() => resolve()));
    }
  }, 30_000);

  it('initializes a reusable compiler service', async () => {
    const handlers = createCompilationWorkerHandlers();
    const result = await Effect.runPromise(
      handlers.InitializeCompilationWorker(
        new InitializeCompilationWorker({ projectNamespace: 'example' }),
      ),
    );

    expect(result).toEqual({ ready: true });
  });

  it('compiles public API into a schema-valid pure-data result', async () => {
    const handlers = createCompilationWorkerHandlers();
    const result = await Effect.runPromise(
      handlers.CompileApexFile(
        new CompileApexFile({
          uri: URI,
          content: SOURCE,
          languageId: 'apex',
          version: 4,
          detailLevel: 'public-api',
          collectReferences: true,
        }),
      ),
    );

    expect(() =>
      Schema.decodeSync(CompileApexFileSuccess)(result),
    ).not.toThrow();
    expect(result.uri).toBe(URI);
    expect(result.version).toBe(4);
    expect(result.symbolTable.metadata.documentVersion).toBe(4);
    expect(result.symbolTable.metadata.hasErrors).toBe(false);
    expect(result.metrics.symbolCount).toBeGreaterThan(0);
    expect(result.metrics).not.toHaveProperty('payloadSizeBytes');
    expect(
      result.symbolTable.symbols.every(
        (symbol) => typeof symbol === 'object' && symbol !== null,
      ),
    ).toBe(true);
  });

  it('returns a structured-cloneable wire result without runtime logger state', async () => {
    const functionBearingLogger: LoggerInterface = {
      log: () => undefined,
      debug: () => undefined,
      info: () => undefined,
      warn: () => undefined,
      error: () => undefined,
      alwaysLog: () => undefined,
    };
    setLoggerFactory({ getLogger: () => functionBearingLogger });

    try {
      const handlers = createCompilationWorkerHandlers();
      const result = await Effect.runPromise(
        handlers.CompileApexFile(
          new CompileApexFile({
            uri: URI,
            content:
              'public class WorkerFixture { void run() { Target.compute(); } }',
            languageId: 'apex',
            version: 4,
            detailLevel: 'private',
            collectReferences: true,
          }),
        ),
      );

      expect(() => structuredClone(result)).not.toThrow();
      expect(() =>
        Schema.decodeSync(CompileApexFileSuccess)(structuredClone(result)),
      ).not.toThrow();
    } finally {
      disableLogging();
    }
  });

  it('ships method-body occurrence references apart from references', async () => {
    const handlers = createCompilationWorkerHandlers();
    const result = await Effect.runPromise(
      handlers.CompileApexFile(
        new CompileApexFile({
          uri: URI,
          content:
            'public class WorkerFixture { public void run() { Target.compute(1); } }',
          languageId: 'apex',
          version: 1,
          detailLevel: 'public-api',
          collectReferences: true,
        }),
      ),
    );

    const decoded = Schema.decodeSync(CompileApexFileSuccess)(result);
    const names = (refs: ReadonlyArray<unknown> | undefined) =>
      (refs ?? []).map((r) => (r as { name: string }).name);
    expect(names(decoded.symbolTable.occurrenceReferences)).toContain(
      'compute',
    );
    expect(names(decoded.symbolTable.references)).not.toContain('compute');
    expect(
      reconstructCompiledSymbolTable(decoded)
        .getOccurrenceReferences()
        .map((r) => r.name),
    ).toContain('compute');
  });

  it('still succeeds, flagged, when the body occurrence pass fails', async () => {
    // The first setOccurrenceReferences call is the body pass's success path;
    // the failure handler's own call then runs the real implementation.
    const failing = vi
      .spyOn(SymbolTable.prototype, 'setOccurrenceReferences')
      .mockImplementationOnce(() => {
        throw new Error('injected body pass failure');
      });
    try {
      const handlers = createCompilationWorkerHandlers();
      const result = await Effect.runPromise(
        handlers.CompileApexFile(
          new CompileApexFile({
            uri: URI,
            content:
              'public class WorkerFixture { public void run() { Target.compute(1); } }',
            languageId: 'apex',
            version: 1,
            detailLevel: 'public-api',
            collectReferences: true,
          }),
        ),
      );

      expect(failing).toHaveBeenCalled();
      const decoded = Schema.decodeSync(CompileApexFileSuccess)(result);
      expect(decoded.symbolTable.metadata.occurrencesIncomplete).toBe(true);
      expect(decoded.symbolTable.occurrenceReferences ?? []).toEqual([]);
      expect(decoded.symbolTable.symbols.length).toBeGreaterThan(0);
      expect(
        reconstructCompiledSymbolTable(decoded).getMetadata()
          .occurrencesIncomplete,
      ).toBe(true);
    } finally {
      failing.mockRestore();
    }
  });

  it('compiles private declarations for interactive documents', async () => {
    const handlers = createCompilationWorkerHandlers();
    const result = await Effect.runPromise(
      handlers.CompileApexFile(
        new CompileApexFile({
          uri: URI,
          content: SOURCE,
          languageId: 'apex',
          version: 4,
          detailLevel: 'private',
          collectReferences: true,
        }),
      ),
    );

    expect(
      (result.symbolTable.symbols as Array<{ name: string }>).map(
        (symbol) => symbol.name,
      ),
    ).toContain('privateMethod');
  });

  it('retains trigger declarations at private detail', async () => {
    const handlers = createCompilationWorkerHandlers();
    const result = await Effect.runPromise(
      handlers.CompileApexFile(
        new CompileApexFile({
          uri: 'file:///workspace/WorkerFixture.trigger',
          content: 'trigger WorkerFixture on Account (before insert) {}',
          languageId: 'apex',
          version: 4,
          detailLevel: 'private',
          collectReferences: true,
        }),
      ),
    );

    expect(
      (result.symbolTable.symbols as Array<{ name: string }>).map(
        (symbol) => symbol.name,
      ),
    ).toContain('WorkerFixture');
  });

  it('preserves public-api detail for workspace compilation', async () => {
    const handlers = createCompilationWorkerHandlers();
    const result = await Effect.runPromise(
      handlers.CompileApexFile(
        new CompileApexFile({
          uri: URI,
          content: SOURCE,
          languageId: 'apex',
          version: 4,
          detailLevel: 'public-api',
          collectReferences: true,
        }),
      ),
    );

    const names = reconstructCompiledSymbolTable(result)
      .getAllSymbols()
      .filter((symbol) => symbol.kind !== 'block')
      .map((symbol) => symbol.name);
    expect(names).toContain('visibleMethod');
    expect(names).not.toContain('privateMethod');
  });

  it('reconstructs an indexed SymbolTable from the wire result', async () => {
    const handlers = createCompilationWorkerHandlers();
    const result = await Effect.runPromise(
      handlers.CompileApexFile(
        new CompileApexFile({
          uri: URI,
          content: SOURCE,
          languageId: 'apex',
          version: 5,
          detailLevel: 'full',
          collectReferences: true,
        }),
      ),
    );

    const table = reconstructCompiledSymbolTable(result);
    const names = table.getAllSymbols().map((symbol) => symbol.name);

    expect(table.getFileUri()).toBe(URI);
    expect(table.getMetadata().documentVersion).toBe(5);
    expect(names).toContain('WorkerFixture');
    expect(names).toContain('visibleMethod');
    expect(names).toContain('privateMethod');
    expect(table.getAllReferences().length).toBe(result.metrics.referenceCount);
  });

  it('returns parser diagnostics as data without failing the worker request', async () => {
    const handlers = createCompilationWorkerHandlers();
    const result = await Effect.runPromise(
      handlers.CompileApexFile(
        new CompileApexFile({
          uri: URI,
          content: 'public class WorkerFixture { public void broken( }',
          languageId: 'apex',
          version: 6,
          detailLevel: 'public-api',
          collectReferences: true,
        }),
      ),
    );

    expect(result.parserDiagnostics.length).toBeGreaterThan(0);
    expect(result.symbolTable.metadata.hasErrors).toBe(true);
  });
});
