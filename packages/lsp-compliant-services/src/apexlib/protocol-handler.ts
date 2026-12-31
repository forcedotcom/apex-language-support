/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import {
  TextDocumentContentProvider,
  LanguageServerClient,
  ApexLibConfig,
} from './types';
import { getLogger } from '@salesforce/apex-lsp-shared';

/**
 * Handles protocol operations for ApexLib
 */
export class ApexLibProtocolHandler implements TextDocumentContentProvider {
  private logger = getLogger();

  constructor(
    private client: LanguageServerClient,
    private config: ApexLibConfig,
  ) {}

  /**
   * Provides the content of a text document
   * @param uri The URI of the document
   * @returns A promise that resolves to the document content
   */
  async provideTextDocumentContent(uri: string): Promise<string> {
    try {
      this.logger.debug(() => `Resolving content for URI: ${uri}`);

      // Resolve standard-library artifacts through the language server so the
      // virtual document and its symbols come from the same resource loader.
      const result = await this.client.sendRequest<{ content: string }>(
        `${this.config.customScheme}/resolve`,
        { uri },
      );

      // Notify the language server about the opened document
      this.notifyDocumentOpened(uri, result.content);

      return result.content;
    } catch (error) {
      this.logger.error(
        () =>
          `Failed to resolve ${this.config.customScheme} URI: ${uri} Error: ${error}`,
      );
      throw error;
    }
  }

  /**
   * Notifies the language server that a document has been opened
   * @param uri The URI of the document
   * @param content The content of the document
   */
  private notifyDocumentOpened(uri: string, content: string): void {
    this.client.sendNotification('textDocument/didOpen', {
      textDocument: {
        uri,
        languageId: this.config.languageId,
        version: 1,
        text: content,
      },
    });
  }
}

/**
 * Creates a new ApexLibProtocolHandler instance
 * @param client The language server client to use
 * @param config The configuration to use
 * @returns A new ApexLibProtocolHandler instance
 */
export function createProtocolHandler(
  client: LanguageServerClient,
  config: ApexLibConfig,
): ApexLibProtocolHandler {
  return new ApexLibProtocolHandler(client, config);
}
