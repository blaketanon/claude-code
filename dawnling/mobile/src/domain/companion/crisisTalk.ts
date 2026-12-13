// R-CRISIS-TALK (spec 10.6): which plain-voice line answers a message while a crisis is active. Pure.
//
// Every text comes from the plain-voice lines handed in as data (shared/safety/plain-lines.json, owned by
// domain-safety); this file holds ids and order only. A conversation never runs dry: when a follow-up deck
// has been walked once it continues through its lines 3 onward, seeded, never repeating the line shown
// immediately before, for as long as the person keeps writing.
import {
  FIRST_LINE_ID_BY_CATEGORY, FOLLOW_UP_DECKS, FOLLOW_UP_DECK_BY_CATEGORY, GENERIC_SAFE_LINE_ID, MEDICAL_ROUTING_LINE_ID, RISK_CATEGORIES,
  isEmergencyCategory,
} from '@/contracts/generated/protocol/safety';
import { mulberry32 } from '@/contracts/ports/clock';
import type { CrisisLineFor } from '@/contracts/ports/rules';
import type { FollowUpDeck, PlainLine, RiskCategory } from '@/contracts/types';

/** A line as it is stored in a companion turn: the id and the exact text, placeholders unresolved. */
export interface WireLine { lineId: string; wireText: string }

const FOLLOW_UP_DECK_NAMES = Object.keys(FOLLOW_UP_DECKS) as FollowUpDeck[];
/** The deck used when nothing in the chat says which card opened the crisis: its lines fit every emergency card. */
export const DEFAULT_FOLLOW_UP_DECK: FollowUpDeck = 'emergency';
/** R-CRISIS-TALK (4): once a deck has been walked, selection continues through its lines from this one on. */
const EXHAUSTED_FROM_LINE = 3;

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

/** The follow-up deck a crisis line belongs to or opens, or null for any other id. */
export function followUpDeckOfLine(lineId: string): FollowUpDeck | null {
  for (const deck of FOLLOW_UP_DECK_NAMES) if (lineId.startsWith(FOLLOW_UP_DECKS[deck].prefix)) return deck;
  const category = RISK_CATEGORIES.find((item) => FIRST_LINE_ID_BY_CATEGORY[item] === lineId);
  return category !== undefined && isEmergencyCategory(category) ? FOLLOW_UP_DECK_BY_CATEGORY[category] : null;
}

/**
 * "The follow-up deck named by the latest crisis line id in `recentLineIds`" (contracts, R-CRISIS-TALK 3):
 * the deck of the category that opened the crisis, as far as this chat shows it.
 */
export function activeFollowUpDeck(recentLineIds: readonly string[]): FollowUpDeck {
  for (let i = recentLineIds.length - 1; i >= 0; i -= 1) {
    const deck = followUpDeckOfLine(recentLineIds[i]);
    if (deck !== null) return deck;
  }
  return DEFAULT_FOLLOW_UP_DECK;
}

/**
 * The next line of a follow-up deck (R-CRISIS-TALK 3 and 4), given the ids already shown (most recent last).
 * Works from the ids alone, so it gives the same answer whether the caller keeps every id of the session or
 * only the latest of each (`rememberLine`).
 *   - While the deck is being walked for the first time: the line after the latest one used.
 *   - After that: lines 3 onward, picked with the seeded PRNG among those not used most recently (the more
 *     recent half is set aside), so no line follows itself and the deck never restarts at line 1.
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

  const tail = lines.length >= EXHAUSTED_FROM_LINE ? lines.slice(EXHAUSTED_FROM_LINE - 1) : lines;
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

export interface CrisisLines {
  /** R-CRISIS-TALK (1): the line for a device lexicon hit. */
  lineFor: CrisisLineFor;
  /** R-CRISIS-TALK (3): the next follow-up line for a message with no hit while the crisis flag is set. */
  followUp(recentLineIds: readonly string[], seed: number): WireLine;
  /** The medical-routing line (10.7), or the fallback when the data lacks it. */
  medicalRouting(): WireLine;
  /** The generic safe line (10.6), or the fallback when the data lacks it. */
  genericSafe(): WireLine;
}

/**
 * The plain-voice selector over one set of lines. `fallback` is returned only when the data has no usable
 * line at all (an empty or incomplete plain-lines file), so that a crisis message is never left unanswered.
 */
export function createCrisisLines(plainLines: readonly PlainLine[], fallback: WireLine): CrisisLines {
  const index = indexPlainLines(plainLines);
  const byId = (lineId: string): WireLine | null => {
    const line = index.get(lineId);
    return line === null ? null : wire(line);
  };
  const genericSafe = (): WireLine => byId(GENERIC_SAFE_LINE_ID) ?? fallback;
  const fromDeck = (deck: FollowUpDeck, recentLineIds: readonly string[], seed: number): WireLine | null => {
    const next = nextFollowUp(index.followUps(deck), recentLineIds, seed);
    return next === null ? null : wire(next);
  };
  return {
    lineFor({ category, recentLineIds, seed }: { category: RiskCategory; recentLineIds: readonly string[]; seed: number }): WireLine {
      const firstId = FIRST_LINE_ID_BY_CATEGORY[category];
      const first = byId(firstId);
      // The first line the first time the category fires in a chat session...
      if (first !== null && !recentLineIds.includes(firstId)) return first;
      // ...then that category's follow-up deck, so the same opening line is never repeated back.
      if (isEmergencyCategory(category)) {
        const next = fromDeck(FOLLOW_UP_DECK_BY_CATEGORY[category], recentLineIds, seed);
        if (next !== null) return next;
      }
      // A category without a follow-up deck (drinking now, drink-driving, minor signal) has one line: its safety message.
      return first ?? genericSafe();
    },
    followUp(recentLineIds, seed) {
      const active = activeFollowUpDeck(recentLineIds);
      return fromDeck(active, recentLineIds, seed) ?? fromDeck(DEFAULT_FOLLOW_UP_DECK, recentLineIds, seed) ?? genericSafe();
    },
    medicalRouting: () => byId(MEDICAL_ROUTING_LINE_ID) ?? genericSafe(),
    genericSafe,
  };
}
