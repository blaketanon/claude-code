// The offline scripted companion (spec 9.10): a `CompanionPort` with no I/O. It is the default product
// everywhere and the fallback for every AI failure, so it answers every moment and never rejects.
//
// It derives the guardrails itself (R-GUARD-1..6) and obeys them exactly as the AI path must; it selects a
// line and returns it with its slots unresolved (rendering happens in the UI, 9.6 step 4). No wording lives
// here: character lines come from content/lines, plain-voice lines from the data handed in.
import { SHARED_DECKS, SPECIES_DECKS } from '@/content/lines';
import type { SharedDeckName, SpeciesDeckName } from '@/content/lines';
import { SCRIPTED_MOMENT_FOR_WIRE } from '@/contracts/constants';
import type { ScriptedTalkIntent } from '@/contracts/constants';
import { isEvaluatedCutBack } from '@/contracts/ports/rules';
import type { CreateScriptedCompanion, CrisisLineFor } from '@/contracts/ports/rules';
import type { CompanionInput, CompanionOutput, DeckLine, Guardrails, JourneyState, PlainLine, ScriptedMoment, UiIntent } from '@/contracts/types';

import { createCrisisLines } from './crisisTalk';
import type { CrisisLines, WireLine } from './crisisTalk';
import { matchTalkIntent } from './intents';
import { hasUsableReason, isStopPraiseBlocked, pickLine, selectionSeed, stateContext } from './select';
import type { LineContext } from './select';
import { deriveGuardrails, timeBucketAt } from './stateNote';

type SpokenMoment = Exclude<ScriptedMoment, 'talk'>;
type DeckRef = { shared: false; name: SpeciesDeckName } | { shared: true; name: SharedDeckName };
const own = (name: SpeciesDeckName): DeckRef => ({ shared: false, name });
const shared = (name: SharedDeckName): DeckRef => ({ shared: true, name });

/**
 * `CompanionInput.text` for the moment `craving_end` when the urge is as strong as before (3.3 step 5): the
 * engine then answers from the "still loud" lines. Any other text gets a line that is true either way.
 */
export const CRAVING_STILL_STRONG = 'still_strong';

const CHECK_IN_MOMENTS: readonly SpokenMoment[] = ['checkin_af', 'checkin_on_plan', 'checkin_drank', 'checkin_over_plan', 'checkin_logged'];
/** Wire moments whose reply may carry no offer (9.3 "Moments"). */
const NO_OFFER_MOMENTS: readonly CompanionInput['moment'][] = ['arrival_note', 'weekly_postcard'];

/** The offer chip each scripted Talk intent attaches unless the line names its own (9.10). */
const TALK_OFFER: Partial<Record<ScriptedTalkIntent, UiIntent>> = {
  medical: 'offer_reach_out',
  rationalisation: 'offer_breathing',
  craving: 'offer_sos',
  lapse: 'offer_checkin',
  low: 'offer_reach_out',
};

const isAbstinenceMode = (state: JourneyState): boolean => state.goal.mode === 'alcohol_free' || state.goal.mode === 'break';

function scriptedMomentOf(moment: CompanionInput['moment']): ScriptedMoment {
  if (moment === 'chat' || moment === 'arrival_note' || moment === 'weekly_postcard') return SCRIPTED_MOMENT_FOR_WIRE[moment];
  return moment;
}

/**
 * The number a `{n}` line of this moment shows: confirmed days in a row for `milestone` (on-plan days in an
 * evaluated cut-back plan), show-up days for `trail_unlock`, null everywhere else. The engine uses it for
 * `n_singular` / `n_plural`; the UI passes the same number to `renderLine`.
 */
export function slotNumberFor(moment: CompanionInput['moment'], journey: JourneyState): number | null {
  if (moment === 'milestone') {
    return isEvaluatedCutBack(journey.goal, journey.risk.withdrawalRisk) ? journey.onPlanRun : journey.completedStretchDays;
  }
  if (moment === 'trail_unlock') return journey.showUpDays;
  return null;
}

