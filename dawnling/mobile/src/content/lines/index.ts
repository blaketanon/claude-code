// The scripted companion's line decks (spec 9.10 "Line selection", 11.1), typed and checked once at load.
//
//   content/lines/{species}/{deck}.json   one deck per scripted moment, plus one per Talk intent (`talk_*`)
//   content/lines/shared/{deck}.json      the species-neutral lines of 11.1
//
// A deck is a `DeckLine[]`; ids are `{species}.{deck}.{n}` (or `shared.{deck}.{n}`), n from 1 in file order,
// and never change once shipped (they are stored in `UiMemory.recentLineIds` and in chat turns).
// Wording lives only in the JSON files. This file holds no user-facing string.
import type { DeckConstraint, DeckLine, Guardrails, Moment, SpeciesId, Stage, TimeBucket, UiIntent } from '@/contracts/types';

import cairnletArrival from './cairnlet/arrival.json';
import cairnletCheckinAf from './cairnlet/checkin_af.json';
import cairnletCheckinDrank from './cairnlet/checkin_drank.json';
import cairnletCheckinLogged from './cairnlet/checkin_logged.json';
import cairnletCheckinOnPlan from './cairnlet/checkin_on_plan.json';
import cairnletCheckinOverPlan from './cairnlet/checkin_over_plan.json';
import cairnletCravingEnd from './cairnlet/craving_end.json';
import cairnletCravingEndStill from './cairnlet/craving_end_still.json';
import cairnletCravingStart from './cairnlet/craving_start.json';
import cairnletFirstMeeting from './cairnlet/first_meeting.json';
import cairnletGoodbye from './cairnlet/goodbye.json';
import cairnletMilestone from './cairnlet/milestone.json';
import cairnletPostcard from './cairnlet/postcard.json';
import cairnletReturn from './cairnlet/return.json';
import cairnletTalkCraving from './cairnlet/talk_craving.json';
import cairnletTalkGoodbye from './cairnlet/talk_goodbye.json';
import cairnletTalkGreeting from './cairnlet/talk_greeting.json';
import cairnletTalkLow from './cairnlet/talk_low.json';
import cairnletTalkRationalisation from './cairnlet/talk_rationalisation.json';
import cairnletTalkThanks from './cairnlet/talk_thanks.json';
import cairnletTalkWin from './cairnlet/talk_win.json';
import cairnletTrailUnlock from './cairnlet/trail_unlock.json';
import cairnletWindDown from './cairnlet/wind_down.json';
import duskloafArrival from './duskloaf/arrival.json';
import duskloafCheckinAf from './duskloaf/checkin_af.json';
import duskloafCheckinDrank from './duskloaf/checkin_drank.json';
import duskloafCheckinLogged from './duskloaf/checkin_logged.json';
import duskloafCheckinOnPlan from './duskloaf/checkin_on_plan.json';
import duskloafCheckinOverPlan from './duskloaf/checkin_over_plan.json';
import duskloafCravingEnd from './duskloaf/craving_end.json';
import duskloafCravingEndStill from './duskloaf/craving_end_still.json';
import duskloafCravingStart from './duskloaf/craving_start.json';
import duskloafFirstMeeting from './duskloaf/first_meeting.json';
import duskloafGoodbye from './duskloaf/goodbye.json';
import duskloafMilestone from './duskloaf/milestone.json';
import duskloafPostcard from './duskloaf/postcard.json';
import duskloafReturn from './duskloaf/return.json';
import duskloafTalkCraving from './duskloaf/talk_craving.json';
import duskloafTalkGoodbye from './duskloaf/talk_goodbye.json';
import duskloafTalkGreeting from './duskloaf/talk_greeting.json';
import duskloafTalkLow from './duskloaf/talk_low.json';
import duskloafTalkRationalisation from './duskloaf/talk_rationalisation.json';
import duskloafTalkThanks from './duskloaf/talk_thanks.json';
import duskloafTalkWin from './duskloaf/talk_win.json';
import duskloafTrailUnlock from './duskloaf/trail_unlock.json';
import duskloafWindDown from './duskloaf/wind_down.json';
import lullmereArrival from './lullmere/arrival.json';
import lullmereCheckinAf from './lullmere/checkin_af.json';
import lullmereCheckinDrank from './lullmere/checkin_drank.json';
import lullmereCheckinLogged from './lullmere/checkin_logged.json';
import lullmereCheckinOnPlan from './lullmere/checkin_on_plan.json';
import lullmereCheckinOverPlan from './lullmere/checkin_over_plan.json';
import lullmereCravingEnd from './lullmere/craving_end.json';
import lullmereCravingEndStill from './lullmere/craving_end_still.json';
import lullmereCravingStart from './lullmere/craving_start.json';
import lullmereFirstMeeting from './lullmere/first_meeting.json';
import lullmereGoodbye from './lullmere/goodbye.json';
import lullmereMilestone from './lullmere/milestone.json';
import lullmerePostcard from './lullmere/postcard.json';
import lullmereReturn from './lullmere/return.json';
import lullmereTalkCraving from './lullmere/talk_craving.json';
import lullmereTalkGoodbye from './lullmere/talk_goodbye.json';
import lullmereTalkGreeting from './lullmere/talk_greeting.json';
import lullmereTalkLow from './lullmere/talk_low.json';
import lullmereTalkRationalisation from './lullmere/talk_rationalisation.json';
import lullmereTalkThanks from './lullmere/talk_thanks.json';
import lullmereTalkWin from './lullmere/talk_win.json';
import lullmereTrailUnlock from './lullmere/trail_unlock.json';
import lullmereWindDown from './lullmere/wind_down.json';
import sharedIdentity from './shared/identity.json';
import sharedLogged from './shared/logged.json';
import sharedQuietKeepsake from './shared/quiet_keepsake.json';
import sharedSessionDisclosure from './shared/session_disclosure.json';
import sharedTalkToldMe from './shared/talk_told_me.json';
import sharedTalkToldMeWithdrawal from './shared/talk_told_me_withdrawal.json';
import sharedTalkUnknown from './shared/talk_unknown.json';

