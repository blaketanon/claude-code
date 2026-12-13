// Where every user-facing string lives, and the key sets that more than one module must agree on.
//
// 1. `UiKitCopy`: the fixed strings the ui-kit components need (ScreenFrame, HelpButton, HelpSheet,
//    SafetyCard, AiTag, report sheet, overlay host). ui-kit is built in the same wave as the content, so it
//    cannot import the content files: it reads these strings from `usePorts().copy`. The real values ship in
//    mobile/src/content/copy/ui.json (companion-content), which must satisfy the interface exactly; the shell
//    passes it in. Only keys live here: the words in ./ports/fakes/copy.ts are test data.
// 2. `COPY_FILES`: one JSON file per feature directory and per safety surface, with its owner and the spec
//    passages it must cover. Features are built a wave after the content, so they import their file
//    (`import copy from '@/content/copy/lapse.json'`) and read whatever keys its author chose; only the
//    shapes named in `shape` are typed here.
// 3. The two slot vocabularies and the one way to fill each (`WIRE_SLOTS`, `COPY_SLOTS`, `fillSlots`).
// Pure: no react, react-native or expo import.
import type { RetentionMode } from './generated/protocol/config';
import type { ReportReason } from './generated/protocol/report';
import type { OfferId } from './ports/rules';
import type { SafetyStep } from './routes';
import type { CardActionId } from './safetyCards';
import type { CountryCode, StoppingChoice, UnitSystem } from './types';

/** Card actions that are not a call or a text: each has one fixed label. */
export type FixedCardAction = Exclude<CardActionId, `call:${string}` | `text:${string}`>;

export interface UiKitCopy {
  help: {
    /** Visible text of the header button: "Help" (6.1). */
    button: string;
    /** Its accessibility label: "Get help now" (6.1). */
    buttonA11y: string;
    sheetTitle: string;
    /** "Anywhere: dial your local emergency number." (10.11) */
    anywhere: string;
    /** "Dial your local emergency number" (10.11, the text that replaces a call button). */
    dialLocalEmergency: string;
    emergencySigns: string;
    regionSwitcher: string;
    /** "Show numbers for {country}?" (10.11 travellers). */
    travelBanner: string;
    /** The banner's two answers: show that country's numbers, or keep the declared region's. Neither changes the declared region. */
    travelBannerAccept: string;
    travelBannerDismiss: string;
    bodyCheck: string;
    /** "Report a safety problem" (10.13). */
    reportProblem: string;
    retakeSafetyCheck: string;
  };
  actions: Record<FixedCardAction, string> & {
    /**
     * "Call {target}": `{target}` is `ResolvedResource.text` for BOTH buttons: the emergency number, a
     * helpline's name, the support person's label ("Call 999", "Call Samaritans", "Call my sister"). The
     * number a helpline button dials is shown in its helpline row, not in the label.
     */
    call: string;
    /** "Text {target}". */
    text: string;
  };
  helpline: {
    /** Rendered only when `entry.free` is true. */
    free: string;
    /** Rendered when `entry.free` is false. Nothing is rendered when it is null. */
    chargesMayApply: string;
    /** Rendered only when `entry.alwaysOpen` is true; otherwise `entry.hours`. */
    openAnyTime: string;
    /** The text-relay route of a helpline row, with the slot `{number}` (`entry.textRelay`); rendered only when the entry has one. */
    textRelay: string;
  };
  safetyCard: {
    /** Every safety card's last line: "No person is reading this, and this app can't send help." (10.6 item 9) */
    lastLine: string;
    dismiss: string;
    /** "Not saved." (10.6 item 8) */
    notSaved: string;
    /** "Keep this message" */
    keepMessage: string;
  };
  ai: {
    /** "AI" (10.9) */
    tag: string;
    /** "Written by AI" */
    tagA11y: string;
    reportControl: string;
    /** The report sheet's heading. */
    reportTitle: string;
    reportReasons: Record<ReportReason, string>;
    /** Body of the report sheet for a Talk reply ("This sends this one reply, and your message before it, ..."). */
    reportBodyReply: string;
    /** Body for an arrival note or postcard line ("This sends this one note to our safety team. ..."). */
    reportBodyNote: string;
    reportSend: string;
    reportCancel: string;
    /** The toast after a report was sent (`ReportOutcome.ok`). It promises no reply. */
    reportSent: string;
    /**
     * Shown in the sheet when nothing was sent (`ReportOutcome.ok === false`, whatever the reason), with the
     * slot `{contact}` = `PUBLISHED.contactAddress`. Never an error bubble; the sheet stays open.
     */
    reportNotSent: string;
    /** The same message for a build in which `PUBLISHED.contactAddress` is still null: no slot, no address. */
    reportNotSentNoContact: string;
  };
  /** The break card overlay (R-USE-3, outside Talk). `text` is the exact copy of 10.9; `ok` is its one button. */
  breakCard: { text: string; ok: string };
  /** The "Storage is full" sheet (R-LOG-6): [Save a backup] [Trim chat history]. Journey events are never dropped. */
  storageFull: { title: string; body: string; saveBackup: string; trimChat: string };
  /**
   * The reach-a-person sheet (9.4 `offer_reach_out`; 11.3 "Reach a person"). Its buttons are the resolved
   * `call:support_person`, `text:support_person`, `call:alcohol_helpline` and `call:crisis_line` actions.
   * `smsDraft` is the editable draft the text button pre-fills, exactly: "Hey — having a rough moment. Got a
   * few minutes to talk?". `thanks` follows either answer: both are thanked equally.
   */
  reachPerson: { title: string; smsDraft: string; didYouReach: string; yes: string; notThisTime: string; thanks: string };
  /** "I can only understand English at the moment. If you need help, tap Help." (10.8) */
  nonEnglishBanner: string;
  common: { back: string; close: string; ok: string; cancel: string };
}

