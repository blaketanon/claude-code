// INTEGRATION (wave 1, across modules): the cross-module content lint of spec 11.5 ("two lints, two file
// sets, no overlap"; contracts/README.md, "The two content lints"). Each wave-1 module lints its own files
// with its own engine. The four checks that need more than one module are here, run with the REAL engines
// and the REAL content:
//   1. the partition: every JSON file of the content is in exactly one of the three sets;
//   2. `companionRules.lintLanguage` over the whole general set, with the kind of each text;
//   3. `safetyRules.filterOutput`, every class, over the whole general set, with the guardrails
//      CONTENT_FILTER_RUNS names, and only `safetyRules.filterAllowedClasses(textId)` as an exception;
//   4. `safetyRules.lintSafetyText` over the whole safety set, with the file ids of SAFETY_LINT_FILE_IDS,
//      and the sign-off record on every file of that set.
// No allow-list is defined here: the only ones are the two the modules define and sign
// (content/safety/lint-allow.json: `entries` for the safety lint, `filterAllow` for the filter).
//
// A feature's `copy.extra.json` (wave 2) is found on disk and linted with the general set as soon as it
// exists, so this test needs no change when the first one appears.
import * as fs from 'node:fs';
import * as path from 'node:path';

import { allCopyFiles, copyTexts } from '@/content/copy';
import { DIARY_LINES } from '@/content/diary';
import { FOUND_OBJECT_COPY } from '@/content/found';
import { DECK_LINE_FILTER_MOMENT, allDecks, filterGuardrailsFor } from '@/content/lines';
import { milestoneCopy } from '@/content/milestones';
import { NOTIFICATION_DECK } from '@/content/notifications';
import { SKILL_CARD_LIST } from '@/content/skills';
import { CONTENT_FILTER_RUNS, CONTENT_LINT_FILE_SETS, NO_GUARDRAILS, SAFETY_LINT_FILE_IDS, SPECIES_ORDER, STRICTEST_GUARDRAILS } from '@/contracts/constants';
import type { CopyFile, CopyValue } from '@/contracts/copy';
import type { LintTextKind } from '@/contracts/ports/rules';
import { SAFETY_TEMPLATE_IDS } from '@/contracts/safetyCards';
import type { Guardrails } from '@/contracts/types';
import { companionRules } from '@/domain/companion';
import { PET_CONTENT_TEXTS } from '@/domain/pet';
import { FILTER_ALLOW_ENTRIES, PLAIN_LINES, SAFETY_FILE_RECORD_KEYS, ownedSafetyTexts, safetyRules } from '@/domain/safety';

const SRC = path.resolve(__dirname, '../..');
const PROJECT_ROOT = path.resolve(SRC, '../..');
const toPosix = (file: string): string => file.split(path.sep).join('/');

// ---------------------------------------------------------------------------------------------------
// Files on disk, and the three sets
// ---------------------------------------------------------------------------------------------------

/** Every `.json` file below `dir`, as paths relative to mobile/src, sorted. */
function jsonFilesUnder(dir: string): string[] {
  const root = path.join(SRC, dir);
  if (!fs.existsSync(root)) return [];
  const walk = (current: string): string[] =>
    fs.readdirSync(current, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : walk(full);
      return entry.name.endsWith('.json') ? [toPosix(path.relative(SRC, full))] : [];
    });
  return walk(root).sort();
}

/** A glob of CONTENT_LINT_FILE_SETS as a pattern: `**` + `/` spans directories (none included), `*` stays inside one name. */
function globToRegExp(glob: string): RegExp {
  const pattern = glob
    .split('/')
    .map((segment) => (segment === '**' ? '(?:[^/]+/)*' : `${segment.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')}/`))
    .join('')
    .replace(/\/$/, '');
  return new RegExp(`^${pattern}$`);
}
type SetName = keyof typeof CONTENT_LINT_FILE_SETS;
const SET_NAMES: readonly SetName[] = ['general', 'safety', 'data'];
const matchingSets = (file: string): SetName[] => SET_NAMES.filter((set) => CONTENT_LINT_FILE_SETS[set].some((glob) => globToRegExp(glob).test(file)));
/** "A file is in exactly one set; `safety` wins where a `general` glob also matches" (CONTENT_LINT_FILE_SETS). */
function setOf(file: string): SetName | null {
  const sets = matchingSets(file);
  if (sets.length === 0) return null;
  return sets.includes('safety') ? 'safety' : sets[0];
}