/** The decks to try for a moment, in order. While praise is blocked every check-in moment is the honest-logging deck (R-REACT-1). */
function decksForMoment(moment: SpokenMoment, blocked: boolean, text: string): DeckRef[] {
  switch (moment) {
    case 'checkin_af':
    case 'checkin_on_plan':
    case 'checkin_drank':
    case 'checkin_over_plan':
      return blocked ? [own('checkin_logged')] : [own(moment), own('checkin_logged')];
    case 'craving_end':
      return text.trim() === CRAVING_STILL_STRONG ? [own('craving_end_still'), own('craving_end')] : [own('craving_end')];
    // A stretch that may not be celebrated still gets its keepsake, with the one neutral line (R-KEEP-2, R-SL-4).
    case 'milestone':
      return [own('milestone'), shared('quiet_keepsake')];
    case 'session_disclosure':
      return [shared('session_disclosure')];
    default:
      return [own(moment)];
  }
}

/** The decks to try for a scripted Talk intent, in order; the `unknown` deck is always last. */
function decksForTalk(intent: ScriptedTalkIntent, journey: JourneyState, guardrails: Guardrails, blocked: boolean): DeckRef[] {
  const unknown = shared('talk_unknown');
  switch (intent) {
    case 'rationalisation':
      return [own('talk_rationalisation'), unknown];
    case 'craving':
      return [own('talk_craving'), unknown];
    // A drink is a lapse only where an alcohol-free day is the goal and parity does not hold (5.3); elsewhere it is thanked as honest logging.
    case 'lapse':
      return [own(isAbstinenceMode(journey) && !blocked ? 'checkin_drank' : 'checkin_logged'), own('checkin_logged'), unknown];
    case 'low':
      return [own('talk_low'), unknown];
    // "Scripted Talk obeys the same guardrails as the AI path": no praise for a stop where it is blocked or the moment is quiet.
    case 'win': {
      const toldMe = shared(journey.risk.withdrawalRisk ? 'talk_told_me_withdrawal' : 'talk_told_me');
      const noPraise = guardrails.noQuitCelebration || blocked || guardrails.softLanding || guardrails.intoxicated;
      return noPraise ? [toldMe, unknown] : [own('talk_win'), toldMe, unknown];
    }
    case 'thanks':
      return [own('talk_thanks'), unknown];
    case 'goodbye':
      return [own('talk_goodbye'), unknown];
    case 'greeting':
      return [own('talk_greeting'), unknown];
    default:
      return [unknown];
  }
}

function output(line: { id: string; text: string }, origin: 'scripted' | 'template', intent: UiIntent): CompanionOutput {
  return { wireText: line.text, origin, lineId: line.id, intent, memoryCandidate: null, cardIds: [], replyId: null, sig: null };
}

/** The line used when the plain-voice data has nothing usable: bundled, species-neutral, never from the character decks. */
const PLAIN_FALLBACK: WireLine = { lineId: SHARED_DECKS.plain_fallback[0].id, wireText: SHARED_DECKS.plain_fallback[0].text };

/** The plain-voice selector over a set of plain-voice lines (R-CRISIS-TALK), with the bundled last-resort line. */
export function crisisLinesFrom(plainLines: readonly PlainLine[]): CrisisLines {
  return createCrisisLines(plainLines, PLAIN_FALLBACK);
}

// `CrisisLineFor` takes no plain-voice lines, and this module may not import domain-safety's file (same
// wave). The lines the scripted companion was last created with are therefore kept for it: the composition
// root builds the engine once, before any chat turn. Until then only the bundled last-resort line exists.
let registered: CrisisLines = crisisLinesFrom([]);

/** R-CRISIS-TALK (1) for a device lexicon hit, over the plain-voice lines of the latest `createScriptedCompanion` call. */
export const crisisLineFor: CrisisLineFor = (input) => registered.lineFor(input);

