# Releasing the Apex Language Server VS Code Extension

This guide describes how a new release of the Apex Language Server VS Code
extension reaches the **VS Code Marketplace** and **Open VSX (ovsx)**, and the
manual step required to pick that release up in
[`code-builder-web`](https://github.com/forcedotcom/code-builder-web).

Most releases are **fully automated** — you do not normally run any commands by
hand. This document explains the automated pipeline so you can verify it, plus
the manual escape hatches for when you need to publish out of band.

---

## TL;DR

| I want to…                                | Do this                                                                            |
| ----------------------------------------- | ---------------------------------------------------------------------------------- |
| Ship a normal nightly/pre-release         | Nothing — `nightly.yml` runs daily at 04:00 UTC                                    |
| Promote a nightly to the pre-release slot | Nothing — `promote-prerelease.yml` runs Wed 07:00 UTC (or dispatch it)             |
| Promote a pre-release to stable           | Dispatch `promote-stable.yml` manually                                             |
| Publish a specific build right now        | Run **Manual Publish** (`manual-publish.yml`)                                      |
| Ship a paired API hotfix                  | Run **Paired Hotfix Release** (`paired-hotfix-release.yml`)                        |
| Pick up a new version in code-builder-web | Bump the pin and update the lock file (see [below](#manual-step-code-builder-web)) |
| Release the npm libraries (`apex-ls`, …)  | See [Releasing the npm packages](releasing-npm-packages.md)                        |

---

## Key facts

- **Extension package:** `packages/apex-lsp-vscode-extension/`
- **Marketplace ID:** `salesforce.apex-language-server-extension`
  - publisher: `salesforce`
  - package name: `apex-language-server-extension`
  - display name: _Salesforce Apex Language Server (Typescript)_
- **Publish tools:** [`@vscode/vsce`](https://github.com/microsoft/vscode-vsce)
  (VS Code Marketplace) and [`ovsx`](https://github.com/eclipse/openvsx) (Open VSX).
- **Versioning is automated** from conventional commits — there is no Lerna /
  Changesets / manual `npm version` step.

### Even/odd minor version convention

The minor version encodes the channel:

| Minor                                | Channel               | Example  |
| ------------------------------------ | --------------------- | -------- |
| **Odd** (`0.1.x`, `0.3.x`, `0.5.x`)  | Pre-release / nightly | `0.5.95` |
| **Even** (`0.2.x`, `0.4.x`, `0.6.x`) | Stable                | `0.6.0`  |

The version bumper enforces this automatically. Promotion to stable rounds the
odd minor up to the next even minor (e.g. `0.5.3` → `0.6.0`).

### Required secrets

These live in repo/org secrets — you only need to know they exist:

| Secret / variable                              | Used for                                                                  |
| ---------------------------------------------- | ------------------------------------------------------------------------- |
| `VSCE_PERSONAL_ACCESS_TOKEN`                   | VS Code Marketplace publishing in the shared promotion workflows          |
| `IDEE_GH_TOKEN`                                | Tagging / committing with branch-protection bypass; dispatching workflows |
| `NPM_TOKEN`                                    | npm publication in the paired hotfix workflows                            |
| `MARKETPLACE_DEPLOY_TOKEN` / `MARKETPLACE_URL` | Internal CBWeb marketplace (`MARKETPLACE_URL` is a repo variable)         |

Open VSX publishing (`publishOpenVSXTrusted.yml`), tag-based Manual Publish to the
VS Code Marketplace (`publishVSCodeMarketplaceTrusted.yml`), and extension API
npm publishing (`publish-extension-api.yml`) use OIDC trusted publishing instead
of stored tokens.

---

## The release pipeline (automated)

Normal extension releases flow through three channels. Each stage publishes the
**same VSIX** (repackaged with a new version string only at the stable step).
The nightly stage does not publish the public extension API package; the
pre-release and stable promotions dispatch `publish-extension-api.yml` for the
matching API after the host VSIX is published.

```
 nightly.yml (daily 04:00 UTC)
   └─> salesforcecli/github-workflows vscode-publish-extensions.yml
         bump (odd minor) → package → GitHub Release + tag (no marketplace publish)
   promote-prerelease.yml (Wed 07:00 UTC)
     └─> takes a nightly ≥7 days old
          publishes unchanged VSIX to the PRE-RELEASE slot

   promote-stable.yml (manual)
     └─> takes latest pre-release
          repackages VSIX with EVEN minor → publishes to STABLE slot
```

### Stage 1 — Nightly (`nightly.yml` → shared `vscode-publish-extensions.yml`)

- **Trigger:** schedule `0 4 * * *` (04:00 UTC daily), or manual dispatch.
- **What it does:**
  1. Detects changed extensions and analyzes conventional commits
     (`fix:` → patch, `feat:` → minor, `feat!:`/`BREAKING CHANGE:` → major).
  2. Bumps to the next **odd** minor (in the shared
     `salesforcecli/github-workflows` workflow), commits
     `chore: bump versions for release [skip ci]`, and tags
     `v{VERSION}-nightly.{DATE}` (e.g. `v0.5.3-nightly.20260301`; non-main branches append the branch: `v{VERSION}-nightly.{BRANCH}.{DATE}`).
  3. Packages the VSIX (`pnpm run package:packages:prerelease`).
  4. Creates a GitHub Release with desktop and web VSIX assets attached (no marketplace publish at this stage).
  5. Does not publish `@salesforce/apex-language-server-extension-api`.
  6. Manual Publish can send the released web VSIX to the internal CBWeb marketplace.
- **Manual dispatch inputs:** `branch`, `dry-run`.

### Stage 2 — Promote to pre-release (`promote-prerelease.yml`)

- **Trigger:** schedule `0 7 * * 3` (Wed 07:00 UTC), or manual dispatch.
- **What it does:** finds an eligible nightly (default ≥7 days old), downloads
  that exact VSIX from its GitHub Release, and publishes it **unchanged** to the
  pre-release marketplace slot (Open VSX via a dispatched
  `publishOpenVSXTrusted.yml` run). Records a tracking tag
  `marketplace-prerelease-apex-lsp-vscode-extension-v{VERSION}`. It then
  dispatches `publish-extension-api.yml` to publish the matching API with the
  npm `pre-release` dist-tag.

### Stage 3 — Promote to stable (`promote-stable.yml`)

- **Trigger:** manual dispatch.
- **What it does:** takes the latest pre-release, computes the stable version
  (next **even** minor), **repackages** the VSIX (rewrites `package.json`
  version and `extension.vsixmanifest`), publishes to the stable slot with
  `--pre-release: false`, creates a stable GitHub Release, and tags
  `marketplace-stable-apex-lsp-vscode-extension-v{VERSION}`. It then dispatches
  `publishOpenVSXTrusted.yml` for Open VSX and `publish-extension-api.yml` to
  publish the matching API with the npm `latest` dist-tag.

---

## Manual / out-of-band publishing (`manual-publish.yml`)

Use the **Manual Publish** workflow when you need to publish a specific build
immediately (e.g. a hotfix) instead of waiting for the scheduled promotions.

Run it from **Actions → Manual Publish → Run workflow**. Inputs:

| Input                   | Notes                                                                                                                                                                                                                                                 |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `extension`             | `apex-lsp-vscode-extension` (only option)                                                                                                                                                                                                             |
| `version-tag`           | **Tag path (normal):** a nightly git tag, e.g. `v0.5.3-nightly.20260301`. Mutually exclusive with `source-run-id`.                                                                                                                                    |
| `source-run-id`         | **Run path (bypass):** an Actions run ID whose VSIX artifact to publish. For branch builds with no GH release. Requires `skip-quality-checks=true` **and** `confirm-bypass=BYPASS`, and `registries: vsce` (Open VSX publishing needs a release tag). |
| `slot`                  | `pre-release` or `stable`.                                                                                                                                                                                                                            |
| `registries`            | `all` (default), `vsce`, `ovsx`, or `none`. Use `none` with `publish-web-vsix: true` for an internal-only publish.                                                                                                                                    |
| `publish-web-vsix`      | `false` (default) excludes the web VSIX. Set to `true` to publish it to the internal CBWeb marketplace; use only with `slot: pre-release`.                                                                                                            |
| `target-stable-version` | Optional stable override (valid semver, **even** minor). Required when using `source-run-id` with `slot: stable`.                                                                                                                                     |
| `skip-quality-checks`   | Bypass the CI quality gate. Required for the `source-run-id` path.                                                                                                                                                                                    |
| `confirm-bypass`        | Must be exactly `BYPASS` when skipping the quality gate.                                                                                                                                                                                              |
| `dry-run`               | `true` runs the whole flow without publishing or tagging.                                                                                                                                                                                             |

Manual dispatch is the authorization control for registry and Marketplace
writes: permission to dispatch includes permission to publish. The workflow
passes `require-approval: 'false'` to the shared publisher; no separate IDE
Experience or protected Environment approval is required. Quality checks and
explicit bypass inputs still apply.

Manual Publish itself publishes extension artifacts only. On the `version-tag`
path it dispatches `publishVSCodeMarketplaceTrusted.yml` and
`publishOpenVSXTrusted.yml` for the selected registries; after a non-dry-run
Marketplace publish, `publishVSCodeMarketplaceTrusted.yml` dispatches
`publish-extension-api.yml` for the matching API (`pre-release` dist-tag for
nightly tags, otherwise `latest`).

> **Tip:** always do a `dry-run: true` pass first and read the preview summary
> before publishing for real.

### The exact publish commands

For reference, the registry publish steps run (in shared
`salesforcecli/github-workflows` actions/workflows):

```bash
# VS Code Marketplace — manual tag path (OIDC trusted publishing)
npx @vscode/vsce publish --packagePath "<vsix-path>" --oidc --skip-duplicate [--pre-release]

# VS Code Marketplace — scheduled/stable promotions (PAT)
npx @vscode/vsce publish --packagePath "<vsix-path>" --skip-duplicate [--pre-release]

# Open VSX (trusted publishing)
npx ovsx publish "<vsix-path>" --trusted-publishing --skip-duplicate [--pre-release]
```

`--skip-duplicate` makes reruns idempotent; `--pre-release` is added only for
the pre-release slot.

### Packaging locally (debugging only)

You normally never package by hand, but to reproduce a VSIX locally:

```bash
pnpm run package:packages              # stable VSIX (universal + web)
pnpm run package:packages:prerelease   # pre-release VSIX
```

Output: `apex-language-server-extension-{VERSION}.vsix` (desktop + browser) and a
`-web-*.vsix` variant used only by the internal CBWeb marketplace.

---

## Paired API hotfix (`paired-hotfix-release.yml`)

API-only publishing is disabled. Use **Paired Hotfix Release** when a
pre-release host publication and an API publication must be produced together.
This workflow does not support stable hotfixes.

Run it from **Actions → Paired Hotfix Release → Run workflow** with:

| Input         | Notes                                                                                                     |
| ------------- | --------------------------------------------------------------------------------------------------------- |
| `source_sha`  | Required full 40-character commit SHA. Dispatch the workflow from a ref that points to this exact commit. |
| `api_version` | Required independent API SemVer. Its prerelease identifier must match the selected channel.               |
| `channel`     | `nightly` or `pre-release` only. This also selects the npm dist-tag.                                      |
| `dry_run`     | Defaults to `true`. Builds and verifies the host and API artifacts without publication.                   |

For a non-dry run, manual dispatch authorizes both Marketplace and npm writes;
there are no separate protected Environment approval gates. The workflow
packages and verifies both artifacts, checks Marketplace and API-version
availability, then publishes the universal host VSIX to the VS Code Marketplace.
It publishes neither Open VSX nor the internal web marketplace. Only after
verifying the Marketplace VSIX checksum against the paired artifact does it
publish the verified API tarball to npm.

API SemVer is independent of the host version. The latest reachable
`apex-language-server-extension-api-v<version>` Git tag provides both the last
published API version and its exact source boundary. The workflow evaluates
API-package commits after that tag, takes the maximum Conventional Commit bump
(`fix:` = patch, `feat:` = minor, breaking change = major), and requires the
submitted `api_version` prerelease core to match. After npm integrity and
dist-tag verification, it creates the release tag at the verified source SHA.

If npm publication must be completed after host publication succeeded, use
**Resume Paired Hotfix API** (`resume-paired-hotfix-api.yml`). Provide the
original paired run ID, source SHA, API version, and channel. The recovery
workflow's manual dispatch authorizes npm writes without a separate protected
Environment approval. It verifies the original run provenance, prior paired
artifacts, and Marketplace host identity, then publishes or verifies npm. It
never republishes the host extension.

---

## Manual step: code-builder-web

`code-builder-web` does **not** auto-track every Apex release. After a new
version is live, update the pin so Code Builder ships it.

In a local checkout of the
[`code-builder-web`](https://github.com/forcedotcom/code-builder-web) repo, the
extension is declared in **`cbweb/extensions.json`** and locked to an exact
version + SHA in **`cbweb/.extensions-lock.json`**:

```jsonc
// cbweb/extensions.json
{
  "publisher": "salesforce",
  "name": "apex-language-server-extension",
  "version": "pre-release", // dynamic: "pre-release" | "latest" | a pinned "X.Y.Z"
  "shaVerification": {
    "repo": "forcedotcom/apex-language-support",
  },
}
```

### Option A — refresh a dynamic pin (recommended)

If `version` is `"pre-release"` or `"latest"`, just re-resolve it to the newest
published build and update the lock file:

```bash
cd code-builder-web
npm run install-extensions:update-verified   # resolves + verifies SHA256
git add cbweb/extensions.json cbweb/.extensions-lock.json
git commit -m "chore: update apex-language-server-extension to <version>"
```

`install-extensions:update-verified` runs the install script with `--update`
(resolve newest version, rewrite the lock) and `--verify-sha` (check the
SHA256 against the GitHub Release asset).

### Option B — pin to a specific version

To freeze Code Builder on an exact build:

1. Edit `cbweb/extensions.json` — set `"version": "X.Y.Z"` (e.g. `"0.6.0"`).
2. Refresh and verify the lock:
   ```bash
   npm run install-extensions:update-verified
   ```
3. Commit both `cbweb/extensions.json` and `cbweb/.extensions-lock.json`.

### Useful code-builder-web scripts

| Script                                       | Purpose                                |
| -------------------------------------------- | -------------------------------------- |
| `npm run install-extensions`                 | Install the locked versions            |
| `npm run install-extensions:update`          | Resolve dynamic versions → update lock |
| `npm run install-extensions:update-verified` | Update **and** verify SHA256           |
| `npm run install-extensions:verify`          | Verify locked SHA256 only              |

> **Always commit both files.** `extensions.json` is the source of truth and
> `.extensions-lock.json` guarantees every developer/build gets the same VSIX.

See `code-builder-web/README.md` ("Managing Extensions") for full details,
including the auto-release integration that can trigger a CBW release when the
Apex extension publishes.

---

## Release checklist

**Normal release (automated):**

- [ ] Conventional-commit PRs merged to `main` (`fix:` / `feat:` / `feat!:`).
- [ ] Confirm the nightly ran: check Actions → `Nightly Release` and the new
      GitHub Release (nightlies are not published to the Marketplace/Open VSX).
- [ ] Confirm the scheduled pre-release promotion ran as expected.
- [ ] Dispatch stable promotion when a stable release is required.
- [ ] Update `code-builder-web` pin (Option A) and open a PR there.

**Manual / hotfix release:**

- [ ] Identify the source (nightly `version-tag`, or branch `source-run-id`).
- [ ] Run **Manual Publish** with `dry-run: true`; review the preview.
- [ ] Dispatch with `dry-run: false` to authorize publication.
- [ ] Verify the new version on both registries.
- [ ] If `publish-web-vsix: true`, verify the web VSIX in the internal CBWeb marketplace.
- [ ] Update `code-builder-web` pin and open a PR there.

**Paired API hotfix:**

- [ ] Dispatch from a ref at the required full source SHA with `dry_run: true`.
- [ ] Review the verified host and API candidate results.
- [ ] Dispatch with `dry_run: false` to authorize host and npm publication.
- [ ] Confirm Marketplace checksum verification succeeded before npm publication.
- [ ] If npm publication did not complete, use **Resume Paired Hotfix API** with the original paired run identity; do not republish the host.

---

## References

- `.github/workflows/README.md` — full workflow architecture and scripts.
- `.github/workflows/{nightly,promote-prerelease,promote-stable,manual-publish,publishVSCodeMarketplaceTrusted,publishOpenVSXTrusted,publish-extension-api,paired-hotfix-release,resume-paired-hotfix-api,package}.yml`
- [`salesforcecli/github-workflows`](https://github.com/salesforcecli/github-workflows) — shared reusable workflows and actions that perform the version bump (even/odd logic), packaging, release creation, and the actual `vsce`/`ovsx` calls.
- `code-builder-web/cbweb/extensions.json` + `cbweb/.extensions-lock.json`.
