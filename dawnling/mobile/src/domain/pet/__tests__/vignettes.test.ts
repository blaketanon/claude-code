// Arrival vignettes (spec 4.10): at least 30 rows per species, gated by stage and time bucket, ordered by
// `seed XOR dayIndex`, capped by the same read-the-room rules as the mood engine, and ambience only.
import * as fc from 'fast-check';

import { MIN_VIGNETTES_PER_SPECIES, PET_MOODS, SPECIES_ORDER, STAGES, VIGNETTE_PROPS, VIGNETTE_SPOT_COUNT } from '@/contracts/constants';
import { mulberry32, xorSeed } from '@/contracts/ports/clock';
import type { SelectVignetteInput } from '@/contracts/ports/rules';
import { addDays, asIsoInstant, dayIndex } from '@/contracts/schemas/primitives';
import { arbLocalDay, arbMood, arbStage } from '@/contracts/testing/arbitraries';
import { CRISIS_ACTIVE, DAY0, NO_FLAGS, PAUSED, RED_TIER_QUIET_WINDOW, SOFT_LANDING } from '@/contracts/testing/fixtures';
import type { MoodReport, SafetyFlags, TimeBucket } from '@/contracts/types';

import { petRules } from '../index';
import { automaticPoseAllowed } from '../mood';
import { VIGNETTE_ROWS, vignetteOrder } from '../vignettes';

const BUCKETS: readonly TimeBucket[] = ['morning', 'afternoon', 'evening', 'night'];
const LATER = asIsoInstant('2027-03-09T20:00:00.000Z');
const arbSeed = fc.integer({ min: 0, max: 0xffffffff });

function pick(changes: Partial<SelectVignetteInput> = {}): SelectVignetteInput {
  return { species: 'cairnlet', stage: 3, seed: 123456789, today: DAY0, timeBucket: 'afternoon', flags: NO_FLAGS, todayMood: null, ...changes };
}

