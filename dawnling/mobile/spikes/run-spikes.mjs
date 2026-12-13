#!/usr/bin/env node
// Re-runs the four wave-0 spikes (spec 14.3) against fresh web exports.
//
//   node spikes/run-spikes.mjs <outDir>        (run from mobile/; <outDir> must be outside the repository)
//
// What it does:
//   1. copies the temporary spike routes from spikes/routes/ into src/app/dev/ (the pet-rig route,
//      src/app/dev/spike.tsx, is permanent and is not touched);
//   2. exports the web build twice into <outDir>/normal and <outDir>/e2e (the second with EXPO_PUBLIC_E2E=1);
//   3. runs the four Playwright drivers and the Jest checks, writing one report each to <outDir>/reports;
//   4. exports the Android bundle into <outDir>/android-hermes, which compiles everything (the crypto route
//      with @noble/* included) to Hermes bytecode. This proves it bundles for Hermes; nothing here can run it;
//   5. removes the temporary routes again, whatever happened.
//
// EXPO_OFFLINE defaults to 1 because the build container cannot reach api.expo.dev.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const mobileDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const routesDir = path.join(mobileDir, 'spikes', 'routes');
const devDir = path.join(mobileDir, 'src', 'app', 'dev');

const outDir = process.argv[2] ? path.resolve(process.argv[2]) : null;
if (!outDir || outDir.startsWith(mobileDir + path.sep)) {
  console.error('usage: node spikes/run-spikes.mjs <outDir>   (a directory outside mobile/, never mobile/dist)');
  process.exit(2);
}

const temporary = readdirSync(routesDir);
const clash = temporary.filter((name) => existsSync(path.join(devDir, name)));
if (clash.length > 0) {
  console.error(`Refusing to overwrite ${clash.map((name) => `src/app/dev/${name}`).join(', ')}: remove them first.`);
  process.exit(2);
}

function run(label, command, args, env = {}) {
  console.log(`\n== ${label}`);
  const result = spawnSync(command, args, {
    cwd: mobileDir,
    env: { EXPO_OFFLINE: '1', ...process.env, CI: '1', ...env },
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return { status: result.status, output: `${result.stdout ?? ''}${result.stderr ?? ''}` };
}

const reportsDir = path.join(outDir, 'reports');
const shotsDir = path.join(outDir, 'shots');
mkdirSync(reportsDir, { recursive: true });
const summary = [];
const record = (name, result) => {
  writeFileSync(path.join(reportsDir, `${name}.txt`), result.output);
  summary.push({ name, pass: result.status === 0 });
  console.log(result.status === 0 ? `PASS ${name}` : `FAIL ${name} (exit ${result.status})\n${result.output.split('\n').slice(-25).join('\n')}`);
  return result.status === 0;
};

try {
  for (const name of temporary) cpSync(path.join(routesDir, name), path.join(devDir, name), { recursive: true });

  const exportWeb = (dir, env) => run(`export ${dir}`, 'npx', ['expo', 'export', '--platform', 'web', '--output-dir', path.join(outDir, dir)], env);
  // EXPO_PUBLIC_E2E is cleared for the normal build so that a value in the caller's shell cannot leak in.
  const exported = record('export-normal', exportWeb('normal', { EXPO_PUBLIC_E2E: '' })) && record('export-e2e', exportWeb('e2e', { EXPO_PUBLIC_E2E: '1' }));

  if (exported) {
    const normal = path.join(outDir, 'normal');
    record('rig', run('pet rig', 'node', ['spikes/rig.spike.js', normal, path.join(outDir, 'e2e'), shotsDir]));
    record('crypto', run('crypto', 'node', ['spikes/crypto.spike.js', normal]));
    record('nav', run('navigation', 'node', ['spikes/nav.spike.js', normal, shotsDir]));
    record('storage', run('storage', 'node', ['spikes/storage.spike.js', normal]));
  }
  record('jest', run('jest (both projects)', 'npx', ['jest', '--ci', '--config', 'spikes/jest.spike.config.js']));

  const hermesDir = path.join(outDir, 'android-hermes');
  const hermes = run('export android (Hermes bytecode)', 'npx', ['expo', 'export', '--platform', 'android', '--output-dir', hermesDir], { EXPO_PUBLIC_E2E: '' });
  if (hermes.status === 0) {
    const bundleDir = path.join(hermesDir, '_expo', 'static', 'js', 'android');
    const bytecode = existsSync(bundleDir) ? readdirSync(bundleDir).filter((name) => name.endsWith('.hbc')) : [];
    const hasNoble = bytecode.some((name) => readFileSync(path.join(bundleDir, name)).includes('ed25519'));
    hermes.output += `\nHermes bytecode files: ${bytecode.join(', ') || 'none'}; mentions ed25519: ${hasNoble}\n`;
    if (!hasNoble) hermes.status = 1;
  }
  record('hermes-bundle', hermes);
} finally {
  for (const name of temporary) rmSync(path.join(devDir, name), { recursive: true, force: true });
}

console.log(`\n${summary.map((entry) => `${entry.pass ? 'PASS' : 'FAIL'} ${entry.name}`).join('\n')}\nReports: ${reportsDir}`);
process.exit(summary.every((entry) => entry.pass) ? 0 : 1);
