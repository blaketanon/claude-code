// The interface copy (spec 3, 5, 6, 10.9): every label, heading, button, helper text, empty state and message
// outside the line decks, the safety templates and the notification deck. One JSON file per feature directory
// (`COPY_FILES` in @/contracts/copy says which file covers which passages); the wording lives only in the
// JSON, and this file holds no user-facing string.
//
//   import copy from '@/content/copy/lapse.json';          // a feature reads its own file
//   import { fillSlots, countForm } from '@/content/copy';  // and fills the slots
//   import { stillYoursRows, stretchCaption } from '@/content/copy';   // where a rule decides what is shown
//
// HOW THE FILES ARE KEYED
//   - Grouped by screen or step, then one key per string. Chips and answers are keyed by the value the
//     contracts give them (a `TriggerTag`, a `MoodReport`, a `GoalMode`, an `OfferId`, a `HomeCardKind`, a
//     `PromptId`, a result `reason`, a TEST_IDS suffix such as 'not-quite'), so `copy.x[value]` is the label.
//   - A string that depends on a count is an object with `one` and `other` (and `zero` where a bare zero must
//     not be shown): pick the key with `countForm(n, forms)`, then fill `{n}`. A count string that stays a
//     plain string is one whose wording does not change with the number ("Check-ins: {n}"). No `zero` form
//     does not always mean a 0 may be shown: the lapse lists leave the row out instead (see below).
//   - A script or an ordered list is an array of strings, in the order it is shown.
//   - Every value is a string, an array of strings or a nested object: the `CopyFile` shape. No number, no
//     boolean, no null.
//
// SLOTS
//   Slots are written `{slot}` and are listed in COPY_SLOTS with what fills them. Fill them with `fillSlots`.
//   In these files `{name}` and `{pet}` BOTH mean the companion's name (the spec's interface copy writes
//   "How {name} grows"; its coping scripts write "In with {pet}"). The user's nickname never appears here.
//   That differs from the line decks, where `{name}` is the nickname, so a copy string is filled with
//   `fillSlots` and is NOT passed to `renderLine`, which would put the nickname in `{name}` and drop every
//   slot it does not know.
//
// WHAT EACH FILE HOLDS (top-level groups; one group per screen, step or card)
//   onboarding   welcome, ageRegion, under18, about, pattern (S1, S2 chrome), safetyResult (first-win card),
//                goal, stoppingChoice, goalDetail.break / .cutBack, lastDrink, tonight (the offer after
//                "Today"), bodyCheck, choose, hatch, meet, firstCheckIn, notifyPrimer, restore, ageRecheck
//   home         hero, secondary (by row of 5.1), pet, growthRing, cards[HomeCardKind | 'held_ceremony'],
//                prompts[PromptId] (the deferred prompts and the two-question check of 13.7), pinnedSigns,
//                readyForUsual, updateBanner, paused, clock, integrityNotice
//   checkin      day (tap 1 and the R-T3 rows), amount (the stepper modes), mood, craving, note, reaction,
//                sosOffer, tellSomeone, smallThings, readReason, threeBreaths, planFollowUp, bodyCheck, done
//   ceremony     stretch, quiet (R-KEEP-2), held (R-CER-2), trail, mark, wayBack
//   haven        display, wardrobe, unlocks, bond, howGrows, trail, yearRing, found
//   lapse        thanks, stillYours, cutBack (the lower key; both lists are built by `stillYoursRows` /
//                `cutBackStillYoursRows`), debrief, kindThing, companionOffer, close, tonight
//   sos          entry, pacer, chrome, tools, one group per tool (rideWave, delay, reasons, reachPerson,
//                playForward, halt, leaveSituation), reRate, close
//   help         rows, region, topics.names[HelpTopic], signs, showSomeone, linkOut
//   kit          sections[KIT_SECTIONS], reasons, plans (and plans.tonight), people, safetyPlan.fields[keyof
//                SafetyPlan], learn.topics[KitLearnTopic]
//   journey      counters, last30Strip, trailMap, calendar (dayDetail, correct, dateUnsure), marks, start
//   reflection   postcard, summary, prompts, goalReview, offer, dueItems, reward, contentDrop
//   shelf        sections, tally, captions[KeepsakeKind] (and captions.stretch_quiet, see below), caption, words,
//                hide, win, postcard, anniversary
//   returning    welcomeBack, catchUp, startFresh, breakComplete
//   talk         input, chips, offers[UiIntent], crisis, scriptedNote, aiConsent (what the consent screen needs
//                beyond disclosures.json: the phrases set in bold, the 13.5 footnote)
//   memory       reasons, facts (categories[FactCategory]), pending, chat, deleteAll
//   settings     you.rows[YouRowId], then one group per screen: goal, safetyCheck, companion, notifications,
//                privacy (pause, export, erase, whatLeaves, diagnostics), ai (unavailable[AiUnavailableReason]),
//                lock, lockScreen (/lock), recovery (/recovery), appearance, backup, about, region
//   shell        tabs, notFound
//   The safety check, the three choices, the result cards, the Getting-ready card, the cut-back guidance and
//   the offer labels are domain-safety's, in content/safety/copy/ (see COPY_FILES).
//
// THREE PLACES WHERE THE NUMBER OR THE REGION DECIDES WHAT IS SHOWN
//   - lapse.stillYours.items and lapse.cutBack.items ("What's still yours", 5.3 step 3: "no zero"). A row
//     whose number is 0 is LEFT OUT: a count that has not started is not something the user still has, and a
//     drink reported in the first days would otherwise print "Longest stretch: 0 days". Build the list with
//     `stillYoursRows` / `cutBackStillYoursRows`, which do that; do not fill `marks`, `longest`, `allTogether`
//     or `onPlan` by hand.
//   - shelf.captions.stretch counts days in a row. For a user with `withdrawalRisk` a stretch keepsake shows
//     shelf.captions.stretch_quiet instead ("A keepsake for the shelf.", R-KEEP-2): their alcohol-free counts
//     appear only in Journey (5.1) and a keepsake never counts their stop (10.12). The `Keepsake` type has no
//     quiet marker, so the rule follows the flag as it stands today: `stretchCaption(days, withdrawalRisk)`.
//     In the same way a quiet ceremony shows ceremony.quiet.line and nothing else, never ceremony.stretch.days.
//   - kit.safetyPlan.helpAbove sits over the rows the screen resolves through the safety kit (10.11): the
//     crisis line or [Find a helpline], the emergency number or "Dial your local emergency number". No copy
//     string promises one of them, because a region may have neither (ZZ).
//
// TWO FILES ARE TYPED BY THE CONTRACTS
//   ui.json            `UiKitCopy`: the strings of the ui-kit components; the shell passes it in as `ports.copy`.
//   disclosures.json   `DisclosuresCopy`: spec 10.9, exact copy; it is in the safety lint set (11.5).
// Pure: no react, react-native or expo import.
import type { CopyFile, CopyValue, DisclosuresCopy, UiKitCopy } from '@/contracts/copy';

