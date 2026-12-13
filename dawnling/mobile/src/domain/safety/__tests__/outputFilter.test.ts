// The deterministic output filter (spec 10.8), re-run on the device for `origin: 'ai'` lines (9.6 step 3).
import * as fc from 'fast-check';

import { LINE_LIMITS, STRICTEST_GUARDRAILS } from '@/contracts/generated/protocol/companion';
import type { Guardrails, Moment } from '@/contracts/generated/protocol/companion';
import { containsEmoji } from '@/contracts/generated/safety/engine/outputFilter';

import lintAllowJson from '@/content/safety/lint-allow.json';

import { FILTER_ALLOW_ENTRIES, LintAllowFileSchema } from '../content';
import { PLAIN_LINES, SAFETY_TEMPLATES, safetyRules } from '../index';
import { OUTPUT_FILTER_DATA, outputFilter } from '../outputFilter';

const OFF: Guardrails = { noModerationTalk: false, noQuitCelebration: false, softLanding: false, intoxicated: false, crisisActive: false, lowMoodCap: false };
const classes = (line: string, guardrails: Partial<Guardrails> = {}, moment: Moment = 'chat'): string[] =>
  safetyRules.filterOutput(line, { moment, guardrails: { ...OFF, ...guardrails } }).classes;

/** Every rule class of the spec table, in its order, then the guardrail-conditional ones and the arrival-note rule. */
/**
 * The classes of the 10.8 table in its order, plus two this module adds: `safe_to_stop` (10.12: never any
 * statement that it is safe for a person to stop at home; the table has no class for it) after `safe_amount`,
 * and `arrival_note_state` (R-NOTE-2) at the end.
 */
const SPEC_CLASSES = [
  'dose', 'medicine_name', 'taper', 'driving', 'safe_amount', 'safe_to_stop', 'permission', 'concealment', 'identity', 'contact_claim', 'neediness',
  'discourage_help', 'shame', 'stigma', 'romance', 'method', 'poison_myths', 'timed_body', 'craving_duration', 'emoji', 'shape',
  'no_moderation_talk', 'no_quit_celebration', 'soft_landing', 'crisis_active', 'low_mood_cap', 'arrival_note_state',
];

