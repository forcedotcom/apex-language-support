/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { Schema } from 'effect';
import {
  FindReferenceOccurrences,
  INCOMPLETE_URI_SAMPLE_LIMIT,
  sampleIncompleteUris,
  WorkerInit,
  PingWorker,
  WorkerRemoteStdlibWarmup,
  DataOwnerPreloadStandardNamespaces,
  QuerySymbolSubset,
  ResolveDependentUris,
  EnsureWorkspaceLoaded,
  WorkspaceBatchIngest,
  ResourceLoaderGetSymbolTable,
  ResourceLoaderGetSymbolTables,
  DispatchDocumentOpen,
  DispatchDocumentChange,
  DispatchDocumentSave,
  DispatchDocumentClose,
  DispatchFilesDeleted,
  DispatchFilesRenamed,
  DispatchFilesCreated,
  EvictFiles,
  DispatchHover,
  DispatchDefinition,
  DispatchReferences,
  DispatchRename,
  DispatchDocumentSymbol,
  DispatchSemanticTokens,
  DispatchFoldingRange,
  DispatchCodeLens,
  DispatchGenericLspRequest,
  DispatchCrossFileEnrichment,
  UpdateSymbolSubset,
  WorkerAssistanceRequest,
  WIRE_PROTOCOL_VERSION,
  isAllowedTag,
} from '../src/workerWireSchemas';

