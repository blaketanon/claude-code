// Slots: every `{slot}` used in a copy file is one COPY_SLOTS documents, the slots the contracts type are
// where the contracts put them, and `fillSlots` / `countForm` do what the files rely on.
import { LINE_SLOT_TOKENS, PLACEHOLDER_TOKENS, ROW_TOKENS } from '@/contracts/safetyCards';

import { COPY_SLOTS, allCopyFiles, copyTexts, countForm, disclosuresCopy, fillSlots, slotsOf, uiCopy } from '..';
import type { CountForms } from '..';

const KNOWN = Object.keys(COPY_SLOTS);

describe('copy slots', () => {
  it.each(allCopyFiles().map((entry) => [entry.file, entry.content] as const))('every slot in %s is documented in COPY_SLOTS', (_file, content) => {
    const unknown = copyTexts(content)
      .flatMap(({ path, text }) => slotsOf(text).map((slot) => ({ path, slot })))
      .filter(({ slot }) => !KNOWN.includes(slot));
    expect(unknown).toEqual([]);
  });

  it('every documented slot is used somewhere, or is one the other content directories use', () => {
    const used = new Set(allCopyFiles().flatMap(({ content }) => copyTexts(content).flatMap(({ text }) => slotsOf(text))));
    expect(KNOWN.filter((slot) => !used.has(slot))).toEqual([]);
  });

  it('braces are balanced and a slot is never doubled: `{{name}}` belongs to signed lines, not to copy', () => {
    for (const { file, content } of allCopyFiles()) {
      const broken = copyTexts(content).filter(({ text }) => text.replace(/\{[^{}]+\}/g, '').match(/[{}]/) !== null);
      expect({ file, broken }).toEqual({ file, broken: [] });
    }
  });

  it('the slots the contracts type sit where the contracts put them', () => {
    expect(slotsOf(uiCopy.actions.call)).toEqual(['target']);
    expect(slotsOf(uiCopy.actions.text)).toEqual(['target']);
    expect(slotsOf(uiCopy.help.travelBanner)).toEqual(['country']);
    expect(slotsOf(disclosuresCopy.aiConsent.title)).toEqual(['name']);
    expect(slotsOf(disclosuresCopy.aiConsent.passThrough)).toEqual(['retention sentence']);
    expect(slotsOf(disclosuresCopy.aiConsent.retention.zdr)).toEqual([]);
    expect(slotsOf(disclosuresCopy.aiConsent.retention.provider_delete)).toEqual(['days']);
    expect(slotsOf(disclosuresCopy.aiConsent.retention.scheduled_expiry)).toEqual(['days']);
    expect(slotsOf(disclosuresCopy.eraseRetention.scheduled_expiry)).toEqual(['days']);
  });

  it('no general copy string carries a registry placeholder or a helpline row: numbers come from the safety surface', () => {
    const registryTokens = [...Object.values(PLACEHOLDER_TOKENS), ...Object.values(ROW_TOKENS)];
    for (const { file, content } of allCopyFiles()) {
      const found = copyTexts(content).filter(({ text }) => registryTokens.some((token) => text.includes(token)));
      expect({ file, found }).toEqual({ file, found: [] });
    }
  });

  it('`{pet}` appears only in the coping scripts of 11.3; `{reason}` and the signed name slot never appear', () => {
    const withPet = allCopyFiles().flatMap(({ file, content }) => copyTexts(content).filter(({ text }) => text.includes(LINE_SLOT_TOKENS.pet)).map(({ path }) => `${file}#${path}`));
    expect(withPet.sort()).toEqual(['content/copy/checkin.json#threeBreaths.in', 'content/copy/sos.json#rideWave.lines[2]']);
    for (const { content } of allCopyFiles()) {
      for (const { text } of copyTexts(content)) {
        expect(text).not.toContain(LINE_SLOT_TOKENS.reason);
        expect(text).not.toContain(LINE_SLOT_TOKENS.nameSigned);
      }
    }
  });
});

