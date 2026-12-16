# Releasing npm packages from JavaScript monorepos

> **Status (2026-12-15):** Proposed cross-repository design. Its repository-local first step is implemented; see [Publishing this repo's npm packages as a group](2026-12-15-npm-group-release-plan.md). Work item W-25318394.
>
> The first step, limited to this repo, is [Publishing this repo's npm packages as a group](2026-12-15-npm-group-release-plan.md).

## Summary

At the time of this design, `release-npm.yml` was broken because it called `.github/scripts/index.ts`, which `ff7d8e52` deleted. Its repository-local repair exposed a wider gap: Salesforce's shared release tooling publishes one package at a time and can't handle packages in one repo that depend on each other.

This design keeps the current tooling and adds only what monorepos need:

- **Keep:** `TriPSs/conventional-changelog-action` for versions, bot commits to `main`, `ncipollo/release-action` for GitHub releases, and `npmPublish.yml` with `sf-release npm:package:release` for publishing, signing, change cases and trusted publishing.
- **Fix** in the shared tools: `npmPublish.yml` packs with the repo's package manager, and `sf-release` gains a `--tarball` option to check, sign and publish that tarball. Also check "already published" by package name and version, and stop pinning two pnpm versions.
- **Add** one reusable workflow, `npm-workspace-release.yml`. It releases several packages from one repo in dependency order, updates their references to each other, and republishes versions that were tagged but never reached npm.

The roughly 45 single-package repos keep working unchanged and get the fixes for free.

## Current tooling

### How versions are bumped

| Release                                                                        | Version chosen by                                                                         | How it reaches git                                       | Tag             | Packages per run                 |
| ------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- | -------------------------------------------------------- | --------------- | -------------------------------- |
| CLI plugins and libraries (`create-github-release.yml`)                        | `conventional-changelog-action`                                                           | Bot commit pushed to `main` (`SVC_CLI_BOT_GITHUB_TOKEN`) | `1.2.3`         | Root only                        |
| `salesforcedx-vscode` npm packages (5 workflows, e.g. `publishSoqlCommon.yml`) | `conventional-changelog-action` with `git-path`, `tag-prefix: '<name>-v'`, `version-file` | Bot commit pushed to `develop` (`IDEE_GH_TOKEN`)         | `<name>-v1.2.3` | One per workflow                 |
| VS Code extensions (`vscode-publish-extensions.yml`)                           | `ext-change-detector.ts` plus even/odd shell code                                         | Bot commit pushed to `main`                              | `<name>-v1.2.3` | Each extension under `packages/` |
| This repo's extension API (`publish-extension-api.yml`)                        | Copied from the extension release tag                                                     | Not committed; a separate commit is tagged               | `<name>-v1.2.3` | One                              |

So per-package Conventional Commit versioning from `<name>-v` tags already exists. What no current flow does is release several packages in one run, update their references to each other, or order them.

### How packages are published

`npmPublish.yml` (at `7a73e066`) installs `@salesforce/plugin-release-management` and runs `sf-release npm:package:release` in `packagePath`. That command (6.1.50, `src/commands/npm/package/release.ts` and `src/repository.ts`):

1. checks its required environment variables;
2. with `--sign`, adds an `sfdx` block (key and signature URLs) to `package.json`, runs `npm pack`, signs the tarball, uploads the signature to S3, and later checks it with `plugins:trust:verify`;
3. runs `npm publish [signed tarball] --tag … --access public`. With `--trusted-publishing` it checks for npm 11.5.1+ and the public registry, and writes no token;
4. waits up to 5 minutes for the version to appear on npm.

It publishes whatever version `package.json` holds; it stopped calculating versions in `c2a8348` (2024) and dropped Lerna support in `104df95` (2022). Change cases come from `npmPublish.yml`'s `ctc-open` and `ctc-close` jobs, not from `sf-release`.

**Every package manager publishes through `npm`.** `npmPublish.yml`'s `packageManager` input only chooses how to set up, install and build:

| Step                     | npm                              | Yarn                     | pnpm                     |
| ------------------------ | -------------------------------- | ------------------------ | ------------------------ |
| Set up the tool          | —                                | —                        | `pnpm/action-setup@v4`   |
| Install                  | `npmInstallWithRetries`          | `yarnInstallWithRetries` | `pnpmInstallWithRetries` |
| Build                    | `npm run build`                  | `yarn run build`         | `pnpm run build`         |
| Pack (only with signing) | `npm pack -p`                    | the same                 | the same                 |
| Publish                  | `sf-release npm:package:release` | the same                 | the same                 |

pnpm support (`7706d946`, 2026-08-13) covered only setup, install and build. None of `plugin-release-management`'s 29 source files mentions pnpm or reads a package-manager setting; it runs `npm publish` (`src/repository.ts:193`) and `npm pack -p` (`src/codeSigning/packAndSign.ts:86`). Its install and build helpers are hard-coded to `yarn`, but `npmPublish.yml` passes `--no-install`, so they don't run. No other workflow in `salesforcecli/github-workflows` publishes to npm. This repo's last extension API release (run `46656774307`, 0.12.0) shows a pnpm caller ending in `npm publish --tag latest … --access public`.

That has worked so far because no package published this way from a pnpm repo has used `workspace:` specs.

### Code signing

`sign: true` makes `sf-release` sign the package so `sf plugins install` can verify it through `plugin-trust`. Of the 91 workflows in `salesforcecli` and `forcedotcom` that call `npmPublish.yml`, 44 repos set `sign: true`: 40 CLI plugins (`plugin-org`, `plugin-data`, `plugin-deploy-retrieve` and others) plus `change-case-management`, `commerce-on-lightning`, `SFDX-Data-Move-Utility` and `testPackageRelease`. `@salesforce/cli` itself publishes to npm without `sign`; its Windows installers are signed separately, through Stampy (`get-signed-from-stampy.yml`).

How `sf-release` signs (`src/codeSigning/packAndSign.ts`, lines 255–288):

1. Back up `package.json`.
2. Add an `sfdx` block with `publicKeyUrl` and `signatureUrl`. Both are built only from the package name and version (`getSfdxProperty` in `SimplifiedSigning.ts`): `…/<name>/<version>.crt` and `….sig`.
3. `npm pack -p`.
4. Sign the tarball's bytes with a one-time key and upload the signature and key.
5. Restore `package.json`.

It also requires `.npmignore` or `files` to exclude `*.tgz`, `*.sig` and `package.json.bak`.

None of today's monorepo packages sets `sign: true`, but **CLI plugins may need signing, even if published from a monorepo.** The design must keep signing available on the monorepo path.

### Paths that bypass `sf-release`

This repo's paired hotfix flow (`paired-hotfix-release.yml`, with `resume-paired-hotfix-api.yml` to retry) publishes the extension API without `sf-release`. It packs with `pnpm --filter … pack --pack-destination api-release` (line 136), records a SHA-256, and `.github/scripts/publish-paired-api.mjs` runs `npm publish <tarball> --ignore-scripts` after checking the checksum. It authenticates with `NPM_TOKEN`. It's a working example of the pack-then-publish pattern this design moves into the shared tools. Its publish step can move to `npmPublish.yml` while the pairing stays in this repo (see [Paired hotfix through `npmPublish.yml`](#paired-hotfix-through-npmpublishyml)).

### Who uses what

About 52 public `salesforcecli` and `forcedotcom` repos (December 2026):

| Package manager  | Repos                                                                                          |
| ---------------- | ---------------------------------------------------------------------------------------------- |
| Yarn 1 (Classic) | ~47: every CLI plugin and library                                                              |
| pnpm             | 3: `salesforcedx-templates`, `salesforcedx-vscode` (since W-24093889), `apex-language-support` |
| npm              | 3–4: `code-analyzer-core` and others                                                           |

Monorepos that publish npm packages:

| Monorepo                                                | Package manager  | Publishing today                                                                                          |
| ------------------------------------------------------- | ---------------- | --------------------------------------------------------------------------------------------------------- |
| `salesforcecli/mcp` (~9 packages, depend on each other) | Yarn 1           | Custom scripts, `NPM_TOKEN`                                                                               |
| `lightning-language-server` (3)                         | Yarn 1 + Lerna 3 | `lerna publish from-package`, `NPM_TOKEN`                                                                 |
| `code-analyzer-core` (~11)                              | npm              | Custom script rewrites internal versions, then `npm publish`                                              |
| `soql-tooling` (4)                                      | Lerna            | release-please, then `npm publish`                                                                        |
| `salesforcedx-vscode` (5 npm packages)                  | pnpm             | One `conventional-changelog-action` + `npmPublish.yml` workflow per package                               |
| `apex-language-support`                                 | pnpm             | `npmPublish.yml` for the extension API; repository-local workspace release flow for other public packages |

## Gaps

### Evidence from current repos

- **`salesforcedx-vscode` `@salesforce/playwright-vscode-ext`:** tags go up to `playwright-vscode-ext-v1.9.0`, but npm's `latest` is `1.7.1`, so 1.7.2, 1.8.0 and 1.9.0 were tagged and never published.
  - 1.9.0's publish failed with `Multiple versions of pnpm specified`. The workflow passes `packageManagerVersion: 12.8.2` while the repo declares `pnpm@12.14.0`.
  - No later run retried it, because later runs create no new version.
  - It depends on `"@salesforce/salesforcedx-utils": "*"`, which isn't on npm. Plain `npm publish` doesn't touch that spec, so a published 1.9.0 would fail to install.
- **This repo's extension API:** `publish-extension-api.yml` passed `packageManagerVersion: '12.11.2'`, but the root `package.json` moved to `pnpm@12.26.0` on 2026-12-08 (`ace96f36`). `pnpm/action-setup` fails when the two differ (`src/install-pnpm/run.ts`), and Dependabot automerge was already failing this way. PR #901 (W-25306613) sets the value to `''` in four workflows, so the action reads the `packageManager` field instead.
- **This repo's other packages (at the time):** `release-npm.yml` called a deleted script and could not run. The repository-local repair is now implemented.

### What's missing

| #   | Gap                                                                                                                                 | Where                                                       |
| --- | ----------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| G1  | `workspace:`, `catalog:` and similar specs are published unchanged: every caller publishes with `npm`, whatever its package manager | `npmPublish.yml`, `sf-release`                              |
| G2  | No check that a tarball is installable: local specs, `"*"`, or a dependency that isn't on npm                                       | `sf-release`                                                |
| G3  | "Already published" check uses `npm view .@<githubTag>`, which never matches `<name>-v` tags                                        | `npmPublish.yml`                                            |
| G4  | Two pnpm versions passed to `pnpm/action-setup` when the repo has a `packageManager` field                                          | `npmPublish.yml` and `setupNodeAndInstall` (default `'10'`) |
| G5  | One package per run; no release order across packages                                                                               | new                                                         |
| G6  | When a package is released, its siblings' references to it aren't updated                                                           | new                                                         |
| G7  | A version that's tagged but never published is never retried                                                                        | new                                                         |
| G8  | Token publishing ends in early 2027; `mcp`, `lightning-language-server` and this repo's paired hotfix flow still use `NPM_TOKEN`    | migration                                                   |

## Requirements

| #   | Requirement                                                                                                                         |
| --- | ----------------------------------------------------------------------------------------------------------------------------------- |
| R1  | Reuse the current shared tools where they work; single-package callers see no breaking change.                                      |
| R2  | Published tarballs contain real versions, never `workspace:`, `catalog:`, `link:` or `file:` specs.                                 |
| R3  | Packages marked `"private": true` are never published or modified by the release.                                                   |
| R4  | A public package never needs a private or unpublished one at install time or in its type declarations.                              |
| R5  | Versions are independent per package and come from Conventional Commits touching that package.                                      |
| R6  | Packages are published after the packages they depend on.                                                                           |
| R7  | Trusted publishing (OIDC) with provenance; no long-lived publish token.                                                             |
| R8  | Code signing and change cases stay available, as today, including for CLI plugins published from a monorepo.                        |
| R9  | A failed or partial run can be recovered: versions tagged but not published are published later, and existing tags are never moved. |
| R10 | Works with npm, Yarn 1, Yarn Berry and pnpm workspaces.                                                                             |

## Out of scope

- **Bun.** No surveyed repo uses it. Adding it later means one more pack command.
- **Registries other than npmjs.org.** Trusted publishing works only there.
- **VS Code extensions.** They keep their own workflows and even/odd versioning.

## Constraints

Checked 2026-12-15. Sources are listed at the end.

### npm

- **Trusted publishing** needs npm 11.5.1+ and Node 22.14.0+, on GitHub-hosted runners. Each package's `repository.url` must match the repo exactly. npm checks the **top-level calling workflow file**, so that file's name must stay stable.
- **Provenance** is automatic with trusted publishing for a public package from a public repo.
- **Publishing a tarball** (`npm publish ./pkg.tgz`) works with trusted publishing and provenance. Lifecycle scripts (`prepublishOnly`, `publish`, `postpublish`) don't run, so building must happen before packing.
- **New packages:** a trusted publisher can't be configured for a package that doesn't exist yet, and a new config must publish within 2 days (internal guidance: 24–48 hours). Configs created after 2026-09-03 allow only `npm stage publish` unless direct publishing is explicitly allowed.
- **Tokens:** classic tokens were revoked on 2025-12-09; publishing with bypass-2FA tokens ends in early 2027 (January per npm's docs, 2027-02-28 per the 2026-12-14 changelog).

### Package managers

Only packing depends on the package manager. Everything after it sees a tarball.

|                                         | npm                                 | Yarn 1                        | Yarn Berry 4             | pnpm 10–12                           |
| --------------------------------------- | ----------------------------------- | ----------------------------- | ------------------------ | ------------------------------------ |
| `workspace:` protocol                   | No                                  | No                            | Yes                      | Yes                                  |
| Pack command, run in the package folder | `npm pack --pack-destination <dir>` | `yarn pack --filename <file>` | `yarn pack --out <file>` | `pnpm pack --pack-destination <dir>` |
| Pack rewrites local specs               | Nothing to rewrite                  | Nothing to rewrite            | Yes (and `catalog:`)     | Yes (and `catalog:`)                 |
| Pack applies `publishConfig` overrides  | No                                  | No                            | Yes                      | Yes                                  |
| Rejects a private dependency            | No                                  | No                            | No                       | Yes (12.23+)                         |

pnpm 10 already publishes this way internally: it packs, then runs `npm publish <tarball>`.

### GitHub Actions

- Reusable workflows nest up to ten levels. The chain here (caller → `npm-workspace-release.yml` → `npmPublish.yml` → `ctcOpen.yml`) is four. Secrets pass only to the directly called workflow, so each level must forward them (`secrets: inherit`).
- Bot commits to protected branches use the existing service-account tokens (`SVC_CLI_BOT_GITHUB_TOKEN`, `IDEE_GH_TOKEN`).

### Salesforce process

- **New `@salesforce` packages:** file an OSS request (manager, VP and legal approval). `#nodejs-maintainers` publishes a placeholder and registers the repo and caller workflow file as trusted publisher. Publish the first real version within the expiry window.
- **Existing packages:** coordinate trusted-publishing migration in `#platform-cli-collaboration`.

## Design

### 1. Pack in `npmPublish.yml`, publish a tarball with `sf-release` (G1, G2)

The package-manager branch stays in `npmPublish.yml`, which already branches on `packageManager` for setup, install and build. Only packing is added to that branch. `sf-release` gains no package-manager logic; it learns to work on a tarball it's given.

**New `sf-release` options:**

- **`npm:package:release --tarball <file>`:** check, optionally sign, and publish exactly that file with `npm publish <file>` and the existing flags (`--tag`, `--access`, `--trusted-publishing`), then wait for npm as today.
- **A prepare-only step for signing** (for example `npm:package:release --prepare-sign`, or a separate command): back up `package.json` and write the `sfdx` block, without packing or publishing. The URL format stays inside `sf-release`.

**`npmPublish.yml` publish job, when `packageManager` is pnpm or Yarn Berry, or a new `packFirst` input is set:**

| Step                                  | Who                                            | Notes                                                                                               |
| ------------------------------------- | ---------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| 1. Add the `sfdx` block (with `sign`) | `sf-release` prepare step                      | Name and version only, so it doesn't depend on how the package is packed                            |
| 2. Pack                               | `npmPublish.yml`, in `packagePath`             | Command from the table under [Package managers](#package-managers), chosen by `packageManager`      |
| 3. Check the tarball                  | `sf-release --tarball`                         | Below                                                                                               |
| 4. Sign and upload (with `sign`)      | `sf-release --tarball --sign`                  | Signs the given tarball's bytes; first checks that its `package.json` has the expected `sfdx` block |
| 5. Publish and wait for npm           | `sf-release --tarball`                         | `npm publish <file>` uploads the file unchanged, so the signed bytes are what users download        |
| 6. Restore `package.json`             | `sf-release`, or simply the discarded checkout |                                                                                                     |

**Callers without `--tarball` see no change.** npm and Yarn 1 repos, including the 44 that sign, keep today's path: `sf-release` adds the block, runs `npm pack`, signs and publishes. They have nothing to rewrite, so packing with `npm` is correct for them. Yarn 1 repos can opt in to the new path with `packFirst` if they want the tarball check.

**Tarball check** (with `--tarball`). Fail before signing or publishing if the packed `package.json`:

- is `private`;
- has any `workspace:`, `catalog:`, `link:` or `file:` spec;
- has a runtime dependency (`dependencies`, `optionalDependencies`, `peerDependencies`) that can't be resolved on the registry. This catches private and unpublished siblings, and `"*"` pointing at a package that isn't on npm;
- doesn't match the expected `name` and `version`, or, with `--sign`, lacks the expected `sfdx` block.

Warn on `"*"` specs for packages from the same scope. Add `--no-tarball-check` for emergencies.

**Publish verification** (with `--tarball`). Besides waiting for the version, check that npm's `dist.integrity` equals the tarball's SHA-512 and that the dist-tag points at the version. If the version is already on npm with the same integrity, succeed without publishing; with a different integrity, fail. That makes a rerun with the same tarball safe.

#### Pinned tarballs from a calling workflow

Some callers must pack once, check the result, and publish that exact file later, possibly in another run. This repo's paired hotfix does: the extension API version is paired with an extension version, and the API is published only after the paired VSIX is on the Marketplace. Those callers keep their own orchestration and hand only the publish step to the shared tools.

**New `npmPublish.yml` inputs** for this mode:

| Input                             | Meaning                                                                                                                   |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `tarballArtifact`                 | Name of an artifact in the **current run** holding one `.tgz`. When set, the job skips checkout, install, build and pack. |
| `tarballSha256`                   | Required with `tarballArtifact`. Checked with `sha256sum --check --strict` before anything else.                          |
| `expectedName`, `expectedVersion` | Optional. Compared with the tarball's `package.json`.                                                                     |

In this mode the "already published" check reads name and version from the tarball, and `sf-release --tarball` does the tarball check, publish and verification described above. New outputs `version` and `integrity` let the caller record what was published. `ctc`, `sign` and `trustedPublishing` work as usual.

**Constraints:**

- **Artifacts from earlier runs.** The reusable workflow reads only the current run's artifacts. A resume workflow downloads the original run's artifact and re-uploads it under a new name first, which `resume-paired-hotfix-api.yml` already does (`paired-recovery-candidate-<run_id>`).
- **Trusted publishing.** npm checks the top-level workflow file, so every caller is registered separately on the package. Each package can have up to 10. The calling job grants `id-token: write`.
- **A job that calls a reusable workflow has no steps.** Steps that must run after publishing, such as recording metadata or tagging, move to a following job that reads the outputs.

### 2. Fixes to `npmPublish.yml` (G3, G4)

- **Already published:** read `name` and `version` from `packagePath/package.json` and run `npm view <name>@<version> version`. Treat only `E404` as "not published".
- **pnpm version:** change the `packageManagerVersion` default from `'10'` to `''`, and the same for `package-manager-version` in the `setupNodeAndInstall` action. `pnpm/action-setup` then reads the repo's `packageManager` field. Callers can already pass `''` today; this repo's `nightly.yml` does, and PR #901 does the same for four more workflows.
- **Pack step** and `--tarball` call, as in section 1.
- Optional `buildCommand` input, defaulting to today's `<pm> run build`, so monorepo callers stop rewriting the root `build` script.

### 3. New `npm-workspace-release.yml` (G5, G6, G7)

A reusable workflow in `salesforcecli/github-workflows`, called from one stable workflow file per repo.

**Inputs:** `packages-root` (default `packages`), `packages` (`changed`, `all` or a list), `exclude` (packages released elsewhere), `package-manager`, `package-manager-version`, `node-version`, `prerelease`, `dist-tag`, `sign`, `ctc`, `trusted-publishing`, `build-command`, `dry-run`, and `mode` (`release` or `publish-pending`).

**Which packages:** every package under `packages-root` that isn't `private`, has no `publisher` field (VS Code extensions), and isn't in `exclude`.

**Per-repo config:** `.github/npm-release.json`, generated and checked with the repo's package manager (see [Release config](#release-config-githubnpm-releasejson)). Its main content is each package's `bundles` list: the workspace packages compiled into its published build. Dependency fields can't tell you this. A `workspace:` dev dependency may be bundled code, or only a build tool such as this repo's `esbuild-presets`.

**`release` mode**, in outline (details in [Release order](#release-order)):

1. **Plan.** Find directly changed packages, spread releases to dependents, sort into levels, and check the plan.
2. **Bump.** Write every new version and the changelogs, then refresh the lockfile with the repo's package manager.
3. **Commit and tag.** One bot commit, `chore(release): <name>-v<version>, … [skip ci]`, pushed to the branch, then one tag and one GitHub release (`ncipollo/release-action`, `skipIfReleaseExists`) per package, all on that commit.
4. **Publish** level by level, calling `npmPublish.yml` once per package.

**`publish-pending` mode** (manual): find every `<name>-v<version>` tag whose version isn't on npm, sort them into levels, and publish them oldest first. This recovers from a partial run and from cases like `playwright-vscode-ext` 1.7.2–1.9.0. It never creates or moves tags.

#### Release order

A package is published only after every package it needs **at install time** is on npm. Releases run from the packages with no workspace dependencies up to the packages nothing depends on, in levels.

**Two kinds of edge.**

| Edge                                                                     | Comes from                                                              | Decides                                                                                           |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| **Runtime**: the dependency must be on npm for the dependent to install  | `dependencies`, `optionalDependencies`, `peerDependencies` on a sibling | **Order**, and whether the dependent needs a re-release                                           |
| **Bundle**: the dependency's code is compiled into the dependent's build | the `bundles` config                                                    | **Whether** the dependent needs a release. Not order: nothing is fetched from npm at install time |

`devDependencies` on siblings create neither edge unless listed in `bundles`.

**Example: this repo**, assuming `apex-lsp-shared`, `apex-lsp-parser-ast`, `apex-lsp-client`, `apex-ls` and `apex-language-server-extension-api` are public:

| Package                              | Runtime edges           | Bundle edges                                                                 | Level                                             |
| ------------------------------------ | ----------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------- |
| `apex-lsp-shared`                    | —                       | —                                                                            | 0                                                 |
| `apex-ls`                            | — (after the fix below) | `lsp-compliant-services` (private), `apex-lsp-parser-ast`, `apex-lsp-shared` | 0                                                 |
| `apex-lsp-parser-ast`                | `apex-lsp-shared`       | —                                                                            | 1                                                 |
| `apex-lsp-client`                    | `apex-lsp-shared`       | —                                                                            | 1                                                 |
| `apex-language-server-extension-api` | —                       | —                                                                            | Released by `publish-extension-api.yml`; excluded |

`apex-ls` today lists the private `lsp-compliant-services` and both public siblings in `dependencies`, so it can't be published. Its `exports` point only at `dist/`, which esbuild builds with all `@salesforce/apex-lsp-*` code bundled, and it ships no types. All three move to `devDependencies` and into its `bundles` list; keeping them as runtime dependencies would make consumers install code they never load.

##### Planning

1. **Direct changes.** For each public package, collect Conventional Commits since its latest `<name>-v<version>` tag that touch its folder **or any folder in its `bundles`**. The highest type sets the bump, as `ext-change-detector.ts` does for extensions. `conventional-changelog-action`'s `git-path` accepts several paths, so the changelog can cover bundled folders too.
2. **Spread to dependents.** For each package being released, check every runtime dependent against the table below, and add it if needed. Repeat until nothing changes, so dependents of dependents are covered.
3. **Levels.** A package's level is 0 if it has no runtime edge to a package in the run or awaiting publish, otherwise one more than the highest of those. A cycle fails the plan.
4. **Checks.** Each runtime dependency is either in the run or already on npm at a version the dependent accepts; no tag exists for the new version; the new version isn't on npm.

**When a dependent needs a re-release**, by how it refers to the sibling. pnpm and Yarn Berry rewrite `workspace:` specs at pack time:

| Dependent's spec          | Published as | Sibling patch or minor                                                               | Sibling major                               |
| ------------------------- | ------------ | ------------------------------------------------------------------------------------ | ------------------------------------------- |
| `workspace:*` (exact)     | `1.1.0`      | **Re-release.** Otherwise its users keep the old version and may install two copies. | Re-release                                  |
| `workspace:^`             | `^1.1.0`     | None                                                                                 | Re-release                                  |
| `workspace:~`             | `~1.1.0`     | Patch: none. Minor: re-release                                                       | Re-release                                  |
| Plain range (npm, Yarn 1) | as written   | None while still in range                                                            | Update the range in source, then re-release |

A dependency-only re-release is a patch, except that a peer dependency's major bump makes it a major. Authors can raise a bump with a scoped commit, for example `feat(apex-lsp-client)!: …`.

**Worked example** (this repo, everything at 1.0.0): a `feat` commit in `apex-lsp-shared` and a `fix` in `apex-lsp-parser-ast`.

| Level | Package               | Why                                                           | With `workspace:*` | With `workspace:^` |
| ----- | --------------------- | ------------------------------------------------------------- | ------------------ | ------------------ |
| 0     | `apex-lsp-shared`     | `feat`                                                        | 1.1.0              | 1.1.0              |
| 0     | `apex-ls`             | bundled folders changed; `feat` is the highest                | 1.1.0              | 1.1.0              |
| 1     | `apex-lsp-parser-ast` | `fix`                                                         | 1.0.1              | 1.0.1              |
| 1     | `apex-lsp-client`     | `apex-lsp-shared` changed and the exact pin no longer matches | 1.0.1              | no release         |

##### Versions, commit and tags

- **Versions** are computed by the planner and written into each `package.json`. Dependency-only re-releases have no commits of their own, so their changelog entry lists the new dependency versions ("Dependencies: `@salesforce/apex-lsp-shared` 1.1.0"). `conventional-changelog-action` gets the planned version through its `pre-changelog-generation` hook (open question 2).
- **One commit, then tags.** All tags point at the one release commit. A tag whose version isn't on npm is how later runs find unfinished work.
- **Pack from the release commit only.** pnpm fills in a sibling's version from the workspace when packing, so a dependent packed before its dependency's version was written would pin the old version. `npmPublish.yml` checks out the tag, so this holds automatically.

##### Publishing by level

GitHub Actions can't create a variable number of jobs, so the workflow has a fixed number of level jobs (for example four, which the plan enforces), and empty levels are skipped:

```yaml
publish-level-0:
  needs: plan
  if: needs.plan.outputs.level-0 != '[]'
  strategy:
    fail-fast: false
    matrix:
      pkg: ${{ fromJSON(needs.plan.outputs.level-0) }}
  uses: salesforcecli/github-workflows/.github/workflows/npmPublish.yml@main
  secrets: inherit
  with:
    githubTag: ${{ matrix.pkg.tag }}
    packagePath: ${{ matrix.pkg.path }}
publish-level-1:
  needs: [plan, publish-level-0]
  if: always() && needs.plan.result == 'success' && needs.plan.outputs.level-1 != '[]'
  # same as level 0, with level-1
```

- **Within a level, packages publish in parallel**; they don't depend on each other.
- **Each level waits for the previous one.** `sf-release` waits up to 5 minutes for each version to appear on npm, so a level job ends only once its packages are visible.
- **A failure blocks only what needs it.** Level jobs use `if: always()`, and each package's tarball check fails if a runtime dependency isn't on npm. In the example, if `apex-ls` fails, `apex-lsp-parser-ast` and `apex-lsp-client` still publish.
- **One run at a time:** a `concurrency` group with `cancel-in-progress: false`.
- **Change cases:** one `npmPublish.yml` call per package would open one case per package. The workflow should open one case for the run and pass `ctc: false` down.

##### Recovery

- **`publish-pending`** republishes tagged-but-unpublished versions in level order and skips what's on npm. Versions and tags never change.
- **A version that can't be published** is fixed forward: a fix commit makes the next run release a new patch and re-release its dependents. Dependents already tagged against the broken version with an exact pin stay unpublished, because the tarball check refuses them; caret ranges avoid most of this.

##### npm staged publishing

Trusted-publisher configs created after 2026-09-03 allow only `npm stage publish` unless direct publishing is enabled. A staged version stays hidden until a maintainer approves it with 2FA, which breaks "wait until visible, then start the next level". Options:

- **Allow direct publishing** on each package's trusted publisher (recommended). Ordering works as above.
- **Stage everything, approve level by level.** The run stages all packages, checking siblings against the plan rather than the registry, and lists approvals in level order. npm's batch approval takes up to 100 versions with one 2FA prompt, but each version succeeds or fails independently with no rollback, so a batch is only safe within one level.
- **Wait for approval in the workflow at each level.** Holds a runner while waiting; fragile.

##### First release

A package must exist on npm before it can have a trusted publisher. For a set of new packages: get placeholders for all of them from `#nodejs-maintainers`, register the caller workflow as trusted publisher for each, then run `release` with `packages: all` within the 2-day window. Levels apply as usual; the placeholders' order doesn't matter.

#### Release config (`.github/npm-release.json`)

The file is committed and reviewed like code, but it's **written by a tool and checked in CI**, never kept up to date by hand alone. Every fact in it comes from the package manager or from build output; nothing is inferred from reading source files.

**Contents:**

```json
{
  "packagesRoot": "packages",
  "exclude": ["@salesforce/apex-language-server-extension-api"],
  "maxLevels": 4,
  "packages": {
    "@salesforce/apex-lsp-shared": {
      "path": "packages/apex-lsp-shared",
      "bundles": []
    },
    "@salesforce/apex-lsp-parser-ast": {
      "path": "packages/apex-parser-ast",
      "bundles": []
    },
    "@salesforce/apex-lsp-client": {
      "path": "packages/apex-lsp-client",
      "bundles": []
    },
    "@salesforce/apex-ls": {
      "path": "packages/apex-ls",
      "bundles": [
        "@salesforce/apex-lsp-compliant-services",
        "@salesforce/apex-lsp-parser-ast",
        "@salesforce/apex-lsp-shared"
      ]
    }
  }
}
```

| Field                                  | Maintained by  | Notes                                                                                                                                                                                                                                                  |
| -------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `packagesRoot`, `exclude`, `maxLevels` | Hand           | Policy, which no tool can know. The generator keeps them as they are.                                                                                                                                                                                  |
| `packages.<name>.path`                 | Generated      | Every public package, from the package manager's workspace list                                                                                                                                                                                        |
| `packages.<name>.bundles`              | Generated      | Detected from build output (below).                                                                                                                                                                                                                    |
| `packages.<name>.bundlesOverride`      | Hand, optional | `{ "add": [...], "remove": [...], "reason": "..." }` for cases detection gets wrong, such as code loaded at runtime from a file the source maps don't cover. A missing `reason` fails the check. The planner uses `bundles` with the override applied. |

Runtime edges and levels are **not** stored. The package manager's manifests already hold them, and storing a copy would only invite drift. The plan computes them on each run, and the PR job summary shows them.

**Where each fact comes from:**

| Fact                                             | npm                                                                                  | Yarn 1                                        | Yarn Berry                       | pnpm                                            |
| ------------------------------------------------ | ------------------------------------------------------------------------------------ | --------------------------------------------- | -------------------------------- | ----------------------------------------------- |
| Workspace packages and their sibling edges       | `npm query .workspace --json`                                                        | `yarn workspaces info --json`                 | `yarn workspaces list --json -v` | `pnpm list -r --only-projects --json --depth 0` |
| Files each package ships                         | `npm pack --dry-run --json`                                                          | `npm pack --dry-run --json` (same file rules) | `yarn pack --dry-run --json`     | `pnpm pack --dry-run --json`                    |
| Which shipped files are entry points             | `exports`, `main`, `module`, `browser`, `bin` in the manifest (all package managers) |                                               |                                  |                                                 |
| Which workspace packages an entry point contains | Build output, below (all package managers)                                           |                                               |                                  |                                                 |

**Bundle detection**, after `<pm> run build`:

1. For each public package, take the shipped JavaScript files that its entry points resolve to.
2. Read the bundler's record of its inputs for those files:
   - **source maps** (`<file>.map`, `sources`), which esbuild, Rollup, webpack and tsup all write; or
   - **esbuild's metafile** (`inputs`), if the build writes one (this repo's `apex-ls` config already sets `metafile: true` but doesn't save it).
3. Map each input path to the workspace package whose folder contains it. Every workspace package other than the package itself is a bundle edge. Paths under `node_modules` are ignored.
4. An entry point with neither a source map nor a metafile is an error. Unreadable build output means "unknown", never "nothing bundled".

Results in this repo today:

- **`apex-ls`:** the `dist/*.map` files list `apex-lsp-shared`, `apex-parser-ast` and `lsp-compliant-services`, and not `esbuild-presets`.
- **`apex-lsp-client`:** its `dist/` maps also list `apex-lsp-shared`, but `exports` point at `out/` (plain `tsc` output), so step 1 leaves them out. That's one more reason to stop shipping that `dist/`.

**Commands**, wired as package scripts in each repo so they run with its package manager:

| Script                        | Runs                    | Does                                                                                                                                                                                                                          |
| ----------------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `release:config`              | after `build`           | Writes `.github/npm-release.json`: adds new public packages, removes ones that became private or were deleted, refreshes `bundles`. Keeps the hand-maintained fields, and writes stable output (sorted keys, Prettier style). |
| `release:config:check` (lint) | after `build`, in PR CI | Regenerates in memory and compares with the committed file, then runs the checks below. Exits non-zero with one line per problem and the fix (usually "run `<pm> run release:config`").                                       |

In this repo these would be Wireit scripts that depend on the `bundle` scripts of the public packages, so a stale build can't produce a wrong answer. The check runs in the [publish-readiness check](#4-publishability-contract-per-repo) job, which already builds and packs.

**What the check fails on:**

| Problem                                                                                   | Why it matters                                                                                                                                                     |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `bundles` differs from what the build contains                                            | Under-release if one is missing: shipped code changes but its package isn't released. Over-release if one is extra. Use `bundlesOverride` for intended differences |
| A public package is missing from `packages`, or `packages` lists a private or missing one | It would be skipped, or the release would fail                                                                                                                     |
| A package is both in `bundles` and a runtime dependency                                   | Users install code they already have, and it may be a second copy                                                                                                  |
| A private package is a runtime dependency of a public one                                 | It can't be installed (R4)                                                                                                                                         |
| A runtime cycle, or more levels than `maxLevels`                                          | The workflow can't order the release                                                                                                                               |
| An `exclude` entry isn't a workspace package                                              | Probably a typo or a rename                                                                                                                                        |
| An entry point has no source map or metafile                                              | Bundles can't be checked                                                                                                                                           |

**Where the tool lives.** It shares the planner's code (workspace list, edges, levels), so both ship together. Initially that's this repo's `npm-release.mjs`, with new `config` and `config --check` commands. Once proven, they could move into `sf-release` (for example `npm:workspace:config [--check]`, alongside a planning command used by `npm-workspace-release.yml`), the tool `npmPublish.yml` already installs.

### 4. Publishability contract (per repo)

Each repo declares which packages are public; every other package, including the root, is `"private": true`. Each public package needs:

- `repository.url` and `repository.directory` matching the repo;
- a `files` list that ships only build output, and `exports`/`main`/`types` pointing at files that exist after the build;
- `publishConfig.access: "public"`;
- no private package in `dependencies`, `optionalDependencies` or `peerDependencies` (`devDependencies` are fine), and no private package imported by its shipped `.d.ts` files;
- bounded ranges for siblings (`workspace:^` or `^1.2.3`), not `"*"`. Prefer `workspace:^` over `workspace:*`: an exact pin forces a re-release of every dependent whenever the dependency changes;
- bundled workspace packages in `devDependencies` and the `bundles` config, not in `dependencies`.

A public package that needs private code either **bundles** it (the private package moves to `devDependencies`; types need a declaration bundler such as API Extractor) or **publishes** it. Bundling suits code used by one package, with no shared state and not in its types. Publishing suits code shared by several packages, holding state, or appearing in their types.

A **publish-readiness check** in each repo's PR CI packs every public package and runs the tarball check offline (siblings must be public instead of on the registry), plus the `.d.ts` check and a size limit. This could ship as a shared action next to the workflow.

## Rollout

In order; each step is useful on its own:

1. **`npmPublish.yml` fixes (G3, G4).** Small bug fixes that help today's callers, including `salesforcedx-vscode` and this repo's extension API.
2. **`sf-release --tarball`, the signing prepare step and the tarball check (G1, G2)**, released as a minor version of `plugin-release-management`, then the pack step in `npmPublish.yml`. Callers that don't use the new path see no change.
3. **`npm-workspace-release.yml` (G5–G7)**, first used by this repo, then `salesforcedx-vscode` (replacing five per-package workflows) and `mcp`.
4. **Token migrations (G8):** `mcp` and `lightning-language-server` move to the shared workflow with trusted publishing before token publishing ends, and this repo's paired hotfix flow calls `npmPublish.yml` with `tarballArtifact`.

Owners: the Platform CLI team for `sf-release` and `npmPublish.yml`. `npm-workspace-release.yml` could start in this repo and move to `salesforcecli/github-workflows` once it's proven.

## Plan for this repo

1. **pnpm version pin.** PR #901 sets `packageManagerVersion: ''` in `publish-extension-api.yml` (and `package-manager-version: ''` in `automerge.yml`, `promote-stable.yml` and `manual-publish.yml`), so they follow the root `packageManager` field. Approved; waiting to merge.
2. **Finish the public set.** Working assumption: `apex-lsp-shared`, `apex-lsp-parser-ast`, `apex-lsp-client`, `apex-ls` and `apex-language-server-extension-api` are public.
   - **`apex-ls`:** move `@salesforce/apex-lsp-compliant-services`, `@salesforce/apex-lsp-parser-ast` and `@salesforce/apex-lsp-shared` from `dependencies` to `devDependencies`, list them in its `bundles` config, and add a `files` list (`dist`, `README.md`) to cut the 475 MB tarball. Check that the remaining runtime dependencies match what `dist/` leaves external.
   - **Sibling specs:** change runtime `workspace:*` to `workspace:^` in `apex-lsp-client` and `apex-lsp-parser-ast`.
   - Mark `apex-lsp-vscode-extension` and the root `private`.
   - Drop `dist` from `apex-lsp-client`'s `files` unless consumers need the bundle; it adds 6 MB of unused bundles and source maps.
   - Update the READMEs: `apex-lsp-shared`, `apex-lsp-parser-ast`, `apex-lsp-client` and `apex-ls` are published; `lsp-compliant-services`, `apex-lsp-testbed` and `esbuild-presets` are not.
3. **Add the publish-readiness check** to CI, including `release:config:check`. Generate `.github/npm-release.json` with `pnpm run release:config` and commit it.
4. **Replace `release-npm.yml`** with a thin caller of `npm-workspace-release.yml`, keeping the file name, since trusted publishers are registered against it. Exclude `apex-language-server-extension-api`, which stays on `publish-extension-api.yml` because its version follows the extension.
5. **First publish** of `apex-lsp-shared`, `apex-lsp-parser-ast`, `apex-lsp-client` and `apex-ls` (none is on npm yet: `npm view` returns `E404`) through the OSS request and placeholder process, then one `packages: all` run (see [First release](#first-release)).
6. **Paired hotfix through `npmPublish.yml`** (below), before token publishing ends.

### Paired hotfix through `npmPublish.yml`

The pairing stays in this repo's workflows. Only the npm publish moves to the shared tools, once `npmPublish.yml` accepts `tarballArtifact`.

**Stays as it is (`paired-hotfix-release.yml`):**

- `verify-source`: the operator chooses the API version and channel; the job packs with `pnpm --filter … pack`, records the SHA-256 and uploads `paired-api-candidate-<run_id>`.
- `package-extension`, `verify-pair`, `marketplace-guard`, `api-version-guard`: build the VSIX and check that the pair matches, before anything is published.
- `publish-extension` and `verify-host-publication`: the API is published only after the paired extension is on the Marketplace.
- `record-api-release-tag`: tags `apex-language-server-extension-api-v<version>` at the paired source SHA, and reuses the tag if it already points there.

**Changes:**

| Job                            | Today                                                                                    | After                                                                                                                                                                                                                              |
| ------------------------------ | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `publish-api`                  | Checksum and 404 check, then `publish-paired-api.mjs` (`npm publish <tgz>`, `NPM_TOKEN`) | Calls `npmPublish.yml` with `tarballArtifact: paired-api-candidate-${{ github.run_id }}`, `tarballSha256`, `expectedName`, `expectedVersion`, `tag: <channel>`, `trustedPublishing: true`, `ctc: false`. Grants `id-token: write`. |
| `record-api-publication` (new) | Was the last step of `publish-api`                                                       | Reads `npmPublish.yml`'s `version` and `integrity` outputs, writes `npmVerification` into the release metadata and uploads it, as today.                                                                                           |
| `record-api-release-tag`       | Needs `publish-api`                                                                      | Needs `record-api-publication`; otherwise unchanged.                                                                                                                                                                               |

**`resume-paired-hotfix-api.yml`:** `verify-prior-pair` already re-uploads the original run's candidate under the current run ID. Its `publish-api` calls `npmPublish.yml` the same way. If the first run had actually published, `npmPublish.yml` sees the version with matching integrity and succeeds without publishing, as `PUBLISH_IF_MISSING` does today. A different integrity fails.

**What `publish-paired-api.mjs` does today, and where it goes:**

| Today                                                                          | After                                                     |
| ------------------------------------------------------------------------------ | --------------------------------------------------------- |
| SHA-256 matches the recorded metadata                                          | `tarballSha256` check in `npmPublish.yml`                 |
| Only HTTP 404 permits publishing                                               | "Already published" check (`E404` only)                   |
| `npm publish <tgz> --tag <channel> --ignore-scripts`                           | `sf-release --tarball` (tarball publishes run no scripts) |
| Version, dist-tag and SHA-512 integrity match after publishing; up to 6 checks | Publish verification in `sf-release --tarball`            |
| Existing version with matching integrity counts as success (resume)            | The same                                                  |

The script can then be deleted.

**Trusted publishers** to register for `@salesforce/apex-language-server-extension-api`, alongside `publish-extension-api.yml`: `paired-hotfix-release.yml` and `resume-paired-hotfix-api.yml`. `NPM_TOKEN` is then no longer needed for this package.

**The API version stays paired.** Choosing the version, building the VSIX, checking the pair, ordering host before API, and tagging all stay in this repo. The shared workflow only receives a checked tarball and a version it must match.

The prototype on `ph/W-25318394-fix-npm-release-workflow` (`npm-release.mjs`) is the reference for the new pieces: dependency ordering, sibling updates, the tarball checks, and tagging after a partial publish. It's retired once `npm-workspace-release.yml` is in use.

### Current state

**Decisions (W-25318394):**

- **Internal only:** `esbuild-presets`, `apex-lsp-testbed` and `lsp-compliant-services` are `"private": true`. None was ever published.
- **Public:** `apex-lsp-shared` and `apex-lsp-client` are no longer private (reversing #805) and have `publishConfig.access: "public"`. `apex-lsp-shared` gained a `files` list (`out`, `README.md`).

| Package                                                         | `private`        | Status                                                                                                                                                                                                                                            |
| --------------------------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apex-language-server-extension-api`                            | no               | On npm; published by `publish-extension-api.yml`.                                                                                                                                                                                                 |
| `apex-lsp-shared`                                               | no (W-25318394)  | Packs cleanly: 176 files, 288 KB, no internal dependencies.                                                                                                                                                                                       |
| `apex-lsp-client`                                               | no (W-25318394)  | Packs cleanly; `workspace:*` on `apex-lsp-shared` becomes `1.0.0`. 6 MB because of the unused `dist/`.                                                                                                                                            |
| `apex-parser-ast`                                               | no               | Public (working assumption). Qualifies now that `apex-lsp-shared` is public. Its bundled `dist/package.json` lists `workspace:*` and `dist/index.d.ts` has broken paths; `exports` uses `out/`, so these don't ship.                              |
| `apex-ls`                                                       | no               | Public (working assumption). Blocked until its internal packages move to `devDependencies` (plan step 2): it depends on the private `lsp-compliant-services`. Ships a fully bundled `dist/` with no types. No `files` list (about 475 MB packed). |
| `lsp-compliant-services`, `esbuild-presets`, `apex-lsp-testbed` | yes (W-25318394) | Internal only.                                                                                                                                                                                                                                    |
| `apex-lsp-vscode-extension`                                     | no               | Ships as a VSIX. Should be private.                                                                                                                                                                                                               |
| root `@salesforce/apex-language-server`                         | no               | Should be private.                                                                                                                                                                                                                                |

**Consumer check:** both new public tarballs installed with npm into an empty project. `require` works, and a strict `tsc` build importing `@salesforce/apex-lsp-shared`, `@salesforce/apex-lsp-client` and `@salesforce/apex-lsp-client/browser` passes. Without `skipLibCheck`, the only errors come from third-party `vscode-jsonrpc` and `vscode-languageclient` declarations.

## Alternatives considered

| Alternative                                                    | Why not chosen                                                                                                                                                         |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sf-release --package-manager <pm>` (pack inside `sf-release`) | Puts package-manager knowledge into a tool that has none, duplicating the branch `npmPublish.yml` already has. It doesn't help flows that pack once and publish later. |
| `sf-release --pack-command "<cmd>"`                            | Keeps the branch in the workflow and the signing order, but `sf-release` still packs at publish time, so it can't publish a pinned, checksum-verified tarball.         |
| `--tarball` without signing                                    | Simplest, but CLI plugins may need signing even when published from a monorepo.                                                                                        |
| release-please (manifest mode)                                 | Adds a release PR, while every current flow commits the bump directly. Replaces `conventional-changelog-action`, which already handles per-package versions.           |
| Separate publish step bypassing `sf-release`                   | Loses code signing and change cases, and duplicates what `sf-release` already does.                                                                                    |
| The prototype (`npm-release.mjs`) as the whole solution        | pnpm only, about 600 lines owned by one repo, and bypasses the shared tools. Its logic feeds the new pieces instead.                                                   |
| Changesets, Lerna, Nx Release, multi-semantic-release          | New tools and contributor habits; Changesets doesn't use Conventional Commits.                                                                                         |
| One workflow per package (`salesforcedx-vscode` today)         | No release order, sibling updates or retry; G5–G7 remain.                                                                                                              |

## Open questions

1. Confirm the working assumption that `apex-parser-ast` and `apex-ls` are public.
2. Can `conventional-changelog-action` run several times in one job with `skip-commit` and `skip-tag`, leaving all changes for one commit? Needs a spike; the fallback is computing versions with the prototype's logic and passing them to the action through its `pre-changelog-generation` hook.
3. Is the re-release policy right: exact pins always re-release, caret ranges only on a major, dependency-only re-releases are patches?
4. ~~Does a matrix with `max-parallel: 1` run in order?~~ Resolved: publishing uses one job per level instead (see [Publishing by level](#publishing-by-level)). Remaining question: is four levels enough as a fixed maximum?
5. Will the Platform CLI team take the `sf-release` and `npmPublish.yml` changes, and own `npm-workspace-release.yml` later?
6. Should the signing prepare step be a flag on `npm:package:release` or a separate command? A separate command is clearer; a flag keeps one entry point.
7. Should Yarn 1 callers move to the pack-first path by default once it's proven, so all callers get the tarball check?
8. Should the `salesforcedx-vscode` owners be told now about `playwright-vscode-ext` (three versions tagged but not published, and a `"*"` dependency on a package that isn't on npm)?
9. ~~Should `bundles` be declared in a config file or derived from the bundler's metafile?~~ Resolved: a committed config file, generated from build output and checked in CI (see [Release config](#release-config-githubnpm-releasejson)). Remaining question: are source maps enough for every repo, or should `metafile` output be required where builds don't ship source maps?
10. Do any packages' trusted publishers allow only `npm stage publish`? If so, decide between enabling direct publishing and level-by-level approval.
11. For `tarballArtifact`, should `npmPublish.yml` also accept an artifact from another run (`run-id` plus a token), so resume workflows needn't re-upload? Re-uploading keeps the shared workflow simpler and its permissions narrower.

## Sources

- Shared tooling: `salesforcecli/github-workflows` `.github/workflows/npmPublish.yml`, `create-github-release.yml`, `vscode-publish-extensions.yml` and `packUploadWindows.yml` at `7a73e066`; `.github/actions/setupNodeAndInstall/action.yml`; `.github/scripts/ext-change-detector.ts`; commit `7706d946`. `salesforcecli/plugin-release-management` 6.1.50 (`52a59e00`): `src/commands/npm/package/release.ts`, `src/repository.ts`, `src/codeSigning/packAndSign.ts`, `src/codeSigning/SimplifiedSigning.ts`; commits `104df95`, `c2a8348`.
- Signing callers: GitHub code search of `salesforcecli` and `forcedotcom` for `npmPublish.yml` callers (91 workflow files, 2026-12-15; code search returns at most 100 results per query). `salesforcecli/cli` `.github/workflows/create-cli-release.yml` and `get-signed-from-stampy.yml`; `salesforcecli/plugin-trust` `src/shared/installationVerification.ts`.
- `pnpm/action-setup` v4.4.0: `src/install-pnpm/run.ts`. This repo: PR #901, run `46656774307`.
- `conventional-changelog-action`: <https://github.com/TriPSs/conventional-changelog-action> (`action.yml`: `git-path`, `tag-prefix`, `version-file`, `skip-commit`, `skip-tag`, `pre-changelog-generation`).
- `salesforcedx-vscode`: `.github/workflows/publishSoqlCommon.yml`, `publishPlaywrightVscodeExt.yml` (failed run for `4660b703`, 2026-12-02); `packages/playwright-vscode-ext/package.json`; npm `@salesforce/playwright-vscode-ext` dist-tags.
- Trusted publishing: <https://docs.npmjs.com/trusted-publishers>, <https://docs.npmjs.com/cli/v11/commands/npm-trust>, <https://docs.npmjs.com/staged-publishing>.
- Tokens: <https://github.blog/changelog/2025-12-09-npm-classic-tokens-revoked-session-based-auth-and-cli-token-management-now-available/>, <https://docs.npmjs.com/about-access-tokens>, <https://github.blog/changelog/2026-12-14-npm-ending-bypass-2fa-direct-publishing-feb-28-2027-whats-next-ga/>.
- npm CLI: <https://github.com/npm/cli/blob/latest/lib/commands/publish.js>, <https://github.com/npm/cli/blob/latest/lib/utils/oidc.js>.
- Yarn: <https://classic.yarnpkg.com/en/docs/workspaces>, <https://yarnpkg.com/features/workspaces>, <https://yarnpkg.com/cli/pack>.
- pnpm: <https://pnpm.io/workspaces>, <https://pnpm.io/cli/pack>, <https://github.com/pnpm/pnpm/releases/tag/v12.23.0>.
- GitHub: <https://docs.github.com/en/actions/sharing-automations/reusing-workflows#nesting-reusable-workflows>.
- Internal: Platform CLI canvas "Migrating to NPM trusted publishing"; T&P Docs "Publish Your Own Data SDK Extension".
