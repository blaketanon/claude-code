// The bundled safety content, validated once at load: templates, plain-voice lines, body check, result-card
// copy, the triage config, the registry and the small data lists. Everything user-facing lives in the JSON
// files under mobile/src/content/safety/ and shared/safety/; this file only reads them.
// Pure: no react, react-native or expo import.
import { z } from 'zod';

import ageSignalRequiredJson from '@/content/safety/age-signal-required.json';
import bodyCheckJson from '@/content/safety/body-check.json';
import pathwayJson from '@/content/safety/copy/pathway.json';
import placeholdersJson from '@/content/safety/copy/placeholders.json';
import resultCardsJson from '@/content/safety/copy/result-cards.json';
import safetyCheckJson from '@/content/safety/copy/safety-check.json';
import stoppingChoiceJson from '@/content/safety/copy/stopping-choice.json';
import lintAllowJson from '@/content/safety/lint-allow.json';
import registryJson from '@/content/safety/registry.json';
import crisisDrinkDriving from '@/content/safety/templates/crisis.drink_driving.json';
import crisisMinor from '@/content/safety/templates/crisis.minor.json';
import crisisPoisoning from '@/content/safety/templates/crisis.poisoning.json';
import crisisSelfHarm from '@/content/safety/templates/crisis.self_harm.json';
import crisisSomeoneElse from '@/content/safety/templates/crisis.someone_else.json';
import crisisUnsafe from '@/content/safety/templates/crisis.unsafe.json';
import crisisWithdrawalEmergency from '@/content/safety/templates/crisis.withdrawal_emergency.json';
import helpPregnancy from '@/content/safety/templates/help.pregnancy.json';
import helpSigns from '@/content/safety/templates/help.signs.json';
import learnFindSupport from '@/content/safety/templates/learn/find-support.json';
import learnIfSeeingADoctorIsHard from '@/content/safety/templates/learn/if-seeing-a-doctor-is-hard.json';
import learnMedicinesExist from '@/content/safety/templates/learn/medicines-exist.json';
import learnTalkingToADoctor from '@/content/safety/templates/learn/talking-to-a-doctor.json';
import safetyBeforeYouStop from '@/content/safety/templates/safety.before_you_stop.json';
import safetyBeforeYouStopAgain from '@/content/safety/templates/safety.before_you_stop_again.json';
import safetyBystander from '@/content/safety/templates/safety.bystander.json';
import stoppingNowChoseToStop from '@/content/safety/templates/safety.stopping_now.chose_to_stop.json';
import stoppingNowClinicianPlan from '@/content/safety/templates/safety.stopping_now.clinician_plan.json';
import stoppingNowLoggedNoAlcohol from '@/content/safety/templates/safety.stopping_now.logged_no_alcohol.json';
import safetyTolerance from '@/content/safety/templates/safety.tolerance.json';
import safetyTonight from '@/content/safety/templates/safety.tonight.json';
import safetyTonightWithdrawalRisk from '@/content/safety/templates/safety.tonight.withdrawal_risk.json';
import triageConfigJson from '@/content/safety/triage.config.json';
import unitsJson from '@/content/safety/units.json';
import type { PathwayCopy, SafetyCheckCopy, StoppingChoiceCopy, UnitsCopy } from '@/contracts/copy';
import { COUNTRY_CODES, JURISDICTION_PATTERN } from '@/contracts/generated/protocol/common';
import { RegistrySchema } from '@/contracts/generated/protocol/registry';
import { ClinicalSignOffSchema, PlainLinesFileSchema } from '@/contracts/generated/protocol/safety';
import plainLinesJson from '@/contracts/generated/safety/plain-lines.json';
import type { FilterAllowEntry } from '@/contracts/ports/rules';
import { BODY_CHECK_EMERGENCY_SIGNS, BODY_CHECK_MILDER_SIGNS, SAFETY_TEMPLATE_IDS } from '@/contracts/safetyCards';
import type { BodyCheckContent, PlaceholderKind, SafetyTemplateId } from '@/contracts/safetyCards';
import { SafetyTemplateSchema, TriageConfigSchema } from '@/contracts/schemas';
import type { CountryCode, PlainLine, Registry, SafetyTemplate, TriageConfig } from '@/contracts/types';

