#!/usr/bin/env node
/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

// Tests for npm-release.mjs. Fixtures are pnpm workspaces in git repos; a
// fake npm (NPM_RELEASE_NPM) serves `view` and `publish` from a JSON file.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { strict as assert } from 'node:assert';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

const repo = process.cwd();
const script = join(repo, '.github', 'scripts', 'npm-release.mjs');
const fixtureRoot = join(tmpdir(), `npm-release-${process.pid}`);
const fakeNpm = join(fixtureRoot, 'fake-npm.mjs');

const git = (cwd, ...args) =>
  execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

const FAKE_NPM = `#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
const semver = createRequire(${JSON.stringify(join(repo, 'package.json'))})('semver');
const file = process.env.FAKE_NPM_REGISTRY;
const registry = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
const [command, ...args] = process.argv.slice(2);
const notFound = () => {
  console.log(JSON.stringify({ error: { code: 'E404', summary: 'Not found' } }));
  process.exit(1);
};
if (command === 'view') {
  const [spec, field] = args.filter((arg) => !arg.startsWith('-'));
  const at = spec.lastIndexOf('@');
  const name = at > 0 ? spec.slice(0, at) : spec;
  const range = at > 0 ? spec.slice(at + 1) : 'latest';
  const pkg = registry[name];
  if (!pkg) notFound();
  const versions = pkg.tags[range]
    ? [pkg.tags[range]]
    : Object.keys(pkg.versions).filter((v) => semver.satisfies(v, range));
  if (versions.length === 0) notFound();
  const values = versions.map((version) =>
    field === 'version'
      ? version
      : { name, version, dist: { integrity: pkg.versions[version] }, 'dist-tags': pkg.tags },
  );
  console.log(JSON.stringify(values.length === 1 ? values[0] : values));
} else if (command === 'publish') {
  const tarball = args[0];
  const manifest = JSON.parse(
    execFileSync('tar', ['-xzOf', tarball, 'package/package.json'], { encoding: 'utf8' }),
  );
  if ((process.env.FAKE_NPM_FAIL_PUBLISH ?? '').split(',').includes(manifest.name)) {
    console.error('publish failed');
    process.exit(1);
  }
  const integrity = 'sha512-' + createHash('sha512').update(readFileSync(tarball)).digest('base64');
  const tag = args[args.indexOf('--tag') + 1];
  const pkg = (registry[manifest.name] ??= { versions: {}, tags: {} });
  pkg.versions[manifest.version] = integrity;
  pkg.tags[tag] = manifest.version;
  writeFileSync(file, JSON.stringify(registry));
} else {
  console.error('fake npm: unsupported command ' + command);
  process.exit(1);
}
`;

/** Converts `{ name: ['1.0.0'] }` into the fake registry's format. */
const registryOf = (published) =>
  Object.fromEntries(
    Object.entries(published).map(([name, versions]) => [
      name,
      {
        versions: Object.fromEntries(versions.map((v) => [v, 'sha512-fake'])),
        tags: { latest: versions.at(-1) },
      },
    ]),
  );

const writeJson = (path, value) => {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
};

const writeManifest = (dir, pkgDir, manifest) =>
  writeJson(join(dir, 'packages', pkgDir, 'package.json'), {
    version: '1.0.0',
    ...manifest,
  });

const initRepo = (dir) => {
  mkdirSync(dir, { recursive: true });
  git(dir, 'init', '--quiet');
  git(dir, 'config', 'user.email', 'test@example.com');
  git(dir, 'config', 'user.name', 'Test');
  git(dir, 'config', 'commit.gpgsign', 'false');
  git(dir, 'config', 'tag.gpgsign', 'false');
  writeFileSync(
    join(dir, 'pnpm-workspace.yaml'),
    'packages:\n  - packages/*\n',
  );
  writeJson(join(dir, 'package.json'), { name: 'root', private: true });
};

const commitAll = (dir, message) => {
  git(dir, 'add', '.');
  git(dir, 'commit', '--quiet', '--allow-empty', '-m', message);
};

const commit = (dir, pkgDir, message) => {
  writeFileSync(join(dir, 'packages', pkgDir, 'src.ts'), `// ${message}\n`);
  commitAll(dir, message);
};

