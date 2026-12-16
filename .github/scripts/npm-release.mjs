#!/usr/bin/env node
/*
 * Copyright (c) 2026, salesforce.com, inc.
 * All rights reserved.
 * Licensed under the BSD 3-Clause license.
 * For full license text, see LICENSE.txt file in the
 * repo root or https://opensource.org/licenses/BSD-3-Clause
 */

// Release tooling for publishing a workspace's npm packages as a group.
// Repo settings and the discovered package graph live in
// .github/npm-release.json; npm-workspace-release.yml runs the commands.
//
//   config [--check]  discover packages, dependencies and bundles; write or check the release file
//   readiness         check the release file, pack every package, install the tarballs
//   plan              compute the release plan
//   prepare           write planned versions into manifests
//   pack              pack planned packages, check the tarballs, write level outputs
//   publish-one       publish one checked tarball and verify it on npm
//   tag               tag published releases (rerunnable)
//
// Versions come from Conventional Commits touching a package's folder, or a
// folder it bundles, since the package's latest `<unscoped-name>-v<version>`
// tag. Tags are the version source of truth; versions are never committed to
// main. Packages are published in levels: a package's level is one more than
// the highest level of the workspace packages it needs at install time.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  appendFileSync,
  closeSync,
  existsSync,
  fstatSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import semver from 'semver';

const ROOT = realpathSync(process.cwd());
const CONFIG_PATH = resolve(
  process.env.NPM_RELEASE_CONFIG ?? join('.github', 'npm-release.json'),
);
const PLAN_PATH = resolve(
  process.env.NPM_RELEASE_PLAN ?? join('npm-release', 'plan.json'),
);
const PACK_DIR = resolve(process.env.NPM_RELEASE_PACK_DIR ?? 'npm-release');
const NPM = process.env.NPM_RELEASE_NPM ?? 'npm';
const REGISTRY = 'https://registry.npmjs.org';
const POLL_MS = Number(process.env.NPM_RELEASE_POLL_MS ?? 10_000);
const POLL_ATTEMPTS = 12;
// Number of publish-level jobs in npm-workspace-release.yml.
const WORKFLOW_LEVELS = Number(process.env.NPM_RELEASE_WORKFLOW_LEVELS ?? 4);
const CONFIG_COMMAND =
  process.env.NPM_RELEASE_CONFIG_COMMAND ?? 'pnpm run release:config';

const DEFAULT_CONFIG = { packageManager: 'pnpm', exclude: [], maxLevels: 4 };
const RUNTIME_FIELDS = [
  'dependencies',
  'optionalDependencies',
  'peerDependencies',
];
const LOCAL_SPEC = /^(workspace|catalog|link|file):/;
const JS_FILE = /\.[cm]?js$/;
const BUMP_RANK = { patch: 1, minor: 2, major: 3 };

const run = (command, args, options = {}) =>
  execFileSync(command, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 256 * 1024 * 1024,
    ...options,
  });

const git = (args) => run('git', args, { cwd: ROOT }).trim();

const gitOk = (args) => {
  try {
    git(args);
    return true;
  } catch {
    return false;
  }
};

const unscoped = (name) => name.replace(/^@[^/]+\//, '');
const tagPrefix = (name) => `${unscoped(name)}-v`;
const posix = (path) => path.split(sep).join('/');
const configName = () => posix(relative(ROOT, CONFIG_PATH));
const regenerate = () =>
  `regenerate it with \`${CONFIG_COMMAND}\` and commit the result`;

const byKey = ([a], [b]) => (a < b ? -1 : a > b ? 1 : 0);
const sortKeys = (object) =>
  Object.fromEntries(Object.entries(object).sort(byKey));
const canonical = (value) =>
  JSON.stringify(value, (_, v) =>
    v && typeof v === 'object' && !Array.isArray(v) ? sortKeys(v) : v,
  );

const hash = (algorithm, bytes, encoding) =>
  createHash(algorithm).update(bytes).digest(encoding);

/** Parses the JSON document printed last, after any lifecycle script output. */
const lastJson = (out) => {
  const text = out.trim();
  const start =
    text.startsWith('{') || text.startsWith('[')
      ? 0
      : Math.max(text.lastIndexOf('\n{'), text.lastIndexOf('\n[')) + 1;
  return JSON.parse(text.slice(start));
};

const commandError = (error) => {
  try {
    return lastJson(String(error.stdout)).error?.message ?? error.message;
  } catch {
    return String(error.stderr || error.message)
      .trim()
      .split('\n')[0];
  }
};

const writeOutput = (key, value) => {
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${value}\n`);
  }
};

const writeSummary = (markdown) => {
  console.log(markdown);
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`);
  }
};

const fail = (heading, problems) => {
  throw new Error(`${heading}:\n- ${problems.join('\n- ')}`);
};

const sleep = (ms) =>
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// Package-manager adapters. Everything after packing works on tarballs, so
// supporting another package manager means implementing these three calls.
const ADAPTERS = {
  pnpm: {
    workspaceDirs: () =>
      lastJson(
        run(
          'pnpm',
          ['list', '--recursive', '--only-projects', '--json', '--depth', '0'],
          { cwd: ROOT },
        ),
      ).map((project) => project.path),
    shippedFiles: (dir) =>
      lastJson(
        run('pnpm', ['pack', '--dry-run', '--json'], { cwd: dir }),
      ).files.map((file) => file.path),
    pack: (dir, destination) =>
      resolve(
        dir,
        lastJson(
          run('pnpm', ['pack', '--pack-destination', destination, '--json'], {
            cwd: dir,
          }),
        ).filename,
      ),
  },
};

const adapterFor = (packageManager) => {
  const adapter = ADAPTERS[packageManager];
  if (!adapter) {
    throw new Error(
      `Package manager "${packageManager}" isn't supported yet (supported: ${Object.keys(ADAPTERS).join(', ')})`,
    );
  }
  return adapter;
};

const readConfig = ({ required = true } = {}) => {
  if (!existsSync(CONFIG_PATH)) {
    if (required) {
      throw new Error(
        `Missing ${configName()}; generate it with \`${CONFIG_COMMAND}\``,
      );
    }
    return { ...DEFAULT_CONFIG, packages: {} };
  }
  return {
    ...DEFAULT_CONFIG,
    packages: {},
    ...JSON.parse(readFileSync(CONFIG_PATH, 'utf8')),
  };
};

