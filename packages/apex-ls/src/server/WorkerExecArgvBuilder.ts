/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import { getHeapStatistics } from 'node:v8';

export interface WorkerExecArgvOptions {
  readonly role: string;
  readonly parentExecArgv?: readonly string[];
}

const PASSTHROUGH_FLAGS = new Set([
  '--cpu-prof',
  '--heap-prof',
  '--enable-source-maps',
  '--nolazy',
]);

function isPassthroughFlag(flag: string): boolean {
  return PASSTHROUGH_FLAGS.has(flag);
}

const REQUEST_WORKER_MIN_HEAP_MB = 512;
const REQUEST_WORKER_MAX_HEAP_MB = 4096;
const COMPILER_WORKER_MIN_HEAP_MB = 256;
const COMPILER_WORKER_MAX_HEAP_MB = 1024;
const BYTES_PER_MEGABYTE = 1024 * 1024;

const v8DefaultHeapLimitMb = (): number =>
  Math.floor(getHeapStatistics().heap_size_limit / BYTES_PER_MEGABYTE);

function boundedFraction(
  totalMb: number,
  divisor: number,
  minMb: number,
  maxMb: number,
): number {
  return Math.min(maxMb, Math.max(minMb, Math.floor(totalMb / divisor)));
}

/** Computes a bounded, role-specific old-space limit from the server limit. */
function heapLimitForRole(
  role: string,
  serverHeapMb: number,
): number | undefined {
  switch (role) {
    case 'dataOwner':
      return serverHeapMb;
    case 'lspRequest':
      // Full-detail enrichment can materialize a substantial subset of the
      // graph. Do not reduce a request worker below V8's pre-existing default
      // heap merely because the server's configured budget is smaller.
      return Math.max(
        v8DefaultHeapLimitMb(),
        boundedFraction(
          serverHeapMb,
          8,
          REQUEST_WORKER_MIN_HEAP_MB,
          REQUEST_WORKER_MAX_HEAP_MB,
        ),
      );
    case 'compiler':
      // Compilation is one-file-at-a-time work. Its pool is owned by the data
      // owner, so constrain every child explicitly rather than inheriting the
      // data owner's much larger resource limit.
      return boundedFraction(
        serverHeapMb,
        32,
        COMPILER_WORKER_MIN_HEAP_MB,
        COMPILER_WORKER_MAX_HEAP_MB,
      );
    default:
      return undefined;
  }
}

/**
 * Collects role-specific profile output directories that need to be
 * created before the worker starts. The caller is responsible for
 * creating them (the builder is pure — no fs side effects).
 *
 * `maxOldGenerationSizeMb`, when present, must be passed to the Worker
 * constructor via `resourceLimits` — NOT as a `--max-old-space-size` execArgv
 * flag, which `worker_threads` rejects as an "invalid execArgv flag". Compiler
 * workers are children of the data owner, which propagates their derived value.
 */
export interface BuildResult {
  readonly execArgv: string[];
  readonly profileDirs: string[];
  readonly maxOldGenerationSizeMb?: number;
}

export function buildWorkerExecArgv(opts: WorkerExecArgvOptions): BuildResult {
  const parentArgv = opts.parentExecArgv ?? process.execArgv;
  const execArgv: string[] = [];
  const profileDirs: string[] = [];
  let maxOldGenerationSizeMb: number | undefined;

  for (const arg of parentArgv) {
    if (isPassthroughFlag(arg)) {
      execArgv.push(arg);
      continue;
    }

    if (arg.startsWith('--cpu-prof-dir=')) {
      const baseDir = arg.slice('--cpu-prof-dir='.length);
      const roleDir = `${baseDir}/${opts.role}`;
      profileDirs.push(roleDir);
      execArgv.push(`--cpu-prof-dir=${roleDir}`);
      continue;
    }

    if (arg.startsWith('--heap-prof-dir=')) {
      const baseDir = arg.slice('--heap-prof-dir='.length);
      const roleDir = `${baseDir}/${opts.role}`;
      profileDirs.push(roleDir);
      execArgv.push(`--heap-prof-dir=${roleDir}`);
      continue;
    }

    if (arg.startsWith('--inspect=') || arg.startsWith('--inspect-brk=')) {
      execArgv.push('--inspect=0');
      continue;
    }

    if (arg.startsWith('--max-old-space-size=')) {
      // `--max-old-space-size` is rejected by the Worker constructor as an
      // invalid execArgv flag, so it must NOT be forwarded. Translate it into
      // a resourceLimits value. The data owner receives the full budget;
      // request and compilation workers receive bounded fractions so a large
      // document cannot OOM at Electron's default limit without allowing all
      // concurrent workers to consume the full workspace budget.
      const mb = Number(arg.slice('--max-old-space-size='.length));
      if (Number.isFinite(mb) && mb > 0) {
        maxOldGenerationSizeMb = heapLimitForRole(opts.role, mb);
      }
      continue;
    }
  }

  return { execArgv, profileDirs, maxOldGenerationSizeMb };
}
