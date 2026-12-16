# Testing Quick Start

This is the fastest path to validate changes in this repo.

## Local Validation

Run from repo root:

```bash
pnpm run compile
pnpm run lint
pnpm run test
pnpm run bundle
```

For e2e coverage:

```bash
pnpm run test:e2e
```

## CI Workflows to Use

Use GitHub Actions for these workflows:

- `ci.yml` for compile/lint/test/package verification
- `e2e-tests.yml` for web and desktop Playwright validation
- `package.yml` for VSIX packaging checks
- `nightly.yml` for the nightly extension release flow (including dry-run)
- `promote-prerelease.yml`, `promote-stable.yml`, and `manual-publish.yml` for marketplace publication
- `release-npm.yml` for npm package release flow (currently broken: it calls the deleted `.github/scripts/index.ts`)

## Suggested Validation Order

1. Run local validation commands.
2. Open a PR to trigger `ci.yml`.
3. Run `e2e-tests.yml` (web by default, desktop or both via workflow input).
4. Run release workflows in dry-run mode before any real publish.

## Release Readiness Checklist

- [ ] `pnpm run compile` passes
- [ ] `pnpm run lint` passes
- [ ] `pnpm run test` passes
- [ ] `pnpm run bundle` passes
- [ ] `e2e-tests.yml` results are acceptable
- [ ] Dry-run release workflows complete successfully
- [ ] Required GitHub secrets are configured (`NPM_TOKEN`, `VSCE_PERSONAL_ACCESS_TOKEN`, `IDEE_GH_TOKEN`, etc.)
