// The interface copy (spec 3, 5, 6, 10.9): every label, heading, button, helper text, empty state and message
// outside the line decks, the safety templates and the notification deck. One JSON file per feature directory
// (`COPY_FILES` in @/contracts/copy says which file covers which passages); the wording lives only in the
// JSON, and this file holds no user-facing string.
//
//   import copy from '@/content/copy/lapse.json';          // a feature reads its own file
//   import { fillSlots, countForm } from '@/content/copy';  // and fills the slots (the contracts' functions)
//   import { stillYoursRows, keepsakeTitle } from '@/content/copy';   // where a rule decides what is shown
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
//     boolean, no null. The one exception is the top-level `clinicalSignOff` of disclosures.json (a
//     `SignedCopyFile`): the sign-off record of the safety lint set, null until signed. It is not copy, and
//     `copyTexts` leaves it out.
//
// SLOTS
//   The contracts hold the two slot vocabularies: WIRE_SLOTS (deck lines, templates and every other text that
//   is stored or signed with its slots open) and COPY_SLOTS (interface copy: these files). Every slot written
//   here is a key of COPY_SLOTS, which says what fills it, and is filled with the contracts' `fillSlots`; a
//   count string goes through `countForm` first. COPY_SLOTS, `fillSlots`, `countForm` and `slotsOf` are
//   re-exported from this index, so '@/content/copy' and '@/contracts/copy' give the same objects.
//   In these files `{name}` and `{pet}` BOTH mean the companion's name (the spec's interface copy writes
//   "How {name} grows"; its coping scripts write "In with {pet}"). The user's nickname never appears here.
//   That differs from wire text, where `{name}` is the nickname, so a copy string is filled with `fillSlots`
//   and is NOT passed to `renderLine`, which would put the nickname in `{name}` and drop every slot it does
//   not know.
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
//   shelf        sections, tally, titles (the one title this file holds: titles.arrived_with_quiet, see below),
//                captions[KeepsakeKind] (and captions.stretch_quiet, see below), caption, words, hide, win,
//                postcard, anniversary
//   returning    welcomeBack, catchUp, startFresh, breakComplete
//   talk         input, chips, offers[UiIntent], crisis, scriptedNote, aiConsent (what the consent screen needs
//                beyond disclosures.json: the phrases set in bold, the 13.5 footnote)
//   memory       reasons, facts (categories[FactCategory]), pending, chat, deleteAll
//   settings     you.rows[YouRowId], then one group per screen: goal, safetyCheck, companion, notifications,
//                privacy (pause, export, erase, whatLeaves, diagnostics), ai (unavailable[AiUnavailableReason]),
//                lock, lockScreen (/lock), recovery (/recovery), appearance, backup, about, region. The two
//                report forms (about.report, privacy.diagnostics) each hold `outcomes[reason | 'ok']` and
//                `outcomesNoContact` (see below)
//   shell        tabs, notFound
//   The safety check, the three choices, the result cards, the Getting-ready card, the cut-back guidance and
//   the offer labels are domain-safety's, in content/safety/copy/ (see COPY_FILES).
//
// WHERE A RULE DECIDES WHAT IS SHOWN (each rule is a helper below; a screen that fills these keys by hand
// gets it wrong)
//   - lapse.stillYours.items and lapse.cutBack.items ("What's still yours", 5.3 step 3: "no zero"). A row
//     whose number is 0 is LEFT OUT: a count that has not started is not something the user still has, and a
//     drink reported in the first days would otherwise print "Longest stretch: 0 days". Build the list with
//     `stillYoursRows` / `cutBackStillYoursRows`, which do that; do not fill `marks`, `longest`, `allTogether`
//     or `onPlan` by hand.
//   - The two COUNTING keepsakes (10.12: a keepsake never counts a withdrawal-risk user's stop; their
//     alcohol-free counts appear only in Journey, 5.1). The `Keepsake` type has no quiet marker, so both rules
//     follow `risk.withdrawalRisk` as it stands when the shelf is drawn.
//       'stretch'       shelf.captions.stretch counts days in a row; while the flag holds the default caption
//                       is shelf.captions.stretch_quiet ("A keepsake for the shelf.", R-KEEP-2):
//                       `stretchCaption(days, withdrawalRisk)`. In the same way a quiet ceremony shows
//                       ceremony.quiet.line and nothing else, never ceremony.stretch.days.
//       'arrived_with'  its stored title is "Arrived With {n} Days" (KEEPSAKE_TITLES). While the flag holds
//                       the shelf prints shelf.titles.arrived_with_quiet, which carries no count, and the
//                       default caption is shelf.captions.stretch_quiet instead of
//                       shelf.captions.arrived_with ("... They count."): `keepsakeTitle(keepsake,
//                       withdrawalRisk)` and `arrivedWithCaption(withdrawalRisk)`.
//     Print EVERY keepsake title through `keepsakeTitle`: for every other kind, and whenever the flag does
//     not hold, it returns `keepsake.title`. That covers a shelf row and the three strings with a `{title}`
//     slot: shelf.item.a11y, ceremony.keepsakeA11y and onboarding.meet.keepsake.
//   - onboarding.hatch.catchUp, the card of the catch-up montage (4.3: "You arrived with {n} days. They
//     count."). It counts pre-install alcohol-free days and says they count, which 10.12 forbids for a
//     withdrawal-risk user exactly as it does on the keepsake above. No wording without the count exists for
//     this card and none is invented here: while `risk.withdrawalRisk` holds the card is NOT SHOWN. Read the
//     line through `hatchCatchUpLine(days, withdrawalRisk)` (null = no card; the creature still grows, because
//     the banked Roots are granted to everyone, 5.6).
//   - kit.safetyPlan.helpAbove sits over the rows the screen resolves through the safety kit (10.11): the
//     crisis line or [Find a helpline], the emergency number or "Dial your local emergency number". No copy
//     string promises one of them, because a region may have neither (ZZ).
//   - The `{contact}` slot is `PUBLISHED.contactAddress`, which is null until the owner supplies an address,
//     and a string with an unfilled `{contact}` is never shown. Eight strings have the slot. Seven have a
//     sibling without it, which is the same string minus the sentence that names the address:
//       ui.json        ai.reportNotSent                              -> ai.reportNotSentNoContact
//       settings.json  about.report.outcomes.no_backend,             -> the same key of
//                      .not_signed_in, .rejected                        about.report.outcomesNoContact
//       settings.json  privacy.diagnostics.outcomes.no_backend,      -> the same key of
//                      .not_signed_in, .rejected                        privacy.diagnostics.outcomesNoContact
//     One has none, and its ROW IS LEFT OUT while the address is null:
//       settings.json  about.links.contact                           ("Contact for reports: {contact}")
//     Use `reportOutcomeMessage(form, outcome, PUBLISHED.contactAddress)` for the two settings forms,
//     `contactMessage(text, noContact, PUBLISHED.contactAddress)` for the report sheet, and
//     `aboutContactRow(PUBLISHED.contactAddress)` for About (null = no row).
//
// TWO FILES ARE TYPED BY THE CONTRACTS
//   ui.json            `UiKitCopy`: the strings of the ui-kit components; the shell passes it in as `ports.copy`.
//   disclosures.json   `DisclosuresCopy`: spec 10.9, exact copy; it is in the safety lint set (11.5) and so
//                      carries `clinicalSignOff` (null: unsigned).
// Pure: no react, react-native or expo import.
import { countForm, fillSlots } from '@/contracts/copy';
import type { CopyFile, CopyValue, DisclosuresCopy, SignedCopyFile, UiKitCopy } from '@/contracts/copy';
import type { ReportOutcome } from '@/contracts/ports/services';
import type { Keepsake } from '@/contracts/types';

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

