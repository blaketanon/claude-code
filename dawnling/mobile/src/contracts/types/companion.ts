// Spec 9.10: the port the remote client and the offline scripted companion both implement, exactly as specified.
import type { Moment } from '../generated/protocol/companion';
import type { TimeBucket } from '../generated/protocol/common';
import type { Reason } from './content';
import type { JourneyState } from './journey';
import type { FactCategory, UiIntent } from './memory';
import type { Pet, Stage } from './pet';

export interface CompanionPort { reply(input: CompanionInput): Promise<CompanionOutput> }
export interface CompanionInput { moment: Moment | ScriptedMoment; text: string; journey: JourneyState; pet: Pet;
  reasons: Reason[]; recentLineIds: string[] }
export interface CompanionOutput { wireText: string; origin: 'ai' | 'template' | 'scripted'; lineId: string | null;
  intent: UiIntent; memoryCandidate: { category: FactCategory; text: string } | null;
  cardIds: string[]; replyId: string | null; sig: string | null }   // wireText keeps placeholders; rendering happens in the UI (9.6 step 4)
export type ScriptedMoment = 'first_meeting' | 'arrival' | 'checkin_af' | 'checkin_on_plan' | 'checkin_drank'
  | 'checkin_over_plan' | 'checkin_logged' | 'craving_start' | 'craving_end' | 'milestone' | 'trail_unlock'
  | 'return' | 'goodbye' | 'postcard' | 'wind_down' | 'session_disclosure' | 'talk';

// ---------- line decks (9.10 "Line selection": mobile/src/content/lines/{species}/{moment}.json) ----------
export type DeckConstraint = 'reason' | 'not_soft_landing' | 'low_mood_ok' | 'not_quiet_window' | 'n_singular' | 'n_plural';
export interface DeckLine { id: string; text: string; minStage?: Stage; maxStage?: Stage; buckets?: TimeBucket[];
  requires?: DeckConstraint[]; intent?: UiIntent }