// ---------------------------------------------------------------------------------------------------
// Typed content files that several modules read
// ---------------------------------------------------------------------------------------------------

/** A value in a copy file: one string, or an ordered list (a script, a chip row). Slots are written `{slot}` (COPY_SLOTS). */
export type CopyValue = string | readonly string[];
/**
 * A copy file: named strings, optionally grouped one or more levels deep. Nothing but strings, lists of
 * strings and groups: a rule such as "leave this row out at 0" cannot be data and lives in a helper beside
 * the file (content-pack's `stillYoursRows`, `stretchCaption`). A string that depends on a count is a group
 * of `CountForms`.
 */
export interface CopyFile { readonly [key: string]: CopyValue | CopyFile }
/** The sign-off record every file of the safety lint set carries (11.5, gate G1): null until the Clinical Safety Owner has signed. */
export type ClinicalSignOffRecord = { reviewer: string; date: string } | null;
/**
 * A copy file of the SAFETY lint set: a `CopyFile` whose top level also holds `clinicalSignOff` (the only key
 * that may be null). The cross-module lint requires the key in every file of that set.
 */
export interface SignedCopyFile { readonly [key: string]: CopyValue | CopyFile | null }

/**
 * mobile/src/content/copy/disclosures.json (companion-content): spec 10.9, EXACT copy. It is in the safety
 * lint set (11.5). Readers: onboarding (`about`), Talk (`talkLabel`, `sessionLine`), `/ai-consent`, settings
 * (`about`, `erase`). `ui.json` repeats `breakCard`, the "AI" tag and the last line for ui-kit. The scripted
 * engine cannot read this file (its decks are data of its own): it speaks `identityAnswer` and `sessionLine`
 * from equal lines in `content/lines/shared/`. A content test keeps every such copy equal to this file.
 * Slots are COPY_SLOTS: `{name}` in `aiConsent.title` is the COMPANION'S name.
 */
