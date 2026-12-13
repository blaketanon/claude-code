// src/domain/pet is pure TypeScript (spec 12.4): no react, react-native or expo package, and nothing from the
// layers above the domain. The lint rule `dawnling/layer-imports` enforces it; this test keeps it true where
// the lint is not run, and checks that user-facing words live in the content files.
import * as fs from 'node:fs';
import * as path from 'node:path';

const ROOT = path.resolve(__dirname, '..');

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

describe('domain/pet purity', () => {
  // This file names the things it forbids, so it does not scan itself.
  const files = sourceFiles(ROOT).filter((file) => file !== __filename);
  const code = (file: string): string =>
    fs.readFileSync(file, 'utf8').split('\n').filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line)).join('\n');

  it('imports no react, react-native or expo package and no layer above the domain', () => {
    expect(files.length).toBeGreaterThan(15);
    const banned = /from\s+'(react|react-dom|react-native[^']*|expo[^']*|@expo\/[^']*|@react-native[^']*|@\/(ui|features|state|platform|platform-native|services|pet|shell)(\/[^']*)?)'/;
    for (const file of files) {
      const source = fs.readFileSync(file, 'utf8');
      const hit = banned.exec(source);
      if (hit !== null) throw new Error(`${path.relative(ROOT, file)} imports ${hit[1]}`);
      expect(source).not.toMatch(/\bas any\b|: any\b|@ts-ignore|@ts-expect-error|@ts-nocheck/);
    }
  });

  it('imports no sibling domain module: same-wave modules meet only through the contracts', () => {
    for (const file of files) {
      const source = fs.readFileSync(file, 'utf8');
      expect(source).not.toMatch(/from\s+'@\/domain\/(?!pet)/);
      expect(source).not.toMatch(/from\s+'(\.\.\/)+(journey|safety|companion|time|units|goals|growth|milestones|flags|notifications)\//);
    }
  });

  it('user-facing words live in content files: the label template and every vignette caption', () => {
    const content = fs.readdirSync(path.join(ROOT, 'content')).sort();
    expect(content).toEqual(['labels.json', 'vignettes.cairnlet.json', 'vignettes.duskloaf.json', 'vignettes.lullmere.json']);
    const logic = files.filter((file) => !file.includes(`${path.sep}__tests__${path.sep}`));
    for (const file of logic) {
      const source = code(file);
      // No label wording inline.
      expect(source).not.toMatch(/['"`][^'"`\n]*(, wearing |, looking | stage \{| of 5 \()[^'"`\n]*['"`]/);
    }
  });
});
