// Line selection (spec 9.10 "Line selection"): constraints and flags, the last-10 rule, the seeded pick.
import * as fc from 'fast-check';

import { RECENT_LINE_IDS_KEPT } from '@/contracts/constants';
import type { DeckLine } from '@/contracts/types';

import { isEligible, pickLine } from '..';
import type { LineContext } from '..';
import { SHORT_LINE_MAX_CHARS, hash32, selectionSeed } from '../select';
import { arbSeed } from './helpers';

const OPEN: LineContext = { stage: 3, bucket: 'evening', hasReason: true, n: 5, quiet: false, lowMood: false, stopPraiseBlocked: false, intoxicated: false };
const line = (id: string, text: string, rest: Partial<DeckLine> = {}): DeckLine => ({ id, text, ...rest });
const deckOfSize = (size: number): DeckLine[] => Array.from({ length: size }, (_, i) => line(`test.deck.${i + 1}`, `Line number ${i + 1}.`));

describe('isEligible: the constraints of 9.10', () => {
  it('reason: a {reason} line needs a reason, tagged or not', () => {
    const tagged = line('a', 'You said: {reason}.', { requires: ['reason'] });
    expect(isEligible(tagged, OPEN)).toBe(true);
    expect(isEligible(tagged, { ...OPEN, hasReason: false })).toBe(false);
    expect(isEligible(line('b', 'You said: {reason}.'), { ...OPEN, hasReason: false })).toBe(false);
  });

  it('not_soft_landing: unsatisfied in a quiet state', () => {
    const celebrating = line('a', 'A new stone.', { requires: ['not_soft_landing'] });
    expect(isEligible(celebrating, OPEN)).toBe(true);
    expect(isEligible(celebrating, { ...OPEN, quiet: true })).toBe(false);
  });

  it('not_quiet_window: unsatisfied whenever stopPraiseBlocked is true (R-REACT-4)', () => {
    const praise = line('a', 'One more stone on the stack.', { requires: ['not_quiet_window'] });
    expect(isEligible(praise, OPEN)).toBe(true);
    expect(isEligible(praise, { ...OPEN, stopPraiseBlocked: true })).toBe(false);
  });

  it('low_mood_ok: at the lowest mood only lines that carry it are selectable', () => {
    expect(isEligible(line('a', 'Big day.'), { ...OPEN, lowMood: true })).toBe(false);
    expect(isEligible(line('a', 'I am here.', { requires: ['low_mood_ok'] }), { ...OPEN, lowMood: true })).toBe(true);
    expect(isEligible(line('a', 'Big day.'), OPEN)).toBe(true);
  });

  it('n_singular / n_plural: only for n = 1 / n of 2 or more', () => {
    const singular = line('a', 'One day.', { requires: ['n_singular'] });
    const plural = line('b', '{n} days in a row.', { requires: ['n_plural'] });
    for (const [n, one, many] of [[null, false, false], [0, false, false], [1, true, false], [2, false, true], [365, false, true]] as const) {
      expect(isEligible(singular, { ...OPEN, n })).toBe(one);
      expect(isEligible(plural, { ...OPEN, n })).toBe(many);
    }
  });

  it('{n}: never during soft landing, and never without a number, even when a line is missing its tags', () => {
    const untagged = line('a', '{n} days.');
    expect(isEligible(untagged, OPEN)).toBe(true);
    expect(isEligible(untagged, { ...OPEN, quiet: true })).toBe(false);
    expect(isEligible(untagged, { ...OPEN, n: null })).toBe(false);
    expect(isEligible(untagged, { ...OPEN, n: 0 })).toBe(false);
  });

  it('a count spelt out in an n_singular or n_plural line is a count too: never during soft landing, even without the tag', () => {
    const spelt = line('a', 'You came by. One day of that, and there is something new.', { requires: ['n_singular'] });
    expect(isEligible(spelt, { ...OPEN, n: 1 })).toBe(true);
    expect(isEligible(spelt, { ...OPEN, n: 1, quiet: true })).toBe(false);
    const twice = line('b', 'Two days of turning up.', { requires: ['n_plural'] });
    expect(isEligible(twice, { ...OPEN, n: 2, quiet: true })).toBe(false);
    // a singular line that names no number is still usable in a quiet state, and an ordinary line may say "one"
    const plain = line('c', 'Something new by the path. You showed up. That built it.', { requires: ['n_singular'] });
    expect(isEligible(plain, { ...OPEN, n: 1, quiet: true })).toBe(true);
    expect(isEligible(line('d', 'One stone at a time.'), { ...OPEN, quiet: true })).toBe(true);
  });

  it('stage and time of day', () => {
    const grown = line('a', 'The stack is tall.', { minStage: 3 });
    const small = line('b', 'I am small.', { maxStage: 2 });
    const morning = line('c', 'Morning.', { buckets: ['morning'] });
    expect([1, 2, 3, 4, 5].map((stage) => isEligible(grown, { ...OPEN, stage: stage as 1 | 2 | 3 | 4 | 5 }))).toEqual([false, false, true, true, true]);
    expect([1, 2, 3, 4, 5].map((stage) => isEligible(small, { ...OPEN, stage: stage as 1 | 2 | 3 | 4 | 5 }))).toEqual([true, true, false, false, false]);
    expect((['morning', 'afternoon', 'evening', 'night'] as const).map((bucket) => isEligible(morning, { ...OPEN, bucket }))).toEqual([true, false, false, false]);
  });

  it('intoxicated: nothing about resting or sleeping (5.3 step 5: nothing may read as "sleep it off")', () => {
    for (const text of ['Rest counts too.', 'Go and sleep.', 'Off to bed.', 'I had a long nap.']) {
      expect(isEligible(line('a', text), OPEN)).toBe(true);
      expect(isEligible(line('a', text), { ...OPEN, intoxicated: true })).toBe(false);
    }
    expect(isEligible(line('a', 'Go easy. The stones will hold.'), { ...OPEN, intoxicated: true })).toBe(true);
  });
});

