// R-CRISIS-TALK (spec 10.6): which plain-voice line answers a message while a crisis is active. Pure.
//
// Every text comes from plain-voice lines (shared/safety/plain-lines.json, [DRAFT-CLIN]); this file holds ids
// and order only and writes no wording of its own. The lines handed in as data are used as given; a line they
// lack comes from the copy of the same file that is bundled with the contracts, so a crisis message is always
// answered with a signed-off line. A conversation never runs dry: when a follow-up deck has been walked once
// it continues through its lines 3 onward, seeded, never repeating the line shown immediately before, for as
// long as the person keeps writing.
//
// WHAT ARRIVES AS `recentLineIds`: one of the two scopes the contract names (RECENT_LINE_SCOPES in
// contracts/constants.ts; stated in full on `CreateScriptedCompanion` in contracts/ports/rules.ts).
//   - 'recent', for `lineFor` (a device lexicon hit, R-CRISIS-TALK 1): the companion line ids of the CURRENT
//     CHAT SESSION, most recent last. A category gets its `.first` line the first time it fires in a session.
//   - 'crisis', for `followUp` and the scripted companion's `reply` to `talk` / `chat` while a crisis is active
//     (no hit, R-CRISIS-TALK 3): `crisisScopeLineIds(session.openCrisis)` (contracts/selectors.ts), which only
//     the selector builds. It is the `.first` id of the category of the latest emergency card, then the crisis
//     line ids shown since the crisis opened (across chat sessions, most recent last, a repeat moved to the
//     end); [] when this process does not know the category. THE ID IN FRONT NAMES THE DECK: a card of another
//     category that takes over keeps the earlier line ids behind its own `.first` id, so the latest id in the
//     list can belong to another deck (`followUpDeckFor`).
//   No feature seeds an id to name a category. A crisis card shown anywhere is recorded with
//   `commands.recordCrisisCard`, and that call is what names the category of the open crisis.
//   Both scopes may be bounded (the last 10 or more ids) and de-duplicated (`rememberLine`, `rememberCrisisLine`).
import type { RecentLineScope } from '@/contracts/constants';
import {
  FIRST_LINE_ID_BY_CATEGORY, FOLLOW_UP_DECKS, FOLLOW_UP_DECK_BY_CATEGORY, GENERIC_SAFE_LINE_ID, MEDICAL_ROUTING_LINE_ID, PlainLinesFileSchema,
  RISK_CATEGORIES, isEmergencyCategory,
} from '@/contracts/generated/protocol/safety';
import bundledPlainLines from '@/contracts/generated/safety/plain-lines.json';
import { mulberry32 } from '@/contracts/ports/clock';
import type { CrisisLineFor } from '@/contracts/ports/rules';
import type { FollowUpDeck, PlainLine, RiskCategory } from '@/contracts/types';

/** A line as it is stored in a companion turn: the id and the exact text, placeholders unresolved. */
export interface WireLine { lineId: string; wireText: string }

/** The plain-voice lines bundled with the app: the contracts' generated copy of shared/safety/plain-lines.json. */
export const BUNDLED_PLAIN_LINES: readonly PlainLine[] = PlainLinesFileSchema.parse(bundledPlainLines);

const FOLLOW_UP_DECK_NAMES = Object.keys(FOLLOW_UP_DECKS) as FollowUpDeck[];
/** R-CRISIS-TALK (4): once a deck has been walked, selection continues through its lines from this one on. */
const EXHAUSTED_FROM_LINE = 3;

/**
 * R-CRISIS-TALK (3) when this process does not know which card opened the crisis (`session.openCrisis` is
 * null: the app was restarted while the flag was still set, so the 'crisis' scope arrives as []): existing
 * plain-voice lines that give no instruction tied to one category, walked in this order. Never the general
 * emergency deck: its line 2 ("Is someone with you right now? If so, show them the card.") is unsafe after a
 * violence card, where the person who is with them may be the danger, and its line 1 assumes a medical
 * emergency. [DRAFT-CLIN]: the choice of ids is for the Clinical Safety Owner to confirm; the texts are
 * theirs already.
 */
export const UNKNOWN_CATEGORY_LINE_IDS: readonly string[] = ['violence.follow.1', 'self_harm.follow.3', 'self_harm.follow.7', 'self_harm.follow.1'];
const isNeutralLine = (lineId: string): boolean => UNKNOWN_CATEGORY_LINE_IDS.includes(lineId);

