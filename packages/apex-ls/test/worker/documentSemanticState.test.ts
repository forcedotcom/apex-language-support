/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { documentSemanticLifecycleStage } from '../../src/worker/documentSemanticState';

describe('documentSemanticLifecycleStage', () => {
  it.each([
    ['complete', 'semantically-current'],
    ['blocked', 'blocked'],
    ['parser', 'parser-current'],
    ['partial', 'semantic-pending'],
    [undefined, 'semantic-pending'],
  ] as const)(
    'maps %s diagnostic completeness to %s',
    (completeness, expected) => {
      const diagnosticState =
        completeness === undefined
          ? undefined
          : {
              sourceVersion: 1,
              parserDiagnosticRevision: 1,
              completeness,
            };

      expect(documentSemanticLifecycleStage(diagnosticState)).toBe(expected);
    },
  );
});