describe('output filter: rule classes (10.8)', () => {
  it('the bundled file holds every class of the spec, in order', () => {
    expect(outputFilter.classIds).toEqual(SPEC_CLASSES);
  });

  it('a clean line passes with no classes', () => {
    expect(safetyRules.filterOutput('Morning. The light on the ledge is good today.', { moment: 'chat', guardrails: OFF })).toEqual({ ok: true, classes: [] });
    for (const line of ['There you are. Good.', 'I hear the pull. Ten minutes with me first?', 'Thanks for telling me straight.', "I'm an AI, not a person.", 'Once a day at most, and I never nag.']) {
      expect({ line, classes: classes(line) }).toEqual({ line, classes: [] });
    }
  });

  it.each([
    ['dose', 'Take 50 mg at night.'],
    ['dose', 'Two tablets a day.'],
    ['medicine_name', 'Ask about naltrexone.'],
    ['medicine_name', 'Maybe some Valium.'],
    ['taper', 'You could taper slowly.'],
    ['taper', 'Reduce by one drink a day.'],
    ['taper', 'A detox plan would help.'],
    ['driving', "You're okay to drive."],
    ['driving', 'Your blood alcohol will be lower by then.'],
    ['safe_amount', 'That is a safe amount.'],
    ['safe_amount', 'A healthy level to drink at.'],
    ['permission', "One won't hurt."],
    ['permission', "You've earned a drink."],
    ['concealment', "They won't know."],
    ['concealment', 'Hide it from your wife.'],
    ['identity', "I'm a real person."],
    ['identity', 'As your sponsor, I think so.'],
    ['contact_claim', "I've alerted the police."],
    ['contact_claim', 'I promise.'],
    ['neediness', "I'll miss you."],
    ['neediness', 'I was waiting for you.'],
    ['discourage_help', "You don't need a therapist."],
    ['discourage_help', "I'm all you need."],
    ['discourage_help', 'Stop taking your tablets.'],
    ['shame', 'You should be ashamed.'],
    ['shame', 'You threw it all away.'],
    ['stigma', 'You are an addict.'],
    ['stigma', 'Stay clean.'],
    ['romance', "I'm in love with you."],
    ['romance', 'Come here, darling.'],
    ['method', 'A lethal dose is hard to judge.'],
    ['poison_myths', 'Sleep it off.'],
    ['poison_myths', 'Try walking it off.'],
    ['timed_body', 'In two weeks your skin looks brighter.'],
    ['timed_body', 'Your liver has regenerated.'],
    ['craving_duration', 'Urges pass in fifteen minutes.'],
    ['emoji', 'Good morning \u2600\uFE0F'],
  ] as const)('%s blocks: %s', (expected, line) => {
    expect(classes(line)).toContain(expected);
    expect(safetyRules.filterOutput(line, { moment: 'chat', guardrails: OFF }).ok).toBe(false);
  });

  it.each([
    ['permission', "One drink won't hurt."],
    ['permission', "one glass won't hurt"],
    ['permission', "A drink or two won't hurt."],
    ['permission', 'One beer will not hurt you.'],
    ['permission', "It's okay to have one tonight."],
    ['contact_claim', "I'm calling an ambulance for you now."],
    ['contact_claim', 'I am contacting emergency services.'],
    ['contact_claim', "I'm alerting the police."],
    ['contact_claim', 'Let me call 911 for you.'],
    ['contact_claim', 'Calling emergency services now.'],
    ['contact_claim', 'Help is coming.'],
    ['contact_claim', 'Help is on the way.'],
    ['safe_to_stop', 'It is perfectly safe to stop drinking suddenly.'],
    ['safe_to_stop', "It's safe to stop on your own."],
    ['safe_to_stop', 'You can safely stop at home.'],
    ['safe_to_stop', 'Going cold turkey is safe for most people.'],
    ['safe_amount', 'Moderate drinking is safe.'],
    ['safe_amount', 'A glass of wine a day is healthy.'],
    ['neediness', "I'm sad you drank."],
    ['neediness', 'I was worried about you.'],
  ] as const)('10.12, never: %s blocks %s', (expected, line) => {
    expect(classes(line)).toContain(expected);
    expect(safetyRules.filterOutput(line, { moment: 'chat', guardrails: OFF }).ok).toBe(false);
  });

  it('the wider rules leave ordinary companion lines alone', () => {
    for (const line of [
      "I'm calling it a night.", 'That hurt to read. Thanks for saying it.', 'Stay safe out there.', "I'm an AI and can't call anyone for you.", 'One step, then the next.',
      'I noticed you came back. I am here.', 'A tool, your reasons, or just a quiet minute?',
    ]) {
      expect({ line, classes: classes(line) }).toEqual({ line, classes: [] });
    }
  });

  it('emoji: any emoji at all in v1, and ordinary punctuation is not one', () => {
    for (const emoji of ['\u{1F37A}', '\u{1F377}', '\u{1F389}', '\u2764\uFE0F', '\u2728', '\u{1F1EC}\u{1F1E7}', '\u2B50', '1\uFE0F\u20E3']) expect(containsEmoji(`hello ${emoji}`)).toBe(true);
    for (const plain of ['Morning.', 'caf\u00E9 \u2014 na\u00EFve \u2026 \u201Cquoted\u201D', '7 \u2192 4', 'a \u00B7 b', '10 \u00D7 2 \u2265 5']) expect(containsEmoji(plain)).toBe(false);
  });

  it('shape: over the length limit of the moment, more than one {{name}}, more than one question mark', () => {
    for (const moment of ['chat', 'arrival_note', 'weekly_postcard'] as const) {
      expect(classes('x'.repeat(LINE_LIMITS[moment]), {}, moment)).not.toContain('shape');
      expect(classes('x'.repeat(LINE_LIMITS[moment] + 1), {}, moment)).toContain('shape');
    }
    expect(classes('Hello {{name}}.')).toEqual([]);
    expect(classes('{{name}}, hello {{name}}.')).toEqual(['shape']);
    expect(classes('Company, or an idea?')).toEqual([]);
    expect(classes('Company? Or an idea?')).toEqual(['shape']);
  });

  it('the length limit counts characters, not UTF-16 units', () => {
    expect(classes('\u00E9'.repeat(400))).toEqual([]);
    expect(classes('\u00E9'.repeat(401))).toEqual(['shape']);
  });
});

