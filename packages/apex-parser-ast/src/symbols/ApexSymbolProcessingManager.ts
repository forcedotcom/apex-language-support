/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { getLogger, Priority } from '@salesforce/apex-lsp-shared';
import { SymbolTable } from '../types/symbol';
import { ApexSymbolManager } from './ApexSymbolManager';
import type { ResourceLoaderServiceShape } from './services/ResourceLoaderService';
import {
  ApexSymbolIndexingIntegration,
  SymbolProcessingOptions,
  TaskStatus,
  QueueStats,
} from './ApexSymbolIndexingService';
import { SchedulerInitializationService } from '../scheduler/SchedulerInitializationService';

/**
 * Singleton manager for coordinating Apex symbol processing
 * across LSP services. Provides a centralized interface for queuing
 * symbol processing tasks with appropriate prioritization.
 */
export class ApexSymbolProcessingManager {
  private static instance: ApexSymbolProcessingManager | null = null;
  private readonly logger = getLogger();
  private readonly symbolManager: ApexSymbolManager;
  private readonly symbolIndexingService: ApexSymbolIndexingIntegration;
  private isInitialized = false;

  private constructor(stdlibProvider?: ResourceLoaderServiceShape) {
    this.symbolManager = new ApexSymbolManager(stdlibProvider);
    this.symbolIndexingService = new ApexSymbolIndexingIntegration(
      this.symbolManager,
    );
    this.logger.debug(() => 'ApexSymbolProcessingManager initialized');
  }

  /**
   * Get the singleton instance.
   * @param stdlibProvider Optional stdlib provider — only used on the first call
   *   when the singleton is created. Enrichment workers pass
   *   ResourceLoaderRemoteLive's shape; data-owner workers pass ResourceLoaderLive's
   *   shape; tests that don't need stdlib omit it (defaults to no-op).
   */
  static getInstance(
    stdlibProvider?: ResourceLoaderServiceShape,
  ): ApexSymbolProcessingManager {
    if (!this.instance) {
      this.instance = new ApexSymbolProcessingManager(stdlibProvider);
    }
    return this.instance;
  }

  /**
   * Initialize the symbol processing system
   */
  async initialize(): Promise<void> {
    if (this.isInitialized) {
      this.logger.warn(() => 'ApexSymbolProcessingManager already initialized');
      return;
    }

    // Ensure scheduler is initialized (shared across packages)
    const schedulerService = SchedulerInitializationService.getInstance();
    await schedulerService.ensureInitialized();

    this.isInitialized = true;
    this.logger.debug(
      () => 'ApexSymbolProcessingManager initialization complete',
    );
  }

  /**
   * Get the symbol manager instance
   */
  getSymbolManager(): ApexSymbolManager {
    return this.symbolManager;
  }

  /**
   * Store per-file comment associations via the underlying symbol manager.
   */
  setCommentAssociations(
    fileUri: string,
    associations: import('../parser/listeners/ApexCommentCollectorListener').CommentAssociation[],
  ): void {
    this.symbolManager.setCommentAssociations(fileUri, associations);
  }

  /**
   * Queue a symbol table for background processing
   * @param symbolTable The symbol table to process
   * @param fileUri The file path associated with the symbol table
   * @param options Processing options
   * @param documentVersion Optional document version for deduplication
   * @returns Task ID for tracking
   */
  async processSymbolTable(
    symbolTable: SymbolTable,
    fileUri: string,
    options: SymbolProcessingOptions = {},
    documentVersion?: number,
  ): Promise<string> {
    if (!this.isInitialized) {
      this.logger.warn(
        () =>
          'ApexSymbolProcessingManager not initialized, processing synchronously',
      );
      // Fallback to synchronous processing
      await this.symbolManager.addSymbolTableAsync(
        symbolTable,
        fileUri,
        documentVersion,
      );
      return 'sync_fallback';
    }

    const taskId = this.symbolIndexingService.processSymbolTable(
      symbolTable,
      fileUri,
      options,
      documentVersion,
    );
    this.logger.debug(
      () => `Symbol processing queued: ${taskId} for ${fileUri}`,
    );
    return taskId;
  }

  /**
   * Schedule persistence of comment associations for a file.
   */
  scheduleCommentAssociations(
    fileUri: string,
    associations: import('../parser/listeners/ApexCommentCollectorListener').CommentAssociation[],
  ): string {
    // Delegate to the indexing service for background persistence
    // @ts-ignore - access integration
    return this.symbolIndexingService.scheduleCommentAssociations(
      fileUri,
      associations,
      Priority.Normal,
    );
  }

  /**
   * Get the status of a processing task
   * @param taskId The task ID to check
   * @returns Task status
   */
  getTaskStatus(taskId: string): TaskStatus {
    if (taskId === 'sync_fallback' || taskId === 'deduplicated') {
      return 'COMPLETED';
    }
    return this.symbolIndexingService.getTaskStatus(taskId);
  }

  /**
   * Get task information by task ID
   * @param taskId The task ID
   * @returns Task information or null if not found
   */
  getTaskInfo(
    taskId: string,
  ): { fileUri: string; documentVersion?: number } | null {
    if (taskId === 'sync_fallback' || taskId === 'deduplicated') {
      return null;
    }
    return this.symbolIndexingService.getTaskInfo(taskId);
  }

  /**
   * Get queue statistics
   * @returns Current queue statistics
   */
  getQueueStats(): QueueStats {
    return this.symbolIndexingService.getQueueStats();
  }

  /**
   * Check if symbol processing is available
   * @returns True if symbol processing is initialized and ready
   */
  isSymbolProcessingAvailable(): boolean {
    return this.isInitialized;
  }

  /**
   * Shutdown the symbol processing system
   */
  shutdown(): void {
    if (this.symbolIndexingService) {
      this.symbolIndexingService.shutdown();
    }
    this.isInitialized = false;
    this.logger.debug(() => 'ApexSymbolProcessingManager shutdown complete');
  }

  /**
   * Reset the singleton instance (useful for testing)
   */
  static reset(): void {
    if (this.instance) {
      this.instance.shutdown();
      this.instance = null;
    }
  }
}
