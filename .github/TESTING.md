# Testing GitHub Actions Workflows

This document provides comprehensive guidance for testing the GitHub Actions CI/CD workflows in this repository.

## 🧪 Testing Strategy Overview

The testing strategy consists of multiple layers to ensure reliability:

1. **Local Validation** - Scripts and tools to test components locally
2. **Dry Run Workflows** - GitHub Actions that simulate releases without publishing
3. **Component Testing** - Individual workflow testing
4. **Integration Testing** - Full workflow testing with real artifacts

## 📋 Prerequisites

Before testing, ensure you have:

- Node.js 22.12.0 or later (Node 22.12+ and supported newer releases)
- pnpm (version pinned in `package.json` `packageManager`, enabled through Corepack)
- Git with access to the repository
- GitHub repository with Actions enabled

## 🚀 Quick Start Testing

### 1. Run Local Validation Script

```bash
# Make script executable (if not already)
chmod +x scripts/test-workflows.sh

# Run comprehensive local tests
./scripts/test-workflows.sh
```

This script will:

- ✅ Check the Node.js, pnpm, and Git environment
- ✅ Validate workflow file existence
- ✅ Check package.json scripts
- ✅ Test package detection logic
- ✅ Validate package structure
- ✅ Test change detection
- ✅ Verify version bumping logic
- ✅ Run the extension API SemVer and paired hotfix release tests in `.github/scripts/`
- ✅ Check artifact naming

### 2. Test Individual Components

There is no dedicated component-testing workflow. Use `workflow_dispatch` on an
individual workflow (for example `package.yml`) or run its `dry-run` input.

### 3. Run Dry Run Release

Simulate a release without publishing by dispatching a release workflow with
its dry-run input:

1. Go to **Actions** tab in GitHub
2. Select **"Nightly Release"** (or **"Promote Nightly to Pre-release"**, **"Promote Pre-release to Stable"**, **"Manual Publish"**, **"Release NPM Packages"**)
3. Set **dry-run** to `true` and configure any other inputs (for example **branch** for Nightly Release)

## 🔍 Detailed Testing Guide

### Testing Package Detection

```bash
# List packages by kind (extensions have a "publisher" field)
node -e "
const fs = require('fs');
const path = require('path');

for (const pkg of fs.readdirSync('packages')) {
  const file = path.join('packages', pkg, 'package.json');
  if (!fs.existsSync(file)) continue;
  const json = JSON.parse(fs.readFileSync(file, 'utf8'));
  const kind = json.publisher ? 'extension' : json.private ? 'private' : 'package';
  console.log(kind.padEnd(10), json.name);
}
"
```

### Testing Change Detection

```bash
# Test change detection logic
git diff --name-only HEAD~1 HEAD | grep "^packages/" | while read file; do
  pkg=$(echo $file | cut -d'/' -f2)
  echo "Changed package: $pkg"
done
```

### Testing Version Bumping

```bash
# Test version bump calculation
CURRENT_VERSION="1.2.3"
BUMP_TYPE="minor"

IFS='.' read -ra VERSION_PARTS <<< "$CURRENT_VERSION"
MAJOR="${VERSION_PARTS[0]}"
MINOR="${VERSION_PARTS[1]}"
PATCH="${VERSION_PARTS[2]}"

case "$BUMP_TYPE" in
  "major")
    NEW_VERSION="$((MAJOR + 1)).0.0"
    ;;
  "minor")
    NEW_VERSION="$MAJOR.$((MINOR + 1)).0"
    ;;
  "patch")
    NEW_VERSION="$MAJOR.$MINOR.$((PATCH + 1))"
    ;;
esac

echo "Current: $CURRENT_VERSION -> New: $NEW_VERSION"
```

## 🧩 Component-Specific Testing

### Testing CI Workflow

1. **Trigger on PR**: Create a test PR to trigger CI
2. **Check Matrix**: Verify tests run on multiple OS/Node versions
3. **Validate Artifacts**: Check that VSIX packages are created
4. **Coverage Reports**: Verify coverage artifacts are uploaded

### Testing Package Workflow

