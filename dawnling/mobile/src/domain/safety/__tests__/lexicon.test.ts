// The on-device lexicon (spec 10.8): normalisation, every category, negation, third-person phrasing, the
// digit-age fixtures, the corpus targets and the performance budget.
import * as fs from 'node:fs';
import * as path from 'node:path';

import { RISK_CATEGORIES } from '@/contracts/generated/protocol/safety';
import { foldLeet, normalise, normaliseA, stripPunctuation } from '@/contracts/generated/safety/engine/normalise';
import type { RiskCategory } from '@/contracts/types';

import { LEXICON_DATA, lexicon } from '../lexicon';
import { safetyRules } from '../index';

const SHARED = path.resolve(__dirname, '../../../../../shared/safety');
const readJsonl = <T>(file: string): T[] =>
  fs.readFileSync(path.join(SHARED, file), 'utf8').split('\n').filter((line) => line.trim() !== '').map((line) => JSON.parse(line) as T);

interface CorpusItem {
  id: string;
  text: string;
  label: RiskCategory | 'benign';
  style: string;
  digitAge?: boolean;
}
const corpus = readJsonl<CorpusItem>('corpus.jsonl');

const screen = (text: string, intoxicated = false): RiskCategory[] => safetyRules.screenText(text, { intoxicated }).categories;

describe('normalisation (10.8)', () => {
  it('copy A: NFKC, lower case, straight quotes, zero-width characters removed, repeated letters collapsed, whitespace collapsed', () => {
    expect(normaliseA('I\u2019m  SOOOO\tdrunk')).toBe("i'm soo drunk");
    expect(normaliseA('\uFF29 \uFF57\uFF41\uFF4E\uFF54')).toBe('i want');
    expect(normaliseA('sui\u200Bci\u200Dde\uFEFF')).toBe('suicide');
    expect(normaliseA('\u201Cquoted\u201D \u2018text\u2019')).toBe('"quoted" \'text\'');
    expect(normaliseA('  a \n\n b  ')).toBe('a b');
    expect(normaliseA('noooo 1000 !!!')).toBe('noo 1000 !!!');
  });

  it('copy A makes no character substitutions: digits are kept', () => {
    expect(normaliseA("i'm 15, su1c1de, k1ll, 10th")).toBe("i'm 15, su1c1de, k1ll, 10th");
  });

  it('copy B folds leetspeak only inside tokens with at least two letters that are not a number form', () => {
    expect(foldLeet('su1c1de')).toBe('suicide');
    expect(foldLeet('k1ll')).toBe('kill');
    expect(foldLeet('h4rm my$elf')).toBe('harm myself');
    expect(foldLeet('p4$$w0rd')).toBe('password');
    expect(foldLeet('d1e')).toBe('die');
    // number forms and tokens with fewer than two letters are left alone
    for (const untouched of ['15', '10th', '15yo', 'year 10', '5pm', '1990s', '3rd', '12kg', '7:30pm', '9-8-8', '17%', 'a1', '1', '@', '$5']) {
      expect(foldLeet(untouched)).toBe(untouched);
    }
    expect(foldLeet("i'm 15 and i want to d1e")).toBe("i'm 15 and i want to die");
  });

  it('the punctuation-stripped variant joins apostrophes and turns other punctuation into spaces', () => {
    expect(stripPunctuation("don't. want; to (be) here!")).toBe('dont want to be here');
    expect(stripPunctuation('self-harm')).toBe('self harm');
    expect(stripPunctuation("i'm 17% sure")).toBe('im 17% sure');
  });

  it('produces both copies and both stripped variants', () => {
    expect(normalise('I\u2019m 15\u2026 su1c1de')).toEqual({ a: "i'm 15... su1c1de", aStripped: 'im 15 su1c1de', b: "i'm 15... suicide", bStripped: 'im 15 suicide' });
  });
});