// The standard workspace:
//   shared                       level 0
//   core    -> shared ^          level 1
//   plugin  -> shared ^ (peer)   level 1
//   tilde   -> shared ~          level 1
//   app     -> core exact        level 2
//   bundler bundles secret (private) through its source map
//   secret (private), ext (VS Code extension), api (excluded)
const PACKAGES = {
  shared: { name: '@scope/shared' },
  core: {
    name: '@scope/core',
    dependencies: { '@scope/shared': 'workspace:^' },
  },
  plugin: {
    name: '@scope/plugin',
    peerDependencies: { '@scope/shared': 'workspace:^' },
  },
  tilde: {
    name: '@scope/tilde',
    dependencies: { '@scope/shared': 'workspace:~' },
  },
  app: {
    name: '@scope/app',
    dependencies: { '@scope/core': 'workspace:*' },
  },
  bundler: {
    name: '@scope/bundler',
    main: 'index.js',
    devDependencies: { '@scope/secret': 'workspace:*' },
  },
  secret: { name: '@scope/secret', private: true },
  ext: { name: 'ext', engines: { vscode: '^1.90.0' } },
  api: { name: '@scope/api' },
};

const writeBundle = (dir, pkgDir, sources, { map = true } = {}) => {
  const base = join(dir, 'packages', pkgDir);
  writeFileSync(
    join(base, 'index.js'),
    `"use strict";\n${map ? '//# sourceMappingURL=index.js.map\n' : ''}`,
  );
  if (map) {
    writeJson(join(base, 'index.js.map'), {
      version: 3,
      sources,
      mappings: '',
    });
  }
};

const writeStandard = (dir) => {
  for (const [pkgDir, manifest] of Object.entries(PACKAGES)) {
    writeManifest(dir, pkgDir, manifest);
    writeFileSync(join(dir, 'packages', pkgDir, 'src.ts'), '// init\n');
  }
  writeBundle(dir, 'bundler', [
    '../secret/src.ts',
    'src.ts',
    'webpack://dep/src/index.ts',
    '../../node_modules/dep/index.js',
  ]);
};

const run = (dir, args, env = {}) => {
  try {
    const output = execFileSync('node', [script, ...args], {
      cwd: dir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        GITHUB_OUTPUT: '',
        GITHUB_STEP_SUMMARY: '',
        NPM_RELEASE_NPM: fakeNpm,
        NPM_RELEASE_POLL_MS: '0',
        NPM_RELEASE_PLAN: join(dir, 'out', 'plan.json'),
        NPM_RELEASE_PACK_DIR: join(dir, 'out'),
        FAKE_NPM_REGISTRY: join(dir, 'registry.json'),
        ...env,
      },
    });
    return { status: 0, output };
  } catch (error) {
    return { status: error.status, output: `${error.stdout}${error.stderr}` };
  }
};

const configFile = (dir) => join(dir, '.github', 'npm-release.json');
const readConfigFile = (dir) =>
  JSON.parse(readFileSync(configFile(dir), 'utf8'));

let standardConfig;
let fixtureCount = 0;

/** A git repo with the standard workspace and its generated release file. */
const fixture = () => {
  const dir = join(fixtureRoot, `f${++fixtureCount}`);
  initRepo(dir);
  writeStandard(dir);
  writeJson(configFile(dir), standardConfig);
  commitAll(dir, 'chore: initial');
  return dir;
};

const setRegistry = (dir, published) =>
  writeJson(join(dir, 'registry.json'), registryOf(published));

const plan = (dir, packages, published = {}) => {
  setRegistry(dir, published);
  const { status, output } = run(dir, ['plan'], {
    NPM_RELEASE_PACKAGES: packages,
  });
  const result =
    status === 0
      ? JSON.parse(readFileSync(join(dir, 'out', 'plan.json'), 'utf8'))
      : null;
  return { status, output, result };
};

const summary = (result) =>
  result.releases.map(
    ({ name, version, bump, level }) => `${level}:${name}@${version}:${bump}`,
  );

