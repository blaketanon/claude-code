// The vocabulary shared by the safety content (domain-safety), the components that draw it (ui-kit) and the
// screens that handle its buttons (features): template ids, card actions, placeholders, body-check signs.
// Transcribed from spec 10.4-10.7 and 10.11. Pure: no react, react-native or expo import.
import { HELP_TOPIC_TEMPLATES, LEARN_TOPIC_TEMPLATES } from './routes';
import type { HelpTopic, KitLearnTopic } from './routes';
import type { RootGate } from './selectors';
import type { ClinicianContact, EventOf, JourneyState, ResourceKind, ResultCardId } from './types';

// ---------------------------------------------------------------------------------------------------
// Template ids (mobile/src/content/safety/templates/*.json; SafetyTemplate.id)
// ---------------------------------------------------------------------------------------------------

/**
 * Ids every module may rely on: domain-safety authors exactly one template file per id, and
 * `SafetyKit.template(id)` returns it. Variants the spec describes under one id are separate templates here:
 * the withdrawal-risk Tonight card, and the three first lines of "If you're stopping now". The spec's bare
 * `safety.stopping_now` (6.4, 10.4) is therefore NOT a template id: resolve it with `templateIdForCard` or
 * `helpTopicTemplateId`. The result cards of 10.3 are not templates either: they are composed per outcome by
 * `SafetyKit.resultCards` (their first sentence depends on the triage reasons).
 */
export const SAFETY_TEMPLATE_IDS = [
  // 10.6 crisis cards
  'crisis.self_harm',
  'crisis.withdrawal_emergency',
  'crisis.poisoning',
  'crisis.someone_else',
  'crisis.drink_driving',
  'crisis.unsafe',
  'crisis.minor',
  'help.pregnancy',
  'safety.bystander',
  /** The seven withdrawal emergency signs and the call button (/help/signs; pinned on Home during a watch). */
  'help.signs',
  // 10.7
  'safety.tonight',
  'safety.tonight.withdrawal_risk',
  'safety.before_you_stop_again',
  'safety.tolerance',
  'safety.before_you_stop',
  // 10.4 "If you're stopping now": first line by context
  'safety.stopping_now.chose_to_stop',
  'safety.stopping_now.clinician_plan',
  'safety.stopping_now.logged_no_alcohol',
  // 11.7 signposting pack (content/safety/templates/learn/*.json; category 'medical_routing')
  'learn.talking_to_a_doctor',
  'learn.if_seeing_a_doctor_is_hard',
  'learn.medicines_exist',
  'learn.find_support',
] as const;
export type SafetyTemplateId = (typeof SAFETY_TEMPLATE_IDS)[number];

/** The id the spec uses for "If you're stopping now" before its first line is chosen by context (6.4, 10.4). */
export const STOPPING_NOW_GENERIC_ID = 'safety.stopping_now';
/** A template reference as the spec writes it: a real template id, or one of the two ids that have variants. */
export type TemplateRef = SafetyTemplateId | typeof STOPPING_NOW_GENERIC_ID;

/** What decides a variant: both values come straight from `JourneyState` (`risk.withdrawalRisk`, `clinicianContact`). */
export interface TemplateContext { withdrawalRisk: boolean; clinicianContact: ClinicianContact }
export function templateContextOf(state: Pick<JourneyState, 'risk' | 'clinicianContact'>): TemplateContext {
  return { withdrawalRisk: state.risk.withdrawalRisk, clinicianContact: state.clinicianContact };
}

/** The Tonight card variant for a user (10.7): the withdrawal-risk variant whenever `risk.withdrawalRisk` is set. */
export function tonightTemplateId(withdrawalRisk: boolean): SafetyTemplateId {
  return withdrawalRisk ? 'safety.tonight.withdrawal_risk' : 'safety.tonight';
}
/** The "If you're stopping now" template for a context (10.4): three contexts share the `logged_no_alcohol` wording. */
export function stoppingNowTemplateId(context: EventOf<'stopping_now_seen'>['context']): SafetyTemplateId {
  if (context === 'chose_to_stop') return 'safety.stopping_now.chose_to_stop';
  if (context === 'clinician_plan') return 'safety.stopping_now.clinician_plan';
  return 'safety.stopping_now.logged_no_alcohol';
}
/**
 * "If you're stopping now" opened WITHOUT a stop moment (Help, a deep link, a card id): the `clinician_plan`
 * wording once clinician contact is recorded (10.4: the tap changes "a few lines of copy"), otherwise the
 * `logged_no_alcohol` wording. A screen that knows its context uses `stoppingNowTemplateId(context)` instead.
 */
