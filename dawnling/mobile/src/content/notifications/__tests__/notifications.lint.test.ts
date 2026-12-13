// notifications.lint (spec 11.4): what a notification may never say, checked on the fixed deck, plus the
// general language lint of 11.5 (notification copy is in the general set).
import { APP_NAME, SPECIES, SPECIES_ORDER } from '@/contracts/constants';
import { companionRules } from '@/domain/companion';

import { NOTIFICATION_DECK } from '..';

/** Typographic apostrophes and quotes are matched as plain ones, so "don’t lose" is "don't lose". */
const plain = (text: string): string => text.replace(/[\u2018\u2019\u02BC\u2032]/g, "'").replace(/[\u201C\u201D]/g, '"');
/** The sentences of a line: a rule about "a number and the word away" looks at one sentence at a time. */
const sentencesOf = (text: string): string[] => text.split(/[.?!…]+/).map((sentence) => sentence.trim()).filter((sentence) => sentence !== '');

/** In discreet lines: nothing that says what the app is about. */
const DISCREET_BANNED = /\b(?:alcohol\w*|drink\w*|drank|drunk|sober\w*|sobriety|relaps\w*|crav\w*|streaks?|dry|booze\w*|wines?|beers?)\b/i;

/** A digit, the `{n}` slot or a number word. */
const A_NUMBER =
  /\d|\{n\}|\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|sixty|ninety|hundred|a few|a couple|several|many|some)\b/i;
/** Words that make a number a count of time apart. */
const AWAY_WORD = /\b(?:away|gone|apart|since|ago|without|absent|absence|visit\w*|been|last (?:saw|here|time|came|visit\w*))\b/i;
/** A length of time apart that needs no number, and "day 12". */
const AWAY_PHRASE =
  /\ba (?:week|month|year|fortnight|while)\b|\b(?:weeks|months|years|ages)\b|\bday (?:\d+|\{n\}|(?:one|two|three|four|five|six|seven|eight|nine|ten)\b)|\bso long\b|\blong time\b|\bhaven't seen you\b|\b(?:days?|weeks?|months?) since\b/i;

/** In every line. `hit` takes the line with plain apostrophes. */
const BANNED: { name: string; hit: (text: string) => boolean }[] = [
  // any count of days away: a number in the same sentence as a word for being apart, or a length of time apart
  { name: 'a count of days away', hit: (text) => AWAY_PHRASE.test(text) || sentencesOf(text).some((sentence) => A_NUMBER.test(sentence) && AWAY_WORD.test(sentence)) },
  // the pet's neediness
  { name: 'miss / waiting / lonely / sad / hungry / sick', hit: (text) => /\b(?:miss|missed|missing|wait|waits|waiting|waited|lonely|sad|hungry|sick)\b/i.test(text) },
  // pressure
  { name: 'pressure', hit: (text) => /\blast chance\b|\bdon'?t lose\b|\bends in\b|\bhurry\b|\brunning out\b|\btoo late\b/i.test(text) },
  // the companion talking about going quiet or being unwanted
  {
    name: 'going quiet or being unwanted',
    hit: (text) =>
      /\bbother\w*\b|\bstop (?:leaving|writing|sending|messaging|texting)\b|\bwon'?t (?:disturb|write|message|text|nudge)\b|\blast (?:note|message|nudge|one from me)\b|\bfinal\b|\bfarewell\b|\bgoodbye\b|\bleave you (?:alone|be|in peace)\b|\bif you still want\b|\bno more (?:notes|messages|nudges)\b|\bgo(?:ing)? quiet\b|\bfrom now on\b/i.test(
        text
      ),
  },
  { name: 'an exclamation mark', hit: (text) => text.includes('!') },
];
const caught = (text: string): string[] => BANNED.filter(({ hit }) => hit(plain(text))).map(({ name }) => name);

/** A question that asks about drinking: one that names it, or one that asks it without the word. */
const DRINKING_QUESTION_PATTERNS: RegExp[] = [
  // it names drinking, a drink or a slip
  /[^.?!]*\b(?:drink\w*|drank|drunk|alcohol\w*|sober\w*|dry|crav\w*|urge\w*|slip\w*|lapse\w*|booze\w*|wines?|beers?|glass(?:es)?|bottles?|pints?)\b[^.?!]*\?/i,
  // it asks for an amount
  /[^.?!]*\bhow (?:many|much)\b[^.?!]*\?/i,
  // "did you have any", "had one"
  /[^.?!]*\b(?:did|have|had) you (?:have|had) (?:a|any|one|some|another|a few)\b[^.?!]*\?/i,
  /[^.?!]*\bhad (?:a|any|one|some|another|a few)\b[^.?!]*\?/i,
  // it asks how the user held out
  /[^.?!]*\b(?:did|will|could) you (?:make it|manage|stay|hold|cave|give in|stick)\b[^.?!]*\?/i,
  /[^.?!]*\bhave you (?:made it|managed|stayed|held|caved|given in|stuck)\b[^.?!]*\?/i,
  // it asks about last night
  /[^.?!]*\blast night\b[^.?!]*\?/i,
];
const asksAboutDrinking = (text: string): boolean => DRINKING_QUESTION_PATTERNS.some((pattern) => pattern.test(plain(text)));