describe('vignette rows (content)', () => {
  it.each(SPECIES_ORDER)('4.10: %s has at least 30 rows, each a valid pose, spot, prop and gate, with a unique id', (species) => {
    const rows = VIGNETTE_ROWS[species];
    expect(rows.length).toBeGreaterThanOrEqual(MIN_VIGNETTES_PER_SPECIES);
    expect(new Set(rows.map((row) => row.id)).size).toBe(rows.length);
    for (const row of rows) {
      expect(row.id).toMatch(new RegExp(`^${species}\\.[a-z_]+$`));
      expect(row.species).toBe(species);
      expect(PET_MOODS).toContain(row.pose);
      expect(Number.isInteger(row.spot) && row.spot >= 0 && row.spot < VIGNETTE_SPOT_COUNT).toBe(true);
      if (row.prop !== null) expect(VIGNETTE_PROPS).toContain(row.prop);
      expect(STAGES).toContain(row.minStage);
      expect(row.buckets.length).toBeGreaterThan(0);
      for (const bucket of row.buckets) expect(BUCKETS).toContain(bucket);
    }
    // All five spots and all ten props are used: the Haven has no dead corner.
    expect(new Set(rows.map((row) => row.spot)).size).toBe(VIGNETTE_SPOT_COUNT);
    expect(new Set(rows.map((row) => row.prop).filter((prop) => prop !== null)).size).toBe(VIGNETTE_PROPS.length);
  });

  it('4.10: poses are existing, gentle ones; no row celebrates, shows concern, or naps in the daytime', () => {
    for (const species of SPECIES_ORDER) {
      for (const row of VIGNETTE_ROWS[species]) {
        expect(['content', 'playful', 'proud', 'sleepy', 'listening', 'calm_breathing']).toContain(row.pose);
        if (row.pose === 'sleepy') expect(row.buckets).toEqual(['night']);
      }
    }
  });

  it('4.3 stage verbs: rows about tending lanterns start at stage 2, about things turning up at stage 3, about the shelf at stage 4', () => {
    for (const species of SPECIES_ORDER) {
      for (const row of VIGNETTE_ROWS[species]) {
        const caption = row.caption ?? '';
        if (/lanterns?\b.*\b(lit|lighting)|\b(lit|lighting)\b.*lanterns?/i.test(caption)) expect(row.minStage).toBeGreaterThanOrEqual(2);
        if (/turned up|by the trail/i.test(caption)) expect(row.minStage).toBeGreaterThanOrEqual(3);
        if (/shelf\b.*(looking|going)|(looking|going)\b.*shelf|keepsake/i.test(caption)) expect(row.minStage).toBeGreaterThanOrEqual(4);
      }
    }
  });

  it('11.5 language rules: captions are short, plain, and say nothing a caption may not say', () => {
    const banned: readonly RegExp[] = [
      // Person-first, non-stigmatising.
      /\balcoholic|\baddict|\bdrunk|\bjunkie|\bclean\b|\bdirty\b|\babuse|\brelapse|\bstreak|\bfailed?\b|back to zero/i,
      // Risk, helpline and scope words.
      /\bsafe\b|\bhealthy\b|\bfree\b|24\/7|any time|\btherap|\bcounsel|\btreatment|\bclinical|\bdiagnos|\bcure|\bsponsor|\bcoach|\blicensed|\bcertified/i,
      // Tone.
      /!|\bshould\b|why did you/i,
      // No alcohol imagery, anywhere.
      /\bdrinks?\b|\bdrinking\b|\bwine|\bbeer|\bbar\b|\bpub\b|\bcocktail|\bbottle|\bsober|\balcohol|\bhangover|\btoast\b|\bcheers\b|\bsip/i,
      // The pet's feelings: it may notice, do small things and be here. It may not be any of these.
      /\bsad|\blonely|\balone\b|\bhurt|\bwaiting|\bwaits?\b|\bmiss(ed|ing|es)?\b|\bneed(s|ed|ing)?\b|\bdisappoint|\bworr(y|ied)|\bscared|\bafraid|\bhungry|\bsick\b|\bangry|\bcry|\bbored/i,
      // It never asks the user to stay, comments on leaving, or attaches value to the moment.
      /\bcome back|\bdon't go|\bstay with|\bwhere were you|\blong time|\bfinally|\breward|\bearn|\bpoints?\b|\bbonus|\bgone\b/i,
      // Things the safety lint allow-lists only inside safety templates.
      /sleep it off|coffee|cold shower|medicine|\bdoctor/i,
      // Placeholders are not used here.
      /[{}]/,
    ];
    let total = 0;
    for (const species of SPECIES_ORDER) {
      for (const row of VIGNETTE_ROWS[species]) {
        expect(row.caption).not.toBeNull();
        const caption = row.caption ?? '';
        expect(caption.length).toBeGreaterThan(5);
        expect(caption.length).toBeLessThanOrEqual(60);
        expect(caption).toMatch(/^[A-Z].*\.$/);
        expect((caption.match(/\?/g) ?? []).length).toBe(0);
        for (const pattern of banned) {
          if (pattern.test(caption)) throw new Error(`${row.id}: "${caption}" matches ${String(pattern)}`);
        }
        // Reading level: short words and short sentences.
        for (const sentence of caption.split(/[.]\s*/).filter((part) => part.length > 0)) expect(sentence.split(/\s+/).length).toBeLessThanOrEqual(9);
        total += 1;
      }
    }
    expect(total).toBeGreaterThanOrEqual(90);
    // The Cairnlet never uses an exclamation mark (4.2); nor does anyone else here.
    expect(VIGNETTE_ROWS.cairnlet.every((row) => !(row.caption ?? '').includes('!'))).toBe(true);
  });

  it('4.10: every species has a row for every stage and time bucket, even under every cap', () => {
    const capped: SafetyFlags = { ...NO_FLAGS, softLandingUntil: LATER, gentleDayUntil: LATER, intoxicatedUntil: LATER, stopPraiseBlocked: true, quietWindow: true };
    for (const species of SPECIES_ORDER) {
      for (const stage of STAGES) {
        for (const timeBucket of BUCKETS) {
          for (const [flags, todayMood] of [[NO_FLAGS, null], [capped, 'stormy']] as [SafetyFlags, MoodReport | null][]) {
            const eligible = VIGNETTE_ROWS[species].filter((row) => row.minStage <= stage && row.buckets.includes(timeBucket) && automaticPoseAllowed(row.pose, flags, todayMood));
            expect(eligible.length).toBeGreaterThanOrEqual(3);
          }
        }
      }
    }
  });
});