import ceremony from './ceremony.json';
import checkin from './checkin.json';
import disclosures from './disclosures.json';
import haven from './haven.json';
import help from './help.json';
import home from './home.json';
import journey from './journey.json';
import kit from './kit.json';
import lapse from './lapse.json';
import memory from './memory.json';
import onboarding from './onboarding.json';
import reflection from './reflection.json';
import returning from './returning.json';
import settings from './settings.json';
import shelf from './shelf.json';
import shell from './shell.json';
import sos from './sos.json';
import talk from './talk.json';
import ui from './ui.json';

/** mobile/src/content/copy/ui.json as the contract types it: `ports.copy`. */
export const uiCopy: UiKitCopy = ui;
/** mobile/src/content/copy/disclosures.json as the contract types it (spec 10.9). */
export const disclosuresCopy: DisclosuresCopy = disclosures;

/**
 * The general copy files by name: one per feature directory (COPY_FILES), plus `shell` for the strings the
 * shell owns (tab bar, not-found screen), which no entry of COPY_FILES covers. `ui` is the ui-kit's.
 */
export const FEATURE_COPY = {
  ceremony,
  checkin,
  haven,
  help,
  home,
  journey,
  kit,
  lapse,
  memory,
  onboarding,
  reflection,
  returning,
  settings,
  shelf,
  shell,
  sos,
  talk,
} satisfies Record<string, CopyFile>;
export type FeatureCopyName = keyof typeof FEATURE_COPY;

