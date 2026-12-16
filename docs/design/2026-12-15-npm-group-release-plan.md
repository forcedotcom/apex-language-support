# Publishing this repo's npm packages as a group

> **Status (2026-12-15):** Steps 1–5 implemented on `ph/W-25318394-fix-npm-release-workflow`; steps 6–7 (first publish, steady state) pending. Work item W-25318394.
> **Scope:** this repo only. The cross-repo design is [Releasing npm packages from JavaScript monorepos](2026-12-15-monorepo-npm-release-design.md). This plan builds the parts of that design another repo would reuse, starting here, with nothing in the shared tools changed first.

## Goal

Publish `@salesforce/apex-lsp-shared`, `@salesforce/apex-lsp-parser-ast`, `@salesforce/apex-lsp-client` and `@salesforce/apex-ls` to npm in one release run:

- **Independent versions.** Each package's version comes from the Conventional Commits that affect it.
- **Released together, level by level.** One run releases every package that needs it. Packages are published in levels: a level starts only when the packages it needs are on npm.
- **Reusable as built.** Dependency discovery, the release file, the planner and the level-by-level workflow are generic. Another repo adopts them by generating its own release file and calling the same workflow.
- **No changes to shared tooling first.** Nothing in `salesforcecli/github-workflows` or `plugin-release-management` has to change before this works.

`@salesforce/apex-language-server-extension-api` stays on `publish-extension-api.yml` and the paired hotfix flow, because its version follows the extension.

## Historical starting point

**Before implementation on branch `ph/W-25318394-fix-npm-release-workflow`:**

- `.github/workflows/release-npm.yml`: manual dispatch, with `plan`, `build` and `publish` jobs.
- `.github/scripts/npm-release.mjs` (about 630 lines) with `plan`, `prepare`, `pack`, `publish` and `tag` commands, and `test-npm-release.mjs` (43 tests).
- `package.json` changes: `esbuild-presets`, `apex-lsp-testbed` and `lsp-compliant-services` are private; `apex-lsp-shared` and `apex-lsp-client` are public.

| Capability                                                                                   | Prototype                                                                  |
| -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Version per package from Conventional Commits since its `<name>-v<version>` tag              | Done                                                                       |
| Packs with pnpm and rejects tarballs with `workspace:`, `catalog:`, `link:` or `file:` specs | Done                                                                       |
| Skips versions already on npm; tags only what reached npm; tag step can be rerun             | Done                                                                       |
| Dependency discovery                                                                         | Partial: reads `packages/*/package.json` directly, `workspace:` specs only |
| Release file with the discovered graph, generated and checked                                | **Missing**                                                                |
| Releases dependents and packages that bundle changed code                                    | **Missing**                                                                |
| Publishing level by level                                                                    | **Missing**: one job, one package at a time                                |
| Integrity check after publishing                                                             | **Missing**                                                                |
| Repo-specific values (excluded packages, package manager) outside the script                 | **Missing**: hard-coded                                                    |

## The group

| Package               | Folder                     | Runtime workspace dependencies | Bundles                                                                           | Level |
| --------------------- | -------------------------- | ------------------------------ | --------------------------------------------------------------------------------- | ----- |
| `apex-lsp-shared`     | `packages/apex-lsp-shared` | —                              | —                                                                                 | 0     |
| `apex-ls`             | `packages/apex-ls`         | — (after step 1)               | `apex-lsp-compliant-services` (private), `apex-lsp-parser-ast`, `apex-lsp-shared` | 0     |
| `apex-lsp-parser-ast` | `packages/apex-parser-ast` | `apex-lsp-shared`              | —                                                                                 | 1     |
| `apex-lsp-client`     | `packages/apex-lsp-client` | `apex-lsp-shared`              | —                                                                                 | 1     |

- **Runtime** dependencies must be on npm before the dependent is published. They set the order.
- **Bundled** packages are compiled into the dependent's build. They decide whether it needs a release, not the order. `apex-ls`'s bundles come from the source maps in `packages/apex-ls/dist/`, which list inputs from `apex-lsp-shared`, `apex-parser-ast` and `lsp-compliant-services`, and none from the build tool `esbuild-presets`.

None of the four is on npm yet (`npm view` returns `E404`).

## Components