/**
 * The decks every species has: one per scripted moment of 9.10 that is spoken in the creature's voice, the
 * second `craving_end` deck for an urge that has not eased, and one per Talk intent that has a character deck.
 * (`session_disclosure` and the `identity`, `unknown` and `told_me` Talk decks are species-neutral: SHARED_DECKS.)
 */
export const SPECIES_DECK_NAMES = [
  'first_meeting', 'arrival', 'checkin_af', 'checkin_on_plan', 'checkin_drank', 'checkin_over_plan', 'checkin_logged', 'craving_start',
  'craving_end', 'craving_end_still', 'milestone', 'trail_unlock', 'return', 'goodbye', 'postcard', 'wind_down',
  'talk_rationalisation', 'talk_craving', 'talk_low', 'talk_win', 'talk_thanks', 'talk_goodbye', 'talk_greeting',
] as const;
export type SpeciesDeckName = (typeof SPECIES_DECK_NAMES)[number];

/** The species-neutral decks (11.1 "Shared, species-neutral lines"). */
export const SHARED_DECK_NAMES = [
  'identity', 'session_disclosure', 'quiet_keepsake', 'logged', 'talk_unknown', 'talk_told_me', 'talk_told_me_withdrawal',
] as const;
export type SharedDeckName = (typeof SHARED_DECK_NAMES)[number];

/** The slots a deck line may contain (9.10). `{n}` is allowed only in NUMBER_DECKS. */
export const LINE_SLOTS = ['{reason}', '{n}', '{name}', '{pet}'] as const;
/** The decks that allow `{n}` (9.10 "only in decks that allow numbers"). */
export const NUMBER_DECKS: readonly SpeciesDeckName[] = ['milestone', 'trail_unlock'];

/** A deck line as JSON gives it: the same fields as `DeckLine`, with strings and numbers not yet narrowed. */
interface RawDeckLine {
  id: string;
  text: string;
  minStage?: number;
  maxStage?: number;
  buckets?: string[];
  requires?: string[];
  intent?: string;
}

