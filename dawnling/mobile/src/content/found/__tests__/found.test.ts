// Found objects (spec 4.6, 11.6): a fixed sequence that turns up beside the trail, one a week from stage 3.
import { FOUND_OBJECTS, foundObjectId } from '@/contracts/constants';
import { companionRules } from '@/domain/companion';

import { FOUND_OBJECT_COPY, foundObject } from '..';

describe('content.counts: found objects (11.6)', () => {
  it('at least the first 12 are authored, and never more than the 24 of the fixed list', () => {
    expect(FOUND_OBJECT_COPY.length).toBeGreaterThanOrEqual(12);
    expect(FOUND_OBJECT_COPY.length).toBeLessThanOrEqual(FOUND_OBJECTS.length);
    expect(FOUND_OBJECT_COPY).toHaveLength(24);
  });

  it('the names and their order are the contract\'s: no rarity, no duplicates', () => {
    expect(FOUND_OBJECT_COPY.map((entry) => entry.name)).toEqual(FOUND_OBJECTS.slice(0, FOUND_OBJECT_COPY.length));
    expect(FOUND_OBJECT_COPY.map((entry) => entry.position)).toEqual(FOUND_OBJECT_COPY.map((_entry, index) => index + 1));
    expect(FOUND_OBJECT_COPY.map((entry) => entry.id)).toEqual(FOUND_OBJECT_COPY.map((entry) => foundObjectId(entry.position)));
    expect(new Set(FOUND_OBJECT_COPY.map((entry) => entry.line)).size).toBe(FOUND_OBJECT_COPY.length);
  });

  it('foundObject looks an object up by its position', () => {
    expect(foundObject(1)?.name).toBe('smooth grey stone');
    expect(foundObject(24)?.name).toBe('round river pebble with a hole');
    expect(foundObject(0)).toBeNull();
    expect(foundObject(25)).toBeNull();
  });
});

describe('found objects: wording', () => {
  it('content.lint: lintLanguage reports nothing on any name or line', () => {
    const failing = FOUND_OBJECT_COPY.flatMap((entry) => [entry.name, entry.line])
      .map((text) => ({ text, issues: companionRules.lintLanguage(text) }))
      .filter((entry) => entry.issues.length > 0);
    expect(failing).toEqual([]);
  });

  it('a line is one or two short sentences: no slot, no digit, no exclamation mark, no question', () => {
    for (const entry of FOUND_OBJECT_COPY) {
      expect({ position: entry.position, clean: !/[{}\d!?]/.test(entry.line) }).toEqual({ position: entry.position, clean: true });
      expect(entry.line.length).toBeLessThanOrEqual(100);
    }
  });

  it('objects turn up; the companion never leaves to fetch them, and nothing is rare, won or bought', () => {
    const fetched = /\b(?:fetch\w*|brought|bring\w*|went to|came back|trip|travel\w*|souvenir\w*|sent)\b/i;
    const prized = /\b(?:rare|rarest|epic|legendary|lucky|prize\w*|reward\w*|won|win|bought|buy|shop|coins? to spend|collect them all|limited)\b/i;
    for (const entry of FOUND_OBJECT_COPY) {
      expect({ position: entry.position, fetched: fetched.test(entry.line) }).toEqual({ position: entry.position, fetched: false });
      expect({ position: entry.position, prized: prized.test(entry.line) }).toEqual({ position: entry.position, prized: false });
    }
    expect(FOUND_OBJECT_COPY[0].line).toContain('turned up beside the trail');
  });

  it('no drink-themed object or wording exists (4.9, 11.5)', () => {
    const drinks = /\b(?:wine|beer|bottle\w*|cork\w*|glass|cup|mug|tankard|flask|cap from a bottle|cocktail\w*|champagne)\b/i;
    for (const entry of FOUND_OBJECT_COPY) expect(`${entry.name} ${entry.line}`).not.toMatch(drinks);
  });
});