| Component                                                     | Kind                                                                           | Generic or repo-specific                                                                          |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| `.github/npm-release.json`                                    | Committed file                                                                 | Repo-specific content, generic format                                                             |
| `.github/scripts/npm-release.mjs`                             | Script: `config`, `readiness`, `plan`, `prepare`, `pack`, `publish-one`, `tag` | Generic. Package-manager specifics behind one adapter per package manager                         |
| `.github/workflows/npm-workspace-release.yml`                 | Reusable workflow (`workflow_call`)                                            | Generic: plan, build, publish level by level, tag                                                 |
| `.github/workflows/npm-publish-tarball.yml`                   | Reusable workflow (`workflow_call`)                                            | Generic: publish one checked tarball. Matches the planned `npmPublish.yml` `tarballArtifact` mode |
| `.github/workflows/release-npm.yml`                           | Caller (`workflow_dispatch`)                                                   | Repo-specific: inputs and secrets only. Registered as the trusted publisher                       |
| `release:config`, `release:config:check`, `release:readiness` | Root package scripts (Wireit)                                                  | Repo-specific wiring of the generic commands                                                      |

## Plan

Each step can be reviewed and merged on its own.

### Step 1: Make the four packages publishable

`package.json` changes only, plus the lockfile.

| Package                     | Change                                                                                                                                                                                                                                                        |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apex-ls`                   | Move the three `@salesforce/apex-lsp-*` packages from `dependencies` to `devDependencies`. Add `files: ["dist/*.js", "README.md"]` and `publishConfig.access: "public"`. Check that the remaining `dependencies` are what the esbuild config leaves external. |
| `apex-lsp-parser-ast`       | `workspace:*` → `workspace:^` for `apex-lsp-shared`. Add `publishConfig.access: "public"`.                                                                                                                                                                    |
| `apex-lsp-client`           | `workspace:*` → `workspace:^` for `apex-lsp-shared`. Drop `dist` from `files`: `exports` use `out/`, and `dist/` adds 6 MB.                                                                                                                                   |
| `apex-lsp-vscode-extension` | `"private": true` (it ships as a VSIX).                                                                                                                                                                                                                       |
| root                        | `"private": true`.                                                                                                                                                                                                                                            |
| READMEs                     | The four are published; `lsp-compliant-services`, `apex-lsp-testbed` and `esbuild-presets` are internal. Conflicts with PR #902; whichever merges second reconciles.                                                                                          |

- **Why `workspace:^`:** pnpm publishes `workspace:*` as an exact version, so every `apex-lsp-shared` release would force releases of `client` and `parser-ast`. With `workspace:^` they need one only when `apex-lsp-shared` has a major version.
- **`apex-ls` source maps:** `dist/` is 161 MB, of which 110 MB is four `.js.map` files. Shipping only `.js` gives about 58 MB unpacked. Discovery reads the maps from the build output, not the tarball.

**Done when:** each package packs with `pnpm pack`, and a scratch project installs all four tarballs with npm. It must import every `exports` entry and pass a strict `tsc` build against the three packages with types.

### Step 2: Dependency discovery and the release file

A new `config` command generates `.github/npm-release.json` from what the package manager and the build report. Nothing is inferred from reading source files.

**Discovery**, through a package-manager adapter (pnpm implemented; others fail with "not supported yet"):

| Fact                                    | Source (pnpm)                                                                                                                                                               | Other package managers, when added                                                                              |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Workspace packages: name, path, private | `pnpm list -r --only-projects --json --depth 0`                                                                                                                             | `npm query .workspace --json`, `yarn workspaces info --json` (Yarn 1), `yarn workspaces list --json -v` (Berry) |
| Sibling specs by field                  | Each listed package's `package.json`: `dependencies`, `optionalDependencies`, `peerDependencies`, `devDependencies`. `pnpm list` reports links, not the `workspace:^` spec. | Same                                                                                                            |
| Files each package ships                | `pnpm pack --dry-run --json`                                                                                                                                                | `npm pack --dry-run --json`, `yarn pack --dry-run --json` (Berry)                                               |
| Entry points                            | `exports`, `main`, `module`, `browser`, `bin`, resolved against shipped files                                                                                               | Same                                                                                                            |
| Bundled workspace packages              | `sources` in each entry point's `.map`, mapped to the workspace folder holding each file; `node_modules` ignored. An entry point without a map is an error                  | Same, or esbuild's `metafile`                                                                                   |

**Release file** (generated except where noted):

```json
{
  "packageManager": "pnpm",
  "exclude": ["@salesforce/apex-language-server-extension-api"],
  "maxLevels": 4,
  "packages": {
    "@salesforce/apex-lsp-shared": {
      "path": "packages/apex-lsp-shared",
      "dependsOn": {},
      "bundles": [],
      "level": 0
    },
    "@salesforce/apex-ls": {
      "path": "packages/apex-ls",
      "dependsOn": {},
      "bundles": [
        "@salesforce/apex-lsp-compliant-services",
        "@salesforce/apex-lsp-parser-ast",
        "@salesforce/apex-lsp-shared"
      ],
      "level": 0
    },
    "@salesforce/apex-lsp-parser-ast": {
      "path": "packages/apex-parser-ast",
      "dependsOn": {
        "@salesforce/apex-lsp-shared": {
          "field": "dependencies",
          "spec": "workspace:^"
        }
      },
      "bundles": [],
      "level": 1
    },
    "@salesforce/apex-lsp-client": {
      "path": "packages/apex-lsp-client",
      "dependsOn": {
        "@salesforce/apex-lsp-shared": {
          "field": "dependencies",
          "spec": "workspace:^"
        }
      },
      "bundles": [],
      "level": 1
    }
  }
}
```

| Field                                    | Maintained by  | Meaning                                                                                                             |
| ---------------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------- |
| `packageManager`, `exclude`, `maxLevels` | Hand           | Policy. `exclude` lists packages released elsewhere. `maxLevels` matches the level jobs in the workflow.            |
| `packages.<name>.path`                   | Generated      | Every public package not excluded                                                                                   |
| `packages.<name>.dependsOn`              | Generated      | Runtime edges to workspace packages, with field and spec. Excluded packages appear too; they must already be on npm |
| `packages.<name>.bundles`                | Generated      | Workspace packages compiled into its entry points, private ones included                                            |
| `packages.<name>.level`                  | Generated      | 0 with no runtime edge to a released package, otherwise one more than its highest dependency                        |
| `packages.<name>.bundlesOverride`        | Hand, optional | `{ "add": [], "remove": [], "reason": "" }` for what detection gets wrong; `reason` required                        |

The graph is stored so that a change to it shows up in the PR diff. For example, if a commit adds a runtime dependency that moves `apex-lsp-client` to level 2, the change in `.github/npm-release.json` makes that visible to the reviewer.

**Commands**, as root Wireit scripts that depend on the public packages' `bundle` scripts, so they never read a stale build:

| Script                 | Command                          | Does                                                                                                   |
| ---------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `release:config`       | `npm-release.mjs config`         | Writes the file. Keeps hand-written fields; sorted keys; Prettier style.                               |
| `release:config:check` | `npm-release.mjs config --check` | Changes nothing. Fails with one line per problem and its fix, usually "run `pnpm run release:config`". |

**`--check` fails when:**

- the generated content differs from the committed file;
- a public package has a runtime dependency on a private package (R4 in the cross-repo design);
- a package is both bundled and a runtime dependency;
- there's a runtime cycle, or more levels than `maxLevels`;
- an `exclude` entry isn't a workspace package;
- an entry point has no source map;
- a `bundlesOverride` has no `reason`.

**Done when:** `release:config` produces the file above; tests cover discovery against fixture workspaces (including a cycle and a private runtime dependency); `--check` passes on a clean build and fails after removing a `bundles` entry by hand.

### Step 3: Planner

`plan` reads the release file, not the manifests, and produces the run's plan.

1. **Direct changes.** For each package, Conventional Commits since its latest `<name>-v<version>` tag that touch its `path` or any `bundles` folder. A commit in `lsp-compliant-services` therefore releases `apex-ls`.
2. **Dependents.** For each package being released, each package whose `dependsOn` names it is added when its spec no longer covers the new version:
   - `workspace:^` only for a major;
   - `workspace:~` for a minor or major;
   - an exact version always.

   Added releases are patches, unless a peer dependency's major makes them a major. The step repeats until nothing more is added.

3. **Run levels.** Within the run, a package's level is one more than the highest level of its `dependsOn` packages that are also in the run. Dependencies not in the run must already be on npm at a version the spec accepts.
4. **Checks:** no tag exists for any new version, and no new version is on npm.

**Plan output** (`npm-release/plan.json` and job outputs `level-0` … `level-3`, each a JSON array):

```json
{
  "name": "@salesforce/apex-lsp-client",
  "version": "1.0.1",
  "tag": "apex-lsp-client-v1.0.1",
  "reason": "dependency @salesforce/apex-lsp-shared 2.0.0",
  "path": "packages/apex-lsp-client"
}
```

The job summary shows each package, its level, bump and reason.

**Done when:** tests cover each rule above, including dependents of dependents and a bundled private package.

### Step 4: Level-by-level workflow

Split the prototype workflow into a thin caller and two reusable workflows.

```text
release-npm.yml (workflow_dispatch; trusted publisher)
└── npm-workspace-release.yml (workflow_call)
    ├── plan
    ├── build             pack all, upload tarballs + SHA-256s + release commit
    ├── publish-level-0   matrix over level-0 → npm-publish-tarball.yml
    ├── publish-level-1   matrix over level-1 → npm-publish-tarball.yml
    ├── publish-level-2   …
    ├── publish-level-3   …
    └── tag               tags what reached npm