describe('pickLine', () => {
  it('returns null when no line of the deck may be shown, so the caller moves to its next deck', () => {
    expect(pickLine([], OPEN, [], 1)).toBeNull();
    expect(pickLine([line('a', 'Praise.', { requires: ['not_quiet_window'] })], { ...OPEN, stopPraiseBlocked: true }, [], 1)).toBeNull();
  });

  it(`drops the last ${RECENT_LINE_IDS_KEPT} used ids of the deck, whatever else is in the list`, () => {
    fc.assert(
      fc.property(arbSeed, fc.integer({ min: 12, max: 40 }), (seed, size) => {
        const deck = deckOfSize(size);
        const recent: string[] = [];
        for (let turn = 0; turn < 60; turn += 1) {
          const picked = pickLine(deck, OPEN, [...recent, 'other.deck.1', 'other.deck.2'], seed + turn);
          expect(picked).not.toBeNull();
          expect(recent.slice(-RECENT_LINE_IDS_KEPT)).not.toContain((picked as DeckLine).id);
          recent.push((picked as DeckLine).id);
        }
      }),
      { numRuns: 50 }
    );
  });

  it('a deck smaller than the window never runs dry and repeats the line shown immediately before last of all', () => {
    fc.assert(
      fc.property(arbSeed, fc.integer({ min: 2, max: 10 }), (seed, size) => {
        const deck = deckOfSize(size);
        const recent: string[] = [];
        for (let turn = 0; turn < 40; turn += 1) {
          const picked = pickLine(deck, OPEN, recent, seed + turn) as DeckLine;
          expect(picked.id).not.toBe(recent[recent.length - 1]);
          // the least recently used lines come back first
          expect(recent.slice(-(size - 1))).not.toContain(picked.id);
          recent.push(picked.id);
        }
      }),
      { numRuns: 50 }
    );
    const only = [line('test.deck.1', 'The only line.')];
    expect(pickLine(only, OPEN, ['test.deck.1'], 1)).toBe(only[0]);
  });

  it('is seeded: the same input gives the same line, and different seeds reach every line', () => {
    const deck = deckOfSize(12);
    expect(pickLine(deck, OPEN, [], 42)).toBe(pickLine(deck, OPEN, [], 42));
    const reached = new Set(Array.from({ length: 400 }, (_, seed) => (pickLine(deck, OPEN, [], seed) as DeckLine).id));
    expect(reached.size).toBe(12);
  });

  it('preferShort: the shortest lines when the deck has any, otherwise whatever is eligible', () => {
    const long = line('test.deck.1', 'A line that goes on for rather longer than sixty characters, to be sure of it.');
    const short = line('test.deck.2', 'Short.');
    expect(long.text.length).toBeGreaterThan(SHORT_LINE_MAX_CHARS);
    for (let seed = 0; seed < 20; seed += 1) expect(pickLine([long, short], OPEN, [], seed, { preferShort: true })).toBe(short);
    expect(pickLine([long], OPEN, [], 1, { preferShort: true })).toBe(long);
  });

  it('hash32 and selectionSeed are stable 32-bit values', () => {
    expect(hash32('')).toBe(0x811c9dc5);
    expect(hash32('arrival')).toBe(hash32('arrival'));
    expect(hash32('arrival')).not.toBe(hash32('goodbye'));
    const seed = selectionSeed(123456789, ['arrival', '2027-03-06', 0, '']);
    expect(Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff).toBe(true);
    expect(selectionSeed(123456789, ['arrival', '2027-03-06', 1, ''])).not.toBe(seed);
  });
});