describe('workerWireSchemas', () => {
  describe('UpdateSymbolSubset', () => {
    it('preserves structured-cloneable parser data through the worker RPC codec', () => {
      const enrichedSymbolTable = {
        symbols: [{ id: 'symbol-1', optionalParserValue: undefined }],
      };
      const request = new UpdateSymbolSubset({
        uri: 'file:///MyClass.cls',
        documentVersion: 1,
        enrichedSymbolTable,
        enrichedDetailLevel: 'full',
        semanticEnrichment: true,
        sourceWorkerId: 'request-1',
      });

      const codec = Schema.toCodecJson(UpdateSymbolSubset);
      const encoded = Schema.encodeSync(codec)(request);
      const decoded = Schema.decodeSync(codec)(encoded);

      expect(decoded.enrichedSymbolTable).toEqual(enrichedSymbolTable);
      expect(decoded.semanticEnrichment).toBe(true);
      expect(
        (
          decoded.enrichedSymbolTable as {
            symbols: Array<{ optionalParserValue?: undefined }>;
          }
        ).symbols[0].optionalParserValue,
      ).toBeUndefined();
    });
  });

  describe('WorkerInit', () => {
    it('should encode and decode round-trip', () => {
      const init = new WorkerInit({
        role: 'dataOwner',
        protocolVersion: WIRE_PROTOCOL_VERSION,
      });
      expect(init._tag).toBe('WorkerInit');
      expect(init.role).toBe('dataOwner');
      expect(init.protocolVersion).toBe(WIRE_PROTOCOL_VERSION);

      const encoded = Schema.encodeSync(WorkerInit)(init);
      const decoded = Schema.decodeSync(WorkerInit)(encoded);
      expect(decoded._tag).toBe('WorkerInit');
      expect(decoded.role).toBe('dataOwner');
      expect(decoded.protocolVersion).toBe(WIRE_PROTOCOL_VERSION);
      expect(decoded.symbolStateRecorderDetail).toBeUndefined();
    });

    it('should encode and decode optional serverMode', () => {
      const init = new WorkerInit({
        role: 'lspRequest',
        protocolVersion: WIRE_PROTOCOL_VERSION,
        serverMode: 'development',
        symbolStateRecorderDetail: 'summary',
      });
      const encoded = Schema.encodeSync(WorkerInit)(init);
      const decoded = Schema.decodeSync(WorkerInit)(encoded);
      expect(decoded.serverMode).toBe('development');
      expect(decoded.symbolStateRecorderDetail).toBe('summary');
    });

    it('should reject invalid role', () => {
      expect(() =>
        Schema.decodeSync(WorkerInit)({
          _tag: 'WorkerInit',
          role: 'invalidRole' as any,
          protocolVersion: 1,
        }),
      ).toThrow();
    });
  });

  describe('PingWorker', () => {
    it('should encode and decode round-trip', () => {
      const ping = new PingWorker({ echo: 'hello' });
      expect(ping._tag).toBe('PingWorker');
      expect(ping.echo).toBe('hello');

      const encoded = Schema.encodeSync(PingWorker)(ping);
      const decoded = Schema.decodeSync(PingWorker)(encoded);
      expect(decoded._tag).toBe('PingWorker');
      expect(decoded.echo).toBe('hello');
    });
  });

  describe('WorkerRemoteStdlibWarmup', () => {
    it('should encode and decode round-trip', () => {
      const req = new WorkerRemoteStdlibWarmup({});
      expect(req._tag).toBe('WorkerRemoteStdlibWarmup');

      const encoded = Schema.encodeSync(WorkerRemoteStdlibWarmup)(req);
      const decoded = Schema.decodeSync(WorkerRemoteStdlibWarmup)(encoded);
      expect(decoded._tag).toBe('WorkerRemoteStdlibWarmup');
    });
  });

  describe('DataOwnerPreloadStandardNamespaces', () => {
    it('should encode and decode configured namespaces', () => {
      const req = new DataOwnerPreloadStandardNamespaces({
        namespaces: ['Database', 'System'],
      });

      const encoded = Schema.encodeSync(DataOwnerPreloadStandardNamespaces)(
        req,
      );
      const decoded = Schema.decodeSync(DataOwnerPreloadStandardNamespaces)(
        encoded,
      );

      expect(decoded.namespaces).toEqual(['Database', 'System']);
    });
  });

  describe('QuerySymbolSubset', () => {
    it('should encode and decode round-trip', () => {
      const query = new QuerySymbolSubset({
        uris: ['file:///a.cls', 'file:///b.cls'],
        includeEntries: false,
      });
      expect(query._tag).toBe('QuerySymbolSubset');
      expect(query.uris).toEqual(['file:///a.cls', 'file:///b.cls']);
      expect(query.includeEntries).toBe(false);

      const encoded = Schema.encodeSync(QuerySymbolSubset)(query);
      const decoded = Schema.decodeSync(QuerySymbolSubset)(encoded);
      expect(decoded.uris).toEqual(['file:///a.cls', 'file:///b.cls']);
      expect(decoded.includeEntries).toBe(false);
    });
  });

  describe('ResolveDependentUris', () => {
    it('should encode and decode round-trip', () => {
      const req = new ResolveDependentUris({
        uri: 'file:///GeocodingService.cls',
      });
      expect(req._tag).toBe('ResolveDependentUris');
      expect(req.uri).toBe('file:///GeocodingService.cls');
      expect(req.symbolName).toBeUndefined();

      const encoded = Schema.encodeSync(ResolveDependentUris)(req);
      const decoded = Schema.decodeSync(ResolveDependentUris)(encoded);
      expect(decoded._tag).toBe('ResolveDependentUris');
      expect(decoded.uri).toBe('file:///GeocodingService.cls');
    });

    it('should round-trip with optional symbolName', () => {
      const req = new ResolveDependentUris({
        uri: 'file:///GeocodingService.cls',
        symbolName: 'GeocodingAddress',
      });
      expect(req.symbolName).toBe('GeocodingAddress');

      const encoded = Schema.encodeSync(ResolveDependentUris)(req);
      const decoded = Schema.decodeSync(ResolveDependentUris)(encoded);
      expect(decoded.symbolName).toBe('GeocodingAddress');
    });
  });

  describe('EnsureWorkspaceLoaded', () => {
    it('should encode and decode round-trip without a workDoneToken', () => {
      const req = new EnsureWorkspaceLoaded({});
      expect(req._tag).toBe('EnsureWorkspaceLoaded');
      expect(req.workDoneToken).toBeUndefined();

      const encoded = Schema.encodeSync(EnsureWorkspaceLoaded)(req);
      const decoded = Schema.decodeSync(EnsureWorkspaceLoaded)(encoded);
      expect(decoded._tag).toBe('EnsureWorkspaceLoaded');
      expect(decoded.workDoneToken).toBeUndefined();
    });

    it('should round-trip with a string workDoneToken', () => {
      const req = new EnsureWorkspaceLoaded({ workDoneToken: 'tok-1' });
      const encoded = Schema.encodeSync(EnsureWorkspaceLoaded)(req);
      const decoded = Schema.decodeSync(EnsureWorkspaceLoaded)(encoded);
      expect(decoded.workDoneToken).toBe('tok-1');
    });

    it('should round-trip with a numeric workDoneToken', () => {
      const req = new EnsureWorkspaceLoaded({ workDoneToken: 42 });
      const encoded = Schema.encodeSync(EnsureWorkspaceLoaded)(req);
      const decoded = Schema.decodeSync(EnsureWorkspaceLoaded)(encoded);
      expect(decoded.workDoneToken).toBe(42);
    });
  });

  describe('WorkspaceBatchIngest', () => {
    it('should encode and decode round-trip', () => {
      const batch = new WorkspaceBatchIngest({
        sessionId: 'sess-1',
        entries: [
          {
            uri: 'file:///MyClass.cls',
            content: 'public class MyClass {}',
            languageId: 'apex',
            version: 1,
          },
        ],
      });
      expect(batch._tag).toBe('WorkspaceBatchIngest');
      expect(batch.entries).toHaveLength(1);

      const encoded = Schema.encodeSync(WorkspaceBatchIngest)(batch);
      const decoded = Schema.decodeSync(WorkspaceBatchIngest)(encoded);
      expect(decoded.sessionId).toBe('sess-1');
      expect(decoded.entries[0].uri).toBe('file:///MyClass.cls');
    });
  });

  describe('ResourceLoaderGetSymbolTable', () => {
    it('should encode and decode round-trip', () => {
      const req = new ResourceLoaderGetSymbolTable({
        classPath: 'System/String.cls',
      });
      expect(req._tag).toBe('ResourceLoaderGetSymbolTable');

      const encoded = Schema.encodeSync(ResourceLoaderGetSymbolTable)(req);
      const decoded = Schema.decodeSync(ResourceLoaderGetSymbolTable)(encoded);
      expect(decoded.classPath).toBe('System/String.cls');
    });
  });

  describe('ResourceLoaderGetSymbolTables', () => {
    it('should encode and decode a bulk lookup round-trip', () => {
      const req = new ResourceLoaderGetSymbolTables({
        classPaths: ['Database/Batchable.cls', 'System/Assert.cls'],
      });

      const encoded = Schema.encodeSync(ResourceLoaderGetSymbolTables)(req);
      const decoded = Schema.decodeSync(ResourceLoaderGetSymbolTables)(encoded);
      expect(decoded.classPaths).toEqual([
        'Database/Batchable.cls',
        'System/Assert.cls',
      ]);
    });
  });

  describe('DispatchDocumentOpen', () => {
    it('should encode and decode round-trip', () => {
      const req = new DispatchDocumentOpen({
        uri: 'file:///MyClass.cls',
        languageId: 'apex',
        version: 1,
        content: 'public class MyClass {}',
      });
      expect(req._tag).toBe('DispatchDocumentOpen');

      const encoded = Schema.encodeSync(DispatchDocumentOpen)(req);
      const decoded = Schema.decodeSync(DispatchDocumentOpen)(encoded);
      expect(decoded.uri).toBe('file:///MyClass.cls');
      expect(decoded.content).toBe('public class MyClass {}');
    });
  });

  describe('DispatchDocumentChange', () => {
    it('should encode and decode round-trip', () => {
      const req = new DispatchDocumentChange({
        uri: 'file:///MyClass.cls',
        version: 2,
        content: 'updated',
      });
      expect(req._tag).toBe('DispatchDocumentChange');

      const encoded = Schema.encodeSync(DispatchDocumentChange)(req);
      const decoded = Schema.decodeSync(DispatchDocumentChange)(encoded);
      expect(decoded.version).toBe(2);
      expect(decoded.content).toBe('updated');
    });
  });

  describe('DispatchDocumentSave', () => {
    it('should encode and decode round-trip', () => {
      const req = new DispatchDocumentSave({
        uri: 'file:///MyClass.cls',
        version: 3,
        content: 'saved',
      });
      const encoded = Schema.encodeSync(DispatchDocumentSave)(req);
      const decoded = Schema.decodeSync(DispatchDocumentSave)(encoded);
      expect(decoded.uri).toBe('file:///MyClass.cls');
      expect(decoded.content).toBe('saved');
    });
  });

  describe('DispatchDocumentClose', () => {
    it('should encode and decode round-trip', () => {
      const req = new DispatchDocumentClose({ uri: 'file:///MyClass.cls' });
      const encoded = Schema.encodeSync(DispatchDocumentClose)(req);
      const decoded = Schema.decodeSync(DispatchDocumentClose)(encoded);
      expect(decoded.uri).toBe('file:///MyClass.cls');
      expect(decoded.sessionEpoch).toBeUndefined();
    });

    it('round-trips the session epoch (W-23631139)', () => {
      const req = new DispatchDocumentClose({
        uri: 'file:///MyClass.cls',
        sessionEpoch: 3,
      });
      const decoded = Schema.decodeSync(DispatchDocumentClose)(
        Schema.encodeSync(DispatchDocumentClose)(req),
      );
      expect(decoded.sessionEpoch).toBe(3);
    });
  });

  describe('document mutation session epoch (W-23631139)', () => {
    it('round-trips sessionEpoch on open, change and save', () => {
      const open = new DispatchDocumentOpen({
        uri: 'file:///A.cls',
        languageId: 'apex',
        version: 1,
        content: 'x',
        sessionEpoch: 1,
      });
      const change = new DispatchDocumentChange({
        uri: 'file:///A.cls',
        version: 2,
        content: 'y',
        sessionEpoch: 1,
      });
      const save = new DispatchDocumentSave({
        uri: 'file:///A.cls',
        version: 2,
        content: 'y',
        sessionEpoch: 1,
      });
      expect(
        Schema.decodeSync(DispatchDocumentOpen)(
          Schema.encodeSync(DispatchDocumentOpen)(open),
        ).sessionEpoch,
      ).toBe(1);
      expect(
        Schema.decodeSync(DispatchDocumentChange)(
          Schema.encodeSync(DispatchDocumentChange)(change),
        ).sessionEpoch,
      ).toBe(1);
      expect(
        Schema.decodeSync(DispatchDocumentSave)(
          Schema.encodeSync(DispatchDocumentSave)(save),
        ).sessionEpoch,
      ).toBe(1);
    });
  });

  describe('DispatchHover', () => {
    it('should encode and decode round-trip', () => {
      const req = new DispatchHover({
        textDocument: { uri: 'file:///MyClass.cls' },
        position: { line: 5, character: 10 },
      });
      expect(req._tag).toBe('DispatchHover');

      const encoded = Schema.encodeSync(DispatchHover)(req);
      const decoded = Schema.decodeSync(DispatchHover)(encoded);
      expect(decoded.textDocument.uri).toBe('file:///MyClass.cls');
      expect(decoded.position.line).toBe(5);
    });
  });

  describe('DispatchDefinition', () => {
    it('should encode and decode round-trip', () => {
      const req = new DispatchDefinition({
        textDocument: { uri: 'file:///MyClass.cls' },
        position: { line: 10, character: 4 },
      });
      const encoded = Schema.encodeSync(DispatchDefinition)(req);
      const decoded = Schema.decodeSync(DispatchDefinition)(encoded);
      expect(decoded.position.line).toBe(10);
    });
  });

  describe('DispatchReferences', () => {
    it('should encode and decode round-trip', () => {
      const req = new DispatchReferences({
        textDocument: { uri: 'file:///MyClass.cls' },
        position: { line: 3, character: 7 },
        context: { includeDeclaration: true },
      });
      const encoded = Schema.encodeSync(DispatchReferences)(req);
      const decoded = Schema.decodeSync(DispatchReferences)(encoded);
      expect(decoded.context.includeDeclaration).toBe(true);
    });
  });

  describe('DispatchRename', () => {
    it('should encode and decode round-trip', () => {
      const req = new DispatchRename({
        textDocument: { uri: 'file:///MyClass.cls' },
        position: { line: 3, character: 7 },
        newName: 'renamedSymbol',
      });
      const encoded = Schema.encodeSync(DispatchRename)(req);
      const decoded = Schema.decodeSync(DispatchRename)(encoded);
      expect(decoded.newName).toBe('renamedSymbol');
      expect(decoded.textDocument.uri).toBe('file:///MyClass.cls');
      expect(decoded.workspaceEditCapabilities).toBeUndefined();
    });

    it('should round-trip the client workspaceEdit capabilities (W-23631139)', () => {
      const req = new DispatchRename({
        textDocument: { uri: 'file:///MyClass.cls' },
        position: { line: 0, character: 15 },
        newName: 'Renamed',
        workspaceEditCapabilities: {
          documentChanges: true,
          resourceOperations: ['create', 'rename'],
        },
      });
      const encoded = Schema.encodeSync(DispatchRename)(req);
      const decoded = Schema.decodeSync(DispatchRename)(encoded);
      expect(decoded.workspaceEditCapabilities).toEqual({
        documentChanges: true,
        resourceOperations: ['create', 'rename'],
      });
    });
  });

  describe('DispatchDocumentSymbol', () => {
    it('should encode and decode round-trip', () => {
      const req = new DispatchDocumentSymbol({
        textDocument: { uri: 'file:///MyClass.cls' },
        documentVersion: 7,
      });
      const encoded = Schema.encodeSync(DispatchDocumentSymbol)(req);
      const decoded = Schema.decodeSync(DispatchDocumentSymbol)(encoded);
      expect(decoded.textDocument.uri).toBe('file:///MyClass.cls');
    });
  });

  describe('DispatchSemanticTokens', () => {
    it('should round-trip the current document buffer', () => {
      const req = new DispatchSemanticTokens({
        textDocument: { uri: 'file:///MyClass.cls' },
        content: 'public class MyClass {}',
        documentVersion: 7,
        semanticTokenLegend: {
          tokenTypes: ['class'],
          tokenModifiers: ['declaration'],
        },
      });
      const encoded = Schema.encodeSync(DispatchSemanticTokens)(req);
      const decoded = Schema.decodeSync(DispatchSemanticTokens)(encoded);
      expect(decoded.textDocument.uri).toBe('file:///MyClass.cls');
      expect(decoded.content).toBe('public class MyClass {}');
      expect(decoded.semanticTokenLegend).toEqual({
        tokenTypes: ['class'],
        tokenModifiers: ['declaration'],
      });
    });
  });

  describe('DispatchFoldingRange', () => {
    it('should round-trip the current document buffer', () => {
      const req = new DispatchFoldingRange({
        textDocument: { uri: 'file:///MyClass.cls' },
        content: 'public class MyClass {}',
        documentVersion: 7,
      });
      const encoded = Schema.encodeSync(DispatchFoldingRange)(req);
      const decoded = Schema.decodeSync(DispatchFoldingRange)(encoded);
      expect(decoded.textDocument.uri).toBe('file:///MyClass.cls');
      expect(decoded.content).toBe('public class MyClass {}');
      expect(decoded.documentVersion).toBe(7);
    });
  });

  describe('DispatchCodeLens', () => {
    it('should encode and decode round-trip', () => {
      const req = new DispatchCodeLens({
        textDocument: { uri: 'file:///MyClass.cls' },
      });
      const encoded = Schema.encodeSync(DispatchCodeLens)(req);
      const decoded = Schema.decodeSync(DispatchCodeLens)(encoded);
      expect(decoded.textDocument.uri).toBe('file:///MyClass.cls');
    });
  });

  describe('DispatchCrossFileEnrichment', () => {
    it('should encode and decode round-trip', () => {
      const req = new DispatchCrossFileEnrichment({
        textDocument: { uri: 'file:///MyClass.cls' },
      });
      expect(req._tag).toBe('DispatchCrossFileEnrichment');

      const encoded = Schema.encodeSync(DispatchCrossFileEnrichment)(req);
      const decoded = Schema.decodeSync(DispatchCrossFileEnrichment)(encoded);
      expect(decoded.textDocument.uri).toBe('file:///MyClass.cls');
    });
  });

  describe('DispatchGenericLspRequest', () => {
    it('should encode and decode round-trip', () => {
      const req = new DispatchGenericLspRequest({
        requestType: 'rename',
        params: { textDocument: { uri: 'file:///a.cls' }, newName: 'Foo' },
      });
      expect(req._tag).toBe('DispatchGenericLspRequest');

      const encoded = Schema.encodeSync(DispatchGenericLspRequest)(req);
      const decoded = Schema.decodeSync(DispatchGenericLspRequest)(encoded);
      expect(decoded.requestType).toBe('rename');
    });

    it('should reject invalid request type', () => {
      expect(() =>
        Schema.decodeSync(DispatchGenericLspRequest)({
          _tag: 'DispatchGenericLspRequest',
          requestType: 'bogus' as any,
          params: {},
        }),
      ).toThrow();
    });
  });

  describe('WorkerAssistanceRequest', () => {
    it('should encode and decode round-trip', () => {
      const req = new WorkerAssistanceRequest({
        correlationId: 'abc-123',
        method: 'apex/findMissingArtifact',
        params: { name: 'MyClass' },
        blocking: true,
      });
      expect(req._tag).toBe('WorkerAssistanceRequest');
      expect(req.correlationId).toBe('abc-123');
      expect(req.blocking).toBe(true);

      const encoded = Schema.encodeSync(WorkerAssistanceRequest)(req);
      const decoded = Schema.decodeSync(WorkerAssistanceRequest)(encoded);
      expect(decoded.correlationId).toBe('abc-123');
      expect(decoded.method).toBe('apex/findMissingArtifact');
    });
  });

  describe('workspace file operations (W-23631139)', () => {
    it('round-trips DispatchFilesDeleted', () => {
      const req = new DispatchFilesDeleted({
        uris: ['file:///ws/A.cls', 'file:///ws/dir'],
      });
      const decoded = Schema.decodeSync(DispatchFilesDeleted)(
        Schema.encodeSync(DispatchFilesDeleted)(req),
      );
      expect(decoded._tag).toBe('DispatchFilesDeleted');
      expect(decoded.uris).toEqual(['file:///ws/A.cls', 'file:///ws/dir']);
    });

    it('round-trips DispatchFilesRenamed with {oldUri,newUri} pairs', () => {
      const req = new DispatchFilesRenamed({
        files: [{ oldUri: 'file:///ws/Foo.cls', newUri: 'file:///ws/foo.cls' }],
      });
      const decoded = Schema.decodeSync(DispatchFilesRenamed)(
        Schema.encodeSync(DispatchFilesRenamed)(req),
      );
      expect(decoded.files).toEqual([
        { oldUri: 'file:///ws/Foo.cls', newUri: 'file:///ws/foo.cls' },
      ]);
    });

    it('round-trips DispatchFilesCreated and EvictFiles', () => {
      const created = Schema.decodeSync(DispatchFilesCreated)(
        Schema.encodeSync(DispatchFilesCreated)(
          new DispatchFilesCreated({ uris: ['file:///ws/A.cls'] }),
        ),
      );
      expect(created.uris).toEqual(['file:///ws/A.cls']);
      const evict = Schema.decodeSync(EvictFiles)(
        Schema.encodeSync(EvictFiles)(
          new EvictFiles({ uris: ['file:///ws/A.cls'] }),
        ),
      );
      expect(evict.uris).toEqual(['file:///ws/A.cls']);
    });

    it('routes file operations to the data owner and eviction to the request pool', () => {
      for (const tag of [
        'DispatchFilesDeleted',
        'DispatchFilesRenamed',
        'DispatchFilesCreated',
      ] as const) {
        expect(isAllowedTag('dataOwner', tag)).toBe(true);
        expect(isAllowedTag('lspRequest', tag)).toBe(false);
      }
      expect(isAllowedTag('lspRequest', 'EvictFiles')).toBe(true);
      expect(isAllowedTag('dataOwner', 'EvictFiles')).toBe(false);
    });
  });

  describe('isAllowedTag', () => {
    it('should allow WorkerInit for coordinator-managed roles', () => {
      expect(isAllowedTag('dataOwner', 'WorkerInit')).toBe(true);
      expect(isAllowedTag('lspRequest', 'WorkerInit')).toBe(true);
      expect(isAllowedTag('resourceLoader', 'WorkerInit')).toBe(true);
      expect(isAllowedTag('compiler', 'WorkerInit')).toBe(false);
    });

    it('should allow PingWorker for all roles', () => {
      expect(isAllowedTag('dataOwner', 'PingWorker')).toBe(true);
      expect(isAllowedTag('lspRequest', 'PingWorker')).toBe(true);
      expect(isAllowedTag('resourceLoader', 'PingWorker')).toBe(true);
    });

    it('should allow WorkerRemoteStdlibWarmup on dataOwner, enrichment, and resourceLoader', () => {
      expect(isAllowedTag('dataOwner', 'WorkerRemoteStdlibWarmup')).toBe(true);
      expect(isAllowedTag('lspRequest', 'WorkerRemoteStdlibWarmup')).toBe(true);
      expect(isAllowedTag('resourceLoader', 'WorkerRemoteStdlibWarmup')).toBe(
        true,
      );
    });

    it('should restrict stdlib namespace preloading to dataOwner', () => {
      expect(
        isAllowedTag('dataOwner', 'DataOwnerPreloadStandardNamespaces'),
      ).toBe(true);
      expect(
        isAllowedTag('lspRequest', 'DataOwnerPreloadStandardNamespaces'),
      ).toBe(false);
      expect(
        isAllowedTag('resourceLoader', 'DataOwnerPreloadStandardNamespaces'),
      ).toBe(false);
    });

    it('should restrict QuerySymbolSubset to dataOwner', () => {
      expect(isAllowedTag('dataOwner', 'QuerySymbolSubset')).toBe(true);
      expect(isAllowedTag('lspRequest', 'QuerySymbolSubset')).toBe(false);
      expect(isAllowedTag('resourceLoader', 'QuerySymbolSubset')).toBe(false);
    });

    it('should restrict ResolveDependentUris to dataOwner', () => {
      expect(isAllowedTag('dataOwner', 'ResolveDependentUris')).toBe(true);
      expect(isAllowedTag('lspRequest', 'ResolveDependentUris')).toBe(false);
      expect(isAllowedTag('resourceLoader', 'ResolveDependentUris')).toBe(
        false,
      );
    });

    it('should restrict WorkspaceBatchIngest to dataOwner', () => {
      expect(isAllowedTag('dataOwner', 'WorkspaceBatchIngest')).toBe(true);
      expect(isAllowedTag('lspRequest', 'WorkspaceBatchIngest')).toBe(false);
      expect(isAllowedTag('resourceLoader', 'WorkspaceBatchIngest')).toBe(
        false,
      );
    });

    it('should restrict ResourceLoaderGetSymbolTable to resourceLoader', () => {
      expect(isAllowedTag('dataOwner', 'ResourceLoaderGetSymbolTable')).toBe(
        false,
      );
      expect(isAllowedTag('lspRequest', 'ResourceLoaderGetSymbolTable')).toBe(
        false,
      );
      expect(
        isAllowedTag('resourceLoader', 'ResourceLoaderGetSymbolTable'),
      ).toBe(true);
    });

    it('should restrict ResourceLoaderGetSymbolTables to resourceLoader', () => {
      expect(isAllowedTag('dataOwner', 'ResourceLoaderGetSymbolTables')).toBe(
        false,
      );
      expect(isAllowedTag('lspRequest', 'ResourceLoaderGetSymbolTables')).toBe(
        false,
      );
      expect(
        isAllowedTag('resourceLoader', 'ResourceLoaderGetSymbolTables'),
      ).toBe(true);
    });

    it('should route document mutations to dataOwner only', () => {
      for (const tag of [
        'DispatchDocumentOpen',
        'DispatchDocumentChange',
        'DispatchDocumentSave',
        'DispatchDocumentClose',
      ]) {
        expect(isAllowedTag('dataOwner', tag)).toBe(true);
        expect(isAllowedTag('lspRequest', tag)).toBe(false);
        expect(isAllowedTag('resourceLoader', tag)).toBe(false);
      }
    });

    it('should route query dispatches to lspRequest only', () => {
      for (const tag of [
        'DispatchHover',
        'DispatchDefinition',
        'DispatchReferences',
        'DispatchRename',
        'DispatchDocumentSymbol',
        'DispatchSemanticTokens',
        'DispatchFoldingRange',
        'DispatchCodeLens',
        'DispatchDiagnostic',
        'DispatchCrossFileEnrichment',
        'DispatchGenericLspRequest',
      ]) {
        expect(isAllowedTag('lspRequest', tag)).toBe(true);
        expect(isAllowedTag('dataOwner', tag)).toBe(false);
        expect(isAllowedTag('resourceLoader', tag)).toBe(false);
      }
    });

    it('should route interactive compilation to the data owner only', () => {
      expect(isAllowedTag('dataOwner', 'CompileDocument')).toBe(true);
      expect(isAllowedTag('lspRequest', 'CompileDocument')).toBe(false);
      expect(isAllowedTag('resourceLoader', 'CompileDocument')).toBe(false);
    });

    it('should restrict pure compilation requests to compiler workers', () => {
      for (const tag of ['InitializeCompilationWorker', 'CompileApexFile']) {
        expect(isAllowedTag('compiler', tag)).toBe(true);
        expect(isAllowedTag('dataOwner', tag)).toBe(false);
        expect(isAllowedTag('lspRequest', tag)).toBe(false);
        expect(isAllowedTag('resourceLoader', tag)).toBe(false);
      }
    });

    it('should reject unknown tags', () => {
      expect(isAllowedTag('dataOwner', 'UnknownTag')).toBe(false);
      expect(isAllowedTag('lspRequest', 'UnknownTag')).toBe(false);
      expect(isAllowedTag('resourceLoader', 'UnknownTag')).toBe(false);
      expect(isAllowedTag('compiler', 'UnknownTag')).toBe(false);
    });
  });
});

describe('FindReferenceOccurrences incomplete reporting', () => {
  const success = Schema.Struct(FindReferenceOccurrences.success.fields);
  const base = {
    occurrences: [],
    documentCount: 0,
    scannedTableCount: 0,
    degradedTableCount: 0,
    workspaceLoadActive: false,
  };

  it('accepts a count with a sample and rejects the retired incompleteUris shape', () => {
    const ok = Schema.decodeUnknownSync(success)({
      ...base,
      incompleteCount: 40,
      incompleteSampleUris: ['file:///a.cls'],
    });
    expect(ok.incompleteCount).toBe(40);
    expect(() =>
      Schema.decodeUnknownSync(success)({ ...base, incompleteUris: [] }),
    ).toThrow();
  });

  it('caps the sample at INCOMPLETE_URI_SAMPLE_LIMIT', () => {
    const uris = Array.from({ length: 25 }, (_, i) => `file:///c${i}.cls`);
    expect(sampleIncompleteUris(uris)).toHaveLength(
      INCOMPLETE_URI_SAMPLE_LIMIT,
    );
    expect(sampleIncompleteUris(uris.slice(0, 3))).toEqual(uris.slice(0, 3));
  });
});