const effectiveBundles = (entry) => {
  const { add = [], remove = [] } = entry.bundlesOverride ?? {};
  return [...new Set([...entry.bundles, ...add])]
    .filter((name) => !remove.includes(name))
    .sort();
};

const realpathIfExists = (path) => {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
};

/** Workspace packages as the package manager reports them, minus the root. */
const loadWorkspace = (config) => {
  const adapter = adapterFor(config.packageManager);
  const packages = adapter
    .workspaceDirs()
    .map((dir) => realpathSync(dir))
    .filter((dir) => dir !== ROOT)
    .map((dir) => {
      const manifestPath = join(dir, 'package.json');
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
      return {
        name: manifest.name,
        dir,
        rel: posix(relative(ROOT, dir)),
        manifestPath,
        manifest,
        isPrivate: manifest.private === true,
      };
    });
  const byName = new Map(packages.map((pkg) => [pkg.name, pkg]));

  const ineligibleReason = (pkg) => {
    if (pkg.isPrivate) return 'it is marked "private": true';
    if (pkg.manifest.engines?.vscode) return 'it is a VS Code extension';
    if (config.exclude.includes(pkg.name)) {
      return `it is excluded in ${configName()}`;
    }
    return undefined;
  };

  /** Runtime edges to other workspace packages, with field and spec. */
  const dependsOn = (pkg) => {
    const edges = {};
    for (const field of RUNTIME_FIELDS) {
      for (const [name, spec] of Object.entries(pkg.manifest[field] ?? {})) {
        if (byName.has(name) && !edges[name]) {
          edges[name] = { field, spec: String(spec) };
        }
      }
    }
    return sortKeys(edges);
  };

  /** The workspace package whose folder holds a file, ignoring node_modules. */
  const ownerOf = (path) => {
    if (path.includes(`${sep}node_modules${sep}`)) return undefined;
    let owner;
    for (const pkg of packages) {
      if (
        (path === pkg.dir || path.startsWith(pkg.dir + sep)) &&
        (!owner || pkg.dir.length > owner.dir.length)
      ) {
        owner = pkg;
      }
    }
    return owner;
  };

  return { adapter, packages, byName, ineligibleReason, dependsOn, ownerOf };
};

// --- Bundle detection -------------------------------------------------------

