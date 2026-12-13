// Spec 7.1, "memory and chat (device only)".
import type { Id, IsoInstant, LocalDay } from './primitives';

// ---------- memory and chat (device only) ----------
export type FactCategory = 'trigger' | 'what_helps' | 'win' | 'goal' | 'preference' | 'person_role' | 'open_thread';
export interface PinnedFact { id: Id; category: FactCategory; text: string /* <= 160 */;
  source: 'user' | 'ai_suggested_user_confirmed'; createdAt: IsoInstant; expiresOn: LocalDay | null }
export interface MemoryState { facts: PinnedFact[] /* <= 20 */; pending: { category: FactCategory; text: string; replyId: string }[] }
export type UiIntent = 'none' | 'offer_breathing' | 'offer_sos' | 'offer_reasons' | 'offer_reach_out'
  | 'offer_plan' | 'offer_checkin' | 'offer_safety_plan';
export type ChatTurn =
  | { id: Id; at: IsoInstant; role: 'user'; text: string /* as typed */;
      localOnly: boolean;      // true when a device lexicon hit answered it: never sent, never replayed
      kept: boolean }          // false = held in memory for the open screen only and never written to dl/chat (10.6, disclosures)
  | { id: Id; at: IsoInstant; role: 'companion';
      wireText: string;        // EXACTLY the line the server signed (or the bundled line for scripted / local template turns):
                               // placeholders such as {{name}} and {emergency} unresolved, never substituted, never trimmed.
                               // This is the only text that is stored and the only text ever replayed.
      origin: 'ai' | 'template' | 'scripted'; lineId: string | null;   // lineId: plain-lines.json / deck id for template and scripted turns
      replyId: string | null; sig: string | null;
      intent: UiIntent; cardIds: string[]; reported: boolean };
// Display text is derived at render time by renderLine(wireText, { nickname, registry }) and is never stored.
export interface DeferredNote { wireText: string; replyId: string; sig: string; createdAt: IsoInstant; validUntil: IsoInstant; logSeqAtCreation: number }
