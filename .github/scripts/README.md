# GitHub Actions Release Scripts

This directory contains Node.js (`.mjs`) scripts used by the paired hotfix and workspace npm release workflows, plus their tests. Scripts take inputs from environment variables and are run with `node` from the repository root.

The former TypeScript release CLI (`index.ts` with `ext-*`, `npm-*`, and `audit-logger` commands) was removed when extension releases moved to the shared [`salesforcecli/github-workflows`](https://github.com/salesforcecli/github-workflows) reusable workflows. Extension change detection, version bumping, packaging, GitHub release creation, and marketplace publishing now run in those shared workflows.

## Scripts

### `npm-release.mjs`

Plans, prepares, packs, publishes, and tags releases of the public workspace npm
packages. `release-npm.yml` invokes it through `npm-workspace-release.yml`; the
release graph is committed in [`.github/npm-release.json`](../npm-release.json).

Run `pnpm run release:config` after changing package dependencies or bundling.
See [Releasing the npm packages](../../docs/releasing-npm-packages.md) for the
supported commands and release procedure.

### `validate-extension-api-release.mjs`

Calculates the expected API SemVer for `@salesforce/apex-language-server-extension-api`.

- Finds the highest `apex-language-server-extension-api-v*` tag reachable from the source commit.
- Reads Conventional Commits touching `packages/apex-language-server-extension-api` since that tag and takes the maximum bump (`fix:` = patch, `feat:` = minor, breaking change = major).
- Fails unless `API_VERSION`'s `major.minor.patch` core matches the calculated version.
- Prints `baseline-tag`, `baseline-sha`, `baseline-version`, `source-sha`, `version`, and `bump` as `key=value` lines.

| Variable      | Description                                       |
| ------------- | ------------------------------------------------- |
| `API_VERSION` | Proposed API version (required, valid SemVer)     |
| `SOURCE_SHA`  | Full 40-character source commit (default: `HEAD`) |

Used by `paired-hotfix-release.yml`.

### `verify-marketplace-host.mjs`

Confirms that the VS Code Marketplace lists exactly one non-web `salesforce.apex-language-server-extension` version matching the paired host version, and that its VSIX SHA256 matches the paired artifact.

| Variable              | Description                                                     |
| --------------------- | --------------------------------------------------------------- |
| `METADATA_PATH`       | Path to the paired release metadata JSON (required)             |
| `RECORD_VERIFICATION` | `true` to write the verified host publication into the metadata |

Used by `paired-hotfix-release.yml` and `resume-paired-hotfix-api.yml`.

### `publish-paired-api.mjs`

Verifies the API tarball checksum against the release metadata, publishes it to npm if the version is missing (when allowed), and then verifies the published version, dist-tag, and integrity. It reads `api-release/extension-api-release.json` and `api-release/extension-api.tgz`.

| Variable             | Description                                      |
| -------------------- | ------------------------------------------------ |
| `API_VERSION`        | API version to publish or verify                 |
| `DIST_TAG`           | npm dist-tag to apply and verify                 |
| `PACKAGE_NAME`       | npm package name                                 |
| `PUBLISH_IF_MISSING` | `true` to publish when the version is not on npm |

Used by `paired-hotfix-release.yml` and `resume-paired-hotfix-api.yml`.

### Tests

- `test-validate-extension-api-release.mjs` — exercises `validate-extension-api-release.mjs` against temporary Git fixtures.
- `test-paired-hotfix-release.mjs` — `node:test` assertions over the paired hotfix workflows and the scripts above.
- `test-npm-release.mjs` — `node:test` assertions over `npm-release.mjs` with temporary pnpm workspace fixtures.

They run as part of `scripts/test-workflows.sh`, or directly:

```bash
node .github/scripts/test-validate-extension-api-release.mjs
node .github/scripts/test-paired-hotfix-release.mjs
node --test .github/scripts/test-npm-release.mjs
```