/** Every copy file with its path under mobile/src/ and the lint set it belongs to (CONTENT_LINT_FILE_SETS). */
export function allCopyFiles(): { file: string; set: 'general' | 'safety'; content: CopyFile }[] {
  const general = (Object.keys(FEATURE_COPY) as FeatureCopyName[]).map((name) => ({
    file: `content/copy/${name}.json`,
    set: 'general' as const,
    content: FEATURE_COPY[name] as CopyFile,
  }));
  return [
    ...general,
    { file: 'content/copy/ui.json', set: 'general', content: ui as CopyFile },
    { file: 'content/copy/disclosures.json', set: 'safety', content: disclosures as CopyFile },
  ];
}

/** One string of a copy file, with the dotted path of its key (`cards.plan_follow_up.question`, `rules[2]`). */
export interface CopyText {
  path: string;
  text: string;
}

/** Every string of a copy file, in file order: what the content lints read. */
export function copyTexts(node: CopyValue | CopyFile, path = ''): CopyText[] {
  if (typeof node === 'string') return [{ path, text: node }];
  if (Array.isArray(node)) return (node as readonly string[]).map((text, index) => ({ path: `${path}[${index}]`, text }));
  const file = node as CopyFile;
  return Object.keys(file).flatMap((key) => copyTexts(file[key], path === '' ? key : `${path}.${key}`));
}

/**
 * Every slot the copy files (and the skill cards, milestone copy and notification deck) use, with what fills
 * it. A slot that is not listed here is a mistake: `copy.slots.test.ts` fails on it.
 */
export const COPY_SLOTS = {
  // ---- the companion and the app ----
  name: "the companion's name (Pet.name)",
  pet: "the companion's name (Pet.name), as the coping scripts of 11.3 and skill card 8 write it",
  species: "the species name (SPECIES[id].name)",
  'old name': "the previous companion's name (4.11)",
  mood: 'the mood word (PET_MOOD_WORDS)',
  stage: 'the stage name (STAGE_NAMES)',
  theme: 'the Haven theme (SPECIES[id].havenTheme)',
  structure: 'a Trail structure name (TRAIL_STRUCTURES)',
  title: 'a keepsake title',
  app: 'APP_NAME',
  version: 'the app version',
  contact: 'the published contact address for reports (10.13)',
  // ---- numbers the spec names ----
  n: 'a count; the string says of what',
  k: 'days in this stretch, or alcohol-free days out of a total',
  p: 'days still to confirm',
  d: 'dry days this week',
  m: 'marks filled, of 9',
  minutes: 'whole minutes left on a timer',
  h: 'hours since the last drink (R-STR-5)',
  x: 'longest stretch in days (5.3)',
  y: 'all-together alcohol-free days (5.3)',
  known: 'known days in the last 30',
  length: 'the length of the break in days',
  used: "this week's logged amount, in local units",
  budget: 'the weekly budget, in local units',
  units: "the unit word in the right number (the file's `units` group)",
  roots: 'a Roots number',
  next: 'the Roots threshold of the next stage',
  derived: 'the log-derived value of a kept counter (R-STR-10)',
  total: 'how many steps, cards or reasons there are',
  max: 'a character or item limit',
  min: 'the shortest passphrase allowed',
  seconds: 'seconds left on a timer, or until the PIN can be tried again (R-LOCK-1)',
  hour: 'the rollover hour, 0 to 23',
  before: 'the first 0-10 rating',
  after: 'the second 0-10 rating',
  af: 'alcohol-free days in the last 30',
  drank: 'drinking days in the last 30',
  unknown: 'days with no report in the last 30',
  goalDays: "the week's goal days",
  checkIns: "the week's check-ins",
  waves: "the week's completed tools",
  days: 'days Anthropic may keep messages (RemoteConfig.anthropicRetention.days)',
  // ---- dates, places and files ----
  date: 'a date, formatted for the locale',
  day: "'today' or 'yesterday' (checkin.day.dayWords)",
  month: 'a month name (journey.calendar.months)',
  year: 'a year: of a guidance source, or of a calendar month',
  country: 'a country name (COUNTRIES)',
  region: 'the declared country or state',
  file: 'a file name',
  source: 'the name of a guidance source (pathway.json)',
  // ---- the user's own words ----
  plan: "the user's tonight plan, verbatim",
  if: "the 'if' half of an if-then plan",
  then: "the 'then' half of an if-then plan",
  'user words': "the user's own words on a keepsake",
  goal: "the goal mode's name",
  status: "a day's status word",
  // ---- typed by the contracts ----
  target: 'UiKitCopy.actions.call / text: ResolvedResource.text',
  'retention sentence': 'DisclosuresCopy.aiConsent.retention[mode]',
} as const;
export type CopySlot = keyof typeof COPY_SLOTS;