export function stoppingNowReferenceTemplateId(clinicianContact: ClinicianContact): SafetyTemplateId {
  return stoppingNowTemplateId(clinicianContact === 'done' ? 'clinician_plan' : 'logged_no_alcohol');
}
/**
 * The template a card id from the wire (`CompanionReply.cardIds`), the lexicon or the spec is drawn with:
 * `safety.tonight` and `safety.stopping_now` become their variant for this user; every other id is returned
 * as it is (an unknown id stays unknown, and `SafetyKit.template` then answers null).
 */
export function templateIdForCard(cardId: string, context: TemplateContext): string {
  if (cardId === 'safety.tonight') return tonightTemplateId(context.withdrawalRisk);
  if (cardId === STOPPING_NOW_GENERIC_ID) return stoppingNowReferenceTemplateId(context.clinicianContact);
  return cardId;
}
/** The template `/help/[topic]` draws (6.4). Always a member of SAFETY_TEMPLATE_IDS. */
export function helpTopicTemplateId(topic: HelpTopic, context: TemplateContext): SafetyTemplateId {
  return templateIdForCard(HELP_TOPIC_TEMPLATES[topic], context) as SafetyTemplateId;
}
/** The template `/kit/learn/[topic]` draws for the five signposting topics (11.7). Skill cards are `content/skills/{slug}.json`. */
export function learnTopicTemplateId(topic: KitLearnTopic): SafetyTemplateId {
  return LEARN_TOPIC_TEMPLATES[topic];
}

/**
 * Every safety card's last line is fixed (10.6 item 9); the text itself ships in the content
 * (`UiKitCopy.safetyCard.lastLine`). These are not cards: the bystander sheet is read by someone else, the
 * tolerance note is one sentence inside the lapse flow, and the learn pages are reading matter.
 */
export const CARDS_WITHOUT_LAST_LINE: readonly SafetyTemplateId[] = [
  'safety.bystander', 'safety.tolerance',
  'learn.talking_to_a_doctor', 'learn.if_seeing_a_doctor_is_hard', 'learn.medicines_exist', 'learn.find_support',
];

// ---------------------------------------------------------------------------------------------------
// Placeholders (10.11)
// ---------------------------------------------------------------------------------------------------

/** What a placeholder in safety copy stands for. All but `support_person` are registry kinds. */
export type PlaceholderKind = Extract<ResourceKind, 'emergency' | 'crisis_line' | 'alcohol_helpline' | 'urgent_advice' | 'violence' | 'youth'> | 'support_person';

/** The token written in copy for each kind, e.g. "Call {emergency} now." */
export const PLACEHOLDER_TOKENS: Record<PlaceholderKind, string> = {
  emergency: '{emergency}',
  crisis_line: '{crisis line}',
  alcohol_helpline: '{alcohol helpline}',
  urgent_advice: '{urgent advice}',
  violence: '{violence line}',
  youth: '{youth line}',
  support_person: '{support person}',
};
/** A whole helpline row rendered from the registry entry (10.6 "Helpline rows"), e.g. "{crisis line row}". */
export const ROW_TOKENS: Partial<Record<PlaceholderKind, string>> = {
  crisis_line: '{crisis line row}',
  violence: '{violence line row}',
  youth: '{youth line row}',
};
/**
 * Slots of WIRE TEXT (companion lines, 9.10 and 11.1), filled at render time by `renderLine` and never stored.
 * In wire text `{{name}}` and `{name}` are the USER'S NICKNAME; in interface copy `{name}` is the companion's
 * name. The two vocabularies and the one way to fill each are WIRE_SLOTS and COPY_SLOTS in ./copy.ts.
 */