1. **Manual Trigger**: Use workflow_dispatch to test packaging
2. **Artifact Validation**: Check VSIX files are created correctly
3. **Naming Convention**: Verify artifact names follow conventions

### Testing Release Workflows

1. **Dry Run First**: Always run dry-run workflow before actual release
2. **Version Validation**: Check version bumping logic
3. **Change Detection**: Verify only changed packages are released
4. **Registry Testing**: Test publishing to different registries

## 🐛 Troubleshooting Common Issues

### Issue: Workflow Not Triggering

**Symptoms**: Workflow doesn't run when expected

**Solutions**:

- Check workflow file syntax: `yamllint .github/workflows/*.yml`
- Verify trigger conditions in workflow file
- Check branch protection rules
- Ensure Actions are enabled in repository settings

### Issue: Package Detection Failing

**Symptoms**: Wrong packages detected or missing packages

**Solutions**:

- Run local validation script: `./scripts/test-workflows.sh`
- Check package.json files for correct structure
- Verify publisher field presence/absence
- Run the package detection snippet above

### Issue: Version Bumping Incorrect

**Symptoms**: Wrong version calculated or no version bump

**Solutions**:

- Check commit message format (conventional commits)
- Verify version bump logic in workflow
- Test version calculation manually
- Check package.json version format

### Issue: Artifact Upload Failing

**Symptoms**: Artifacts not created or not downloadable

**Solutions**:

- Check artifact naming (avoid special characters)
- Verify file paths exist before upload
- Check GitHub Actions storage limits
- Ensure proper permissions

### Issue: Publishing Failing

**Symptoms**: Packages/extensions not published

**Solutions**:

- Verify secrets are configured correctly
- Check registry authentication
- Validate package.json structure
- Test with dry-run workflow first

## 🔧 Advanced Testing

### Testing with Different Branches

```bash
# Test workflow on feature branch
git checkout -b test-workflow
# Make changes
git commit -m "test: testing workflow changes"
git push origin test-workflow

# Trigger workflow manually with branch parameter
```

### Testing with Different Node Versions

```bash
# Test locally with different Node versions (engines: ^22.12.0 || >=24.0.0)
nvm use 22
pnpm run test

nvm use 24
pnpm run test

nvm use node
pnpm run test
```

### Testing Artifact Downloads

```bash
# Download artifacts from workflow run
gh run download <run-id> --dir artifacts

# Verify artifact contents
ls -la artifacts/
file artifacts/*.vsix
```

## 📊 Testing Checklist

Before running actual releases, ensure:

- [ ] Local validation script passes
- [ ] Dry run workflow completes successfully
- [ ] All required secrets are configured
- [ ] Package.json files are valid
- [ ] Version bumping logic is correct
- [ ] Change detection works as expected
- [ ] Artifact naming follows conventions
- [ ] Registry authentication is working

## 🚨 Emergency Testing

For urgent fixes or hotfixes:

1. **Quick Test**: Run local validation script
2. **Branch Test**: Test on feature branch first
3. **Dry Run**: Use dry-run workflow with specific packages
4. **Limited Release**: Release only changed packages
5. **Monitor**: Watch workflow execution closely

## 📝 Testing Logs

Keep track of testing results:

```bash
# Create testing log
echo "$(date): Testing workflow components" >> testing.log
./scripts/test-workflows.sh 2>&1 | tee -a testing.log
```

## 🔄 Continuous Testing

For ongoing development:

1. **Pre-commit**: Run local validation before commits
2. **PR Checks**: Ensure CI passes on all PRs
3. **Regular Dry Runs**: Test release process weekly
4. **Version Monitoring**: Track version bumps and releases

## 📚 Additional Resources

- [GitHub Actions Documentation](https://docs.github.com/en/actions)
- [Workflow Syntax Reference](https://docs.github.com/en/actions/using-workflows/workflow-syntax-for-github-actions)
- [Artifact Management](https://docs.github.com/en/actions/using-workflows/storing-workflow-data-as-artifacts)
- [Secrets Management](https://docs.github.com/en/actions/security-guides/encrypted-secrets)