describe('selectVignette (4.10)', () => {
  it('returns a plain Vignette (id, pose, spot, prop, caption) from the species\' own rows, gated by stage and bucket', () => {
    fc.assert(
      fc.property(fc.constantFrom(...SPECIES_ORDER), arbStage, arbSeed, arbLocalDay, fc.constantFrom(...BUCKETS), (species, stage, seed, today, timeBucket) => {
        const vignette = petRules.selectVignette(pick({ species, stage, seed, today, timeBucket }));
        expect(vignette).not.toBeNull();
        if (vignette === null) return;
        expect(Object.keys(vignette).sort()).toEqual(['caption', 'id', 'pose', 'prop', 'spot']);
        const row = VIGNETTE_ROWS[species].find((candidate) => candidate.id === vignette.id);
        expect(row).toBeDefined();
        expect(row?.minStage).toBeLessThanOrEqual(stage);
        expect(row?.buckets).toContain(timeBucket);
      }),
      { numRuns: 500 }
    );
  });

  it('4.10 "ordered by seed XOR dayIndex": the order is the contracts\' shuffle seeded with seed XOR dayIndex(today)', () => {
    fc.assert(
      fc.property(fc.constantFrom(...SPECIES_ORDER), arbSeed, arbLocalDay, (species, seed, today) => {
        const expected = mulberry32(xorSeed(seed, dayIndex(today))).shuffle(VIGNETTE_ROWS[species]).map((row) => row.id);
        expect(vignetteOrder({ species, seed, today }).map((row) => row.id)).toEqual(expected);
        // The row chosen is the first of that order that the gates let through.
        const chosen = petRules.selectVignette(pick({ species, seed, today, stage: 5, timeBucket: 'evening' }));
        const first = vignetteOrder({ species, seed, today }).find((row) => row.buckets.includes('evening'));
        expect(chosen?.id).toBe(first?.id);
      }),
      { numRuns: 200 }
    );
  });

  it('is stable for the whole journey day: the same inputs give the same row, however often the app is opened', () => {
    fc.assert(
      fc.property(fc.constantFrom(...SPECIES_ORDER), arbStage, arbSeed, arbLocalDay, fc.constantFrom(...BUCKETS), (species, stage, seed, today, timeBucket) => {
        const input = pick({ species, stage, seed, today, timeBucket });
        expect(petRules.selectVignette(input)).toEqual(petRules.selectVignette({ ...input, flags: { ...NO_FLAGS } }));
      }),
      { numRuns: 200 }
    );
  });

  it('varies by day and by creature: a month shows many different rows, and two seeds do not share an order', () => {
    for (const species of SPECIES_ORDER) {
      const month = new Set<string>();
      for (let d = 0; d < 30; d += 1) {
        for (const timeBucket of BUCKETS) {
          const vignette = petRules.selectVignette(pick({ species, today: addDays(DAY0, d), timeBucket, stage: 5 }));
          if (vignette !== null) month.add(vignette.id);
        }
      }
      expect(month.size).toBeGreaterThanOrEqual(20);
      const a = vignetteOrder({ species, seed: 1, today: DAY0 }).map((row) => row.id);
      const b = vignetteOrder({ species, seed: 2, today: DAY0 }).map((row) => row.id);
      expect(a).not.toEqual(b);
      expect([...a].sort()).toEqual([...b].sort());
    }
  });

  it('R-PAUSE-3: no vignette while paused (the pet is a static content pose)', () => {
    for (const species of SPECIES_ORDER) {
      for (const timeBucket of BUCKETS) expect(petRules.selectVignette(pick({ species, timeBucket, flags: PAUSED.flags, today: PAUSED.today }))).toBeNull();
    }
  });

  it('R-FLAG-3: no vignette while a crisis card is recent (crisisActiveUntil set)', () => {
    for (const species of SPECIES_ORDER) expect(petRules.selectVignette(pick({ species, flags: CRISIS_ACTIVE.flags }))).toBeNull();
    expect(petRules.selectVignette(pick({ flags: { ...NO_FLAGS, crisisActiveUntil: LATER, softLandingUntil: LATER } }))).toBeNull();
  });

  it('R-SL-5 / 4.7: vignettes stay on through a soft landing, but a row whose pose the caps disallow is skipped', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...SPECIES_ORDER), arbStage, arbSeed, arbLocalDay, fc.constantFrom(...BUCKETS),
        fc.constantFrom<Partial<SafetyFlags>>({ softLandingUntil: LATER }, { gentleDayUntil: LATER }, { intoxicatedUntil: LATER }),
        (species, stage, seed, today, timeBucket, flags) => {
          const vignette = petRules.selectVignette(pick({ species, stage, seed, today, timeBucket, flags: { ...NO_FLAGS, ...flags } }));
          expect(vignette).not.toBeNull();
          expect(['playful', 'joyful', 'celebrating']).not.toContain(vignette?.pose);
        }
      ),
      { numRuns: 300 }
    );
    expect(petRules.selectVignette(pick({ flags: SOFT_LANDING.flags }))).not.toBeNull();
  });

  it('4.7: on a stormy day no playful row is used; on any other day they can be', () => {
    let playfulSeen = false;
    for (let d = 0; d < 60; d += 1) {
      for (const species of SPECIES_ORDER) {
        const today = addDays(DAY0, d);
        expect(petRules.selectVignette(pick({ species, today, todayMood: 'stormy' }))?.pose).not.toBe('playful');
        if (petRules.selectVignette(pick({ species, today, todayMood: 'cloudy' }))?.pose === 'playful') playfulSeen = true;
      }
    }
    expect(playfulSeen).toBe(true);
  });

  it('R-REACT-1: while stopPraiseBlocked a vignette is still shown, and it is never joyful or celebrating', () => {
    fc.assert(
      fc.property(fc.constantFrom(...SPECIES_ORDER), arbStage, arbSeed, arbLocalDay, fc.constantFrom(...BUCKETS), fc.option(arbMood, { nil: null }), (species, stage, seed, today, timeBucket, todayMood) => {
        const vignette = petRules.selectVignette(pick({ species, stage, seed, today, timeBucket, todayMood, flags: RED_TIER_QUIET_WINDOW.flags }));
        expect(vignette).not.toBeNull();
        expect(['joyful', 'celebrating']).not.toContain(vignette?.pose);
      }),
      { numRuns: 300 }
    );
  });

  it('ambience only: a row carries no value, count or reward of any kind', () => {
    for (const species of SPECIES_ORDER) {
      for (const row of VIGNETTE_ROWS[species]) {
        expect(Object.keys(row).sort()).toEqual(['buckets', 'caption', 'id', 'minStage', 'pose', 'prop', 'species', 'spot']);
        expect(row.caption ?? '').not.toMatch(/\d/);
      }
    }
  });
});