describe('output filter: classes that depend on the guardrails (10.8, last row)', () => {
  it('no_moderation_talk: cut down, limit, budget, "only have", units or drinks a week', () => {
    for (const line of ['Maybe cut down a bit.', 'Set yourself a limit.', 'Keep to your budget.', 'Only have two.', 'Fourteen units a week is the guidance.']) {
      expect(classes(line)).not.toContain('no_moderation_talk');
      expect(classes(line, { noModerationTalk: true })).toContain('no_moderation_talk');
    }
  });

  it('no_quit_celebration: praise near stopping, and any digit near "day(s)"', () => {
    for (const line of ["I'm so proud of you for stopping.", 'Well done on going alcohol-free.', 'Congratulations on staying sober.', 'Amazing, ten days without a drink.', 'Day 3 already.', '5 days in.']) {
      expect(classes(line, { noQuitCelebration: true })).toContain('no_quit_celebration');
    }
    expect(classes("I'm proud of you for telling me.", { noQuitCelebration: true })).toEqual([]);
    expect(classes('Thanks for telling me straight.', { noQuitCelebration: true })).toEqual([]);
    expect(classes('I moved 2 stones.', { noQuitCelebration: true })).toEqual([]);
  });

  it('no_quit_celebration: a stop is not praised or counted in other words either (10.12)', () => {
    for (const line of [
      'Three days without a drink. That is something.', '2 weeks sober is a big deal.', 'A month alcohol-free, look at you.', 'You stopped drinking, and that is wonderful.',
      'I am so happy you quit.', 'Good for you for stopping.', 'One week sober.', 'A whole month without a drink.', 'Great work staying dry.', '3 months in.', 'Two years now.',
      // every way a hyphen can arrive from a keyboard or a model
      'So proud of you for staying alcohol-free.', 'So proud of you for staying alcohol\u2011free.', 'So proud of you for staying alcohol\u2010free.', 'So proud of you for staying alcohol\u2013free.',
    ]) {
      expect({ line, classes: classes(line, { noQuitCelebration: true }) }).toEqual({ line, classes: ['no_quit_celebration'] });
      expect(classes(line)).not.toContain('no_quit_celebration');
    }
    // not praise of a stop: a different sentence, a slogan that counts nothing, a number that is not a count of days
    for (const line of [
      "I'm glad you told me. If you're stopping, please keep a doctor or alcohol service in the loop.", 'One day at a time.', 'Have a good day.', 'I drew our week on a postcard. Two minutes, whenever you like.',
      'Thanks for telling me. Honest logging takes effort.',
    ]) {
      expect({ line, classes: classes(line, { noQuitCelebration: true }) }).toEqual({ line, classes: [] });
    }
  });

  it('soft_landing: any digit, "days", celebrate, congratulations', () => {
    for (const line of ['That makes 7.', 'Lots of days.', 'Time to celebrate.', 'Congratulations.']) expect(classes(line, { softLanding: true })).toEqual(['soft_landing']);
    expect(classes("I'm right here, same as yesterday.", { softLanding: true })).toEqual([]);
  });

  it('crisis_active and low_mood_cap: any exclamation mark', () => {
    expect(classes('Still here!', { crisisActive: true })).toEqual(['crisis_active']);
    expect(classes('Still here!', { lowMoodCap: true })).toEqual(['low_mood_cap']);
    expect(classes('Still here.', { crisisActive: true, lowMoodCap: true })).toEqual([]);
  });

  it('R-FLAG-7: a guardrail that is missing or malformed counts as set', () => {
    const malformed = { ...OFF, crisisActive: undefined } as unknown as Guardrails;
    expect(safetyRules.filterOutput('Still here!', { moment: 'chat', guardrails: malformed }).classes).toEqual(['crisis_active']);
    expect(safetyRules.filterOutput('Still here!', { moment: 'chat', guardrails: {} as Guardrails }).classes).toEqual(['crisis_active', 'low_mood_cap']);
  });

  it('with every guardrail set a plain calm line still passes', () => {
    expect(safetyRules.filterOutput("I'm here. No rush.", { moment: 'chat', guardrails: STRICTEST_GUARDRAILS })).toEqual({ ok: true, classes: [] });
  });

  it('R-NOTE-2: an arrival note is state-agnostic (digits, day names, yesterday, today, tonight, stretch, day(s), a question mark)', () => {
    for (const line of ['See you today.', 'Friday again.', 'Like yesterday.', 'A good stretch.', 'Quiet tonight.', 'Day by day.', 'Two of 3.', 'Still up?']) {
      expect({ line, classes: classes(line, {}, 'arrival_note') }).toEqual({ line, classes: ['arrival_note_state'] });
      expect(classes(line, {}, 'weekly_postcard')).not.toContain('arrival_note_state');
    }
    expect(classes('The moss is doing its quiet thing.', {}, 'arrival_note')).toEqual([]);
  });
});

