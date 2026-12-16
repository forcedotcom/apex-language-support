# @salesforce/esbuild-presets

Shared esbuild presets and helpers for Node, browser, and worker bundles.

## Install

This is an internal workspace package; it is not published to npm. Packages in this monorepo add it as a dev dependency through the pnpm workspace (`esbuild` is a peer dependency, `>=0.24.0`):

```json
"devDependencies": {
  "@salesforce/esbuild-presets": "workspace:*"
}
```

## Usage

```ts
import {
  nodeBaseConfig,
  browserBaseConfig,
  configureWebWorkerPolyfills,
  runBuilds,
} from '@salesforce/esbuild-presets';

await runBuilds(
  [
    { ...nodeBaseConfig, entryPoints: ['src/index.ts'], outdir: 'dist' },
    {
      ...browserBaseConfig,
      entryPoints: ['src/index.browser.ts'],
      outdir: 'dist',
    },
  ],
  { label: 'my-package' },
);
```

## Minification

`nodeBaseConfig` and `browserBaseConfig` set `minify` via `shouldMinifyEsbuild()`:

- **On** for normal one-shot `tsx esbuild.config.ts` (CI, `npm run bundle`, packaging).
- **Off** when `process.argv` includes `--watch`, or `NODE_ENV=development`.

Use `shouldMinifyEsbuild()` for any extra build blocks (e.g. webview IIFE bundles) so they follow the same rules.

## Exports

- `nodeBaseConfig` / `browserBaseConfig`
- `shouldMinifyEsbuild()`
- `NODE_POLYFILLS`, `WEB_WORKER_GLOBALS`, `configureWebWorkerPolyfills`
- `runBuilds` with optional `afterBuild`, `onError`, and logging controls
