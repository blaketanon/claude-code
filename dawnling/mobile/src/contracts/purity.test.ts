// The dependency rules of the contracts layer, checked on the source text:
//   - only ports/react/** and the two render helpers under testing/ may import React, React Native or Expo;
//   - types/** contains type-only imports and no runtime code;
//   - fakes import no test framework, so they can also back a non-test build;
//   - fast-check is imported only by testing/arbitraries.ts and by test files.
import * as fs from 'node:fs';
import * as path from 'node:path';

const ROOT = __dirname;
const UI_PACKAGE = /^(react|react-dom|react-native|expo)([/-]|$)|^@expo\/|^@react-native(-[a-z-]+)?\/|^@testing-library\//;

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'generated' ? [] : sourceFiles(full);
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });
}
function imports(file: string): { specifier: string; typeOnly: boolean }[] {
  const text = fs.readFileSync(file, 'utf8');
  const found: { specifier: string; typeOnly: boolean }[] = [];
  const pattern = /^\s*(import|export)\s+(type\s+)?[^;]*?from\s+['"]([^'"]+)['"]/gm;
  for (let match = pattern.exec(text); match !== null; match = pattern.exec(text)) found.push({ specifier: match[3], typeOnly: match[2] !== undefined });
  const bare = /^\s*import\s+['"]([^'"]+)['"]/gm;
  for (let match = bare.exec(text); match !== null; match = bare.exec(text)) found.push({ specifier: match[1], typeOnly: false });
  return found;
}
const relative = (file: string): string => path.relative(ROOT, file).split(path.sep).join('/');
const files = sourceFiles(ROOT);
const isTest = (file: string): boolean => /\.test\.tsx?$/.test(file);
const RENDER_HELPERS = ['testing/renderWithPorts.tsx', 'testing/renderRouteWithPorts.tsx'];
/** A file named *.ui.test.tsx is a component test by definition (the `ui` Jest project). */
const mayUseReact = (file: string): boolean =>
  relative(file).startsWith('ports/react/') || RENDER_HELPERS.includes(relative(file)) || /\.ui\.test\.tsx$/.test(file);

describe('contracts layering', () => {
  it('finds the source files', () => {
    expect(files.length).toBeGreaterThan(40);
    expect(files.map(relative)).toEqual(expect.arrayContaining(['constants.ts', 'routes.ts', 'testIds.ts', 'uiBus.ts', 'theme/tokens.ts', 'types/index.ts', 'ports/index.ts']));
  });

  it('only the React bindings import React, React Native or Expo', () => {
    const offenders = files
      .filter((file) => !mayUseReact(file))
      .flatMap((file) => imports(file).filter((item) => UI_PACKAGE.test(item.specifier)).map((item) => `${relative(file)} -> ${item.specifier}`));
    expect(offenders).toEqual([]);
  });

  it('no pure file reaches the React bindings through a relative import', () => {
    const offenders = files
      .filter((file) => !mayUseReact(file) && !isTest(file))
      .flatMap((file) =>
        imports(file)
          .filter((item) => item.specifier.startsWith('.') && relative(path.resolve(path.dirname(file), item.specifier)).startsWith('ports/react'))
          .map((item) => `${relative(file)} -> ${item.specifier}`)
      );
    expect(offenders).toEqual([]);
  });

  it('types/** holds type-only imports and exports nothing at run time', () => {
    const typeFiles = files.filter((file) => relative(file).startsWith('types/'));
    expect(typeFiles.length).toBeGreaterThanOrEqual(14);
    for (const file of typeFiles) {
      for (const item of imports(file)) expect(`${relative(file)}: ${item.specifier} type-only=${item.typeOnly}`).toBe(`${relative(file)}: ${item.specifier} type-only=true`);
      const text = fs.readFileSync(file, 'utf8');
      expect(/^export\s+(const|let|var|function|class|enum)\b/m.test(text)).toBe(false);
    }
  });

  it('the fakes and fixtures import no test framework', () => {
    const offenders = files
      .filter((file) => (relative(file).startsWith('ports/fakes/') || relative(file) === 'testing/fixtures.ts' || relative(file) === 'testing/time.ts') && !isTest(file))
      .flatMap((file) => {
        // Code only: usage examples in comments may mention expect().
        const text = fs.readFileSync(file, 'utf8').split('\n').filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line)).join('\n');
        const bad = imports(file).filter((item) => /^(fast-check|jest|@jest\/|@testing-library\/)/.test(item.specifier)).map((item) => item.specifier);
        if (/\b(jest\.fn|describe\(|expect\()/.test(text)) bad.push('jest globals');
        return bad.map((what) => `${relative(file)} -> ${what}`);
      });
    expect(offenders).toEqual([]);
  });

  it('fast-check is imported only by the arbitraries and by tests', () => {
    const users = files.filter((file) => imports(file).some((item) => item.specifier === 'fast-check')).map(relative);
    expect(users.filter((file) => !isTest(file))).toEqual(['testing/arbitraries.ts']);
  });

  it('nothing imports from outside contracts except packages', () => {
    const offenders = files.flatMap((file) =>
      imports(file)
        .filter((item) => item.specifier.startsWith('@/') ? !item.specifier.startsWith('@/contracts/') : item.specifier.startsWith('.') && relative(path.resolve(path.dirname(file), item.specifier)).startsWith('..'))
        .map((item) => `${relative(file)} -> ${item.specifier}`)
    );
    expect(offenders).toEqual([]);
  });

  it('the only packages used are zod, @noble/hashes, fast-check, React, expo-router (tests only) and the test libraries', () => {
    const packages = new Set(
      files.flatMap((file) => imports(file).map((item) => item.specifier)).filter((specifier) => !specifier.startsWith('.') && !specifier.startsWith('@/') && !specifier.startsWith('node:'))
    );
    expect([...packages].sort()).toEqual([
      '@noble/hashes/scrypt.js', '@noble/hashes/sha2.js', '@testing-library/react-native', 'expo-router', 'expo-router/testing-library', 'fast-check',
      'react', 'react-native', 'zod',
    ]);
    // expo-router is only ever a test dependency of contracts: the router harness and its own test.
    const routerUsers = files.filter((file) => imports(file).some((item) => item.specifier.startsWith('expo-router'))).map(relative).sort();
    expect(routerUsers).toEqual(['testing/renderRouteWithPorts.tsx', 'testing/renderRouteWithPorts.ui.test.tsx']);
  });
});
