# Releasing the npm packages

This guide covers the npm packages published by `release-npm.yml`:
`@salesforce/apex-lsp-shared`, `@salesforce/apex-lsp-parser-ast`,
`@salesforce/apex-lsp-client` and `@salesforce/apex-ls`. It explains how to keep
`.github/npm-release.json` current when the package inventory changes.

`@salesforce/apex-language-server-extension-api` isn't covered here: it is
released with the extension (see [releasing.md](releasing.md)).

## How a release works

`release-npm.yml` is dispatched manually. It plans versions from Conventional
Commits since each package's last `<unscoped-name>-v<version>` tag, builds and
packs every package once, publishes in levels (a package publishes after the
packages it needs at install time are on npm), then tags what reached npm. The
[workflow README](../.github/workflows/README.md#4-npm-release-workflow-release-npmyml)
describes the jobs.

It stays manual-only until every package exists on npm and has
`release-npm.yml` registered as its trusted publisher.

## The release file

`.github/npm-release.json` lists every package the workflow may release, with
its workspace dependencies, bundled packages and publish level. It is
generated, committed and checked in CI, so a change to the release graph shows
up in the PR diff.

| Field                             | Edited by    | Meaning                                                                                                                           |
| --------------------------------- | ------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| `packageManager`                  | Hand         | Package manager used to discover and pack packages. Only `pnpm` is supported.                                                     |
| `exclude`                         | Hand         | Public packages released by another workflow                                                                                      |
| `maxLevels`                       | Hand         | Publish levels the workflow has jobs for (4)                                                                                      |
| `packages.<name>.path`            | Generated    | Package folder                                                                                                                    |
| `packages.<name>.dependsOn`       | Generated    | Workspace packages in `dependencies`, `optionalDependencies` or `peerDependencies`, with field and spec. These set publish order. |
| `packages.<name>.bundles`         | Generated    | Workspace packages compiled into the package's shipped JavaScript, read from its source maps. Changes to them release it.         |
| `packages.<name>.level`           | Generated    | 0 with no `dependsOn`, otherwise one more than its highest dependency                                                             |
| `packages.<name>.bundlesOverride` | Hand, rarely | `{ "add": [], "remove": [], "reason": "..." }` for bundles that detection gets wrong. `reason` is required.                       |

A workspace package is listed unless it is the root, is marked
`"private": true`, is a VS Code extension (`engines.vscode`), or is in
`exclude`.

### Commands

| Command                         | What it does                                                                                       |
| ------------------------------- | -------------------------------------------------------------------------------------------------- |
| `pnpm run release:config`       | Builds the published packages, then rewrites `.github/npm-release.json`. Keeps hand-edited fields. |
| `pnpm run release:config:check` | Builds, then fails if the file is out of date or the graph can't be released. Changes nothing.     |
| `pnpm run release:readiness`    | Runs the check, packs every package and installs the tarballs into an empty project.               |

The `npm Publish Readiness` job in `ci.yml` runs `release:readiness` on every
pull request, and the release workflow runs `release:config:check` before
packing. A stale file therefore fails CI rather than a release.

## When the inventory changes

In every case, finish by running `pnpm run release:config`, then
`pnpm run release:readiness`, and committing `.github/npm-release.json` with
the change.

### Publish a new package

1. In its `package.json`:
   - remove `"private": true`;
   - set `name`, `version` (for example `1.0.0`) and
     `"publishConfig": { "access": "public" }`;
   - set `files` to what consumers need. `exports`, `main` and other entry
     points must point at files that are packed.
2. Build with source maps (`sourceMap: true` for `tsc`, `sourcemap: true` for
   esbuild). The bundle detection fails on an entry point without one.
3. Runtime dependencies on private workspace packages aren't allowed. Either
   bundle them and move them to `devDependencies`, or publish them too.
4. Use `workspace:^` for runtime dependencies on other published workspace
   packages. Then a dependency's release forces this package's release only
   when the dependency has a major version.
5. Add `./packages/<folder>:bundle` to the `dependencies` of the
   `release:config`, `release:config:check` and `release:readiness` Wireit
   scripts in the root `package.json`, so they build it first.
6. Run `pnpm run release:config` and `pnpm run release:readiness`.
7. Add the package to the list in the header of `release-npm.yml`, the
   [workflow README](../.github/workflows/README.md) and the root
   [README](../README.md).
8. Before the first real release, ask an npm admin (`#nodejs-maintainers`) to
   create the package and register `forcedotcom/apex-language-support`,
   workflow `release-npm.yml`, as its trusted publisher with direct
   publishing. New trusted-publisher configurations expire after 2 days
   unused.
9. First publish: dispatch `release-npm.yml` with `packages` set to the
   package (or `all`). `changed` never publishes a package for the first time.

### Stop publishing a package

Mark it `"private": true`, or add it to `exclude` if another workflow will
release it. Regenerate the file and remove the package from the lists in step
7 above.

Published versions stay on npm. Use `npm deprecate` if consumers should move
off them. If another published package depends on it at runtime, the check
fails until that dependency is removed or bundled.

### Add, remove or change a dependency between workspace packages

Regenerate the file. The diff shows the new `dependsOn` and, if it changed,
the new `level`. The check fails on a cycle, or if the graph needs more levels
than `maxLevels`.

A hand-written range (for example `~1.0.0` instead of `workspace:~`) is
allowed, but the planner fails if a release would fall outside it. Update the
range in source in that case.

### Change what a package bundles

Change the build, rebuild and regenerate the file. The diff shows the new
`bundles`.

Detection reads the source maps of the shipped JavaScript and ignores
`node_modules`. If it misses code that the package loads another way, or finds
code it shouldn't, add a `bundlesOverride` with a `reason`. The check fails if
an override adds a package that's detected anyway, or removes one that isn't.

### Move or rename a package

- **Folder move:** regenerate the file. Commits made under the old folder
  after the package's last tag aren't seen by the planner, so release pending
  changes before moving it.
- **Package rename:** tags are named after the unscoped package name, so a
  renamed package has no release history. Treat it as a new package (above)
  and deprecate the old name.

### Need more than four levels

Raise `maxLevels`, add `publish-level-N` jobs and `level-N` outputs in
`npm-workspace-release.yml`, add the jobs to the `tag` job's `needs`, and
raise the `WORKFLOW_LEVELS` default in `.github/scripts/npm-release.mjs`.

## Messages and fixes

| Message                                                                                | Fix                                                                         |
| -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `.github/npm-release.json is out of date for <packages>`                               | `pnpm run release:config` and commit the file                               |
| `<package> is missing from .github/npm-release.json`                                   | Same                                                                        |
| `<pkg>: <field> has <dep>, which can't be installed from npm because ...`              | Bundle `<dep>` and move it to `devDependencies`, or publish it              |
| `<pkg>: <dep> is bundled and also in <field>; move it to devDependencies`              | Move it to `devDependencies`                                                |
| `<pkg>: entry point <file> has no source map`                                          | Build first, or enable source maps for that build                           |
| `<pkg>: <field> points at <target>, which isn't in the package`                        | Fix `files` or the entry point                                              |
| `Dependency cycle: a -> b -> a`                                                        | Remove a runtime edge; one side can usually be a `devDependency` or bundled |
| `<pkg> is at level N, but maxLevels is N`                                              | Flatten the graph, or [add levels](#need-more-than-four-levels)             |
| `exclude lists <name>, which isn't a workspace package`                                | Remove it from `exclude`                                                    |
| `<pkg>: bundlesOverride needs a reason`                                                | Add `reason`                                                                |
| `<pkg>: bundlesOverride.add <dep> is detected anyway` / `.remove <dep> isn't detected` | Remove that entry                                                           |
| `<pkg>: <field>.<dep> is "<range>", which doesn't accept <version>`                    | Update the range, or switch to a `workspace:` spec                          |
| `Package manager "<name>" isn't supported yet`                                         | Set `packageManager` to `pnpm`                                              |