// The slot vocabulary of interface copy and the one way to fill it live in the contracts. They are
// re-exported so that a reader of a copy file needs one import.
export { COPY_SLOTS, countForm, fillSlots, slotsOf } from '@/contracts/copy';
export type { CopySlot, CountForms } from '@/contracts/copy';

/** mobile/src/content/copy/ui.json as the contract types it: `ports.copy`. */
export const uiCopy: UiKitCopy = ui;
/** mobile/src/content/copy/disclosures.json as the contract types it (spec 10.9). */
export const disclosuresCopy: DisclosuresCopy = disclosures;

/**
 * The general copy files by name: one per feature directory, and `shell` for the strings the shell owns (tab
 * bar, not-found screen). Each is an entry of COPY_FILES. `ui` is the ui-kit's.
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

/** The top-level key of a safety-set file that holds its sign-off record (`SignedCopyFile`): not copy. */
export const SIGN_OFF_KEY = 'clinicalSignOff';

/**
 * A copy file with its path under mobile/src/ and the lint set it belongs to (CONTENT_LINT_FILE_SETS). A file
 * of the safety set is a `SignedCopyFile`: `content` is the whole file, `clinicalSignOff` included, so a lint
 * can check that the key is there; `copyTexts(content)` leaves the key out.
 */
