// INTEGRATION (wave 1, across modules): everything the contracts NAME exists in the content and validates.
// The contracts were frozen before the content was written, and each module checked its own half. This file
// holds the two halves together: every template id, plain-line id, copy file and deck the contracts name is
// there, is the thing the contract says it is, and is reachable through the module that bundles it; and what
// contracts/README.md ("Wave 1 as built") tells a later wave to import really is exported from that place.
import * as fs from 'node:fs';
import * as path from 'node:path';

import * as contentCopy from '@/content/copy';
import * as contentDiary from '@/content/diary';
import * as contentFound from '@/content/found';
import * as contentLines from '@/content/lines';
import { SHARED_DECKS, SPECIES_DECKS, allDecks } from '@/content/lines';
import * as contentMilestones from '@/content/milestones';
import * as contentNotifications from '@/content/notifications';
import { NOTIFICATION_DECK } from '@/content/notifications';
import * as contentSafetySigned from '@/content/safety/registry.signed';
import * as contentSkills from '@/content/skills';
import {
  DECK_CONSTRAINT_MEANINGS, DECK_MIN_LINES, DIARY, FOUND_OBJECTS, MIN_VIGNETTES_PER_SPECIES, NOT_QUIET_WINDOW_DECKS, SAFETY_LINT_FILE_IDS, SCRIPTED_MOMENTS,
  SCRIPTED_TALK_INTENTS, SPECIES_ORDER, TRAIL_STRUCTURES, UNIT_SYSTEMS, UNLOCK_LIST, VIGNETTE_PROPS, VIGNETTE_SPOT_COUNT, WEARABLE_PLACE,
} from '@/contracts/constants';
import { COPY_FILES, COPY_SLOTS, WIRE_SLOTS, slotsOf } from '@/contracts/copy';
import { DEFAULT_NOTIFICATION_PREFS } from '@/contracts/defaults';
import { COUNTRY_CODES, UI_INTENTS } from '@/contracts/generated/protocol/common';
import { RETENTION_MODES } from '@/contracts/generated/protocol/config';
import { RegistrySchema, registryProblems } from '@/contracts/generated/protocol/registry';
import { runParityFixtures } from '@/contracts/generated/safety/engine/parity';
import {
  CARD_IDS, FIRST_LINE_ID_BY_CATEGORY, FOLLOW_UP_DECKS, GENERIC_SAFE_LINE_ID, MEDICAL_ROUTING_LINE_ID, PlainLinesFileSchema, RISK_CATEGORIES,
} from '@/contracts/generated/protocol/safety';
import { FAKE_KIT_COPY } from '@/contracts/ports/fakes/copy';
import { HELP_TOPICS, HELP_TOPIC_TEMPLATES, KIT_LEARN_TOPICS, LEARN_TOPIC_TEMPLATES, SAFETY_STEPS, SKILL_CARDS } from '@/contracts/routes';
import {
  ADD_PERSON_TEMPLATES, BODY_CHECK_EMERGENCY_SIGNS, BODY_CHECK_MILDER_SIGNS, CARDS_WITHOUT_LAST_LINE, PLACEHOLDER_TOKENS, ROW_TOKENS, SAFETY_CARD_ACTIONS,
  SAFETY_TEMPLATE_IDS, helpTopicTemplateId, learnTopicTemplateId, templateIdForCard,
} from '@/contracts/safetyCards';
import type { PlaceholderKind, TemplateContext } from '@/contracts/safetyCards';
import { SafetyTemplateSchema, TriageConfigSchema } from '@/contracts/schemas';
import { GREEN_NEW_USER, T0 } from '@/contracts/testing/fixtures';
import type { DeckLine } from '@/contracts/types';
import * as domainCompanion from '@/domain/companion';
import { STILL_LISTENING_LINE_ID, UNKNOWN_CATEGORY_LINE_IDS, companionRules } from '@/domain/companion';
import * as domainGoals from '@/domain/goals';
import * as domainGrowth from '@/domain/growth';
import * as domainJourney from '@/domain/journey';
import { journeyRules } from '@/domain/journey';
import * as journeySim from '@/domain/journey/testing/sim';
import * as domainMilestones from '@/domain/milestones';
import * as domainPet from '@/domain/pet';
import { VIGNETTE_ROWS, petRules, wearableLabel } from '@/domain/pet';
import * as domainSafety from '@/domain/safety';
import {
  BODY_CHECK_CONTENT, BUNDLED_REGISTRY, BUNDLED_TRIAGE_CONFIG, PATHWAY_COPY, PLAIN_LINES, SAFETY_CHECK_COPY, STOPPING_CHOICE_COPY, plainLine, safetyRules,
  safetyTemplate,
} from '@/domain/safety';
import * as domainTime from '@/domain/time';
import * as domainUnits from '@/domain/units';

const SRC = path.resolve(__dirname, '../..');
const PROJECT_ROOT = path.resolve(SRC, '../..');
const readText = (file: string): string => fs.readFileSync(path.join(SRC, file), 'utf8');
const readJson = (file: string): unknown => JSON.parse(readText(file)) as unknown;
const toPosix = (file: string): string => file.split(path.sep).join('/');

function jsonFilesUnder(dir: string): string[] {
  const walk = (current: string): string[] =>
    fs.readdirSync(current, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) return walk(full);
      return entry.name.endsWith('.json') ? [toPosix(path.relative(SRC, full))] : [];
    });
  return walk(path.join(SRC, dir)).sort();
}

