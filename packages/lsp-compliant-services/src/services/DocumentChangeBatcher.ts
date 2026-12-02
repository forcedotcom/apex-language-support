/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import type { TextDocumentChangeEvent } from 'vscode-languageserver';
import type { TextDocument } from 'vscode-languageserver-textdocument';
import {
  captureActiveTraceContext,
  runWithSpan,
  type LoggerInterface,
} from '@salesforce/apex-lsp-shared';

/**
 * Configuration for per-URI debounce behaviour.
 */
export interface DocumentChangeBatchConfig {
  /** Debounce window in milliseconds (default 150) */
  debounceMs: number;
  /** Maximum number of concurrent processor invocations (default 4) */
  maxConcurrentParses: number;
}

export const DEFAULT_CHANGE_BATCH_CONFIG: DocumentChangeBatchConfig = {
  debounceMs: 150,
  maxConcurrentParses: 4,
};

/**
 * Callback invoked when the debounce timer fires for a URI.
 * Receives the latest event that was queued for that URI.
 */
export type ChangeProcessor = (
  event: TextDocumentChangeEvent<TextDocument>,
) => Promise<void>;

type TraceContextRunner = <T>(fn: () => T) => T;

interface PendingChange {
  readonly event: TextDocumentChangeEvent<TextDocument>;
  readonly enqueuedAt: number;
  readonly runInTraceContext: TraceContextRunner;
  readonly resolve: () => void;
}

interface WaitingInvocation {
  readonly uri: string;
  readonly run: () => void;
  readonly cancel: () => void;
}

/**
 * Per-URI debounced batcher for didChange events.
 *
 * Each URI maintains its own timer. When a new change arrives for a URI the
 * timer is reset and only the latest event is kept. When the timer fires the
 * latest event is forwarded to the provided processor callback.
 *
 * A concurrency semaphore limits the number of simultaneous processor calls
 * (e.g., during branch switches or multi-file saves) to avoid saturating the CPU.
 *
 * This prevents excessive parsing during rapid typing while ensuring the
 * latest document content is always processed.
 */
export class DocumentChangeBatcher {
  private readonly config: DocumentChangeBatchConfig;
  private readonly logger: LoggerInterface;
  private readonly processor: ChangeProcessor;

  /** Latest pending event per URI */
  private readonly pending = new Map<string, PendingChange>();

  /** Active timer handles per URI */
  private readonly timers = new Map<
    string,
    ReturnType<typeof globalThis.setTimeout>
  >();

  /** Concurrency semaphore: number of currently running processor calls */
  private running = 0;

  /** Queue of flush callbacks waiting for a semaphore slot */
  private readonly waitQueue: WaitingInvocation[] = [];

  constructor(
    logger: LoggerInterface,
    processor: ChangeProcessor,
    config: Partial<DocumentChangeBatchConfig> = {},
  ) {
    this.logger = logger;
    this.processor = processor;
    this.config = { ...DEFAULT_CHANGE_BATCH_CONFIG, ...config };
  }

  /**
   * Queue a didChange event. Resets the debounce timer for its URI and
   * keeps only the latest event (newest version).
   */
  enqueue(event: TextDocumentChangeEvent<TextDocument>): Promise<void> {
    const uri = event.document.uri;

    // Only keep the latest version for a URI
    const existing = this.pending.get(uri);
    if (existing && existing.event.document.version >= event.document.version) {
      // Stale event – ignore
      return Promise.resolve();
    }

    // The superseded notification will never be processed. Settle its promise
    // so its enclosing LSP span can end instead of remaining open forever.
    existing?.resolve();

    let resolveProcessing!: () => void;
    const processing = new Promise<void>((resolve) => {
      resolveProcessing = resolve;
    });
    this.pending.set(uri, {
      event,
      enqueuedAt: Date.now(),
      runInTraceContext: captureActiveTraceContext(),
      resolve: resolveProcessing,
    });

    // Reset timer for this URI
    const existingTimer = this.timers.get(uri);
    if (existingTimer !== undefined) {
      globalThis.clearTimeout(existingTimer);
    }

    const timer = globalThis.setTimeout(() => {
      this.flush(uri);
    }, this.config.debounceMs);

    this.timers.set(uri, timer);
    return processing;
  }