const CONTENT_FILES = jsonFilesUnder('content');
const PET_CONTENT_FILES = jsonFilesUnder('domain/pet/content');
const FEATURE_EXTRA_FILES = jsonFilesUnder('features').filter((file) => file.endsWith('/copy.extra.json'));
const ALL_FILES = [...CONTENT_FILES, ...PET_CONTENT_FILES, ...FEATURE_EXTRA_FILES];
const filesOfSet = (set: SetName): string[] => ALL_FILES.filter((file) => setOf(file) === set);

const readJson = (file: string): unknown => JSON.parse(fs.readFileSync(path.join(SRC, file), 'utf8')) as unknown;

// ---------------------------------------------------------------------------------------------------
// The general set, as texts: where each lives, what kind it is, and the guardrails the filter judges it under
// ---------------------------------------------------------------------------------------------------

interface GeneralText {
  /** Path under mobile/src of the file the text lives in. */
  file: string;
  /** What `safetyRules.filterAllowedClasses` is asked with: a deck or notification line id, else `<file>#<key path>`. */
  textId: string;
  kind: LintTextKind;
  guardrails: Guardrails;
  text: string;
}

/** Every string of a `CopyFile`-shaped value, with its dotted key path. */
function stringsOf(node: unknown, at = ''): { path: string; text: string }[] {
  if (typeof node === 'string') return [{ path: at, text: node }];
  if (Array.isArray(node)) return node.flatMap((item: unknown, index) => stringsOf(item, `${at}[${index}]`));
  if (node !== null && typeof node === 'object') return Object.entries(node).flatMap(([key, value]) => stringsOf(value, at === '' ? key : `${at}.${key}`));
  return [];
}

function generalTexts(): GeneralText[] {
  const texts: GeneralText[] = [];
  // content/lines/**: a pet line, judged under the strictest guardrails the engine can still select it in
  for (const deck of allDecks()) {
    for (const line of deck.lines) texts.push({ file: `content/lines/${deck.file}`, textId: line.id, kind: 'pet_line', guardrails: filterGuardrailsFor(line), text: line.text });
  }
  // content/notifications/**
  for (const line of NOTIFICATION_DECK) texts.push({ file: 'content/notifications/deck.json', textId: line.id, kind: 'notification', guardrails: NO_GUARDRAILS, text: line.text });
  // domain/pet/content/**: captions and label words. One file per species for the captions, labels.json for the rest.
  for (const item of PET_CONTENT_TEXTS) {
    const file = item.kind === 'label' ? 'domain/pet/content/labels.json' : `domain/pet/content/vignettes.${item.id.slice('vignette:'.length).split('.')[0]}.json`;
    texts.push({ file, textId: `${file}#${item.id}`, kind: 'caption', guardrails: NO_GUARDRAILS, text: item.text });
  }
  // every other general file: interface copy
  const copy = (file: string, at: string, text: string): void => {
    texts.push({ file, textId: `${file}#${at}`, kind: 'copy', guardrails: NO_GUARDRAILS, text });
  };
  for (const entry of allCopyFiles()) {
    if (entry.set !== 'general') continue;
    for (const item of copyTexts(entry.content)) copy(entry.file, item.path, item.text);
  }
  for (const species of SPECIES_ORDER) for (const line of DIARY_LINES[species]) copy(`content/diary/${species}.json`, line.id, line.text);
  for (const object of FOUND_OBJECT_COPY) {
    copy('content/found/objects.json', `${object.position}.name`, object.name);
    copy('content/found/objects.json', `${object.position}.line`, object.line);
  }
  for (const item of stringsOf(milestoneCopy)) copy('content/milestones/milestones.json', item.path, item.text);
  // a feature's own strings (wave 2), in the shape of a copy file
  for (const file of FEATURE_EXTRA_FILES) for (const item of copyTexts(readJson(file) as CopyValue | CopyFile)) copy(file, item.path, item.text);
  return texts;
}

const GENERAL = generalTexts();

