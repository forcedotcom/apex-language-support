/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';

const lint = (file) =>
  JSON.parse(
    execFileSync(
      process.execPath,
      ['node_modules/eslint/bin/eslint.js', file, '--format', 'json'],
      { encoding: 'utf8' },
    ),
  )[0].messages;

test('discovers opaque schemas reachable from compiler worker RPC contracts', () => {
  const messages = lint(
    'packages/apex-ls/src/compiler/CompilationWorkerRpc.ts',
  );

  assert.deepEqual(
    messages
      .filter(({ ruleId }) => ruleId === 'local/worker-rpc-wire-contract')
      .map(({ messageId }) => messageId),
    ['opaqueSchema'],
  );
  assert.match(
    messages[0].message,
    /CompileApexFileRpc success reaches Schema.Any/,
  );
});

test('discovers unknown fields reachable from general worker RPC contracts', () => {
  const messages = lint('packages/apex-ls/src/workerRpcContract.ts');

  assert(
    messages.some(
      ({ ruleId, message }) =>
        ruleId === 'local/worker-rpc-wire-contract' &&
        message.includes(
          'DispatchGenericLspRequestRpc payload reaches Schema.Unknown',
        ),
    ),
  );
});