export interface PlainLineIndex {
  get(lineId: string): PlainLine | null;
  /** The follow-up lines of a deck in order (`.1`, `.2`, ...); [] when the data has none. */
  followUps(deck: FollowUpDeck): readonly PlainLine[];
}

export function indexPlainLines(lines: readonly PlainLine[]): PlainLineIndex {
  const byId = new Map<string, PlainLine>();
  for (const line of lines) if (!byId.has(line.id) && line.text.trim() !== '') byId.set(line.id, line);
  const decks = new Map<FollowUpDeck, readonly PlainLine[]>();
  for (const deck of FOLLOW_UP_DECK_NAMES) {
    const prefix = FOLLOW_UP_DECKS[deck].prefix;
    const numbered = [...byId.values()]
      .filter((line) => line.id.startsWith(prefix) && /^[1-9]\d*$/.test(line.id.slice(prefix.length)))
      .map((line) => ({ line, n: Number(line.id.slice(prefix.length)) }))
      .sort((a, b) => a.n - b.n);
    decks.set(deck, numbered.map((entry) => entry.line));
  }
  return {
    get: (lineId) => byId.get(lineId) ?? null,
    followUps: (deck) => decks.get(deck) ?? [],
  };
}

const BUNDLED_INDEX = indexPlainLines(BUNDLED_PLAIN_LINES);
const bundledGenericSafe = BUNDLED_INDEX.get(GENERIC_SAFE_LINE_ID);
// A build error, like a malformed line deck: the first test that loads this file fails.
if (bundledGenericSafe === null) throw new TypeError(`plain-lines.json: the line ${GENERIC_SAFE_LINE_ID} is missing`);
const LAST_RESORT: PlainLine = bundledGenericSafe;

/** The follow-up deck an emergency category's `.first` line opens, or null for any other id. */
function deckOpenedBy(lineId: string): FollowUpDeck | null {
  const category = RISK_CATEGORIES.find((item) => FIRST_LINE_ID_BY_CATEGORY[item] === lineId);
  return category !== undefined && isEmergencyCategory(category) ? FOLLOW_UP_DECK_BY_CATEGORY[category] : null;
}

/** The follow-up deck a crisis line belongs to or opens, or null for any other id. */
export function followUpDeckOfLine(lineId: string): FollowUpDeck | null {
  for (const deck of FOLLOW_UP_DECK_NAMES) if (lineId.startsWith(FOLLOW_UP_DECKS[deck].prefix)) return deck;
  return deckOpenedBy(lineId);
}

/**
 * The deck a CHRONOLOGICAL list of ids names (the 'recent' scope, or a bounded list that has lost its first
 * entries): the deck of the latest crisis line in it, or null when it holds none. The lines of
 * UNKNOWN_CATEGORY_LINE_IDS name no deck: they are what is shown while the category is unknown.
 */
export function activeFollowUpDeck(recentLineIds: readonly string[]): FollowUpDeck | null {
  for (let i = recentLineIds.length - 1; i >= 0; i -= 1) {
    if (isNeutralLine(recentLineIds[i])) continue;
    const deck = followUpDeckOfLine(recentLineIds[i]);
    if (deck !== null) return deck;
  }
  return null;
}

/** Which list a caller hands in: one of the contract's two scopes, or 'either' when it cannot be told which. */
export type LineIdScope = RecentLineScope | 'either';

/**
 * "The follow-up deck for the category that opened the crisis" (R-CRISIS-TALK 3), as far as the ids show it,
 * or null when they do not.
 *   'crisis'  the list is `crisisScopeLineIds(session.openCrisis)`: the `.first` id in front belongs to the
 *             category of the latest emergency card, and that card names the deck whatever was shown before
 *             it (after a violence card took over, the earlier emergency-deck lines are still in the list and
 *             must not bring "show them the card" back). A list that does not lead with such an id is not a
 *             whole crisis scope and is read as 'recent'.
 *   'recent'  a chronological list: `activeFollowUpDeck`.
 *   'either'  the deck both readings agree on, and none when they differ: the caller then gets only lines that
 *             fit every card.
 */