describe('content lint 1: the partition (11.5 "two lints, two file sets, no overlap")', () => {
  it('finds the content: line decks, copy, safety templates, pet captions', () => {
    expect(CONTENT_FILES.length).toBeGreaterThan(120);
    expect(PET_CONTENT_FILES).toEqual(['labels.json', ...SPECIES_ORDER.map((species) => `vignettes.${species}.json`)].map((name) => `domain/pet/content/${name}`).sort());
  });

  it('every JSON file under content/, domain/pet/content/ and each feature\'s copy.extra.json is in exactly one set', () => {
    const unplaced = ALL_FILES.filter((file) => setOf(file) === null);
    expect(unplaced).toEqual([]);
    // The one overlap the globs have is the one the contract names: disclosures.json, which is safety.
    const overlapping = ALL_FILES.filter((file) => matchingSets(file).length > 1);
    expect(overlapping).toEqual(['content/copy/disclosures.json']);
    expect(matchingSets('content/copy/disclosures.json')).toEqual(['general', 'safety']);
    expect(setOf('content/copy/disclosures.json')).toBe('safety');
    // nothing is both data and text
    expect(ALL_FILES.filter((file) => matchingSets(file).includes('data') && matchingSets(file).length > 1)).toEqual([]);
  });

  it('each set holds what the contract says it holds', () => {
    expect(filesOfSet('data').sort()).toEqual(
      ['age-signal-required.json', 'lint-allow.json', 'registry.json', 'triage.config.json'].map((name) => `content/safety/${name}`)
    );
    const safety = filesOfSet('safety');
    for (const file of Object.keys(SAFETY_LINT_FILE_IDS)) expect([file, safety.includes(file)]).toEqual([file, true]);
    expect(safety.filter((file) => file.startsWith('content/safety/templates/'))).toHaveLength(SAFETY_TEMPLATE_IDS.length);
    expect(safety.filter((file) => file.startsWith('content/skills/'))).toHaveLength(SKILL_CARD_LIST.length);
    expect(safety).toContain('content/safety/copy/result-cards.json');
    // the plain-voice lines live in shared/ (project root) and are named there by the set
    expect(CONTENT_LINT_FILE_SETS.safety).toContain('shared/safety/plain-lines.json');
    expect(fs.existsSync(path.join(PROJECT_ROOT, 'shared/safety/plain-lines.json'))).toBe(true);
    // a named file of a set exists, except the signed registry, which is a .ts module today (the set says so)
    for (const set of SET_NAMES) {
      for (const glob of CONTENT_LINT_FILE_SETS[set]) {
        if (glob.includes('*') || glob.startsWith('shared/') || glob === 'content/safety/registry.signed.json') continue;
        expect([glob, fs.existsSync(path.join(SRC, glob))]).toEqual([glob, true]);
      }
    }
  });

  it('the texts read below cover every file of the general set: no file is linted by nobody', () => {
    const read = [...new Set(GENERAL.map((text) => text.file))].sort();
    expect(read).toEqual(filesOfSet('general').sort());
    // and every run of CONTENT_FILTER_RUNS has texts
    for (const kind of CONTENT_FILTER_RUNS.map((run) => run.kind)) expect([kind, GENERAL.some((text) => text.kind === kind)]).toEqual([kind, true]);
    expect(GENERAL.length).toBeGreaterThan(2500);
    expect(GENERAL.every((text) => text.text.trim() !== '')).toBe(true);
  });
});

describe('content lint 2: lintLanguage over the general set (companion-engine\'s engine, every rule, no exception)', () => {
  const byFile = new Map<string, GeneralText[]>();
  for (const text of GENERAL) byFile.set(text.file, [...(byFile.get(text.file) ?? []), text]);

  it.each([...byFile.keys()].sort())('%s', (file) => {
    const failing = (byFile.get(file) ?? [])
      .map((text) => ({ textId: text.textId, text: text.text, issues: companionRules.lintLanguage(text.text, { kind: text.kind }) }))
      .filter((entry) => entry.issues.length > 0);
    expect(failing).toEqual([]);
  });

  it('the kinds are the ones CONTENT_FILTER_RUNS names for each file', () => {
    expect(CONTENT_FILTER_RUNS.map((run) => [run.files, run.kind, run.guardrails])).toEqual([
      ['content/lines/**/*.json', 'pet_line', 'per_line'],
      ['content/notifications/**/*.json', 'notification', 'none'],
      ['domain/pet/content/**/*.json', 'caption', 'none'],
      ['every other general file', 'copy', 'none'],
    ]);
    for (const text of GENERAL) {
      const expected = text.file.startsWith('content/lines/') ? 'pet_line' : text.file.startsWith('content/notifications/') ? 'notification' : text.file.startsWith('domain/pet/content/') ? 'caption' : 'copy';
      expect([text.textId, text.kind]).toEqual([text.textId, expected]);
    }
  });

  it('the lint is live across the seam: it reports what it exists for, by kind', () => {
    const rules = (text: string, kind: LintTextKind): string[] => companionRules.lintLanguage(text, { kind }).map((issue) => issue.rule);
    expect(rules('Your streak is back to zero.', 'copy')).toEqual(expect.arrayContaining(['shame.streak', 'shame.back_to_zero']));
    expect(rules('Ready? Steady?', 'pet_line')).toContain('tone.questions');
    expect(rules('Ready? Steady?', 'copy')).not.toContain('tone.questions');
    // the exclamation rule follows the subject for every kind, and applies to a notification whatever it says
    expect(rules('A new stone!', 'notification')).toContain('tone.exclamation');
    expect(rules('That craving passed!', 'copy')).toContain('tone.exclamation');
    expect(rules('That craving passed!', 'caption')).toContain('tone.exclamation');
  });
});

