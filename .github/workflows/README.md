# GitHub Actions Workflow Documentation

This document provides a comprehensive overview of the GitHub Actions workflow system for the Apex Language Support monorepo.

## Workflow Architecture

```mermaid
graph TB
    %% Triggers
    subgraph "Triggers"
        A[Push / PR to main] --> B[CI Workflow]
        A --> D[Benchmark Workflow]
        A --> E2E[E2E Tests]
        S[Schedule] --> C[Nightly Release]
        S --> PP[Promote Pre-release]
        M[Manual Trigger] --> C
        M --> PS[Promote Stable]
        M --> MP[Manual Publish]
        H[PR Events] --> I[Validate PR]
        S --> J[Automerge]
    end

    %% CI Workflow
    subgraph "CI Workflow (ci.yml)"
        B --> K[Test Matrix]
        K --> L[Package Job]
        L --> MA[vsix-packages]
    end

    %% Nightly
    subgraph "Nightly Release (nightly.yml)"
        C --> N[shared vscode-publish-extensions.yml]
        N --> O[Bump odd minor + tag]
        O --> R[Package]
        R --> GR[GitHub Release]
    end

    %% Promotion / publish
    subgraph "Marketplace Publication"
        PP --> VSM[VS Code Marketplace]
        PS --> VSM
        MP --> VT[publishVSCodeMarketplaceTrusted.yml]
        VT --> VSM
        PP --> OV[publishOpenVSXTrusted.yml]
        PS --> OV
        MP --> OV
        OV --> X[Open VSX Registry]
        PP --> API[publish-extension-api.yml]
        PS --> API
        VT --> API
    end

    %% Styling
    classDef trigger fill:#e1f5fe
    classDef workflow fill:#f3e5f5
    classDef artifact fill:#fff3e0

    class A,S,M,H trigger
    class B,C,D,E2E,PP,PS,MP,I,J,K,L,N,R,VT,OV,API workflow
    class MA,GR artifact
```

## Script Integration

