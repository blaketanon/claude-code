// Every user-facing string this module owns, as one flat list.
//
// The vignette captions (pet speech shown on Home) and the words of the accessible labels live in
// ./content/*.json. Those files are in the GENERAL set of the contracts' CONTENT_LINT_FILE_SETS
// (`domain/pet/content/**/*.json`, 11.5) and are judged as CONTENT_FILTER_RUNS says: kind 'caption', moment
// 'chat', no guardrails. This module cannot run the two lint engines itself: they belong to same-wave modules
// it may not import. The list below is what the one test that may read every module iterates (services:
// content.lint.test.ts): `lintLanguage` and the output filter over every `text`.
// The captions are wire text and carry no slot; `label:petLabel` is a template whose slots are COPY_SLOTS.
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
