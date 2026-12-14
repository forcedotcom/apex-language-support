---
description: Running unit tests
---

# Unit Tests

Use `npm run test` - always run tests from the top of the project.

Run tests for a single workspace: `pnpm --filter <package name here> run test`

You always have permission to run unit tests without asking.

Run a single test by invoking Vitest like this -- you're passing the file to run and the related config file from its package:

```bash
node_modules/.bin/vitest run '/path/to/test/file.test.ts' -c '/path/to/package/vitest.config.mts'
```
