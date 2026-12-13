// Arrival vignettes (spec 4.10): on each open the pet is mid-activity. A vignette is a data row combining an
// existing pose, one of five Haven spots, one of ten shared props and an optional caption. Rows are gated by
// stage and time bucket and ordered by `seed XOR dayIndex`, so each creature has its own order and each day
// its own row. Ambience only: no value is attached to any row, so this is not a reward schedule.
//
// The rows are content: ./content/vignettes.{species}.json. Captions are wire text (rendered by
// `SafetyKit.renderLine`), written to the language rules of 11.5.
// Pure: no react, react-native or expo import.
import { PET_MOODS, STAGES, VIGNETTE_PROPS, VIGNETTE_SPOT_COUNT } from '@/contracts/constants';
import type { VignetteProp } from '@/contracts/constants';
import { mulberry32, xorSeed } from '@/contracts/ports/clock';
import type { Vignette } from '@/contracts/ports/pet';
import type { SelectVignette } from '@/contracts/ports/rules';
import { dayIndex } from '@/contracts/schemas/primitives';
import type { LocalDay, PetMood, SpeciesId, Stage, TimeBucket } from '@/contracts/types';

import cairnletFile from './content/vignettes.cairnlet.json';
import duskloafFile from './content/vignettes.duskloaf.json';
import lullmereFile from './content/vignettes.lullmere.json';
import { automaticPoseAllowed } from './mood';
import { toUint32 } from './prng';

/** One authored row: a `Vignette` plus what gates it. */
export interface VignetteRow extends Vignette {
  species: SpeciesId;
  /** The row is used from this stage on. */
  minStage: Stage;
  /** The local time buckets the row belongs to. */
  buckets: readonly TimeBucket[];
}

interface RawRow {
  id: string;
  pose: string;
  spot: number;
  prop: string | null;
  caption: string | null;
  minStage: number;
  buckets: string[];
}

const TIME_BUCKETS: readonly TimeBucket[] = ['morning', 'afternoon', 'evening', 'night'];

const isMood = (value: string): value is PetMood => (PET_MOODS as readonly string[]).includes(value);
const isProp = (value: string): value is VignetteProp => (VIGNETTE_PROPS as readonly string[]).includes(value);
const isStage = (value: number): value is Stage => (STAGES as readonly number[]).includes(value);
const isSpot = (value: number): value is Vignette['spot'] => Number.isInteger(value) && value >= 0 && value < VIGNETTE_SPOT_COUNT;
const isBucket = (value: string): value is TimeBucket => (TIME_BUCKETS as readonly string[]).includes(value);

/** Reads one row of a content file into its typed form; a malformed row is an authoring error and throws. */
function readRow(species: SpeciesId, raw: RawRow): VignetteRow {
  const fail = (what: string): never => {
    throw new TypeError(`vignette row ${raw.id}: ${what}`);
  };
  if (!raw.id.startsWith(`${species}.`)) fail('id must start with the species');
  if (!isMood(raw.pose)) return fail(`unknown pose ${raw.pose}`);
  if (!isSpot(raw.spot)) return fail(`spot ${raw.spot} is not one of the five Haven spots`);
  if (raw.prop !== null && !isProp(raw.prop)) return fail(`unknown prop ${raw.prop}`);
  if (!isStage(raw.minStage)) return fail(`minStage ${raw.minStage}`);
  const buckets = raw.buckets.filter(isBucket);
  if (buckets.length === 0 || buckets.length !== raw.buckets.length) return fail('buckets');
  return { id: raw.id, species, pose: raw.pose, spot: raw.spot, prop: raw.prop, caption: raw.caption, minStage: raw.minStage, buckets };
}

function readFile(species: SpeciesId, file: { species: string; rows: RawRow[] }): VignetteRow[] {
  if (file.species !== species) throw new TypeError(`vignette file for ${species} names ${file.species}`);
  return file.rows.map((row) => readRow(species, row));
}

/** Every authored row, by species (at least MIN_VIGNETTES_PER_SPECIES each). */
export const VIGNETTE_ROWS: Record<SpeciesId, readonly VignetteRow[]> = {
  cairnlet: readFile('cairnlet', cairnletFile),
  lullmere: readFile('lullmere', lullmereFile),
  duskloaf: readFile('duskloaf', duskloafFile),
};

/**
 * The species' rows in this creature's order for this journey day: the contracts' `mulberry32` shuffle seeded
 * with `seed XOR dayIndex(today)` (4.1 "Seed" (4), 4.10).
 */
export function vignetteOrder(input: { species: SpeciesId; seed: number; today: LocalDay }): VignetteRow[] {
  return mulberry32(xorSeed(toUint32(input.seed), toUint32(dayIndex(input.today)))).shuffle(VIGNETTE_ROWS[input.species]);
}

export const selectVignette: SelectVignette = ({ species, stage, seed, today, timeBucket, flags, todayMood, nappingUntilTapped }) => {
  // No vignette while paused (R-PAUSE-3: a static `content` pose) or while a crisis card is recent.
  if (flags.paused || flags.crisisActiveUntil !== null) return null;
  // No vignette while the pet naps (8.8 rule 5: the first open after 72 h away, until it is tapped): it is
  // asleep, not mid-activity, so no prop is set out and no caption speaks over the nap.
  if (nappingUntilTapped) return null;
  const row = vignetteOrder({ species, seed, today }).find(
    (candidate) =>
      candidate.minStage <= stage &&
      candidate.buckets.includes(timeBucket) &&
      // The same read-the-room caps as `selectMood`: a capped pose is skipped, never shown (4.7).
      automaticPoseAllowed(candidate.pose, flags, todayMood)
  );
  if (row === undefined) return null;
  return { id: row.id, pose: row.pose, spot: row.spot, prop: row.prop, caption: row.caption };
};
