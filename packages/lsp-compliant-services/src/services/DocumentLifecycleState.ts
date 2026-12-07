/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import {
  MUTABLE_DOCUMENT_SCHEMES,
  READONLY_SYNTHETIC_SCHEMES,
} from '@salesforce/apex-lsp-shared';

/**
 * Per-process bookkeeping for the editor-session lifecycle of documents
 * (W-23631139). One instance lives in each process that owns document state:
 * the coordinator (stamps epochs at notification receipt) and the data owner
 * (rejects mutations whose epoch predates a close it has already applied).
 *
 * ## Session epochs
 *
 * The LSP guarantees `didChange`/`didSave` only arrive between a `didOpen` and
 * its `didClose`, but the server does not process them in arrival order:
 * changes are debounced (DocumentChangeBatcher) and the priority queue runs
 * `documentClose` (Immediate) ahead of `documentOpen` (High) ahead of
 * `documentChange`/`documentSave` (Normal). A change queued before a close can
 * therefore be applied AFTER it — resurrecting a closed (or moved/deleted)
 * URI with edited text — and, after a reopen, even after the new session's
 * open.
 *
 * Each close bumps a per-URI epoch. The coordinator stamps every
 * open/change/save notification with the epoch current at RECEIPT time
 * (`sessionEpoch`), and every close with the epoch it starts. The data owner
 * records the highest close epoch it has applied; a mutation stamped with an
 * older epoch belongs to an editor session that has already ended and is
 * dropped. Epochs are monotonic and never reset, so the guard survives any
 * reordering. Unstamped mutations (older callers, tests) are never rejected.
 *
 * ## Workspace origin
 *
 * Tracks URIs whose stored content came from workspace ingestion so a close
 * can tell a workspace file (keep its stored text — rename / find-references
 * scan stored documents) from an in-memory-only buffer (drop it). See
 * {@link shouldRetainStoredDocumentOnClose}.
 *
 * ## Tombstones
 *
 * Deleted (or renamed-away) file and folder targets, so a late workspace-batch
 * ingest or a debounced/in-flight change cannot resurrect them. Re-admitted by
 * a create, the new side of a rename, or a didOpen/didSave. Admitting a URI
 * inside a still-deleted folder exempts only that URI (and anything under it):
 * the folder's tombstone stays, so its deleted siblings stay blocked. Known
 * gap: an open or save received BEFORE the delete but applied after it
 * re-admits the URI (the queue can reorder them); the client's next file event
 * corrects it.
 *
 * ## Open editor sessions
 *
 * URIs with an applied didOpen whose close has not been applied yet. While a
 * URI is open its editor buffer is authoritative, so a workspace ingest of the
 * on-disk text (initial load, or the client's one-file push after a rename /
 * create / close) must not replace it — see {@link shouldSkipWorkspaceIngest}.
 */
export class DocumentLifecycleState {
  private static instance: DocumentLifecycleState | undefined;

  /** Highest close epoch observed per URI (absent ⇒ 0, never closed). */
  private readonly closeEpochs = new Map<string, number>();

  /** URIs whose stored content came from workspace ingestion. */
  private readonly workspaceDocuments = new Set<string>();

  /** Deleted targets, each acting as an exact-URI and folder-prefix match. */
  private readonly tombstones = new Set<string>();

  /**
   * URIs re-admitted INSIDE a tombstoned folder. Each exempts itself and
   * everything under it from the enclosing tombstone, never its siblings.
   */
  private readonly admittedUnderTombstone = new Set<string>();

  /** URIs whose editor session is open (didOpen applied, no close since). */
  private readonly openDocuments = new Set<string>();

  static getInstance(): DocumentLifecycleState {
    if (!DocumentLifecycleState.instance) {
      DocumentLifecycleState.instance = new DocumentLifecycleState();
    }
    return DocumentLifecycleState.instance;
  }

  /** Test hook: drop all lifecycle state. */
  static resetInstance(): void {
    DocumentLifecycleState.instance = undefined;
  }

