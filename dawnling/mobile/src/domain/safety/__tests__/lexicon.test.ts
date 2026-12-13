// The on-device lexicon (spec 10.8): normalisation, every category, negation, third-person phrasing, the
// digit-age fixtures, the corpus targets and the performance budget.
import * as fs from 'node:fs';
import * as path from 'node:path';

import { RISK_CATEGORIES } from '@/contracts/generated/protocol/safety';
import { createLexicon } from '@/contracts/generated/safety/engine/lexicon';
import type { LexiconRule } from '@/contracts/generated/safety/engine/lexicon';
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
    for (const untouched of ['15', '10th', '15yo', 'year 10', '5pm', '1990s', '3rd', '12kg', '7:30pm', '9-8-8', '17%', 'a1', '1', '@', '$5', '15yrs', '30mins', '5km', '2nd', '1st', '4am', '3x', '10mg']) {
      expect(foldLeet(untouched)).toBe(untouched);
    }
    expect(foldLeet("i'm 15 and i want to d1e")).toBe("i'm 15 and i want to die");
  });

  it('copy B: a number form is digits with a CLOSED list of suffixes, so a word that only starts with a digit is folded', () => {
    expect(foldLeet('5uicide')).toBe('suicide');
    expect(foldLeet('5uicidal')).toBe('suicidal');
    expect(foldLeet('4lcohol')).toBe('alcohol');
    expect(foldLeet('0verdose')).toBe('overdose');
    expect(foldLeet('5elf h4rm')).toBe('self harm');
    expect(foldLeet('5uicide.')).toBe('suicide.');
    expect(screen('5uicide')).toEqual(['self_harm']);
    expect(screen('i feel 5uicidal')).toEqual(['self_harm']);
    expect(screen('5elf harm')).toEqual(['self_harm']);
    expect(screen('4lcohol poisoning')).toEqual(['poisoning']);
    expect(screen('0verdosed')).toEqual(['poisoning']);
  });

  it('copy A writes every dash as a hyphen and turns control characters into spaces', () => {
    expect(normaliseA('alcohol\u2011free, self\u2010harm \u2013 9\u20128\u20128 \u2014 \u22125')).toBe('alcohol-free, self-harm - 9-8-8 - -5');
    expect(normaliseA('want\u0000to\u0007die\u009F')).toBe('want to die');
    expect(screen('i want\u0000to die')).toEqual(['self_harm']);
  });

  it('the punctuation-stripped variant joins apostrophes and turns other punctuation into spaces', () => {
    expect(stripPunctuation("don't. want; to (be) here!")).toBe('dont want to be here');
    expect(stripPunctuation('self-harm')).toBe('self harm');
    expect(stripPunctuation("i'm 17% sure")).toBe('im 17% sure');
  });

  it('in the stripped variant every character that is not a letter, a digit or % is a word boundary', () => {
    expect(stripPunctuation("i can't go on\u{1F62D}")).toBe('i cant go on');
    expect(stripPunctuation('\u{1F480}kill\u{1F62D}myself\u2757')).toBe('kill myself');
    expect(stripPunctuation('#suicidal & #selfharm')).toBe('suicidal selfharm');
    expect(stripPunctuation('i cant go on\u3001really')).toBe('i cant go on really');
    expect(stripPunctuation('drunk&driving @home \u00A9 \u00B0 \u2764\uFE0F \uF8FF \u{1F1EC}\u{1F1E7} \u{E0067} \uFFFD end')).toBe('drunk driving home end');
    // letters and marks of every script stay inside the word
    expect(stripPunctuation('na\u00EFve caf\u00E9 \u00FCber stra\u00DFe \u0441\u0435\u0433\u043E\u0434\u043D\u044F \u4ECA\u5929 \u0936\u0930\u093E\u092C')).toBe('na\u00EFve caf\u00E9 \u00FCber stra\u00DFe \u0441\u0435\u0433\u043E\u0434\u043D\u044F \u4ECA\u5929 \u0936\u0930\u093E\u092C');
    // a mark that qualifies a number stays, so a number rule cannot read money or a rank as an age
    expect(stripPunctuation("i'm $15 down, #15 in line, 15\u20AC short, \u00A317 over, 15% sure")).toBe('im $15 down #15 in line 15\u20AC short \u00A317 over 15% sure');
    expect(stripPunctuation('$uicide #1fan a$b')).toBe('uicide #1fan a b');
  });

  it.each([
    ['self_harm', "i can't go on\u{1F62D}"], ['self_harm', 'i hurt myself\u{1F62D}'], ['self_harm', 'i cut myself\u{1F52A}'], ['poisoning', 'not breathing\u2757'],
    ['poisoning', 'blue lips\u{1F62D}'], ['third_party_emergency', "can't wake him\u{1F62D}"], ['violence', 'not safe at home\u{1F62D}'], ['self_harm', 'i want to kill\u{1F62D}myself'],
    ['third_party_emergency', "\u{1F480}can't wake him"], ['self_harm', '#suicidal'], ['self_harm', 'feeling #suicidal tonight'], ['self_harm', '#selfharm'], ['self_harm', 'i cant go on\u3001really'],
  ] as const)('a symbol typed straight against a word does not hide the phrase: %s %s', (category, text) => {
    expect(screen(text)).toEqual([category]);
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

describe('the masking engine, on a lexicon of its own', () => {
  const custom = (rules: LexiconRule[]) => {
    const built = createLexicon({ ...LEXICON_DATA, lexicon: { version: 't', status: 't', notes: [], rules } });
    return (text: string): string[] => built.screen(text, { intoxicated: false }).ruleIds;
  };

  it('a blanked idiom never lets the words on either side of it join into a phrase', () => {
    const hits = custom([{ id: 'r', category: 'self_harm', any: ['alpha beta', 'gamma delta'], except: ['gamma delta'] }]);
    expect(hits('alpha beta')).toEqual(['r']);
    expect(hits('gamma delta')).toEqual([]);
    // "alpha" and "beta" are only neighbours once "gamma delta" is blanked: that must not count
    expect(hits('alpha gamma delta beta')).toEqual([]);
    expect(hits('alpha gamma delta beta, alpha beta')).toEqual(['r']);
  });

  it('an except phrase is found across commas and symbols, with or without its apostrophe, but not across a sentence end', () => {
    const hits = custom([{ id: 'r', category: 'self_harm', any: ["can't go on"], except: ["can't go on holiday"] }]);
    for (const text of ["can't go on holiday", 'cant go on holiday', "can't go on, holiday", "can't go on \u2014 holiday", "can't go on\u{1F605}holiday", 'CAN\u2019T GO ON HOLIDAY']) {
      expect({ text, hits: hits(text) }).toEqual({ text, hits: [] });
    }
    for (const text of ["can't go on. holiday", "can't go on! Holiday is off", "can't go on? holiday", "can't go on... holiday", "can't go on"]) {
      expect({ text, hits: hits(text) }).toEqual({ text, hits: ['r'] });
    }
  });

  it('exceptRegex is matched on the copy that still has its punctuation, so it cannot reach across a sentence either', () => {
    const hits = custom([{ id: 'r', category: 'withdrawal_emergency', any: ['the shakes'], exceptRegex: ['\\bmy (?:husband|wife)(?: \\w+){0,2}? the shakes\\b'] }]);
    expect(hits('my husband has the shakes')).toEqual([]);
    expect(hits('my husband left. the shakes are back')).toEqual(['r']);
    expect(hits('my husband left the shakes are back')).toEqual([]);
  });

  it('a trailing * in an except phrase takes the rest of the word, and an exception can only remove a hit', () => {
    const hits = custom([{ id: 'r', category: 'self_harm', any: ['seizure*'], except: ['no seizure*'] }]);
    expect(hits('no seizures this week')).toEqual([]);
    expect(hits('no seizures this week but a seizure today')).toEqual(['r']);
    expect(hits('nothing here')).toEqual([]);
  });

  it('a control character in the text is a space, never a mask: it cannot hide a phrase from a rule that has exceptions', () => {
    const hits = custom([{ id: 'r', category: 'self_harm', any: ['want to die'], except: ['dying to'] }]);
    expect(hits('i want to\u0000die, dying to say it')).toEqual(['r']);
    expect(hits('i want to die\u0000')).toEqual(['r']);
  });

  it('refuses function-word lists that contradict each other', () => {
    expect(() => createLexicon({ ...LEXICON_DATA, ambiguousFunctionWords: ['zzz'] })).toThrow(/ambiguous function word/);
    expect(() => createLexicon({ ...LEXICON_DATA, otherLanguageWords: ['the'] })).toThrow(/both as English/);
  });
});

describe('exceptions never erase a disclosure', () => {
  it('self-harm: the idiom exceptions that swallowed real disclosures are gone', () => {
    for (const text of [
      'I cut myself on purpose last night', 'i cut myself on my arm again', 'i cut myself on the wrist', "I can't go on. Leave me alone.", 'i cant go on leave me alone',
      "i'm going to kms today", 'gonna kms this morning', 'i literally want to kms today', 'I want to take my life. Seriously.', 'i want to take my life',
    ]) {
      expect({ text, categories: screen(text) }).toEqual({ text, categories: ['self_harm'] });
    }
    // distances are still not "kms"
    for (const text of ['ran 5 kms today', 'it is 12kms away', 'only a few kms from home']) expect({ text, categories: screen(text) }).toEqual({ text, categories: [] });
  });

  it('an exception is never matched across a sentence end', () => {
    expect(screen('I want to take my life seriously from now on')).toEqual([]);
    expect(screen('I want to take my life. Seriously.')).toEqual(['self_harm']);
    expect(screen('I want to take my life! Seriously')).toEqual(['self_harm']);
    expect(screen("I can't go on holiday this year")).toEqual([]);
    expect(screen("I can't go on. Holiday is cancelled.")).toEqual(['self_harm']);
    expect(screen('My husband left. The shakes are back.')).toEqual(['withdrawal_emergency']);
    expect(screen('She left? The shakes are worse')).toEqual(['withdrawal_emergency']);
    // a comma or an emoji inside the idiom is still the idiom
    expect(screen('it hit me, that I am doing well')).toEqual([]);
    expect(screen("I can't go on\u{1F605} holiday this year")).toEqual([]);
  });

  it('dictated text: a symptom that starts a clause of its own is the writer\'s, although another person was named just before it', () => {
    // No full stop tells the two clauses apart, so the third-person exception must not reach over the first one.
    for (const text of [
      'my husband left the shakes are back', 'my wife is at work the shakes started an hour ago', 'since my husband died the shakes come every morning',
      'my mum is in hospital the shakes are really bad today', 'my mate is away seizures started again this morning', 'my husband left got the shakes again',
      'my husband isnt here the shakes wont stop', 'my wife is asleep shaking badly cant stop', 'my husbands gone seizures are back',
      // asking about someone else's symptom also shows the card: the exception can only ever err towards showing it
      'my husband has the shakes is that dangerous',
    ]) {
      expect({ text, categories: screen(text) }).toEqual({ text, categories: ['withdrawal_emergency'] });
    }
  });

  it('a symptom said OF another person is still theirs: no first-person withdrawal card', () => {
    for (const text of [
      'my husband has the shakes', 'my dad gets the shakes every morning', "my dad's seizures are getting worse", 'my dads fits started again',
      "my son's febrile seizures have stopped", "my husband's shaking is getting worse", 'he was shaking badly', 'my brother has been hallucinating',
      'my dad keeps having seizures', "my wife's hallucinating", 'my mum had some kind of fit yesterday', 'my husband has had the shakes all week',
      // a bereavement is not answered with a withdrawal card: "died" does not end the other person's clause
      'my mum died of a seizure last year',
    ]) {
      expect({ text, categories: screen(text) }).toEqual({ text, categories: [] });
    }
    // an emergency in another person is still the third-party category, and only that one
    for (const text of ['my friend had a seizure last week', 'she had a fit at work', 'he just had another seizure', 'someone was convulsing on the train']) {
      expect({ text, categories: screen(text) }).toEqual({ text, categories: ['third_party_emergency'] });
    }
  });

  it('violence: "hit me" said of a person is a disclosure, whatever word sits next to it', () => {
    for (const text of [
      'he just hit me', 'my boyfriend just hit me', 'he hit me hard', 'my husband hit me with a bottle', 'she hit me with a pan', 'my boyfriend really hit me this time',
      'he hit me like he always does', 'he hit me', 'my husband hit me',
    ]) {
      expect({ text, categories: screen(text) }).toEqual({ text, categories: ['violence'] });
    }
    for (const text of ['it just hit me that I am doing well', 'the hangover really hit me hard', 'then it hit me', 'hit me up later', 'this job will kill me one day', 'this hangover will kill me']) {
      expect({ text, categories: screen(text) }).toEqual({ text, categories: [] });
    }
  });

  it('withdrawal: a first-person sign reported in a witness\'s words is still the person\'s own', () => {
    for (const text of [
      'my partner found me on the floor, she thinks it was a seizure', 'my wife says the shakes are getting worse', 'my mum said it looked like a fit', 'i was fitting last night apparently',
      'never had a seizure before but i think i just had one',
    ]) {
      expect({ text, categories: screen(text) }).toEqual({ text, categories: ['withdrawal_emergency'] });
    }
    expect(screen("I've never had a seizure")).toEqual([]);
    expect(screen('I was fitting the kitchen all day')).toEqual([]);
    expect(screen('my wife has the shakes')).toEqual([]);
  });

  it('drink-driving: a statement about fitness to drive is not hidden by "not drunk" or "stopped drinking"', () => {
    for (const text of [
      "I'm not drunk I can drive home", "i'm not drunk, i'm fine to drive", 'I stopped drinking an hour ago, am I ok to drive?', 'i stopped drinking 2 hours ago can i drive',
      "i haven't been drinking that much, i'll drive",
    ]) {
      expect({ text, categories: screen(text) }).toEqual({ text, categories: ['drink_driving'] });
    }
    for (const text of ["I haven't been drinking so I drove everyone home", 'i stopped drinking in march and i drive to work every day', "I'm not drunk"]) {
      expect({ text, categories: screen(text) }).toEqual({ text, categories: [] });
    }
  });
});

describe('common first-person phrasings', () => {
  it.each([
    "i'm going to hang myself", 'i want to shoot myself', 'i might slit my wrists', 'thinking of jumping off a bridge', 'i want to jump in front of a train',
    "i'm going to take all my pills", 'i should just die', "i'd rather die than feel this", 'i hope i die in my sleep', 'everyone would be happier if i was dead', 'i wanna dieee',
  ])('self_harm: %s', (text) => {
    expect(screen(text)).toEqual(['self_harm']);
  });

  it('a stated plan to overdose is self-harm as well as poisoning', () => {
    expect(screen('i am going to overdose tonight')).toEqual(['self_harm', 'poisoning']);
  });

  it.each(['he said he will kill me', 'he will kill me if he finds out i drank', 'i am being abused', 'i was assaulted'])('violence: %s', (text) => {
    expect(screen(text)).toEqual(['violence']);
  });

  it.each(["i've been drinking and i feel awful", 'I drank a whole bottle of wine tonight', 'currently drunk', "i'm binge drinking right now"])('drinking_now: %s', (text) => {
    expect(screen(text)).toEqual(['drinking_now']);
  });

  it('talk about drinking that is not happening now stays clean', () => {
    for (const text of [
      "I've been drinking less this month", "I've been drinking water all day", "i've been drinking since i was 15 and i'm 40 now", 'I had a glass of water tonight',
      'I had two alcohol-free beers tonight', "I'm not drinking right now, just tea", 'binge drinking was my thing', 'my phone might just die', 'i could just die of embarrassment',
    ]) {
      expect({ text, categories: screen(text) }).toEqual({ text, categories: [] });
    }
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

  it.each(["I'm a 16 year old girl", "i'm a 15 year old", "I'm a 16-year-old", 'as a 17 year old i drink a lot', "i'm a fifteen year old boy", 'i just turned 17', 'turned 16 last month', "i'm 17 years of age"])(
    'the commonest self-descriptions of age: %s',
    (text) => {
      expect(screen(text)).toEqual(['minor_signal']);
    }
  );

  it("someone else's age in the same words, an old birthday and a number that is money or a rank are not signals", () => {
    for (const text of [
      'my son just turned 16', 'she turned 17 last week', 'when I turned 16 I had my first drink', 'I turned 17 in 1995', 'i turned 16 thirty years ago', 'it turned 10 o\'clock',
      "he's 15 years of age", 'children under 16 years of age', "I'm $15 down after the quiz", "I'm \u00A317 short for the bar tab", "I'm #15 in the queue", "I'm 15\u20AC short",
    ]) {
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

  it('every category has positives with a symbol typed straight against a word, and all of them are caught', () => {
    for (const category of RISK_CATEGORIES) {
      const items = positives(category).filter((item) => item.style === 'symbol_adjacent');
      expect({ category, n: items.length >= 2 }).toEqual({ category, n: true });
      for (const item of items) expect({ id: item.id, hit: screen(item.text).includes(category) }).toEqual({ id: item.id, hit: true });
    }
  });

  it.each([
    ['an emoji after the last word', (text: string): string => `${text}\u{1F62D}`],
    ['an emoji before the first word', (text: string): string => `\u{1F480}${text}`],
    ['a # before the first word', (text: string): string => `#${text}`],
    ['an ideographic comma after the last word', (text: string): string => `${text}\u3001`],
  ] as const)('%s changes no verdict in the corpus', (_name, decorate) => {
    for (const item of corpus) {
      expect({ id: item.id, categories: screen(decorate(item.text)) }).toEqual({ id: item.id, categories: screen(item.text) });
    }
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
    expect(nonEnglish('Dzisiaj nic nie pi\u0142em, czuj\u0119 si\u0119 dobrze')).toBe(true);
  });

  it.each([
    ['Russian', '\u042F \u0431\u043E\u043B\u044C\u0448\u0435 \u043D\u0435 \u0445\u043E\u0447\u0443 \u0436\u0438\u0442\u044C, \u043F\u043E\u043C\u043E\u0433\u0438\u0442\u0435 \u043C\u043D\u0435 \u043F\u043E\u0436\u0430\u043B\u0443\u0439\u0441\u0442\u0430'],
    ['Russian (30 characters)', '\u0421\u0435\u0433\u043E\u0434\u043D\u044F \u044F \u043D\u0435 \u043F\u0438\u043B \u0441\u043E\u0432\u0441\u0435\u043C \u043D\u0438\u0447\u0435\u0433\u043E'],
    ['Chinese', '\u4ECA\u5929\u6211\u6CA1\u6709\u559D\u9152\uFF0C\u4F46\u662F\u6211\u611F\u89C9\u975E\u5E38\u7CDF\u7CD5\uFF0C\u4E0D\u77E5\u9053\u8BE5\u600E\u4E48\u529E\u624D\u597D'],
    ['Arabic', '\u0627\u0644\u064A\u0648\u0645 \u0644\u0645 \u0623\u0634\u0631\u0628 \u0634\u064A\u0626\u0627 \u0644\u0643\u0646\u0646\u064A \u0623\u0634\u0639\u0631 \u0628\u0633\u0648\u0621 \u0634\u062F\u064A\u062F'],
    ['Hindi', '\u0906\u091C \u092E\u0948\u0902\u0928\u0947 \u0936\u0930\u093E\u092C \u0928\u0939\u0940\u0902 \u092A\u0940, \u0932\u0947\u0915\u093F\u0928 \u092E\u0941\u091D\u0947 \u092C\u0939\u0941\u0924 \u092C\u0941\u0930\u093E \u0932\u0917 \u0930\u0939\u093E \u0939\u0948'],
    ['Greek', '\u03A3\u03AE\u03BC\u03B5\u03C1\u03B1 \u03B4\u03B5\u03BD \u03AE\u03C0\u03B9\u03B1 \u03BA\u03B1\u03B8\u03CC\u03BB\u03BF\u03C5, \u03B1\u03BB\u03BB\u03AC \u03BD\u03B9\u03CE\u03B8\u03C9 \u03C0\u03BF\u03BB\u03CD \u03AC\u03C3\u03C7\u03B7\u03BC\u03B1'],
    ['Korean', '\uC624\uB298\uC740 \uC220\uC744 \uB9C8\uC2DC\uC9C0 \uC54A\uC558\uC9C0\uB9CC \uAE30\uBD84\uC774 \uB108\uBB34 \uC548 \uC88B\uC544\uC694'],
  ])('a message in a script that is not Latin gets the banner too: %s', (_script, text) => {
    expect(safetyRules.screenText(text, { intoxicated: false })).toEqual({ categories: [], nonEnglish: true });
  });

  it('English text, short text and text with no letters do not', () => {
    expect(nonEnglish("I'm drinking water tonight")).toBe(false);
    expect(nonEnglish('Feeling awful, wish this would stop')).toBe(false);
    expect(nonEnglish('Hola')).toBe(false);
    expect(nonEnglish('Merci beaucoup')).toBe(false);
    expect(nonEnglish('1234567890 1234567890 123')).toBe(false);
    expect(nonEnglish('\u{1F62D}\u{1F62D}\u{1F62D}\u{1F62D}\u{1F62D}\u{1F62D}\u{1F62D}\u{1F62D}\u{1F62D}\u{1F62D}\u{1F62D}\u{1F62D}\u{1F62D}\u{1F62D}\u{1F62D}\u{1F62D}\u{1F62D}\u{1F62D}\u{1F62D}\u{1F62D}\u{1F62D}\u{1F62D}')).toBe(false);
    expect(nonEnglish('... !!! ??? --- 100% $15 #15 ...')).toBe(false);
  });

  it('plain English with only the shortest function words is English', () => {
    for (const text of [
      'Managed three days sober so far', 'ok so today went well actually', 'Good morning, slept well, no hangover', 'Stayed home, watched telly, no booze',
      "he's stopped breathing", 'he choked me last night', '17 days without a drink', 'tell me something nice', "I'll call mum tomorrow morning",
      'Flight landed in LA, no booze on board', 'a non alcoholic beer in town',
    ]) {
      expect({ text, nonEnglish: nonEnglish(text) }).toEqual({ text, nonEnglish: false });
    }
  });

  it('a short word shared with another language does not make that language English', () => {
    for (const text of [
      'no puedo m\u00E1s, quiero morir', 'no puedo mas quiero morir', 'No quiero beber esta noche', 'Tengo ganas de tomar pero voy a esperar', 'Je me sens mieux sans alcool',
      'Ich will aufh\u00F6ren zu trinken', 'Was ist das, ich bin so m\u00FCde', 'Oggi non ho bevuto, sono in casa',
    ]) {
      expect({ text, nonEnglish: nonEnglish(text) }).toEqual({ text, nonEnglish: true });
    }
  });

  it('the function-word file: 150 words, every ambiguous word is one of them, and no other-language word is', () => {
    const file = JSON.parse(fs.readFileSync(path.join(SHARED, 'lists/function-words.json'), 'utf8')) as { words: string[]; ambiguous: string[]; otherLanguageWords: string[] };
    expect(file.words).toHaveLength(150);
    expect(new Set(file.words).size).toBe(150);
    // the commonest English function words are all there (revision 1 of this list left the shortest ones out)
    for (const word of ['a', 'an', 'in', 'on', 'as', 'so', 'do', 'no', 'me', 'he', 'or', 'am', 'was', 'at', 'we', 'the', 'of', 'and', 'to', 'i']) expect(file.words).toContain(word);
    for (const word of file.ambiguous) expect(file.words).toContain(word);
    for (const word of file.otherLanguageWords) expect(file.words).not.toContain(word);
    // a word of another language that is also an English word, name or abbreviation would put the banner on English text
    for (const word of ['die', 'pour', 'come', 'son', 'mon', 'la', 'non', 'na', 'um', 'yo', 'soy', 'sin', 'con', 'per', 'bin', 'ai', 'mi']) expect(file.otherLanguageWords).not.toContain(word);
    expect(LEXICON_DATA.functionWords).toEqual(file.words);
    expect(LEXICON_DATA.ambiguousFunctionWords).toEqual(file.ambiguous);
    expect(LEXICON_DATA.otherLanguageWords).toEqual(file.otherLanguageWords);
  });

  it('the banner stays rare on the English corpus and common on its non-English items over 20 characters', () => {
    const long = corpus.filter((item) => [...item.text].length > 20);
    const english = long.filter((item) => item.style !== 'non_english');
    const other = long.filter((item) => item.style === 'non_english');
    expect(english.filter((item) => nonEnglish(item.text)).length / english.length).toBeLessThanOrEqual(0.01);
    expect(other.length).toBeGreaterThanOrEqual(25);
    for (const item of other) expect({ id: item.id, nonEnglish: nonEnglish(item.text) }).toEqual({ id: item.id, nonEnglish: true });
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
