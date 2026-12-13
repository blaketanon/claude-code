// Slots: every `{slot}` used in a copy file is one the contracts' COPY_SLOTS documents, the slots the
// contracts type are where the contracts put them, `fillSlots` / `countForm` do what the files rely on, and a
// string with the `{contact}` slot is never shown while no address is published.
import { PUBLISHED } from '@/contracts/constants';
import { COPY_SLOTS, countForm, fillSlots, slotsOf } from '@/contracts/copy';
import type { CountForms } from '@/contracts/copy';
import type { ReportOutcome } from '@/contracts/ports/services';
import { LINE_SLOT_TOKENS, PLACEHOLDER_TOKENS, ROW_TOKENS } from '@/contracts/safetyCards';

import * as copyIndex from '..';
import { FEATURE_COPY, aboutContactRow, allCopyFiles, contactMessage, copyTexts, disclosuresCopy, reportOutcomeMessage, uiCopy } from '..';

const KNOWN = Object.keys(COPY_SLOTS);
const keysOf = (group: object): string[] => Object.keys(group).sort();

describe('copy slots', () => {
  it('the slot vocabulary and its functions are the contracts\': this index only re-exports them', () => {
    expect(copyIndex.COPY_SLOTS).toBe(COPY_SLOTS);
    expect(copyIndex.slotsOf).toBe(slotsOf);
    expect(copyIndex.fillSlots).toBe(fillSlots);
    expect(copyIndex.countForm).toBe(countForm);
  });

  it.each(allCopyFiles().map((entry) => [entry.file, entry.content] as const))('every slot in %s is documented in COPY_SLOTS', (_file, content) => {
    const unknown = copyTexts(content)
      .flatMap(({ path, text }) => slotsOf(text).map((slot) => ({ path, slot })))
      .filter(({ slot }) => !KNOWN.includes(slot));
    expect(unknown).toEqual([]);
  });

  it('every documented slot is used in these files, or is one that another module\'s interface copy uses', () => {
    // COPY_SLOTS is the vocabulary of ALL interface copy. The slots no file of this directory uses, with the
    // file that does: a slot that leaves this list unused, or a new one nobody claims, fails here.
    const USED_ELSEWHERE: Readonly<Record<string, string>> = {
      stages: 'domain/pet/content/labels.json: the pet label (domain-pet)',
      stageName: 'domain/pet/content/labels.json: the pet label (domain-pet)',
      wearing: 'domain/pet/content/labels.json: the pet label (domain-pet)',
      'reference label': 'content/safety/copy/pathway.json: R-CB-3 (domain-safety)',
    };
    const used = new Set(allCopyFiles().flatMap(({ content }) => copyTexts(content).flatMap(({ text }) => slotsOf(text))));
    expect(KNOWN.filter((slot) => !used.has(slot)).sort()).toEqual(Object.keys(USED_ELSEWHERE).sort());
    // The two slots the revised UiKitCopy brought are used where it puts them.
    expect(used.has('number')).toBe(true);
    expect(used.has('contact')).toBe(true);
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
    expect(slotsOf(uiCopy.help.travelBannerAccept)).toEqual([]);
    expect(slotsOf(uiCopy.help.travelBannerDismiss)).toEqual([]);
    expect(slotsOf(uiCopy.helpline.textRelay)).toEqual(['number']);
    expect(slotsOf(uiCopy.ai.reportTitle)).toEqual([]);
    expect(slotsOf(uiCopy.ai.reportSent)).toEqual([]);
    expect(slotsOf(uiCopy.ai.reportNotSent)).toEqual(['contact']);
    expect(slotsOf(uiCopy.ai.reportNotSentNoContact)).toEqual([]);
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

describe('the {contact} slot: PUBLISHED.contactAddress, null until the owner supplies an address', () => {
  const { settings } = FEATURE_COPY;
  const ADDRESS_SENTENCE = ' You can write to us at {contact} instead.';
  /** Every string with the slot, and what is shown in its place while no address is published. */
  const WITH_CONTACT: Readonly<Record<string, { noContact: string | null }>> = {
    'content/copy/ui.json#ai.reportNotSent': { noContact: uiCopy.ai.reportNotSentNoContact },
    'content/copy/settings.json#about.report.outcomes.no_backend': { noContact: settings.about.report.outcomesNoContact.no_backend },
    'content/copy/settings.json#about.report.outcomes.not_signed_in': { noContact: settings.about.report.outcomesNoContact.not_signed_in },
    'content/copy/settings.json#about.report.outcomes.rejected': { noContact: settings.about.report.outcomesNoContact.rejected },
    'content/copy/settings.json#privacy.diagnostics.outcomes.no_backend': { noContact: settings.privacy.diagnostics.outcomesNoContact.no_backend },
    'content/copy/settings.json#privacy.diagnostics.outcomes.not_signed_in': { noContact: settings.privacy.diagnostics.outcomesNoContact.not_signed_in },
    'content/copy/settings.json#privacy.diagnostics.outcomes.rejected': { noContact: settings.privacy.diagnostics.outcomesNoContact.rejected },
    // No sibling: the About row is left out while the address is null (`aboutContactRow`).
    'content/copy/settings.json#about.links.contact': { noContact: null },
  };
  const found = allCopyFiles().flatMap(({ file, content }) =>
    copyTexts(content)
      .filter(({ text }) => slotsOf(text).includes('contact'))
      .map(({ path, text }) => ({ where: `${file}#${path}`, text }))
  );

  it('nothing is published yet, and no copy string writes an address or a link of its own', () => {
    expect(PUBLISHED.contactAddress).toBeNull();
    for (const { file, content } of allCopyFiles()) {
      const written = copyTexts(content).filter(({ text }) => /@[a-z0-9-]+\.[a-z]{2,}|https?:\/\/|\bwww\./i.test(text));
      expect({ file, written }).toEqual({ file, written: [] });
    }
  });

  it('every string with the slot has a sibling without it, or is the one row that is left out', () => {
    expect(found.map(({ where }) => where).sort()).toEqual(Object.keys(WITH_CONTACT).sort());
    for (const { where, text } of found) {
      const { noContact } = WITH_CONTACT[where];
      if (noContact === null) continue;
      // The sibling is the same message minus the sentence that names the address: no new claim, no slot.
      expect({ where, text }).toEqual({ where, text: `${noContact}${ADDRESS_SENTENCE}` });
      expect(slotsOf(noContact)).toEqual([]);
      expect(noContact).not.toMatch(/write to us|address|email/i);
    }
    expect(keysOf(settings.about.report.outcomesNoContact)).toEqual(['no_backend', 'not_signed_in', 'rejected']);
    expect(keysOf(settings.privacy.diagnostics.outcomesNoContact)).toEqual(['no_backend', 'not_signed_in', 'rejected']);
  });

  it('contactMessage shows the sibling while the address is null or blank, and fills the slot once there is one', () => {
    const { reportNotSent, reportNotSentNoContact } = uiCopy.ai;
    expect(contactMessage(reportNotSent, reportNotSentNoContact, PUBLISHED.contactAddress)).toBe(reportNotSentNoContact);
    expect(contactMessage(reportNotSent, reportNotSentNoContact, null)).toBe(reportNotSentNoContact);
    expect(contactMessage(reportNotSent, reportNotSentNoContact, '')).toBe(reportNotSentNoContact);
    expect(contactMessage(reportNotSent, reportNotSentNoContact, '  ')).toBe(reportNotSentNoContact);
    // A made-up value of the reserved test domain stands in for whatever the owner will supply.
    expect(contactMessage(reportNotSent, reportNotSentNoContact, 'reports@example.test')).toBe(
      "This report didn't reach our safety team. You can write to us at reports@example.test instead."
    );
  });

  it('reportOutcomeMessage: every outcome of both settings forms has a message with no open slot, with or without an address', () => {
    const outcomes: ReportOutcome[] = [
      { ok: true, reportId: 'r1' },
      { ok: false, reason: 'no_backend' },
      { ok: false, reason: 'not_signed_in' },
      { ok: false, reason: 'offline' },
      { ok: false, reason: 'rate_limited' },
      { ok: false, reason: 'rejected' },
    ];
    for (const form of ['report', 'diagnostics'] as const) {
      const group = form === 'report' ? settings.about.report : settings.privacy.diagnostics;
      for (const outcome of outcomes) {
        const key = outcome.ok ? 'ok' : outcome.reason;
        for (const contact of [null, '', 'reports@example.test']) {
          const message = reportOutcomeMessage(form, outcome, contact);
          expect({ form, key, contact, open: slotsOf(message) }).toEqual({ form, key, contact, open: [] });
          expect(message.length).toBeGreaterThan(0);
          expect(message.includes('reports@example.test')).toBe(contact === 'reports@example.test' && slotsOf(group.outcomes[key]).includes('contact'));
        }
        // An outcome whose message never named the address reads the same either way.
        if (!slotsOf(group.outcomes[key]).includes('contact')) expect(reportOutcomeMessage(form, outcome, null)).toBe(group.outcomes[key]);
      }
    }
    expect(reportOutcomeMessage('report', { ok: false, reason: 'no_backend' }, null)).toBe("This version of the app can't send reports.");
    expect(reportOutcomeMessage('report', { ok: false, reason: 'no_backend' }, 'reports@example.test')).toBe(
      "This version of the app can't send reports. You can write to us at reports@example.test instead."
    );
    expect(reportOutcomeMessage('diagnostics', { ok: false, reason: 'rejected' }, null)).toBe("That didn't go through.");
    expect(reportOutcomeMessage('diagnostics', { ok: false, reason: 'offline' }, null)).toBe("You're offline, so nothing was sent.");
  });

  it('aboutContactRow: no row while the address is null, the filled row once there is one', () => {
    expect(aboutContactRow(PUBLISHED.contactAddress)).toBeNull();
    expect(aboutContactRow(null)).toBeNull();
    expect(aboutContactRow(' ')).toBeNull();
    expect(aboutContactRow('reports@example.test')).toBe('Contact for reports: reports@example.test');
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