/** Mirrors the workflow: tag a child commit that materializes the manifest. */
const tagRelease = (dir, tag) => {
  const sourceSha = git(dir, 'rev-parse', 'HEAD');
  const [, pkgDir, version] = /^(.+)-v(\d.*)$/.exec(tag);
  const manifestPath = join(dir, 'packages', pkgDir, 'package.json');
  const original = readFileSync(manifestPath, 'utf8');
  writeFileSync(
    manifestPath,
    `${JSON.stringify({ ...JSON.parse(original), version }, null, 2)}\n`,
  );
  git(dir, 'add', manifestPath);
  const tree = git(dir, 'write-tree');
  writeFileSync(manifestPath, original);
  git(dir, 'add', manifestPath);
  const child = git(
    dir,
    'commit-tree',
    tree,
    '-p',
    sourceSha,
    '-m',
    `chore(release): npm ${tag} [skip ci]`,
  );
  git(dir, 'tag', '--annotate', tag, child, '--message', tag);
};

/** Tags every public package at 1.0.0 and marks it published. */
const releasedAll = (dir) => {
  const published = {};
  for (const pkgDir of [
    'shared',
    'core',
    'plugin',
    'tilde',
    'app',
    'bundler',
  ]) {
    tagRelease(dir, `${pkgDir}-v1.0.0`);
    published[PACKAGES[pkgDir].name] = ['1.0.0'];
  }
  return published;
};

const readOutputs = (file) =>
  Object.fromEntries(
    readFileSync(file, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => [
        line.slice(0, line.indexOf('=')),
        line.slice(line.indexOf('=') + 1),
      ]),
  );

before(() => {
  mkdirSync(fixtureRoot, { recursive: true });
  writeFileSync(fakeNpm, FAKE_NPM);
  chmodSync(fakeNpm, 0o755);
  const dir = join(fixtureRoot, 'template');
  initRepo(dir);
  writeStandard(dir);
  writeJson(configFile(dir), {
    packageManager: 'pnpm',
    exclude: ['@scope/api'],
    maxLevels: 4,
  });
  const { status, output } = run(dir, ['config']);
  assert.equal(status, 0, output);
  standardConfig = readConfigFile(dir);
});

after(() => rmSync(fixtureRoot, { recursive: true, force: true }));

// --- Discovery and the release file ----------------------------------------

test('config discovers runtime edges, levels and source-map bundles', () => {
  const { packages, exclude } = standardConfig;
  assert.deepEqual(exclude, ['@scope/api']);
  assert.deepEqual(Object.keys(packages), [
    '@scope/app',
    '@scope/bundler',
    '@scope/core',
    '@scope/plugin',
    '@scope/shared',
    '@scope/tilde',
  ]);
  assert.deepEqual(packages['@scope/core'], {
    path: 'packages/core',
    dependsOn: {
      '@scope/shared': { field: 'dependencies', spec: 'workspace:^' },
    },
    bundles: [],
    level: 1,
  });
  assert.deepEqual(packages['@scope/plugin'].dependsOn, {
    '@scope/shared': { field: 'peerDependencies', spec: 'workspace:^' },
  });
  assert.equal(packages['@scope/app'].level, 2);
  assert.equal(packages['@scope/shared'].level, 0);
  // devDependencies don't order releases; the map's own and remote sources
  // and node_modules inputs aren't bundles.
  assert.deepEqual(packages['@scope/bundler'], {
    path: 'packages/bundler',
    dependsOn: {},
    bundles: ['@scope/secret'],
    level: 0,
  });
});

test('config --check passes when current and names what is stale', () => {
  const dir = fixture();
  assert.equal(run(dir, ['config', '--check']).status, 0);

  const edited = readConfigFile(dir);
  edited.packages['@scope/bundler'].bundles = [];
  writeJson(configFile(dir), edited);
  const stale = run(dir, ['config', '--check']);
  assert.equal(stale.status, 1);
  assert.match(
    stale.output,
    /out of date for @scope\/bundler; regenerate it with `pnpm run release:config`/,
  );

  assert.equal(run(dir, ['config']).status, 0);
  assert.deepEqual(readConfigFile(dir), standardConfig);
});

