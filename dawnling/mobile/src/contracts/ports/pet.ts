// The companion's rendering contract: what a feature hands to the renderer, with no React type in sight.
// The components themselves live in mobile/src/pet (pet-renderer) and reach features through the slots in
// ./react (PetSlot, HavenSlot, PodSlot). Pure: no react, react-native or expo import.
import type { VignetteProp } from '../constants';
import type { TimeBucket } from '../generated/protocol/common';
import type { Pet, PetMood, PetView, SpeciesId } from '../types';


/** Props of the pet renderer (spec 4.1: "The whole pet sits behind PetRenderer (render(view: PetView))"). */
export interface PetRendererProps {
  /** Everything the rig draws. Build it with `usePorts().pet.buildView(...)`. */
  view: PetView;
  /** Edge length of the square canvas in dp (viewBox 0 0 200 200). Default 200. */
  size?: number;
  /**
   * 'full' (default): the whole 200-unit canvas, so stage scale shows (a hatchling is small on purpose on
   * Home and in a ceremony). 'portrait': the canvas is framed on the creature itself, ground shadow included,
   * so a small avatar (a list row, the chooser's stage previews, Talk's header) is filled at every stage.
   * The renderer takes the frame from domain-pet (`portraitViewBox(drawing.bounds)`); nothing else changes.
   */
  framing?: 'full' | 'portrait';
  /** Tap on the pet (touch response, the wake tap). The single-tap alternative ("Say hello") is the feature's own button. */
  onPress?: () => void;
  /** A stroke gesture finished on the pet. */
  onStroke?: () => void;
  /**
   * `JourneyState.bondLevel` (default 1). It unlocks what only the rig can show (4.8, BOND_RIG_UNLOCKS): the
   * idle animations "stretch" (level 2) and "hum" (level 7) and the second touch response (level 4).
   * `PetView` is fixed by the spec and has no such field.
   */
  bondLevel?: number;
  /** Defaults to TEST_IDS.pet.canvas. */
  testID?: string;
}

/**
 * One arrival vignette (4.10): the pet mid-activity when the app opens. A data row authored by domain-pet
 * (at least 30 per species), chosen by `petRules.selectVignette`. Ambience only: nothing is earned by it.
 */
export interface Vignette {
  /** Stable row id, for example 'cairnlet.sweeping'. */
  id: string;
  /**
   * An existing pose. It stands in for the default `content` only: when `selectMood` returns anything else
   * (napping, listening, concerned...), that mood is drawn and the vignette's pose is ignored.
   */
  pose: PetMood;
  /**
   * One of the five Haven spots (VIGNETTE_SPOT_COUNT). domain-pet owns the coordinates of the spots and of
   * everything else in the Haven (`buildHavenLayout(view)`: the pet's spot, the prop position, structure
   * slots, lamps, display items); the Haven scene draws from that layout and puts its children (the pet) at
   * the spot, so a vignette row and the scene can never disagree.
   */
  spot: 0 | 1 | 2 | 3 | 4;
  /** One of the ten shared primitive props, drawn by the Haven scene beside the pet; null = none. */
  prop: VignetteProp | null;
  /**
   * Optional caption, shown by Home as real text under the mood label. Wire text by type (render it with
   * `SafetyKit.renderLine`); the bundled rows carry no slot, and no caption names a Trail structure.
   */
  caption: string | null;
}

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';

/** Everything the Haven scene draws (spec 4.5). Build it with `usePorts().pet.buildHavenView(...)`. */
export interface HavenView {
  /** Ground theme: Mossy Ledge, Tide Shelf or Lantern Loft. */
  species: SpeciesId;
  /** Sky gradient by local time bucket. */
  timeBucket: TimeBucket;
  /** Foliage tint by month and hemisphere (AU is southern). */
  season: Season;
  /** `JourneyState.trailStructures`: ids of TRAIL_STRUCTURES and year rings. The scene only ever fills in. */
  structures: string[];
  /** R-TRAIL-2: at most 6 lanterns + 3 week-lamps + 13 moon-lamps. */
  lanterns: { lanterns: number; weekLamps: number; moonLamps: number };
  /** `Pet.display`: found-object or decor ids in the three display slots. */
  display: [string | null, string | null, string | null];
  /** After 30+ days away the ground has gained wildflowers. Nothing ever looks neglected. */
  wildflowers: boolean;
  /** Small lanterns hung beside the door lantern by The Way Back (5.5 beat 2). Data in: `BuildHavenViewInput.wayBackLanterns`. */
  wayBackLanterns: number;
  /** "Something new in the Haven" dot (R-SL-5). Data in: `BuildHavenViewInput.newDot`. */
  newDot: boolean;
  /** The arrival vignette of this open (4.10): where the pet stands and the prop beside it. null = the default spot, no prop. */
  vignette: Vignette | null;
  /** `JourneyState.bondLevel`: which Bond decor exists to be displayed (4.8: wind chime at 6, reading rug at 9). */
  bondLevel: number;
  seed: number;
  theme: 'light' | 'dark';
  reducedMotion: boolean;
}

/** Props of the Haven scene (viewBox 0 0 360 240, drawn behind the pet). The slot adds `children`. */
export interface HavenSceneProps {
  view: HavenView;
  /** Width in dp; the height follows the 3:2 viewBox. Default: the container's width. */
  width?: number;
  /** Defaults to TEST_IDS.pet.haven. */
  testID?: string;
}

/** The unhatched pod of onboarding: a silhouette that warms slightly with each answer (3.1 step 4). */
export interface PodProps {
  /** null before a species is chosen (the neutral pod on the safety screens). */
  species: SpeciesId | null;
  /** 0 (cool) to 1 (warm). */
  warmth: number;
  size?: number;
  theme: 'light' | 'dark';
  /**
   * The pod's accessible name. Omitted: the renderer uses domain-pet's words for the pod (`podLabel(species)`).
   * null: the pod is decoration here (the screen's own text names it) and is hidden from the accessibility tree.
   */
  a11yLabel?: string | null;
  /** Defaults to TEST_IDS.pet.pod. */
  testID?: string;
}

/** A companion before it exists: what the chooser previews ("peek at how it grows", 3.1 step 10). */
export type PetPreview = Pick<Pet, 'species' | 'seed'>;