  /**
   * Flush a single URI immediately (called by timer or externally).
   * Acquires a semaphore slot before invoking the processor; queues
   * the invocation if the concurrency limit has been reached.
   */
  private flush(uri: string): void {
    this.timers.delete(uri);
    const pending = this.pending.get(uri);
    this.pending.delete(uri);

    if (!pending) {
      return;
    }

    const { event, enqueuedAt, runInTraceContext, resolve } = pending;

    this.logger.debug(
      () =>
        `[DocumentChangeBatcher] Flushing change for ${uri} (version: ${event.document.version})`,
    );

    const invoke = (): void => {
      runInTraceContext(() => {
        this.running++;
        // Invoke synchronously, exactly as before tracing was added. Some
        // callers use invocation itself as the "compile admitted" signal;
        // moving it behind runWithSpan's promise boundary changes queue timing.
        const processing = this.processor(event);
        void runWithSpan(
          'lsp.document.change.debounceFlush',
          () => processing,
          {
            'document.uri': uri,
            'document.version': event.document.version,
            'document.debounce_wait_ms': Date.now() - enqueuedAt,
          },
        ).catch(() => {
          // The authoritative processing chain below owns error reporting.
        });
        processing
          .catch((error) => {
            this.logger.error(
              () =>
                `[DocumentChangeBatcher] Error processing change for ${uri}: ${error}`,
            );
          })
          .finally(() => {
            resolve();
            this.running--;
            this.drainWaitQueue();
          });
      });
    };

    if (this.running < this.config.maxConcurrentParses) {
      invoke();
    } else {
      this.waitQueue.push({ uri, run: invoke, cancel: resolve });
    }
  }

  /**
   * Drain the wait queue: invoke the next pending flush if a slot is available.
   */
  private drainWaitQueue(): void {
    while (
      this.waitQueue.length > 0 &&
      this.running < this.config.maxConcurrentParses
    ) {
      const next = this.waitQueue.shift()!;
      next.run();
    }
  }

  /**
   * Flush all pending URIs immediately (useful for shutdown / testing).
   */
  flushAll(): void {
    for (const [uri, timer] of this.timers.entries()) {
      clearTimeout(timer);
      this.timers.delete(uri);
      this.flush(uri);
    }
  }

  /**
   * Discard any not-yet-processed change for `uri` (W-23631139): its debounce
   * timer, the pending event, and a flush still waiting for a concurrency
   * slot. Called on didClose so a change queued before the close cannot be
   * flushed after it and resurrect the closed URI with edited text. The
   * discarded notification's promise settles (its LSP span ends). A change
   * whose processor is already running is not interrupted; the data owner's
   * session-epoch guard rejects it instead.
   * @returns true when something was discarded
   */
  cancel(uri: string): boolean {
    let cancelled = false;
    const timer = this.timers.get(uri);
    if (timer !== undefined) {
      globalThis.clearTimeout(timer);
      this.timers.delete(uri);
    }
    const pending = this.pending.get(uri);
    if (pending) {
      this.pending.delete(uri);
      pending.resolve();
      cancelled = true;
    }
    for (let i = this.waitQueue.length - 1; i >= 0; i--) {
      const waiting = this.waitQueue[i];
      if (waiting.uri === uri) {
        this.waitQueue.splice(i, 1);
        waiting.cancel();
        cancelled = true;
      }
    }
    if (cancelled) {
      this.logger.debug(
        () => `[DocumentChangeBatcher] Cancelled pending change for ${uri}`,
      );
    }
    return cancelled;
  }

  /**
   * {@link cancel} every URI with a not-yet-processed change that satisfies
   * `matches` (e.g. everything under a deleted folder).
   * @returns the URIs that were cancelled
   */
  cancelWhere(matches: (uri: string) => boolean): string[] {
    const uris = new Set<string>([
      ...this.pending.keys(),
      ...this.waitQueue.map((waiting) => waiting.uri),
    ]);
    return [...uris].filter((uri) => matches(uri) && this.cancel(uri));
  }

  /**
   * Cancel all pending timers and discard events (for shutdown).
   */
  dispose(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
    for (const pending of this.pending.values()) {
      pending.resolve();
    }
    this.pending.clear();
    for (const waiting of this.waitQueue) {
      waiting.cancel();
    }
    this.waitQueue.length = 0;
  }

  /**
   * Number of currently running processor calls (for testing/monitoring).
   */
  get concurrentCount(): number {
    return this.running;
  }
}
