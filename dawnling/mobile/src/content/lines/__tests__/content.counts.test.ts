// content.counts (spec 9.10 "Required deck sizes"): the line decks hold at least the stated number of lines.
// The diary, found objects and the plain-voice decks have their own counts in their owners' tests.
import { DECK_MIN_LINES, SCRIPTED_MOMENTS, SCRIPTED_TALK_INTENTS, SPECIES_ORDER } from '@/contracts/constants';
import type { DeckLine, SpeciesId } from '@/contracts/types';

import { SHARED_DECKS, SHARED_DECK_NAMES, SPECIES_DECKS, SPECIES_DECK_NAMES, allDecks } from '..';
import type { SharedDeckName, SpeciesDeckName } from '..';

const LARGE: readonly string[] = DECK_MIN_LINES.large.moments;
const MEDIUM: readonly string[] = DECK_MIN_LINES.medium.moments;

/** Where each Talk intent of 9.10 gets its lines: a character deck, a shared deck, or a fixed line. */
const TALK_DECK: Record<(typeof SCRIPTED_TALK_INTENTS)[number], { species?: SpeciesDeckName; shared?: SharedDeckName; fixed?: true }> = {
  identity: { shared: 'identity', fixed: true },
  medical: { fixed: true }, // the plain-voice line `medical.routing` (shared/safety/plain-lines.json)
  rationalisation: { species: 'talk_rationalisation' },
  craving: { species: 'talk_craving' },
  lapse: { species: 'checkin_drank' },
  low: { species: 'talk_low' },
  win: { species: 'talk_win' },
  thanks: { species: 'talk_thanks' },
  goodbye: { species: 'talk_goodbye' },
  greeting: { species: 'talk_greeting' },
  unknown: { shared: 'talk_unknown' },
};

describe('content.counts: line decks (9.10)', () => {
  it('every species has every deck, and nothing else is bundled', () => {
    expect(Object.keys(SPECIES_DECKS).sort()).toEqual([...SPECIES_ORDER].sort());
    for (const species of SPECIES_ORDER) expect(Object.keys(SPECIES_DECKS[species]).sort()).toEqual([...SPECIES_DECK_NAMES].sort());
    expect(Object.keys(SHARED_DECKS).sort()).toEqual([...SHARED_DECK_NAMES].sort());
    expect(allDecks()).toHaveLength(SPECIES_ORDER.length * SPECIES_DECK_NAMES.length + SHARED_DECK_NAMES.length);
  });

  it('every scripted moment of 9.10 has a deck: per species, or the one fixed session line', () => {
    for (const moment of SCRIPTED_MOMENTS) {
      if (moment === 'talk') continue; // Talk is one deck per intent: see below
      if (moment === 'session_disclosure') {
        // 10.9: the start-of-session line is exact copy, the same for every companion
        expect(SHARED_DECKS.session_disclosure).toHaveLength(1);
        continue;
      }
      for (const species of SPECIES_ORDER) expect(SPECIES_DECKS[species][moment].length).toBeGreaterThan(0);
    }
  });

  describe.each(SPECIES_ORDER)('%s', (species: SpeciesId) => {
    const decks = SPECIES_DECKS[species];
    const size = (name: SpeciesDeckName): number => decks[name].length;

    it.each(LARGE)(`at least ${DECK_MIN_LINES.large.min} lines: %s`, (moment) => {
      expect(size(moment as SpeciesDeckName)).toBeGreaterThanOrEqual(DECK_MIN_LINES.large.min);
    });

    it.each(MEDIUM)(`at least ${DECK_MIN_LINES.medium.min} lines: %s`, (moment) => {
      expect(size(moment as SpeciesDeckName)).toBeGreaterThanOrEqual(DECK_MIN_LINES.medium.min);
    });

    it(`at least ${DECK_MIN_LINES.rest.min} lines in each of the rest`, () => {
      const rest = SPECIES_DECK_NAMES.filter((name) => !LARGE.includes(name) && !MEDIUM.includes(name) && !name.startsWith('talk_'));
      expect(rest.sort()).toEqual(['craving_end_still', 'first_meeting', 'milestone', 'trail_unlock', 'wind_down']);
      for (const name of rest) expect(size(name)).toBeGreaterThanOrEqual(DECK_MIN_LINES.rest.min);
    });

    it.each(SCRIPTED_TALK_INTENTS.filter((intent) => TALK_DECK[intent].fixed !== true))(
      `at least ${DECK_MIN_LINES.medium.min} lines for the Talk intent %s`,
      (intent) => {
        const source = TALK_DECK[intent];
        const lines: readonly DeckLine[] = source.species !== undefined ? decks[source.species] : SHARED_DECKS[source.shared ?? 'talk_unknown'];
        expect(lines.length).toBeGreaterThanOrEqual(DECK_MIN_LINES.medium.min);
      }
    );
  });

  it(`at least ${DECK_MIN_LINES.medium.min} lines in the shared told_me decks that stand in for win (9.10, 11.1)`, () => {
    expect(SHARED_DECKS.talk_told_me.length).toBeGreaterThanOrEqual(DECK_MIN_LINES.medium.min);
    expect(SHARED_DECKS.talk_told_me_withdrawal).toHaveLength(SHARED_DECKS.talk_told_me.length);
  });

  it('the fixed lines are single lines', () => {
    for (const name of ['identity', 'session_disclosure', 'quiet_keepsake', 'logged', 'plain_fallback'] as const) expect(SHARED_DECKS[name]).toHaveLength(1);
  });
});
