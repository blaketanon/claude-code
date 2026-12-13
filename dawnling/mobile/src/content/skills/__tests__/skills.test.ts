// The twelve skill cards (spec 11.6): title, body (the normative draft, word for word, at most 90 words) and
// one button into the matching tool. The bodies are [DRAFT-CLIN] and belong to the safety lint set: the
// allow-listed lint (`lintSafetyText`, domain-safety) is run over them by the cross-module content lint (contracts/__integration__/content.lint.test.ts).
import fs from 'node:fs';
import path from 'node:path';

import { z } from 'zod';

import { COPY_SLOTS, fillSlots, slotsOf } from '@/contracts/copy';
import { ROUTES, SKILL_CARDS, SKILL_CARD_TARGETS } from '@/contracts/routes';
import type { SkillCardSlug } from '@/contracts/routes';
import { readingGrade } from '@/domain/companion';

import { milestoneCopy } from '../../milestones';
import { SKILL_CARD_CONTENT, SKILL_CARD_LIST, skillCardsForWeek } from '..';

const DIR = path.resolve(__dirname, '..');

/** The normative drafts of 11.6, as one string per card (paragraphs joined by a space). */
const BODIES: Record<SkillCardSlug, string> = {
  'urges-are-waves':
    "An urge tends to build, peak and pass, a bit like a wave. You don't have to fight it and you don't have to obey it. Notice where in your body you feel it, breathe slowly, and watch what it does. How long that takes varies from person to person.",
  'if-then-plans':
    "A plan made in a calm moment is easier to follow than a decision made in a hard one. Pick one tricky moment and finish this sentence: 'If ___ happens, then I will ___.' Keep it small and specific. Change it whenever it stops fitting.",
  'saying-no-without-a-speech':
    "You don't owe anyone an explanation. One short line, said once, is enough: 'Not tonight, thanks.' It can help to have something else in your hand and to know when you're leaving. Try saying your line out loud once before you need it.",
  'the-first-weeks':
    "In the first couple of weeks, sleep and mood can feel rougher before they feel easier. That's common, and it isn't a sign you're doing it wrong. You can talk to a doctor or another professional about low mood at any point — you don't need to wait — and especially if it lasts or gets heavier. Feeling shaky, sweaty, sick or very anxious after stopping is different. Get medical advice the same day, and tap Help for the emergency signs.",
  halt: 'Hungry, angry, lonely, tired: four states that can make an urge louder. When one turns up, work out which it is and look after that first. Eat something. Move. Message someone. Rest.',
  'planning-a-tricky-evening':
    "Before a hard evening, decide three things: what you'll have in your hand, who knows your plan, and how you'll leave. Write them down as tonight's plan. Afterwards, however it went, come and say. That's how the next plan gets better.",
  'talking-to-your-doctor':
    "Doctors and alcohol services talk about drinking every day. You can read straight from the script here. It's a fair question to ask what support or medicines might help you. If you drink most days, ask before you stop: stopping suddenly can be dangerous.",
  'whos-in-your-corner':
    "Change is easier with people. Think of one person who could know what you're doing. Mutual-help groups, in person or online, and alcohol services exist for exactly this, and plenty of people use them alongside an app. {pet} is company for the in-between moments, never a replacement for people.",
  'play-it-forward':
    "When the thought 'just tonight' shows up, run the film on. How does the rest of the evening go? How is tomorrow morning? And if you don't, what does tomorrow look like instead? You aren't arguing with the urge. You're looking further ahead.",
  'when-a-plan-slips':
    "A drinking day you didn't plan is information, not a verdict. Nothing you've built here is undone by it. When you're ready, look at what was going on — the time, the place, the feeling — and change one thing in your plan. If you've been drinking heavily for several days, talk to a doctor before you stop again.",
  'rest-counts':
    "Being worn out makes everything harder. Rest isn't giving up on the day; it's part of the work. What could wait until tomorrow? Quiet evenings, early nights and doing less all count here.",
  'looking-back-at-your-reasons':
    "Read the reasons you wrote when you started. Are they still true? Has a new one turned up? Reasons change. Edit them so they're in today's words.",
};

