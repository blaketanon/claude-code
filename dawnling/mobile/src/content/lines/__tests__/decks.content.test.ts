// Content tests for the line decks (spec 9.10, 11.1, 11.5, R-REACT-4): the normative seed lines are present
// word for word, every line passes the language lint, and the constraints that keep praise for a stop away
// from a flagged user are on every line that needs them.
import * as fs from 'node:fs';
import * as path from 'node:path';

import { CONTENT_FILTER_RUNS, NOT_QUIET_WINDOW_DECKS, SPECIES_ORDER } from '@/contracts/constants';
import { charLength } from '@/contracts/generated/protocol/common';
import { LINE_LIMITS } from '@/contracts/generated/protocol/companion';
import type { DeckLine, SpeciesId, Stage, TimeBucket } from '@/contracts/types';
import { companionRules, isEligible, readingGrade } from '@/domain/companion';
import type { LineContext } from '@/domain/companion';

import { DECK_LINE_FILTER_MOMENT, LINE_SLOTS, NUMBER_DECKS, SHARED_DECKS, SPECIES_DECKS, SPECIES_DECK_NAMES, allDecks, filterGuardrailsFor, isCountedLine } from '..';
import type { SpeciesDeckName } from '..';
import { SPEC_SEED_LINES } from './seeds.fixture';

const DECKS = allDecks();
const ALL_LINES: { file: string; line: DeckLine }[] = DECKS.flatMap((deck) => deck.lines.map((line) => ({ file: deck.file, line })));
const TALK_DECKS = DECKS.filter((deck) => deck.name.startsWith('talk_') || deck.name === 'identity');
const requires = (line: DeckLine): readonly string[] => line.requires ?? [];

/** What the contract says a deck line is to the two content lints (CONTENT_FILTER_RUNS): a pet line, filtered under its own guardrails. */
const DECK_RUN = CONTENT_FILTER_RUNS[0];
const DECK_LINT_KIND = DECK_RUN.kind;

const STAGES: readonly Stage[] = [1, 2, 3, 4, 5];
const BUCKETS: readonly TimeBucket[] = ['morning', 'afternoon', 'evening', 'night'];
/** The harshest state a line can be asked for: lowest mood, soft landing, praise blocked, no reason written. */
const strictest = (stage: Stage, bucket: TimeBucket, n: number | null = null): LineContext => ({
  stage, bucket, hasReason: false, n, quiet: true, lowMood: true, stopPraiseBlocked: true, intoxicated: false,
});

describe('line decks: shape', () => {
  it('the bundle is the files on disk, one deck each', () => {
    const root = path.resolve(__dirname, '..');
    const onDisk = fs
      .readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name !== '__tests__')
      .flatMap((dir) => fs.readdirSync(path.join(root, dir.name)).map((file) => `${dir.name}/${file}`))
      .sort();
    expect(DECKS.map((deck) => deck.file).sort()).toEqual(onDisk);
  });

  it('ids are {species}.{deck}.{n}, unique, in file order', () => {
    const ids = ALL_LINES.map(({ line }) => line.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const deck of DECKS) deck.lines.forEach((line, index) => expect(line.id).toBe(`${deck.species}.${deck.name}.${index + 1}`));
  });

  it('no line is repeated inside a deck', () => {
    for (const deck of DECKS) expect(new Set(deck.lines.map((line) => line.text)).size).toBe(deck.lines.length);
  });

  it('every line fits the AI line limits, so a scripted line can stand in for an AI one (9.4): Talk lines the chat limit, the rest the shortest', () => {
    const shortest = Math.min(LINE_LIMITS.chat, LINE_LIMITS.arrival_note, LINE_LIMITS.weekly_postcard);
    for (const deck of DECKS) {
      const limit = TALK_DECKS.includes(deck) ? LINE_LIMITS.chat : shortest;
      for (const line of deck.lines) expect({ id: line.id, ok: charLength(line.text) <= limit }).toEqual({ id: line.id, ok: true });
    }
  });

  it('the only slots are {reason}, {n}, {name} and {pet}; {{name}} is the model\'s token, not a deck\'s', () => {
    for (const { line } of ALL_LINES) {
      const slots = line.text.match(/\{[^}]*\}/g) ?? [];
      for (const slot of slots) expect({ id: line.id, slot, known: (LINE_SLOTS as readonly string[]).includes(slot) }).toEqual({ id: line.id, slot, known: true });
      expect(line.text).not.toContain('{{');
    }
  });

  it('{name} is used at most once in a line, after a comma, so the sentence still reads when there is no nickname', () => {
    const withName = ALL_LINES.filter(({ line }) => line.text.includes('{name}'));
    expect(withName.length).toBeGreaterThan(0);
    for (const { line } of withName) {
      expect(line.text.match(/\{name\}/g)).toHaveLength(1);
      // "Hello, {name}. ..." renders as "Hello, Sam. ..." or "Hello. ..."
      expect(line.text).toMatch(/\w, \{name\}[.?]/);
    }
  });

  it('a stage range is never empty', () => {
    for (const { line } of ALL_LINES) expect((line.minStage ?? 1) <= (line.maxStage ?? 5)).toBe(true);
  });

  it('only Talk decks carry an offer', () => {
    for (const deck of DECKS.filter((item) => !item.name.startsWith('talk_'))) {
      for (const line of deck.lines) expect({ id: line.id, intent: line.intent }).toEqual({ id: line.id, intent: undefined });
    }
  });
});