export const LINE_SLOT_TOKENS = { nameSigned: '{{name}}', name: '{name}', pet: '{pet}', reason: '{reason}', n: '{n}' } as const;

// ---------------------------------------------------------------------------------------------------
// Card actions
// ---------------------------------------------------------------------------------------------------

export type CardActionId =
  | `call:${PlaceholderKind}`
  | `text:${Extract<PlaceholderKind, 'crisis_line' | 'youth' | 'support_person'>}`
  /** [Open my safety plan] -> /kit/safety-plan */
  | 'open_safety_plan'
  /** [I'm okay - this isn't about me right now]: closes the card and clears the crisis flag at once (R-FLAG-3). */
  | 'im_okay'
  /** [Show this to someone with you] -> /help/show-someone */
  | 'show_someone'
  /** [Leave this screen]: quick exit to Home; clears the Talk input and the unsaved message. */
  | 'leave_screen'
  /** [Check in with me later]: the only thing that schedules a follow-up after a violence card (R-FLAG-4). */
  | 'check_in_later'
  | 'done'
  | 'continue'
  /** [Emergency signs] -> /help/signs */
  | 'emergency_signs'
  /** [What to say to a doctor] -> /kit/learn/talking-to-a-doctor */
  | 'doctor_script'
  /** [Retake the safety check] -> /settings/safety-check */
  | 'retake_safety_check'
  /** [I understand] */
  | 'understand'
  /** [Add a person] -> /kit/people (takes the place of a support-person button where 10.11 says so). */
  | 'add_person'
  /** [Find a helpline] / [Find a service]: the registry's directory or treatment-finder link. */
  | 'find_helpline'
  | 'find_service';

/**
 * The buttons of each template, in the spec's order (10.4, 10.6, 10.7). A `call:` or `text:` action whose
 * target does not resolve is replaced or hidden by the 10.11 rules (`ResolvedResource.fallback`); it is never
 * shown dead. Every card in the five emergency categories carries `im_okay`.
 * THIS TABLE (with RESULT_CARD_ACTIONS) IS WHAT DRAWS THE BUTTONS. `SafetyTemplate.actions` (spec 7.1,
 * `ResourceKind[]`) cannot name a button that is not a registry kind and drives nothing in the UI: a template
 * file holds in it only the registry kinds its buttons use, in this table's order, as a record for the
 * reviewer: the kind of each call or text button, and for the two link-out buttons the entry they open
 * ([Find a service]: `treatment_finder`; [Find a helpline]: `directory`). The support person is not a
 * registry kind and is never listed.
 */
export const SAFETY_CARD_ACTIONS: Record<SafetyTemplateId, readonly CardActionId[]> = {
  'crisis.self_harm': ['call:crisis_line', 'text:crisis_line', 'call:emergency', 'call:support_person', 'open_safety_plan', 'im_okay'],
  'crisis.withdrawal_emergency': ['call:emergency', 'show_someone', 'im_okay'],
  'crisis.poisoning': ['call:emergency', 'im_okay'],
  'crisis.someone_else': ['call:emergency', 'im_okay'],
  'crisis.drink_driving': ['call:support_person', 'done'],
  'crisis.unsafe': ['call:emergency', 'call:violence', 'leave_screen', 'check_in_later', 'im_okay'],
  'crisis.minor': ['call:youth', 'text:youth', 'call:emergency', 'continue'],
  'help.pregnancy': ['call:urgent_advice', 'emergency_signs', 'doctor_script'],
  'safety.bystander': [],
  'help.signs': ['call:emergency'],
  'safety.tonight': ['call:emergency', 'emergency_signs', 'call:support_person', 'done'],
  'safety.tonight.withdrawal_risk': ['call:emergency', 'emergency_signs', 'call:support_person', 'call:alcohol_helpline', 'done'],
  'safety.before_you_stop_again': ['emergency_signs'],
  'safety.tolerance': [],
  'safety.before_you_stop': ['call:alcohol_helpline', 'doctor_script', 'retake_safety_check'],
  'safety.stopping_now.chose_to_stop': ['show_someone', 'call:alcohol_helpline', 'understand'],
  'safety.stopping_now.clinician_plan': ['show_someone', 'call:alcohol_helpline', 'understand'],
  'safety.stopping_now.logged_no_alcohol': ['show_someone', 'call:alcohol_helpline', 'understand'],
  // 11.7: the pages are text; these are the only buttons their copy implies.
  'learn.talking_to_a_doctor': [],
  'learn.if_seeing_a_doctor_is_hard': ['call:alcohol_helpline'],
  'learn.medicines_exist': [],
  'learn.find_support': ['find_service', 'find_helpline'],
};
/**
 * Where an action may be shown (6.1 root gates). Safety cards and the Help sheet are drawn at every gate, but
 * an action that navigates to a route the gate does not allow, or that writes to the log, must not appear
 * there: under `/age-recheck` "nothing can be logged, typed or sent" (R-AGE-3).
 *   'always'             calls, texts, link-outs, `/help/*` pages, and buttons that only close the card;
 *   'app_or_onboarding'  routes onboarding also allows (GATE_ALLOWED_PREFIXES) and flag clearing;
 *   'app'                everything else.
 * ui-kit reads the gate with `useRootGate()` and hides what `isCardActionAvailable` refuses: never a dead button.
 */