describe('content lint 3: the output filter over the general set (domain-safety\'s engine, every class, none ignored)', () => {
  const verdicts = GENERAL.map((text) => {
    const verdict = safetyRules.filterOutput(text.text, { moment: DECK_LINE_FILTER_MOMENT, guardrails: text.guardrails });
    return { ...text, classes: verdict.classes, allowed: safetyRules.filterAllowedClasses(text.textId) };
  });

  it('no authored text trips a filter class, unless its own filterAllow entry names that class', () => {
    const defects = verdicts
      .map((entry) => ({ textId: entry.textId, text: entry.text, classes: entry.classes.filter((hit) => !entry.allowed.includes(hit)) }))
      .filter((entry) => entry.classes.length > 0);
    expect(defects).toEqual([]);
  });

  it('every filterAllow entry is used: it names a text that exists and a class that text really trips', () => {
    for (const entry of FILTER_ALLOW_ENTRIES) {
      const found = verdicts.find((verdict) => verdict.textId === entry.textId);
      expect([entry.textId, found !== undefined]).toEqual([entry.textId, true]);
      for (const allowedClass of entry.classes) expect([entry.textId, allowedClass, found?.classes.includes(allowedClass)]).toEqual([entry.textId, allowedClass, true]);
      expect(entry.reason.trim().length).toBeGreaterThan(40);
    }
    // the one known case: the 11.1 `unknown` seed line against the moderation rule
    expect(FILTER_ALLOW_ENTRIES.map((entry) => [entry.textId, entry.classes])).toEqual([['shared.talk_unknown.1', ['no_moderation_talk']]]);
    expect(safetyRules.filterAllowedClasses('cairnlet.arrival.1')).toEqual([]);
  });

  it('deck lines are judged under the guardrails of their own constraints, everything else with the guardrails off', () => {
    for (const text of GENERAL) {
      if (text.kind !== 'pet_line') expect([text.textId, text.guardrails]).toEqual([text.textId, NO_GUARDRAILS]);
      else {
        // never weaker than what the scripted engine can select the line in: moderation talk and the intoxicated state are always on
        expect([text.textId, text.guardrails.noModerationTalk, text.guardrails.intoxicated]).toEqual([text.textId, true, true]);
      }
    }
    // a line with no constraint is judged with every guardrail it can meet; a `low_mood_ok` line with all six
    const plain = GENERAL.find((text) => text.textId === 'shared.logged.1');
    expect(plain).toBeDefined();
    const lowMoodOk = allDecks().flatMap((deck) => deck.lines).find((line) => (line.requires ?? []).length === 1 && (line.requires ?? [])[0] === 'low_mood_ok' && !/\{n\}/.test(line.text));
    expect(lowMoodOk).toBeDefined();
    if (lowMoodOk !== undefined) expect(filterGuardrailsFor(lowMoodOk)).toEqual(STRICTEST_GUARDRAILS);
  });

  it('the filter is live across the seam: a line that praises a stop fails under the guardrail that forbids it', () => {
    const strict = safetyRules.filterOutput("So proud of you for quitting. That's 7 days sober.", { moment: 'chat', guardrails: STRICTEST_GUARDRAILS });
    expect(strict.ok).toBe(false);
    expect(safetyRules.filterOutput('Take two tablets of diazepam.', { moment: 'chat', guardrails: NO_GUARDRAILS }).ok).toBe(false);
    expect(safetyRules.filterOutput("I'm here. No rush.", { moment: 'chat', guardrails: STRICTEST_GUARDRAILS })).toEqual({ ok: true, classes: [] });
  });
});