export type CopyFileEntry =
  | { file: string; set: 'general'; content: CopyFile }
  | { file: string; set: 'safety'; content: SignedCopyFile };

/** Every copy file of this directory: the general files, ui.json, and disclosures.json (the one safety-set file). */
export function allCopyFiles(): CopyFileEntry[] {
  const general = (Object.keys(FEATURE_COPY) as FeatureCopyName[]).map((name): CopyFileEntry => ({
    file: `content/copy/${name}.json`,
    set: 'general',
    content: FEATURE_COPY[name],
  }));
  return [
    ...general,
    { file: 'content/copy/ui.json', set: 'general', content: ui },
    { file: 'content/copy/disclosures.json', set: 'safety', content: disclosures },
  ];
}

/** One string of a copy file, with the dotted path of its key (`cards.plan_follow_up.question`, `rules[2]`). */
export interface CopyText {
  path: string;
  text: string;
}

function isList(node: CopyValue | CopyFile | SignedCopyFile): node is readonly string[] {
  return Array.isArray(node);
}

/**
 * Every string of a copy file (or of one group or value of it), in file order: what the content lints read.
 * The sign-off record at the top of a safety-set file is skipped whether it is null or signed: a reviewer's
 * name and a date are not copy.
 */
export function copyTexts(node: CopyValue | CopyFile | SignedCopyFile, path = ''): CopyText[] {
  if (typeof node === 'string') return [{ path, text: node }];
  if (isList(node)) return node.map((text, index) => ({ path: `${path}[${index}]`, text }));
  return Object.keys(node).flatMap((key) => {
    const value = node[key];
    if (value === null || (path === '' && key === SIGN_OFF_KEY)) return [];
    return copyTexts(value, path === '' ? key : `${path}.${key}`);
  });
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

/**
 * The title to PRINT for a keepsake: a shelf row, and the `{title}` of shelf.item.a11y, ceremony.keepsakeA11y
 * and onboarding.meet.keepsake. The stored title of the `arrived_with` keepsake counts alcohol-free days
 * ("Arrived With {n} Days"), and a keepsake never counts a withdrawal-risk user's stop (10.12): while
 * `withdrawalRisk` holds that keepsake is printed as shelf.titles.arrived_with_quiet, which carries no number.
 * Every other kind, and every keepsake while the flag does not hold, is printed as `keepsake.title` (empty
 * for a user win: the shelf shows the user's words). The flag is read as it stands when the screen is drawn,
 * like `stretchCaption`.
 */
export function keepsakeTitle(keepsake: Pick<Keepsake, 'kind' | 'title'>, withdrawalRisk: boolean): string {
  if (withdrawalRisk && keepsake.kind === 'arrived_with') return shelf.titles.arrived_with_quiet;
  return keepsake.title;
}

/**
 * The default caption of the `arrived_with` keepsake. While `withdrawalRisk` holds it is the one neutral line
 * of R-KEEP-2, as for a stretch keepsake: "You arrived with these. They count." would reward the stop.
 */
export function arrivedWithCaption(withdrawalRisk: boolean): string {
  return withdrawalRisk ? shelf.captions.stretch_quiet : shelf.captions.arrived_with;
}

/**
 * The card of the hatch's catch-up montage (4.3 "Arriving with history"), filled: "You arrived with {n} days.
 * They count." Null when the card is not shown:
 *   - while `withdrawalRisk` holds. The line counts the days since a withdrawal-risk user's last drink and
 *     tells them the days count, and the product never counts or rewards such a user's stop (10.12; the same
 *     conflict as the `arrived_with` keepsake). 4.3 gives this card one wording and none without the count,
 *     so the careful reading is no card: nothing is invented to stand in for it;
 *   - for fewer than two days, which the montage never reaches (it needs 18 banked Roots, six days): the
 *     string has no singular form and "1 days" is never printed.
 * The montage itself (the creature growing to Sprout) is not this function's decision.
 */
export function hatchCatchUpLine(days: number, withdrawalRisk: boolean): string | null {
  if (withdrawalRisk || !Number.isInteger(days) || days < 2) return null;
  return fillSlots(onboarding.hatch.catchUp, { n: days });
}

/** `PUBLISHED.contactAddress` as given, or null when there is nothing to print (null, empty or blank). */
function publishedAddress(contact: string | null): string | null {
  return contact === null || contact.trim() === '' ? null : contact.trim();
}

/**
 * A message that names the published contact address, or its sibling that does not. `text` has the
 * `{contact}` slot; `noContact` is the same message without the slot. While no address is published
 * (`contact` null or blank) the sibling is returned, so a string with an open `{contact}` is never shown.
 *   contactMessage(copy.ai.reportNotSent, copy.ai.reportNotSentNoContact, PUBLISHED.contactAddress)
 */
export function contactMessage(text: string, noContact: string, contact: string | null): string {
  const address = publishedAddress(contact);
  return address === null ? noContact : fillSlots(text, { contact: address });
}

/** The two forms of settings.json that send something only when the user asks: About's safety report and the diagnostics sender. */
export type SettingsReportForm = 'report' | 'diagnostics';

/**
 * The message for an outcome of "Report a safety problem" (settings.about.report) or "Send diagnostics"
 * (settings.privacy.diagnostics). The three outcomes that point to the contact address ('no_backend',
 * 'not_signed_in', 'rejected') use the form's `outcomesNoContact` wording while no address is published.
 *   reportOutcomeMessage('report', outcome, PUBLISHED.contactAddress)
 */
export function reportOutcomeMessage(form: SettingsReportForm, outcome: ReportOutcome, contact: string | null): string {
  const group = form === 'report' ? settings.about.report : settings.privacy.diagnostics;
  if (outcome.ok) return group.outcomes.ok;
  switch (outcome.reason) {
    case 'no_backend':
    case 'not_signed_in':
    case 'rejected':
      return contactMessage(group.outcomes[outcome.reason], group.outcomesNoContact[outcome.reason], contact);
    default:
      return group.outcomes[outcome.reason];
  }
}

/**
 * The About row "Contact for reports: {contact}" (settings.about.links.contact), filled. Null while no
 * address is published: the row has no sibling without the slot and is left out.
 */
export function aboutContactRow(contact: string | null): string | null {
  const address = publishedAddress(contact);
  return address === null ? null : fillSlots(settings.about.links.contact, { contact: address });
}
