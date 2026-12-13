// The notification deck (spec 11.4): the only text a notification can carry (R-NOT-8). The title of every
// notification is the companion's name, so no line names the app, the goal or a number, except the one
// milestone line that is marked for discreet mode off.
//
//   import { NOTIFICATION_DECK } from '@/content/notifications';
//   journeyRules.planNotifications({ ..., deck: NOTIFICATION_DECK });
//
// Ids are `notify.{category}.{n}`, n from 1 in file order within a category, and never change once shipped.
// There is no farewell line and no line for after day 28: the ladder ends in silence (R-NOT-1).
// Wording lives only in deck.json. Pure: no react, react-native or expo import.
import type { NotificationCategory } from '@/contracts/ports/platform';
import type { NotificationLine } from '@/contracts/ports/rules';

import deckJson from './deck.json';

/** Every category of 11.4, in the spec's order. */
export const NOTIFICATION_CATEGORIES: readonly NotificationCategory[] = [
  'daily_note', 'ladder_note', 'tricky_time', 'milestone', 'calm', 'weekly_reflection', 'wake_me',
];

type Requirement = NonNullable<NotificationLine['requires']>[number];
const REQUIREMENTS: readonly Requirement[] = ['after_recovery_action', 'n_singular', 'n_plural'];

/** A deck line as JSON gives it, with strings not yet narrowed. */
interface RawNotificationLine {
  id: string;
  category: string;
  text: string;
  discreet: boolean;
  requires?: string[];
}

function narrow<T extends string>(allowed: readonly T[], value: string, where: string): T {
  const found = allowed.find((item) => item === value);
  if (found === undefined) throw new TypeError(`notification deck ${where}: unexpected value ${JSON.stringify(value)}`);
  return found;
}

/** Narrows the JSON to `NotificationLine[]`; a malformed deck is a build error, caught by the first test that loads it. */
function deck(raw: readonly RawNotificationLine[]): readonly NotificationLine[] {
  const seen = new Map<NotificationCategory, number>();
  return raw.map((line) => {
    const category = narrow(NOTIFICATION_CATEGORIES, line.category, line.id);
    const position = (seen.get(category) ?? 0) + 1;
    seen.set(category, position);
    const id = `notify.${category}.${position}`;
    if (line.id !== id) throw new TypeError(`notification deck: line has id ${JSON.stringify(line.id)}, expected ${id}`);
    if (line.text.trim() === '' || line.text !== line.text.trim()) throw new TypeError(`notification deck ${id}: empty or untrimmed text`);
    const out: NotificationLine = { id, category, text: line.text, discreet: line.discreet };
    if (line.requires !== undefined) out.requires = line.requires.map((need) => narrow(REQUIREMENTS, need, id));
    return out;
  });
}

/** The fixed deck, in file order. */
export const NOTIFICATION_DECK: readonly NotificationLine[] = deck(deckJson);