const BUTTONS: Record<SkillCardSlug, string[]> = {
  'urges-are-waves': ['Try it now'],
  'if-then-plans': ['Write one'],
  'saying-no-without-a-speech': ['Lines to borrow'],
  'the-first-weeks': ['Emergency signs'],
  halt: ['HALT check'],
  'planning-a-tricky-evening': ['Plan tonight'],
  'talking-to-your-doctor': ['What to say'],
  'whos-in-your-corner': ['People', 'Find support'],
  'play-it-forward': ['Try it'],
  'when-a-plan-slips': ['Update a plan'],
  'rest-counts': ['Three breaths'],
  'looking-back-at-your-reasons': ['My reasons'],
};

const SkillCardFileSchema = z.strictObject({
  slug: z.string().min(1),
  week: z.number().int().min(1).max(12),
  title: z.string().min(1),
  body: z.array(z.string().min(1)).min(1).max(2),
  buttons: z.array(z.string().min(1)).min(1).max(2),
  source: z.string().min(1).nullable(),
  clinicalSignOff: z.strictObject({ reviewer: z.string().min(1), date: z.string().min(1) }).nullable(),
});

const wordCount = (text: string): number => text.split(/\s+/).filter((word) => /[A-Za-z]/.test(word)).length;

describe('content.counts: skill cards (11.6)', () => {
  it('twelve files, one per slug of SKILL_CARDS, and nothing else', () => {
    const onDisk = fs.readdirSync(DIR).filter((name) => name.endsWith('.json')).sort();
    expect(onDisk).toEqual(SKILL_CARDS.map((card) => `${card.slug}.json`).sort());
    expect(SKILL_CARD_LIST).toHaveLength(12);
  });

  it.each(SKILL_CARDS.map((card) => card.slug))('%s.json has exactly the shape of a skill card', (slug) => {
    const raw: unknown = JSON.parse(fs.readFileSync(path.join(DIR, `${slug}.json`), 'utf8'));
    expect(SkillCardFileSchema.safeParse(raw).success).toBe(true);
  });

  it('slug, week and title are the contract\'s, in week order', () => {
    expect(SKILL_CARD_LIST.map((card) => ({ week: card.week, slug: card.slug, title: card.title }))).toEqual(SKILL_CARDS.map((card) => ({ ...card })));
    for (const card of SKILL_CARD_LIST) expect(SKILL_CARD_CONTENT[card.slug]).toBe(card);
  });
});

describe('skill-card bodies [DRAFT-CLIN]', () => {
  it.each(SKILL_CARDS.map((card) => card.slug))('%s: the body is the normative draft, word for word', (slug) => {
    expect(SKILL_CARD_CONTENT[slug].body.join(' ')).toBe(BODIES[slug]);
  });

  it('every body is at most 90 words', () => {
    for (const card of SKILL_CARD_LIST) expect({ slug: card.slug, within: wordCount(card.body.join(' ')) <= 90 }).toEqual({ slug: card.slug, within: true });
  });

  it('every body reads at or below 8th grade', () => {
    for (const card of SKILL_CARD_LIST) {
      const grade = readingGrade(card.body.join(' '));
      expect({ slug: card.slug, ok: grade !== null && grade < 9 }).toEqual({ slug: card.slug, ok: true });
    }
  });

  it('card 4 is the honest note of 11.2 followed by its extra sentences, and shows the note\'s source', () => {
    const card = SKILL_CARD_CONTENT['the-first-weeks'];
    expect(card.body).toEqual([
      milestoneCopy.honestNotes.firstWeeks.text,
      'Feeling shaky, sweaty, sick or very anxious after stopping is different. Get medical advice the same day, and tap Help for the emergency signs.',
    ]);
    expect(card.source).toBe(milestoneCopy.honestNotes.firstWeeks.source);
    for (const other of SKILL_CARD_LIST.filter((entry) => entry.slug !== 'the-first-weeks')) expect(other.source).toBeNull();
  });

  it('no card states a timed fact about the body or a duration for cravings', () => {
    for (const card of SKILL_CARD_LIST) {
      const body = card.body.join(' ');
      expect({ slug: card.slug, digits: /\d/.test(body) }).toEqual({ slug: card.slug, digits: false });
      expect(body).not.toMatch(/\b(?:minutes?|hours?)\b/i);
      expect(body).not.toMatch(/\b(?:liver|dopamine|skin|weight)\b/i);
    }
  });

  it('none discusses amounts, so the cards are unchanged for a user with noModerationTalk', () => {
    for (const card of SKILL_CARD_LIST) expect(card.body.join(' ')).not.toMatch(/\bcut(?:ting)? (?:down|back)\b|\blimits?\b|\bbudget\b|\bunits?\b|\bmoderat\w+/i);
  });

  it('no exclamation mark, never "should", and {pet} is the only slot', () => {
    for (const card of SKILL_CARD_LIST) {
      const all = [card.title, ...card.body, ...card.buttons.map((button) => button.label)].join(' ');
      expect(all).not.toMatch(/!|\bshould\b/i);
      expect((all.match(/\{[^{}]*\}/g) ?? []).every((slot) => slot === '{pet}')).toBe(true);
    }
  });

  it('a card is interface copy: {pet} is a slot of COPY_SLOTS and `fillSlots` puts the companion\'s name there', () => {
    expect(Object.keys(COPY_SLOTS)).toContain('pet');
    const withPet = SKILL_CARD_LIST.filter((card) => card.body.some((paragraph) => slotsOf(paragraph).length > 0));
    expect(withPet.map((card) => card.slug)).toEqual(['whos-in-your-corner']);
    const filled = withPet[0].body.map((paragraph) => fillSlots(paragraph, { name: 'Sola', pet: 'Sola' })).join(' ');
    expect(filled).toContain('Sola is company for the in-between moments, never a replacement for people.');
    expect(slotsOf(filled)).toEqual([]);
  });

  it('gate G1: every body is an unsigned draft until the Clinical Safety Owner signs it', () => {
    for (const card of SKILL_CARD_LIST) expect(card.clinicalSignOff).toBeNull();
  });
});

