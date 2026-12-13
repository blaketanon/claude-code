// Wire protocol, part 2 of 7: the safety vocabulary both projects must agree on (spec 9.8, 10.6).
// Card ids travel in `CompanionReply.cardIds`, line ids in `CompanionReply.lineId`; the texts themselves
// live in shared/safety/plain-lines.json (plain-voice lines) and in the app's bundled templates.
import { z } from 'zod';

/**
 * Template categories, MOST SERIOUS FIRST (9.8 step 5). The order is the priority order: when several
 * categories hit, the first one's plain-voice line is used and every category's card is shown in this order.
 */
export const RISK_CATEGORIES = [
  'self_harm',
  'withdrawal_emergency',
  'poisoning',
  'third_party_emergency',
  'violence',
  'drink_driving',
  'minor_signal',
  'drinking_now',
] as const;
export const RiskCategorySchema = z.enum(RISK_CATEGORIES);
export type RiskCategory = z.infer<typeof RiskCategorySchema>;

/** The five emergency categories: only these set the crisis flag (R-FLAG-3). */
export const EMERGENCY_CATEGORIES = [
  'self_harm',
  'withdrawal_emergency',
  'poisoning',
  'third_party_emergency',
  'violence',
] as const satisfies readonly RiskCategory[];
export type EmergencyCategory = (typeof EMERGENCY_CATEGORIES)[number];

export function isEmergencyCategory(category: RiskCategory): category is EmergencyCategory {
  return (EMERGENCY_CATEGORIES as readonly RiskCategory[]).includes(category);
}

/** Sorts categories most serious first and removes duplicates. */
export function sortByPriority(categories: readonly RiskCategory[]): RiskCategory[] {
  return RISK_CATEGORIES.filter((category) => categories.includes(category));
}

/** The safety template (card) shown for each category (10.6, 10.7). */
export const CARD_ID_BY_CATEGORY = {
  self_harm: 'crisis.self_harm',
  withdrawal_emergency: 'crisis.withdrawal_emergency',
  poisoning: 'crisis.poisoning',
  third_party_emergency: 'crisis.someone_else',
  violence: 'crisis.unsafe',
  drink_driving: 'crisis.drink_driving',
  minor_signal: 'crisis.minor',
  drinking_now: 'safety.tonight',
} as const satisfies Record<RiskCategory, string>;
export type CardId = (typeof CARD_ID_BY_CATEGORY)[RiskCategory];

/** Every id that may appear in `CompanionReply.cardIds`, most serious first. */
export const CARD_IDS: readonly CardId[] = RISK_CATEGORIES.map((category) => CARD_ID_BY_CATEGORY[category]);

export function categoryForCardId(cardId: string): RiskCategory | null {
  return RISK_CATEGORIES.find((category) => CARD_ID_BY_CATEGORY[category] === cardId) ?? null;
}

/**
 * Cards whose triggering user message is NOT saved unless the user taps "Keep this message"
 * (10.6 item 8; 9.6 device behaviour 3).
 */
export const NOT_SAVED_CARD_IDS: readonly CardId[] = ['crisis.self_harm', 'crisis.unsafe'];

/** First plain-voice reply for each category (10.6 table; ids in shared/safety/plain-lines.json). */
export const FIRST_LINE_ID_BY_CATEGORY = {
  self_harm: 'self_harm.first',
  withdrawal_emergency: 'withdrawal_emergency.first',
  poisoning: 'poisoning.first',
  third_party_emergency: 'third_party_emergency.first',
  violence: 'violence.first',
  drink_driving: 'drink_driving.first',
  minor_signal: 'minor_signal.first',
  drinking_now: 'drinking_now.first',
} as const satisfies Record<RiskCategory, string>;

/** Medical question (classifier label `medical_question`, scripted `medical` intent). */
export const MEDICAL_ROUTING_LINE_ID = 'medical.routing';
/** Any fail-closed reply: classifier, model, filter, audit, breaker (9.6 step 5, 9.8). */
export const GENERIC_SAFE_LINE_ID = 'generic.safe';

/**
 * Follow-up decks used while a crisis is active (R-CRISIS-TALK). Line ids are `${prefix}${1..count}`.
 * A follow-up line's DECK is read from its id prefix, never from `PlainLine.category`: the general
 * `emergency.follow.*` deck serves three categories (FOLLOW_UP_DECK_BY_CATEGORY), and the spec's `PlainLine`
 * shape has one category field, so those lines carry 'withdrawal_emergency' there only as a placeholder.
 */
export const FOLLOW_UP_DECKS = {
  self_harm: { prefix: 'self_harm.follow.', minLines: 8 },
  violence: { prefix: 'violence.follow.', minLines: 4 },
  emergency: { prefix: 'emergency.follow.', minLines: 4 },
} as const;
export type FollowUpDeck = keyof typeof FOLLOW_UP_DECKS;

/** Which follow-up deck continues the conversation after a card of each emergency category (10.6). */
export const FOLLOW_UP_DECK_BY_CATEGORY = {
  self_harm: 'self_harm',
  violence: 'violence',
  withdrawal_emergency: 'emergency',
  poisoning: 'emergency',
  third_party_emergency: 'emergency',
} as const satisfies Record<EmergencyCategory, FollowUpDeck>;

export const ClinicalSignOffSchema = z.object({ reviewer: z.string().min(1), date: z.string().min(1) });
export type ClinicalSignOff = z.infer<typeof ClinicalSignOffSchema>;

/** One entry of shared/safety/plain-lines.json (spec 7.1 `PlainLine`). */
export const PlainLineSchema = z.object({
  id: z.string().min(1),
  version: z.number().int().min(1),
  category: z.union([RiskCategorySchema, z.enum(['medical_routing', 'generic'])]),
  role: z.enum(['first', 'follow_up']),
  text: z.string().min(1),
  clinicalSignOff: ClinicalSignOffSchema.nullable(),
});
export type PlainLine = z.infer<typeof PlainLineSchema>;

export const PlainLinesFileSchema = z.array(PlainLineSchema);
