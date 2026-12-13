// Line selection for the scripted companion (spec 9.10 "Line selection"): filter by constraints and flags,
// drop the last 10 used ids of the deck, pick with the seeded PRNG. Slots are never filled here: a line is
// returned exactly as authored and the UI renders it (9.6 step 4). Pure.
import { isCountedLine } from '@/content/lines';
import { RECENT_LINE_IDS_KEPT } from '@/contracts/constants';
import { charLength } from '@/contracts/generated/protocol/common';
import { mulberry32, xorSeed } from '@/contracts/ports/clock';
import type { DeckLine, Guardrails, JourneyState, Reason, Stage, TimeBucket } from '@/contracts/types';

/** Everything a line's constraints are checked against. */
export interface LineContext {
  stage: Stage;
  /** The local time of day (R-T6), for `buckets`. */
  bucket: TimeBucket;
  /** The user has at least one reason: `{reason}` lines are selectable. */
  hasReason: boolean;
  /** The number a `{n}` line would show; null in a deck that does not allow numbers. */
  n: number | null;
  /**
   * Nothing is celebrated or counted: soft landing or a gentle day (R-SL-4), and equally a crisis, the
   * intoxicated flag and a pause, which 4.7 and R-CER-2 treat alike. `not_soft_landing` lines and every
   * line that shows or spells a count are unselectable.
   */
  quiet: boolean;
  /** The lowest mood today, or a crisis: only `low_mood_ok` lines are selectable. */
  lowMood: boolean;
  /** R-REACT-1: `not_quiet_window` lines are unselectable. */
  stopPraiseBlocked: boolean;
  /** R-FLAG-2: nothing that could read as "sleep it off" (5.3 step 5), and the shortest lines in Talk. */
  intoxicated: boolean;
}

/** R-FLAG-2 "Talk uses very short lines": lines at or under this length are preferred while intoxicated. */
export const SHORT_LINE_MAX_CHARS = 60;

/**
 * Words about resting or sleeping. While the intoxicated flag is set no scripted line may read as "sleep it
 * off" (5.3 step 5 hides the "sleep" chip for the same reason), so a line that matches is not selectable then.
 */
const REST_WORDS = /\b(rest|rests|rested|resting|restful|sleep|sleeps|sleeping|asleep|nap|naps|napping|bed|bedtime|doze|drowsy|tuck in)\b/i;

const hasN = (line: DeckLine): boolean => line.text.includes('{n}');
const hasReasonSlot = (line: DeckLine): boolean => line.text.includes('{reason}');

/** May this line be shown in this context? Every constraint of 9.10, plus the stage and time-of-day limits. */
export function isEligible(line: DeckLine, context: LineContext): boolean {
  if (line.minStage !== undefined && context.stage < line.minStage) return false;
  if (line.maxStage !== undefined && context.stage > line.maxStage) return false;
  if (line.buckets !== undefined && !line.buckets.includes(context.bucket)) return false;
  const requires = line.requires ?? [];
  if ((requires.includes('reason') || hasReasonSlot(line)) && !context.hasReason) return false;
  if (requires.includes('not_soft_landing') && context.quiet) return false;
  if (requires.includes('not_quiet_window') && context.stopPraiseBlocked) return false;
  if (requires.includes('n_singular') && context.n !== 1) return false;
  if (requires.includes('n_plural') && (context.n === null || context.n < 2)) return false;
  // `{n}`: only where the deck allows a number, and never as "1 days" or "0 day".
  if (hasN(line) && (context.n === null || context.n < 1)) return false;
  // No count during soft landing, shown as `{n}` or spelt out in an `n_singular` line ("One day of that").
  if (context.quiet && isCountedLine(line)) return false;
  if (context.lowMood && !requires.includes('low_mood_ok')) return false;
  if (context.intoxicated && REST_WORDS.test(line.text)) return false;
  return true;
}

export interface PickOptions {
  /** Prefer lines of at most SHORT_LINE_MAX_CHARS characters when the deck has any (Talk while intoxicated). */
  preferShort?: boolean;
}

/**
 * One line of the deck, or null when no line of it may be shown in this context (the caller then moves to
 * its next deck). The last RECENT_LINE_IDS_KEPT ids of THIS deck in `recentLineIds` are dropped first; when
 * the usable lines are fewer than that, the window shrinks from its oldest end until one line is left, so
 * the line shown immediately before is the last one to come back.
 */
export function pickLine(
  deck: readonly DeckLine[],
  context: LineContext,
  recentLineIds: readonly string[],
  seed: number,
  options: PickOptions = {}
): DeckLine | null {
  const eligible = deck.filter((line) => isEligible(line, context));
  if (eligible.length === 0) return null;
  let pool = eligible;
  if (options.preferShort) {
    const short = eligible.filter((line) => charLength(line.text) <= SHORT_LINE_MAX_CHARS);
    if (short.length > 0) pool = short;
  }
  const deckIds = new Set(deck.map((line) => line.id));
  const lastUsed = recentLineIds.filter((id) => deckIds.has(id)).slice(-RECENT_LINE_IDS_KEPT);
  for (let dropped = 0; dropped <= lastUsed.length; dropped += 1) {
    const window = new Set(lastUsed.slice(dropped));
    const fresh = pool.filter((line) => !window.has(line.id));
    if (fresh.length > 0) return mulberry32(seed).pick(fresh);
  }
  return mulberry32(seed).pick(pool);
}

/** FNV-1a over the UTF-16 code units: a stable 32-bit hash for seeding. */
export function hash32(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * The seed of one selection: the pet's seed mixed with what distinguishes this selection from the next one
 * (the deck, the day, what has been shown so far, the text). Same input, same line, on every platform.
 */
export function selectionSeed(petSeed: number, parts: readonly (string | number)[]): number {
  return xorSeed(petSeed, hash32(parts.join('|')));
}

/** Has the user written a reason a `{reason}` line could show? */
export function hasUsableReason(reasons: readonly Reason[]): boolean {
  return reasons.some((reason) => reason.text.trim() !== '');
}

/**
 * R-REACT-1 `stopPraiseBlocked`, read from the derived flag and re-derived from the state it is defined
 * over, so that a state whose flag was not recomputed still cannot reach a praise deck: parity (a
 * withdrawal-risk user in alcohol-free, break or cut-back mode), any quiet window, and Getting-ready and
 * tracking modes.
 */
export function isStopPraiseBlocked(state: JourneyState): boolean {
  const mode = state.goal.mode;
  return (
    state.flags.stopPraiseBlocked ||
    state.flags.quietWindow ||
    mode === 'getting_ready' ||
    mode === 'tracking' ||
    (state.risk.withdrawalRisk && (mode === 'alcohol_free' || mode === 'break' || mode === 'cut_back'))
  );
}

/** The parts of a `LineContext` that come from the journey state and the guardrails derived from it. */
export function stateContext(state: JourneyState, guardrails: Guardrails): Pick<LineContext, 'stage' | 'quiet' | 'lowMood' | 'stopPraiseBlocked' | 'intoxicated'> {
  return {
    stage: state.stage,
    quiet: guardrails.softLanding || guardrails.crisisActive || guardrails.intoxicated || state.flags.paused,
    lowMood: guardrails.lowMoodCap || guardrails.crisisActive,
    stopPraiseBlocked: isStopPraiseBlocked(state),
    intoxicated: guardrails.intoxicated,
  };
}