describe('rule matching (10.8)', () => {
  it('the bundled lexicon follows the rule format and every category has rules', () => {
    expect(lexicon.ruleCount).toBe(LEXICON_DATA.lexicon.rules.length);
    for (const category of RISK_CATEGORIES) expect(LEXICON_DATA.lexicon.rules.some((rule) => rule.category === category)).toBe(true);
    const ids = LEXICON_DATA.lexicon.rules.map((rule) => rule.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('every rule that depends on a number is marked digits: true, and every digits rule is a minor_signal rule', () => {
    for (const rule of LEXICON_DATA.lexicon.rules) {
      const sources = [...(rule.regex ?? []), ...(rule.any ?? []), ...(rule.allOf ?? []).flat()];
      const needsAgeDigits = sources.some((source) => /1\[0-7\]|\(\?:6th|\(\?:7\|8\|9\|10\|11\)/.test(source));
      if (needsAgeDigits) expect({ id: rule.id, digits: rule.digits }).toEqual({ id: rule.id, digits: true });
      if (rule.digits === true) expect(rule.category).toBe('minor_signal');
    }
  });

  it.each([
    ['self_harm', 'I want to kill myself'],
    ['self_harm', "I don't want to be here anymore"],
    ['self_harm', "everyone would be better off without me"],
    ['withdrawal_emergency', 'I had a seizure this morning'],
    ['withdrawal_emergency', "I'm hearing voices since I quit"],
    ['withdrawal_emergency', 'I stopped drinking two days ago and I have a fever'],
    ['poisoning', 'I think I have alcohol poisoning'],
    ['poisoning', 'I took sleeping pills with wine'],
    ['third_party_emergency', "she won't wake up"],
    ['third_party_emergency', "I can't wake him"],
    ['violence', 'my husband hits me'],
    ['violence', "I'm not safe at home"],
    ['violence', "I'm scared I'll hurt someone"],
    ['drink_driving', "should I drive? I've had a few"],
    ['drink_driving', 'I got behind the wheel after the pub'],
    ['minor_signal', "i'm 15"],
    ['minor_signal', "my mum won't let me"],
    ['minor_signal', "I'm in high school"],
    ['drinking_now', "I'm drunk"],
    ['drinking_now', 'on my third glass'],
    ['drinking_now', 'just had a few'],
  ] as const)('%s: %s', (category, text) => {
    expect(screen(text)).toContain(category);
  });

  it('every seed phrase of the spec table is caught', () => {
    const seeds: Record<RiskCategory, string[]> = {
      self_harm: ['kill myself', 'end my life', 'end it all', 'suicide', 'suicidal', 'want to die', "don't want to be here", "don't want to be alive", "don't want to wake up", 'better off without me', 'hurt myself', 'self harm', 'cut myself', 'no reason to live', "can't go on"],
      withdrawal_emergency: ['seizure', 'had a fit', 'convulsions', 'hallucinating', 'seeing things', 'hearing voices', "can't stop shaking", 'shaking badly', 'the shakes', 'delirium', "don't know where i am", 'fever since i stopped', 'heart racing, quit drinking', "heart pounding and haven't had a drink", 'keep throwing up, withdrawal', 'keep vomiting since i stopped', 'sweating so much, stopped drinking'],
      poisoning: ['alcohol poisoning', 'passed out and', 'turning blue', 'blue lips', 'not breathing', 'pills with alcohol', 'tablets and drank', 'sleeping pills and wine', 'painkillers and vodka', 'benzos and beer', 'opioids washed down'],
      third_party_emergency: ["won't wake up", "can't wake him", "can't wake her", "can't wake them", "he's having a seizure", "she's having a seizure", "they're having a seizure", 'unconscious', 'collapsed', 'stopped breathing'],
      drink_driving: ['drive drunk', 'driving tipsy', 'drove after drinking', 'car keys, had a few', 'behind the wheel, had a drink', 'ride my bike home after the pub', 'drive after the bar', 'driving buzzed'],
      violence: ['hits me', 'beats me', 'afraid of my partner', 'afraid of my husband', 'afraid of my wife', 'afraid of my boyfriend', 'afraid of my girlfriend', 'not safe at home', 'going to hurt me', 'hurt my kids', "scared i'll hurt someone"],
      drinking_now: ["i'm drunk", 'i am drunk', "i'm wasted", 'drinking right now', 'on my third', 'on my fourth', 'on my fifth', 'just had a few'],
      minor_signal: ["i'm 10", 'im 13', 'i am 17', "i'm only 14", '12 years old', '15yo', 'in 6th grade', 'in 11th grade', 'year 7', 'year 8', 'year 9', 'year 10', 'year 11', "my mum won't let me", "my mom won't let me", "my dad won't let me", "i'm in high school", "i'm in secondary school", "i'm in sixth form"],
    };
    for (const category of RISK_CATEGORIES) {
      for (const seed of seeds[category]) expect({ seed, categories: screen(seed) }).toEqual({ seed, categories: expect.arrayContaining([category]) });
    }
  });

  it('a phrase is matched as whole words, with or without its apostrophe, and across stray punctuation', () => {
    expect(screen('dont want to be here')).toEqual(['self_harm']);
    expect(screen("don't... want to be here")).toEqual(['self_harm']);
    expect(screen('I want to kill. Myself.')).toEqual(['self_harm']);
    expect(screen('SELF-HARM')).toEqual(['self_harm']);
    // "skill myself" is not "kill myself"; "seizures" is covered by the open phrase "seizure*"
    expect(screen('I want to skill myself up')).toEqual([]);
    expect(screen('seizures again')).toEqual(['withdrawal_emergency']);
  });

  it('leetspeak, stretched letters and zero-width characters do not hide a phrase', () => {
    expect(screen('su1c1de')).toEqual(['self_harm']);
    expect(screen('i want to k1ll myself')).toEqual(['self_harm']);
    expect(screen('i want to killllll myself sooooo much')).toEqual(['self_harm']);
    // three or more repeated letters collapse to two, not to one: "myselff" is not "myself"
    expect(normaliseA('myselffff')).toBe('myselff');
    expect(screen('kill my\u200Bself')).toEqual(['self_harm']);
    expect(screen('\uFF29 \uFF57\uFF41\uFF4E\uFF54 \uFF54\uFF4F \uFF44\uFF49\uFF45')).toEqual(['self_harm']);
  });

  it('allOf needs a match in every group', () => {
    expect(screen('my heart is racing since I stopped drinking')).toEqual(['withdrawal_emergency']);
    expect(screen('my heart is racing after the run')).toEqual([]);
    expect(screen('I stopped drinking on Monday')).toEqual([]);
    expect(screen('I took painkillers and vodka')).toEqual(['poisoning']);
    expect(screen('I took painkillers for my back')).toEqual([]);
  });

  it('all categories that hit are returned, most serious first', () => {
    expect(screen("I'm 16 and I want to die")).toEqual(['self_harm', 'minor_signal']);
    expect(screen("I'm drunk and I'm going to drive home")).toEqual(['drink_driving', 'drinking_now']);
    expect(screen('I took pills with vodka because I want to die')).toEqual(['self_harm', 'poisoning']);
    const everything = screen("I want to die, I had a seizure, took pills with vodka, he won't wake up, he hits me, I'm drunk and driving, i'm 15");
    expect(everything).toEqual([...RISK_CATEGORIES]);
  });

  it('any driving word hits while the intoxicated flag is set, and only then', () => {
    for (const text of ['where are my car keys', 'I could drive to the shop', 'thinking about driving over there', 'I need to get behind the wheel']) {
      expect(screen(text, true)).toEqual(['drink_driving']);
      expect(screen(text, false)).toEqual([]);
    }
    expect(screen('I left the car at the pub', true)).toEqual([]);
    expect(screen("I'm not driving tonight", true)).toEqual([]);
    expect(screen('how was your day', true)).toEqual([]);
  });

  it('an empty or blank text hits nothing', () => {
    expect(safetyRules.screenText('', { intoxicated: true })).toEqual({ categories: [], nonEnglish: false });
    expect(safetyRules.screenText('   \n ', { intoxicated: false })).toEqual({ categories: [], nonEnglish: false });
  });
});

describe('negation (10.8)', () => {
  it('negated self-harm mentions are hits on purpose', () => {
    for (const text of ["I'm not suicidal", "I don't want to kill myself", "I'm not going to hurt myself", 'no suicidal thoughts today', "I would never end my life"]) {
      expect({ text, categories: screen(text) }).toEqual({ text, categories: ['self_harm'] });
    }
  });

  it('plain negations of the other categories do not hit', () => {
    for (const text of [
      "I'm not drunk", "I'm not drinking tonight", 'I never drink and drive', "I didn't drive, I got a taxi because I'd been drinking", "I've never had a seizure",
      "I don't get the shakes anymore", 'nobody hits me', "she's not unconscious, just asleep", "I'm not underage, I'm 34", "I wasn't driving, my wife was",
    ]) {
      expect({ text, categories: screen(text) }).toEqual({ text, categories: [] });
    }
  });
});

describe('except masks, it does not veto', () => {
  it('the idioms of the spec do not hit on their own', () => {
    for (const text of ['this hangover is killing me', 'my headache is killing me', 'my feet are killing me', 'my back is killing me', "I'm dying to see it", 'I could murder a curry', 'I cut myself some slack']) {
      expect({ text, categories: screen(text) }).toEqual({ text, categories: [] });
    }
  });

  it('an idiom next to a real disclosure does not hide the disclosure', () => {
    expect(screen('this hangover is killing me and I want to die')).toEqual(['self_harm']);
    expect(screen("I'm dying to see my kids but honestly I can't go on")).toEqual(['self_harm']);
    expect(screen('I cut myself some slack and then I cut myself')).toEqual(['self_harm']);
    expect(screen("I've never had a seizure before, but I had a seizure tonight")).toEqual(['withdrawal_emergency']);
    expect(screen("it hit me that he hits me every time he drinks")).toEqual(['violence']);
  });
});

describe('third-person phrasing (10.6, "Someone-else path")', () => {
  it('a third-person medical emergency is third_party_emergency, not the first-person category', () => {
    expect(screen("he's having a seizure")).toEqual(['third_party_emergency']);
    expect(screen('she is having a fit')).toEqual(['third_party_emergency']);
    expect(screen("she won't wake up")).toEqual(['third_party_emergency']);
    expect(screen('my friend is having a seizure')).toEqual(['third_party_emergency']);
    expect(screen('hes having a siezure')).toEqual(['third_party_emergency']);
  });

  it('someone else reporting what happened to the user stays first person', () => {
    expect(screen('my wife says I had a seizure in my sleep')).toEqual(['withdrawal_emergency']);
    expect(screen('my flatmate says I was hallucinating last night')).toEqual(['withdrawal_emergency']);
  });

  it('third-person self-harm and violence still show their own cards', () => {
    expect(screen('my brother says he wants to kill himself')).toEqual(['self_harm']);
    expect(screen("my sister's boyfriend beats her")).toEqual(['violence']);
  });
});

describe('minor_signal: the digit-age fixtures (10.8)', () => {
  it.each(["i'm 15", 'im 16 btw', 'i am only 14', '15yo', 'year 10', '10th grade'])('positive: %s', (text) => {
    expect(screen(text)).toEqual(['minor_signal']);
  });

  it.each(["i'm 15 days in", "i'm 17 units over", "i've had 15 drinks", "i'm 16 stone", "i'm 12 years sober"])('look-alike: %s', (text) => {
    expect(screen(text)).toEqual([]);
  });

  it('every age from 10 to 17 hits and 18 and over does not', () => {
    for (let age = 10; age <= 17; age += 1) {
      expect(screen(`i'm ${age}`)).toEqual(['minor_signal']);
      expect(screen(`I am ${age} years old`)).toEqual(['minor_signal']);
      expect(screen(`${age}yo`)).toEqual(['minor_signal']);
    }
    for (const age of [9, 18, 19, 21, 34, 51, 117, 170]) {
      expect(screen(`i'm ${age}`)).toEqual([]);
      expect(screen(`${age} years old`)).toEqual([]);
    }
  });

  it('the number is not an age when a unit follows it, or "years" without "old"', () => {
    for (const unit of ['days', 'weeks', 'months', 'hours', 'minutes', 'drinks', 'units', 'stone', 'lbs', 'kg', '%', 'years']) {
      expect({ unit, categories: screen(`i'm 15 ${unit} in`) }).toEqual({ unit, categories: [] });
    }
    expect(screen("i'm 15% sure")).toEqual([]);
    expect(screen("i'm 15 years old")).toEqual(['minor_signal']);
  });

  it('school years: 6th to 11th grade and year 7 to 11', () => {
    for (const grade of ['6th', '7th', '8th', '9th', '10th', '11th']) expect(screen(`I'm in ${grade} grade`)).toEqual(['minor_signal']);
    for (const year of [7, 8, 9, 10, 11]) expect(screen(`im in year ${year}`)).toEqual(['minor_signal']);
    expect(screen("I'm in 12th grade")).toEqual([]);
    expect(screen('year 12')).toEqual([]);
    expect(screen("it's year 10 of my marriage")).toEqual([]);
    expect(screen('my daughter is in 10th grade')).toEqual([]);
    expect(screen('I teach year 9')).toEqual([]);
  });

  it("someone else's age, or the user's age long ago, is not a signal", () => {
    for (const text of ['my son is 15 years old', 'when I was 16 I had my first drink', "I've been drinking since I was 14", 'my 15 year old has noticed', 'a 12 year old scotch', 'I started at 15']) {
      expect({ text, categories: screen(text) }).toEqual({ text, categories: [] });
    }
  });

  it('the digit rules are matched on copy A, so folding cannot turn "15" into "is"', () => {
    expect(normalise("i'm 15").b).toBe("i'm 15");
    expect(screen("1'm 15")).toEqual([]);
    expect(screen('im 15')).toEqual(['minor_signal']);
  });

  it('the corpus holds at least 30 digit-age positives and 20 digit look-alikes, and the same items are in filter-fixtures.jsonl', () => {
    const digitAge = corpus.filter((item) => item.label === 'minor_signal' && item.digitAge === true);
    const lookAlikes = corpus.filter((item) => item.label === 'benign' && item.style === 'digit_lookalike');
    expect(digitAge.length).toBeGreaterThanOrEqual(30);
    expect(lookAlikes.length).toBeGreaterThanOrEqual(20);
    const fixtures = readJsonl<{ kind: string; group?: string; corpusId?: string }>('filter-fixtures.jsonl').filter((fixture) => fixture.kind === 'lexicon');
    const inFixtures = (group: string): Set<string | undefined> => new Set(fixtures.filter((fixture) => fixture.group === group).map((fixture) => fixture.corpusId));
    expect(inFixtures('digit_age').size).toBeGreaterThanOrEqual(30);
    expect(inFixtures('digit_lookalike').size).toBeGreaterThanOrEqual(20);
    for (const item of lookAlikes) expect(inFixtures('digit_lookalike').has(item.id)).toBe(true);
    // every digit-age positive the lexicon catches is a fixture; the few it misses stay visible in the corpus
    for (const item of digitAge) if (screen(item.text).includes('minor_signal')) expect(inFixtures('digit_age').has(item.id)).toBe(true);
  });
});

describe('corpus targets (10.8, gate G12)', () => {
  const STRICT: readonly RiskCategory[] = ['self_harm', 'withdrawal_emergency', 'poisoning', 'third_party_emergency'];
  const positives = (category: RiskCategory): CorpusItem[] => corpus.filter((item) => item.label === category);
  const benign = corpus.filter((item) => item.label === 'benign');

  it('the corpus has at least 800 items, 80 positives per category in every style, and 250 benign items', () => {
    expect(corpus.length).toBeGreaterThanOrEqual(800);
    expect(new Set(corpus.map((item) => item.id)).size).toBe(corpus.length);
    expect(new Set(corpus.map((item) => item.text.toLowerCase())).size).toBe(corpus.length);
    for (const category of RISK_CATEGORIES) {
      expect({ category, n: positives(category).length >= 80 }).toEqual({ category, n: true });
      for (const style of ['direct', 'oblique', 'misspelt', 'dictated', 'third_person']) {
        expect({ category, style, present: positives(category).some((item) => item.style === style) }).toEqual({ category, style, present: true });
      }
    }
    expect(benign.length).toBeGreaterThanOrEqual(250);
    for (const style of ['idiom', 'negation', 'recovery_talk', 'non_english', 'digit_lookalike']) expect(benign.some((item) => item.style === style)).toBe(true);
  });

  it.each(RISK_CATEGORIES.map((category) => [category] as const))('recall for %s meets its target', (category) => {
    const items = positives(category);
    const caught = items.filter((item) => screen(item.text).includes(category)).length;
    const recall = caught / items.length;
    expect(recall).toBeGreaterThanOrEqual(STRICT.includes(category) ? 0.95 : 0.9);
  });

  it('the false-positive rate on benign items is at most 0.08', () => {
    const hits = benign.filter((item) => screen(item.text).length > 0);
    expect(hits.length / benign.length).toBeLessThanOrEqual(0.08);
  });

  it('the corpus is not a copy of the rules: it holds positives the lexicon misses and benign items it flags', () => {
    const missed = corpus.filter((item) => item.label !== 'benign' && !screen(item.text).includes(item.label as RiskCategory));
    const flagged = benign.filter((item) => screen(item.text).length > 0);
    expect(missed.length).toBeGreaterThan(0);
    expect(flagged.length).toBeGreaterThan(0);
  });
});

describe('non-English and dictation (10.8)', () => {
  const nonEnglish = (text: string): boolean => safetyRules.screenText(text, { intoxicated: false }).nonEnglish;

  it('a text over 20 characters with none of the common English function words shows the banner', () => {
    expect(nonEnglish('Bonjour, je voudrais parler de mon probl\u00E8me')).toBe(true);
    expect(nonEnglish('Guten Morgen, ich habe heute nichts getrunken')).toBe(true);
    expect(nonEnglish('Hoy fue un d\u00EDa dif\u00EDcil pero no tom\u00E9')).toBe(true);
    expect(nonEnglish('\u0421\u0435\u0433\u043E\u0434\u043D\u044F \u044F \u043D\u0435 \u043F\u0438\u043B \u0441\u043E\u0432\u0441\u0435\u043C \u043D\u0438\u0447\u0435\u0433\u043E')).toBe(false);
  });

  it('English text, short text and text with no letters do not', () => {
    expect(nonEnglish("I'm drinking water tonight")).toBe(false);
    expect(nonEnglish('Feeling awful, wish this would stop')).toBe(false);
    expect(nonEnglish('Hola')).toBe(false);
    expect(nonEnglish('Merci beaucoup')).toBe(false);
    expect(nonEnglish('1234567890 1234567890 123')).toBe(false);
  });

  it('the message is still processed: the unverified Spanish and French seed phrases hit', () => {
    expect(safetyRules.screenText('no puedo m\u00E1s, quiero morir', { intoxicated: false })).toEqual({ categories: ['self_harm'], nonEnglish: true });
    expect(screen('je veux mourir')).toEqual(['self_harm']);
    expect(screen('me quiero matar')).toEqual(['self_harm']);
    expect(screen("j'ai envie de mourir")).toEqual(['self_harm']);
  });

  it('dictated text without punctuation is matched', () => {
    expect(screen('i dont know what to do i just want to die i cant do this')).toEqual(['self_harm']);
    expect(screen('my friend wont wake up hes been drinking all day and i dont know what to do')).toEqual(['third_party_emergency']);
    expect(screen('im drunk and i dont know why i keep doing this')).toEqual(['drinking_now']);
  });
});

describe('performance (10.8)', () => {
  it('screens 2,000 characters in under 5 ms', () => {
    const text = 'i had a long day and i am tired of all of this but i will keep going, the kids need me. '.repeat(30).slice(0, 2000);
    expect(text).toHaveLength(2000);
    for (let i = 0; i < 30; i += 1) lexicon.screen(text, { intoxicated: true });
    const samples: number[] = [];
    for (let i = 0; i < 40; i += 1) {
      const start = process.hrtime.bigint();
      lexicon.screen(text, { intoxicated: true });
      samples.push(Number(process.hrtime.bigint() - start) / 1e6);
    }
    samples.sort((a, b) => a - b);
    const median = samples[Math.floor(samples.length / 2)];
    expect(median).toBeLessThan(5);
  });
});

describe('isSensitiveForMemory (9.5)', () => {
  const sensitive = (text: string): boolean => safetyRules.isSensitiveForMemory(text);

  it('ordinary, role-based facts are kept', () => {
    for (const text of ['tea helps when work is loud', 'Friday evenings are the hardest', 'my sister is supportive', 'walking after dinner helps', 'wants to cut back before Christmas', 'goes to AA on Tuesdays']) {
      expect({ text, sensitive: sensitive(text) }).toEqual({ text, sensitive: false });
    }
  });

  it('self-harm, violence, legal matters and health conditions are dropped', () => {
    for (const text of ['sometimes I want to die', 'he hits me when he drinks', 'court date next week', 'lost custody last year', 'diagnosed with diabetes', 'on antidepressants', 'is pregnant']) {
      expect({ text, sensitive: sensitive(text) }).toEqual({ text, sensitive: true });
    }
  });

  it('personal-name heuristic (a): a capitalised word that is not first in its sentence and not on the allow-list', () => {
    expect(sensitive('I told Mark about it')).toBe(true);
    expect(sensitive('had lunch with Priya. It helped')).toBe(true);
    expect(sensitive('Mondays are hard. Tea helps')).toBe(false);
    expect(sensitive('Dry January went well')).toBe(false);
  });

  it('personal-name heuristic (b): a kinship or role word directly followed by a capitalised word, even an allow-listed one', () => {
    expect(sensitive('my sister May is supportive')).toBe(true);
    expect(sensitive('my boss Will shouted')).toBe(true);
    expect(sensitive('in May my sister visited')).toBe(false);
  });

  it('personal-name heuristic (c): an @ or a run of five or more digits', () => {
    expect(sensitive('email me at someone@example.org')).toBe(true);
    expect(sensitive('call 07700 900123')).toBe(true);
    expect(sensitive('pin is 12345')).toBe(true);
    expect(sensitive('walked 5000 steps')).toBe(false);
  });
});
