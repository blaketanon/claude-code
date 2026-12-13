// notifications.lint (spec 11.4): what a notification may never say, checked on the fixed deck, plus the
// general language lint of 11.5 (notification copy is in the general set).
import { APP_NAME, SPECIES, SPECIES_ORDER } from '@/contracts/constants';
import { companionRules } from '@/domain/companion';

import { NOTIFICATION_DECK } from '..';

/** In discreet lines: nothing that says what the app is about. */
const DISCREET_BANNED = /\b(?:alcohol\w*|drink\w*|drank|drunk|sober\w*|sobriety|relaps\w*|crav\w*|streaks?|dry|booze\w*|wines?|beers?)\b/i;

/** In every line. */
const BANNED: { name: string; pattern: RegExp }[] = [
  // any count of days away
  { name: 'a count of days away', pattern: /(?:\b\d+|\{n\}|\b(?:a few|several|one|two|three|four|five|six|seven|ten))\s+(?:days?|weeks?|months?)\s+(?:away|gone|apart|since|without|ago)\b|\bbeen\s+(?:\d+|\{n\}|a few|several|a while|so long|ages)\b|\b(?:days?|weeks?) since\b|\bhaven't seen you\b|\blong time\b/i },
  // the pet's neediness
  { name: 'miss / waiting / lonely / sad / hungry / sick', pattern: /\b(?:miss|missed|missing|waiting|waited|lonely|sad|hungry|sick)\b/i },
  // pressure
  { name: 'pressure', pattern: /\blast chance\b|\bdon'?t lose\b|\bends in\b|\bhurry\b/i },
  // the companion talking about going quiet or being unwanted
  { name: 'going quiet or being unwanted', pattern: /\bbother\w*\b|\bstop leaving\b|\bwon'?t disturb\b|\blast note\b|\bfinal\b|\bgoodbye\b|\bleave you alone\b|\bif you still want\b/i },
  { name: 'an exclamation mark', pattern: /!/ },
];

/** A question that asks about drinking. */
const DRINKING_QUESTION = /[^.?]*\b(?:drink\w*|drank|alcohol\w*|sober\w*|crav\w*|urge\w*|slip\w*|lapse\w*)\b[^.?]*\?/i;

describe('notifications.lint (11.4)', () => {
  it.each(NOTIFICATION_DECK.filter((line) => line.discreet).map((line) => [line.id, line.text] as const))('discreet line %s names nothing the app is about', (_id, text) => {
    expect(text).not.toMatch(DISCREET_BANNED);
  });

  it.each(NOTIFICATION_DECK.map((line) => [line.id, line.text] as const))('%s: no days away, no neediness, no pressure, no farewell, no exclamation mark', (_id, text) => {
    const hits = BANNED.filter(({ pattern }) => pattern.test(text)).map(({ name }) => name);
    expect(hits).toEqual([]);
  });

  it('no line asks a question about drinking, and no line asks more than one question', () => {
    for (const line of NOTIFICATION_DECK) {
      expect(line.text).not.toMatch(DRINKING_QUESTION);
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
    const caught = (text: string): string[] => BANNED.filter(({ pattern }) => pattern.test(text)).map(({ name }) => name);
    expect(caught("It's been 5 days. I'm waiting.")).toEqual(['a count of days away', 'miss / waiting / lonely / sad / hungry / sick']);
    expect(caught("I'll stop leaving notes now so I'm not a bother.")).toEqual(['going quiet or being unwanted']);
    expect(caught('Last chance today!')).toEqual(['pressure', 'an exclamation mark']);
    expect('Did you drink last night?').toMatch(DRINKING_QUESTION);
    expect('A dry day').toMatch(DISCREET_BANNED);
  });

  it('content.lint: lintLanguage reports nothing on any line of the deck', () => {
    const failing = NOTIFICATION_DECK.map((line) => ({ id: line.id, issues: companionRules.lintLanguage(line.text) })).filter((entry) => entry.issues.length > 0);
    expect(failing).toEqual([]);
  });
});