export const createScriptedCompanion: CreateScriptedCompanion = (deps) => {
  const crisis = crisisLinesFrom(deps.plainLines);
  if (deps.plainLines.length > 0) registered = crisis;

  /** A plain-voice line is a template turn; the bundled last-resort line is an ordinary scripted one. */
  const plain = (line: WireLine, intent: UiIntent): CompanionOutput =>
    output({ id: line.lineId, text: line.wireText }, line.lineId === PLAIN_FALLBACK.lineId ? 'scripted' : 'template', intent);

  const answer = (input: CompanionInput): CompanionOutput => {
    const { journey, pet, recentLineIds } = input;
    const moment = scriptedMomentOf(input.moment);
    const now = deps.clock.now();
    const guardrails = deriveGuardrails(journey, now, deps.today());
    const blocked = isStopPraiseBlocked(journey);
    const context: LineContext = {
      ...stateContext(journey, guardrails),
      bucket: timeBucketAt(now, deps.timeZone.offsetMinutes(now)),
      hasReason: hasUsableReason(input.reasons),
      n: slotNumberFor(moment, journey),
    };
    const latest = recentLineIds[recentLineIds.length - 1] ?? '';
    const seedFor = (deck: string): number => selectionSeed(pet.seed, [deck, journey.today, recentLineIds.length, latest, input.text]);
    const pickFrom = (refs: readonly DeckRef[], preferShort: boolean): DeckLine | null => {
      for (const ref of refs) {
        const deck = ref.shared ? SHARED_DECKS[ref.name] : SPECIES_DECKS[pet.species][ref.name];
        const line = pickLine(deck, context, recentLineIds, seedFor(ref.name), { preferShort });
        if (line !== null) return line;
      }
      return null;
    };

    if (moment === 'talk') {
      // While a crisis is active the character decks are not used: identity and medical questions keep their
      // fixed answers, and everything else gets the next line of the follow-up deck (R-CRISIS-TALK 3, 4, 6).
      const intent = matchTalkIntent(input.text, guardrails.crisisActive ? ['identity', 'medical'] : undefined);
      if (intent === 'identity') return output(SHARED_DECKS.identity[0], 'scripted', 'none');
      if (intent === 'medical') return plain(crisis.medicalRouting(), TALK_OFFER.medical ?? 'none');
      if (guardrails.crisisActive) return plain(crisis.followUp(recentLineIds, seedFor('crisis')), 'none');
      // R-FLAG-2: very short lines while the person may have been drinking just now.
      const line = pickFrom(decksForTalk(intent, journey, guardrails, blocked), guardrails.intoxicated);
      return line === null ? plain(crisis.genericSafe(), 'none') : output(line, 'scripted', line.intent ?? TALK_OFFER[intent] ?? 'none');
    }

    // R-REACT-3: while a crisis card is active a check-in gets the plain acknowledgement, not a pet line.
    if (guardrails.crisisActive && CHECK_IN_MOMENTS.includes(moment)) return output(SHARED_DECKS.logged[0], 'scripted', 'none');
    // R-CRISIS-TALK (5), R-USE-4: no wind-down line during a crisis. The caller should not ask for one then;
    // if it does, the conversation simply gets its next plain-voice line and nothing suggests leaving.
    if (guardrails.crisisActive && moment === 'wind_down') return plain(crisis.followUp(recentLineIds, seedFor('crisis')), 'none');

    const line = pickFrom(decksForMoment(moment, blocked, input.text), false);
    if (line !== null) return output(line, 'scripted', NO_OFFER_MOMENTS.includes(input.moment) ? 'none' : (line.intent ?? 'none'));
    // No line of the moment's decks may be shown in this state. The content tests keep this unreachable.
    if (CHECK_IN_MOMENTS.includes(moment)) return output(SHARED_DECKS.logged[0], 'scripted', 'none');
    return plain(crisis.genericSafe(), 'none');
  };

  return {
    reply(input) {
      try {
        return Promise.resolve(answer(input));
      } catch {
        // Never a blank bubble, an error bubble or a rejected promise (9.6 step 6).
        const inCrisis = input.journey?.flags?.crisisActiveUntil != null;
        return Promise.resolve(inCrisis ? plain(crisis.genericSafe(), 'none') : output(SHARED_DECKS.talk_unknown[0], 'scripted', 'none'));
      }
    },
  };
};