  /** Epoch of the editor session currently live for `uri`. */
  currentSessionEpoch(uri: string): number {
    return this.closeEpochs.get(uri) ?? 0;
  }

  /**
   * Record a close. Without `epoch` (coordinator side) the URI's epoch is
   * bumped and the new value returned so it can travel with the close. With
   * `epoch` (data-owner side, applying a stamped close) the recorded epoch
   * only ever moves forward, so a reordered older close cannot rewind it.
   */
  markClosed(uri: string, epoch?: number): number {
    this.openDocuments.delete(uri);
    const current = this.currentSessionEpoch(uri);
    const next = epoch ?? current + 1;
    if (next > current) {
      this.closeEpochs.set(uri, next);
    }
    return Math.max(next, current);
  }

  /**
   * True when a mutation stamped with `epoch` belongs to an editor session
   * that has already been closed. Unstamped mutations are never stale.
   */
  isStaleSessionEpoch(uri: string, epoch: number | undefined): boolean {
    return epoch !== undefined && epoch < this.currentSessionEpoch(uri);
  }

  /** Record an applied didOpen: the editor buffer is now authoritative. */
  markOpened(uri: string): void {
    this.openDocuments.add(uri);
  }

  isOpen(uri: string): boolean {
    return this.openDocuments.has(uri);
  }

  /**
   * True when a workspace ingest of `uri`'s on-disk text must NOT replace the
   * stored content (W-23631139): the URI is open here and the ingest was not
   * stamped by a coordinator that had already seen a later close
   * (`ingestEpoch` greater than this process's epoch means the client closed
   * the editor before pushing, and that close is still in flight).
   */
  shouldSkipWorkspaceIngest(uri: string, ingestEpoch?: number): boolean {
    if (!this.openDocuments.has(uri)) {
      return false;
    }
    return !(
      ingestEpoch !== undefined && ingestEpoch > this.currentSessionEpoch(uri)
    );
  }

  markWorkspaceDocument(uri: string): void {
    this.workspaceDocuments.add(uri);
  }

  forgetWorkspaceDocument(uri: string): void {
    this.workspaceDocuments.delete(uri);
  }

  isWorkspaceDocument(uri: string): boolean {
    return this.workspaceDocuments.has(uri);
  }

  /**
   * Tombstone a deleted file or folder target (W-23631139). A tombstoned
   * target blocks the URI itself and everything nested under it (see
   * {@link uriIsWithin}) from re-entering through a late workspace-batch
   * ingest or a debounced/in-flight change.
   */
  markDeleted(uri: string): void {
    this.tombstones.add(uri);
    this.workspaceDocuments.delete(uri);
    // A fresh delete supersedes any earlier re-admission at or under it.
    for (const admitted of [...this.admittedUnderTombstone]) {
      if (uriIsWithin(admitted, uri)) {
        this.admittedUnderTombstone.delete(admitted);
      }
    }
  }