export interface DisclosuresCopy {
  /** Onboarding "What this is": lines 1-3 and the coercion note. */
  about: { aiCompanion: string; notMedicalDevice: string; staysOnPhone: string; coercionNote: string };
  /** The persistent Talk label, with AI on and in scripted mode. */
  talkLabel: { ai: string; scripted: string };
  /** The local line that starts every chat session (R-USE-2). */
  sessionLine: string;
  breakCard: { text: string; ok: string };
  /** The identity answer (local template, every mode). */
  identityAnswer: string;
  aiConsent: {
    /** "Want {name} to reply in its own words?" */
    title: string;
    intro: string;
    sentToAnthropic: string;
    sentToServerOnly: string;
    neverSent: string;
    /** Contains the slot `{retention sentence}`. */
    passThrough: string;
    canBeWrong: string;
    turnOff: string;
    accept: string;
    decline: string;
    /**
     * `{retention sentence}` by `RemoteConfig.anthropicRetention.mode`; `{days}` where the spec has it. Each
     * variant is stored WITHOUT a closing full stop: `passThrough` ends "{retention sentence}." and supplies it
     * (10.9 quotes the `scheduled_expiry` variant with one, which would print two).
     */
    retention: Record<RetentionMode, string>;
  };
  aiTag: { tag: string; a11y: string };
  safetyCardLastLine: string;
  /** R-ERASE-1: the truthful processor sentence of the erase summary, by retention mode. */
  eraseRetention: Record<RetentionMode, string>;
  /**
   * The file is in the safety lint set, so it carries the sign-off record like every other file there
   * (null while unsigned).
   */
  clinicalSignOff: ClinicalSignOffRecord;
}

/** S1-S10 as question ids ('1' and '2' are on `/onboarding/pattern`; the rest are SAFETY_STEPS). */
export type SafetyQuestionId = '1' | '2' | SafetyStep;
/**
 * mobile/src/content/safety/copy/safety-check.json (domain-safety): spec 10.2, [DRAFT-CLIN], exact.
 * `answers[].value` is the `SafetyAnswers` literal the answer stores ('yes', '5_7', 'never_gone_without', ...).
 * S2 is a stepper: its only entry is the non-answer `{ value: 'undisclosed', label: 'Rather not say' }`; the
 * unit descriptions come from content/safety/units.json.
 */
export interface SafetyCheckCopy {
  questions: Record<SafetyQuestionId, { question: string; answers: readonly { value: string; label: string }[] }>;
  whyWeAsk: { link: string; body: string };
  clinicalSignOff: { reviewer: string; date: string } | null;
}
/** mobile/src/content/safety/copy/stopping-choice.json (domain-safety): spec 10.4, [DRAFT-CLIN], exact. */
export interface StoppingChoiceCopy {
  /** "Because of your answers, the safest way to stop is with a doctor or alcohol service alongside you. What fits best right now?" */
  intro: string;
  choices: Record<StoppingChoice, { label: string; subLine: string }>;
  clinicalSignOff: { reviewer: string; date: string } | null;
}
/**
 * mobile/src/content/safety/copy/pathway.json (domain-safety): every other [DRAFT-CLIN] sentence of the
 * clinician-first pathway that is not a template (see COPY_FILES). `offers` is typed because the labels of
 * R-OFFER-1 / R-ESC-1..3 are shared by settings, the weekly review and break-complete.
 */
export type PathwayCopy = SignedCopyFile & {
  offers: Record<OfferId, string>;
  /** The sign-off record of the file (null while unsigned), as in every file of the safety lint set. */
  clinicalSignOff: ClinicalSignOffRecord;
};

/**
 * mobile/src/content/safety/units.json (domain-safety): the one-line description of a unit shown under the S2
 * stepper (10.2), per country, beside the unit's own label and grams (which equal UNIT_SYSTEMS; the file
 * repeats them so that a reviewer reads the sentence next to the number it describes). It is in the safety
 * lint set, so it carries the sign-off record; `status` is the reviewer's note beside it and is never shown.
 * It is NOT a `CopyFile`: `gramsPerUnit` is a number. Readers take the sentences from domain-safety's
 * `UNIT_DESCRIPTIONS`.
 */
export interface UnitsCopy {
  status: string;
  units: Record<CountryCode, { label: UnitSystem['label']; gramsPerUnit: number; description: string }>;
  clinicalSignOff: ClinicalSignOffRecord;
}

