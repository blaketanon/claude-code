// The serial diary (spec 4.10, 11.6): one authored line a week about the creature's own small life at home
// in the Haven, delivered in the weekly reflection. 52 lines per species cover the first year; 26 ship at
// launch (DIARY.linesAtLaunch) and lines 27-52 follow before any user can reach week 27. From week 53 the
// diary is read again from line 1 under the heading "From the diary, a year ago" (reflection.json,
// `contentDrop.diaryReread`), so an old line is never presented as new.
//
//   import { diaryEntryForWeek } from '@/content/diary';
//
// Ids are `{species}.diary.{n}`, n from 1 in file order, and never change once shipped. A line never mentions
// the user's drinking, a count, or time away, and the creature never leaves the Haven. No slots.
// Wording lives only in the JSON files. Pure: no react, react-native or expo import.
import { DIARY } from '@/contracts/constants';
import type { SpeciesId } from '@/contracts/types';

import cairnlet from './cairnlet.json';
import duskloaf from './duskloaf.json';
import lullmere from './lullmere.json';

export interface DiaryLine {
  id: string;
  text: string;
}

function lines(species: SpeciesId, raw: readonly DiaryLine[]): readonly DiaryLine[] {
  return raw.map((line, index) => {
    const id = `${species}.diary.${index + 1}`;
    if (line.id !== id) throw new TypeError(`diary ${species}: line ${index + 1} has id ${JSON.stringify(line.id)}, expected ${id}`);
    if (line.text.trim() === '' || line.text !== line.text.trim()) throw new TypeError(`diary ${id}: empty or untrimmed text`);
    return { id, text: line.text };
  });
}

export const DIARY_LINES: Readonly<Record<SpeciesId, readonly DiaryLine[]>> = {
  cairnlet: lines('cairnlet', cairnlet),
  lullmere: lines('lullmere', lullmere),
  duskloaf: lines('duskloaf', duskloaf),
};

export interface DiaryEntry {
  line: DiaryLine;
  /** True from week 53: show the line under "From the diary, a year ago". */
  reread: boolean;
}

/**
 * The diary line for the `week`-th weekly reflection (1 = the first). Weeks 1-52 read lines 1-52; from week 53
 * the year starts again with `reread: true`. null when the week is not a positive whole number or its line
 * has not shipped yet (weeks 27-52 until the deferred lines are authored): the reflection then has no diary beat.
 */
export function diaryEntryForWeek(species: SpeciesId, week: number): DiaryEntry | null {
  if (!Number.isInteger(week) || week < 1) return null;
  const line = DIARY_LINES[species][(week - 1) % DIARY.linesPerYear];
  return line === undefined ? null : { line, reread: week > DIARY.linesPerYear };
}