// ---------------------------------------------------------------------------------------------------
// Templates (mobile/src/content/safety/templates/**)
// ---------------------------------------------------------------------------------------------------

const TEMPLATE_FILES: readonly unknown[] = [
  crisisSelfHarm, crisisWithdrawalEmergency, crisisPoisoning, crisisSomeoneElse, crisisDrinkDriving, crisisUnsafe, crisisMinor,
  helpPregnancy, safetyBystander, helpSigns, safetyTonight, safetyTonightWithdrawalRisk, safetyBeforeYouStopAgain, safetyTolerance,
  safetyBeforeYouStop, stoppingNowChoseToStop, stoppingNowClinicianPlan, stoppingNowLoggedNoAlcohol,
  learnTalkingToADoctor, learnIfSeeingADoctorIsHard, learnMedicinesExist, learnFindSupport,
];

function loadTemplates(): Record<SafetyTemplateId, SafetyTemplate> {
  const byId = new Map<string, SafetyTemplate>();
  for (const file of TEMPLATE_FILES) {
    const template = SafetyTemplateSchema.parse(file);
    if (byId.has(template.id)) throw new Error(`safety content: two template files have the id ${template.id}`);
    byId.set(template.id, template);
  }
  const out: Partial<Record<SafetyTemplateId, SafetyTemplate>> = {};
  for (const id of SAFETY_TEMPLATE_IDS) {
    const template = byId.get(id);
    if (template === undefined) throw new Error(`safety content: no template file for ${id}`);
    out[id] = template;
  }
  if (byId.size !== SAFETY_TEMPLATE_IDS.length) throw new Error('safety content: a template file has an id that is not in SAFETY_TEMPLATE_IDS');
  return out as Record<SafetyTemplateId, SafetyTemplate>;
}

/** One template per id in SAFETY_TEMPLATE_IDS, in that order. */
export const SAFETY_TEMPLATES: Readonly<Record<SafetyTemplateId, SafetyTemplate>> = loadTemplates();

/** `SafetyKit.template`: the bundled template, or null for an id that is not a template. */
export function safetyTemplate(id: string): SafetyTemplate | null {
  return Object.hasOwn(SAFETY_TEMPLATES, id) ? SAFETY_TEMPLATES[id as SafetyTemplateId] : null;
}

// ---------------------------------------------------------------------------------------------------
// Plain-voice lines (shared/safety/plain-lines.json)
// ---------------------------------------------------------------------------------------------------

/** Every plain-voice line: first lines, follow-up decks, medical routing and the generic safe line. */
export const PLAIN_LINES: readonly PlainLine[] = PlainLinesFileSchema.parse(plainLinesJson);
const PLAIN_LINE_BY_ID = new Map(PLAIN_LINES.map((line) => [line.id, line]));
if (PLAIN_LINE_BY_ID.size !== PLAIN_LINES.length) throw new Error('safety content: duplicate plain-line id');

/** `SafetyKit.plainLine`: the bundled line, or null when the id is unknown. */
export function plainLine(lineId: string): PlainLine | null {
  return PLAIN_LINE_BY_ID.get(lineId) ?? null;
}

// ---------------------------------------------------------------------------------------------------
// Body check (10.5)
// ---------------------------------------------------------------------------------------------------

const BodyCheckSchema = z.strictObject({
  question: z.string().min(1),
  emergencySigns: z.array(z.strictObject({ id: z.enum(BODY_CHECK_EMERGENCY_SIGNS), label: z.string().min(1) })),
  milderSigns: z.array(z.strictObject({ id: z.enum(BODY_CHECK_MILDER_SIGNS), label: z.string().min(1) })),
  noneLabel: z.string().min(1),
  outcomes: z.strictObject({ emergencyTemplateId: z.enum(SAFETY_TEMPLATE_IDS), milder: z.string().min(1), none: z.string().min(1) }),
  clinicalSignOff: ClinicalSignOffSchema.nullable(),
});
export const BODY_CHECK_CONTENT: BodyCheckContent = BodyCheckSchema.parse(bodyCheckJson);