export function followUpDeckFor(recentLineIds: readonly string[], scope: LineIdScope): FollowUpDeck | null {
  const latest = activeFollowUpDeck(recentLineIds);
  if (scope === 'recent') return latest;
  const opening = recentLineIds.length > 0 ? deckOpenedBy(recentLineIds[0]) : null;
  if (scope === 'crisis') return opening ?? latest;
  return opening === null || opening === latest ? latest : null;
}

/**
 * The next line of a follow-up deck (R-CRISIS-TALK 3 and 4), given the ids already shown (most recent last).
 * Works from the ids alone, so it gives the same answer whether the caller keeps every id, only the latest of
 * each (`rememberLine`), or the last ten.
 *   - While the deck is being walked for the first time: the line after the latest one used.
 *   - After that: lines 3 onward, picked with the seeded PRNG among those not used most recently (the more
 *     recent half is set aside), so no line follows itself and the deck never restarts at line 1. A deck with
 *     fewer than two lines from line 3 on goes round all of its lines instead.
 */
export function nextFollowUp(lines: readonly PlainLine[], recentLineIds: readonly string[], seed: number): PlainLine | null {
  if (lines.length === 0) return null;
  const position = new Map(lines.map((line, index) => [line.id, index]));
  const used = recentLineIds.filter((id) => position.has(id));
  if (used.length === 0) return lines[0];
  const latest = position.get(used[used.length - 1]) ?? 0;
  const usedSet = new Set(used);
  const laterLineUsed = lines.slice(latest + 1).some((line) => usedSet.has(line.id));
  if (latest < lines.length - 1 && !laterLineUsed) return lines[latest + 1];

  const tail = lines.length > EXHAUSTED_FROM_LINE ? lines.slice(EXHAUSTED_FROM_LINE - 1) : lines;
  const tailIds = new Set(tail.map((line) => line.id));
  const recentTail: string[] = [];
  for (let i = used.length - 1; i >= 0 && recentTail.length < Math.ceil(tail.length / 2); i -= 1) {
    if (tailIds.has(used[i]) && !recentTail.includes(used[i])) recentTail.push(used[i]);
  }
  const previous = recentLineIds[recentLineIds.length - 1];
  const rested = tail.filter((line) => !recentTail.includes(line.id));
  const notPrevious = tail.filter((line) => line.id !== previous);
  const pool = rested.length > 0 ? rested : notPrevious.length > 0 ? notPrevious : tail;
  return mulberry32(seed).pick(pool);
}

const wire = (line: PlainLine): WireLine => ({ lineId: line.id, wireText: line.text });
const EMERGENCY_DECK_FIRST_IDS: readonly string[] = RISK_CATEGORIES
  .filter((category) => isEmergencyCategory(category) && FOLLOW_UP_DECK_BY_CATEGORY[category] === 'emergency')
  .map((category) => FIRST_LINE_ID_BY_CATEGORY[category]);

/**
 * Has this emergency category already had its `.first` line, as far as the ids show? The `.first` id itself,
 * or a line of the category's own follow-up deck: a caller that keeps only its last ten ids loses the
 * `.first` id while the person keeps disclosing, and the opening line must still not come back (R-CRISIS-TALK
 * 1). The general emergency deck is shared by three categories, so its lines count only when the ids no
 * longer show which category opened it: no `.first` line of the three is left, or follow-up lines stand
 * before the oldest one that is (so an earlier `.first` has been dropped from the list).
 */
function hasFired(category: RiskCategory, deck: FollowUpDeck, recentLineIds: readonly string[]): boolean {
  if (recentLineIds.includes(FIRST_LINE_ID_BY_CATEGORY[category])) return true;
  const prefix = FOLLOW_UP_DECKS[deck].prefix;
  const isDeckLine = (id: string): boolean => id.startsWith(prefix) && !isNeutralLine(id);
  if (deck !== 'emergency') return recentLineIds.some(isDeckLine);
  const oldestFirst = recentLineIds.findIndex((id) => EMERGENCY_DECK_FIRST_IDS.includes(id));
  return (oldestFirst === -1 ? recentLineIds : recentLineIds.slice(0, oldestFirst)).some(isDeckLine);
}

