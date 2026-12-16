# GitHub Authentication & Token Security

This document outlines the authentication requirements and token usage across all GitHub workflows in this repository.

## 🔐 Required Secrets

### **Core GitHub Token**

- **Name**: `GITHUB_TOKEN` (automatically provided by GitHub Actions)
- **Usage**: All repository operations, GitHub CLI commands, releases, PRs
- **Permissions**:
  - `contents: write` - For commits, pushes, releases
  - `pull-requests: write` - For creating PRs
  - `packages: write` - For publishing packages

### **Marketplace Publishing Tokens**

- **Name**: `VSCE_PERSONAL_ACCESS_TOKEN`
- **Usage**: Publishing to Visual Studio Code Marketplace from the shared promotion workflows (`promote-prerelease.yml`, `promote-stable.yml`)
- **Permissions**: Marketplace publishing

- **OIDC trusted publishing** (no stored token): `publishVSCodeMarketplaceTrusted.yml` and `paired-hotfix-release.yml` publish to the VS Code Marketplace with `vsce publish --oidc`; `publishOpenVSXTrusted.yml` publishes to Open VSX with `ovsx publish --trusted-publishing`. These jobs declare `id-token: write`.

### **NPM Publishing Token**

- **Name**: `NPM_TOKEN`
- **Usage**: Publishing packages to npmjs.org in the paired hotfix workflows (`paired-hotfix-release.yml`, `resume-paired-hotfix-api.yml`). `release-npm.yml` and `publish-extension-api.yml` use npm trusted publishing instead.
- **Permissions**: NPM package publishing

### **Service Account Token**

- **Name**: `IDEE_GH_TOKEN` (`svc-idee-bot`)
- **Usage**: Release commits/tags with branch-protection bypass for extension releases, Dependabot automerge, and dispatching follow-up workflows with `gh workflow run`

## 🛡️ Authentication Security Measures

### **1. Token Validation**

The shared release workflow (`vscode-publish-extensions.yml`) validates GitHub authentication before pushing version bumps:

```bash
# Validate that required tokens are present
if [ -z "$GH_TOKEN" ]; then
  echo "❌ Error: GH_TOKEN is not set"
  exit 1
fi

# Test GitHub CLI authentication
if ! gh auth status >/dev/null 2>&1; then
  echo "❌ Error: GitHub CLI authentication failed"
  exit 1
fi
```

### **2. Environment Variable Usage**

Tokens are passed via environment variables to prevent command-line exposure:

```yaml
env:
  GH_TOKEN: ${{ secrets.IDEE_GH_TOKEN }}
  NPM_TOKEN: ${{ secrets.NPM_TOKEN }}
```

### **3. Least Privilege Permissions**

Most workflows have explicit permission declarations:

```yaml
permissions:
  contents: write # Only for operations that need it
  packages: write # Only for publishing workflows
  actions: read # Minimal required access
```

## 📋 Workflow Authentication Requirements

### **CI Workflow** (`ci.yml`)

- **Token**: `GITHUB_TOKEN` (automatic)
- **Operations**: Checkout, test, package
- **Permissions**: `contents: read`, `pull-requests: read`, `actions: read`

### **Package Workflow** (`package.yml`)

- **Token**: `GITHUB_TOKEN` (automatic)
- **Operations**: Checkout, build, upload artifacts
- **Permissions**: `contents: read`, `actions: read`

### **Release Workflow** (`nightly.yml`)

- **Token**: Repository secrets passed to the shared `vscode-publish-extensions.yml` via `secrets: inherit` (`IDEE_GH_TOKEN` for version-bump commits, tags, and GitHub releases)
- **Operations**: Orchestrate nightly releases (version bump, tag, package, GitHub release)
- **Permissions**: `contents: write`, `packages: write`, `actions: read`

### **Promotion Workflows** (`promote-prerelease.yml`, `promote-stable.yml`)

- **Token**: `IDEE_GH_TOKEN`, `VSCE_PERSONAL_ACCESS_TOKEN` (via `secrets: inherit` to the shared workflows)
- **Operations**: Publish to the VS Code Marketplace, tag, create releases, dispatch Open VSX and extension API publish workflows
- **Permissions**: `contents: write`, `packages: write`, `actions: read`

