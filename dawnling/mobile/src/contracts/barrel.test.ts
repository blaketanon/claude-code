// The `@/contracts` barrel loads in the pure (`domain`) Jest project, exports each name once, and carries
// what the README promises. A pure module's test that imports '@/contracts' runs exactly this import.
import * as fs from 'node:fs';
import * as path from 'node:path';

import * as contracts from '.';
import * as ports from './ports';

describe('@/contracts barrel', () => {
  it('loads without React, React Native or a device, and reads the build variables', () => {
    expect(contracts.APP_NAME).toBe('Dawnling');
    expect(contracts.ROUTES.tabs.home).toBe('/(tabs)');
    expect(contracts.TEST_IDS.helpButton).toBe('help-button');
    expect(typeof contracts.companionApiUrl).toBe('function');
    expect(typeof contracts.IS_E2E).toBe('boolean');
    expect(typeof contracts.createUiBus).toBe('function');
    expect(typeof contracts.helpTopicTemplateId).toBe('function');
    expect(typeof contracts.gateRedirect).toBe('function');
    expect(typeof contracts.rememberLine).toBe('function');
    expect(typeof contracts.crisisFollowUpKind).toBe('function');
    expect(contracts.COPY_FILES.length).toBeGreaterThan(15);
    expect(contracts.E2E_OVERRIDE_KEYS.companionApiUrl).toBe('e2e/companion-api-url');
    // The helpers every feature needs for slots, the open crisis and the rules stated once in contracts.
    const helpers = [
      contracts.fillSlots, contracts.countForm, contracts.slotsOf, contracts.lineSlotsFor, contracts.lineNumberFor, contracts.reasonForLine,
      contracts.crisisScopeLineIds, contracts.pinnedCrisisCardId, contracts.openCrisisWith, contracts.rememberCrisisLine,
      contracts.isCutBackEvaluated, contracts.isHeavyBudget, contracts.bodyCheckOutcome, contracts.bodyCheckEventFlags, contracts.bodyCheckRoute,
    ];
    for (const helper of helpers) expect(typeof helper).toBe('function');
    expect(contracts.COPY_SLOTS.name).toContain('companion');
    expect(contracts.CRAVING_STILL_STRONG).toBe('still_strong');
  });

  it('re-exports every runtime name of ./ports', () => {
    for (const name of Object.keys(ports)) expect(Object.prototype.hasOwnProperty.call(contracts, name)).toBe(true);
  });

  it('each runtime name is exported from exactly one of the files the barrel stars', () => {
    const starred = ['constants', 'routes', 'testIds', 'safetyCards', 'defaults', 'selectors', 'env'];
    const seen = new Map<string, string>();
    const duplicates: string[] = [];
    for (const file of starred) {
      const text = fs.readFileSync(path.join(__dirname, `${file}.ts`), 'utf8');
      const declared = [...text.matchAll(/^export (?:const|function|class) ([A-Za-z0-9_]+)/gm)].map((match) => match[1]);
      for (const name of declared) {
        if (seen.has(name)) duplicates.push(`${name}: ${seen.get(name)} and ${file}`);
        seen.set(name, file);
      }
    }
    expect(duplicates).toEqual([]);
  });
});