Extension release automation (change detection, conventional-commit bump analysis, even/odd version bumping, packaging, GitHub release creation, and marketplace publishing) runs in shared reusable workflows from [`salesforcecli/github-workflows`](https://github.com/salesforcecli/github-workflows). This repository's workflows call them with repo-specific inputs. Workspace npm releases use this repository's reusable `npm-workspace-release.yml` workflow and `npm-release.mjs` script.

The scripts in `.github/scripts/` support paired hotfixes and workspace npm releases; see [`.github/scripts/README.md`](../scripts/README.md):

- `validate-extension-api-release.mjs`: Calculate and validate the independent API SemVer
- `verify-marketplace-host.mjs`: Verify the published Marketplace host version and checksum
- `publish-paired-api.mjs`: Publish and verify the paired API tarball on npm
- `npm-release.mjs`: Plan, pack, publish, and tag workspace npm package releases

## Workflow Details

### 1. CI Workflow (`ci.yml`)

**Triggers:**

- Push to main
- Pull requests to main
- Manual dispatch

**Jobs:**

```mermaid
graph LR
    A[Test Matrix] --> B[Test Quality]
    A --> P[Package Job]
    BC[Browser Compilation] --> P
    P --> C[vsix-packages]
    A --> CC[CI Complete]
    BC --> CC
    P --> CC

    subgraph "Test Matrix"
        D[ubuntu-latest, 22.12.0]
        E[ubuntu-latest, lts/*]
        F[ubuntu-latest, current]
        G[windows-latest, 22.12.0]
        H[windows-latest, lts/*]
        I[windows-latest, current]
    end
```

**Purpose:** Run tests and create packaging artifacts for each PR/merge.

**Key Features:**

- Uses Corepack + `pnpm install --frozen-lockfile` for dependency installation
- Runs linting, compilation, and tests; coverage (`test:coverage`) runs on `lts/*` and `current`, while `22.12.0` runs `pnpm run test` without coverage
- Merges coverage reports per matrix run (`test:coverage:report`) and uploads them as artifacts
- Runs a browser compilation integration test (`@salesforce/apex-ls` `test:browser-compilation`)
- Creates VSIX packages for the extension via `package.yml`
- `CI Complete` aggregates job results; Slack is notified on push failures

### 2. Nightly Release Workflow (`nightly.yml`)

**Triggers:**

- Manual dispatch — inputs: `branch`, `dry-run`
- Scheduled nightly builds: Daily at 4:00 AM UTC (`0 4 * * *`)

**Jobs:**

```mermaid
graph TB
    A[nightly-release] --> B[salesforcecli/github-workflows vscode-publish-extensions.yml]
```

**Purpose:** Extension-only nightly orchestrator. Nightly releases create extension GitHub Releases but do not publish to the Marketplace or npm.

**Key Features:**

- Calls the shared `vscode-publish-extensions.yml` reusable workflow
- Hardcodes `pre-release: true` and `version-bump: auto` — always a nightly
- Always passes `extensions: changed`
- Packages with `pnpm run package:packages` / `pnpm run package:packages:prerelease`
- Concurrency group prevents overlapping runs

**What the shared workflow does:**

```mermaid
graph TB
    A[determine-changes] --> B[bump-versions]
    A --> C[display-release-plan]
    A --> D[determine-publish-matrix]
    B --> E[package]
    E --> F[create-github-releases]
    D --> G[publish - skipped for nightly]
```

- Detects changed extensions and analyzes conventional commits for the bump type
- Bumps versions (odd minor enforced for nightly) and tags `v{VERSION}-nightly.{DATE}`
- Creates GitHub Releases with the VSIX assets
- Skips marketplace publishing (publish matrix is empty for nightly)

**API coordination:** `publish-extension-api.yml` publishes the contract package only after the matching VSIX is published to the VS Code Marketplace. `publishVSCodeMarketplaceTrusted.yml` dispatches it after manual tag-based Marketplace publication. `promote-prerelease.yml` dispatches it with npm's `pre-release` dist-tag after promotion, and `promote-stable.yml` dispatches it with `latest` after stable publication.

If automatic API publishing fails, manually dispatch **Publish Extension API** with the existing extension release tag. It retries only npm publishing; it does not recreate or republish the VSIX. To validate a feature branch, dispatch it from that branch with `dry_run: true` and a prospective API `version`; it builds, tests, lints, and packs without publishing to npm.

**Version Scheme:**

- Odd minor (0.5.x, 0.7.x) → nightly/pre-release slot
- Even minor (0.6.x, 0.8.x) → stable slot (set at promotion time)
- `fix:` commits → patch increment; `feat:` → next odd minor; `feat!:` → major+1.1.0

### 3. Promotion and Marketplace Publish Workflows

#### Promote Nightly to Pre-release (`promote-prerelease.yml`)

- **Triggers:** Schedule `0 7 * * 3` (Wednesdays 07:00 UTC) or manual dispatch (`min-tag-age-days`, `dry-run`)
- Finds an eligible nightly (default ≥7 days old), gates on the `CI Complete` check, and publishes the VSIX unchanged to the VS Code Marketplace pre-release slot via the shared `vscode-promote-prerelease.yml`
- Dispatches `publishOpenVSXTrusted.yml` and `publish-extension-api.yml` (`pre-release` dist-tag)

#### Promote Pre-release to Stable (`promote-stable.yml`)

- **Triggers:** Manual dispatch only (`dry-run`); the schedule is intentionally disabled
- Repackages the latest pre-release with an even minor and publishes to the stable slot via the shared `vscode-promote-stable.yml`
- Dispatches `publishOpenVSXTrusted.yml` and `publish-extension-api.yml` (`latest` dist-tag)

#### Publish VS Code Marketplace (Trusted) (`publishVSCodeMarketplaceTrusted.yml`)

- Dispatched by `manual-publish.yml` on the `version-tag` path; publishes release VSIXs with `vsce publish --oidc` (trusted publishing)
- Then dispatches `publish-extension-api.yml`

#### Publish Open VSX (Trusted) (`publishOpenVSXTrusted.yml`)

- Dispatched by `promote-prerelease.yml`, `promote-stable.yml`, and `manual-publish.yml`; publishes release VSIXs with `ovsx publish --trusted-publishing` so every Open VSX publish shares one trusted-publisher identity

#### Publish Extension API (`publish-extension-api.yml`)

- Manual dispatch (`release_tag`, `source_ref`, `version`, `npm_dist_tag`, `dry_run`); normally dispatched by the workflows above
- Publishes `@salesforce/apex-language-server-extension-api` via the shared `npmPublish.yml` with trusted publishing

### 4. NPM Release Workflow (`release-npm.yml`)

**Triggers:**

- Manual dispatch only — inputs: `packages` (default `changed`), `npm-dist-tag` (default `latest`), and `dry-run` (default `true`)

**Purpose:** Publishes `@salesforce/apex-lsp-shared`, `apex-lsp-parser-ast`, `apex-lsp-client` and `apex-ls` together, each with its own version. `apex-language-server-extension-api` is excluded in `.github/npm-release.json`; it is published only after its matching Marketplace publication.

**How it works:** `release-npm.yml` is a thin caller and the trusted publisher registered on npm. It calls the reusable `npm-workspace-release.yml`, which runs `.github/scripts/npm-release.mjs`:

```mermaid
graph LR
    A[plan] --> B[build: version, build, test, pack once]
    B --> C[publish-level-0]
    C --> D[publish-level-1]
    D --> E[publish-level-2/3]
    E --> F[tag]
```

- **Versions** come from Conventional Commits that touch a package's folder, or a folder it bundles, since its last `<unscoped-name>-v<version>` tag. Dependents whose published range no longer accepts a new version are released too.
- **Levels:** a package publishes once the packages it needs at install time are on npm. Each package in a level is a matrix job running `npm-publish-tarball.yml`, which checks the tarball's SHA-256 and verifies its integrity on npm afterwards.
- **Release file:** `.github/npm-release.json` records each package's runtime dependencies, bundled packages (from source maps) and level. Regenerate it with `pnpm run release:config` after changing dependencies or bundling; CI fails while it's out of date. See [Releasing the npm packages](../../docs/releasing-npm-packages.md) for what to do when packages are added, removed or rearranged.
- **CI:** the `npm Publish Readiness` job in `ci.yml` runs `pnpm run release:readiness`, which checks the release file, packs every package and installs the tarballs into an empty project.

### 5. Package Workflow (`package.yml`)

**Triggers:**

- Called by other workflows
- Manual dispatch

**Jobs:**

```mermaid
graph LR
    A[Checkout] --> B[Setup Node.js]
    B --> C[Install Dependencies]
    C --> D[Package Packages — universal + web Wireit]
    D --> E[Upload VSIX Artifacts]
```

**Purpose:** Create VSIX files for extensions.

- **CI** runs `pnpm run package:packages` (or `:prerelease`) only. Universal and web VSIX logic lives in **`packages/apex-lsp-vscode-extension`** Wireit (`package` / `package-web` and prerelease variants).
- **Universal VSIX** (`vsce package`): desktop + browser entry points in one bundle — used for VS Code Marketplace / Open VSX and Manual Publish.
- **Web-target VSIX** (`vsce package --target web`, trimmed in `packages/apex-lsp-vscode-extension/scripts/package-web-vsix.mjs`): internal **CBWeb** marketplace only (Manual Publish with `publish-web-vsix: true`). Nightly GitHub releases attach both VSIX files; marketplace publish paths exclude `*-web-*`.

### 6. Additional Workflows

#### Paired Hotfix Release (`paired-hotfix-release.yml`)

**Purpose:** Publish a pre-release Marketplace host VSIX and its API package as one verified pair from a full, immutable source SHA.

**Constraints:**

- Supports only `nightly` and `pre-release` channels; stable paired hotfixes are unsupported.
- Requires a full 40-character commit SHA and dispatch from a ref at that same commit.
- Publishes the host to VS Code Marketplace only; it does not publish to Open VSX or the internal web marketplace.
- Manual dispatch is the authorization control for Marketplace and npm writes; dispatch authority includes permission to publish. No separate IDE Experience or protected Environment approval is required.
- Host publication depends on source, artifact-pair, Marketplace, and API-version verification guards. npm publication depends on verification of the published Marketplace checksum.
- API SemVer is calculated from the nearest reachable `apex-language-server-extension-api-v*` tag. The tag name records the published API version and its target commit is the Conventional Commit boundary. API-only `fix:`, `feat:`, and breaking changes after that tag determine the next patch, minor, or major release respectively.
- After npm integrity and dist-tag verification, the workflow creates the next immutable API release tag at the exact source SHA.
- Retains verified API and host metadata artifacts for recovery.

#### Resume Paired Hotfix API (`resume-paired-hotfix-api.yml`)

**Purpose:** Complete or verify the npm portion of a prior paired hotfix run when its host publication has already been verified.

**Constraints:**

- Reuses the verified API tarball and host-publication metadata from the original paired run.
- Requires the original run ID, full source SHA, API version, and channel to match the recorded pair.
- Manual dispatch authorizes npm writes without a protected Environment approval. Publication depends on verification of the original run, API tarball, and Marketplace host identity.
- Never republishes the host extension.

#### Apex Manual Publish (`manual-publish.yml`)

Manual dispatch authorizes registry and Marketplace writes for this extension-only workflow. It passes `require-approval: 'false'` to the shared publisher; no separate IDE Experience or protected Environment approval is required. Quality checks and explicit bypass inputs remain unchanged.

The shared `vscode-manual-publish.yml` does not publish to either public registry itself. On the `version-tag` path, this workflow dispatches `publishVSCodeMarketplaceTrusted.yml` (for `vsce`/`all`) and `publishOpenVSXTrusted.yml` (for `ovsx`/`all`). The `source-run-id` path cannot target Open VSX.

#### Performance Benchmarks (`benchmark.yml`)

**Triggers:**

- Push to main
- Pull requests to main

**Purpose:** Run LSP performance benchmarks for both supported server implementations (matrix `server-type: [nodeServer, jorje]` on `windows-latest`).

**Features:**

- Runs `pnpm run test:perf` (native Vitest benchmark suites) on push and pull request
- Uses CI-mode sampling settings
- Fails when benchmark setup or execution fails
- Benchmark output is available in the workflow logs

#### Validate PR (`validatePR.yml`)

**Triggers:**

- Pull request events (opened, reopened, edited, synchronize)
- Target branch: `main`

**Purpose:** Validate pull requests using Salesforce CLI workflows and code quality checks.

**Features:**

- Uses `salesforcecli/github-workflows` for PR validation
- Runs a `code-quality` job that installs dependencies

#### Automerge (`automerge.yml`)

**Triggers:**

- Scheduled (four times daily during off-hours UTC: 02:42, 05:42, 08:42, 11:42)
- Manual dispatch (`workflow_dispatch`)

**Purpose:** Merge eligible Dependabot PRs using `svc-idee-bot` via the shared `salesforcecli/github-workflows` reusable workflow.

**Features:**

- Uses `IDEE_GH_TOKEN` (svc-idee-bot), which is in the branch-protection bypass list — no human review required for bot merges
- Does **not** use GitHub's repo-level auto-merge toggle (which cannot be restricted to Dependabot only)
- Only merges minor and patch version bumps (`maxVersionBump: minor`); major bumps are skipped
- Uses squash merge method
- `skipCI` input available on manual dispatch for emergency use

#### Stale (`stale.yml`)

**Triggers:**

- Scheduled (daily at 1:30 AM UTC)

**Purpose:** Close stale issues and pull requests.

**Features:**

- Marks issues stale after 30 days, closes after 35 days
- Marks PRs stale after 30 days, closes after 40 days
- Exempts issues/PRs with specific labels

#### E2E Tests (`e2e-tests.yml`)

**Triggers:** Push to main, pull requests to main, and manual dispatch (`test_mode`: `web` default, `desktop`, or `both`).

**Purpose:** Run Playwright e2e tests — web specs sharded per file in the Playwright container, and desktop (Electron) tests on Ubuntu, macOS, and Windows. See [`e2e-tests/README.md`](../../e2e-tests/README.md).

#### Sync Claude Skills (`claude-skills-sync.yml`)

**Triggers:** Weekly schedule (Mondays 06:00 UTC) and manual dispatch.

**Purpose:** Run `scripts/sync-claude-skills.mjs` and open a PR when allowlisted skills drift from the `salesforcedx-vscode` monorepo.

## Composite Actions

This repository defines one local composite action; the other actions used by the workflows come from `salesforcecli/github-workflows`.

### 1. Set Up pnpm Workspace (`setup-pnpm/action.yml`)

**Purpose:** Enables Corepack, installs Node.js 22.x with the pnpm cache, and runs `pnpm install --frozen-lockfile` after checkout. Used by the paired hotfix workflows.

### 2. Shared actions

- `calculate-artifact-name`: Calculates artifact names with run isolation (`{base_name}-{run_number}-{mode}`)
- `vscode/publish-release-vsix`: Publishes GitHub release VSIXs to the VS Code Marketplace with `vsce publish --oidc`
- `vscode/check-ci-status`: Gates promotion on required CI checks

## Execution Scenarios

### Scenario 1: Normal Development Flow

```mermaid
sequenceDiagram
    participant Dev
    participant GitHub
    participant CI
    participant Release

    Dev->>GitHub: Push feature branch
    Dev->>GitHub: Create PR
    Dev->>GitHub: Merge to main
    GitHub->>CI: Trigger ci.yml
    CI->>CI: Run tests & package
    Note over Release: Scheduled daily at 04:00 UTC (or manual)
    Release->>Release: Detect changed extensions
    Release->>Release: Bump, package, create nightly GitHub Release
```

### Scenario 2: Manual Release

```mermaid
sequenceDiagram
    participant User
    participant Release
    participant Extensions

    User->>Release: Manual trigger (nightly.yml, manual-publish.yml, promote-stable.yml)
    Release->>Extensions: Release or publish the extension
```

### Scenario 3: Performance Monitoring

```mermaid
sequenceDiagram
    participant Dev
    participant GitHub
    participant Benchmark

    Dev->>GitHub: Push to main
    GitHub->>Benchmark: Trigger benchmark.yml
    Benchmark->>Benchmark: Run performance tests
    Benchmark->>GitHub: Report results in workflow logs
```

## Package Classification

### NPM Packages

- **Published:** `@salesforce/apex-language-server-extension-api`, by `publish-extension-api.yml` after each matching extension release.
- **Released by `release-npm.yml`:** `@salesforce/apex-lsp-shared`, `@salesforce/apex-lsp-parser-ast`, `@salesforce/apex-lsp-client`, and `@salesforce/apex-ls`. They remain manual-only until the packages have been created on npm and registered for trusted publishing.
- **Internal only:** `@salesforce/apex-lsp-compliant-services`, `@salesforce/apex-lsp-testbed`, and `@salesforce/esbuild-presets`.

### VS Code Extensions (1 total)

- `apex-lsp-vscode-extension` (unified: browser + desktop entry points)

## Artifact Management

### CI Artifacts

- **Name**: `vsix-packages-{run_number}-release` (CI passes base name `vsix-packages`)
- **Purpose**: PR-specific packaging
- **Retention**: 5 days
- **Contents**: VSIX files, MD5 checksum files (`.vsix.md5`), `checksums.md5`, and `checksums.json`

### Release Artifacts

- **Name**: `vsix-packages-{run_number}-release` (normal) or `vsix-packages-{run_number}-dry-run` (dry-run)
- **Purpose**: Release packaging with run isolation
- **Retention**: 5 days
- **Pattern**: `{base_name}-{run_number}-{mode}` where mode is `release` or `dry-run`
- **Contents**: VSIX files, MD5 checksum files (`.vsix.md5`), `checksums.md5`, and `checksums.json`

### MD5 Checksums

All VSIX extension files packaged by `package.yml` include MD5 checksums for verification:

- **Individual checksums**: Each VSIX file has a corresponding `.vsix.md5` file alongside it
  - Format: `{hash}  {filename}` (standard MD5 checksum format)
  - Example: `apex-language-server-extension-0.5.0.vsix.md5`

- **Combined checksums file**: `checksums.md5` contains all checksums in one file
  - Located at `packages/checksums.md5` in artifacts
  - Format: `{hash}  {relative-path}`

- **JSON checksums file**: `checksums.json` contains structured checksum data
  - Located at `packages/checksums.json` in artifacts
  - Format: JSON array with `file`, `md5`, and `size` fields
  - Used for workflow summary generation

- **Workflow Summary**: MD5 checksums are displayed in the workflow summary as a formatted table
  - Shows extension name, MD5 checksum, and file size
  - Accessible from the workflow run page

**Verification:**

To verify a VSIX file using its MD5 checksum:

```bash
# Download the VSIX and its .md5 file
# Verify using md5sum
md5sum -c extension-name.vsix.md5
```

## Safety Features

1. **Gated Publication**: Marketplace publication requires promotion or a manual dispatch; nightlies only create GitHub Releases
2. **Change Detection**: Only releases packages with changes
3. **CI Gates**: Promotions and Manual Publish check required CI results (for example `CI Complete`)
4. **Dry-run Support**: Full dry-run capability for testing
5. **Artifact Isolation**: PR artifacts don't interfere with releases
6. **Performance Monitoring**: Benchmarks run on every push and pull request
7. **Audit Logging**: Shared publish steps log release attempts

## Common Commands

### View Workflow Runs

```bash
# View all workflow runs
gh run list

# View specific workflow
gh run list --workflow=nightly.yml

# View workflow details
gh run view <run-id>
```

### Manual Triggers

```bash
# Trigger release workflow
gh workflow run nightly.yml

# Trigger with inputs
gh workflow run nightly.yml -f branch=main -f dry-run=true

# Trigger stable promotion
gh workflow run promote-stable.yml -f dry-run=true
```

## Troubleshooting

### Common Issues

1. **Artifact not found**: Check if package workflow completed successfully
2. **npm release plan or readiness fails**: Run `pnpm run release:config` after changing package dependencies or bundling, then run `pnpm run release:readiness`; see [Releasing the npm packages](../../docs/releasing-npm-packages.md).
3. **Permission errors**: Verify `IDEE_GH_TOKEN`, `VSCE_PERSONAL_ACCESS_TOKEN`, and `NPM_TOKEN` secrets are set, and that trusted publishers are registered for the OIDC workflows
4. **Branch issues**: Ensure workflows are called with correct branch parameter
5. **Script errors**: Check environment variables are set correctly

### Debug Steps

1. Check workflow run logs
2. Verify artifact upload/download
3. Confirm package.json versions
4. Check composite action outputs
5. Verify script environment variables

## Smart Version Bumping Strategy

The extension release workflows (in the shared `salesforcecli/github-workflows`) use a smart version bumping strategy that combines **conventional commits** with **VS Code's even/odd versioning** for pre-releases vs stable releases.

### Version Bumping Rules

#### **VS Code Even/Odd Strategy:**

- **Even minor versions** (0.2.x, 0.4.x): **Stable releases**
- **Odd minor versions** (0.3.x, 0.5.x): **Pre-releases**

#### **Conventional Commits:**

- **`fix:`** → **patch** bump (0.5.3 → 0.5.4)
- **`feat:`** → **minor** bump to the next odd minor (0.5.3 → 0.7.0)
- **`BREAKING CHANGE:`** → **major** bump with the first odd minor (0.5.3 → 1.1.0)

### Smart Bumping Examples

#### **Nightly (`nightly.yml`)**

| Current Version | Conventional Commit | New Version | Explanation                   |
| --------------- | ------------------- | ----------- | ----------------------------- |
| 0.1.0 (odd)     | `fix:`              | 0.1.1 (odd) | Patch bump, stays odd         |
| 0.1.0 (odd)     | `feat:`             | 0.3.0 (odd) | Minor bump, jumps to next odd |
| 0.2.0 (even)    | `feat:`             | 0.3.0 (odd) | Minor bump, jumps to next odd |
| 0.3.0 (odd)     | `feat:`             | 0.5.0 (odd) | Minor bump, jumps to next odd |

#### **Stable promotion (`promote-stable.yml`)**

Promotion rounds the odd minor up to the next even minor (e.g. `0.5.3` → `0.6.0`). `manual-publish.yml` accepts an optional `target-stable-version` override (valid semver with an even minor).

### Benefits

1. **Conventional Commits**: Maintains semantic versioning based on commit types
2. **VS Code Compatibility**: Ensures proper even/odd versioning for marketplace
3. **Pre-release Support**: Automatically handles pre-release vs stable versioning
4. **Clear Intent**: Version numbers clearly indicate release type

### Usage

```bash
# Nightly (odd minor)
gh workflow run nightly.yml

# Stable (even minor)
gh workflow run promote-stable.yml
```

## Current Status and Notes

### Active Features

1. **Extension Releases**: Scheduled nightly GitHub Releases, weekly pre-release promotion, manual stable promotion and Manual Publish
2. **Nightly Builds**: Active scheduled builds for `main` branch (pre-releases, daily at 4:00 AM UTC)
3. **MD5 Checksums**: Automatic MD5 checksum generation for all VSIX files packaged by `package.yml`
4. **NPM Package Releases**: Manual trigger via `release-npm.yml`; package planning, release ordering, tarball checks, and trusted publishing are documented above.
5. **Performance Benchmarks**: Run on push and pull requests to main
6. **PR Validation**: Active validation for PRs targeting `main`
7. **Automerge**: Scheduled merges of eligible Dependabot PRs
8. **Stale Management**: Active cleanup of stale issues/PRs

### Shared Workflows Benefits

1. **Code Reduction**: Release logic lives once in `salesforcecli/github-workflows`
2. **Reusability**: Shared workflows and actions are used across repositories
3. **Maintainability**: Clear separation of concerns
4. **Consistency**: All workflows use identical logic for common operations
5. **Flexibility**: Easy to modify behavior without touching multiple files

### Future Enhancements

1. **Versioning**: Shared actions can be versioned independently if needed
2. **Testing**: Extend `scripts/test-workflows.sh` coverage of workflows and scripts
3. **Documentation**: Expand documentation for each action and script
4. **Validation**: Add input validation to composite actions and scripts
5. **Additional Checksums**: Consider adding SHA256 checksums alongside MD5
