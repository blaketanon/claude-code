// The serial diary (spec 4.10, 11.6): 26 lines per species at launch, in each creature's own voice, about its
// own small life at home in the Haven.
import fs from 'node:fs';
import path from 'node:path';

import { DIARY, SPECIES_ORDER } from '@/contracts/constants';
import type { SpeciesId } from '@/contracts/types';
import { companionRules } from '@/domain/companion';

import { DIARY_LINES, diaryEntryForWeek } from '..';
import type { DiaryLine } from '..';

const ALL: { species: SpeciesId; line: DiaryLine }[] = SPECIES_ORDER.flatMap((species) => DIARY_LINES[species].map((line) => ({ species, line })));

describe('content.counts: diary (9.10, 11.6)', () => {
  it('one file per species, and nothing else', () => {
    const onDisk = fs.readdirSync(path.resolve(__dirname, '..')).filter((name) => name.endsWith('.json')).sort();
    expect(onDisk).toEqual([...SPECIES_ORDER].map((species) => `${species}.json`).sort());
    expect(Object.keys(DIARY_LINES).sort()).toEqual([...SPECIES_ORDER].sort());
  });

  it.each(SPECIES_ORDER)(`%s has exactly ${DIARY.linesAtLaunch} lines at launch (lines 1-26)`, (species) => {
    expect(DIARY_LINES[species]).toHaveLength(DIARY.linesAtLaunch);
    expect(DIARY_LINES[species].length).toBeLessThanOrEqual(DIARY.linesPerYear);
    expect(DIARY_LINES[species].map((line) => line.id)).toEqual(DIARY_LINES[species].map((_line, index) => `${species}.diary.${index + 1}`));
  });

  it('no line is used twice, within a species or across them', () => {
    const texts = ALL.map(({ line }) => line.text);
    expect(new Set(texts).size).toBe(texts.length);
  });

  it('line 1 of each species is the seed of 11.6', () => {
    expect(DIARY_LINES.cairnlet[0].text).toBe('Week one. I own one stone. I am very fond of it.');
    expect(DIARY_LINES.lullmere[0].text).toBe('I found where the afternoon light lands on the shelf. I have told no one but you.');
    expect(DIARY_LINES.duskloaf[0].text).toBe('Counted the stars again. Same number. Good.');
  });
});

describe('diary lines: voice and limits', () => {
  it('content.lint: lintLanguage reports nothing on any line', () => {
    const failing = ALL.map(({ line }) => ({ id: line.id, issues: companionRules.lintLanguage(line.text) })).filter((entry) => entry.issues.length > 0);
    expect(failing).toEqual([]);
  });

  it('a line is one short entry: no slot, no digit, no exclamation mark, no question, 160 characters at most', () => {
    for (const { line } of ALL) {
      expect({ id: line.id, clean: !/[{}\d!?]/.test(line.text) }).toEqual({ id: line.id, clean: true });
      expect(line.text.length).toBeLessThanOrEqual(160);
    }
  });

  it('the diary is about the creature\'s own life: never the user\'s drinking, a count of their days, or time away', () => {
    const offLimits = /\b(?:drink\w*|drank|alcohol\w*|sober\w*|crav\w*|urge\w*|goal\w*|check[- ]?in\w*|days? in a row|you (?:were|have been) (?:away|gone)|while you were|since you)\b/i;
    for (const { line } of ALL) expect({ id: line.id, offLimits: offLimits.test(line.text) }).toEqual({ id: line.id, offLimits: false });
  });

  it('the companion is always at home: no trip, no travel, no souvenir, nothing sent from elsewhere (4)', () => {
    const away = /\b(?:trip|trips|travel\w*|journey\w*|voyage|abroad|holiday|vacation|souvenir\w*|suitcase|postcard from|set off|set out|came back from|back from)\b/i;
    for (const { line } of ALL) expect({ id: line.id, away: away.test(line.text) }).toEqual({ id: line.id, away: false });
  });

  it('the pet has no need of the user: never sad, lonely, hurt, waiting, missing or worried (11.5)', () => {
    const needy = /\b(?:sad|lonely|alone|hurt|waiting|waited|miss|missed|missing|worried|worry|need you|come back|don't go|hungry|sick|afraid|scared)\b/i;
    for (const { line } of ALL) expect({ id: line.id, needy: needy.test(line.text) }).toEqual({ id: line.id, needy: false });
  });

  it('no drink imagery (11.5)', () => {
    const drinks = /\b(?:wine|beer|ale|cider|whisky|whiskey|gin|rum|vodka|cocktail\w*|champagne|pub|bar|bottle\w*|glass of|toast\w*|cheers|sip\w*|brew\w*)\b/i;
    for (const { line } of ALL) expect({ id: line.id, drinks: drinks.test(line.text) }).toEqual({ id: line.id, drinks: false });
  });
});

describe('diaryEntryForWeek (11.6 "Diary length and cycling")', () => {
  it('weeks 1 to 26 read lines 1 to 26, as new lines', () => {
    for (const species of SPECIES_ORDER) {
      for (let week = 1; week <= DIARY.linesAtLaunch; week += 1) {
        expect(diaryEntryForWeek(species, week)).toEqual({ line: DIARY_LINES[species][week - 1], reread: false });
      }
    }
  });

  it('a week whose line has not shipped yet has no diary beat, rather than an old line passed off as new', () => {
    for (let week = DIARY.linesAtLaunch + 1; week <= DIARY.linesPerYear; week += 1) expect(diaryEntryForWeek('cairnlet', week)).toBeNull();
  });

  it('from week 53 the diary is read again from line 1, marked as a re-read', () => {
    expect(diaryEntryForWeek('lullmere', DIARY.linesPerYear + 1)).toEqual({ line: DIARY_LINES.lullmere[0], reread: true });
    expect(diaryEntryForWeek('duskloaf', DIARY.linesPerYear + DIARY.linesAtLaunch)).toEqual({ line: DIARY_LINES.duskloaf[DIARY.linesAtLaunch - 1], reread: true });
    expect(diaryEntryForWeek('duskloaf', 2 * DIARY.linesPerYear + 1)).toEqual({ line: DIARY_LINES.duskloaf[0], reread: true });
  });

  it('a week that is not a positive whole number has no entry', () => {
    for (const week of [0, -1, 1.5, Number.NaN]) expect(diaryEntryForWeek('cairnlet', week)).toBeNull();
  });
});
