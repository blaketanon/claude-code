// The contract surface: `safetyRules: SafetyRules` exported from `@/domain/safety` with every member the
// contracts assign to domain-safety, and nothing in this module reaching for React, React Native or Expo.
import * as fs from 'node:fs';
import * as path from 'node:path';

import type { SafetyRules } from '@/contracts/ports/rules';
import { safetyRules } from '@/domain/safety';

const MEMBERS: (keyof SafetyRules)[] = [
  'triage', 'effectiveTriageConfig', 'belowPurchaseAge', 'evaluateAgeGate', 'ageSignalRequired', 'screenText', 'isSensitiveForMemory', 'filterOutput',
  'verifyRegistry', 'resolveResource', 'renderLine', 'bodyCheckDue', 'composeResultCards', 'lintSafetyText',
];

describe('safetyRules', () => {
  it('has every member of SafetyRules, each a function, and nothing else', () => {
    expect(Object.keys(safetyRules).sort()).toEqual([...MEMBERS].sort());
    for (const member of MEMBERS) expect(typeof safetyRules[member]).toBe('function');
  });

  it('is pure TypeScript: no file of the module imports react, react-native or an expo package', () => {
    const dir = path.resolve(__dirname, '..');
    const sources = fs.readdirSync(dir).filter((name) => name.endsWith('.ts'));
    expect(sources.length).toBeGreaterThan(8);
    for (const name of sources) {
      const text = fs.readFileSync(path.join(dir, name), 'utf8');
      const specifiers = [...text.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((match) => match[1]);
      for (const specifier of specifiers) {
        expect({ name, specifier, ui: /^(react|react-dom|react-native|expo)([/-]|$)|^@expo\/|^@react-native/.test(specifier) }).toEqual({ name, specifier, ui: false });
      }
    }
  });

  it('holds no user-facing sentence in its logic: every string a user reads comes from a content file', () => {
    // A cheap guard: no source file of the module (tests aside) contains a sentence-like string literal.
    const dir = path.resolve(__dirname, '..');
    for (const name of fs.readdirSync(dir).filter((file) => file.endsWith('.ts'))) {
      const code = fs.readFileSync(path.join(dir, name), 'utf8').split('\n').filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line)).join('\n');
      const literals = [...code.matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"/g)].map((match) => match[1] ?? match[2] ?? '');
      const sentences = literals.filter((literal) => /^[A-Z][a-z]+ [a-z]+ [a-z' ]+[.?]$/.test(literal));
      expect({ name, sentences }).toEqual({ name, sentences: [] });
    }
  });
});