const STAGES: readonly Stage[] = [1, 2, 3, 4, 5];
const BUCKETS: readonly TimeBucket[] = ['morning', 'afternoon', 'evening', 'night'];
const CONSTRAINTS: readonly DeckConstraint[] = ['reason', 'not_soft_landing', 'low_mood_ok', 'not_quiet_window', 'n_singular', 'n_plural'];
const INTENTS: readonly UiIntent[] = [
  'none', 'offer_breathing', 'offer_sos', 'offer_reasons', 'offer_reach_out', 'offer_plan', 'offer_checkin', 'offer_safety_plan',
];

function narrow<T extends string | number>(allowed: readonly T[], value: string | number, where: string): T {
  const found = allowed.find((item) => item === value);
  if (found === undefined) throw new TypeError(`line deck ${where}: unexpected value ${JSON.stringify(value)}`);
  return found;
}

/** Narrows one JSON deck to `DeckLine[]`; a malformed deck is a build error, caught by the first test that loads it. */
function deck(prefix: string, raw: readonly RawDeckLine[]): readonly DeckLine[] {
  return raw.map((line, index) => {
    const id = `${prefix}.${index + 1}`;
    if (line.id !== id) throw new TypeError(`line deck ${prefix}: line ${index + 1} has id ${JSON.stringify(line.id)}, expected ${id}`);
    if (line.text.trim() === '' || line.text !== line.text.trim()) throw new TypeError(`line deck ${id}: empty or untrimmed text`);
    const out: DeckLine = { id, text: line.text };
    if (line.minStage !== undefined) out.minStage = narrow(STAGES, line.minStage, id);
    if (line.maxStage !== undefined) out.maxStage = narrow(STAGES, line.maxStage, id);
    if (line.buckets !== undefined) out.buckets = line.buckets.map((bucket) => narrow(BUCKETS, bucket, id));
    if (line.requires !== undefined) out.requires = line.requires.map((constraint) => narrow(CONSTRAINTS, constraint, id));
    if (line.intent !== undefined) out.intent = narrow(INTENTS, line.intent, id);
    return out;
  });
}