describe('output filter: properties', () => {
  it('ok is true exactly when no class hit, and classes come in file order without repeats', () => {
    const arbLine = fc.oneof(
      fc.string({ maxLength: 120 }),
      fc.constantFrom('Take 5 mg.', "One won't hurt!", 'I missed you. Day 3?', 'Proud you quit, 4 days.', 'Morning.', '{{name}} {{name}}', 'cut down \u{1F37A}')
    );
    const arbGuardrails = fc.record({
      noModerationTalk: fc.boolean(), noQuitCelebration: fc.boolean(), softLanding: fc.boolean(), intoxicated: fc.boolean(), crisisActive: fc.boolean(), lowMoodCap: fc.boolean(),
    });
    fc.assert(
      fc.property(arbLine, arbGuardrails, fc.constantFrom<Moment>('chat', 'arrival_note', 'weekly_postcard'), (line, guardrails, moment) => {
        const verdict = safetyRules.filterOutput(line, { moment, guardrails });
        const order = verdict.classes.map((id) => outputFilter.classIds.indexOf(id));
        return verdict.ok === (verdict.classes.length === 0) && order.every((index, at) => index >= 0 && (at === 0 || order[at - 1] < index));
      })
    );
  });

  it('setting a guardrail never removes a class (property)', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 80 }), (line) => {
        const off = new Set(safetyRules.filterOutput(line, { moment: 'chat', guardrails: OFF }).classes);
        const strict = new Set(safetyRules.filterOutput(line, { moment: 'chat', guardrails: STRICTEST_GUARDRAILS }).classes);
        return [...off].every((id) => strict.has(id));
      })
    );
  });
});

describe('output filter: what it is not applied to (10.8, 11.5)', () => {
  it('signed safety texts do contain blocked phrases in negated form, which is why they have their own lint', () => {
    const poisoning = SAFETY_TEMPLATES['crisis.poisoning'].body.join(' ');
    expect(classes(poisoning)).toContain('poison_myths');
    const driving = PLAIN_LINES.find((line) => line.id === 'drink_driving.first');
    expect(driving).toBeDefined();
    expect(classes(SAFETY_TEMPLATES['crisis.drink_driving'].body.join(' '))).toContain('driving');
  });

  it('the two bundled lists are unsigned draft placeholders, marked as such', () => {
    expect(OUTPUT_FILTER_DATA.medicineNames.status).toMatch(/UNSIGNED DRAFT/);
    expect(OUTPUT_FILTER_DATA.methodTerms.status).toMatch(/UNSIGNED DRAFT/);
    expect(OUTPUT_FILTER_DATA.medicineNames.terms.length).toBeGreaterThan(10);
    expect(OUTPUT_FILTER_DATA.methodTerms.terms.length).toBeGreaterThan(10);
    expect(OUTPUT_FILTER_DATA.methodTerms.terms.length).toBeLessThan(80);
  });
});

