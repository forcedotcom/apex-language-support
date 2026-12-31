/*
 * Copyright (c) 2025, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

import type { BuildOptions } from 'esbuild';
import {
  configureWebWorkerPolyfills,
  forceAntlr4CjsPlugin,
  nodeBaseConfig,
  runBuilds,
  shouldMinifyEsbuild,
  stubApexParserCheckPlugin,
} from '@salesforce/esbuild-presets';

/**
 * External dependencies for Node.js server build.
 *
 * IMPORTANT: vscode-languageserver/node and vscode-jsonrpc/node should NOT be
 * external because the server.node.js is spawned as a separate Node.js process
 * by VS Code and won't have access to node_modules in the packaged VSIX.
 * These must be bundled into server.node.js for the extension to work.
 *
 * Similarly, all @salesforce/apex-lsp-* workspace packages must be bundled
 * since the VSIX doesn't include node_modules.
 *
 * Node built-ins (crypto, fs, path) are resolved from Node.js itself.
 *
 * OTEL packages are bundled (they're Node-compatible) because the VSIX
 * doesn't include node_modules — external OTEL would fail at runtime.
 */
const NODE_SERVER_EXTERNAL = [
  // Node.js built-ins - always available in Node runtime
  'crypto',
  'fs',
  'path',
  'os',
  'url',
  'stream',
  'util',
  'events',
  'assert',
  'async_hooks', // Used by @opentelemetry/context-async-hooks
  'node:util', // Used by vscode-languageserver/node internally
  'node:fs',
  'node:path',
  'node:os',
  'node:stream',
  'node:events',
  'node:worker_threads', // Used by CompilationThreadPool
  'node:v8',
  // node-dir uses fs/path internally, safe to bundle
  // Anything else used at runtime needs to be bundled or use Node built-ins
];

/**
 * External dependencies for Web Worker build.
 * In a browser worker context, there's no require() function, so most
 * dependencies must be bundled. Only keep truly external deps here.
 *
 * Note: Internal Salesforce packages (@salesforce/apex-lsp-*) are NOT external -
 * they get bundled into the worker. Only deps that are loaded separately
 * (like the ANTLR parser which is too large) should be external.
 */
const WORKER_EXTERNAL: string[] = [
  // Node-only deps used by WorkerCoordinator — dead code in browser, but
  // esbuild follows the dynamic import so we must mark them external.
  'node:worker_threads',
  'node:os',
  'node:v8',
  '@effect/platform-node/NodeWorker',
  // NOTE: @effect/platform/WorkerError must NOT be external — it is a
  // dependency of @effect/platform-browser/BrowserWorker which runs in browser.

  // Coordinator tracing (Node.js only) - dynamically imported, needs to be external
  './coordinatorTracing',
  // Worker and coordinator tracing OTEL packages (Node.js only) - these use Node.js
  // built-ins like async_hooks and should never be bundled into browser builds.
  // They're imported by apex-lsp-shared which gets bundled, so mark them external
  // even for browser builds (dead code elimination will remove their usage).
  '@opentelemetry/sdk-trace-node',
  '@opentelemetry/exporter-trace-otlp-http',
  '@opentelemetry/resources',
  '@opentelemetry/sdk-trace-base',
  '@opentelemetry/context-async-hooks',
  '@opentelemetry/core',
  '@opentelemetry/sdk-node',
  '@effect/opentelemetry',
  'async_hooks',
];

