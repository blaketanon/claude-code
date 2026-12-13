#!/usr/bin/env node
// Copies the shared sources into both projects' generated directories.
//
//   shared/protocol/**  ->  mobile/src/contracts/generated/protocol/**  and  server/src/generated/protocol/**
//   shared/safety/**    ->  mobile/src/contracts/generated/safety/**    and  server/src/generated/safety/**
//
// Usage (from the project root; the script resolves paths from its own location, so any cwd works):
//   node shared/sync.mjs           write the copies and delete stale generated files
//   node shared/sync.mjs --check   write nothing; exit 1 if any copy is missing, different or stale
//
// The generated directories are build artefacts (git-ignored). Nobody edits them: edit shared/ and sync.
// Plain Node 22 ESM with no dependencies. Output is deterministic: the same shared/ tree always
// produces byte-identical copies, and files are only rewritten when their content changes.

import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, rmdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const SHARED_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(SHARED_DIR, '..');

/** Sub-directories of shared/ that are copied. Each keeps its name under the generated directory. */
const SOURCES = ['protocol', 'safety'];

/** Where the copies go. A project that is not checked out (for example a server-only image) is skipped. */
const TARGETS = [
  { project: 'mobile', dir: 'mobile/src/contracts/generated' },
  { project: 'server', dir: 'server/src/generated' },
];

/** Files that get a `//` header. JSON and JSONL cannot carry comments and are copied byte for byte. */
const HEADER_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.mjs', '.cjs'];

const USAGE = 'Usage: node shared/sync.mjs [--check]';

const toPosix = (p) => p.split(sep).join('/');

function header(sourceRel) {
  return (
    '// GENERATED FILE - DO NOT EDIT.\n' +
    `// Source: shared/${sourceRel}\n` +
    '// Edit the source, then run `node shared/sync.mjs` from the project root.\n' +
    '\n'
  );
}

/** Every file below `dir`, as sorted POSIX paths relative to `dir`. Dot-files are ignored. */
function listFiles(dir) {
  const out = [];
  const walk = (abs, rel) => {
    const entries = readdirSync(abs, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      const childAbs = join(abs, entry.name);
      if (entry.isDirectory()) walk(childAbs, childRel);
      else if (entry.isFile()) out.push(childRel);
    }
  };
  if (existsSync(dir)) walk(dir, '');
  return out;
}

/** The exact bytes a generated copy of `shared/<sourceRel>` must contain. */
function render(sourceRel) {
  const raw = readFileSync(join(SHARED_DIR, sourceRel));
  if (!HEADER_EXTENSIONS.some((ext) => sourceRel.endsWith(ext))) return raw;
  return Buffer.concat([Buffer.from(header(sourceRel), 'utf8'), raw]);
}

/**
 * Write through a temporary file so a concurrent reader never sees a half-written copy.
 * The temporary name starts with a dot, so another sync running at the same time ignores it.
 */
function writeAtomic(file, bytes) {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = join(dirname(file), `.${basename(file)}.${process.pid}.tmp`);
  writeFileSync(tmp, bytes);
  renameSync(tmp, file);
}

function removeEmptyDirs(dir) {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) removeEmptyDirs(join(dir, entry.name));
  }
  try {
    if (readdirSync(dir).length === 0) rmdirSync(dir);
  } catch {
    // Another sync removed or refilled the directory in the meantime; either way there is nothing to do.
  }
}

function main(argv) {
  const unknown = argv.filter((arg) => arg !== '--check');
  if (unknown.length > 0) {
    console.error(`sync: unknown argument ${unknown.join(' ')}\n${USAGE}`);
    return 2;
  }
  const check = argv.includes('--check');

  // The shared source directories always exist after a sync, even when a module has not filled them yet.
  if (!check) {
    for (const source of SOURCES) mkdirSync(join(SHARED_DIR, source), { recursive: true });
  }

  /** source path relative to shared/ (POSIX) -> expected bytes */
  const expected = new Map();
  for (const source of SOURCES) {
    for (const file of listFiles(join(SHARED_DIR, source))) {
      const sourceRel = `${source}/${file}`;
      expected.set(sourceRel, render(sourceRel));
    }
  }

  const problems = [];
  let written = 0;
  let removed = 0;
  let unchanged = 0;

  for (const target of TARGETS) {
    if (!existsSync(join(ROOT, target.project))) {
      console.log(`sync: skipped ${target.dir} (no ${target.project}/ directory here)`);
      continue;
    }
    const targetDir = join(ROOT, target.dir);
    const label = (rel) => toPosix(relative(ROOT, join(targetDir, rel)));

    for (const [sourceRel, bytes] of expected) {
      const dest = join(targetDir, sourceRel);
      const current = existsSync(dest) ? readFileSync(dest) : null;
      if (current !== null && current.equals(bytes)) {
        unchanged += 1;
      } else if (check) {
        problems.push(`${current === null ? 'missing' : 'differs'}: ${label(sourceRel)}  (source: shared/${sourceRel})`);
      } else {
        writeAtomic(dest, bytes);
        written += 1;
      }
    }

    // Anything else in the generated directory has no source any more.
    for (const existing of listFiles(targetDir)) {
      if (expected.has(existing)) continue;
      if (check) {
        problems.push(`stale: ${label(existing)}  (no matching file under shared/)`);
      } else {
        rmSync(join(targetDir, existing), { force: true });
        removed += 1;
      }
    }
    if (!check) {
      removeEmptyDirs(targetDir);
      mkdirSync(targetDir, { recursive: true });
    }
  }

  if (check) {
    if (problems.length > 0) {
      console.error(`sync --check: ${problems.length} problem(s). Run \`node shared/sync.mjs\` from the project root.`);
      for (const problem of problems) console.error(`  ${problem}`);
      return 1;
    }
    console.log(`sync --check: ok (${expected.size} shared file(s), ${unchanged} generated copies match)`);
    return 0;
  }

  console.log(`sync: ${expected.size} shared file(s); ${written} written, ${unchanged} unchanged, ${removed} stale removed`);
  return 0;
}

process.exitCode = main(process.argv.slice(2));