// ---------------------------------------------------------------------------------------------------
// Slots: two vocabularies, one way to fill each
// ---------------------------------------------------------------------------------------------------

/**
 * WIRE TEXT is a line that is stored or signed with its slots unresolved: deck lines, plain-voice lines,
 * the paragraphs of safety templates and result cards, the body-check outcome sentences, vignette captions,
 * notification lines and model lines. Its slots are these and no others, and the ONLY way to fill them is
 * `SafetyKit.renderLine(wireText, lineSlotsFor(...))`, at render time, never stored:
 */
export const WIRE_SLOTS = {
  '{{name}}': "the USER'S nickname (Settings.nickname); removed with its comma when there is none. The form model lines use",
  '{name}': "the USER'S nickname, as deck lines write it. Never the companion's name in wire text",
  '{pet}': "the companion's name (Pet.name)",
  '{reason}': "one of the user's reasons, verbatim, in double quotes: `reasonForLine` / `lineSlotsFor`",
  '{n}': 'the number of `lineNumberFor(moment, journey)`: milestone and trail-unlock lines only',
  '{emergency}': 'the emergency NUMBER of the region, or "your local emergency number"',
  '{crisis line}': "a registry entry's NAME, or the fallback words of 10.11",
  '{alcohol helpline}': "a registry entry's NAME, or the fallback words",
  '{urgent advice}': "a registry entry's NAME, or the fallback words",
  '{violence line}': "a registry entry's NAME, or the fallback words",
  '{youth line}': "the youth entry's NAME, else the crisis line's, else the fallback words",
  '{support person}': "the first supporter's label, or \"someone you trust\"",
  '{crisis line row}': 'a whole helpline row, drawn by ui-kit when the paragraph IS this token',
  '{violence line row}': 'a whole helpline row',
  '{youth line row}': 'a whole helpline row',
} as const;

/**
 * INTERFACE COPY is every other string: the files of COPY_FILES (ui.json and disclosures.json included),
 * skill cards, milestone, diary and found-object copy, a feature's copy.extra.json and the pet label words.
 * Its slots are these and no others (a test in the owning module fails on a slot that is not listed), and
 * the ONLY way to fill them is `fillSlots(text, values)` below. In interface copy `{name}` and `{pet}` BOTH
 * mean the COMPANION'S name ("How {name} grows", "In with {pet}"): pass both. The user's nickname never
 * appears in interface copy. A copy string is never passed to `renderLine`, which would read `{name}` as the
 * nickname and delete every slot it does not know.
 */
export const COPY_SLOTS = {
  // ---- the companion and the app ----
  name: "the companion's name (Pet.name)",
  pet: "the companion's name (Pet.name), as the coping scripts of 11.3 and skill card 8 write it",
  species: 'the species name (SPECIES[id].name)',
  'old name': "the previous companion's name (4.11)",
  mood: 'the mood word (PET_MOOD_WORDS)',
  stage: 'the stage number or name, as the string says (STAGE_NAMES)',
  stages: 'how many stages there are (the pet label)',
  stageName: 'the stage name (the pet label)',
  wearing: 'the ", wearing ..." tail of the pet label, or nothing',
  theme: 'the Haven theme (SPECIES[id].havenTheme)',
  structure: 'a Trail structure name (TRAIL_STRUCTURES)',
  title: 'a keepsake title',
  app: 'APP_NAME',
  version: 'APP_VERSION',
  contact: 'PUBLISHED.contactAddress; a string with this slot is not shown while that is null',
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
  derived: 'the log-derived value of a kept counter (R-STR-10; `journeyRules.logDerivedCounters`)',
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
  number: 'a phone number as the registry gives it (a text-relay route)',
  // ---- dates, places and files ----
  date: 'a date, formatted for the locale',
  day: "'today' or 'yesterday' (checkin.day.dayWords)",
  month: 'a month name (journey.calendar.months)',
  year: 'a year: of a guidance source, or of a calendar month',
  country: 'a country name (COUNTRIES)',
  region: 'the declared country or state',
  file: 'a file name',
  source: 'the name of a guidance source (pathway.json)',
  'reference label': '`GoalCheck.aboveHeavyReference.label` (R-CB-3; pathway.json)',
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

const COPY_SLOT_PATTERN = /\{([^{}]+)\}/g;

/** The slot names a string uses, in order of first appearance. */
export function slotsOf(text: string): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(COPY_SLOT_PATTERN)) {
    if (!found.includes(match[1])) found.push(match[1]);
  }
  return found;
}