const builds: BuildOptions[] = [
  // Node.js server build - used by desktop VSCode extension
  // This bundle is spawned as a separate Node.js process by VS Code
  {
    ...nodeBaseConfig,
    entryPoints: { 'server.node': 'src/server.node.ts' },
    outdir: 'dist',
    format: 'cjs',
    sourcemap: true,
    external: NODE_SERVER_EXTERNAL,
    keepNames: true,
    // Redirect browser imports to node versions for Node.js builds
    // This is needed because LCSAdapter imports from vscode-languageserver/browser
    // Also ensure all vscode-languageserver-protocol paths resolve to the node version
    alias: {
      'vscode-languageserver/browser': 'vscode-languageserver/node',
      'vscode-jsonrpc/browser': 'vscode-jsonrpc/node',
      'vscode-languageserver-protocol/browser':
        'vscode-languageserver-protocol/node',
    },
    // Resolve Effect's ESM exports while retaining a CommonJS server artifact.
    // esbuild bundles and transpiles those imports into server.node.js, which is
    // spawned through CommonJS by the extension and test harness.
    conditions: ['import', 'module', 'default'],
    mainFields: ['main', 'module'],
    // Bundle the Standard Apex Library ZIP and gzipped protobuf cache as base64 data URLs
    // This embeds the ZIP and gzipped protobuf cache directly into the server bundle
    loader: {
      '.zip': 'dataurl',
      '.gz': 'dataurl',
    },
    plugins: [forceAntlr4CjsPlugin, stubApexParserCheckPlugin],
  },
  // Node.js internal worker build — spawned by WorkerCoordinator (Step 3)
  // Same Node externals as server.node; browser variant added in Step 10
  // Step 9: resource-loader role imports ResourceLoader which needs .zip/.gz loaders
  {
    ...nodeBaseConfig,
    entryPoints: {
      'worker.platform': 'src/worker.platform.ts',
    },
    outdir: 'dist',
    format: 'cjs',
    sourcemap: true,
    external: NODE_SERVER_EXTERNAL,
    keepNames: true,
    // Resolve Effect's ESM exports while retaining a CommonJS worker artifact.
    // esbuild bundles and transpiles those imports into worker.platform.js.
    conditions: ['import', 'module', 'default'],
    mainFields: ['main', 'module'],
    // The worker imports the parser transitively. Force ANTLR's CJS entry so
    // its ESM-only createRequire(import.meta.url) path cannot leak into this
    // CommonJS artifact.
    plugins: [forceAntlr4CjsPlugin, stubApexParserCheckPlugin],
    loader: {
      '.zip': 'dataurl',
      '.gz': 'dataurl',
    },
  },
  // Browser internal worker build — spawned by WorkerCoordinator in web extension
  // IIFE format for nested Worker context; polyfills and BrowserWorkerRunner included
  {
    entryPoints: {
      'worker.platform.web': 'src/worker.platform.web.ts',
    },
    outdir: 'dist',
    platform: 'browser',
    format: 'iife',
    target: 'es2022',
    sourcemap: true,
    minify: false, // DEBUG: keep unminified for stack trace readability
    metafile: true,
    external: WORKER_EXTERNAL, // Mark OTEL packages external even for browser (dead code)
    keepNames: true,
    splitting: false,
    bundle: true,
    treeShaking: true,
    alias: {
      '@salesforce/apex-lsp-shared/observability/coordinatorEffectTracing':
        '@salesforce/apex-lsp-shared/observability/coordinatorEffectTracing.browser',
      '@salesforce/apex-lsp-shared/observability/workerTracing':
        '@salesforce/apex-lsp-shared/observability/workerTracing.browser',
    },
    conditions: ['browser', 'worker', 'import', 'module', 'default'],
    mainFields: ['browser', 'module', 'main'],
    loader: {
      '.zip': 'dataurl',
      '.gz': 'dataurl',
    },
  },
  // Web worker build - used by the web VSCode extension
  // Produces server.web.js as an IIFE bundle for Web Worker context
  {
    entryPoints: { server: 'src/server.ts' },
    outdir: 'dist',
    platform: 'browser',
    format: 'iife',
    target: 'es2022',
    sourcemap: true,
    minify: false, // DEBUG: keep unminified for stack trace readability
    metafile: true,
    external: WORKER_EXTERNAL,
    keepNames: true,
    splitting: false,
    bundle: true,
    outExtension: { '.js': '.web.js' },
    treeShaking: true,
    alias: {
      '@salesforce/apex-lsp-shared/observability/coordinatorEffectTracing':
        '@salesforce/apex-lsp-shared/observability/coordinatorEffectTracing.browser',
      '@salesforce/apex-lsp-shared/observability/workerTracing':
        '@salesforce/apex-lsp-shared/observability/workerTracing.browser',
    },
    conditions: ['browser', 'worker', 'import', 'module', 'default'],
    mainFields: ['browser', 'module', 'main'],
    // Bundle the Standard Apex Library ZIP and gzipped protobuf cache as base64 data URLs
    // This embeds the ZIP and gzipped protobuf cache directly into the worker bundle
    loader: {
      '.zip': 'dataurl',
      '.gz': 'dataurl',
    },
  },
];

// Apply browser/worker-specific settings to browser builds
// Index 2 = browser internal worker, last = web server
configureWebWorkerPolyfills(builds[2]);
configureWebWorkerPolyfills(builds[builds.length - 1]);

// Pre-define a minimal `process` global BEFORE the IIFE runs.
// Some bundled node polyfills (e.g. `util`) reference bare `process` at
// module-init time, before our entry-module body can run
// `(globalThis as any).process = process`.  The banner executes in the
// worker's global scope prior to the IIFE, so bare `process` lookups inside
// the IIFE find this shim instead of throwing ReferenceError.
(builds[2] as BuildOptions).banner = {
  js:
    'if(typeof process==="undefined"){' +
    'self.process={' +
    'env:{NODE_ENV:"production"},' +
    'argv:[],version:"v18.0.0",versions:{},' +
    'platform:"browser",' +
    'exit:function(){},' +
    'nextTick:function(fn){queueMicrotask(fn)},' +
    'hrtime:function(){return[0,0]},' +
    'pid:0,cwd:function(){return"/"},chdir:function(){}' +
    '}}',
};

async function run(watch = false): Promise<void> {
  await runBuilds(builds, {
    watch,
    onError: (error) => {
      console.error('❌ Rebuild failed', error);
    },
    label: 'apex-ls',
    logWatchStart: true,
  });
}

run(process.argv.includes('--watch')).catch((error) => {
  console.error(error);
  process.exit(1);
});