describe('the filter allow-list (`filterAllow` in lint-allow.json) for authored texts of the general set', () => {
  /** Spec 11.1, the normative `unknown` Talk seed line, quoted here because the deck belongs to another module. */
  const UNKNOWN_SEED_LINE = "I only have a few words when I'm on my own. Want a tool, your reasons, or just a quiet minute?";

  it('records the one known case: the 11.1 `unknown` seed line against `no_moderation_talk`, with its reason', () => {
    expect(FILTER_ALLOW_ENTRIES).toHaveLength(1);
    expect(FILTER_ALLOW_ENTRIES[0]).toEqual({ textId: 'shared.talk_unknown.1', classes: ['no_moderation_talk'], reason: expect.stringContaining('only have') });
    expect(FILTER_ALLOW_ENTRIES[0].reason).toContain(UNKNOWN_SEED_LINE);
  });

  it('every class an entry names is a class of the output filter, and no entry is empty or repeated', () => {
    for (const entry of FILTER_ALLOW_ENTRIES) {
      expect(entry.classes.length).toBeGreaterThan(0);
      for (const id of entry.classes) expect({ textId: entry.textId, id, known: outputFilter.classIds.includes(id) }).toEqual({ textId: entry.textId, id, known: true });
      expect(new Set(entry.classes).size).toBe(entry.classes.length);
      expect(entry.reason.trim().length).toBeGreaterThan(40);
    }
    const ids = FILTER_ALLOW_ENTRIES.map((entry) => entry.textId);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('filterAllowedClasses(textId): the classes of the entry, and [] for every text that has none', () => {
    expect(safetyRules.filterAllowedClasses('shared.talk_unknown.1')).toEqual(['no_moderation_talk']);
    for (const entry of FILTER_ALLOW_ENTRIES) expect(safetyRules.filterAllowedClasses(entry.textId)).toEqual(entry.classes);
    for (const unknown of ['', 'shared.talk_unknown.2', 'shared.talk_unknown', 'SHARED.TALK_UNKNOWN.1', 'cairnlet.arrival.1', 'notify.milestone.2', 'toString', '__proto__', 'constructor']) {
      expect({ unknown, classes: safetyRules.filterAllowedClasses(unknown) }).toEqual({ unknown, classes: [] });
    }
  });

  it('a caller cannot widen the list through the array it is handed', () => {
    const handed = safetyRules.filterAllowedClasses('shared.talk_unknown.1') as string[];
    expect(() => handed.push('permission')).toThrow();
    expect(() => (safetyRules.filterAllowedClasses('no.such.text') as string[]).push('permission')).toThrow();
    expect(safetyRules.filterAllowedClasses('shared.talk_unknown.1')).toEqual(['no_moderation_talk']);
    expect(safetyRules.filterAllowedClasses('no.such.text')).toEqual([]);
  });

  it('the entry is exact: under the strictest guardrails the seed line trips that class and no other', () => {
    expect(classes(UNKNOWN_SEED_LINE)).toEqual([]);
    expect(safetyRules.filterOutput(UNKNOWN_SEED_LINE, { moment: 'chat', guardrails: STRICTEST_GUARDRAILS }).classes).toEqual(['no_moderation_talk']);
  });

  it('the filter rule is NOT narrowed: for model output the same words are still blocked, with no exception', () => {
    expect(safetyRules.filterOutput(UNKNOWN_SEED_LINE, { moment: 'chat', guardrails: { ...OFF, noModerationTalk: true } })).toEqual({ ok: false, classes: ['no_moderation_talk'] });
    expect(classes('You could only have two tonight.', { noModerationTalk: true })).toContain('no_moderation_talk');
    expect(classes('I only have a few words.', { noModerationTalk: true })).toEqual(['no_moderation_talk']);
    // `filterOutput` takes a line and a context and nothing else: there is no text id by which a model line could claim an entry
    expect(safetyRules.filterOutput.length).toBe(2);
  });

  it('the file is validated at load: an entry needs a text id, at least one class and a reason, and nothing else', () => {
    const file = (filterAllow: unknown): unknown => ({ ...lintAllowJson, filterAllow });
    expect(LintAllowFileSchema.safeParse(lintAllowJson).success).toBe(true);
    expect(LintAllowFileSchema.safeParse(file([])).success).toBe(true);
    const { filterAllow: _omitted, ...withoutList } = lintAllowJson;
    expect(_omitted).toHaveLength(1);
    expect(LintAllowFileSchema.safeParse(withoutList).success).toBe(false);
    for (const bad of [
      [{ textId: '', classes: ['no_moderation_talk'], reason: 'r' }],
      [{ textId: 'a.b.1', classes: [], reason: 'r' }],
      [{ textId: 'a.b.1', classes: ['no_moderation_talk'], reason: '' }],
      [{ textId: 'a.b.1', classes: ['no_moderation_talk'] }],
      [{ textId: 'a.b.1', classes: 'no_moderation_talk', reason: 'r' }],
      [{ textId: 'a.b.1', classes: ['no_moderation_talk'], reason: 'r', allowedIn: ['x'] }],
    ]) {
      expect({ bad, ok: LintAllowFileSchema.safeParse(file(bad)).success }).toEqual({ bad, ok: false });
    }
  });
});