```

**`npm-workspace-release.yml`:**

| Job               | Needs                          | Runs when                                                                       | Permissions                         |
| ----------------- | ------------------------------ | ------------------------------------------------------------------------------- | ----------------------------------- |
| `plan`            | —                              | always                                                                          | `contents: read`                    |
| `build`           | `plan`                         | the plan has releases                                                           | `contents: read`                    |
| `publish-level-N` | `build`, `publish-level-(N-1)` | `always() && needs.build.result == 'success' && level-N != '[]'`; not a dry run | `id-token: write`, `contents: read` |
| `tag`             | all level jobs                 | `always() && needs.build.result == 'success'`; not a dry run                    | `contents: write`                   |

- **Within a level**, packages publish in parallel (`strategy.matrix` over `fromJSON(level-N)`, `fail-fast: false`). The `if` guard skips empty levels, since a matrix over `[]` is an error.
- **Between levels**, each job ends only once its versions are visible on npm, so the next level can rely on them.
- **A failure blocks only what needs it.** Level jobs run even if an earlier level partly failed. Each package's publish refuses to start if a runtime dependency in its tarball isn't on npm. So if `apex-ls` fails, `apex-lsp-parser-ast` and `apex-lsp-client` still publish.
- **Build once.** `build` writes the planned versions, builds, tests, runs `release:config:check`, packs every tarball and records each SHA-256. Packing after all versions are written matters: pnpm fills in a sibling's version from the workspace at pack time.
- **One run at a time:** a `concurrency` group in the caller, `cancel-in-progress: false`.

**`npm-publish-tarball.yml`** (one package):

| Input                               | Meaning                                          |
| ----------------------------------- | ------------------------------------------------ |
| `tarball-artifact`, `tarball-file`  | The `build` job's artifact and the file in it    |
| `tarball-sha256`                    | Checked first, with `sha256sum --check --strict` |
| `expected-name`, `expected-version` | Compared with the tarball's `package.json`       |
| `dist-tag`                          | npm dist-tag                                     |

Steps: download, check the checksum and manifest, check every runtime dependency is on npm, skip if the version is already on npm with the same integrity (fail if the integrity differs), `npm publish <tgz> --provenance --ignore-scripts`, then wait until the version, dist-tag and integrity match. It doesn't install the workspace, so no dependency install script runs with publish permissions.

**Trusted publishing:** npm checks the top-level workflow, `release-npm.yml`, even when the publish runs in a nested reusable workflow. Only `release-npm.yml` is registered.

**`tag` job:** tags every planned package that's on npm with the expected integrity, on the release commit, as the prototype does. It reruns safely. Packages that didn't reach npm stay untagged, so the next `changed` run plans them again.

**Done when:** a dry run shows the levels in the summary, and a test in a scratch scope publishes two levels and recovers from a failure in level 0 by rerunning the failed jobs.

### Step 5: CI publish-readiness check

A `ci.yml` job on pull requests that touch `packages/**`, `pnpm-lock.yaml`, `.github/npm-release.json` or the release files:

1. build with the existing `bundle` scripts;
2. `pnpm run release:config:check`;
3. `plan` with `packages: all`, then `pack`, and run the tarball checks;
4. install the tarballs into a scratch project and import each entry point;
5. `node --test .github/scripts/test-npm-release.mjs`;
6. fail if a tarball is more than twice its size on `main`.

It needs no secrets.

### Step 6: First publish

1. **OSS request** for the four packages (manager, VP and legal approval).
2. **Placeholders:** `#nodejs-maintainers` publishes one per package and registers `forcedotcom/apex-language-support`, workflow file `release-npm.yml`, as trusted publisher. Ask for **direct publishing**: configs created after 2026-09-03 otherwise allow only `npm stage publish`, which needs a 2FA approval for every version and breaks the level-by-level wait.
3. **Within 2 days** (new configs expire otherwise):
   1. dry run with `packages: all` and check the summary;
   2. real run with `packages: all`. Level 0: `apex-lsp-shared`, `apex-ls`. Level 1: `apex-lsp-parser-ast`, `apex-lsp-client`.
4. Remove the prototype's `NPM_TOKEN` first-publish path.

### Step 7: Steady state

- **Release:** dispatch `release-npm.yml` with `packages: changed`.
- **Dist-tags:** `latest` by default; `next` for previews.
- **Recovery:** rerun failed jobs; versions on npm are skipped and the `tag` job catches up. A version that can't be published is fixed forward with a new commit.
- **Versions in source:** `main`'s manifests stay unchanged. Each release is recorded on a release commit with the tags, as the extension API does; the next run's baselines come from the tags.
- **Trigger:** manual at first; automating it is a later decision.

## Reuse in another repo

| Piece                       | What another repo does                                                                                                              |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Release file                | Adds `release:config` and `release:config:check` scripts and commits the generated file                                             |
| `npm-release.mjs`           | Uses it unchanged, if its package manager has an adapter. Adding one means implementing discovery and pack for that package manager |
| `npm-workspace-release.yml` | Calls it from its own `release-npm.yml`-style caller, registered as trusted publisher                                               |
| `npm-publish-tarball.yml`   | Nothing; used through `npm-workspace-release.yml`                                                                                   |
| CI readiness check          | Copies the job; later a shared action                                                                                               |

**Moving to the shared tools** later means changing only `uses:` paths and the script's location:

| Here                        | Later                                                                        |
| --------------------------- | ---------------------------------------------------------------------------- |
| `npm-workspace-release.yml` | `salesforcecli/github-workflows/.github/workflows/npm-workspace-release.yml` |
| `npm-publish-tarball.yml`   | `npmPublish.yml` with `tarballArtifact`, which adds change cases and signing |
| `npm-release.mjs`           | A script in the shared repo, or `sf-release` commands                        |
| `release-npm.yml`           | Unchanged, so the trusted publishers stay valid                              |

Nesting stays within GitHub's limit: caller → `npm-workspace-release.yml` → `npm-publish-tarball.yml` is three levels; with `npmPublish.yml` and `ctcOpen.yml` it's four.

**Deferred:** change cases, code signing (these aren't CLI plugins), changelogs and GitHub releases, adapters for npm and Yarn, and moving the paired hotfix flow off `NPM_TOKEN` (still required before token publishing ends in early 2027).

## Risks

| Risk                                                                         | Mitigation                                                       |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `apex-ls` runtime `dependencies` don't match what its bundle leaves external | Step 1 install-and-import check, repeated by the CI check        |
| Trusted publisher set to staged-only                                         | Ask for direct publishing in step 6                              |
| Placeholder config expires before the first run                              | Finish steps 1–5 and a dry run before asking for placeholders    |
| Detection misses code loaded at runtime from files without source maps       | `bundlesOverride` with a reason; all four builds emit maps today |
| More than four levels in another repo                                        | `--check` fails; raise `maxLevels` and add level jobs together   |
| A level job fails and later levels skip dependents                           | Intended; rerun the failed jobs, or fix forward                  |
| README conflict with PR #902                                                 | Reconcile in whichever PR merges second                          |

## Open questions

1. Start at `1.0.0`, the current manifest versions, or at `0.1.0` to signal an unstable API?
2. Ship `apex-ls` source maps (about 110 MB more)?
3. Does any external consumer need `apex-lsp-client`'s `dist/` bundles?
4. Is four a sensible default for `maxLevels`?
5. Should `release-npm.yml` run automatically once the manual flow is proven?
6. Should runs create per-package changelogs and GitHub releases from the start?
