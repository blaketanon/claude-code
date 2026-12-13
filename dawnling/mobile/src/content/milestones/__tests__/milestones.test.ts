// Milestone copy (spec 11.2): personal arithmetic and the user's own words only, plus the two honest notes,
// exact and each with its source.
import fs from 'node:fs';
import path from 'node:path';

import { z } from 'zod';

import { COPY_SLOTS } from '@/contracts/copy';
import { companionRules } from '@/domain/companion';

import { copyTexts, slotsOf } from '../../copy';
import { milestoneCopy } from '..';

const raw = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../milestones.json'), 'utf8')) as Parameters<typeof copyTexts>[0];
const TEXTS = copyTexts(raw);

const text = z.string().min(1);
const forms = z.strictObject({ one: text, other: text });
const note = z.strictObject({ text, source: text });
const MilestoneCopySchema = z.strictObject({
  stretch: z.strictObject({ days: forms, planKind: text, quietLine: text, heldLine: text }),
  trail: z.strictObject({ showUpDays: forms }),
  marks: z.strictObject({ line: text }),
  breakComplete: z.strictObject({ caption: text, planKind: text, whatNext: text }),
  anniversary: z.strictObject({ line: text }),
  honestNotes: z.strictObject({ sourceLabel: text, firstWeeks: note, urges: note }),
});

describe('milestone copy (11.2)', () => {
  it('milestones.json has exactly the shape of MilestoneCopy', () => {
    expect(MilestoneCopySchema.safeParse(raw).success).toBe(true);
    expect(milestoneCopy).toEqual(raw);
  });

  it('the ceremony lines the spec fixes', () => {
    expect(milestoneCopy.stretch.planKind).toBe('Plan something kind for tomorrow.');
    expect(milestoneCopy.marks.line).toBe('A mark that stays.');
    expect(milestoneCopy.breakComplete.whatNext).toBe('What next?');
    expect(milestoneCopy.anniversary.line).toBe("A year ago today: '{user words}'.");
  });

  it('R-KEEP-2: the neutral line for a withdrawal-risk user\'s keepsake praises nothing and counts nothing', () => {
    expect(milestoneCopy.stretch.quietLine).toBe('A keepsake for the shelf.');
    expect(milestoneCopy.stretch.quietLine).not.toMatch(/\d|\{n\}|day|proud|well done|congrat/i);
  });

  it('R-CER-2, 4.7: the line for a held celebration', () => {
    expect(milestoneCopy.stretch.heldLine).toBe("I'm keeping this for when you feel like it.");
  });

  it('R-BRK-1: the Full Turn caption', () => {
    expect(milestoneCopy.breakComplete.caption).toBe('{k} of {n} alcohol-free days');
  });

  it('the honest notes are the spec\'s words exactly, each with its source [DRAFT-CLIN]', () => {
    expect(milestoneCopy.honestNotes.firstWeeks).toEqual({
      text: "In the first couple of weeks, sleep and mood can feel rougher before they feel easier. That's common, and it isn't a sign you're doing it wrong. You can talk to a doctor or another professional about low mood at any point — you don't need to wait — and especially if it lasts or gets heavier.",
      source: 'Reviews of sleep in early recovery and of alcohol-related low mood (PMC2778757; PMC6876499)',
    });
    expect(milestoneCopy.honestNotes.urges).toEqual({
      text: 'Urges build, peak and pass. How long that takes varies from person to person.',
      source: 'Reviews of craving (PMC5906009)',
    });
    expect(milestoneCopy.honestNotes.sourceLabel).toBe('Where this comes from');
  });

  it('11.2 blocklist: no body timeline, no named waiting period and no craving duration anywhere', () => {
    for (const { path: where, text: line } of TEXTS) {
      // The only digits are the article ids of the sources.
      const digits = line.replace(/PMC\d+/g, '').match(/\d/);
      expect({ where, digits }).toEqual({ where, digits: null });
      expect(line).not.toMatch(/\b(?:liver|dopamine|skin|weight|energy)\b/i);
      expect(line).not.toMatch(/\b(?:minutes?|hours?)\b/i);
      expect(line).not.toMatch(/about a month|in a week/i);
    }
  });

  it('content.lint: lintLanguage reports nothing', () => {
    const failing = TEXTS.map(({ path: where, text: line }) => ({ where, issues: companionRules.lintLanguage(line) })).filter((entry) => entry.issues.length > 0);
    expect(failing).toEqual([]);
  });

  it('the only slots are {n}, {k} and {user words}', () => {
    const slots = new Set(TEXTS.flatMap(({ text: line }) => slotsOf(line)));
    expect([...slots].sort()).toEqual(['k', 'n', 'user words']);
    // Milestone copy is interface copy: each of its slots is one the contracts' COPY_SLOTS lists.
    for (const slot of slots) expect(Object.keys(COPY_SLOTS)).toContain(slot);
  });
});
