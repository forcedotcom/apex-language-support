/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { Effect, Ref, Fiber, Duration } from 'effect';
import type { Connection } from 'vscode-languageserver';

/**
 * A data-owner graph mutation that may change a document's semantic diagnostics.
 * The revision is assigned at the coordinator invalidation boundary after an
 * accepted data-owner graph commit.
 */
export interface SemanticDiagnosticInvalidation {
  /**
   * A document URI, or `apex://workspace-semantic-graph` when the data owner
   * cannot narrow a graph-wide mutation to one dependent document.
   */
  readonly uri: string;
  readonly documentVersion: number;
  readonly graphRevision: number;
  readonly reason:
    | 'symbol-write-back'
    /** The data owner committed its own compile of an observed document. */
    | 'lifecycle-compile'
    | 'deferred-reference-drain'
    | 'artifact-installation'
    | 'validation-configuration-change';
  readonly canAffectDiagnostics: boolean;
}

/**
 * Service that sends a debounced `workspace/diagnostic/refresh` to the client
 * after async enrichment completes, so the client re-pulls diagnostics with
 * fully enriched symbol tables.
 *
 * Guards:
 * - `diagnosticsEnabled`: false when `diagnosticProvider` capability is absent
 *   (production mode, web platform). Set via `setDiagnosticsEnabled()`.
 * - `clientSupportsRefresh`: false when the client did not advertise
 *   `workspace.diagnostics.refreshSupport` in `InitializeParams`. Set via
 *   `setClientSupportsRefresh()`.
 * - `connection`: must be set before any refresh can be sent.
 *
 * Debouncing collapses rapid calls (e.g. batch file-open) into a single refresh
 * after the last enrichment settles.
 */
export class DiagnosticRefreshService {
  private static instance: DiagnosticRefreshService | null = null;

  private connection: Connection | null = null;
  private diagnosticsEnabled = false;
  private clientSupportsRefresh = false;
  private readonly debounceMs: number;

  // Effect-managed timer fiber — initialized synchronously at construction time
  private readonly pendingFiber: Ref.Ref<Fiber.Fiber<unknown, unknown> | null>;
  private readonly openDocuments = new Set<string>();
  private readonly diagnosedDocuments = new Set<string>();
  private readonly pendingInvalidations = new Map<
    string,
    SemanticDiagnosticInvalidation
  >();
  private graphRevision = 0;

  private constructor(debounceMs = 250) {
    this.debounceMs = debounceMs;
    this.pendingFiber = Effect.runSync(
      Ref.make<Fiber.Fiber<unknown, unknown> | null>(null),
    );
  }

  static getInstance(): DiagnosticRefreshService {
    if (!DiagnosticRefreshService.instance) {
      DiagnosticRefreshService.instance = new DiagnosticRefreshService();
    }
    return DiagnosticRefreshService.instance;
  }

  /** Reset singleton — for testing only. */
  static reset(): void {
    DiagnosticRefreshService.instance = null;
  }

  /**
   * Set the LSP connection used to send the refresh request.
   * Must be called before any refresh can fire.
   */
  setConnection(connection: Connection): void {
    this.connection = connection;
  }

  /**
   * Enable or disable the refresh signal based on whether the server has
   * a `diagnosticProvider` capability (i.e. diagnostics are active).
   * Pass `false` for production mode or web platform.
   */
  setDiagnosticsEnabled(enabled: boolean): void {
    this.diagnosticsEnabled = enabled;
  }

  /**
   * Set whether the client advertised `workspace.diagnostics.refreshSupport`
   * in its `InitializeParams`. Per the LSP spec, the server must not send
   * `workspace/diagnostic/refresh` unless the client supports it.
   */
  setClientSupportsRefresh(supported: boolean): void {
    this.clientSupportsRefresh = supported;
  }

  /**
   * Signal that enrichment has completed for a file.
   * Starts (or resets) a debounce timer; when it expires, sends
   * `workspace/diagnostic/refresh` to the client.
   *
   * Is a no-op when any guard condition is unmet.
   */
  signalEnrichmentComplete(): Effect.Effect<void, never, never> {
    return this.requestRefresh();
  }

  /**
   * Signal that workspace files were deleted or renamed (W-23631139). Files
   * that depended on the removed types must re-pull diagnostics (pull model:
   * nothing is published), so this asks the client to refresh. Shares the
   * debounce and guards of {@link signalEnrichmentComplete}.
   */
  signalWorkspaceFilesChanged(): Effect.Effect<void, never, never> {
    return this.requestRefresh();
  }

