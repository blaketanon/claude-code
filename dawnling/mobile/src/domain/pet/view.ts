// `buildView`: assembles the `PetView` the renderer draws, including the generated accessible label of
// spec 4.1: "{name} the {species}, stage {n} of 5 ({stage name}), looking {mood word}{, wearing ...}".
// The words come from content (./content/labels.json) and from the contracts' fixed names; none is inline.
// The label words are interface copy: their slots are on the contracts' COPY_SLOTS and are filled with
// `fillSlots`, like every other copy string.
// Pure: no react, react-native or expo import.
import { PALETTE_DAWN_ID, PET_MOOD_WORDS, SPECIES, STAGE_NAMES, STAGES } from '@/contracts/constants';
import { fillSlots } from '@/contracts/copy';
import type { BuildPetView } from '@/contracts/ports/rules';
import type { PetMood, SpeciesId, Stage } from '@/contracts/types';

import labels from './content/labels.json';
import { toUint32 } from './prng';
import { MARK_COUNT } from './species/shared';
import type { WearableId } from './wardrobe';
import { wearsDawnPalette, wornItems } from './wardrobe';

function joinList(items: readonly string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(labels.listJoin)}${labels.listJoinLast}${items[items.length - 1]}`;
}

/** The words for one worn item ("a plain scarf", "a tiny lantern"). */
export function wearableLabel(id: WearableId, species: SpeciesId): string {
  return id === 'carried_object' ? labels.carriedObject[species] : labels.wearables[id];
}

/** The accessible label of the pet canvas (4.1 "Accessibility"). `worn` is what is actually drawn as worn. */
export function petLabel(input: { name: string; species: SpeciesId; stage: Stage; mood: PetMood; worn: readonly WearableId[] }): string {
  const wearing = input.worn.length === 0 ? '' : `${labels.wearingPrefix}${joinList(input.worn.map((id) => wearableLabel(id, input.species)))}`;
  return fillSlots(labels.petLabel, {
    name: input.name,
    species: SPECIES[input.species].name,
    stage: String(input.stage),
    stages: String(STAGES.length),
    stageName: STAGE_NAMES[input.stage],
    mood: PET_MOOD_WORDS[input.mood],
    wearing,
  });
}

/**
 * The accessible label of the unhatched pod (3.1); null = the neutral pod of the safety screens. The renderer
 * uses it when `PodProps.a11yLabel` is omitted (contracts, ports/pet.ts).
 */
export function podLabel(species: SpeciesId | null): string {
  return species === null ? labels.podLabel.neutral : labels.podLabel[species];
}

export const buildView: BuildPetView = ({ pet, stage, marks, mood, theme, reducedMotion }) => {
  // What is worn is what the stage allows (4.9) with one item per place (the contracts' WEARABLE_PLACE; see
  // `wornItems`). The `wearing` returned here is therefore the truth about what is drawn: it can be shorter
  // than `pet.wearing`. The drawing and the label agree because both read this list. The Dawn palette is
  // carried beside the items: a colour change, never counted against the limit and never named in the label.
  const worn = wornItems(pet.wearing, stage);
  const wearing: string[] = wearsDawnPalette(pet.wearing) ? [...worn, PALETTE_DAWN_ID] : [...worn];
  return {
    species: pet.species,
    stage,
    mood,
    marks: Math.max(0, Math.min(MARK_COUNT, Math.trunc(Number.isFinite(marks) ? marks : 0))),
    seed: toUint32(pet.seed),
    wearing,
    theme,
    reducedMotion,
    a11yLabel: petLabel({ name: pet.name, species: pet.species, stage, mood, worn }),
  };
};
