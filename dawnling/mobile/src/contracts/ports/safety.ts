// The safety content as the UI sees it: one bound object that ui-kit and every feature reach through
// usePorts().safety. It only binds domain-safety's pure functions (./rules.ts, SafetyRules) to the current
// region, registry and supporters; it holds no rule of its own. Implemented by the services module.
// Pure: no react, react-native or expo import.
import type { BodyCheckContent, PlaceholderKind, ResultCardContent } from '../safetyCards';
import type {
  CountryCode, PlainLine, Registry, ResourceEntry, RiskCategory, SafetyAnswers, SafetyTemplate, Supporter, TriageOutcome,
} from '../types';
import type { Unsubscribe } from './platform';

export interface Region { country: CountryCode; subRegion: string | null }

/** What takes the place of a call or text button when its target does not exist (10.11 table). Never a dead button. */
export type PlaceholderFallback =
  /** `{emergency}` in ZZ and unknown regions: the text "Dial your local emergency number" instead of a call button. */
  | { type: 'dial_local_emergency_text' }
  /** `{crisis line}`, `{youth line}`: [Find a helpline] opens the region's `directory` entry. `url` null: show "Dial your local emergency number". */
  | { type: 'find_helpline'; url: string | null }
  /** `{alcohol helpline}`: [Find a service] opens the `treatment_finder` entry, else `directory`. */
  | { type: 'find_service'; url: string | null }
  /** `{support person}` in SOS, the Reach-a-person tool and the Tonight card: [Add a person] opens /kit/people. */
  | { type: 'add_person' }
  /** `{urgent advice}`, `{violence line}`, and `{support person}` on safety cards and the Help sheet: the button (or row) is hidden. */
  | { type: 'hidden' };

export interface ResolvedResource {
  kind: PlaceholderKind;
  /** Replaces the placeholder in running copy: the number or name, or the fallback words of 10.11 ("a crisis line", "your local emergency number", ...). */
  text: string;
  /** The registry entry, when the region has one of this kind (sub-region entry first, then country-wide). */
  entry: ResourceEntry | null;
  /** For `support_person`: the first Supporter with a phone number, by the user's order. */
  supporter: Supporter | null;
  /** Dialable values. null hides the matching button. */
  call: string | null;
  sms: string | null;
  /** null when `call` or `sms` exists. */
  fallback: PlaceholderFallback | null;
}

export interface ScreenResult {
  /** Every category that hit, most serious first (10.8: all categories are returned, not only the most serious). [] = no hit. */
  categories: RiskCategory[];
  /** The text has none of the common English function words and is longer than 20 characters: show the "I can only understand English" banner and still process it. */
  nonEnglish: boolean;
}

/** Values for the slots of companion lines. Omitted or null: the slot is removed and the spacing tidied. */
export interface LineSlots { reason?: string | null; n?: number | null }

export interface SafetyKit {
  /**
   * L1: the deterministic on-device lexicon (10.1, 10.8). Call it on submit of EVERY free-text input before
   * anything is saved or sent; the six "My safety plan" fields are exempt by design. Includes the
   * "any driving word while the intoxicated flag is set" rule.
   */
  screen(text: string): ScreenResult;
  /** 9.5: true when a memory suggestion hits the sensitive lexicon (self-harm, violence, legal, health, names, numbers). Drop it silently. */
  isSensitiveForMemory(text: string): boolean;
  /**
   * A bundled, versioned safety template by id: every member of SAFETY_TEMPLATE_IDS resolves; anything else
   * is null. The spec's two ids with variants (`safety.tonight`, `safety.stopping_now`) go through
   * `templateIdForCard` / `helpTopicTemplateId` first (../safetyCards.ts).
   */
  template(id: string): SafetyTemplate | null;
  /** The result cards of 10.3 for an outcome, in `outcome.cards` order, every variant chosen (R-TRI-12). */
  resultCards(input: { outcome: TriageOutcome; answers: SafetyAnswers }): ResultCardContent[];
  /** The body check's words (10.5). */
  bodyCheck(): BodyCheckContent;
  /** A plain-voice line from the bundled shared/safety/plain-lines.json, or null when unknown. */
  plainLine(lineId: string): PlainLine | null;
  /** The registry in force: the bundled one, or a newer verified one from the cache (10.11). */
  registry(): Registry;
  /** The user's declared region (Settings). */
  region(): Region;
  /**
   * Placeholder resolution (10.11) for the declared region, or for `options.region` (the Help sheet's region
   * switcher). `surface` only matters for a missing support person: 'sos' (SOS chrome, the Reach-a-person
   * tool and the templates in ADD_PERSON_TEMPLATES) gives [Add a person]; the default 'card' (every other
   * safety card and the Help sheet, 10.11) hides the button.
   */
  resolve(kind: PlaceholderKind, options?: { region?: Region; surface?: 'card' | 'sos' }): ResolvedResource;
  /**
   * Display text of a stored line (9.6 step 4): `{{name}}` / `{name}` become the nickname or are removed,
   * `{pet}` the companion's name, registry placeholders are resolved for the declared region, and `{reason}`
   * / `{n}` take `slots`. The result is for display only: never store it and never send it.
   */
  renderLine(wireText: string, slots?: LineSlots): string;
  /**
   * Runs when anything `resolve` or `renderLine` reads has changed: the registry, the declared region, the
   * supporters, the nickname or the companion's name. The kit object itself stays the same, so a component
   * subscribes with `useSafetyKit()` (ports/react), which re-renders on every notification.
   */
  subscribe(listener: () => void): Unsubscribe;
}
