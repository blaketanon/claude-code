// Found objects (spec 4.6, 11.6): 24 small things in a fixed order, one a week from stage 3. They turn up
// beside the trail in the Haven; the companion never leaves to fetch them. No rarity, no duplicates, nothing
// to buy. The names and their order are fixed by the contracts (FOUND_OBJECTS); this file adds the one line
// shown when an object turns up and on the shelf.
//
//   import { foundObject } from '@/content/found';
//
// `position` is 1..24 (keepsakeRef.found_object); `id` is what `Pet.display` holds (foundObjectId). No slots.
// Wording lives only in objects.json. Pure: no react, react-native or expo import.
import { FOUND_OBJECTS, foundObjectId } from '@/contracts/constants';

import objectsJson from './objects.json';

export interface FoundObject {
  /** 1..24, the position in FOUND_OBJECTS. */
  position: number;
  /** `found:{position}`. */
  id: string;
  /** The name exactly as FOUND_OBJECTS has it (lower case, no article). */
  name: string;
  /** One line for the weekly reflection and the shelf. */
  line: string;
}

function objects(raw: readonly { position: number; name: string; line: string }[]): readonly FoundObject[] {
  return raw.map((entry, index) => {
    const position = index + 1;
    if (entry.position !== position) throw new TypeError(`found objects: entry ${position} has position ${entry.position}`);
    if (entry.name !== FOUND_OBJECTS[index]) throw new TypeError(`found objects: entry ${position} is ${JSON.stringify(entry.name)}, expected ${JSON.stringify(FOUND_OBJECTS[index])}`);
    if (entry.line.trim() === '' || entry.line !== entry.line.trim()) throw new TypeError(`found objects: entry ${position} has an empty or untrimmed line`);
    return { position, id: foundObjectId(position), name: entry.name, line: entry.line };
  });
}

/** Every authored found object, in the fixed order. */
export const FOUND_OBJECT_COPY: readonly FoundObject[] = objects(objectsJson);

/** The object at `position` (1..24), or null when there is none. */
export function foundObject(position: number): FoundObject | null {
  return FOUND_OBJECT_COPY.find((entry) => entry.position === position) ?? null;
}