### **Release NPM Workflow** (`release-npm.yml`)

- **Token**: `GITHUB_TOKEN` and GitHub Actions OIDC; no stored npm token
- **Operations**: Plans, builds, packs, publishes, verifies, and tags npm package releases.
- **Permissions**: Workflow `contents: read`; reusable release jobs receive `contents: write` to create tags and `id-token: write` for npm trusted publishing.

### **Automerge Workflow** (`automerge.yml`)

- **Token**: `IDEE_GH_TOKEN` (`svc-idee-bot` service account)
- **Operations**: Directly merges eligible Dependabot PRs via `salesforcecli/github-workflows` reusable workflow; does **not** use GitHub's repo-level auto-merge toggle
- **Permissions**: `contents: write`, `pull-requests: write`, `checks: read`, `actions: read`
- **Guards**: Only minor/patch version bumps are merged; major bumps are skipped; `svc-idee-bot` is in the branch-protection bypass list so no human review is required for bot merges

### **Validate PR Workflow** (`validatePR.yml`)

- **Token**: `GITHUB_TOKEN` (automatic)
- **Operations**: PR validation (shared `validatePR.yml`) and dependency install
- **Permissions**: `contents: read`, `pull-requests: read`, `actions: read` (the shared validation job uses `pull-requests: write`)

### **Benchmark Workflow** (`benchmark.yml`)

- **Token**: `GITHUB_TOKEN` (automatic)
- **Operations**: Performance benchmarking (results in workflow logs)
- **Permissions**: Repository default (no explicit `permissions` block)

### **Stale Workflow** (`stale.yml`)

- **Token**: `GITHUB_TOKEN` (automatic)
- **Operations**: Close stale issues and PRs
- **Permissions**: `issues: write`, `pull-requests: write`, `actions: read`

## 🔒 Security Best Practices

### **1. Token Rotation**

- Rotate `VSCE_PERSONAL_ACCESS_TOKEN` and `NPM_TOKEN` regularly
- Use minimal required permissions for each token
- Set expiration dates on PAT tokens

### **2. Audit Logging**

All authentication events are logged:

```bash
# Audit log entry example
[2024-01-15T10:30:00Z] AUTH_ATTEMPT: actor=github-actions, repo=owner/repo, operation=git_push, success=true
```

### **3. Input Validation**

All workflow inputs are validated for security threats:

- Path traversal attempts
- XSS attempts
- Malicious command injection

### **4. Error Handling**

Authentication failures are handled gracefully:

```bash
if ! gh auth status >/dev/null 2>&1; then
  echo "❌ Error: GitHub CLI authentication failed"
  exit 1
fi
```

## 🚨 Troubleshooting

### **Common Authentication Issues**

1. **"GH_TOKEN is not set"**

   - Ensure the workflow has proper permissions
   - Check that the token is being passed correctly

2. **"GitHub CLI authentication failed"**

   - Verify the token has the required permissions
   - Check if the token has expired

3. **"Permission denied" errors**

   - Review workflow permissions
   - Ensure branch protection rules allow the operation

4. **Marketplace publishing failures**
   - Verify `VSCE_PERSONAL_ACCESS_TOKEN` is set for the promotion workflows
   - For OIDC publishing, verify the trusted publisher is registered against the publishing workflow file
   - Check token permissions for marketplace publishing

### **Debugging Steps**

1. **Enable debug logging**:

   ```bash
   export GITHUB_TOKEN_DEBUG=1
   ```

2. **Test authentication manually**:

   ```bash
   gh auth status
   ```

3. **Check token permissions**:
   ```bash
   gh api user
   ```

## 📞 Security Contact

For authentication security issues, contact:

- **Email**: security@forcedotcom.com
- **Subject**: [SECURITY] Apex Language Support - Authentication Issue

## 🔄 Token Rotation Schedule

- **GITHUB_TOKEN**: Automatic (managed by GitHub)
- **VSCE_PERSONAL_ACCESS_TOKEN**: Every 90 days
- **NPM_TOKEN**: Every 90 days

## 📊 Monitoring

All authentication events are monitored and logged for:

- Failed authentication attempts
- Unusual access patterns
- Token usage statistics
- Security policy violations