// ---------------------------------------------------------------------------------------------------
// Copy files (COPY_FILES in contracts/copy.ts) and the result-card wording
// ---------------------------------------------------------------------------------------------------

export const SAFETY_CHECK_COPY: SafetyCheckCopy = safetyCheckJson;
export const STOPPING_CHOICE_COPY: StoppingChoiceCopy = stoppingChoiceJson;
export const PATHWAY_COPY: PathwayCopy = pathwayJson;

const TitledSchema = z.strictObject({ title: z.string().min(1), body: z.string().min(1) });
const ResultCardsSchema = z.strictObject({
  green: TitledSchema,
  amber: z.strictObject({ title: z.string().min(1), lead: z.string().min(1), leadUndisclosedOnly: z.string().min(1), rest: z.string().min(1) }),
  withdrawal: z.strictObject({
    title: z.string().min(1),
    firstSentence: z.strictObject({ answers: z.string().min(1), seizures: z.string().min(1), sedatives: z.string().min(1), nonAnswers: z.string().min(1) }),
    common: z.string().min(1),
    lastLine: z.string().min(1),
  }),
  abstinenceOnly: z.strictObject({ title: z.string().min(1), body: z.string().min(1), noTargets: z.string().min(1), oneLine: z.string().min(1) }),
  pregnancy: z.strictObject({ body: z.string().min(1) }),
  urgentSameDay: z.strictObject({ title: z.string().min(1), body: z.string().min(1), lastLine: z.string().min(1) }),
  undisclosedLine: z.strictObject({ body: z.string().min(1) }),
  clinicalSignOff: ClinicalSignOffSchema.nullable(),
});
export type ResultCardsCopy = z.infer<typeof ResultCardsSchema>;
/** mobile/src/content/safety/copy/result-cards.json: the wording of 10.3, composed per outcome by `composeResultCards`. */
export const RESULT_CARDS_COPY: ResultCardsCopy = ResultCardsSchema.parse(resultCardsJson);

const PLACEHOLDER_KINDS = ['emergency', 'crisis_line', 'alcohol_helpline', 'urgent_advice', 'violence', 'youth', 'support_person'] as const satisfies readonly PlaceholderKind[];
const PlaceholdersSchema = z.strictObject({
  fallbackText: z.record(z.enum(PLACEHOLDER_KINDS), z.string().min(1)),
  clinicalSignOff: ClinicalSignOffSchema.nullable(),
});
/** The words that take a placeholder's place when it has no target (10.11 table). */
export const PLACEHOLDER_FALLBACK_TEXT: Readonly<Record<PlaceholderKind, string>> = PlaceholdersSchema.parse(placeholdersJson).fallbackText;

// ---------------------------------------------------------------------------------------------------
// Data: triage config, registry, units, age-signal list, lint allow-list
// ---------------------------------------------------------------------------------------------------

/** mobile/src/content/safety/triage.config.json: the bundled draft thresholds (R-TRI-7). `signedOffBy` is empty until gate G1. */
export const BUNDLED_TRIAGE_CONFIG: TriageConfig = TriageConfigSchema.parse(triageConfigJson);

/** mobile/src/content/safety/registry.json: the registry shipped in the app (10.11). */
export const BUNDLED_REGISTRY: Registry = RegistrySchema.parse(registryJson) as Registry;