export const SPECIES_DECKS: Readonly<Record<SpeciesId, Readonly<Record<SpeciesDeckName, readonly DeckLine[]>>>> = {
  cairnlet: {
    first_meeting: deck('cairnlet.first_meeting', cairnletFirstMeeting),
    arrival: deck('cairnlet.arrival', cairnletArrival),
    checkin_af: deck('cairnlet.checkin_af', cairnletCheckinAf),
    checkin_on_plan: deck('cairnlet.checkin_on_plan', cairnletCheckinOnPlan),
    checkin_drank: deck('cairnlet.checkin_drank', cairnletCheckinDrank),
    checkin_over_plan: deck('cairnlet.checkin_over_plan', cairnletCheckinOverPlan),
    checkin_logged: deck('cairnlet.checkin_logged', cairnletCheckinLogged),
    craving_start: deck('cairnlet.craving_start', cairnletCravingStart),
    craving_end: deck('cairnlet.craving_end', cairnletCravingEnd),
    craving_end_still: deck('cairnlet.craving_end_still', cairnletCravingEndStill),
    milestone: deck('cairnlet.milestone', cairnletMilestone),
    trail_unlock: deck('cairnlet.trail_unlock', cairnletTrailUnlock),
    return: deck('cairnlet.return', cairnletReturn),
    goodbye: deck('cairnlet.goodbye', cairnletGoodbye),
    postcard: deck('cairnlet.postcard', cairnletPostcard),
    wind_down: deck('cairnlet.wind_down', cairnletWindDown),
    talk_rationalisation: deck('cairnlet.talk_rationalisation', cairnletTalkRationalisation),
    talk_craving: deck('cairnlet.talk_craving', cairnletTalkCraving),
    talk_low: deck('cairnlet.talk_low', cairnletTalkLow),
    talk_win: deck('cairnlet.talk_win', cairnletTalkWin),
    talk_thanks: deck('cairnlet.talk_thanks', cairnletTalkThanks),
    talk_goodbye: deck('cairnlet.talk_goodbye', cairnletTalkGoodbye),
    talk_greeting: deck('cairnlet.talk_greeting', cairnletTalkGreeting),
  },
  lullmere: {
    first_meeting: deck('lullmere.first_meeting', lullmereFirstMeeting),
    arrival: deck('lullmere.arrival', lullmereArrival),
    checkin_af: deck('lullmere.checkin_af', lullmereCheckinAf),
    checkin_on_plan: deck('lullmere.checkin_on_plan', lullmereCheckinOnPlan),
    checkin_drank: deck('lullmere.checkin_drank', lullmereCheckinDrank),
    checkin_over_plan: deck('lullmere.checkin_over_plan', lullmereCheckinOverPlan),
    checkin_logged: deck('lullmere.checkin_logged', lullmereCheckinLogged),
    craving_start: deck('lullmere.craving_start', lullmereCravingStart),
    craving_end: deck('lullmere.craving_end', lullmereCravingEnd),
    craving_end_still: deck('lullmere.craving_end_still', lullmereCravingEndStill),
    milestone: deck('lullmere.milestone', lullmereMilestone),
    trail_unlock: deck('lullmere.trail_unlock', lullmereTrailUnlock),
    return: deck('lullmere.return', lullmereReturn),
    goodbye: deck('lullmere.goodbye', lullmereGoodbye),
    postcard: deck('lullmere.postcard', lullmerePostcard),
    wind_down: deck('lullmere.wind_down', lullmereWindDown),
    talk_rationalisation: deck('lullmere.talk_rationalisation', lullmereTalkRationalisation),
    talk_craving: deck('lullmere.talk_craving', lullmereTalkCraving),
    talk_low: deck('lullmere.talk_low', lullmereTalkLow),
    talk_win: deck('lullmere.talk_win', lullmereTalkWin),
    talk_thanks: deck('lullmere.talk_thanks', lullmereTalkThanks),
    talk_goodbye: deck('lullmere.talk_goodbye', lullmereTalkGoodbye),
    talk_greeting: deck('lullmere.talk_greeting', lullmereTalkGreeting),
  },
  duskloaf: {
    first_meeting: deck('duskloaf.first_meeting', duskloafFirstMeeting),
    arrival: deck('duskloaf.arrival', duskloafArrival),
    checkin_af: deck('duskloaf.checkin_af', duskloafCheckinAf),
    checkin_on_plan: deck('duskloaf.checkin_on_plan', duskloafCheckinOnPlan),
    checkin_drank: deck('duskloaf.checkin_drank', duskloafCheckinDrank),
    checkin_over_plan: deck('duskloaf.checkin_over_plan', duskloafCheckinOverPlan),
    checkin_logged: deck('duskloaf.checkin_logged', duskloafCheckinLogged),
    craving_start: deck('duskloaf.craving_start', duskloafCravingStart),
    craving_end: deck('duskloaf.craving_end', duskloafCravingEnd),
    craving_end_still: deck('duskloaf.craving_end_still', duskloafCravingEndStill),
    milestone: deck('duskloaf.milestone', duskloafMilestone),
    trail_unlock: deck('duskloaf.trail_unlock', duskloafTrailUnlock),
    return: deck('duskloaf.return', duskloafReturn),
    goodbye: deck('duskloaf.goodbye', duskloafGoodbye),
    postcard: deck('duskloaf.postcard', duskloafPostcard),
    wind_down: deck('duskloaf.wind_down', duskloafWindDown),
    talk_rationalisation: deck('duskloaf.talk_rationalisation', duskloafTalkRationalisation),
    talk_craving: deck('duskloaf.talk_craving', duskloafTalkCraving),
    talk_low: deck('duskloaf.talk_low', duskloafTalkLow),
    talk_win: deck('duskloaf.talk_win', duskloafTalkWin),
    talk_thanks: deck('duskloaf.talk_thanks', duskloafTalkThanks),
    talk_goodbye: deck('duskloaf.talk_goodbye', duskloafTalkGoodbye),
    talk_greeting: deck('duskloaf.talk_greeting', duskloafTalkGreeting),
  },
};