/** Every string below a JSON value, with its key path. */
function stringsOf(node: unknown, at = ''): { path: string; text: string }[] {
  if (typeof node === 'string') return [{ path: at, text: node }];
  if (Array.isArray(node)) return node.flatMap((item: unknown, index) => stringsOf(item, `${at}[${index}]`));
  if (node !== null && typeof node === 'object') return Object.entries(node).flatMap(([key, value]) => stringsOf(value, at === '' ? key : `${at}.${key}`));
  return [];
}
/** The key paths of an object's leaves: what an interface with no optional key looks like at run time. */
function keyPaths(node: unknown, at = ''): string[] {
  if (node === null || typeof node !== 'object' || Array.isArray(node)) return [at];
  return Object.entries(node).flatMap(([key, value]) => keyPaths(value, at === '' ? key : `${at}.${key}`)).sort();
}
/** `{slot}` tokens of a text, braces included, as WIRE_SLOTS writes them. */
const wireTokens = (text: string): string[] => text.match(/\{\{name\}\}|\{[^{}]+\}/g) ?? [];

const CONTEXTS: TemplateContext[] = [
  { withdrawalRisk: false, clinicianContact: 'not_yet' },
  { withdrawalRisk: false, clinicianContact: 'done' },
  { withdrawalRisk: true, clinicianContact: 'not_yet' },
  { withdrawalRisk: true, clinicianContact: 'planned' },
  { withdrawalRisk: true, clinicianContact: 'done' },
];

// ---------------------------------------------------------------------------------------------------
// Safety templates
// ---------------------------------------------------------------------------------------------------

describe('every template id the contracts name is a bundled, valid template (SAFETY_TEMPLATE_IDS)', () => {
  const files = jsonFilesUnder('content/safety/templates');

  it('one file per id, no file without an id, and each validates against the contracts\' schema', () => {
    expect(files).toHaveLength(SAFETY_TEMPLATE_IDS.length);
    const idsOnDisk = files.map((file) => (readJson(file) as { id: string }).id).sort();
    expect(idsOnDisk).toEqual([...SAFETY_TEMPLATE_IDS].sort());
    for (const file of files) expect([file, SafetyTemplateSchema.safeParse(readJson(file)).success]).toEqual([file, true]);
    for (const id of SAFETY_TEMPLATE_IDS) {
      const template = safetyTemplate(id);
      expect([id, template?.id]).toEqual([id, id]);
      expect(template?.body.length).toBeGreaterThan(0);
    }
    expect(safetyTemplate('safety.stopping_now')).toBeNull(); // the spec's bare id is not a template: it has variants
    expect(safetyTemplate('constructor')).toBeNull();
  });

  it('every reference the contracts make resolves to one of them, for every user', () => {
    for (const context of CONTEXTS) {
      for (const topic of HELP_TOPICS) {
        const id = helpTopicTemplateId(topic, context);
        expect([topic, id, safetyTemplate(id) !== null]).toEqual([topic, id, true]);
        expect(templateIdForCard(HELP_TOPIC_TEMPLATES[topic], context)).toBe(id);
      }
      for (const cardId of CARD_IDS) expect([cardId, safetyTemplate(templateIdForCard(cardId, context)) !== null]).toEqual([cardId, true]);
    }
    for (const topic of KIT_LEARN_TOPICS) expect([topic, safetyTemplate(learnTopicTemplateId(topic))?.id]).toEqual([topic, LEARN_TOPIC_TEMPLATES[topic]]);
    for (const id of [...ADD_PERSON_TEMPLATES, ...CARDS_WITHOUT_LAST_LINE, ...Object.keys(SAFETY_CARD_ACTIONS)]) expect([id, safetyTemplate(id) !== null]).toEqual([id, true]);
    expect(Object.keys(SAFETY_CARD_ACTIONS).sort()).toEqual([...SAFETY_TEMPLATE_IDS].sort());
    expect(safetyTemplate(BODY_CHECK_CONTENT.outcomes.emergencyTemplateId)?.id).toBe('crisis.withdrawal_emergency');
  });

  it('a template\'s words use only the placeholders the contracts define, and a helpline row only where the card has that line\'s button', () => {
    const known = new Set<string>([...Object.values(PLACEHOLDER_TOKENS), ...Object.values(ROW_TOKENS)]);
    for (const id of SAFETY_TEMPLATE_IDS) {
      const template = safetyTemplate(id);
      if (template === null) continue;
      const tokens = [template.title, ...template.body].flatMap(wireTokens);
      for (const token of tokens) {
        expect([id, token, known.has(token)]).toEqual([id, token, true]);
        expect(Object.hasOwn(WIRE_SLOTS, token)).toBe(true);
      }
      for (const [kind, token] of Object.entries(ROW_TOKENS) as [PlaceholderKind, string][]) {
        if (tokens.includes(token)) expect([id, token, SAFETY_CARD_ACTIONS[id].includes(`call:${kind}`)]).toEqual([id, token, true]);
      }
      // `SafetyTemplate.actions` records the registry kinds the card's buttons use, in the contract's order:
      // each call or text button's kind, and the entry each link-out opens (the rule on SAFETY_CARD_ACTIONS)
      const buttonKinds = SAFETY_CARD_ACTIONS[id].flatMap((action) => {
        if (action.startsWith('call:') || action.startsWith('text:')) return [action.slice(action.indexOf(':') + 1)];
        return action === 'find_service' ? ['treatment_finder'] : action === 'find_helpline' ? ['directory'] : [];
      });
      expect([id, template.actions]).toEqual([id, [...new Set(buttonKinds.filter((kind) => kind !== 'support_person'))]]);
    }
  });
});