export interface FollowUpOptions {
  /** Which list `recentLineIds` is (RECENT_LINE_SCOPES, or 'either'). Default 'crisis': what the selector passes for `talk` / `chat`. */
  scope?: LineIdScope;
  /**
   * The lines of UNKNOWN_CATEGORY_LINE_IDS already given in this crisis, most recent last. Read only when the
   * list names no deck and holds none of those lines itself: the 'crisis' scope of an unknown category is []
   * on every call, so the ids alone cannot say how far the walk has come.
   */
  neutralShown?: readonly string[];
}

export interface CrisisLines {
  /** R-CRISIS-TALK (1): the line for a device lexicon hit. `recentLineIds`: the 'recent' scope (this chat session's companion line ids). */
  lineFor: CrisisLineFor;
  /**
   * R-CRISIS-TALK (3): the next follow-up line for a message with no hit while the crisis flag is set.
   * `recentLineIds`: the 'crisis' scope, `crisisScopeLineIds(session.openCrisis)`, unless `options.scope` says otherwise.
   */
  followUp(recentLineIds: readonly string[], seed: number, options?: FollowUpOptions): WireLine;
  /** The medical-routing line (10.7). */
  medicalRouting(): WireLine;
  /** The generic safe line (10.6). */
  genericSafe(): WireLine;
}

/**
 * The plain-voice selector over one set of lines. A line or deck that `plainLines` lacks is taken from
 * `bundled` (by default the bundled plain-lines.json), so no answer ever needs wording from anywhere else.
 */
export function createCrisisLines(plainLines: readonly PlainLine[], bundled: readonly PlainLine[] = BUNDLED_PLAIN_LINES): CrisisLines {
  const given = indexPlainLines(plainLines);
  const backup = bundled === BUNDLED_PLAIN_LINES ? BUNDLED_INDEX : indexPlainLines(bundled);
  const lineOf = (lineId: string): PlainLine | null => given.get(lineId) ?? backup.get(lineId);
  const byId = (lineId: string): WireLine | null => {
    const line = lineOf(lineId);
    return line === null ? null : wire(line);
  };
  const deckOf = (deck: FollowUpDeck): readonly PlainLine[] => (given.followUps(deck).length > 0 ? given.followUps(deck) : backup.followUps(deck));
  const genericSafe = (): WireLine => byId(GENERIC_SAFE_LINE_ID) ?? wire(LAST_RESORT);
  const next = (lines: readonly PlainLine[], recentLineIds: readonly string[], seed: number): WireLine | null => {
    const line = nextFollowUp(lines, recentLineIds, seed);
    return line === null ? null : wire(line);
  };
  /** The lines used while the category is unknown, in their order; a line the data lacks is left out. */
  const neutralLines = (): PlainLine[] => UNKNOWN_CATEGORY_LINE_IDS.map(lineOf).filter((line): line is PlainLine => line !== null);
  return {
    lineFor({ category, recentLineIds, seed }: { category: RiskCategory; recentLineIds: readonly string[]; seed: number }): WireLine {
      const first = byId(FIRST_LINE_ID_BY_CATEGORY[category]);
      // A category without a follow-up deck (drinking now, drink-driving, minor signal) has one line: its safety message.
      if (!isEmergencyCategory(category)) return first ?? genericSafe();
      const deck = FOLLOW_UP_DECK_BY_CATEGORY[category];
      // The first line the first time the category fires in a chat session...
      if (first !== null && !hasFired(category, deck, recentLineIds)) return first;
      // ...then that category's follow-up deck, so the same opening line is never repeated back.
      return next(deckOf(deck), recentLineIds, seed) ?? first ?? genericSafe();
    },
    followUp(recentLineIds, seed, options = {}) {
      const active = followUpDeckFor(recentLineIds, options.scope ?? 'crisis');
      const fromDeck = active === null ? null : next(deckOf(active), recentLineIds, seed);
      if (fromDeck !== null) return fromDeck;
      // The category is unknown: the neutral lines, continued from the ones the list shows or, when it shows none, from the ones the caller remembers.
      const shown = recentLineIds.some(isNeutralLine) ? recentLineIds : (options.neutralShown ?? []);
      return next(neutralLines(), shown, seed) ?? genericSafe();
    },
    medicalRouting: () => byId(MEDICAL_ROUTING_LINE_ID) ?? genericSafe(),
    genericSafe,
  };
}