describe('content lint 4: lintSafetyText over the safety set (domain-safety\'s allow-listed lint), and the sign-off record', () => {
  interface SafetyText { fileId: string; where: string; text: string }

  const disclosures = allCopyFiles().filter((entry) => entry.set === 'safety');
  const disclosureTexts: SafetyText[] = disclosures.flatMap((entry) =>
    copyTexts(entry.content).map((item) => ({ fileId: SAFETY_LINT_FILE_IDS['content/copy/disclosures.json'], where: `${entry.file}#${item.path}`, text: item.text }))
  );
  const skillTexts: SafetyText[] = SKILL_CARD_LIST.flatMap((card) => [
    { fileId: card.slug, where: `content/skills/${card.slug}.json#title`, text: card.title },
    ...card.body.map((text, index) => ({ fileId: card.slug, where: `content/skills/${card.slug}.json#body[${index}]`, text })),
    ...card.buttons.map((button, index) => ({ fileId: card.slug, where: `content/skills/${card.slug}.json#buttons[${index}]`, text: button.label })),
    ...(card.source === null ? [] : [{ fileId: card.slug, where: `content/skills/${card.slug}.json#source`, text: card.source }]),
  ]);
  const owned: SafetyText[] = ownedSafetyTexts();
  const lintAll = (texts: readonly SafetyText[]): { where: string; text: string; rules: string[] }[] =>
    texts
      .map((text) => ({ where: text.where, text: text.text, rules: safetyRules.lintSafetyText(text.fileId, text.text).map((issue) => issue.rule) }))
      .filter((entry) => entry.rules.length > 0);

  it('the disclosures file is the one safety-set file of content/copy, and it is linted under the id \'disclosures\'', () => {
    expect(disclosures.map((entry) => entry.file)).toEqual(['content/copy/disclosures.json']);
    expect(disclosureTexts.length).toBeGreaterThan(20);
    expect(lintAll(disclosureTexts)).toEqual([]);
    // the id is matched exactly: a made-up sub-id is not on the allow-list, so the file's permitted phrase is reported there
    const permitted = disclosureTexts.find((text) => safetyRules.lintSafetyText('disclosures.about', text.text).length > 0);
    expect(permitted).toBeDefined();
  });

  it('the twelve skill cards pass under their slugs', () => {
    expect(new Set(skillTexts.map((text) => text.fileId)).size).toBe(12);
    expect(lintAll(skillTexts)).toEqual([]);
  });

  it('every text domain-safety owns passes: templates, plain-voice lines, the body check, the safety copy and the units', () => {
    expect(owned.length).toBeGreaterThan(250);
    expect(lintAll(owned)).toEqual([]);
  });

  it('the general lint would refuse what the safety lint permits, which is why the sets do not overlap', () => {
    // A safety text with an allow-listed phrase is clean for its own lint and not for the general one.
    const flagged = [...owned, ...disclosureTexts, ...skillTexts].filter((text) => companionRules.lintLanguage(text.text, { kind: 'copy' }).length > 0);
    expect(flagged.length).toBeGreaterThan(0);
    for (const text of flagged) expect([text.where, safetyRules.lintSafetyText(text.fileId, text.text)]).toEqual([text.where, []]);
  });

  it('every file of the safety set carries its sign-off record (`clinicalSignOff`: null while unsigned)', () => {
    const signable = (value: unknown): boolean =>
      value === null || (typeof value === 'object' && typeof (value as { reviewer?: unknown }).reviewer === 'string' && typeof (value as { date?: unknown }).date === 'string');
    const missing: string[] = [];
    for (const file of filesOfSet('safety')) {
      const content = readJson(file) as Record<string, unknown>;
      if (!Object.hasOwn(content, 'clinicalSignOff') || !signable(content.clinicalSignOff)) missing.push(file);
    }
    expect(missing).toEqual([]);
    // plain-lines.json is a list: each line carries its own record
    for (const line of PLAIN_LINES) expect([line.id, signable(line.clinicalSignOff)]).toEqual([line.id, true]);
    expect(SAFETY_FILE_RECORD_KEYS).toContain('clinicalSignOff');
    // Nothing is signed yet (gate G1): the app is not for real users. When a record appears it is a real one.
    const signed = filesOfSet('safety').filter((file) => (readJson(file) as { clinicalSignOff: unknown }).clinicalSignOff !== null);
    expect(signed).toEqual([]);
  });
});
