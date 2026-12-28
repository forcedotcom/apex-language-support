/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { Effect } from 'effect';
import { getLogger } from '@salesforce/apex-lsp-shared';
import {
  ApexSymbolManager,
  type ISymbolManager,
} from '@salesforce/apex-lsp-parser-ast';
import {
  classifyReferencesOutcome,
  resolveOccurrencesForCursor,
} from '../../src/services/references/occurrenceResolution';
import { ReferencesProcessingService } from '../../src/services/ReferencesProcessingService';
import type { WorkerAssistancePort } from '../../src/services/assistance/WorkerAssistancePort';

const req = {
  textDocument: { uri: 'file:///Foo.cls' },
  position: { line: 0, character: 0 },
  context: { includeDeclaration: true },
};

describe('ReferencesProcessingService', () => {
  it('returns no references when no assistance port is installed', async () => {
    const service = new ReferencesProcessingService(
      getLogger(),
      {} as ISymbolManager,
    );

    await expect(
      Effect.runPromise(service.resolveReferences(req)),
    ).resolves.toEqual([]);
  });

  it('declines without querying the data owner when the cursor file has no text', async () => {
    const port: WorkerAssistancePort = {
      transport: vi.fn(),
      findOccurrenceCandidates: vi.fn(),
      findReferenceOccurrences: vi.fn(),
      checkMemberConflicts: vi.fn(),
      resolveMethodRenameFamily: vi.fn(),
    };
    const service = new ReferencesProcessingService(getLogger(), {
      getSymbolTableForFile: vi.fn().mockResolvedValue(undefined),
    } as unknown as ISymbolManager);
    service.setAssistancePort(port);

    await expect(
      Effect.runPromise(service.resolveReferences(req)),
    ).resolves.toEqual([]);
    expect(port.findReferenceOccurrences).not.toHaveBeenCalled();
  });

  describe('cursor file + data-owner occurrences', () => {
    const URI = 'file:///t/Target.cls';
    const OTHER = 'file:///t/Caller.cls';
    const SRC = [
      'public class Target {',
      '  public static void compute() {}',
      '  public void run() {',
      '    Target.compute();',
      '    Integer total = 1;',
      '    total = total + 1;',
      '  }',
      '}',
    ].join('\n');
    const range = (line: number, startColumn: number, endColumn: number) => ({
      startLine: line,
      startColumn,
      endLine: line,
      endColumn,
    });

    const makePort = (
      response: Awaited<
        ReturnType<WorkerAssistancePort['findReferenceOccurrences']>
      >,
    ) =>
      ({
        transport: vi.fn().mockResolvedValue({ matches: [], entries: {} }),
        findOccurrenceCandidates: vi.fn(),
        findReferenceOccurrences: vi.fn().mockResolvedValue(response),
        checkMemberConflicts: vi.fn(),
        resolveMethodRenameFamily: vi.fn(),
      }) satisfies WorkerAssistancePort;

    const run = async (
      port: WorkerAssistancePort,
      line: number,
      needle: string,
      includeDeclaration = false,
    ) => {
      const service = new ReferencesProcessingService(
        getLogger(),
        new ApexSymbolManager(),
      );
      service.setAssistancePort(port);
      return Effect.runPromise(
        service.resolveReferences({
          textDocument: { uri: URI },
          position: {
            line,
            character: SRC.split('\n')[line].indexOf(needle) + 1,
          },
          context: { includeDeclaration },
          content: SRC,
        }),
      );
    };

    it('merges cursor-file call sites with data-owner occurrences, excluding the cursor file', async () => {
      const port = makePort({
        occurrences: [{ uri: OTHER, identifierRange: range(5, 10, 17) }],
        incompleteCount: 0,
      });

      const locations = await run(port, 1, 'compute');

      expect(port.findReferenceOccurrences).toHaveBeenCalledWith(
        expect.objectContaining({
          symbolName: 'compute',
          symbolKind: 'method',
          excludeUris: [URI],
        }),
      );
      expect(locations.map((l) => l.uri).sort()).toEqual([OTHER, URI]);
      const local = locations.find((l) => l.uri === URI);
      expect(local?.range.start).toEqual({ line: 3, character: 11 });
      expect(port.findOccurrenceCandidates).not.toHaveBeenCalled();
    });

    it('dedupes a data-owner occurrence that repeats a cursor-file range', async () => {
      const port = makePort({
        occurrences: [{ uri: URI, identifierRange: range(4, 11, 18) }],
        incompleteCount: 0,
      });

      const locations = await run(port, 1, 'compute');

      expect(locations.filter((l) => l.uri === URI)).toHaveLength(1);
    });

    it('does not query the workspace for a local variable target', async () => {
      const port = makePort({ occurrences: [], incompleteCount: 0 });

      const locations = await run(port, 4, 'total');

      expect(port.findReferenceOccurrences).not.toHaveBeenCalled();
      expect(locations.length).toBeGreaterThanOrEqual(2);
      expect(locations.every((l) => l.uri === URI)).toBe(true);
    });

    it('returns the cursor-file occurrences when the data-owner query rejects', async () => {
      const port = makePort(null);
      port.findReferenceOccurrences.mockRejectedValue(new Error('bus down'));

      const locations = await run(port, 1, 'compute');

      expect(locations).toHaveLength(1);
      expect(locations[0].uri).toBe(URI);
    });

    it('still returns data-owner occurrences when some documents are incomplete', async () => {
      const port = makePort({
        occurrences: [{ uri: OTHER, identifierRange: range(5, 10, 17) }],
        incompleteCount: 1,
        incompleteSampleUris: ['file:///t/Stale.cls'],
      });

      const locations = await run(port, 1, 'compute');

      expect(locations.map((l) => l.uri)).toContain(OTHER);
    });

    describe('outcome classification', () => {
      const resolve = (
        response: Awaited<
          ReturnType<WorkerAssistancePort['findReferenceOccurrences']>
        >,
        src = SRC,
      ) =>
        resolveOccurrencesForCursor(
          { symbolManager: new ApexSymbolManager() },
          makePort(response),
          {
            textDocument: { uri: URI },
            position: {
              line: 1,
              character: src.split('\n')[1].indexOf('compute') + 1,
            },
            content: src,
          },
        );

      it('is complete when nothing is incomplete, degraded, or loading', async () => {
        const r = await resolve({
          occurrences: [],
          incompleteCount: 0,
          degradedTableCount: 0,
          workspaceLoadActive: false,
        });
        expect(r?.outcome).toBe('complete');
      });

      it('is partial when only a table is degraded', async () => {
        const r = await resolve({
          occurrences: [],
          incompleteCount: 0,
          degradedTableCount: 1,
          workspaceLoadActive: false,
        });
        expect(r?.outcome).toBe('partial');
      });

      it('is partial when only a workspace load is active', async () => {
        const r = await resolve({
          occurrences: [],
          incompleteCount: 0,
          degradedTableCount: 0,
          workspaceLoadActive: true,
        });
        expect(r?.outcome).toBe('partial');
      });

      it('is partial when only files are incomplete', async () => {
        const r = await resolve({
          occurrences: [],
          incompleteCount: 3,
          incompleteSampleUris: ['file:///t/A.cls'],
          degradedTableCount: 0,
          workspaceLoadActive: false,
        });
        expect(r?.outcome).toBe('partial');
      });

      it('is partial when the data-owner query returned nothing', async () => {
        const r = await resolve(null);
        expect(r?.outcome).toBe('partial');
      });

      it('is partial when the cursor file parsed with errors', async () => {
        const broken = SRC.replace(
          '    Integer total = 1;',
          '    Integer total = ;',
        );
        const r = await resolve(
          {
            occurrences: [],
            incompleteCount: 0,
            degradedTableCount: 0,
            workspaceLoadActive: false,
          },
          broken,
        );
        expect(r?.outcome).toBe('partial');
      });

      it('is partial when only the coordinator reports incomplete reasons', async () => {
        const clean = {
          occurrences: [],
          incompleteCount: 0,
          degradedTableCount: 0,
          workspaceLoadActive: false,
        };
        const withReasons = (
          workspaceIncompleteReasons: Array<'wait-timeout' | 'load-failed'>,
        ) =>
          resolveOccurrencesForCursor(
            { symbolManager: new ApexSymbolManager() },
            makePort(clean),
            {
              textDocument: { uri: URI },
              position: {
                line: 1,
                character: SRC.split('\n')[1].indexOf('compute') + 1,
              },
              content: SRC,
              workspaceIncompleteReasons,
            },
          );
        expect((await withReasons(['wait-timeout']))?.outcome).toBe('partial');
        expect(
          (await withReasons(['load-failed', 'wait-timeout']))?.outcome,
        ).toBe('partial');
        expect((await withReasons([]))?.outcome).toBe('complete');
        expect((await resolve(clean))?.outcome).toBe('complete');
      });

      it('classifyReferencesOutcome treats coordinator reasons as partial', () => {
        const base = {
          incompleteCount: 0,
          degradedTableCount: 0,
          workspaceLoadActive: false,
        };
        expect(
          classifyReferencesOutcome({
            ...base,
            coordinatorIncompleteReasons: ['wait-timeout'],
          }),
        ).toBe('partial');
        expect(
          classifyReferencesOutcome({
            ...base,
            coordinatorIncompleteReasons: [],
          }),
        ).toBe('complete');
      });

      it('classifyReferencesOutcome ORs every partial reason', () => {
        const base = {
          incompleteCount: 0,
          degradedTableCount: 0,
          workspaceLoadActive: false,
        };
        expect(classifyReferencesOutcome(base)).toBe('complete');
        expect(
          classifyReferencesOutcome({ ...base, cursorDegraded: true }),
        ).toBe('partial');
      });
    });
  });
});