  /** Record that the client currently has an editor open for this document. */
  markDocumentOpen(uri: string): void {
    this.openDocuments.add(uri);
  }

  /** Remove a closed editor from the set used to gate future mutations. */
  markDocumentClosed(uri: string): void {
    this.openDocuments.delete(uri);
  }

  /**
   * Record that the client has requested pull diagnostics for this document.
   * A document remains eligible after close because its diagnostic result can
   * remain visible until the client receives a refresh and re-pulls it.
   */
  markDiagnosticRequested(uri: string): void {
    this.diagnosedDocuments.add(uri);
  }

  /**
   * Central mutation boundary for semantic diagnostic invalidation. The LSP
   * refresh itself is workspace-scoped, but retaining per-URI events lets us
   * suppress mutations that cannot affect an open or diagnosed document.
   */
  invalidateSemanticDiagnostics(
    event: Omit<SemanticDiagnosticInvalidation, 'graphRevision'>,
  ): Effect.Effect<void, never, never> {
    if (!this.isRefreshAvailable()) {
      return Effect.logDebug(
        `DiagnosticRefreshService: ignoring semantic mutation while refresh is unavailable for ${event.uri}`,
      );
    }

    const hasObservedDocument =
      this.openDocuments.size > 0 || this.diagnosedDocuments.size > 0;
    const isWorkspaceMutation = event.uri === 'apex://workspace-semantic-graph';
    const isObserved = isWorkspaceMutation
      ? hasObservedDocument
      : this.openDocuments.has(event.uri) ||
        this.diagnosedDocuments.has(event.uri);
    if (!event.canAffectDiagnostics || !isObserved) {
      return Effect.logDebug(
        `DiagnosticRefreshService: ignoring unobserved semantic mutation for ${event.uri}`,
      );
    }

    this.pendingInvalidations.set(event.uri, {
      ...event,
      graphRevision: ++this.graphRevision,
    });
    return this.requestRefresh();
  }

  /** Test-only visibility into mutations waiting for the debounced refresh. */
  getPendingInvalidations(): readonly SemanticDiagnosticInvalidation[] {
    return [...this.pendingInvalidations.values()];
  }

  private isRefreshAvailable(): boolean {
    return (
      this.connection !== null &&
      this.diagnosticsEnabled &&
      this.clientSupportsRefresh
    );
  }

  private requestRefresh(): Effect.Effect<void, never, never> {
    const self = this;
    return Effect.gen(function* () {
      if (!self.isRefreshAvailable()) {
        yield* Effect.logDebug(
          'DiagnosticRefreshService: skipping refresh ' +
            `(connected=${!!self.connection}, ` +
            `diagnosticsEnabled=${self.diagnosticsEnabled}, ` +
            `clientSupportsRefresh=${self.clientSupportsRefresh})`,
        );
        return;
      }

      // Cancel any existing debounce timer before starting a new one
      const existing = yield* Ref.get(self.pendingFiber);
      if (existing) {
        yield* Fiber.interrupt(existing).pipe(Effect.asVoid);
      }

      // Fork debounce timer as a daemon so it outlives the current fiber scope
      const timerEffect = Effect.sleep(Duration.millis(self.debounceMs)).pipe(
        Effect.andThen(
          Effect.tryPromise({
            try: () =>
              Promise.resolve(self.connection?.languages.diagnostics.refresh()),
            catch: () => undefined,
          }).pipe(Effect.catch(() => Effect.void)),
        ),
        // Clear the ref once the timer fires.
        Effect.andThen(
          Effect.sync(() => {
            self.pendingInvalidations.clear();
          }),
        ),
        Effect.andThen(Ref.set(self.pendingFiber, null)),
      );

      const fiber = yield* Effect.forkDetach(timerEffect);
      yield* Ref.set(self.pendingFiber, fiber);

      yield* Effect.logDebug(
        `DiagnosticRefreshService: debounce timer started (${self.debounceMs}ms)`,
      );
    });
  }
}

/**
 * Convenience accessor for the module-level singleton.
 */
export function getDiagnosticRefreshService(): DiagnosticRefreshService {
  return DiagnosticRefreshService.getInstance();
}