test('config keeps hand-written fields and checks overrides', () => {
  const dir = fixture();
  const edited = readConfigFile(dir);
  edited.packages['@scope/bundler'].bundlesOverride = {
    add: ['@scope/shared'],
    reason: 'loaded at runtime from a generated file',
  };
  writeJson(configFile(dir), edited);
  assert.equal(run(dir, ['config']).status, 0);
  assert.deepEqual(readConfigFile(dir), edited);
  assert.equal(run(dir, ['config', '--check']).status, 0);

  edited.packages['@scope/bundler'].bundlesOverride = {
    add: ['@scope/secret', '@scope/nope'],
    remove: ['@scope/core'],
  };
  writeJson(configFile(dir), edited);
  const bad = run(dir, ['config', '--check']);
  assert.equal(bad.status, 1);
  assert.match(bad.output, /bundlesOverride needs a reason/);
  assert.match(bad.output, /add lists unknown package @scope\/nope/);
  assert.match(bad.output, /add @scope\/secret is detected anyway/);
  assert.match(bad.output, /remove @scope\/core isn't detected/);
});

test('config rejects graphs that cannot be released', () => {
  const dir = join(fixtureRoot, 'bad-graph');
  initRepo(dir);
  writeManifest(dir, 'secret', { name: '@x/secret', private: true });
  writeManifest(dir, 'leaky', {
    name: '@x/leaky',
    dependencies: { '@x/secret': 'workspace:*' },
  });
  writeManifest(dir, 'a', {
    name: '@x/a',
    dependencies: { '@x/b': 'workspace:^' },
  });
  writeManifest(dir, 'b', {
    name: '@x/b',
    peerDependencies: { '@x/a': 'workspace:^' },
  });
  writeManifest(dir, 'nomap', { name: '@x/nomap', main: 'index.js' });
  writeBundle(dir, 'nomap', [], { map: false });
  writeManifest(dir, 'missing', { name: '@x/missing', main: 'out/index.js' });
  writeManifest(dir, 'double', {
    name: '@x/double',
    main: 'index.js',
    dependencies: { '@x/c': 'workspace:^' },
  });
  writeBundle(dir, 'double', ['../c/src.ts']);
  writeManifest(dir, 'c', { name: '@x/c' });
  writeManifest(dir, 'd1', {
    name: '@x/d1',
    dependencies: { '@x/c': '^1.0.0' },
  });
  writeManifest(dir, 'd2', {
    name: '@x/d2',
    dependencies: { '@x/d1': '^1.0.0' },
  });
  writeJson(configFile(dir), {
    packageManager: 'pnpm',
    exclude: ['@x/gone'],
    maxLevels: 2,
  });
  const { status, output } = run(dir, ['config']);
  assert.equal(status, 1);
  assert.match(
    output,
    /@x\/leaky: dependencies has @x\/secret, which can't be installed from npm because it is marked "private": true/,
  );
  assert.match(output, /Dependency cycle: @x\/a -> @x\/b -> @x\/a/);
  assert.match(output, /@x\/nomap: entry point index.js has no source map/);
  assert.match(
    output,
    /@x\/missing: main points at out\/index.js, which isn't in the package/,
  );
  assert.match(
    output,
    /@x\/double: @x\/c is bundled and also in dependencies; move it to devDependencies/,
  );
  assert.match(output, /@x\/d2 is at level 2, but maxLevels is 2/);
  assert.match(
    output,
    /exclude lists @x\/gone, which isn't a workspace package/,
  );
  assert(!existsSync(configFile(dir)) || !readConfigFile(dir).packages);
});

test('config refuses package managers without an adapter', () => {
  const dir = fixture();
  writeJson(configFile(dir), { ...standardConfig, packageManager: 'yarn' });
  const { status, output } = run(dir, ['config', '--check']);
  assert.equal(status, 1);
  assert.match(output, /Package manager "yarn" isn't supported yet/);
});

// --- Planning -------------------------------------------------------------

test('first publish releases everything selected, level by level', () => {
  const dir = fixture();
  const { status, result, output } = plan(dir, 'all');
  assert.equal(status, 0, output);
  assert.deepEqual(summary(result), [
    '0:@scope/bundler@1.0.0:initial',
    '0:@scope/shared@1.0.0:initial',
    '1:@scope/core@1.0.0:initial',
    '1:@scope/plugin@1.0.0:initial',
    '1:@scope/tilde@1.0.0:initial',
    '2:@scope/app@1.0.0:initial',
  ]);
  assert(result.releases.every((r) => r.firstPublish));
  assert.match(
    output,
    /\| 2 \| `@scope\/app` \| — \| initial \| 1\.0\.0 \| first publish \|/,
  );
});

test('"changed" never first-publishes and explains every skip', () => {
  const dir = fixture();
  const { status, result, output } = plan(dir, 'changed');
  assert.equal(status, 0, output);
  assert.equal(result.releases.length, 0);
  const reasons = Object.fromEntries(
    result.skipped.map((s) => [s.name, s.reason]),
  );
  assert.match(reasons['@scope/secret'], /private/);
  assert.match(reasons.ext, /VS Code extension/);
  assert.match(
    reasons['@scope/api'],
    /excluded in \.github\/npm-release\.json/,
  );
  assert.match(reasons['@scope/shared'], /never released/);
});

test('bumps come from Conventional Commits in each package folder', () => {
  const dir = fixture();
  const published = releasedAll(dir);
  commit(dir, 'shared', 'fix(shared): correct a thing');
  commit(dir, 'core', 'feat(core): add a thing');
  commit(dir, 'tilde', 'chore(tilde): tidy');
  const { status, result, output } = plan(dir, 'changed', published);
  assert.equal(status, 0, output);
  // app pins core exactly, so core's minor releases it as a patch.
  assert.deepEqual(summary(result), [
    '0:@scope/shared@1.0.1:patch',
    '1:@scope/core@1.1.0:minor',
    '2:@scope/app@1.0.1:patch',
  ]);
  assert.equal(result.releases[1].baselineTag, 'core-v1.0.0');
  assert.match(
    result.skipped.find((s) => s.name === '@scope/tilde').reason,
    /no fix\/feat\/breaking commits since tilde-v1.0.0/,
  );
  assert.deepEqual(result.versions, {
    '@scope/app': '1.0.1',
    '@scope/core': '1.1.0',
    '@scope/shared': '1.0.1',
  });
});

test('breaking changes (! or footer) bump major; the highest bump wins', () => {
  const dir = fixture();
  tagRelease(dir, 'shared-v1.2.3');
  commit(dir, 'shared', 'fix(shared): small');
  commit(dir, 'shared', 'feat(shared)!: remove an export');
  const first = plan(dir, 'shared', { '@scope/shared': ['1.2.3'] });
  assert.equal(first.status, 0, first.output);
  assert.equal(first.result.releases[0].version, '2.0.0');

  tagRelease(dir, 'bundler-v0.4.0');
  commit(dir, 'bundler', 'refactor: rework\n\nBREAKING CHANGE: new API');
  const second = plan(dir, 'bundler', { '@scope/bundler': ['0.4.0'] });
  assert.equal(second.status, 0, second.output);
  assert.deepEqual(summary(second.result), ['0:@scope/bundler@1.0.0:major']);
});

test('dependents are released when their published range is outgrown', () => {
  const dir = fixture();
  const published = releasedAll(dir);

  commit(dir, 'shared', 'fix(shared): patch');
  let planned = plan(dir, 'changed', published);
  assert.equal(planned.status, 0, planned.output);
  assert.deepEqual(summary(planned.result), ['0:@scope/shared@1.0.1:patch']);

  commit(dir, 'shared', 'feat(shared): minor');
  planned = plan(dir, 'changed', published);
  assert.equal(planned.status, 0, planned.output);
  assert.deepEqual(summary(planned.result), [
    '0:@scope/shared@1.1.0:minor',
    '1:@scope/tilde@1.0.1:patch',
  ]);
  assert.deepEqual(planned.result.releases[1].reasons, [
    '@scope/shared 1.1.0 is outside dependencies ~1.0.0',
  ]);

  commit(dir, 'shared', 'feat(shared)!: major');
  planned = plan(dir, 'changed', published);
  assert.equal(planned.status, 0, planned.output);
  // core is a patch, plugin's peer makes it major, and app (exact on core)
  // follows core: dependents of dependents.
  assert.deepEqual(summary(planned.result), [
    '0:@scope/shared@2.0.0:major',
    '1:@scope/core@1.0.1:patch',
    '1:@scope/plugin@2.0.0:major',
    '1:@scope/tilde@1.0.1:patch',
    '2:@scope/app@1.0.1:patch',
  ]);
  assert.deepEqual(
    planned.result.releases.find((r) => r.name === '@scope/app').reasons,
    ['@scope/core 1.0.1 is outside dependencies 1.0.0'],
  );
});

test('a change in a bundled private package releases the bundler', () => {
  const dir = fixture();
  const published = releasedAll(dir);
  commit(dir, 'secret', 'feat(secret): faster');
  const { status, result, output } = plan(dir, 'changed', published);
  assert.equal(status, 0, output);
  assert.deepEqual(summary(result), ['0:@scope/bundler@1.1.0:minor']);
});

test('a published, unchanged dependency is pinned at its tagged version', () => {
  const dir = fixture();
  tagRelease(dir, 'shared-v1.4.0');
  tagRelease(dir, 'core-v2.0.0');
  commit(dir, 'core', 'fix(core): patch');
  const published = { '@scope/shared': ['1.4.0'], '@scope/core': ['2.0.0'] };
  const { status, result, output } = plan(dir, 'core', published);
  assert.equal(status, 0, output);
  assert.deepEqual(summary(result), ['0:@scope/core@2.0.1:patch']);
  assert.deepEqual(result.versions, {
    '@scope/core': '2.0.1',
    '@scope/shared': '1.4.0',
  });
});

test('plan refuses packages that cannot be released', () => {
  const dir = fixture();
  const cases = [
    [
      'secret',
      /@scope\/secret cannot be released here: it is marked "private": true/,
    ],
    ['ext', /VS Code extension/],
    ['api', /excluded in \.github\/npm-release\.json/],
    ['nope', /Unknown package: nope/],
    [
      'core',
      /depends on @scope\/shared, which has no published release; include it in this run/,
    ],
    ['app', /depends on @scope\/core, which has no published release/],
  ];
  for (const [selection, expected] of cases) {
    const { status, output } = plan(dir, selection);
    assert.equal(status, 1, selection);
    assert.match(output, expected, selection);
  }

  tagRelease(dir, 'shared-v1.0.0');
  const noCommits = plan(dir, 'shared', { '@scope/shared': ['1.0.0'] });
  assert.equal(noCommits.status, 1);
  assert.match(
    noCommits.output,
    /no fix\/feat\/breaking commits since shared-v1.0.0/,
  );

  commit(dir, 'shared', 'fix(shared): x');
  const orphan = plan(dir, 'shared', { '@scope/shared': ['1.0.0', '1.0.1'] });
  assert.equal(orphan.status, 1);
  assert.match(
    orphan.output,
    /already on npm but tag shared-v1.0.1 is missing/,
  );
});

test('plan refuses a hand-written range that rejects a new version', () => {
  const dir = fixture();
  writeManifest(dir, 'tilde', {
    name: '@scope/tilde',
    dependencies: { '@scope/shared': '~1.0.0' },
  });
  assert.equal(run(dir, ['config']).status, 0);
  commitAll(dir, 'chore: pin shared');
  const published = releasedAll(dir);
  commit(dir, 'shared', 'feat(shared): minor');
  const { status, output } = plan(dir, 'changed', published);
  assert.equal(status, 1);
  assert.match(
    output,
    /@scope\/tilde: dependencies\.@scope\/shared is "~1\.0\.0", which doesn't accept 1\.1\.0; update it in source/,
  );
});

test('plan refuses a release file that is out of date', () => {
  const dir = fixture();
  writeManifest(dir, 'tilde', {
    name: '@scope/tilde',
    dependencies: { '@scope/core': 'workspace:^' },
  });
  writeManifest(dir, 'new', { name: '@scope/new' });
  const { status, output } = plan(dir, 'all');
  assert.equal(status, 1);
  assert.match(
    output,
    /@scope\/tilde: dependencies in \.github\/npm-release\.json are out of date/,
  );
  assert.match(
    output,
    /@scope\/new is missing from \.github\/npm-release\.json/,
  );
});

test('tags on unrelated history or unmerged branches are not baselines', () => {
  const dir = fixture();
  const main = git(dir, 'branch', '--show-current');
  git(dir, 'checkout', '--quiet', '--orphan', 'other');
  git(dir, 'commit', '--quiet', '--allow-empty', '-m', 'chore: unrelated');
  git(dir, 'tag', '--annotate', 'shared-v9.0.0', '--message', 'unrelated');
  git(dir, 'checkout', '--quiet', main);
  const unrelated = plan(dir, 'shared');
  assert.equal(unrelated.status, 0, unrelated.output);
  assert.deepEqual(summary(unrelated.result), [
    '0:@scope/shared@1.0.0:initial',
  ]);

  // A plain tag on an unmerged child of main is not a baseline, even though
  // its parent is on main. Only release commits get the parent fallback.
  tagRelease(dir, 'shared-v1.0.0');
  git(dir, 'checkout', '--quiet', '-b', 'feature');
  commit(dir, 'shared', 'feat(shared)!: unmerged rewrite');
  git(dir, 'tag', '--annotate', 'shared-v5.0.0', '--message', 'feature');
  git(dir, 'checkout', '--quiet', main);
  commit(dir, 'shared', 'fix(shared): on main');
  const sibling = plan(dir, 'shared', { '@scope/shared': ['1.0.0', '5.0.0'] });
  assert.equal(sibling.status, 0, sibling.output);
  assert.equal(sibling.result.releases[0].baselineTag, 'shared-v1.0.0');
  assert.deepEqual(summary(sibling.result), ['0:@scope/shared@1.0.1:patch']);
});

// --- Packing and publishing -------------------------------------------------

test('pack checks tarballs and writes one output per level', () => {
  const dir = fixture();
  const published = releasedAll(dir);
  commit(dir, 'shared', 'feat(shared)!: major');
  assert.equal(plan(dir, 'changed', published).status, 0);
  assert.equal(run(dir, ['prepare']).status, 0);
  const outputs = join(dir, 'outputs.txt');
  writeFileSync(outputs, '');
  const packed = run(dir, ['pack'], { GITHUB_OUTPUT: outputs });
  assert.equal(packed.status, 0, packed.output);

  const levels = readOutputs(outputs);
  const names = (level) =>
    JSON.parse(levels[`level-${level}`]).map((e) => e.name);
  assert.deepEqual(names(0), ['@scope/shared']);
  assert.deepEqual(names(1), ['@scope/core', '@scope/plugin', '@scope/tilde']);
  assert.deepEqual(names(2), ['@scope/app']);
  assert.deepEqual(names(3), []);

  const [core] = JSON.parse(levels['level-1']);
  assert.equal(core.version, '1.0.1');
  assert.equal(core.requires, '@scope/shared');
  const bytes = readFileSync(join(dir, 'out', core.file));
  assert.equal(core.sha256, createHash('sha256').update(bytes).digest('hex'));
  const manifest = JSON.parse(
    execFileSync(
      'tar',
      ['-xzOf', join(dir, 'out', core.file), 'package/package.json'],
      {
        encoding: 'utf8',
      },
    ),
  );
  assert.deepEqual(manifest.dependencies, { '@scope/shared': '^2.0.0' });
});

test('publish-one publishes in level order and verifies npm', () => {
  const dir = fixture();
  assert.equal(plan(dir, 'all').status, 0);
  assert.equal(run(dir, ['prepare']).status, 0);
  const outputs = join(dir, 'outputs.txt');
  writeFileSync(outputs, '');
  assert.equal(run(dir, ['pack'], { GITHUB_OUTPUT: outputs }).status, 0);
  const levels = readOutputs(outputs);
  const entry = (name) =>
    Object.values(levels)
      .flatMap((value) => JSON.parse(value))
      .find((e) => e.name === name);
  const publish = (name, env = {}) => {
    const e = entry(name);
    return run(dir, ['publish-one'], {
      NPM_RELEASE_TARBALL: join(dir, 'out', e.file),
      NPM_RELEASE_SHA256: e.sha256,
      NPM_RELEASE_NAME: e.name,
      NPM_RELEASE_VERSION: e.version,
      NPM_RELEASE_REQUIRES: e.requires,
      ...env,
    });
  };

  const early = publish('@scope/core');
  assert.equal(early.status, 1);
  assert.match(
    early.output,
    /needs @scope\/shared@\^1\.0\.0, which isn't on npm/,
  );

  const failed = publish('@scope/shared', {
    FAKE_NPM_FAIL_PUBLISH: '@scope/shared',
  });
  assert.notEqual(failed.status, 0);

  const ok = publish('@scope/shared');
  assert.equal(ok.status, 0, ok.output);
  assert.match(ok.output, /`@scope\/shared@1\.0\.0`: published under `latest`/);
  assert.equal(publish('@scope/core').status, 0);

  const again = publish('@scope/shared');
  assert.equal(again.status, 0, again.output);
  assert.match(again.output, /already on npm with the same contents/);

  const tampered = publish('@scope/shared', {
    NPM_RELEASE_SHA256: '0'.repeat(64),
  });
  assert.equal(tampered.status, 1);
  assert.match(tampered.output, /doesn't match its recorded SHA-256/);

  const registry = JSON.parse(readFileSync(join(dir, 'registry.json'), 'utf8'));
  registry['@scope/shared'].versions['1.0.0'] = 'sha512-other';
  writeFileSync(join(dir, 'registry.json'), JSON.stringify(registry));
  const different = publish('@scope/shared');
  assert.equal(different.status, 1);
  assert.match(different.output, /already on npm with different contents/);

  const badTag = publish('@scope/app', { NPM_DIST_TAG: 'Not A Tag' });
  assert.equal(badTag.status, 1);
  assert.match(badTag.output, /Invalid npm dist-tag/);
});

// --- Tagging ----------------------------------------------------------------

test('tag after a partial publish, a rerun, and a conflicting tag', () => {
  const dir = fixture();
  const remote = join(fixtureRoot, 'tagging-remote.git');
  git(fixtureRoot, 'init', '--quiet', '--bare', remote);
  git(dir, 'remote', 'add', 'origin', remote);
  const planned = plan(dir, 'core,shared');
  assert.equal(planned.status, 0, planned.output);
  const sourceSha = git(dir, 'rev-parse', 'HEAD');
  const releaseSha = git(
    dir,
    'commit-tree',
    git(dir, 'write-tree'),
    '-p',
    sourceSha,
    '-m',
    'chore(release): npm test',
  );
  const tagWith = (published, sha = releaseSha) => {
    setRegistry(dir, published);
    return run(dir, ['tag'], { NPM_RELEASE_COMMIT: sha });
  };
  const remoteTags = () =>
    git(remote, 'tag', '--list').split('\n').filter(Boolean).sort();

  // shared reached npm, core did not: tag only shared, and fail.
  const partial = tagWith({ '@scope/shared': ['1.0.0'] });
  assert.equal(partial.status, 1, partial.output);
  assert.match(partial.output, /Not published, so not tagged: core-v1.0.0/);
  assert.deepEqual(remoteTags(), ['shared-v1.0.0']);

  // Rerun after core is published: reuse shared's tag, add core's.
  const both = { '@scope/shared': ['1.0.0'], '@scope/core': ['1.0.0'] };
  const rerun = tagWith(both);
  assert.equal(rerun.status, 0, rerun.output);
  assert.match(rerun.output, /shared-v1.0.0`: already tagged/);
  assert.deepEqual(remoteTags(), ['core-v1.0.0', 'shared-v1.0.0']);
  assert.equal(git(remote, 'rev-parse', 'core-v1.0.0^{commit}'), releaseSha);

  // A tag that points somewhere else is never moved.
  git(dir, 'tag', '--force', '--annotate', 'core-v1.0.0', sourceSha, '-m', 'x');
  const conflict = tagWith(both);
  assert.equal(conflict.status, 1);
  assert.match(conflict.output, /core-v1.0.0 already points at/);

  // The release commit must be a child of the planned source.
  const wrong = tagWith(both, sourceSha);
  assert.equal(wrong.status, 1);
  assert.match(wrong.output, /does not descend from the planned source/);
});

test('tag refuses a version npm holds with different contents', () => {
  const dir = fixture();
  const remote = join(fixtureRoot, 'mismatch-remote.git');
  git(fixtureRoot, 'init', '--quiet', '--bare', remote);
  git(dir, 'remote', 'add', 'origin', remote);
  assert.equal(plan(dir, 'shared').status, 0);
  const planPath = join(dir, 'out', 'plan.json');
  const planned = JSON.parse(readFileSync(planPath, 'utf8'));
  planned.releases[0].integrity = 'sha512-packed';
  writeFileSync(planPath, JSON.stringify(planned));
  const releaseSha = git(
    dir,
    'commit-tree',
    git(dir, 'write-tree'),
    '-p',
    'HEAD',
    '-m',
    'chore(release): npm test',
  );
  setRegistry(dir, { '@scope/shared': ['1.0.0'] });
  const { status, output } = run(dir, ['tag'], {
    NPM_RELEASE_COMMIT: releaseSha,
  });
  assert.equal(status, 1);
  assert.match(
    output,
    /npm has different contents, so not tagged: shared-v1.0.0/,
  );
  assert.equal(git(remote, 'tag', '--list'), '');
});