const UnitsSchema = z.strictObject({
  status: z.string(),
  units: z.record(z.enum(COUNTRY_CODES), z.strictObject({ label: z.enum(['standard drink', 'unit']), gramsPerUnit: z.number().positive(), description: z.string().min(1) })),
  clinicalSignOff: ClinicalSignOffSchema.nullable(),
});
export type UnitDescription = z.infer<typeof UnitsSchema>['units'][CountryCode];
/** The whole file as the contract types it (`UnitsCopy` in contracts/copy.ts; COPY_FILES names that shape). */
const UNITS_FILE: UnitsCopy = UnitsSchema.parse(unitsJson);
/** mobile/src/content/safety/units.json: the one-line description of a unit shown under the S2 stepper (10.2). */
export const UNIT_DESCRIPTIONS: Readonly<Record<CountryCode, UnitDescription>> = UNITS_FILE.units;

const AgeSignalRequiredSchema = z.strictObject({
  version: z.string().min(1),
  status: z.string(),
  notes: z.array(z.string()),
  jurisdictions: z.array(z.strictObject({ code: z.string().regex(JURISDICTION_PATTERN), onUnknown: z.enum(['allow_with_typed_gate', 'block']) })),
});
export type AgeSignalJurisdiction = z.infer<typeof AgeSignalRequiredSchema>['jurisdictions'][number];
/** mobile/src/content/safety/age-signal-required.json: counsel's list (R-AGE-1, gate G2a). */
export const AGE_SIGNAL_REQUIRED: readonly AgeSignalJurisdiction[] = AgeSignalRequiredSchema.parse(ageSignalRequiredJson).jurisdictions;

const LintAllowEntrySchema = z.strictObject({
  id: z.string().min(1),
  phrases: z.array(z.string().min(1)).min(1),
  match: z.array(z.string().min(1)).min(1),
  allowedIn: z.array(z.string().min(1)).min(1),
  addedBeyondSpecTable: z.array(z.string()).optional(),
  construction: z.strictObject({
    description: z.string().min(1),
    after: z.array(z.string().min(1)).optional(),
    warning: z.array(z.string().min(1)).optional(),
    notAfter: z.array(z.string().min(1)).optional(),
    noMedicineNameOrDose: z.boolean().optional(),
  }),
});
/** One entry of `filterAllow`: `FilterAllowEntry` of contracts/ports/rules.ts, with nothing empty. */
const FilterAllowEntrySchema = z.strictObject({
  textId: z.string().min(1),
  classes: z.array(z.string().min(1)).min(1),
  reason: z.string().min(1),
});
/** mobile/src/content/safety/lint-allow.json: both lists. Exported for this module's tests of the file's shape. */
export const LintAllowFileSchema = z.strictObject({
  version: z.string().min(1),
  status: z.string(),
  notes: z.array(z.string()),
  filterAllow: z.array(FilterAllowEntrySchema),
  entries: z.array(LintAllowEntrySchema),
});
export type LintAllowEntry = z.infer<typeof LintAllowEntrySchema>;
const LINT_ALLOW_FILE = LintAllowFileSchema.parse(lintAllowJson);
/** mobile/src/content/safety/lint-allow.json `entries`: the allow-list of 11.5 for the safety-template lint. */
export const LINT_ALLOW_ENTRIES: readonly LintAllowEntry[] = LINT_ALLOW_FILE.entries;

function loadFilterAllow(entries: readonly FilterAllowEntry[]): readonly FilterAllowEntry[] {
  const seen = new Set<string>();
  for (const entry of entries) {
    // One entry per text, so that what a text may trip is read in one place.
    if (seen.has(entry.textId)) throw new Error(`safety content: two filterAllow entries name ${entry.textId}`);
    seen.add(entry.textId);
    if (new Set(entry.classes).size !== entry.classes.length) throw new Error(`safety content: filterAllow entry ${entry.textId} repeats a class`);
  }
  return entries;
}
/**
 * mobile/src/content/safety/lint-allow.json `filterAllow`: the authored texts of the general lint set that
 * may trip a class of the output filter when the content lint runs it over them, and why each is safe as
 * written. Read through `filterAllowedClasses` (./outputFilter.ts). It has no effect on model output.
 */
export const FILTER_ALLOW_ENTRIES: readonly FilterAllowEntry[] = loadFilterAllow(LINT_ALLOW_FILE.filterAllow);
