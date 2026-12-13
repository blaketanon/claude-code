// The twelve weekly skill cards (spec 11.6), one JSON file per slug of SKILL_CARDS. Every body is
// [DRAFT-CLIN], used exactly as the spec gives it, and belongs to the safety lint set (11.5): it is signed
// under gate G1 like a safety template (`clinicalSignOff`), and the output filter is not run on it.
//
//   import { SKILL_CARD_CONTENT, skillCardsForWeek } from '@/content/skills';
//
// A card is a title, a body of one or two paragraphs (at most 90 words) and one button into the matching
// tool (card 8 has two). The button targets are the contracts' SKILL_CARD_TARGETS; a null target means the
// exercise runs inside the card ("Three breaths"). The only slot is `{pet}`, the companion's name.
// Wording lives only in the JSON files. Pure: no react, react-native or expo import.
import { SKILL_CARDS, SKILL_CARD_TARGETS } from '@/contracts/routes';
import type { SkillCardSlug } from '@/contracts/routes';

import halt from './halt.json';
import ifThenPlans from './if-then-plans.json';
import lookingBackAtYourReasons from './looking-back-at-your-reasons.json';
import planningATrickyEvening from './planning-a-tricky-evening.json';
import playItForward from './play-it-forward.json';
import restCounts from './rest-counts.json';
import sayingNoWithoutASpeech from './saying-no-without-a-speech.json';
import talkingToYourDoctor from './talking-to-your-doctor.json';
import theFirstWeeks from './the-first-weeks.json';
import urgesAreWaves from './urges-are-waves.json';
import whenAPlanSlips from './when-a-plan-slips.json';
import whosInYourCorner from './whos-in-your-corner.json';

export interface SkillCardButton {
  label: string;
  /** A route from ROUTES, or null when the exercise runs inside the card. */
  target: string | null;
}

export interface SkillCard {
  slug: SkillCardSlug;
  /** 1..12: the week of the content calendar that first delivers the card. */
  week: number;
  title: string;
  /** Paragraphs, in order. */
  body: readonly string[];
  buttons: readonly SkillCardButton[];
  /** Shown under "Where this comes from" (card 4, the honest note of 11.2); null elsewhere. */
  source: string | null;
  /** Gate G1: null until the Clinical Safety Owner has signed the body. */
  clinicalSignOff: { reviewer: string; date: string } | null;
}

/** A card as its JSON file gives it. */
interface RawSkillCard {
  slug: string;
  week: number;
  title: string;
  body: string[];
  buttons: string[];
  source: string | null;
  clinicalSignOff: { reviewer: string; date: string } | null;
}

const RAW: Readonly<Record<SkillCardSlug, RawSkillCard>> = {
  'urges-are-waves': urgesAreWaves,
  'if-then-plans': ifThenPlans,
  'saying-no-without-a-speech': sayingNoWithoutASpeech,
  'the-first-weeks': theFirstWeeks,
  halt,
  'planning-a-tricky-evening': planningATrickyEvening,
  'talking-to-your-doctor': talkingToYourDoctor,
  'whos-in-your-corner': whosInYourCorner,
  'play-it-forward': playItForward,
  'when-a-plan-slips': whenAPlanSlips,
  'rest-counts': restCounts,
  'looking-back-at-your-reasons': lookingBackAtYourReasons,
};

function card(slug: SkillCardSlug, week: number, title: string): SkillCard {
  const raw = RAW[slug];
  if (raw.slug !== slug || raw.week !== week || raw.title !== title) {
    throw new TypeError(`skill card ${slug}: slug, week or title does not match SKILL_CARDS`);
  }
  const targets = SKILL_CARD_TARGETS[slug];
  // One label per target; a card whose exercise runs inside it has one label and no target.
  if (raw.buttons.length !== (targets === null ? 1 : targets.length)) {
    throw new TypeError(`skill card ${slug}: ${raw.buttons.length} button labels do not match SKILL_CARD_TARGETS`);
  }
  if (raw.body.length === 0 || raw.body.some((paragraph) => paragraph.trim() === '' || paragraph !== paragraph.trim())) {
    throw new TypeError(`skill card ${slug}: empty or untrimmed body`);
  }
  return {
    slug,
    week,
    title,
    body: raw.body,
    buttons: raw.buttons.map((label, index) => ({ label, target: targets === null ? null : targets[index] })),
    source: raw.source,
    clinicalSignOff: raw.clinicalSignOff,
  };
}

/** The twelve cards in week order. */
export const SKILL_CARD_LIST: readonly SkillCard[] = SKILL_CARDS.map((entry) => card(entry.slug, entry.week, entry.title));

export const SKILL_CARD_CONTENT: Readonly<Record<SkillCardSlug, SkillCard>> = Object.fromEntries(
  SKILL_CARD_LIST.map((entry) => [entry.slug, entry])
) as Record<SkillCardSlug, SkillCard>;

export interface WeeklySkillCard {
  card: SkillCard;
  /** True from week 13: the card comes back as a "revisit" prompt with the user's earlier answers (11.6). */
  revisit: boolean;
}

/** The week of "Talking to your doctor", which a withdrawal-risk user is also offered in week 1 (11.6). */
const DOCTOR_CARD: SkillCardSlug = 'talking-to-your-doctor';

/**
 * The card or cards of the `week`-th weekly reflection (1 = the first): cards 1-12 in weeks 1-12, then the
 * same twelve again as revisit prompts. For a withdrawal-risk user week 1 also carries card 7. An empty list
 * when `week` is not a positive whole number.
 */
export function skillCardsForWeek(week: number, options: { withdrawalRisk: boolean }): WeeklySkillCard[] {
  if (!Number.isInteger(week) || week < 1) return [];
  const revisit = week > SKILL_CARD_LIST.length;
  const cards: WeeklySkillCard[] = [{ card: SKILL_CARD_LIST[(week - 1) % SKILL_CARD_LIST.length], revisit }];
  if (week === 1 && options.withdrawalRisk) cards.push({ card: SKILL_CARD_CONTENT[DOCTOR_CARD], revisit: false });
  return cards;
}