describe('fillSlots and countForm', () => {
  it('fills the slots it is given and leaves the rest as written', () => {
    expect(fillSlots('This week: {used} of {budget} {units} · {d} dry days', { used: 3, budget: 8, units: 'standard drinks' })).toBe(
      'This week: 3 of 8 standard drinks · {d} dry days'
    );
    expect(fillSlots('{old name} is tending the far end of the trail', { 'old name': 'Pebb' })).toBe('Pebb is tending the far end of the trail');
    expect(fillSlots('No slots here.', { n: 1 })).toBe('No slots here.');
  });

  it("a filled value is not scanned again, so braces in a user's own words are shown as typed", () => {
    expect(fillSlots("You planned: '{plan}'. How did it go?", { plan: 'tea, {n} biscuits', n: 2 })).toBe("You planned: 'tea, {n} biscuits'. How did it go?");
  });

  it('`{name}` and `{pet}` are both the companion in copy files', () => {
    expect(fillSlots('How {name} grows', { name: 'Sola', pet: 'Sola' })).toBe('How Sola grows');
    expect(fillSlots('In with {pet}… 2, 3, 4.', { name: 'Sola', pet: 'Sola' })).toBe('In with Sola… 2, 3, 4.');
  });

  it('countForm picks zero and one where the copy has them, otherwise other', () => {
    const forms: CountForms = { zero: 'none yet', one: '{n} day', other: '{n} days' };
    expect(countForm(0, forms)).toBe('none yet');
    expect(countForm(1, forms)).toBe('{n} day');
    expect(countForm(2, forms)).toBe('{n} days');
    expect(countForm(0, { one: '{n} day', other: '{n} days' })).toBe('{n} days');
    expect(countForm(1, { other: '{n} days' })).toBe('{n} days');
  });

  it('a count that sits before a plural noun has a singular form, unless the number can never be 1', () => {
    // "Door lantern, for 1 days of showing up" is what a plain string gives at 1. A string that is caught here
    // becomes a count object ({ one, other }), is reworded so the number comes last ("Goal days: {n}"), or is
    // listed below with the reason its number is never 1.
    const NEVER_ONE: Readonly<Record<string, string>> = {
      'content/copy/disclosures.json#aiConsent.retention.provider_delete': '10.9 exact copy; a retention period in days',
      'content/copy/disclosures.json#aiConsent.retention.scheduled_expiry': '10.9 exact copy; a retention period in days',
      'content/copy/disclosures.json#eraseRetention.scheduled_expiry': 'a retention period in days',
      'content/copy/haven.json#unlocks.conditions.showUpDays': 'the one show-up-day unlock is the leaf cap, at 21 (4.9)',
      'content/copy/haven.json#howGrows.stageRow': 'a stage threshold: 0, 18, 84, 360 or 1080 Roots',
      'content/copy/home.json#growthRing.progress': 'a stage threshold: 18 Roots or more',
      'content/copy/lapse.json#stillYours.longChapter': 'shown only when the chapter that closed was long (5.3)',
      'content/copy/onboarding.json#goalDetail.break.length': 'a break is 7, 14, 30 or 90 days',
      'content/copy/onboarding.json#hatch.catchUp': 'the montage needs 18 banked Roots, so six days or more (4.3)',
      'content/copy/onboarding.json#hatch.nameTooLong': 'the limit is 24',
      'content/copy/returning.json#breakComplete.caption': 'R-BRK-1 exact; n is the length of a break',
      'content/copy/returning.json#breakComplete.lengths': 'a break is 7, 14, 30 or 90 days',
      'content/copy/settings.json#backup.encrypted.passphraseHelp': 'the shortest passphrase is 8',
      'content/copy/settings.json#backup.outcomes.passphrase_too_short': 'the shortest passphrase is 8',
      'content/copy/settings.json#companion.nameTooLong': 'the limit is 24',
      'content/copy/settings.json#goal.break.length': 'a break is 7, 14, 30 or 90 days',
      'content/copy/shelf.json#captions.full_turn': 'R-BRK-1 exact; n is the length of a break',
      'content/copy/shelf.json#captions.trail': 'Trail keepsakes start at 7 show-up days (4.6)',
      'content/copy/shelf.json#tally.many': 'used from the sixth time',
      'content/copy/sos.json#tools.minutesA11y': '3, 5 or 10 minutes',
    };
    const COUNT_SLOTS = [
      'n', 'k', 'p', 'd', 'm', 'x', 'y', 'h', 'minutes', 'seconds', 'days', 'known', 'length', 'roots', 'next', 'total', 'max', 'min', 'used', 'budget',
      'af', 'drank', 'unknown', 'goalDays', 'checkIns', 'waves', 'before', 'after', 'hour',
    ];
    for (const slot of COUNT_SLOTS) expect(KNOWN).toContain(slot);
    const beforePlural = new RegExp(`\\{(?:${COUNT_SLOTS.join('|')})\\}(?:\\s+[\\w'-]+){0,2}?\\s+[A-Za-z-]+s\\b`);
    const plain: string[] = [];
    const walk = (node: unknown, where: string, inCountForms: boolean): void => {
      if (typeof node === 'string') {
        if (!inCountForms && beforePlural.test(node)) plain.push(where);
      } else if (Array.isArray(node)) {
        node.forEach((item, index) => walk(item, `${where}[${index}]`, false));
      } else if (node !== null && typeof node === 'object') {
        const group = node as Record<string, unknown>;
        const isCountForms = typeof group.one === 'string' && typeof group.other === 'string';
        for (const [key, value] of Object.entries(group)) walk(value, where.endsWith('#') ? `${where}${key}` : `${where}.${key}`, isCountForms);
      }
    };
    for (const { file, content } of allCopyFiles()) walk(content, `${file}#`, false);
    expect(plain.sort()).toEqual(Object.keys(NEVER_ONE).sort());
    // The pattern is live: it sees the three strings that used to read "1 days", "1 goal days" and "1 digits".
    for (const text of ['{structure}, for {n} days of showing up', 'Next mark at {n} goal days', '{n} digits entered', '{k} of {n} alcohol-free days']) {
      expect(text).toMatch(beforePlural);
    }
    expect('Goal days: {n}').not.toMatch(beforePlural);
  });

  it('every count string in the files has `other`, and `one` differs from it', () => {
    const groups: { where: string; forms: Record<string, unknown> }[] = [];
    const walk = (node: unknown, where: string): void => {
      if (node === null || typeof node !== 'object' || Array.isArray(node)) return;
      const group = node as Record<string, unknown>;
      // `one` beside `other` or `zero` marks a count string ("One" / "Two" as option labels have neither).
      if (typeof group.one === 'string' && ('other' in group || 'zero' in group)) groups.push({ where, forms: group });
      for (const [key, value] of Object.entries(group)) walk(value, `${where}.${key}`);
    };
    for (const { file, content } of allCopyFiles()) walk(content, file);
    expect(groups.length).toBeGreaterThan(10);
    for (const { where, forms } of groups) {
      expect({ where, other: typeof forms.other }).toEqual({ where, other: 'string' });
      expect({ where, same: forms.one === forms.other }).toEqual({ where, same: false });
    }
  });
});