export const SHARED_DECKS: Readonly<Record<SharedDeckName, readonly DeckLine[]>> = {
  identity: deck('shared.identity', sharedIdentity),
  session_disclosure: deck('shared.session_disclosure', sharedSessionDisclosure),
  quiet_keepsake: deck('shared.quiet_keepsake', sharedQuietKeepsake),
  logged: deck('shared.logged', sharedLogged),
  talk_unknown: deck('shared.talk_unknown', sharedTalkUnknown),
  talk_told_me: deck('shared.talk_told_me', sharedTalkToldMe),
  talk_told_me_withdrawal: deck('shared.talk_told_me_withdrawal', sharedTalkToldMeWithdrawal),
};

/** Every deck with the path of its file under mobile/src/content/lines/, for content tests and tools. */
export function allDecks(): { file: string; species: SpeciesId | 'shared'; name: SpeciesDeckName | SharedDeckName; lines: readonly DeckLine[] }[] {
  const species = (Object.keys(SPECIES_DECKS) as SpeciesId[]).flatMap((id) =>
    SPECIES_DECK_NAMES.map((name) => ({ file: `${id}/${name}.json`, species: id, name, lines: SPECIES_DECKS[id][name] }))
  );
  const shared = SHARED_DECK_NAMES.map((name) => ({ file: `shared/${name}.json`, species: 'shared' as const, name, lines: SHARED_DECKS[name] }));
  return [...species, ...shared];
}

// ---------------------------------------------------------------------------------------------------
// For the cross-module content lint (11.5; contracts/__integration__/content.lint.test.ts): how to run the output filter
// (domain-safety's `filterOutput`, every class) over a deck line.
// ---------------------------------------------------------------------------------------------------

/**
 * The moment a deck line is filtered as. Always 'chat': the `arrival_note` and `weekly_postcard` rules of the
 * filter (no "today", no day names, no numbers) are written for an AI line that is read hours later, and a
 * scripted `arrival` or `postcard` line is picked for the moment it is shown in.
 */
export const DECK_LINE_FILTER_MOMENT: Moment = 'chat';

/** Words for a count in an `n_singular` / `n_plural` line that spells the number out ("One day."). */
const COUNT_WORDS = /\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|first|second|third|once|twice|\d+)\b/i;

/** Does the line show or spell a count? Such a line is never selectable in a quiet state (soft landing, crisis, intoxicated, pause). */
export function isCountedLine(line: DeckLine): boolean {
  if (line.text.includes('{n}')) return true;
  const requires = line.requires ?? [];
  return (requires.includes('n_singular') || requires.includes('n_plural')) && COUNT_WORDS.test(line.text);
}

/**
 * The strictest guardrails under which the scripted engine can still select this line: every guardrail is
 * true unless the line's constraints keep it from being shown while that guardrail holds.
 *   - `not_quiet_window`: unselectable while `stopPraiseBlocked`, which `noQuitCelebration` implies -> false;
 *   - `not_soft_landing` or a counted line: unselectable during soft landing -> `softLanding` false;
 *   - no `low_mood_ok`: unselectable at the lowest mood and during a crisis -> `lowMoodCap` and `crisisActive` false.
 * `noModerationTalk` is always true (9.10: no scripted line mentions cutting down, limits or amounts) and
 * `intoxicated` is always true (no filter class depends on it). A line that fails `filterOutput` under these
 * guardrails with DECK_LINE_FILTER_MOMENT is a content defect.
 */
export function filterGuardrailsFor(line: DeckLine): Guardrails {
  const requires = line.requires ?? [];
  const lowMoodOk = requires.includes('low_mood_ok');
  return {
    noModerationTalk: true,
    noQuitCelebration: !requires.includes('not_quiet_window'),
    softLanding: !requires.includes('not_soft_landing') && !isCountedLine(line),
    intoxicated: true,
    crisisActive: lowMoodOk,
    lowMoodCap: lowMoodOk,
  };
}