/** Files that `exports`, `main`, `module`, `browser`, `bin` and `types` name. */
const manifestTargets = (manifest) => {
  const targets = [];
  const collect = (field, value) => {
    if (typeof value === 'string') {
      if (field !== 'browser' || value.startsWith('.')) {
        targets.push({ field, target: value.replace(/^\.\//, '') });
      }
    } else if (Array.isArray(value)) {
      value.forEach((item) => collect(field, item));
    } else if (value && typeof value === 'object') {
      Object.values(value).forEach((item) => collect(field, item));
    }
  };
  for (const field of [
    'exports',
    'main',
    'module',
    'browser',
    'bin',
    'types',
    'typings',
  ]) {
    if (manifest[field] !== undefined) collect(field, manifest[field]);
  }
  return targets;
};

/** JS entry points among the shipped files, and targets that don't ship. */
const entryPoints = (pkg, shipped) => {
  const shippedSet = new Set(shipped);
  const entries = new Set();
  const problems = [];
  for (const { field, target } of manifestTargets(pkg.manifest)) {
    let matches;
    if (target.includes('*')) {
      const pattern = new RegExp(
        `^${target.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`,
      );
      matches = shipped.filter((file) => pattern.test(file));
    } else {
      matches = [target, `${target}.js`, `${target}/index.js`]
        .filter((file) => shippedSet.has(file))
        .slice(0, 1);
    }
    if (matches.length === 0) {
      problems.push(
        `${pkg.name}: ${field} points at ${target}, which isn't in the package`,
      );
    }
    matches.filter((file) => JS_FILE.test(file)).forEach((f) => entries.add(f));
  }
  return { entries, problems };
};

const readTail = (file, bytes) => {
  const fd = openSync(file, 'r');
  try {
    const { size } = fstatSync(fd);
    const length = Math.min(bytes, size);
    const buffer = Buffer.alloc(length);
    readSync(fd, buffer, 0, length, size - length);
    return buffer.toString('utf8');
  } finally {
    closeSync(fd);
  }
};

const MAP_URL = /[#@]\s*sourceMappingURL=([^\s'"*]+)/g;
const lastMapUrl = (text) => [...text.matchAll(MAP_URL)].at(-1)?.[1];

/** Absolute paths of the inputs a built file's source map records. */
const sourceMapInputs = (file) => {
  if (!existsSync(file)) return undefined;
  // Inline maps can be longer than the tail, so fall back to the whole file.
  const url =
    lastMapUrl(readTail(file, 4096)) ?? lastMapUrl(readFileSync(file, 'utf8'));
  let map;
  let base = dirname(file);
  if (url?.startsWith('data:')) {
    const comma = url.indexOf(',');
    const data = url.slice(comma + 1);
    const encoding = url.slice(0, comma).includes(';base64')
      ? 'base64'
      : 'utf8';
    map = JSON.parse(
      Buffer.from(
        encoding === 'base64' ? data : decodeURIComponent(data),
        encoding,
      ).toString('utf8'),
    );
  } else {
    const mapFile = url
      ? resolve(dirname(file), decodeURIComponent(url))
      : `${file}.map`;
    if (!existsSync(mapFile)) return undefined;
    map = JSON.parse(readFileSync(mapFile, 'utf8'));
    base = dirname(mapFile);
  }
  const maps = map.sections
    ? map.sections.map((section) => section.map)
    : [map];
  return maps.flatMap((m) =>
    (m.sources ?? []).flatMap((source) => {
      if (typeof source !== 'string') return [];
      if (/^file:/i.test(source)) return [fileURLToPath(source)];
      // Inputs a dependency recorded in its own map (webpack://, etc.).
      if (/^[a-z][a-z\d+.-]*:/i.test(source)) return [];
      return [resolve(base, m.sourceRoot ?? '', source)];
    }),
  );
};

/** Workspace packages compiled into a package's shipped JavaScript. */
const detectBundles = (ws, pkg) => {
  let shipped;
  try {
    shipped = ws.adapter.shippedFiles(pkg.dir);
  } catch (error) {
    return {
      bundles: [],
      problems: [`${pkg.name}: pack dry run failed: ${commandError(error)}`],
    };
  }
  const { entries, problems } = entryPoints(pkg, shipped);
  const bundles = new Set();
  for (const file of shipped.filter((f) => JS_FILE.test(f))) {
    const inputs = sourceMapInputs(join(pkg.dir, file));
    if (!inputs) {
      if (entries.has(file)) {
        problems.push(
          `${pkg.name}: entry point ${file} has no source map, so bundled packages can't be detected; build it first`,
        );
      }
      continue;
    }
    for (const input of inputs) {
      const owner = ws.ownerOf(realpathIfExists(input));
      if (owner && owner !== pkg) bundles.add(owner.name);
    }
  }
  return { bundles: [...bundles].sort(), problems };
};

// --- Release file -----------------------------------------------------------

/** Level per package: 0 with no edge into `names`, else 1 + highest dependency. */
const computeLevels = (names, edgesOf) => {
  const levels = new Map();
  const visiting = new Set();
  const cycles = new Set();
  const visit = (name, trail) => {
    if (levels.has(name)) return levels.get(name);
    if (visiting.has(name)) {
      cycles.add([...trail.slice(trail.indexOf(name)), name].join(' -> '));
      return 0;
    }
    visiting.add(name);
    let level = 0;
    for (const dep of edgesOf(name)) {
      if (names.has(dep)) {
        level = Math.max(level, visit(dep, [...trail, name]) + 1);
      }
    }
    visiting.delete(name);
    levels.set(name, level);
    return level;
  };
  [...names].sort().forEach((name) => visit(name, []));
  return { levels, cycles: [...cycles] };
};

const checkOverride = (ws, name, override, detected) => {
  const problems = [];
  if (typeof override.reason !== 'string' || !override.reason.trim()) {
    problems.push(`${name}: bundlesOverride needs a reason`);
  }
  for (const dep of override.add ?? []) {
    if (!ws.byName.has(dep)) {
      problems.push(
        `${name}: bundlesOverride.add lists unknown package ${dep}`,
      );
    } else if (detected.includes(dep)) {
      problems.push(
        `${name}: bundlesOverride.add ${dep} is detected anyway; remove it`,
      );
    }
  }
  for (const dep of override.remove ?? []) {
    if (!detected.includes(dep)) {
      problems.push(
        `${name}: bundlesOverride.remove ${dep} isn't detected; remove it`,
      );
    }
  }
  return problems;
};

/** Builds the release file's content from the workspace and build output. */
const generateConfig = (existing) => {
  const config = {
    packageManager: existing.packageManager,
    exclude: [...existing.exclude],
    maxLevels: existing.maxLevels,
  };
  const ws = loadWorkspace(config);
  const problems = [];
  for (const name of config.exclude) {
    if (!ws.byName.has(name)) {
      problems.push(`exclude lists ${name}, which isn't a workspace package`);
    }
  }
  const releasable = ws.packages
    .filter((pkg) => !ws.ineligibleReason(pkg))
    .sort((a, b) => byKey([a.name], [b.name]));
  const releasableNames = new Set(releasable.map((pkg) => pkg.name));

  const packages = {};
  for (const pkg of releasable) {
    const dependsOn = ws.dependsOn(pkg);
    let packable = true;
    for (const [dep, { field }] of Object.entries(dependsOn)) {
      if (releasableNames.has(dep) || config.exclude.includes(dep)) continue;
      const depPkg = ws.byName.get(dep);
      problems.push(
        `${pkg.name}: ${field} has ${dep}, which can't be installed from npm ` +
          `because ${ws.ineligibleReason(depPkg)}. ` +
          'Bundle it and move it to devDependencies, or publish it',
      );
      // pnpm refuses to pack a package with a private runtime dependency.
      if (depPkg.isPrivate) packable = false;
    }
    const detected = packable
      ? detectBundles(ws, pkg)
      : { bundles: [], problems: [] };
    problems.push(...detected.problems);
    const entry = {
      path: pkg.rel,
      dependsOn,
      bundles: detected.bundles,
      level: 0,
    };
    const override = existing.packages?.[pkg.name]?.bundlesOverride;
    if (override) {
      problems.push(...checkOverride(ws, pkg.name, override, detected.bundles));
      entry.bundlesOverride = override;
    }
    for (const dep of effectiveBundles(entry)) {
      if (dependsOn[dep]) {
        problems.push(
          `${pkg.name}: ${dep} is bundled and also in ${dependsOn[dep].field}; move it to devDependencies`,
        );
      }
    }
    packages[pkg.name] = entry;
  }

  const { levels, cycles } = computeLevels(releasableNames, (name) =>
    Object.keys(packages[name].dependsOn),
  );
  cycles.forEach((cycle) => problems.push(`Dependency cycle: ${cycle}`));
  for (const [name, level] of levels) {
    packages[name].level = level;
    if (level >= config.maxLevels) {
      problems.push(
        `${name} is at level ${level}, but maxLevels is ${config.maxLevels}`,
      );
    }
  }
  config.packages = packages;
  return { config, problems };
};

const configSummary = (config) => {
  const lines = [
    `## ${configName()}`,
    '',
    '| Level | Package | Runtime dependencies | Bundles |',
    '|---|---|---|---|',
  ];
  Object.entries(config.packages)
    .sort(([a, x], [b, y]) => x.level - y.level || byKey([a], [b]))
    .forEach(([name, entry]) => {
      const deps = Object.entries(entry.dependsOn)
        .map(([dep, { spec }]) => `\`${dep}\` (${spec})`)
        .join(', ');
      const bundles = effectiveBundles(entry)
        .map((dep) => `\`${dep}\``)
        .join(', ');
      lines.push(
        `| ${entry.level} | \`${name}\` | ${deps || '—'} | ${bundles || '—'} |`,
      );
    });
  return lines.join('\n');
};

const configCommand = (check) => {
  const existing = readConfig({ required: check });
  const { config, problems } = generateConfig(existing);
  if (check && canonical(existing) !== canonical(config)) {
    const names = new Set([
      ...Object.keys(existing.packages),
      ...Object.keys(config.packages),
    ]);
    const changed = [...names].filter(
      (name) =>
        canonical(existing.packages[name]) !== canonical(config.packages[name]),
    );
    problems.unshift(
      `${configName()} is out of date${changed.length ? ` for ${changed.join(', ')}` : ''}; ${regenerate()}`,
    );
  }
  if (problems.length > 0) fail(`${configName()} check failed`, problems);
  if (!check) {
    mkdirSync(dirname(CONFIG_PATH), { recursive: true });
    writeFileSync(CONFIG_PATH, `${JSON.stringify(config, null, 2)}\n`);
  }
  writeSummary(configSummary(config));
  return config;
};

// --- Tarballs and the registry ----------------------------------------------

const readTarballManifest = (tarball) =>
  JSON.parse(run('tar', ['-xzOf', tarball, 'package/package.json']));

const runtimeRange = (manifest, dep) =>
  RUNTIME_FIELDS.map((field) => manifest[field]?.[dep]).find(Boolean);

const checkTarballManifest = (manifest, name, version) => {
  const problems = [];
  if (manifest.name !== name || manifest.version !== version) {
    problems.push(
      `tarball contains ${manifest.name}@${manifest.version}, expected ${name}@${version}`,
    );
  }
  if (manifest.private === true) problems.push(`${name} tarball is private`);
  for (const field of RUNTIME_FIELDS) {
    for (const [dep, spec] of Object.entries(manifest[field] ?? {})) {
      if (LOCAL_SPEC.test(String(spec))) {
        problems.push(
          `${name} tarball keeps local spec ${field}.${dep}=${spec}`,
        );
      }
    }
  }
  return problems;
};

const npmView = (spec, field) => {
  try {
    const out = run(NPM, [
      'view',
      spec,
      ...(field ? [field] : []),
      '--json',
      `--registry=${REGISTRY}`,
      '--prefer-online',
    ]).trim();
    return out ? JSON.parse(out) : undefined;
  } catch (error) {
    let code;
    try {
      code = JSON.parse(String(error.stdout)).error?.code;
    } catch {
      // fall through: unknown registry failure
    }
    if (code === 'E404') return undefined;
    throw error;
  }
};

/** Versions on npm that satisfy `range` (or equal an exact version). */
const registryVersions = (name, range) => {
  const value = npmView(`${name}@${range}`, 'version');
  return value === undefined ? [] : [value].flat();
};

const isPublished = (name, version) =>
  registryVersions(name, version).includes(version);

/** npm's metadata for one version (version, dist.integrity, dist-tags). */
const registryInfo = (name, version) => {
  const value = npmView(`${name}@${version}`);
  const info = Array.isArray(value)
    ? value.find((v) => v.version === version)
    : value;
  return info?.version === version ? info : undefined;
};

// --- Planning ---------------------------------------------------------------

const RELEASE_COMMIT_SUBJECT = /^chore\(release\): npm /;

/**
 * Commits made by the release workflow record the materialized manifests on
 * a child of the released source and change nothing but package manifests.
 */
const isReleaseCommit = (sha) => {
  if (!gitOk(['rev-parse', '--verify', '--quiet', `${sha}^`])) return false;
  if (!RELEASE_COMMIT_SUBJECT.test(git(['log', '-1', '--format=%s', sha]))) {
    return false;
  }
  return git(['diff', '--name-only', `${sha}^`, sha])
    .split('\n')
    .filter(Boolean)
    .every((path) => /(^|\/)package\.json$/.test(path));
};

/** Latest semver tag for the package whose source boundary is reachable from HEAD. */
const findBaseline = (name) => {
  const prefix = tagPrefix(name);
  const candidates = git(['tag', '--list', `${prefix}*`])
    .split('\n')
    .filter(Boolean)
    .flatMap((tag) => {
      const version = tag.slice(prefix.length);
      if (!semver.valid(version)) return [];
      const tagSha = git(['rev-parse', `${tag}^{commit}`]);
      // Tags made by the workflow point at a release commit whose parent is
      // the released source. Any other tag must itself be on HEAD's history.
      const boundary = isReleaseCommit(tagSha)
        ? git(['rev-parse', `${tagSha}^`])
        : tagSha;
      return gitOk(['merge-base', '--is-ancestor', boundary, 'HEAD'])
        ? [{ tag, version, boundary }]
        : [];
    });
  candidates.sort((a, b) => semver.rcompare(a.version, b.version));
  return candidates[0] ?? null;
};

const HEADER = /^(\w+)(?:\([^)]*\))?(!)?:\s/;

const commitsSince = (paths, boundary) => {
  const range = boundary ? [`${boundary}..HEAD`] : ['HEAD'];
  return git(['log', '--format=%H%x1f%B%x00', ...range, '--', ...paths])
    .split('\0')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [sha, body = ''] = entry.split('\x1f');
      const subject = body.split('\n')[0].trim();
      const match = HEADER.exec(subject);
      const breaking =
        Boolean(match?.[2]) || /^BREAKING[ -]CHANGE:/m.test(body);
      const type = match?.[1]?.toLowerCase();
      const bump = breaking
        ? 'major'
        : type === 'feat'
          ? 'minor'
          : type === 'fix' || type === 'perf' || type === 'revert'
            ? 'patch'
            : undefined;
      return { sha, subject, bump };
    });
};

const highestBump = (bumps) =>
  bumps.reduce(
    (best, bump) =>
      bump && (!best || BUMP_RANK[bump] > BUMP_RANK[best]) ? bump : best,
    undefined,
  );

/**
 * The range a dependent's tarball holds for a sibling at `version`. pnpm and
 * Yarn Berry rewrite `workspace:` specs at pack time; other specs ship as is.
 */
const publishedRange = (spec, version) => {
  if (!spec.startsWith('workspace:')) return spec;
  const rest = spec.slice('workspace:'.length);
  if (rest === '^' || rest === '~') return `${rest}${version}`;
  if (rest === '*' || !semver.validRange(rest)) return version;
  return rest;
};

const assertFreshConfig = (config, ws) => {
  const errors = [];
  for (const pkg of ws.packages) {
    const entry = config.packages[pkg.name];
    const reason = ws.ineligibleReason(pkg);
    if (!entry && !reason) {
      errors.push(
        `${pkg.name} is missing from ${configName()}; ${regenerate()}`,
      );
    } else if (entry && reason) {
      errors.push(
        `${configName()} lists ${pkg.name}, but ${reason}; ${regenerate()}`,
      );
    } else if (
      entry &&
      canonical(entry.dependsOn) !== canonical(ws.dependsOn(pkg))
    ) {
      errors.push(
        `${pkg.name}: dependencies in ${configName()} are out of date; ${regenerate()}`,
      );
    }
  }
  for (const name of Object.keys(config.packages)) {
    if (!ws.byName.has(name)) {
      errors.push(
        `${configName()} lists ${name}, which isn't a workspace package; ${regenerate()}`,
      );
    }
  }
  if (errors.length > 0) fail('npm release plan failed', errors);
};

const plan = () => {
  const config = readConfig();
  const ws = loadWorkspace(config);
  assertFreshConfig(config, ws);

  const selection = (process.env.NPM_RELEASE_PACKAGES ?? 'changed').trim();
  const mode = ['changed', 'all'].includes(selection) ? selection : 'explicit';
  const errors = [];
  const skipped = new Map();
  const baselines = new Map();
  const baselineOf = (name) => {
    if (!baselines.has(name)) baselines.set(name, findBaseline(name));
    return baselines.get(name);
  };

  let candidates;
  if (mode === 'explicit') {
    candidates = selection
      .split(/[\s,]+/)
      .filter(Boolean)
      .flatMap((requested) => {
        const pkg = ws.packages.find(
          (p) =>
            basename(p.dir) === requested ||
            p.rel === requested ||
            p.name === requested ||
            unscoped(p.name) === requested,
        );
        if (!pkg) {
          errors.push(`Unknown package: ${requested}`);
          return [];
        }
        const reason = ws.ineligibleReason(pkg);
        if (reason) {
          errors.push(`${pkg.name} cannot be released here: ${reason}`);
          return [];
        }
        return [pkg];
      });
  } else {
    candidates = ws.packages.filter((pkg) => {
      const reason = ws.ineligibleReason(pkg);
      if (reason) skipped.set(pkg.name, reason);
      return !reason;
    });
  }

  const releases = new Map();
  for (const pkg of candidates) {
    const entry = config.packages[pkg.name];
    const baseline = baselineOf(pkg.name);
    if (!baseline) {
      if (mode === 'changed') {
        skipped.set(
          pkg.name,
          'never released; select it explicitly for a first publish',
        );
        continue;
      }
      releases.set(pkg.name, {
        pkg,
        entry,
        baseline: null,
        bump: 'initial',
        version: pkg.manifest.version,
        commits: [],
        reasons: ['first publish'],
      });
      continue;
    }
    const paths = [
      entry.path,
      ...effectiveBundles(entry)
        .map((name) => ws.byName.get(name)?.rel)
        .filter(Boolean),
    ];
    const commits = commitsSince(paths, baseline.boundary).filter(
      (c) => c.bump,
    );
    const bump = highestBump(commits.map((c) => c.bump));
    if (!bump) {
      const reason = `no fix/feat/breaking commits since ${baseline.tag}`;
      if (mode === 'explicit') errors.push(`${pkg.name}: ${reason}`);
      else skipped.set(pkg.name, reason);
      continue;
    }
    releases.set(pkg.name, {
      pkg,
      entry,
      baseline,
      bump,
      version: semver.inc(baseline.version, bump),
      commits,
      reasons: [`${commits.length} commit(s) since ${baseline.tag}`],
    });
  }

  // Release dependents whose published range no longer accepts a sibling's
  // new version. A dependent's last tarball holds the range for the sibling's
  // baseline; any release in between was accepted, or it would have been
  // re-released then.
  const dependents = new Map();
  for (const [name, entry] of Object.entries(config.packages)) {
    for (const [dep, edge] of Object.entries(entry.dependsOn)) {
      if (!dependents.has(dep)) dependents.set(dep, []);
      dependents.get(dep).push({ name, ...edge });
    }
  }
  let changed = true;
  while (changed) {
    changed = false;
    for (const [depName, dep] of [...releases]) {
      const old = baselineOf(depName)?.version;
      if (!old) continue;
      for (const { name, field, spec } of dependents.get(depName) ?? []) {
        const range = publishedRange(spec, old);
        if (semver.satisfies(dep.version, range)) continue;
        const reason = `${depName} ${dep.version} is outside ${field} ${range}`;
        if (!spec.startsWith('workspace:')) {
          errors.push(
            `${name}: ${field}.${depName} is "${spec}", which doesn't accept ${dep.version}; update it in source`,
          );
          continue;
        }
        const bump =
          field === 'peerDependencies' && dep.bump === 'major'
            ? 'major'
            : 'patch';
        const existing = releases.get(name);
        if (existing) {
          if (existing.reasons.includes(reason)) continue;
          existing.reasons.push(reason);
          if (
            existing.bump !== 'initial' &&
            BUMP_RANK[bump] > BUMP_RANK[existing.bump]
          ) {
            existing.bump = bump;
            existing.version = semver.inc(existing.baseline.version, bump);
          }
          changed = true;
          continue;
        }
        const baseline = baselineOf(name);
        if (!baseline) continue;
        releases.set(name, {
          pkg: ws.byName.get(name),
          entry: config.packages[name],
          baseline,
          bump,
          version: semver.inc(baseline.version, bump),
          commits: [],
          reasons: [reason],
        });
        skipped.delete(name);
        changed = true;
      }
    }
  }

  // Every runtime dependency must be released in this run or already be on
  // npm at its tagged version.
  const pinned = new Map();
  const blocked = new Map();
  const blockedReason = (release) => {
    for (const depName of Object.keys(release.entry.dependsOn)) {
      if (releases.has(depName)) continue;
      if (blocked.has(depName)) {
        return `depends on ${depName}, which cannot be released (${blocked.get(depName)})`;
      }
      const depBaseline = baselineOf(depName);
      if (!depBaseline || !isPublished(depName, depBaseline.version)) {
        return `depends on ${depName}, which has no published release; include it in this run`;
      }
      pinned.set(depName, depBaseline.version);
    }
    return undefined;
  };
  let removed = true;
  while (removed) {
    removed = false;
    for (const [name, release] of releases) {
      const reason = blockedReason(release);
      if (!reason) continue;
      releases.delete(name);
      blocked.set(name, reason);
      removed = true;
      if (mode === 'explicit') errors.push(`${name}: ${reason}`);
      else skipped.set(name, reason);
    }
  }

  for (const release of releases.values()) {
    const tag = `${tagPrefix(release.pkg.name)}${release.version}`;
    release.tag = tag;
    if (!semver.valid(release.version)) {
      errors.push(`${release.pkg.name}: invalid version ${release.version}`);
    } else if (
      gitOk(['rev-parse', '--verify', '--quiet', `refs/tags/${tag}`])
    ) {
      errors.push(`${release.pkg.name}: tag ${tag} already exists`);
    } else if (isPublished(release.pkg.name, release.version)) {
      errors.push(
        `${release.pkg.name}@${release.version} is already on npm but tag ${tag} is missing; ` +
          'rerun the failed jobs of the release run (its tag job is safe to repeat), ' +
          'or push that tag at the published source',
      );
    }
  }

  const { levels, cycles } = computeLevels(new Set(releases.keys()), (name) =>
    Object.keys(releases.get(name).entry.dependsOn),
  );
  cycles.forEach((cycle) => errors.push(`Dependency cycle: ${cycle}`));

  if (errors.length > 0) fail('npm release plan failed', errors);

  const ordered = [...releases.values()]
    .map((release) => ({ ...release, level: levels.get(release.pkg.name) }))
    .sort((a, b) => a.level - b.level || byKey([a.pkg.name], [b.pkg.name]));
  const versions = Object.fromEntries(pinned);
  for (const release of ordered) versions[release.pkg.name] = release.version;

  const result = {
    sourceSha: git(['rev-parse', 'HEAD']),
    mode,
    releases: ordered.map((release) => ({
      name: release.pkg.name,
      path: release.pkg.rel,
      level: release.level,
      bump: release.bump,
      firstPublish: release.baseline === null,
      baselineTag: release.baseline?.tag ?? null,
      version: release.version,
      tag: release.tag,
      dependsOn: Object.keys(release.entry.dependsOn),
      reasons: release.reasons,
      commits: release.commits.map(({ sha, subject }) => ({ sha, subject })),
    })),
    versions: sortKeys(versions),
    skipped: [...skipped].map(([name, reason]) => ({ name, reason })),
  };

  mkdirSync(dirname(PLAN_PATH), { recursive: true });
  writeFileSync(PLAN_PATH, `${JSON.stringify(result, null, 2)}\n`);
  writeOutput('has-releases', result.releases.length > 0 ? 'true' : 'false');
  writeOutput('packages', result.releases.map((r) => r.name).join(','));

  const lines = ['## npm release plan', '', `Selection: \`${selection}\``, ''];
  if (result.releases.length > 0) {
    lines.push('| Level | Package | Baseline | Bump | Version | Why |');
    lines.push('|---|---|---|---|---|---|');
    result.releases.forEach((r) =>
      lines.push(
        `| ${r.level} | \`${r.name}\` | ${r.baselineTag ?? '—'} | ${r.bump} | ${r.version} | ${r.reasons.join('; ')} |`,
      ),
    );
  } else {
    lines.push('No packages to release.');
  }
  if (result.skipped.length > 0) {
    lines.push('', '**Skipped:**', '');
    result.skipped.forEach(({ name, reason }) =>
      lines.push(`- \`${name}\`: ${reason}`),
    );
  }
  writeSummary(lines.join('\n'));
  return result;
};

const readPlan = () => JSON.parse(readFileSync(PLAN_PATH, 'utf8'));
const writePlan = (result) =>
  writeFileSync(PLAN_PATH, `${JSON.stringify(result, null, 2)}\n`);

const prepare = () => {
  const { versions } = readPlan();
  const ws = loadWorkspace(readConfig());
  const written = [];
  for (const [name, version] of Object.entries(versions)) {
    const pkg = ws.byName.get(name);
    if (!pkg) throw new Error(`Plan references unknown package ${name}`);
    if (pkg.isPrivate) {
      throw new Error(`Refusing to modify private package ${pkg.name}`);
    }
    if (pkg.manifest.version === version) continue;
    pkg.manifest.version = version;
    writeFileSync(
      pkg.manifestPath,
      `${JSON.stringify(pkg.manifest, null, 2)}\n`,
    );
    written.push(posix(relative(ROOT, pkg.manifestPath)));
    console.log(`${pkg.name}: version set to ${version}`);
  }
  writeFileSync(
    join(dirname(PLAN_PATH), 'manifests.txt'),
    written.map((path) => `${path}\n`).join(''),
  );
};

const pack = () => {
  const result = readPlan();
  const ws = loadWorkspace(readConfig());
  mkdirSync(PACK_DIR, { recursive: true });
  const planned = new Map(result.releases.map((r) => [r.name, r.version]));
  const problems = [];
  for (const release of result.releases) {
    const tarball = ws.adapter.pack(ws.byName.get(release.name).dir, PACK_DIR);
    const manifest = readTarballManifest(tarball);
    problems.push(
      ...checkTarballManifest(manifest, release.name, release.version),
    );
    for (const dep of release.dependsOn) {
      const range = runtimeRange(manifest, dep);
      if (!range) continue;
      if (planned.has(dep)) {
        if (!semver.satisfies(planned.get(dep), range)) {
          problems.push(
            `${release.name}: ${dep}@${range} doesn't accept ${planned.get(dep)} from this run`,
          );
        }
      } else if (registryVersions(dep, range).length === 0) {
        problems.push(
          `${release.name}: ${dep}@${range} isn't in this run or on npm`,
        );
      }
    }
    if (release.level >= WORKFLOW_LEVELS) {
      problems.push(
        `${release.name} is at level ${release.level}; the workflow has ${WORKFLOW_LEVELS} publish levels`,
      );
    }
    const bytes = readFileSync(tarball);
    Object.assign(release, {
      tarball: relative(PACK_DIR, tarball),
      size: bytes.length,
      sha256: hash('sha256', bytes, 'hex'),
      integrity: `sha512-${hash('sha512', bytes, 'base64')}`,
    });
  }
  if (problems.length > 0) fail('Tarball checks failed', problems);
  writePlan(result);

  for (let level = 0; level < WORKFLOW_LEVELS; level++) {
    const entries = result.releases
      .filter((r) => r.level === level)
      .map((r) => ({
        name: r.name,
        version: r.version,
        tag: r.tag,
        file: r.tarball,
        sha256: r.sha256,
        requires: r.dependsOn.join(','),
      }));
    writeOutput(`level-${level}`, JSON.stringify(entries));
  }
  const lines = ['## npm tarballs', '', '| Level | Package | Size | SHA-256 |'];
  lines.push('|---|---|---|---|');
  result.releases.forEach((r) =>
    lines.push(
      `| ${r.level} | \`${r.name}@${r.version}\` | ${r.size} bytes | \`${r.sha256.slice(0, 12)}\` |`,
    ),
  );
  writeSummary(lines.join('\n'));
};

// --- Publishing -------------------------------------------------------------

const publishOne = () => {
  const env = process.env;
  const required = [
    'NPM_RELEASE_TARBALL',
    'NPM_RELEASE_SHA256',
    'NPM_RELEASE_NAME',
    'NPM_RELEASE_VERSION',
  ];
  const missing = required.filter((key) => !env[key]);
  if (missing.length > 0) throw new Error(`Missing ${missing.join(', ')}`);
  const tarball = env.NPM_RELEASE_TARBALL;
  const name = env.NPM_RELEASE_NAME;
  const version = env.NPM_RELEASE_VERSION;
  const distTag = env.NPM_DIST_TAG || 'latest';
  if (!/^[a-z][a-z0-9-]*$/.test(distTag)) {
    throw new Error(`Invalid npm dist-tag: ${distTag}`);
  }
  const spec = `${name}@${version}`;

  const bytes = readFileSync(tarball);
  if (hash('sha256', bytes, 'hex') !== env.NPM_RELEASE_SHA256) {
    throw new Error(`${tarball} doesn't match its recorded SHA-256`);
  }
  const integrity = `sha512-${hash('sha512', bytes, 'base64')}`;
  const manifest = readTarballManifest(tarball);
  const problems = checkTarballManifest(manifest, name, version);
  for (const dep of (env.NPM_RELEASE_REQUIRES ?? '')
    .split(',')
    .filter(Boolean)) {
    const range = runtimeRange(manifest, dep);
    if (range && registryVersions(dep, range).length === 0) {
      problems.push(`${name} needs ${dep}@${range}, which isn't on npm`);
    }
  }
  if (problems.length > 0) fail(`${spec} can't be published`, problems);

  const existing = registryInfo(name, version);
  if (existing) {
    if (existing.dist?.integrity !== integrity) {
      throw new Error(
        `${spec} is already on npm with different contents (${existing.dist?.integrity})`,
      );
    }
    console.log(`${spec} is already on npm with the same contents`);
  } else {
    run(
      NPM,
      [
        'publish',
        tarball,
        '--access',
        'public',
        '--tag',
        distTag,
        '--provenance',
        '--ignore-scripts',
        `--registry=${REGISTRY}`,
      ],
      { stdio: 'inherit' },
    );
  }

  let info;
  for (let attempt = 0; attempt < POLL_ATTEMPTS; attempt++) {
    if (attempt > 0) sleep(POLL_MS);
    info = registryInfo(name, version);
    if (
      info?.dist?.integrity === integrity &&
      info['dist-tags']?.[distTag] === version
    ) {
      writeOutput('version', version);
      writeOutput('integrity', integrity);
      writeSummary(
        `- \`${spec}\`: ${existing ? 'already published' : 'published'} under \`${distTag}\` (${integrity})`,
      );
      return;
    }
  }
  throw new Error(
    `${spec} isn't visible on npm with the expected contents and dist-tag ${distTag} ` +
      `(found integrity ${info?.dist?.integrity ?? 'none'}, ${distTag} -> ${info?.['dist-tags']?.[distTag] ?? 'none'})`,
  );
};

/**
 * Tag every planned release that is on npm with the packed contents, at the
 * release commit. Runs even when publishing stopped partway, so published
 * packages always get a tag and a fresh dispatch can plan past them. Safe to
 * rerun: a tag that already points at the release commit is reused; one
 * pointing elsewhere is an error.
 */
const tag = () => {
  const { releases, sourceSha } = readPlan();
  const releaseSha = process.env.NPM_RELEASE_COMMIT;
  if (!releaseSha || !gitOk(['cat-file', '-e', `${releaseSha}^{commit}`])) {
    throw new Error('NPM_RELEASE_COMMIT must name the release commit');
  }
  const parent = gitOk(['rev-parse', '--verify', '--quiet', `${releaseSha}^`])
    ? git(['rev-parse', `${releaseSha}^`])
    : undefined;
  if (parent !== sourceSha) {
    throw new Error('Release commit does not descend from the planned source');
  }
  const lines = ['## Release tags', ''];
  const toPush = [];
  const unpublished = [];
  const mismatched = [];
  for (const release of releases) {
    const info = registryInfo(release.name, release.version);
    if (!info) {
      unpublished.push(release.tag);
      lines.push(`- \`${release.tag}\`: not tagged, package not on npm`);
      continue;
    }
    if (release.integrity && info.dist?.integrity !== release.integrity) {
      mismatched.push(release.tag);
      lines.push(
        `- \`${release.tag}\`: not tagged, npm has different contents`,
      );
      continue;
    }
    const ref = `refs/tags/${release.tag}`;
    if (gitOk(['rev-parse', '--verify', '--quiet', ref])) {
      const tagged = git(['rev-parse', `${ref}^{commit}`]);
      if (tagged !== releaseSha) {
        throw new Error(
          `${release.tag} already points at ${tagged}, not release commit ${releaseSha}`,
        );
      }
      lines.push(`- \`${release.tag}\`: already tagged`);
    } else {
      git([
        'tag',
        '--annotate',
        release.tag,
        releaseSha,
        '--message',
        `npm release ${release.tag}`,
      ]);
      lines.push(`- \`${release.tag}\`: tagged`);
    }
    toPush.push(ref);
  }
  if (toPush.length > 0) {
    git(['push', '--atomic', 'origin', ...toPush]);
  }
  writeSummary(lines.join('\n'));
  if (mismatched.length > 0) {
    throw new Error(
      `npm has different contents, so not tagged: ${mismatched.join(', ')}`,
    );
  }
  if (unpublished.length > 0) {
    throw new Error(`Not published, so not tagged: ${unpublished.join(', ')}`);
  }
};

// --- Readiness --------------------------------------------------------------

/** Condition keys used anywhere in an exports target; strings count as default. */
const conditionKeys = (target, keys = new Set()) => {
  if (typeof target === 'string') keys.add('default');
  else if (Array.isArray(target)) target.forEach((t) => conditionKeys(t, keys));
  else if (target && typeof target === 'object') {
    for (const [key, value] of Object.entries(target)) {
      if (typeof value === 'string') keys.add(key);
      else conditionKeys(value, keys);
    }
  }
  return keys;
};

/** Specifiers a consumer can resolve with require() and import. */
const exportChecks = (manifest) => {
  const { name, exports } = manifest;
  if (exports === undefined) {
    return manifest.main
      ? [{ specifier: name, require: true, import: true }]
      : [];
  }
  const subpaths =
    typeof exports === 'string' ||
    Array.isArray(exports) ||
    !Object.keys(exports).some((key) => key.startsWith('.'))
      ? { '.': exports }
      : exports;
  return Object.entries(subpaths)
    .filter(([subpath, target]) => !subpath.includes('*') && target !== null)
    .flatMap(([subpath, target]) => {
      const keys = conditionKeys(target);
      const canRequire = ['require', 'node', 'default'].some((k) =>
        keys.has(k),
      );
      const canImport = ['import', 'node', 'default'].some((k) => keys.has(k));
      if (!canRequire && !canImport) return [];
      const specifier = subpath === '.' ? name : `${name}/${subpath.slice(2)}`;
      return [{ specifier, require: canRequire, import: canImport }];
    });
};

const RESOLVE_SCRIPT = `import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const failures = [];
const attempt = (kind, specifier, resolver) => {
  try {
    resolver(specifier);
  } catch (error) {
    failures.push(kind + ' ' + specifier + ': ' + (error.code ?? error.message));
  }
};
for (const check of JSON.parse(readFileSync('checks.json', 'utf8'))) {
  if (check.require) attempt('require', check.specifier, require.resolve);
  if (check.import) attempt('import', check.specifier, import.meta.resolve);
}
console.log(JSON.stringify(failures));
`;

/** Installs the tarballs into an empty project and resolves every export. */
const smokeInstall = (work, tarballs) => {
  const app = join(work, 'app');
  mkdirSync(app, { recursive: true });
  writeFileSync(
    join(app, 'package.json'),
    JSON.stringify({
      name: 'npm-release-readiness',
      version: '0.0.0',
      private: true,
    }),
  );
  try {
    run(
      NPM,
      [
        'install',
        '--no-audit',
        '--no-fund',
        '--ignore-scripts',
        '--no-package-lock',
        ...tarballs.map((t) => t.file),
      ],
      { cwd: app },
    );
  } catch (error) {
    return [`npm install of the tarballs failed: ${commandError(error)}`];
  }
  const checks = tarballs.flatMap((t) => exportChecks(t.manifest));
  writeFileSync(join(app, 'checks.json'), JSON.stringify(checks));
  writeFileSync(join(app, 'resolve.mjs'), RESOLVE_SCRIPT);
  const failures = JSON.parse(
    run(process.execPath, ['resolve.mjs'], { cwd: app }),
  );
  return failures.length > 0 ? failures : [];
};

const readiness = () => {
  const config = configCommand(true);
  const ws = loadWorkspace(config);
  const work = mkdtempSync(join(tmpdir(), 'npm-release-readiness-'));
  try {
    const destination = join(work, 'tarballs');
    mkdirSync(destination);
    const problems = [];
    const tarballs = [];
    for (const [name, entry] of Object.entries(config.packages)) {
      const pkg = ws.byName.get(name);
      const file = ws.adapter.pack(pkg.dir, destination);
      const manifest = readTarballManifest(file);
      problems.push(
        ...checkTarballManifest(manifest, name, pkg.manifest.version),
      );
      for (const dep of Object.keys(entry.dependsOn)) {
        const range = runtimeRange(manifest, dep);
        const version = ws.byName.get(dep).manifest.version;
        if (range && !semver.satisfies(version, range)) {
          problems.push(
            `${name}: ${dep}@${range} doesn't accept the workspace version ${version}`,
          );
        }
      }
      tarballs.push({ name, file, manifest, size: readFileSync(file).length });
    }
    if (problems.length === 0) problems.push(...smokeInstall(work, tarballs));
    const lines = [
      '## Publish readiness',
      '',
      '| Package | Version | Tarball |',
    ];
    lines.push('|---|---|---|');
    tarballs.forEach((t) =>
      lines.push(`| \`${t.name}\` | ${t.manifest.version} | ${t.size} bytes |`),
    );
    writeSummary(lines.join('\n'));
    if (problems.length > 0) fail('Publish readiness check failed', problems);
    console.log(
      `Installed ${tarballs.length} tarballs and resolved ` +
        `${tarballs.flatMap((t) => exportChecks(t.manifest)).length} exports.`,
    );
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
};

const commands = {
  config: () => configCommand(process.argv.includes('--check')),
  readiness,
  plan,
  prepare,
  pack,
  'publish-one': publishOne,
  tag,
};
const command = process.argv[2];
if (!commands[command]) {
  console.error(
    `Usage: npm-release.mjs <${Object.keys(commands).join('|')}> [--check]`,
  );
  process.exit(2);
}
try {
  commands[command]();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