  /** True when `uri` (or a folder containing it) was deleted and not re-admitted. */
  isDeleted(uri: string): boolean {
    for (const target of this.tombstones) {
      if (uriIsWithin(uri, target) && !this.isExemptFrom(uri, target)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Re-admit a URI after a positive "it exists again" signal (create, the new
   * side of a rename, didOpen/didSave). Clears tombstones at or under `uri` (a
   * re-created file or folder). A tombstoned folder that CONTAINS `uri` is kept
   * and `uri` is exempted from it instead: one child existing again says
   * nothing about its deleted siblings.
   * @returns true when a tombstone was cleared or an exemption recorded
   */
  admit(uri: string): boolean {
    let changed = false;
    for (const target of [...this.tombstones]) {
      if (uriIsWithin(target, uri)) {
        this.tombstones.delete(target);
        changed = true;
      } else if (uriIsWithin(uri, target) && !this.isExemptFrom(uri, target)) {
        this.admittedUnderTombstone.add(uri);
        changed = true;
      }
    }
    // Exemptions nested under `uri` are now redundant.
    for (const admitted of [...this.admittedUnderTombstone]) {
      if (admitted !== uri && uriIsWithin(admitted, uri)) {
        this.admittedUnderTombstone.delete(admitted);
      }
    }
    return changed;
  }

  /** True when an admitted URI at or above `uri` sits inside tombstone `target`. */
  private isExemptFrom(uri: string, target: string): boolean {
    for (const admitted of this.admittedUnderTombstone) {
      if (uriIsWithin(uri, admitted) && uriIsWithin(admitted, target)) {
        return true;
      }
    }
    return false;
  }
}

/**
 * True when `candidate` is `target` itself or nested under it as a folder
 * (`<target>/...`). Pure URI string mechanics — used to expand folder deletes
 * to the stored URIs beneath them.
 */
export function uriIsWithin(candidate: string, target: string): boolean {
  if (!target) {
    return false;
  }
  if (candidate === target) {
    return true;
  }
  const folder = target.endsWith('/') ? target : `${target}/`;
  return candidate.startsWith(folder);
}

/**
 * True for URIs a workspace file operation (delete / rename / create) may act
 * on. Synthetic read-only sources (`apexlib`, `apex-sobject`) and org-catalog
 * artifacts (`sf-org-metadata`) are server- or org-owned, never workspace
 * files, so file operations on them are ignored.
 */
export function isWorkspaceFileOperationUri(uri: string): boolean {
  const scheme = uriScheme(uri);
  if (!scheme) {
    return false;
  }
  // Resolve lazily (see shouldRetainStoredDocumentOnClose).
  return (
    !READONLY_SYNTHETIC_SCHEMES.includes(scheme) &&
    scheme !== ORG_CATALOG_SCHEME
  );
}

const ORG_CATALOG_SCHEME = 'sf-org-metadata';

/** URI scheme (the text before the first `:`), lower-cased. */
export function uriScheme(uri: string): string {
  const colon = uri.indexOf(':');
  return colon > 0 ? uri.slice(0, colon).toLowerCase() : '';
}

/**
 * Close semantics (W-23631139): a `didClose` means the editor BUFFER is gone,
 * not the file. The authoritative content of a workspace file is then its
 * on-disk text. The client re-pushes that text on close (separate one-file
 * `WorkspaceBatchIngest`, delivered by client middleware in a follow-up); until
 * it arrives the server keeps the LAST KNOWN stored text. That is the on-disk
 * text unless the user discarded unsaved edits — a bounded staleness that the
 * re-push corrects — whereas deleting it (the old behaviour) silently dropped
 * the file out of every stored-document scan (rename, find-references) while
 * its graph symbols survived, so a rename could edit the declaration and leave
 * the closed consumer referencing the old name.
 *
 * Retained: documents that came from workspace ingestion, and documents on a
 * real, user-editable workspace filesystem scheme (`file`, web variants) —
 * those exist on disk even when they were opened before / without ingestion.
 *
 * Dropped: synthetic read-only sources (`apexlib`, `apex-sobject`, re-fetched
 * on demand) and anything else not workspace-backed (e.g. `untitled:` buffers),
 * whose only copy was the editor buffer.
 */
export function shouldRetainStoredDocumentOnClose(
  uri: string,
  state: DocumentLifecycleState = DocumentLifecycleState.getInstance(),
): boolean {
  // Resolve the scheme lists lazily: tests that mock apex-lsp-shared must not
  // break on a module-load-time read of these exports.
  const scheme = uriScheme(uri);
  if (READONLY_SYNTHETIC_SCHEMES.includes(scheme)) {
    return false;
  }
  if (state.isWorkspaceDocument(uri)) {
    return true;
  }
  return MUTABLE_DOCUMENT_SCHEMES.includes(scheme);
}

/**
 * Stamp a document lifecycle notification with the session epoch current at
 * receipt time. The returned object is a shallow copy so the caller's event is
 * not mutated.
 */
export function withDocumentSessionEpoch<
  T extends { document: { uri: string } },
>(
  event: T,
  state: DocumentLifecycleState = DocumentLifecycleState.getInstance(),
): T & { sessionEpoch: number } {
  return {
    ...event,
    sessionEpoch: state.currentSessionEpoch(event.document.uri),
  };
}