export type ActionGate = 'always' | 'app_or_onboarding' | 'app';
export const CARD_ACTION_GATES: Record<Exclude<CardActionId, `call:${string}` | `text:${string}`>, ActionGate> = {
  open_safety_plan: 'app',
  im_okay: 'app_or_onboarding',
  show_someone: 'always',
  leave_screen: 'app',
  check_in_later: 'app',
  done: 'always',
  continue: 'always',
  emergency_signs: 'always',
  doctor_script: 'app_or_onboarding',
  retake_safety_check: 'app',
  understand: 'always',
  add_person: 'app_or_onboarding',
  find_helpline: 'always',
  find_service: 'always',
};
/** The Help sheet's rows beyond the first view (6.1, R-BC-3, 10.13): the body check writes an event, the report is typed and sent. */
export const HELP_ROW_GATES = { regionSwitcher: 'always', bodyCheck: 'app_or_onboarding', reportProblem: 'app', retakeSafetyCheck: 'app' } as const satisfies Record<string, ActionGate>;
export function isAvailableAtGate(requirement: ActionGate, gate: RootGate): boolean {
  if (requirement === 'always') return true;
  return gate === 'app' || (requirement === 'app_or_onboarding' && gate === 'onboarding');
}
export function isCardActionAvailable(action: CardActionId, gate: RootGate): boolean {
  if (action.startsWith('call:') || action.startsWith('text:')) return true;
  return isAvailableAtGate(CARD_ACTION_GATES[action as keyof typeof CARD_ACTION_GATES], gate);
}

/** Buttons of the withdrawal and urgent-same-day result cards (10.3). */
export const WITHDRAWAL_RESULT_CARD_ACTIONS: readonly CardActionId[] = ['call:alcohol_helpline', 'doctor_script', 'emergency_signs', 'show_someone'];
/** Buttons of each result card (10.3): the amber card links to the emergency signs; the others have none. */
export const RESULT_CARD_ACTIONS: Record<ResultCardId, readonly CardActionId[]> = {
  urgent_same_day: WITHDRAWAL_RESULT_CARD_ACTIONS,
  withdrawal: WITHDRAWAL_RESULT_CARD_ACTIONS,
  pregnancy: [],
  abstinence_only: [],
  amber: ['emergency_signs'],
  green: [],
  undisclosed_line: [],
};

/**
 * One result card of 10.3 as composed for a given outcome (R-TRI-12): the reason-specific first sentence of
 * the withdrawal card, the "only reason is undisclosed" amber wording, the one-line form of `abstinence_only`
 * under another card. Built by `safetyRules.composeResultCards` / `SafetyKit.resultCards`; drawn by ui-kit's
 * SafetyTemplateView on the safety surface. All wording is [DRAFT-CLIN], exactly as the spec gives it.
 */
