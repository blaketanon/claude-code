// Milestone copy (spec 11.2). v1 milestones contain personal arithmetic only: days, stretches, show-up days
// and the user's own words. The two honest notes are the only health-adjacent statements in v1; they are
// [DRAFT-CLIN], used exactly as the spec gives them, and each is shown with its source under
// `honestNotes.sourceLabel`.
//
//   import { milestoneCopy } from '@/content/milestones';
//
// Keepsake names and thresholds are constants (STRETCH_KEEPSAKES, TRAIL_KEEPSAKES, MARK_THRESHOLDS); the
// species lines of a ceremony are the `milestone` and `trail_unlock` decks. Slots: `{n}` a number of days,
// `{k}` alcohol-free days of a break, `{user words}` the user's own words on a keepsake (fill them with
// `fillSlots` from '@/content/copy'). Wording lives only in milestones.json.
// Pure: no react, react-native or expo import.
import milestonesJson from './milestones.json';

/** A note with the source shown under "Where this comes from" (11.2). */
export interface HonestNote {
  text: string;
  source: string;
}

export interface MilestoneCopy {
  /** Stretch ceremonies (R-KEEP-1, R-KEEP-2, R-CER-2). */
  stretch: {
    days: { one: string; other: string };
    /** "Plan something kind for tomorrow." */
    planKind: string;
    /** R-KEEP-2: the one neutral line for a withdrawal-risk user's keepsake at 14 days and above. */
    quietLine: string;
    /** 4.7: a celebration held on a lowest-mood day. */
    heldLine: string;
  };
  /** Trail ceremonies (R-CER-4). */
  trail: { showUpDays: { one: string; other: string } };
  /** "A mark that stays." */
  marks: { line: string };
  /** R-BRK-1: the Full Turn caption and the question of 3.6. */
  breakComplete: { caption: string; planKind: string; whatNext: string };
  /** Stage 5: "A year ago today: '{user words}'." */
  anniversary: { line: string };
  honestNotes: {
    sourceLabel: string;
    /** With the 3-day ceremony and skill card 4. */
    firstWeeks: HonestNote;
    /** At the first SOS use. */
    urges: HonestNote;
  };
}

export const milestoneCopy: MilestoneCopy = milestonesJson;
