/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import type { DocumentSemanticStateParams } from '@salesforce/apex-lsp-shared';
import type { DiagnosticState } from '@salesforce/apex-lsp-compliant-services';

/** Maps parser-owned diagnostic completeness to the client-visible lifecycle. */
export const documentSemanticLifecycleStage = (
  diagnosticState: DiagnosticState | undefined,
): DocumentSemanticStateParams['lifecycleStage'] =>
  diagnosticState?.completeness === 'complete'
    ? 'semantically-current'
    : diagnosticState?.completeness === 'blocked'
      ? 'blocked'
      : diagnosticState?.completeness === 'parser'
        ? 'parser-current'
        : 'semantic-pending';