// ---------------------------------------------------------------------------------------------------
// Plain-voice lines
// ---------------------------------------------------------------------------------------------------

describe('every plain-line id the protocol names is in shared/safety/plain-lines.json', () => {
  const shared = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, 'shared/safety/plain-lines.json'), 'utf8')) as unknown;

  it('the file validates, and the app bundles exactly it', () => {
    const parsed = PlainLinesFileSchema.safeParse(shared);
    expect(parsed.success).toBe(true);
    expect(PLAIN_LINES).toEqual(parsed.success ? parsed.data : []);
    expect(new Set(PLAIN_LINES.map((line) => line.id)).size).toBe(PLAIN_LINES.length);
  });

  it('first lines, follow-up decks, medical routing and the generic safe line all exist', () => {
    for (const category of RISK_CATEGORIES) {
      const line = plainLine(FIRST_LINE_ID_BY_CATEGORY[category]);
      expect([category, line?.role]).toEqual([category, 'first']);
      // the engine answers a first hit with exactly that line
      expect(companionRules.crisisLineFor({ category, recentLineIds: [], seed: 1 })).toEqual({ lineId: FIRST_LINE_ID_BY_CATEGORY[category], wireText: line?.text });
    }
    for (const [deck, { prefix, minLines }] of Object.entries(FOLLOW_UP_DECKS)) {
      const lines = PLAIN_LINES.filter((line) => line.id.startsWith(prefix));
      expect([deck, lines.length >= minLines]).toEqual([deck, true]);
      // numbered from 1 with no gap, as the engine walks them
      expect(lines.map((line) => line.id)).toEqual(lines.map((_, index) => `${prefix}${index + 1}`));
      for (const line of lines) expect(line.role).toBe('follow_up');
    }
    expect(plainLine(MEDICAL_ROUTING_LINE_ID)).not.toBeNull();
    expect(plainLine(GENERIC_SAFE_LINE_ID)).not.toBeNull();
    expect(plainLine('no.such.line')).toBeNull();
    // the engine's lines for a crisis whose category it does not know are existing plain-voice lines
    for (const id of UNKNOWN_CATEGORY_LINE_IDS) expect([id, plainLine(id) !== null]).toEqual([id, true]);
  });

  it('a plain-voice line uses only wire placeholders, and no id collides with a deck line or a notification line', () => {
    for (const line of PLAIN_LINES) for (const token of wireTokens(line.text)) expect([line.id, token, Object.hasOwn(WIRE_SLOTS, token)]).toEqual([line.id, token, true]);
    const deckIds = new Set([...allDecks().flatMap((deck) => deck.lines.map((line) => line.id)), ...NOTIFICATION_DECK.map((line) => line.id)]);
    expect(PLAIN_LINES.filter((line) => deckIds.has(line.id))).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------
// Copy files
// ---------------------------------------------------------------------------------------------------

describe('every copy file the contracts name exists and has the shape they give it (COPY_FILES)', () => {
  const isCopyNode = (node: unknown): boolean =>
    typeof node === 'string' ||
    (Array.isArray(node) && node.every((item) => typeof item === 'string')) ||
    (node !== null && typeof node === 'object' && !Array.isArray(node) && Object.values(node).every(isCopyNode));
  const isSignOff = (value: unknown): boolean =>
    value === null || (typeof value === 'object' && typeof (value as { reviewer?: unknown }).reviewer === 'string' && typeof (value as { date?: unknown }).date === 'string');
  const withoutSignOff = (file: unknown): Record<string, unknown> => Object.fromEntries(Object.entries(file as Record<string, unknown>).filter(([key]) => key !== 'clinicalSignOff'));

  it('the list and the directories agree: every named file is there, and every copy file is named', () => {
    for (const spec of COPY_FILES) expect([spec.file, fs.existsSync(path.join(SRC, spec.file))]).toEqual([spec.file, true]);
    expect(new Set(COPY_FILES.map((spec) => spec.file)).size).toBe(COPY_FILES.length);
    const onDisk = [...jsonFilesUnder('content/copy'), ...jsonFilesUnder('content/safety/copy'), 'content/safety/body-check.json', 'content/safety/units.json'].sort();
    expect(COPY_FILES.map((spec) => spec.file).sort()).toEqual(onDisk);
    // every file with an id for the safety lint is one of them
    for (const file of Object.keys(SAFETY_LINT_FILE_IDS)) expect([file, COPY_FILES.some((spec) => spec.file === file)]).toEqual([file, true]);
  });

  it.each(COPY_FILES.map((spec) => [spec.file, spec.shape, spec.owner] as const))('%s is a %s (%s)', (file, shape) => {
    const content = readJson(file);
    expect(content !== null && typeof content === 'object' && !Array.isArray(content)).toBe(true);
    const record = content as Record<string, unknown>;
    switch (shape) {
      case 'CopyFile':
        expect(isCopyNode(content)).toBe(true);
        break;
      case 'UiKitCopy':
        // the fake is typed `UiKitCopy` with no optional key: its key paths are the interface's
        expect(keyPaths(content)).toEqual(keyPaths(FAKE_KIT_COPY));
        expect(isCopyNode(content)).toBe(true);
        expect(contentCopy.uiCopy).toEqual(content);
        break;
      case 'UnitsCopy': {
        // not a copy file: the grams of a unit are numbers. The sign-off record, a reviewer's status note, one entry per country.
        expect(Object.keys(record).sort()).toEqual(['clinicalSignOff', 'status', 'units']);
        expect(isSignOff(record.clinicalSignOff)).toBe(true);
        expect(typeof record.status).toBe('string');
        const units = record.units as Record<string, { label: unknown; gramsPerUnit: unknown; description: unknown }>;
        expect(Object.keys(units).sort()).toEqual([...COUNTRY_CODES].sort());
        for (const country of COUNTRY_CODES) {
          expect([country, units[country].label, units[country].gramsPerUnit]).toEqual([country, UNIT_SYSTEMS[country].label, UNIT_SYSTEMS[country].gramsPerUnit]);
          expect(typeof units[country].description === 'string' && units[country].description.trim() !== '').toBe(true);
          expect(domainSafety.UNIT_DESCRIPTIONS[country].description).toBe(units[country].description);
        }
        break;
      }
      case 'SignedCopyFile':
      case 'PathwayCopy':
      case 'DisclosuresCopy':
      case 'SafetyCheckCopy':
      case 'StoppingChoiceCopy':
      case 'BodyCheckContent':
        // a file of the safety lint set: copy, plus the sign-off record at the top (required, null while unsigned)
        expect(Object.hasOwn(record, 'clinicalSignOff')).toBe(true);
        expect(isSignOff(record.clinicalSignOff)).toBe(true);
        break;
    }
    // every safety-set shape but the body check (ids beside the labels) and the safety check (answer values) is copy and nothing else
    if (shape === 'SignedCopyFile' || shape === 'PathwayCopy' || shape === 'DisclosuresCopy' || shape === 'StoppingChoiceCopy') expect(isCopyNode(withoutSignOff(content))).toBe(true);
  });

  it('the typed safety files hold every key the contracts type', () => {
    // S1-S10: '1' and '2', then the eight safety steps
    expect(Object.keys(SAFETY_CHECK_COPY.questions).sort()).toEqual(['1', '2', ...SAFETY_STEPS].sort());
    for (const [id, question] of Object.entries(SAFETY_CHECK_COPY.questions)) {
      expect([id, question.question.trim() !== '', question.answers.length > 0]).toEqual([id, true, true]);
    }
    expect(Object.keys(STOPPING_CHOICE_COPY.choices).sort()).toEqual(['already_spoke', 'stopping_anyway', 'talk_first']);
    // every offer `filterOffers` can return has a label
    const offers = [
      'start_break', 'go_alcohol_free', 'set_cut_back', 'adjust_plan', 'step_plan_down', 'use_tracking', 'talk_to_someone', 'talk_to_doctor_or_service',
      'what_to_say_to_doctor', 'talk_to_doctor_or_pharmacist', 'wake_me', 'not_now',
    ] as const;
    expect(Object.keys(PATHWAY_COPY.offers).sort()).toEqual([...offers].sort());
    for (const withdrawalRisk of [false, true]) {
      for (const abstinenceAdvised of [false, true]) {
        for (const noDrinkingTargets of [false, true]) {
          const shown = journeyRules.filterOffers(offers, { withdrawalRisk, abstinenceAdvised: abstinenceAdvised || withdrawalRisk, noDrinkingTargets });
          for (const offer of shown) expect(typeof PATHWAY_COPY.offers[offer]).toBe('string');
        }
      }
    }
    expect(BODY_CHECK_CONTENT.emergencySigns.map((sign) => sign.id)).toEqual([...BODY_CHECK_EMERGENCY_SIGNS]);
    expect(BODY_CHECK_CONTENT.milderSigns.map((sign) => sign.id)).toEqual([...BODY_CHECK_MILDER_SIGNS]);
    // the disclosures: one retention sentence and one erase sentence per retention mode
    expect(Object.keys(contentCopy.disclosuresCopy.aiConsent.retention).sort()).toEqual([...RETENTION_MODES].sort());
    expect(Object.keys(contentCopy.disclosuresCopy.eraseRetention).sort()).toEqual([...RETENTION_MODES].sort());
    expect(Object.hasOwn(contentCopy.disclosuresCopy, 'clinicalSignOff')).toBe(true);
    expect(Object.hasOwn(PATHWAY_COPY, 'clinicalSignOff')).toBe(true);
  });

  it('interface copy uses the copy slots, wire text the wire slots, and no file mixes the two vocabularies up', () => {
    // The two files of COPY_FILES that hold wire text (their strings go through `renderLine`): result cards and the body check.
    const WIRE_TEXT_FILES = ['content/safety/copy/result-cards.json', 'content/safety/body-check.json'];
    for (const spec of COPY_FILES) {
      for (const { path: at, text } of stringsOf(readJson(spec.file))) {
        if (WIRE_TEXT_FILES.includes(spec.file)) {
          for (const token of wireTokens(text)) expect([spec.file, at, token, Object.hasOwn(WIRE_SLOTS, token)]).toEqual([spec.file, at, token, true]);
        } else {
          for (const slot of slotsOf(text)) expect([spec.file, at, slot, Object.hasOwn(COPY_SLOTS, slot)]).toEqual([spec.file, at, slot, true]);
        }
      }
    }
  });
});

// ---------------------------------------------------------------------------------------------------
// Line decks and the notification deck
// ---------------------------------------------------------------------------------------------------

describe('every deck the contracts name exists, in every species, with lines the selector can use (SCRIPTED_MOMENTS)', () => {
  const everyLine = allDecks().flatMap((deck) => deck.lines.map((line) => ({ deck: `${deck.species}.${deck.name}`, line })));
  const CONSTRAINTS = Object.keys(DECK_CONSTRAINT_MEANINGS);

  it('one deck per scripted moment and species; the two moments without a species deck are where the contract says', () => {
    for (const moment of SCRIPTED_MOMENTS) {
      if (moment === 'session_disclosure') {
        expect(SHARED_DECKS.session_disclosure).toHaveLength(1);
        expect(SHARED_DECKS.session_disclosure[0].text).toBe(contentCopy.disclosuresCopy.sessionLine);
      } else if (moment === 'talk') {
        // one deck per scripted Talk intent, or the fixed answer the contract gives the intent
        const answeredBy: Record<(typeof SCRIPTED_TALK_INTENTS)[number], () => readonly { text: string }[]> = {
          identity: () => SHARED_DECKS.identity,
          medical: () => [plainLine(MEDICAL_ROUTING_LINE_ID)].flatMap((line) => (line === null ? [] : [line])),
          rationalisation: () => SPECIES_ORDER.flatMap((species) => SPECIES_DECKS[species].talk_rationalisation),
          craving: () => SPECIES_ORDER.flatMap((species) => SPECIES_DECKS[species].talk_craving),
          lapse: () => [...SHARED_DECKS.talk_told_me, ...SHARED_DECKS.talk_told_me_withdrawal],
          low: () => SPECIES_ORDER.flatMap((species) => SPECIES_DECKS[species].talk_low),
          win: () => SPECIES_ORDER.flatMap((species) => SPECIES_DECKS[species].talk_win),
          thanks: () => SPECIES_ORDER.flatMap((species) => SPECIES_DECKS[species].talk_thanks),
          goodbye: () => SPECIES_ORDER.flatMap((species) => SPECIES_DECKS[species].talk_goodbye),
          greeting: () => SPECIES_ORDER.flatMap((species) => SPECIES_DECKS[species].talk_greeting),
          unknown: () => SHARED_DECKS.talk_unknown,
        };
        for (const intent of SCRIPTED_TALK_INTENTS) expect([intent, answeredBy[intent]().length > 0]).toEqual([intent, true]);
        expect(SHARED_DECKS.identity[0].text).toBe(contentCopy.disclosuresCopy.identityAnswer);
      } else {
        for (const species of SPECIES_ORDER) {
          expect([moment, species, SPECIES_DECKS[species][moment].length > 0]).toEqual([moment, species, true]);
          expect(fs.existsSync(path.join(SRC, `content/lines/${species}/${moment}.json`))).toBe(true);
        }
      }
    }
    // every deck file on disk is one the index bundles
    expect(jsonFilesUnder('content/lines')).toEqual(allDecks().map((deck) => `content/lines/${deck.file}`).sort());
  });

  it('the deck sizes the contracts ask for (DECK_MIN_LINES) and the praise decks\' constraint (NOT_QUIET_WINDOW_DECKS)', () => {
    for (const species of SPECIES_ORDER) {
      for (const moment of DECK_MIN_LINES.large.moments) expect([species, moment, SPECIES_DECKS[species][moment].length >= DECK_MIN_LINES.large.min]).toEqual([species, moment, true]);
      for (const moment of DECK_MIN_LINES.medium.moments) expect([species, moment, SPECIES_DECKS[species][moment].length >= DECK_MIN_LINES.medium.min]).toEqual([species, moment, true]);
      for (const deck of NOT_QUIET_WINDOW_DECKS) {
        for (const line of SPECIES_DECKS[species][deck]) expect([line.id, (line.requires ?? []).includes('not_quiet_window')]).toEqual([line.id, true]);
      }
      // ...and the deck a praise-blocked user is answered from has lines that can be shown in EVERY state: at any
      // stage and hour, with no reason written, at the lowest mood (`low_mood_ok` only ever widens where a line may go)
      const always = SPECIES_DECKS[species].checkin_logged.filter(
        (line: DeckLine) =>
          (line.requires ?? []).every((constraint) => constraint === 'low_mood_ok') && (line.requires ?? []).includes('low_mood_ok') &&
          line.buckets === undefined && line.minStage === undefined && line.maxStage === undefined && wireTokens(line.text).length === 0
      );
      expect([species, always.length >= 10]).toEqual([species, true]);
    }
  });

  it('every line is a valid DeckLine: a unique positional id, known constraints, wire slots only, a known intent', () => {
    expect(everyLine.length).toBeGreaterThan(900);
    expect(new Set(everyLine.map(({ line }) => line.id)).size).toBe(everyLine.length);
    const lineSlots = ['{reason}', '{n}', '{name}', '{pet}'];
    for (const { deck, line } of everyLine) {
      expect([line.id, line.id.startsWith(`${deck}.`)]).toEqual([line.id, true]);
      for (const constraint of line.requires ?? []) expect([line.id, constraint, CONSTRAINTS.includes(constraint)]).toEqual([line.id, constraint, true]);
      for (const token of wireTokens(line.text)) expect([line.id, token, lineSlots.includes(token) && Object.hasOwn(WIRE_SLOTS, token)]).toEqual([line.id, token, true]);
      if (line.intent !== undefined) expect((UI_INTENTS as readonly string[]).includes(line.intent)).toBe(true);
    }
    // the one line the engine names by id (a `wind_down` request while intoxicated, R-USE-4) is there
    expect(everyLine.some(({ line }) => line.id === STILL_LISTENING_LINE_ID)).toBe(true);
  });

  it('the notification deck gives the planner a line for what it plans, and the planner uses no other text (R-NOT-8)', () => {
    expect(new Set(NOTIFICATION_DECK.map((line) => line.id)).size).toBe(NOTIFICATION_DECK.length);
    for (const line of NOTIFICATION_DECK) expect(line.id).toMatch(new RegExp(`^notify\\.${line.category}\\.[1-9]\\d*$`));
    const planned = journeyRules.planNotifications({
      now: T0,
      tzOffsetMin: 0,
      prefs: { ...DEFAULT_NOTIFICATION_PREFS, permission: 'granted', dailyNoteAt: '18:00' },
      state: GREEN_NEW_USER,
      deck: NOTIFICATION_DECK,
      petName: 'Pebb',
      seed: 7,
      recoveryActionToday: false,
    });
    expect(planned.length).toBeGreaterThan(0);
    for (const note of planned) {
      const line = NOTIFICATION_DECK.find((candidate) => candidate.id === note.lineId);
      expect([note.id, line !== undefined]).toEqual([note.id, true]);
      expect(note.title).toBe('Pebb');
      // discreet mode is on by default: only discreet lines, and the body is the deck's text with nothing added
      expect(line?.discreet).toBe(true);
      expect(note.body).toBe(line?.text);
      expect(note.category).toBe(line?.category);
    }
  });
});

// ---------------------------------------------------------------------------------------------------
// Bundled data and the content that follows a contract constant
// ---------------------------------------------------------------------------------------------------

describe('bundled data validates against the protocol and the contracts', () => {
  it('the registry: the schema, the protocol\'s own entry rules, every country', () => {
    expect(RegistrySchema.safeParse(readJson('content/safety/registry.json')).success).toBe(true);
    expect(registryProblems(BUNDLED_REGISTRY)).toEqual([]);
    expect(registryProblems(BUNDLED_REGISTRY, { idsUniqueAcrossRegions: true })).toEqual([]);
    expect(Object.keys(BUNDLED_REGISTRY.regions).sort()).toEqual([...COUNTRY_CODES].sort());
    // every placeholder resolves to words for every country, with the bundled registry (10.11: never a dead button, never an empty slot)
    for (const country of COUNTRY_CODES) {
      for (const kind of Object.keys(PLACEHOLDER_TOKENS) as PlaceholderKind[]) {
        const resolved = safetyRules.resolveResource(kind, { registry: BUNDLED_REGISTRY, region: { country, subRegion: null }, supporters: [], surface: 'card' });
        expect([country, kind, resolved.text.trim() !== '']).toEqual([country, kind, true]);
        expect([country, kind, resolved.call !== null || resolved.sms !== null || resolved.fallback !== null]).toEqual([country, kind, true]);
      }
    }
  });

  it('the triage config: the schema, a heavy weekly reference for every country', () => {
    expect(TriageConfigSchema.safeParse(readJson('content/safety/triage.config.json')).success).toBe(true);
    expect(Object.keys(BUNDLED_TRIAGE_CONFIG.heavyWeeklyReference).sort()).toEqual([...COUNTRY_CODES].sort());
    expect(safetyRules.effectiveTriageConfig(BUNDLED_TRIAGE_CONFIG, null)).toBe(BUNDLED_TRIAGE_CONFIG);
  });

  it('content that follows a contract constant follows it: found objects, diary, skill cards, wearables, vignettes', () => {
    expect(contentFound.FOUND_OBJECT_COPY.map((object) => object.name)).toEqual([...FOUND_OBJECTS]);
    for (const species of SPECIES_ORDER) {
      expect(contentDiary.DIARY_LINES[species].length).toBeGreaterThanOrEqual(DIARY.linesAtLaunch);
      expect(VIGNETTE_ROWS[species].length).toBeGreaterThanOrEqual(MIN_VIGNETTES_PER_SPECIES);
      for (const row of VIGNETTE_ROWS[species]) {
        expect(row.spot >= 0 && row.spot < VIGNETTE_SPOT_COUNT).toBe(true);
        if (row.prop !== null) expect((VIGNETTE_PROPS as readonly string[]).includes(row.prop)).toBe(true);
        // "no caption names a Trail structure": a row is never gated on what the Haven holds
        for (const structure of TRAIL_STRUCTURES) expect([row.id, structure.name, (row.caption ?? '').toLowerCase().includes(structure.name.toLowerCase())]).toEqual([row.id, structure.name, false]);
      }
    }
    expect(contentSkills.SKILL_CARD_LIST.map((card) => [card.week, card.slug, card.title])).toEqual(SKILL_CARDS.map((card) => [card.week, card.slug, card.title]));
    // every wearable of the unlock list has a place and words for the label; nothing else does
    const wearables = UNLOCK_LIST.filter((item) => item.kind === 'wearable').map((item) => item.id).sort();
    expect(Object.keys(WEARABLE_PLACE).sort()).toEqual(wearables);
    for (const id of Object.keys(WEARABLE_PLACE) as (keyof typeof WEARABLE_PLACE)[]) {
      for (const species of SPECIES_ORDER) expect(wearableLabel(id, species).trim()).not.toBe('');
    }
    const dressed = petRules.buildView({ pet: { species: 'cairnlet', name: 'Pebb', seed: 1, wearing: ['scarf_teal', 'knitted_hat'] }, stage: 4, marks: 0, mood: 'content', theme: 'light', reducedMotion: false });
    expect(dressed.a11yLabel).toBe(`Pebb the Cairnlet, stage 4 of 5 (Keeper), looking content, wearing ${wearableLabel('scarf_teal', 'cairnlet')} and ${wearableLabel('knitted_hat', 'cairnlet')}`);
  });
});

// ---------------------------------------------------------------------------------------------------
// contracts/README.md, "Wave 1 as built": what a later wave is told to import is exported from that place
// ---------------------------------------------------------------------------------------------------

describe('contracts/README.md tells the truth about what each wave-1 module exports', () => {
  const readme = readText('contracts/README.md');
  const section = (heading: string): string => {
    const start = readme.indexOf(`## ${heading}`);
    expect(start).toBeGreaterThan(-1);
    const next = readme.indexOf('\n## ', start + 1);
    return readme.slice(start, next === -1 ? undefined : next);
  };
  const rowOf = (table: string, module: string): string[] => {
    const row = table.split('\n').find((line) => line.startsWith(`| ${module} `) || line.startsWith(`| ${module},`));
    expect([module, row !== undefined]).toEqual([module, true]);
    return (row ?? '').split('|').map((cell) => cell.trim());
  };
  const codeSpans = (cell: string): string[] => [...cell.matchAll(/`([^`]+)`/g)].map((match) => match[1].trim());
  /** A code span that is a file or a directory (`testing/sim.ts`, `@/domain/goals`, `/time`), not a name. */
  const isPath = (span: string): boolean => span.includes('/') || /\.(?:tsx?|json|md)$/.test(span);
  /** The identifiers a cell names in code spans: `name`, `name(...)`, `name.member`. */
  const namesIn = (cell: string): { name: string; member: string | null }[] =>
    codeSpans(cell)
      .filter((span) => !isPath(span))
      .flatMap((span) => {
        const found = /^([A-Za-z_$][A-Za-z0-9_$]*)(?:\.([A-Za-z_$][A-Za-z0-9_$]*))?/.exec(span);
        return found === null ? [] : [{ name: found[1], member: found[2] ?? null }];
      });
  const exportedFrom = (...modules: Record<string, unknown>[]): Map<string, unknown> => new Map(modules.flatMap((module) => Object.entries(module)));

  const asBuilt = section('Wave 1 as built');
  const ROWS: [string, Map<string, unknown>][] = [
    ['domain-journey', exportedFrom(domainJourney, domainGoals, domainTime, domainUnits, domainGrowth, domainMilestones, journeySim)],
    ['domain-safety', exportedFrom(domainSafety, contentSafetySigned)],
    ['domain-pet', exportedFrom(domainPet)],
    ['companion-engine', exportedFrom(domainCompanion, contentLines)],
    ['content-pack', exportedFrom(contentCopy, contentNotifications, contentSkills, contentDiary, contentFound, contentMilestones)],
  ];

  it.each(ROWS)('%s: every name in its row is exported from the paths the row gives', (module, exports) => {
    const [, , , calls] = rowOf(asBuilt, module);
    const names = namesIn(calls);
    expect(names.length).toBeGreaterThan(3);
    const contractTypes = readText('contracts/ports/rules.ts');
    for (const { name, member } of names) {
      // a contract TYPE named in the row (`journeyRules` (all of `JourneyRules`)) is not there at run time
      if (new RegExp(`^export (?:interface|type) ${name}\\b`, 'm').test(contractTypes)) continue;
      expect([module, name, exports.has(name)]).toEqual([module, name, true]);
      if (member !== null) expect([module, `${name}.${member}`, Object.hasOwn(exports.get(name) as object, member) || member in (exports.get(name) as object)]).toEqual([module, `${name}.${member}`, true]);
    }
  });

  it('the import paths of those rows exist', () => {
    for (const dir of ['domain/journey', 'domain/goals', 'domain/time', 'domain/units', 'domain/growth', 'domain/milestones', 'domain/safety', 'domain/pet', 'domain/companion', 'content/lines', 'content/copy', 'content/notifications', 'content/skills', 'content/diary', 'content/found', 'content/milestones', 'ui']) {
      expect([dir, fs.existsSync(path.join(SRC, dir, 'index.ts'))]).toEqual([dir, true]);
    }
    expect(fs.existsSync(path.join(SRC, 'domain/journey/testing/sim.ts'))).toBe(true);
    expect(fs.existsSync(path.join(SRC, 'content/safety/registry.signed.ts'))).toBe(true);
    expect(fs.existsSync(path.join(SRC, 'platform-native/register.ts'))).toBe(true);
    expect(fs.existsSync(path.join(SRC, 'platform-native/index.ts'))).toBe(false); // "no index file"
  });

  it('ui-kit and native-stub: the names are exported by the files the rows give (read as text: they need React Native to load)', () => {
    const uiIndex = readText('ui/index.ts');
    for (const { name } of namesIn(rowOf(asBuilt, 'ui-kit')[3])) {
      expect([name, new RegExp(`\\b${name}\\b`).test(uiIndex)]).toEqual([name, true]);
    }
    const register = readText('platform-native/register.ts');
    expect(register).toMatch(/export const nativePorts: NativePorts = Object\.freeze\(/);
    expect(namesIn(rowOf(asBuilt, 'native-stub')[3]).map((entry) => entry.name)).toEqual(['nativePorts']);
  });

  it('server-core: the names are exported somewhere under server/src or by the test helpers', () => {
    const serverRoot = path.join(PROJECT_ROOT, 'server');
    const walk = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) return entry.name === 'generated' || entry.name === 'node_modules' ? [] : walk(full);
        return entry.name.endsWith('.ts') ? [full] : [];
      });
    const sources = [...walk(path.join(serverRoot, 'src')), path.join(serverRoot, 'test/core/helpers.ts')].map((file) => fs.readFileSync(file, 'utf8')).join('\n');
    const names = namesIn(rowOf(asBuilt, 'server-core')[3]);
    // `c.get('core')` is Hono's context, and `env`, `store`, `limits`, `logger`, `now` are the fields of that object
    const CONTEXT_FIELDS = ['c', 'env', 'store', 'limits', 'logger', 'now'];
    for (const { name, member } of names) {
      if (CONTEXT_FIELDS.includes(name)) {
        // `limits.admit`, `limits.recordSpend`: a method of that field's interface
        if (member !== null && name !== 'c') expect([`${name}.${member}`, new RegExp(`^\\s+(?:async )?${member}\\(`, 'm').test(sources)]).toEqual([`${name}.${member}`, true]);
        continue;
      }
      const exported = new RegExp(`export (?:async )?(?:function|const|class|interface|type) ${name}\\b|export \\{[^}]*\\b${name}\\b[^}]*\\}`).test(sources);
      expect([name, exported]).toEqual([name, true]);
    }
    for (const field of CONTEXT_FIELDS.filter((candidate) => candidate !== 'c')) expect([field, new RegExp(`\\b${field}[?]?:`).test(sources)]).toEqual([field, true]);
    // the files the row and its "Import from" cell name are there
    const [, , importFrom, calls] = rowOf(asBuilt, 'server-core');
    const files = [...codeSpans(importFrom), ...codeSpans(calls)].filter(isPath).map((span) => span.replace(/^server\//, ''));
    expect(files.length).toBeGreaterThanOrEqual(5);
    for (const file of files) {
      const found = [file, `src/${file}`].some((candidate) => fs.existsSync(path.join(serverRoot, candidate)));
      expect([file, found]).toEqual([file, true]);
    }
  });

  it('"Who implements": the members the table lists for each rules object are exactly the members it has', () => {
    const who = section('Who implements and who consumes');
    const OBJECTS: [string, string, object][] = [
      ['domain-journey (1)', 'journeyRules: JourneyRules', domainJourney.journeyRules],
      ['domain-safety (1)', 'safetyRules: SafetyRules', domainSafety.safetyRules],
      ['domain-pet (1)', 'petRules: PetRules', domainPet.petRules],
      ['companion-content (1)', 'companionRules: CompanionRules', domainCompanion.companionRules],
    ];
    for (const [module, declaration, rules] of OBJECTS) {
      const implementsCell = rowOf(who, module)[2];
      const from = implementsCell.indexOf(`\`${declaration}\``);
      expect([module, from >= 0]).toEqual([module, true]);
      // the member list ends at the first ';' after the declaration (or with the cell)
      const end = implementsCell.indexOf(';', from);
      const listed = namesIn(implementsCell.slice(from + declaration.length + 2, end === -1 ? undefined : end)).map((entry) => entry.name);
      expect([module, [...new Set(listed)].sort()]).toEqual([module, Object.keys(rules).sort()]);
    }
  });

  it('the facts it states as numbers are the numbers: the parity fixtures and the filter classes', () => {
    const fixtures = fs.readFileSync(path.join(PROJECT_ROOT, 'shared/safety/filter-fixtures.jsonl'), 'utf8').split('\n').filter((line) => line.trim() !== '');
    expect(asBuilt).toContain(`0 mismatches over ${fixtures.length} fixtures`);
    const report = runParityFixtures(fixtures.join('\n'), { lexicon: domainSafety.lexicon, filter: domainSafety.outputFilter });
    expect([report.total, report.mismatches]).toEqual([fixtures.length, []]);
    expect(asBuilt).toContain(`The filter has ${domainSafety.outputFilter.classIds.length} classes`);
    expect(domainSafety.outputFilter.classIds).toContain('safe_to_stop');
  });

  it('the fixed export locations of the wave-1 modules hold what the block says', () => {
    const block = section('Who implements and who consumes');
    for (const [location, name] of [['@/domain/journey', 'journeyRules'], ['@/domain/safety', 'safetyRules'], ['@/domain/pet', 'petRules'], ['@/domain/companion', 'companionRules'], ['@/platform-native/register', 'nativePorts'], ['@/content/copy/ui.json', 'UiKitCopy']]) {
      expect([location, new RegExp(`${location.replace(/[/.]/g, '\\$&')}\\s+${name}\\b`).test(block)]).toEqual([location, true]);
    }
    expect(typeof domainJourney.journeyRules.derive).toBe('function');
    expect(typeof domainSafety.safetyRules.triage).toBe('function');
    expect(typeof domainPet.petRules.selectMood).toBe('function');
    expect(typeof domainCompanion.companionRules.selectCheckInReaction).toBe('function');
  });
});