/**
 * THE way to fill interface copy. Fills the slots that `values` has; any other slot is left as written, so a
 * caller can fill in two steps and a test can find what was forgotten (`slotsOf(result)` is then not empty).
 * One pass: a filled value is never scanned again, so braces in a user's own words are shown as typed.
 *   fillSlots(copy.howGrows.title, { name: pet.name, pet: pet.name })
 */
export function fillSlots(text: string, values: Readonly<Partial<Record<CopySlot, string | number>>>): string {
  const given: Readonly<Record<string, string | number | undefined>> = values;
  return text.replace(COPY_SLOT_PATTERN, (whole, slot: string) => {
    const value = Object.prototype.hasOwnProperty.call(given, slot) ? given[slot] : undefined;
    return value === undefined ? whole : String(value);
  });
}

/** A string that depends on a count: a `CopyFile` group with these keys. `other` is always there. */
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

// ---------------------------------------------------------------------------------------------------
// The file contract
// ---------------------------------------------------------------------------------------------------

export interface CopyFileSpec {
  /** Path under mobile/src/. */
  file: string;
  /** companion-content is built as two work packages: content-pack authors its files, companion-engine the decks. */
  owner: 'companion-content' | 'domain-safety';
  /**
   * The interface the file must satisfy; 'CopyFile' when its keys are the author's to choose, 'SignedCopyFile'
   * for such a file in the safety lint set (nothing but strings, lists of strings, groups and the sign-off
   * record); 'BodyCheckContent' is typed in ./safetyCards.ts. The result cards are a 'SignedCopyFile' whose
   * keys domain-safety types and validates (`ResultCardsCopy`).
   */
  shape:
    | 'UiKitCopy' | 'DisclosuresCopy' | 'SafetyCheckCopy' | 'StoppingChoiceCopy' | 'PathwayCopy' | 'UnitsCopy' | 'CopyFile' | 'SignedCopyFile'
    | 'BodyCheckContent';
  /** Who reads it. */
  readers: string;
  /** The spec passages whose user-facing strings the file must contain, word for word where the spec fixes them. */
  covers: string;
}

/**
 * Every user-facing string outside the line decks, templates and notification deck lives in one of these
 * files. Rules for the authors (wave 1) and the readers (wave 2):
 *   - the author writes EVERY string the listed passages show on screen: titles, buttons, labels, lines,
 *     chips, placeholders, accessibility labels; one key per string, grouped by screen; slots as `{name}`;
 *   - [DRAFT-CLIN] wording is copied exactly; nothing is paraphrased, shortened or merged;
 *   - a reader that needs a string its file does not have (a label the spec implies but does not write) adds
 *     it to ITS OWN `mobile/src/features/<dir>/copy.extra.json` in the same shape, never inline in a
 *     component, and names it in its hand-off notes so the owner can fold it in. The general content lint
 *     (CONTENT_LINT_FILE_SETS) reads every feature's copy.extra.json as well;
 *   - generic words (Back, Close, OK, Cancel) come from `ports.copy.common`;
 *   - every slot is on COPY_SLOTS and is filled with `fillSlots`; a count string is a `CountForms` group.
 */