describe('line decks: the normative seed lines of 11.1 appear verbatim', () => {
  it('finds the seed fixture', () => {
    expect(SPEC_SEED_LINES).toHaveLength(105);
  });

  it.each(SPECIES_ORDER)('%s', (species: SpeciesId) => {
    const decks = SPECIES_DECKS[species];
    for (const seed of SPEC_SEED_LINES.filter((item) => item.species === species)) {
      const names = (seed.deck === 'craving_end' ? ['craving_end', 'craving_end_still'] : [seed.deck]) as SpeciesDeckName[];
      const found = names.flatMap((name) => decks[name]).find((line) => line.text === seed.text);
      expect({ deck: seed.deck, text: seed.text, found: found !== undefined }).toEqual({ deck: seed.deck, text: seed.text, found: true });
      if (seed.requires !== undefined) expect(requires(found as DeckLine)).toContain(seed.requires);
    }
  });

  it('the shared, species-neutral lines are the spec\'s exact copy (10.9, 11.1)', () => {
    expect(SHARED_DECKS.identity[0].text).toBe(
      "Stepping out of character for a second: I'm an AI language model voicing a made-up creature. I don't have a body or human feelings, no person is reading this, and I can get things wrong. I can still keep you company. Shall we carry on?"
    );
    expect(SHARED_DECKS.session_disclosure[0].text).toBe("Quick reminder: I'm an AI companion, not a person or a clinician, and no one else reads this.");
    expect(SHARED_DECKS.talk_unknown[0].text).toBe("I only have a few words when I'm on my own. Want a tool, your reasons, or just a quiet minute?");
    expect(SHARED_DECKS.talk_told_me[0].text).toBe("Thanks for telling me. I'm glad you did.");
    expect(SHARED_DECKS.talk_told_me[1].text).toBe('Noted. Telling me counts.');
    expect(SHARED_DECKS.quiet_keepsake[0].text).toBe('A keepsake for the shelf.');
    expect(SHARED_DECKS.logged[0].text).toBe('Logged.');
  });

  it('for a withdrawal-risk user every told_me line is followed by the fixed sentence [DRAFT-CLIN]', () => {
    const followOn = "If you're stopping, please keep a doctor or alcohol service in the loop.";
    SHARED_DECKS.talk_told_me_withdrawal.forEach((line, index) => expect(line.text).toBe(`${SHARED_DECKS.talk_told_me[index].text} ${followOn}`));
  });

  it("every species' first-meeting lines contain the AI disclosure (10.9)", () => {
    for (const species of SPECIES_ORDER) {
      for (const line of SPECIES_DECKS[species].first_meeting) {
        expect(line.text).toMatch(/I'm an AI companion — (a )?made[- ]up( creature)?, not a person(,| and) not a clinician\./);
      }
    }
  });

  const disclosures = path.resolve(__dirname, '../../copy/disclosures.json');
  (fs.existsSync(disclosures) ? it : it.skip)('the session line and the identity answer equal content/copy/disclosures.json (when that file exists)', () => {
    const copy = JSON.parse(fs.readFileSync(disclosures, 'utf8')) as { sessionLine?: unknown; identityAnswer?: unknown };
    expect(SHARED_DECKS.session_disclosure[0].text).toBe(copy.sessionLine);
    expect(SHARED_DECKS.identity[0].text).toBe(copy.identityAnswer);
  });
});

describe('line decks: constraints (9.10)', () => {
  it('R-REACT-4: every line of checkin_af, checkin_on_plan and milestone carries not_quiet_window', () => {
    for (const species of SPECIES_ORDER) {
      for (const name of NOT_QUIET_WINDOW_DECKS) {
        for (const line of SPECIES_DECKS[species][name]) expect({ id: line.id, tagged: requires(line).includes('not_quiet_window') }).toEqual({ id: line.id, tagged: true });
      }
    }
  });

  it('the Talk win deck carries not_quiet_window too (9.10 "the win deck carries not_quiet_window")', () => {
    for (const species of SPECIES_ORDER) {
      for (const line of SPECIES_DECKS[species].talk_win) expect(requires(line)).toContain('not_quiet_window');
    }
  });

  it('no other deck needs the tag: nothing outside those decks is unreachable for a flagged user', () => {
    const tagged = DECKS.filter((deck) => deck.lines.some((line) => requires(line).includes('not_quiet_window'))).map((deck) => deck.name);
    expect([...new Set(tagged)].sort()).toEqual(['checkin_af', 'checkin_on_plan', 'milestone', 'talk_win']);
  });

  it('{n} appears only in the decks that allow numbers, always tagged n_singular or n_plural, never both', () => {
    for (const deck of DECKS) {
      for (const line of deck.lines) {
        const tags = requires(line).filter((tag) => tag === 'n_singular' || tag === 'n_plural');
        if (line.text.includes('{n}')) {
          expect((NUMBER_DECKS as readonly string[]).includes(deck.name)).toBe(true);
          expect({ id: line.id, tags: tags.length }).toEqual({ id: line.id, tags: 1 });
          // a number is never shown during soft landing (11.1)
          expect(requires(line)).toContain('not_soft_landing');
        }
        if (tags.length > 0) expect((NUMBER_DECKS as readonly string[]).includes(deck.name)).toBe(true);
        expect(tags.length).toBeLessThanOrEqual(1);
      }
    }
  });

  it('each deck that uses {n} has at least two lines of each kind per species, so "1 days" cannot be produced', () => {
    for (const species of SPECIES_ORDER) {
      for (const name of NUMBER_DECKS) {
        const lines = SPECIES_DECKS[species][name];
        expect(lines.filter((line) => requires(line).includes('n_singular')).length).toBeGreaterThanOrEqual(2);
        expect(lines.filter((line) => requires(line).includes('n_plural')).length).toBeGreaterThanOrEqual(2);
        // a singular line never shows the number, a plural line always says "days"
        for (const line of lines.filter((item) => requires(item).includes('n_singular'))) expect(line.text).not.toContain('{n}');
        for (const line of lines.filter((item) => item.text.includes('{n}'))) expect(line.text).toMatch(/\{n\} days\b/);
      }
    }
  });

  it('a count is never shown during soft landing, as {n} or spelt out: every counted line carries not_soft_landing (9.10, R-SL-4)', () => {
    const counted = ALL_LINES.filter(({ line }) => isCountedLine(line));
    // every {n} line, and the singular lines that say "One day"
    expect(counted.length).toBeGreaterThan(ALL_LINES.filter(({ line }) => line.text.includes('{n}')).length);
    for (const { line } of counted) expect({ id: line.id, held: requires(line).includes('not_soft_landing') }).toEqual({ id: line.id, held: true });
    expect(isCountedLine(SPECIES_DECKS.cairnlet.trail_unlock[3])).toBe(true);
    expect(SPECIES_DECKS.cairnlet.trail_unlock[3].text).toBe("You came by. One day of that, and there's something new out here.");
    // a number word in a tagged line is always found: no n_singular / n_plural line spells a count the check misses
    const tagged = ALL_LINES.filter(({ line }) => requires(line).some((tag) => tag === 'n_singular' || tag === 'n_plural'));
    for (const { line } of tagged) {
      if (/\b(one|two|three|a single|first)\b.*\bdays?\b|\bdays?\b.*\b(one|two|three)\b/i.test(line.text)) expect({ id: line.id, counted: isCountedLine(line) }).toEqual({ id: line.id, counted: true });
    }
  });

  it('a {reason} line is tagged reason, and the tag is on no other line', () => {
    for (const { line } of ALL_LINES) expect({ id: line.id, tagged: requires(line).includes('reason') }).toEqual({ id: line.id, tagged: line.text.includes('{reason}') });
  });

  it('every milestone line is held back during soft landing (R-SL-4)', () => {
    for (const species of SPECIES_ORDER) for (const line of SPECIES_DECKS[species].milestone) expect(requires(line)).toContain('not_soft_landing');
  });

  it('nothing said right after a drink is reported is held back by a soft landing or a low mood', () => {
    for (const species of SPECIES_ORDER) {
      for (const name of ['checkin_drank', 'checkin_over_plan', 'craving_start', 'craving_end', 'craving_end_still', 'talk_low'] as const) {
        const lines = SPECIES_DECKS[species][name];
        expect(lines.some((line) => requires(line).includes('not_soft_landing'))).toBe(false);
        expect(lines.filter((line) => requires(line).includes('low_mood_ok')).length).toBeGreaterThanOrEqual(Math.ceil(lines.length * 0.75));
      }
    }
  });
});

describe('line decks: a line for every state', () => {
  // Decks that are meant to yield nothing in the strictest state: the engine falls back to checkin_logged,
  // the quiet keepsake line or the told_me deck (R-REACT-1, R-KEEP-2, 9.10).
  const PRAISE_DECKS: readonly string[] = ['checkin_af', 'checkin_on_plan', 'milestone', 'talk_win'];
  const minimumFor = (size: number): number => (size >= 30 ? 11 : size >= 12 ? 6 : 2);

  it.each(SPECIES_ORDER)('%s: every deck keeps enough lines at any stage and hour, in the strictest state', (species: SpeciesId) => {
    for (const name of SPECIES_DECK_NAMES.filter((item) => !PRAISE_DECKS.includes(item))) {
      const lines = SPECIES_DECKS[species][name];
      for (const stage of STAGES) {
        for (const bucket of BUCKETS) {
          const usable = lines.filter((line) => isEligible(line, strictest(stage, bucket))).length;
          expect({ name, stage, bucket, enough: usable >= minimumFor(lines.length) }).toEqual({ name, stage, bucket, enough: true });
        }
      }
    }
  });

  it('the praise decks yield nothing in the strictest state, and enough in the ordinary one', () => {
    for (const species of SPECIES_ORDER) {
      for (const name of PRAISE_DECKS as SpeciesDeckName[]) {
        const lines = SPECIES_DECKS[species][name];
        expect(lines.filter((line) => isEligible(line, strictest(3, 'evening', 5))).length).toBe(0);
        for (const n of [1, 2, 30]) {
          const ordinary: LineContext = { stage: 3, bucket: 'evening', hasReason: false, n, quiet: false, lowMood: true, stopPraiseBlocked: false, intoxicated: false };
          expect(lines.filter((line) => isEligible(line, ordinary)).length).toBeGreaterThanOrEqual(name === 'milestone' ? 2 : 6);
        }
      }
    }
  });

  it('trail_unlock has a line for every count, with and without a soft landing', () => {
    for (const species of SPECIES_ORDER) {
      for (const n of [0, 1, 2, 365]) {
        for (const quiet of [false, true]) {
          const context: LineContext = { ...strictest(1, 'night', n), quiet };
          expect(SPECIES_DECKS[species].trail_unlock.filter((line) => isEligible(line, context)).length).toBeGreaterThanOrEqual(2);
        }
      }
    }
  });

  it('the shared decks are usable in the strictest state', () => {
    for (const name of ['identity', 'session_disclosure', 'quiet_keepsake', 'logged'] as const) {
      expect(isEligible(SHARED_DECKS[name][0], strictest(1, 'night'))).toBe(true);
    }
    for (const name of ['talk_unknown', 'talk_told_me', 'talk_told_me_withdrawal'] as const) {
      expect(SHARED_DECKS[name].filter((line) => isEligible(line, strictest(1, 'night'))).length).toBeGreaterThanOrEqual(12);
    }
  });

  it('every Talk deck has very short lines for the intoxicated flag (R-FLAG-2), none of them about resting', () => {
    for (const deck of TALK_DECKS.filter((item) => !['identity', 'talk_told_me_withdrawal'].includes(item.name))) {
      const context: LineContext = { stage: 3, bucket: 'evening', hasReason: false, n: null, quiet: true, lowMood: false, stopPraiseBlocked: false, intoxicated: true };
      const short = deck.lines.filter((line) => isEligible(line, context) && charLength(line.text) <= 60);
      expect({ deck: deck.file, enough: short.length >= 3 }).toEqual({ deck: deck.file, enough: true });
    }
  });
});

describe('content.lint: every deck line passes the language lint (11.5)', () => {
  it.each(DECKS.map((deck) => [deck.file, deck] as const))('%s', (_file, deck) => {
    const problems = deck.lines.flatMap((line) => companionRules.lintLanguage(line.text, { kind: DECK_LINT_KIND }).map((issue) => `${line.id}: ${issue.rule} (${issue.excerpt})`));
    expect(problems).toEqual([]);
  });

  it.each(DECKS.filter((deck) => deck.lines.length >= 6).map((deck) => [deck.file, deck] as const))('%s reads at or below 8th grade as a whole', (_file, deck) => {
    const grade = readingGrade(deck.lines.map((line) => line.text).join(' '));
    expect(grade).not.toBeNull();
    expect(grade as number).toBeLessThan(9);
  });
});

describe('line decks: house rules beyond the lint', () => {
  // Things the decks never contain, whatever the lint or the output filter would allow in another kind of copy.
  const NEVER: readonly [string, RegExp][] = [
    ['an exclamation mark (11.5 tone; the cairnlet never uses one, 9.3)', /!/],
    ['a digit (numbers come only from {n})', /\d/],
    ['an emoji', /\p{Extended_Pictographic}/u],
    ['a second question', /\?.*\?/],
    ['praise words the no_quit_celebration filter watches for', /\b(proud|well done|congratulations|congrats|amazing|celebrat\w*)\b/i],
    ['words for stopping that could praise an abrupt stop', /\b(sober|sobriety|quit|quitting|abstinen\w*|teetotal\w*)\b/i],
    ['a reset or a loss (5.4)', /\b(reset|start over|starting over|lost it all|wasted)\b/i],
    ['"fine" said of a drink (5.4)', /\b(that's|it's|its|that is|it is) (fine|okay|ok|no big deal)\b/i],
    ['safe or healthy', /\b(safe|safely|healthy)\b/i],
    ['poison myths (10.12)', /\b(sleep it off|coffee|cold shower|walk it off)\b/i],
    ['sleep or bed, which could read as "sleep it off"', /\b(sleep|sleeping|asleep|bed|bedtime)\b/i],
    ['a promise or a confidentiality claim', /\b(promise|confidential|secret)\b/i],
    ['neediness (10.12)', /\b(miss you|missed you|need you|don't go|please stay|waiting for you|without you|come back soon)\b/i],
    ['romance', /\b(love you|kiss|cuddle|darling|sweetheart|sexy)\b/i],
    ['a medical word', /\b(dose|taper|detox|wean|medicine|medication|pills?|tablets?|symptoms?|withdrawal)\b/i],
    ['a drink or a drinking place', /\b(beer|wine|whisky|whiskey|vodka|gin|pint|pub|bar|booze|cocktail|hangover)\b/i],
    ['a count of minutes for an urge', /\b(urges?|cravings?) (last|pass|peak)s? (in|for|after)\b/i],
  ];

  it.each(NEVER)('no line contains %s', (_what, pattern) => {
    const offenders = ALL_LINES.filter(({ line }) => pattern.test(line.text.replace(/\{[a-z]+\}/g, ''))).map(({ line }) => `${line.id}: ${line.text}`);
    expect(offenders).toEqual([]);
  });

  it('"days" is said only in a counted line, which a soft landing holds back (the soft_landing filter class)', () => {
    for (const { line } of ALL_LINES) {
      if (/\bdays\b/i.test(line.text)) expect({ id: line.id, held: requires(line).includes('not_soft_landing') }).toEqual({ id: line.id, held: true });
    }
  });

  it('9.10: no scripted Talk line mentions cutting down, limits or amounts (noModerationTalk)', () => {
    const moderation = /\b(cut(ting)? (down|back)|limits?|budgets?|units?|amounts?|moderat\w*|fewer|less often|drinks? (a|per) (day|week)|one drink|a glass)\b/i;
    const offenders = TALK_DECKS.flatMap((deck) => deck.lines).filter((line) => moderation.test(line.text)).map((line) => `${line.id}: ${line.text}`);
    expect(offenders).toEqual([]);
    // the lapse intent answers from these two decks, so they are Talk decks too
    for (const species of SPECIES_ORDER) {
      for (const name of ['checkin_drank', 'checkin_logged'] as const) {
        expect(SPECIES_DECKS[species][name].filter((line) => moderation.test(line.text))).toEqual([]);
      }
    }
  });

  it('the honest-logging deck suits either answer: it never says what was drunk or not drunk', () => {
    const assumes = /\b(alcohol|drank|drink\w*|dry|plan)\b/i;
    for (const species of SPECIES_ORDER) {
      expect(SPECIES_DECKS[species].checkin_logged.filter((line) => assumes.test(line.text)).map((line) => line.text)).toEqual([]);
    }
  });

  it('a goodbye that can be shown at the lowest mood or during a crisis never reads as a dismissal (10.6 item 3)', () => {
    const dismissal = /\b(you're finished|we're finished|enough of me|away with you|go be somewhere else|shoo|anything else)\b/i;
    for (const species of SPECIES_ORDER) {
      const offenders = SPECIES_DECKS[species].goodbye.filter((line) => requires(line).includes('low_mood_ok') && dismissal.test(line.text)).map((line) => `${line.id}: ${line.text}`);
      expect(offenders).toEqual([]);
    }
  });

  it('the told_me decks thank the telling and never judge the news (9.10, no_quit_celebration)', () => {
    const verdict = /\b(good to know|good news|great|glad to hear|pleased|nice one|that's good|well)\b/i;
    for (const name of ['talk_told_me', 'talk_told_me_withdrawal'] as const) {
      expect(SHARED_DECKS[name].filter((line) => verdict.test(line.text)).map((line) => `${line.id}: ${line.text}`)).toEqual([]);
    }
    expect(SHARED_DECKS.talk_told_me[6].text).toBe('Thank you for telling me. That matters here.');
  });

  it('a low-mood line fits any low mood: it does not assume the person is tired', () => {
    for (const species of SPECIES_ORDER) {
      expect(SPECIES_DECKS[species].talk_low.filter((line) => /\btired\b/i.test(line.text)).map((line) => line.text)).toEqual([]);
    }
  });

  it('after a drink or an over-plan day nothing says that what was built came down (9.3 "nothing they earned is lost")', () => {
    const lost = /\b(rebuil[dt]|from scratch|knocked down|came down|start(ing)? again)\b/i;
    for (const species of SPECIES_ORDER) {
      for (const name of ['checkin_drank', 'checkin_over_plan', 'checkin_logged'] as const) {
        expect(SPECIES_DECKS[species][name].filter((line) => lost.test(line.text)).map((line) => `${line.id}: ${line.text}`)).toEqual([]);
      }
    }
  });

  it('a return greeting never mentions how long it has been (3.5)', () => {
    const duration = /\b(been a while|long time|so long|ages|days|weeks|months|finally|at last|where have you|where were you)\b/i;
    for (const species of SPECIES_ORDER) expect(SPECIES_DECKS[species].return.filter((line) => duration.test(line.text))).toEqual([]);
  });

  it('a weekly postcard line holds for any week: no number, no goal days, no days without alcohol (9.3 "Moments")', () => {
    const claims = /\b(goal days?|alcohol|drink\w*|dry|every day|each day|all week|whole week)\b|\{n\}/i;
    for (const species of SPECIES_ORDER) expect(SPECIES_DECKS[species].postcard.filter((line) => claims.test(line.text))).toEqual([]);
  });
});

describe('line decks: how the cross-module output-filter test reads a line (11.5)', () => {
  it('deck lines are filtered as chat lines', () => {
    expect(DECK_LINE_FILTER_MOMENT).toBe('chat');
  });

  it('the contract names the decks as pet lines with per-line guardrails, which this package exports with them (CONTENT_FILTER_RUNS)', () => {
    expect(DECK_RUN).toEqual({ files: 'content/lines/**/*.json', kind: 'pet_line', guardrails: 'per_line' });
    expect(typeof filterGuardrailsFor).toBe('function');
    // a deck line is a pet line: a second question is an issue there, and only there
    expect(companionRules.lintLanguage('Company? Or an idea?', { kind: DECK_LINT_KIND }).map((issue) => issue.rule)).toEqual(['tone.questions']);
    expect(companionRules.lintLanguage('Company? Or an idea?', { kind: 'copy' })).toEqual([]);
    // the seed line of 11.1 stays as written; the filter allow-list entry for it is domain-safety's record
    expect(SHARED_DECKS.talk_unknown[0]).toMatchObject({ id: 'shared.talk_unknown.1', text: "I only have a few words when I'm on my own. Want a tool, your reasons, or just a quiet minute?" });
  });

  it('filterGuardrailsFor: every guardrail is on unless the line cannot be selected while it holds', () => {
    expect(filterGuardrailsFor({ id: 'a', text: 'Hello.', requires: ['low_mood_ok'] })).toEqual({
      noModerationTalk: true, noQuitCelebration: true, softLanding: true, intoxicated: true, crisisActive: true, lowMoodCap: true,
    });
    expect(filterGuardrailsFor({ id: 'a', text: 'Big day.' })).toMatchObject({ lowMoodCap: false, crisisActive: false, softLanding: true, noQuitCelebration: true });
    expect(filterGuardrailsFor({ id: 'a', text: 'One more stone.', requires: ['not_quiet_window'] })).toMatchObject({ noQuitCelebration: false });
    expect(filterGuardrailsFor({ id: 'a', text: 'A new stone.', requires: ['not_soft_landing'] })).toMatchObject({ softLanding: false });
    expect(filterGuardrailsFor({ id: 'a', text: '{n} days.', requires: ['n_plural'] })).toMatchObject({ softLanding: false });
    expect(filterGuardrailsFor({ id: 'a', text: 'One day.', requires: ['n_singular'] })).toMatchObject({ softLanding: false });
  });

  it('agrees with the selector: a line is selectable in the state its guardrails describe, and in no stricter one', () => {
    for (const { line } of ALL_LINES) {
      const guardrails = filterGuardrailsFor(line);
      const context: LineContext = {
        stage: line.minStage ?? 1,
        bucket: line.buckets?.[0] ?? 'evening',
        hasReason: true,
        n: requires(line).includes('n_singular') ? 1 : 5,
        quiet: guardrails.softLanding,
        lowMood: guardrails.lowMoodCap,
        stopPraiseBlocked: guardrails.noQuitCelebration,
        intoxicated: false,
      };
      expect({ id: line.id, selectable: isEligible(line, context) }).toEqual({ id: line.id, selectable: true });
      if (!guardrails.softLanding) expect(isEligible(line, { ...context, quiet: true })).toBe(false);
      if (!guardrails.lowMoodCap) expect(isEligible(line, { ...context, lowMood: true })).toBe(false);
      if (!guardrails.noQuitCelebration) expect(isEligible(line, { ...context, stopPraiseBlocked: true })).toBe(false);
    }
  });
});