const SLOT = /\{([^{}]+)\}/g;

/** The slot names a string uses, in order of first appearance. */
export function slotsOf(text: string): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(SLOT)) {
    if (!found.includes(match[1])) found.push(match[1]);
  }
  return found;
}

/**
 * Fills the slots that `values` has; any other slot is left as written (so a caller can fill in two steps).
 * One pass: a filled value is never scanned again, so braces in a user's own words are shown as typed.
 */
export function fillSlots(text: string, values: Readonly<Partial<Record<CopySlot, string | number>>>): string {
  const given: Readonly<Record<string, string | number | undefined>> = values;
  return text.replace(SLOT, (whole, slot: string) => {
    const value = Object.prototype.hasOwnProperty.call(given, slot) ? given[slot] : undefined;
    return value === undefined ? whole : String(value);
  });
}

/** A string that depends on a count. `other` is always there. */
export interface CountForms {
  zero?: string;
  one?: string;
  other: string;
}

/** The form for `n`: `zero` for 0 and `one` for 1 where the copy has them, otherwise `other`. Slots are not filled. */
export function countForm(n: number, forms: CountForms): string {
  if (n === 0 && forms.zero !== undefined) return forms.zero;
  if (n === 1 && forms.one !== undefined) return forms.one;
  return forms.other;
}

/** A row that carries a count is shown only once the count has started: nothing for 0 (5.3 step 3, "no zero"). */
function countedRow(n: number, row: string): string[] {
  return n > 0 ? [row] : [];
}

/** What the "What's still yours" list is filled from (5.3 step 3). */
export interface StillYoursValues {
  /** The companion's name. */
  name: string;
  /** The stage, 1 to 5. */
  stage: number;
  /** Marks filled, of 9. */
  marks: number;
  /** Longest stretch, in days. */
  longest: number;
  /** All-together alcohol-free days. */
  allTogether: number;
}

/**
 * The rows of "What's still yours" (lapse.stillYours.items), filled and in the order of 5.3 step 3. A row
 * whose number is 0 is left out, so a drink reported in the first days never shows a zero.
 */
export function stillYoursRows(values: StillYoursValues): string[] {
  const { items } = lapse.stillYours;
  return [
    fillSlots(items.companion, { name: values.name, n: values.stage }),
    ...countedRow(values.marks, fillSlots(items.marks, { m: values.marks })),
    items.haven,
    ...countedRow(values.longest, fillSlots(countForm(values.longest, items.longest), { x: values.longest })),
    ...countedRow(values.allTogether, fillSlots(items.allTogether, { y: values.allTogether })),
  ];
}

/** What the cut-back form of the list is filled from: no chapter language, so no stretch. */
export interface CutBackStillYoursValues {
  name: string;
  stage: number;
  marks: number;
  /** Days on plan, all together. */
  onPlan: number;
}

/** The rows of the cut-back form (lapse.cutBack.items), filled and in order; a row whose number is 0 is left out. */
export function cutBackStillYoursRows(values: CutBackStillYoursValues): string[] {
  const { items } = lapse.cutBack;
  return [
    fillSlots(items.companion, { name: values.name, n: values.stage }),
    ...countedRow(values.marks, fillSlots(items.marks, { m: values.marks })),
    items.haven,
    ...countedRow(values.onPlan, fillSlots(items.onPlan, { n: values.onPlan })),
  ];
}

/**
 * The default caption of a stretch keepsake on the shelf. While `withdrawalRisk` holds it is the one neutral
 * line of R-KEEP-2 and carries no number; otherwise it is the count of days in a row.
 */
export function stretchCaption(days: number, withdrawalRisk: boolean): string {
  if (withdrawalRisk) return shelf.captions.stretch_quiet;
  return fillSlots(countForm(days, shelf.captions.stretch), { n: days });
}