describe('skill-card buttons', () => {
  it.each(SKILL_CARDS.map((card) => card.slug))('%s: the labels of 11.6, one per target of SKILL_CARD_TARGETS', (slug) => {
    const { buttons } = SKILL_CARD_CONTENT[slug];
    expect(buttons.map((button) => button.label)).toEqual(BUTTONS[slug]);
    expect(buttons.map((button) => button.target)).toEqual(SKILL_CARD_TARGETS[slug] ?? [null]);
  });

  it('the targets are the routes of the 11.6 table', () => {
    expect(SKILL_CARD_CONTENT['urges-are-waves'].buttons[0].target).toBe(ROUTES.sosTool('ride_wave'));
    expect(SKILL_CARD_CONTENT['the-first-weeks'].buttons[0].target).toBe(ROUTES.helpSigns);
    expect(SKILL_CARD_CONTENT['whos-in-your-corner'].buttons.map((button) => button.target)).toEqual([ROUTES.kitPeople(), ROUTES.kitLearn('find-support')]);
    // "Three breaths" runs inside the card.
    expect(SKILL_CARD_CONTENT['rest-counts'].buttons).toEqual([{ label: 'Three breaths', target: null }]);
  });
});

describe('skillCardsForWeek (11.6 content calendar)', () => {
  it('weeks 1 to 12 deliver cards 1 to 12', () => {
    for (let week = 1; week <= 12; week += 1) {
      expect(skillCardsForWeek(week, { withdrawalRisk: false })).toEqual([{ card: SKILL_CARD_LIST[week - 1], revisit: false }]);
    }
  });

  it('from week 13 the cards repeat as revisit prompts', () => {
    expect(skillCardsForWeek(13, { withdrawalRisk: false })).toEqual([{ card: SKILL_CARD_LIST[0], revisit: true }]);
    expect(skillCardsForWeek(26, { withdrawalRisk: true })).toEqual([{ card: SKILL_CARD_LIST[1], revisit: true }]);
  });

  it('for a withdrawal-risk user card 7 is offered in week 1 as well as week 7', () => {
    const doctor = SKILL_CARD_CONTENT['talking-to-your-doctor'];
    expect(skillCardsForWeek(1, { withdrawalRisk: true })).toEqual([
      { card: SKILL_CARD_LIST[0], revisit: false },
      { card: doctor, revisit: false },
    ]);
    expect(skillCardsForWeek(7, { withdrawalRisk: true })).toEqual([{ card: doctor, revisit: false }]);
    expect(skillCardsForWeek(1, { withdrawalRisk: false }).map((entry) => entry.card.slug)).toEqual(['urges-are-waves']);
  });

  it('a week that is not a positive whole number has no card', () => {
    for (const week of [0, -3, 2.5, Number.NaN]) expect(skillCardsForWeek(week, { withdrawalRisk: true })).toEqual([]);
  });
});