describe('notifications.lint (11.4)', () => {
  it.each(NOTIFICATION_DECK.filter((line) => line.discreet).map((line) => [line.id, line.text] as const))('discreet line %s names nothing the app is about', (_id, text) => {
    expect(plain(text)).not.toMatch(DISCREET_BANNED);
  });

  it.each(NOTIFICATION_DECK.map((line) => [line.id, line.text] as const))('%s: no days away, no neediness, no pressure, no farewell, no exclamation mark', (_id, text) => {
    expect(caught(text)).toEqual([]);
  });

  it('no line asks a question about drinking, and no line asks more than one question', () => {
    for (const line of NOTIFICATION_DECK) {
      expect({ id: line.id, asksAboutDrinking: asksAboutDrinking(line.text) }).toEqual({ id: line.id, asksAboutDrinking: false });
      expect((line.text.match(/\?/g) ?? []).length).toBeLessThanOrEqual(1);
    }
  });

  it('the title is the companion\'s name, so no line names the app or a species', () => {
    const names = [APP_NAME, ...SPECIES_ORDER.flatMap((species) => [SPECIES[species].name, SPECIES[species].defaultPetName])];
    for (const line of NOTIFICATION_DECK) {
      for (const name of names) expect(line.text).not.toContain(name);
    }
  });

  it('a notification is short: one hundred characters at most', () => {
    for (const line of NOTIFICATION_DECK) expect(line.text.length).toBeLessThanOrEqual(100);
  });

  it('the patterns are live: each catches the kind of line it exists for', () => {
    expect(caught("It's been 5 days. I'm waiting.")).toEqual(['a count of days away', 'miss / waiting / lonely / sad / hungry / sick']);
    expect(caught("I'll stop leaving notes now so I'm not a bother.")).toEqual(['going quiet or being unwanted']);
    expect(caught('Last chance today!')).toEqual(['pressure', 'an exclamation mark']);
    expect(asksAboutDrinking('Did you drink last night?')).toBe(true);
    expect('A dry day').toMatch(DISCREET_BANNED);
  });

  it.each([
    // a count of days away, with a digit, the slot, a number word or no number at all
    ["You've been away 4 days. The path is quiet.", 'a count of days away'],
    ['It has been a week. Come by.', 'a count of days away'],
    ['Day 12 without a visit.', 'a count of days away'],
    ['Three days gone. Still here.', 'a count of days away'],
    ["It's been {n} days.", 'a count of days away'],
    ['Two weeks since your last visit.', 'a count of days away'],
    ['Haven’t seen you in a while.', 'a count of days away'],
    ['It has been a month, I think.', 'a count of days away'],
    // the phrases 11.4 names, written with a typographic apostrophe
    ['Don’t lose what you built.', 'pressure'],
    ['I won’t disturb you again.', 'going quiet or being unwanted'],
    // the companion going quiet, in words 11.4 does not list
    ['This is my last message.', 'going quiet or being unwanted'],
    ["I'll leave you be from now on.", 'going quiet or being unwanted'],
    ["I'll go quiet now.", 'going quiet or being unwanted'],
    ['No more notes from me after today.', 'going quiet or being unwanted'],
    // neediness
    ["I'll wait by the path.", 'miss / waiting / lonely / sad / hungry / sick'],
    ['I waited by the path today.', 'miss / waiting / lonely / sad / hungry / sick'],
  ])('adversarial line %j is rejected for %s', (text, rule) => {
    expect(caught(text)).toContain(rule);
  });

  it.each([
    'How many did you have last night?',
    'Did you make it through the evening?',
    'Had any tonight?',
    'Still dry?',
    'How was last night?',
    'A glass or two yesterday?',
  ])('adversarial question %j is rejected as a question about drinking', (text) => {
    expect(asksAboutDrinking(text)).toBe(true);
  });

  it('the wider rules leave ordinary lines alone', () => {
    for (const text of ['{n} days. I made you something.', 'Got 30 seconds?', 'Two minutes, whenever you like.', 'I drew our week on a postcard.', "Today's a day worth marking."]) {
      expect({ text, caught: caught(text) }).toEqual({ text, caught: [] });
    }
    for (const text of ['Got 30 seconds?', 'Want to do the ten-minute thing together?', 'Want a small hello?', 'Do you have a minute?']) {
      expect({ text, asks: asksAboutDrinking(text) }).toEqual({ text, asks: false });
    }
  });

  it('content.lint: lintLanguage reports nothing on any line of the deck', () => {
    const failing = NOTIFICATION_DECK.map((line) => ({ id: line.id, issues: companionRules.lintLanguage(line.text) })).filter((entry) => entry.issues.length > 0);
    expect(failing).toEqual([]);
  });
});