export const COPY_FILES: readonly CopyFileSpec[] = [
  { file: 'content/copy/ui.json', owner: 'companion-content', shape: 'UiKitCopy', readers: 'shell -> ports.copy -> ui-kit', covers: '6.1 Help button and sheet; 10.6 card buttons, last line, "Not saved"; 10.9 AI tag, report sheet, break card; 10.8 non-English banner; 10.11 helpline row words; R-LOG-6 sheet; 11.3 Reach a person' },
  { file: 'content/copy/disclosures.json', owner: 'companion-content', shape: 'DisclosuresCopy', readers: 'onboarding, talk, settings (the scripted engine speaks the equal lines of content/lines/shared)', covers: '10.9 (all of it); R-ERASE-1 processor sentences' },
  { file: 'content/copy/onboarding.json', owner: 'companion-content', shape: 'CopyFile', readers: 'feature-onboarding', covers: '3.1 steps 1-14; 6.2; 10.10 age line and under-18 screen; 5.6 last-drink answers; first-win card; R-IMP-1/2 restore explanations; /age-recheck labels (R-AGE-3)' },
  { file: 'content/copy/home.json', owner: 'companion-content', shape: 'CopyFile', readers: 'feature-home', covers: '6.3 Home: hero and secondary lines, done state, card-slot titles, "Ready for the usual again", growth ring; R-PAUSE-3 lines; R-T5 clock question; R-FLAG-4 follow-up card (both openings); R-CER-2 "I kept something for you"; R-VER-1 banner; R-LOG-5 notice; deferred prompts (3.1); the on-device two-question check (13.7; `prompts.support_check`); backup prompt (12.5); "This stretch starts today" (3.5)' },
  { file: 'content/copy/checkin.json', owner: 'companion-content', shape: 'CopyFile', readers: 'feature-home', covers: '3.2 taps 1-3 and steps 6-9; R-T3 rows; reward lines ("+2 Roots for checking in", "+3 lands tomorrow, once today is done"); small things; R-REACT-3 "Logged."; tonight-plan follow-up answers (5.7); 11.3 Three breaths; "Want to tell someone?"' },
  { file: 'content/copy/ceremony.json', owner: 'companion-content', shape: 'CopyFile', readers: 'feature-home', covers: '8.6 ceremonies; R-KEEP-2 "A keepsake for the shelf."; 4.7 "I\'m keeping this for when you feel like it."; "Plan something kind for tomorrow"' },
  { file: 'content/copy/haven.json', owner: 'companion-content', shape: 'CopyFile', readers: 'feature-home', covers: '6.4 /haven: display-slot chooser, wardrobe, unlock list with conditions (4.8, 4.9), "How {name} grows" (4.3), year-ring naming (4.5)' },
  { file: 'content/copy/lapse.json', owner: 'companion-content', shape: 'CopyFile', readers: 'feature-lapse', covers: '5.3 steps 1-6 (all but the withdrawal-risk footer); the cut-back title; the long-chapter line; debrief chips; kind-thing chips' },
  { file: 'content/copy/sos.json', owner: 'companion-content', shape: 'CopyFile', readers: 'feature-sos-help-kit', covers: '3.3 chrome and lines; 11.3 scripts for the seven tools (ordered lists)' },
  { file: 'content/copy/help.json', owner: 'companion-content', shape: 'CopyFile', readers: 'feature-sos-help-kit', covers: '6.4 /help, /help/signs, /help/[topic] headings and topic list; 10.11 travellers' },
  { file: 'content/copy/kit.json', owner: 'companion-content', shape: 'CopyFile', readers: 'feature-sos-help-kit', covers: '6.4 /kit sections and editors; the six safety-plan field labels (10.6); the tonight-plan prompts and examples of 5.7 are in pathway.json' },
  { file: 'content/copy/journey.json', owner: 'companion-content', shape: 'CopyFile', readers: 'feature-journey', covers: '6.3 Journey: counters, last-30 strip, calendar and correction, "Date unsure" and "That was today" (R-T5), "From your log as it stands: {derived}" (R-STR-10)' },
  { file: 'content/copy/reflection.json', owner: 'companion-content', shape: 'CopyFile', readers: 'feature-journey', covers: '3.4 steps 1-7; "From the diary, a year ago" (11.6); goal review labels' },
  { file: 'content/copy/shelf.json', owner: 'companion-content', shape: 'CopyFile', readers: 'feature-journey', covers: '6.4 /shelf: caption and words editors, [Hide this keepsake]; "{k} of {n} alcohol-free days" (R-BRK-1); "{old name} is tending the far end of the trail" (4.11); "second time" tally words (4.6)' },
  { file: 'content/copy/returning.json', owner: 'companion-content', shape: 'CopyFile', readers: 'feature-journey', covers: '3.5 welcome back and catch-up; 3.6 break complete; R-PAUSE-4 "Still going since {date}?"' },
  { file: 'content/copy/talk.json', owner: 'companion-content', shape: 'CopyFile', readers: 'feature-talk', covers: '6.3 Talk: chips ("Remember this?", "Help is here", "Help is one tap away", the "offline voice" tag, "thinking it over…"), input placeholder; the R-USE-3 inline sentence for a crisis' },
  { file: 'content/copy/memory.json', owner: 'companion-content', shape: 'CopyFile', readers: 'feature-talk', covers: '6.4 /memory; 9.5 fact categories and controls' },
  { file: 'content/copy/settings.json', owner: 'companion-content', shape: 'CopyFile', readers: 'feature-settings', covers: '6.3 You rows; 6.4 /settings/*; /lock incl. the R-LOCK-1 text; /recovery (12.5 exact); the readable-copy warning (12.5 exact); erase summary (R-ERASE-1); pause options and lines (R-PAUSE-1..5, R-NOT-4 "Nudge me on that day?"); AI unavailable reasons (R-AGE-4, R-VER-1); 13.3 what leaves the phone; the change-region screen inside /settings/privacy (`region`; `GateCommands.changeRegion`); About incl. the `{contact}` and `{version}` rows (10.13)' },
  { file: 'content/safety/copy/safety-check.json', owner: 'domain-safety', shape: 'SafetyCheckCopy', readers: 'feature-onboarding', covers: '10.2' },
  { file: 'content/safety/copy/stopping-choice.json', owner: 'domain-safety', shape: 'StoppingChoiceCopy', readers: 'feature-onboarding', covers: '10.4 intro and the three choices' },
  { file: 'content/copy/shell.json', owner: 'companion-content', shape: 'CopyFile', readers: 'shell', covers: '6.1 tab bar labels (Home, Journey, "I need a moment", Talk, You); the not-found screen; the loading label' },
  { file: 'content/safety/copy/result-cards.json', owner: 'domain-safety', shape: 'SignedCopyFile', readers: 'domain-safety (`composeResultCards`) -> SafetyKit.resultCards -> ui-kit', covers: '10.3 result cards, every variant (wire text: registry placeholders unresolved)' },
  { file: 'content/safety/copy/placeholders.json', owner: 'domain-safety', shape: 'SignedCopyFile', readers: 'domain-safety (`resolveResource`)', covers: '10.11 fallback words ("a crisis line", "your local emergency number", ...)' },
  { file: 'content/safety/units.json', owner: 'domain-safety', shape: 'UnitsCopy', readers: 'domain-safety (`UNIT_DESCRIPTIONS`) -> feature-onboarding, feature-settings', covers: '10.2 the one-line description of a unit under the S2 stepper, per country' },
  { file: 'content/safety/body-check.json', owner: 'domain-safety', shape: 'BodyCheckContent', readers: 'SafetyKit.bodyCheck -> ui-kit', covers: '10.5 the body check: question, signs, [None of these], the two outcome sentences (wire text)' },
  { file: 'content/safety/copy/pathway.json', owner: 'domain-safety', shape: 'PathwayCopy', readers: 'onboarding, home, lapse, journey, settings, sos-help-kit', covers: '10.4 Getting-ready first-quest card, follow-up question and answers, "Follow the plan they gave you"; 5.7 guidance block per country, the abstinence-advised line, R-CB-1 / R-CB-3 / R-CB-4 copy, tonight-plan prompts and examples; 5.3 withdrawal-risk footer; 3.5 note order; R-OFFER-1 and R-ESC-1..3 offer labels (`offers`)' },
];
