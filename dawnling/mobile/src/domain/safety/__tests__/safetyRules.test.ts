// The contract surface: `safetyRules: SafetyRules` exported from `@/domain/safety` with every member the
// contracts assign to domain-safety, and nothing in this module reaching for React, React Native or Expo.
import * as fs from 'node:fs';
import * as path from 'node:path';

import { COUNTRY_CODES, SUB_REGION_CODES } from '@/contracts/generated/protocol/common';
import type { SafetyRules } from '@/contracts/ports/rules';
import { bodyCheckEventFlags as contractBodyCheckEventFlags, bodyCheckOutcome as contractBodyCheckOutcome } from '@/contracts/safetyCards';
import { isHeavyBudget as contractIsHeavyBudget } from '@/contracts/selectors';
import * as publicApi from '@/domain/safety';
import { safetyRules } from '@/domain/safety';

import { minorSignalCount, onMinorSignal } from '../age';
import { bodyCheckBeforeCeremony } from '../bodyCheck';
import { filterAllowedClasses } from '../outputFilter';

const MEMBERS: (keyof SafetyRules)[] = [
  'triage', 'effectiveTriageConfig', 'belowPurchaseAge', 'evaluateAgeGate', 'ageSignalRequired', 'ageSignalUnknownRule', 'minorSignalCount', 'onMinorSignal',
  'screenText', 'isSensitiveForMemory', 'filterOutput', 'filterAllowedClasses', 'verifyRegistry', 'resolveResource', 'renderLine', 'bodyCheckDue',
  'bodyCheckBeforeCeremony', 'composeResultCards', 'lintSafetyText',
];

describe('safetyRules', () => {
  it('has every member of SafetyRules, each a function, and nothing else', () => {
    expect(Object.keys(safetyRules).sort()).toEqual([...MEMBERS].sort());
    for (const member of MEMBERS) expect(typeof safetyRules[member]).toBe('function');
  });

  it('the members added after wave 1 are the module\'s own rules, not second copies', () => {
    expect(safetyRules.minorSignalCount).toBe(minorSignalCount);
    expect(safetyRules.onMinorSignal).toBe(onMinorSignal);
    expect(safetyRules.bodyCheckBeforeCeremony).toBe(bodyCheckBeforeCeremony);
    expect(safetyRules.filterAllowedClasses).toBe(filterAllowedClasses);
  });

  it('ageSignalUnknownRule(region) reads the BUNDLED list and nothing a caller could slip in beside the region', () => {
    // The bundled list is an empty draft (gate G2a), so no region has a rule yet.
    for (const country of COUNTRY_CODES) {
      expect(safetyRules.ageSignalUnknownRule({ country, subRegion: null })).toBeNull();
      for (const subRegion of SUB_REGION_CODES[country]) expect(safetyRules.ageSignalUnknownRule({ country, subRegion })).toBeNull();
    }
    // The named export takes a list for tests; the contract member must ignore a second argument.
    const withExtra = safetyRules.ageSignalUnknownRule as (region: { country: 'US'; subRegion: string | null }, list: unknown) => unknown;
    expect(withExtra({ country: 'US', subRegion: 'US-TX' }, [{ code: 'US-TX', onUnknown: 'block' }])).toBeNull();
  });

  it('one definition each: the body-check outcome and the heavy-budget rule are the contracts\' own functions', () => {
    expect(publicApi.bodyCheckOutcome).toBe(contractBodyCheckOutcome);
    expect(publicApi.bodyCheckEventFlags).toBe(contractBodyCheckEventFlags);
    expect(publicApi.isHeavyBudget).toBe(contractIsHeavyBudget);
  });

  it('R-TRI-8a / R-TRI-LIVE have one public reader (journeyRules.logRisk): this module exports no second one', () => {
    const exported = Object.keys(publicApi);
    for (const name of ['logRiskOf', 'heavyOrUnknownDays', 'logRisk']) expect({ name, exported: exported.includes(name) }).toEqual({ name, exported: false });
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
