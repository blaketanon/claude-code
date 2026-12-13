// Spec 7.1, "user content (device only)".
import type { TriggerTag } from './checkin';
import type { KeepsakeText } from './pet';
import type { Id, IsoInstant, LocalDay } from './primitives';

// ---------- user content (device only) ----------
export interface Reason { id: Id; text: string /* verbatim, <= 280 */; createdAt: IsoInstant }
export interface IfThenPlan { id: Id; trigger: TriggerTag; ifText: string; thenText: string;
  tonightFor: LocalDay | null; createdAt: IsoInstant; active: boolean }
export interface Supporter { id: Id; label: string /* role, e.g. "my sister" */; phone: string | null; prefers: 'call' | 'text' } // never sent anywhere
export interface SafetyPlan { warningSigns: string; thingsThatHelp: string; peopleToBeAround: string;
  peopleToAsk: string; numbersToCall: string; saferTonight: string; updatedAt: IsoInstant }
export interface JournalNote { id: Id; at: IsoInstant; text: string /* <= 280 */ }
export interface Reflection { id: Id; weekOf: LocalDay; helped: string | null; hard: string | null; tryNext: string | null; postcardKeepsakeId: Id;
  summary: { text: string; origin: 'scripted' | 'ai'; replyId: string | null } }   // origin 'ai' => "AI" tag + report control wherever shown
export interface UserContent { reasons: Reason[] /* <= 5 */; plans: IfThenPlan[]; supporters: Supporter[] /* <= 3 */;
  safetyPlan: SafetyPlan | null; notes: JournalNote[]; reflections: Reflection[];
  keepsakeTexts: Record<string /* keepsake Id */, KeepsakeText>; reportIds: string[] }
