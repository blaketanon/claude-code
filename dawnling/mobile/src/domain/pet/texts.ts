// Every user-facing string this module owns, as one flat list.
//
// The vignette captions (pet speech shown on Home) and the words of the accessible labels live in
// ./content/*.json, outside mobile/src/content/, so they are in none of the contracts' CONTENT_LINT_FILE_SETS
// (11.5). This module cannot run the two lint engines itself: they belong to same-wave modules it may not
// import. The list below is what a module that may import both (services: content.lint.test.ts) iterates:
// `lintLanguage` and the output filter (moment 'chat', never 'arrival_note') over every `text`.
// Pure: no react, react-native or expo import.
import { SPECIES_ORDER } from '@/contracts/constants';

import labels from './content/labels.json';
import { VIGNETTE_ROWS } from './vignettes';
import { WEARABLE_IDS } from './wardrobe';

export interface PetContentText {
  /** Where the string lives: `vignette:{row id}` or `label:{path in labels.json}`. */
  id: string;
  kind: 'vignette_caption' | 'label';
  text: string;
}

function captions(): PetContentText[] {
  const out: PetContentText[] = [];
  for (const species of SPECIES_ORDER) {
    for (const row of VIGNETTE_ROWS[species]) {
      if (row.caption !== null) out.push({ id: `vignette:${row.id}`, kind: 'vignette_caption', text: row.caption });
    }
  }
  return out;
}

function labelWords(): PetContentText[] {
  const out: PetContentText[] = [{ id: 'label:petLabel', kind: 'label', text: labels.petLabel }];
  for (const id of WEARABLE_IDS) {
    if (id !== 'carried_object') out.push({ id: `label:wearables.${id}`, kind: 'label', text: labels.wearables[id] });
  }
  for (const species of SPECIES_ORDER) out.push({ id: `label:carriedObject.${species}`, kind: 'label', text: labels.carriedObject[species] });
  out.push({ id: 'label:podLabel.neutral', kind: 'label', text: labels.podLabel.neutral });
  for (const species of SPECIES_ORDER) out.push({ id: `label:podLabel.${species}`, kind: 'label', text: labels.podLabel[species] });
  return out;
}

/**
 * Every vignette caption and every label word or template of ./content. The three list joiners of
 * labels.json (`wearingPrefix`, `listJoin`, `listJoinLast`) are punctuation glue and are not listed.
 */
export const PET_CONTENT_TEXTS: readonly PetContentText[] = [...captions(), ...labelWords()];