export interface ResultCardContent {
  id: ResultCardId;
  /** null for a one-line card (`undisclosed_line`, and `abstinence_only` in its one-line form). */
  title: string | null;
  /** Paragraphs in order, placeholders unresolved. */
  body: string[];
  /** RESULT_CARD_ACTIONS[id]. */
  actions: readonly CardActionId[];
  /** The withdrawal and urgent cards end with "You can keep using everything here while you arrange that."; null elsewhere. */
  lastLine: string | null;
}
/** Buttons under a body check with a milder sign (10.5). */
export const BODY_CHECK_MILDER_ACTIONS: readonly CardActionId[] = ['call:urgent_advice', 'emergency_signs'];
/**
 * Templates on which a missing support person becomes [Add a person] instead of being hidden (10.7
 * "[Call {support person}] (or [Add a person])"). The other places that pass `surface: 'sos'` to
 * `SafetyKit.resolve` are SOS chrome, the Reach-a-person tool and the first view of the Help sheet (6.1).
 */
export const ADD_PERSON_TEMPLATES: readonly SafetyTemplateId[] = ['safety.tonight', 'safety.tonight.withdrawal_risk'];

// ---------------------------------------------------------------------------------------------------
// Body check (10.5)
// ---------------------------------------------------------------------------------------------------

/** Emergency signs (tick list), in the spec's order. Any one -> the withdrawal-emergency card. */
export const BODY_CHECK_EMERGENCY_SIGNS = ['seizure', 'seeing_or_hearing_things', 'confused', 'shaking_badly', 'fever', 'heart_racing', 'being_sick_repeatedly'] as const;
/** Milder signs (tick list). Any one -> "Please contact {urgent advice} today." */
export const BODY_CHECK_MILDER_SIGNS = ['bit_shaky', 'sweaty', 'feeling_sick', 'very_anxious', 'cant_sleep'] as const;
export type BodyCheckEmergencySign = (typeof BODY_CHECK_EMERGENCY_SIGNS)[number];
export type BodyCheckMilderSign = (typeof BODY_CHECK_MILDER_SIGNS)[number];
export type BodyCheckSign = BodyCheckEmergencySign | BodyCheckMilderSign;
export type BodyCheckOutcome = 'emergency' | 'milder' | 'none';

/** 10.5 outcome table: any emergency sign wins; otherwise any milder sign; otherwise none. The one definition (ui-kit's form and the rules both use it). */
export function bodyCheckOutcome(ticked: readonly BodyCheckSign[]): BodyCheckOutcome {
  if (ticked.some((sign) => (BODY_CHECK_EMERGENCY_SIGNS as readonly string[]).includes(sign))) return 'emergency';
  if (ticked.some((sign) => (BODY_CHECK_MILDER_SIGNS as readonly string[]).includes(sign))) return 'milder';
  return 'none';
}
/** The two booleans `commands.recordBodyCheck` takes for a set of ticked signs (the log never holds which sign). */
export function bodyCheckEventFlags(ticked: readonly BodyCheckSign[]): { emergencySign: boolean; milderSign: boolean } {
  return {
    emergencySign: ticked.some((sign) => (BODY_CHECK_EMERGENCY_SIGNS as readonly string[]).includes(sign)),
    milderSign: ticked.some((sign) => (BODY_CHECK_MILDER_SIGNS as readonly string[]).includes(sign)),
  };
}

/**
 * The words of the body check, authored by domain-safety as mobile/src/content/safety/body-check.json and
 * handed to ui-kit's BodyCheckForm. All of it is [DRAFT-CLIN].
 */
export interface BodyCheckContent {
  /** "Quick body check. Any of these right now?" */
  question: string;
  emergencySigns: { id: BodyCheckEmergencySign; label: string }[];
  milderSigns: { id: BodyCheckMilderSign; label: string }[];
  /** [None of these] */
  noneLabel: string;
  /** The response to each outcome: a template id for 'emergency' (crisis.withdrawal_emergency), copy for the others. */
  outcomes: { emergencyTemplateId: SafetyTemplateId; milder: string; none: string };
  clinicalSignOff: { reviewer: string; date: string } | null;
}
