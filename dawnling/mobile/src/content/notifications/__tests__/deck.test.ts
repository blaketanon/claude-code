// The notification deck against the contract (`NotificationLine[]`) and the fixed copy of spec 11.4.
import fs from 'node:fs';
import path from 'node:path';

import type { NotificationCategory } from '@/contracts/ports/platform';
import type { NotificationLine } from '@/contracts/ports/rules';

import { NOTIFICATION_CATEGORIES, NOTIFICATION_DECK } from '..';

const byCategory = (category: NotificationCategory): NotificationLine[] => NOTIFICATION_DECK.filter((line) => line.category === category);
const texts = (category: NotificationCategory): string[] => byCategory(category).map((line) => line.text);

describe('notification deck (11.4)', () => {
  it('is deck.json, narrowed to NotificationLine[] with nothing added or dropped', () => {
    const raw = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../deck.json'), 'utf8')) as NotificationLine[];
    expect(NOTIFICATION_DECK).toEqual(raw);
    for (const line of raw) {
      expect(Object.keys(line).every((key) => ['id', 'category', 'text', 'discreet', 'requires'].includes(key))).toBe(true);
      expect(typeof line.discreet).toBe('boolean');
    }
  });

  it('ids are notify.{category}.{n}, counted from 1 within a category, and unique', () => {
    const ids = NOTIFICATION_DECK.map((line) => line.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const category of NOTIFICATION_CATEGORIES) {
      expect(byCategory(category).map((line) => line.id)).toEqual(byCategory(category).map((_line, index) => `notify.${category}.${index + 1}`));
    }
  });

  it('counts match the spec: 6 daily, 3 ladder, 1 tricky time, 2 milestone, 1 calm, 1 weekly, 1 wake me', () => {
    const counts = Object.fromEntries(NOTIFICATION_CATEGORIES.map((category) => [category, byCategory(category).length]));
    expect(counts).toEqual({ daily_note: 6, ladder_note: 3, tricky_time: 1, milestone: 2, calm: 1, weekly_reflection: 1, wake_me: 1 });
    expect(NOTIFICATION_DECK).toHaveLength(15);
  });

  it('R-NOT-8: the text is the fixed deck of 11.4, word for word', () => {
    expect(texts('daily_note')).toEqual([
      "Morning. The light's good today. No rush.",
      "Got 30 seconds? I'd like to hear how things went — however they went.",
      'A small hello from the Haven.',
      "A smooth stone turned up by the path. That's the whole news.",
      "Whenever suits you, I've got a minute.",
      "Yesterday you did a hard thing. I noticed. That's all.",
    ]);
    expect(texts('ladder_note')).toEqual([
      'No catching up needed. Everything here keeps.',
      'A leaf landed on the path today. I left it there.',
      "Nothing to report. That's a good report.",
    ]);
    expect(texts('tricky_time')).toEqual(["It's that hour you told me about. Want to do the ten-minute thing together?"]);
    expect(texts('milestone')).toEqual(["Today's a day worth marking. Come and see what I made.", '{n} days. I made you something.']);
    expect(texts('calm')).toEqual(['Same spot, same me. Nothing here has changed. Come by when you feel like it.']);
    expect(texts('weekly_reflection')).toEqual(['I drew our week on a postcard. Two minutes, whenever you like.']);
    expect(texts('wake_me')).toEqual(['You asked me for a nudge today. Here it is.']);
  });

  it('R-NOT-8: every line is discreet except the one the spec marks "discreet mode off only"', () => {
    expect(NOTIFICATION_DECK.filter((line) => !line.discreet).map((line) => line.text)).toEqual(['{n} days. I made you something.']);
  });

  it('R-NOT-8: in discreet mode every category still has a line that needs nothing', () => {
    for (const category of NOTIFICATION_CATEGORIES) {
      const usable = byCategory(category).filter((line) => line.discreet && (line.requires ?? []).length === 0);
      expect({ category, usable: usable.length > 0 }).toEqual({ category, usable: true });
    }
  });

  it('the recovery-action line is offered only the day after a recovery action', () => {
    const tagged = NOTIFICATION_DECK.filter((line) => (line.requires ?? []).includes('after_recovery_action'));
    expect(tagged.map((line) => line.text)).toEqual(["Yesterday you did a hard thing. I noticed. That's all."]);
  });

  it('{n} is the only slot, it appears only in the marked milestone line, and that line is tagged n_plural', () => {
    for (const line of NOTIFICATION_DECK) {
      const slots = line.text.match(/\{[^{}]*\}/g) ?? [];
      expect(slots.every((slot) => slot === '{n}')).toBe(true);
      const numbered = line.text.includes('{n}');
      expect({ id: line.id, tagged: (line.requires ?? []).includes('n_plural') }).toEqual({ id: line.id, tagged: numbered });
      expect((line.requires ?? []).includes('n_singular')).toBe(false);
      if (numbered) expect({ category: line.category, discreet: line.discreet }).toEqual({ category: 'milestone', discreet: false });
    }
  });

  it('R-NOT-5: the discreet milestone note reveals nothing', () => {
    const discreet = byCategory('milestone').filter((line) => line.discreet);
    expect(discreet).toHaveLength(1);
    expect(discreet[0].text).not.toMatch(/\d|\{n\}|stretch|alcohol|sober/i);
  });

  it('R-NOT-4: the calm deck carries no number and no statistic', () => {
    for (const line of byCategory('calm')) expect(line.text).not.toMatch(/\d|\{n\}|days?\b/i);
  });

  it('R-NOT-1: the ladder ends in silence: there is no farewell category and no line for after day 28', () => {
    expect([...NOTIFICATION_CATEGORIES].sort()).toEqual(['calm', 'daily_note', 'ladder_note', 'milestone', 'tricky_time', 'wake_me', 'weekly_reflection']);
    expect(new Set(NOTIFICATION_DECK.map((line) => line.category))).toEqual(new Set(NOTIFICATION_CATEGORIES));
  });
});
