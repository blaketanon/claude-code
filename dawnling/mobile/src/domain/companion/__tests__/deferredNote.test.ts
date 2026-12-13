// R-NOTE-3 (spec 9.7): the deferred AI arrival note is shown only if every condition holds; otherwise it is
// dropped silently and the scripted arrival line is used.
import * as fc from 'fast-check';

import type { ValidateDeferredNoteInput } from '@/contracts/ports/rules';
import { asIsoInstant, instantMs, isoInstant } from '@/contracts/schemas/primitives';
import { GREEN_NEW_USER, ONBOARDED_EVENTS, T0, TEST_OFFSET_MIN, TEST_ZONE, journeyState, testId } from '@/contracts/testing/fixtures';
import type { DeferredNote, EventDraft, IsoInstant, JourneyEvent, SafetyFlags } from '@/contracts/types';

import { companionRules } from '..';
import { arbJourneyState } from './helpers';

const { validateDeferredNote } = companionRules;
const addHours = (at: IsoInstant, hours: number): IsoInstant => isoInstant(instantMs(at) + hours * 3_600_000);

const NOTE: DeferredNote = {
  wireText: 'I moved a lantern closer to the door. It looks right there.',
  replyId: 'reply-1',
  sig: 'sig-1',
  createdAt: T0,
  validUntil: addHours(T0, 36),
  logSeqAtCreation: 10,
};
const NEXT_MORNING = addHours(T0, 13);

/** An event appended after the note was requested. */
function eventAfter(draft: EventDraft, seq = 11): JourneyEvent {
  return { ...draft, id: testId(seq), seq, at: addHours(T0, 2), tz: TEST_ZONE, tzOffsetMin: TEST_OFFSET_MIN, day: GREEN_NEW_USER.today, v: 1 } as JourneyEvent;
}

const input = (changes: Partial<ValidateDeferredNoteInput> = {}): ValidateDeferredNoteInput => ({
  note: NOTE,
  now: NEXT_MORNING,
  aiConsent: true,
  state: GREEN_NEW_USER,
  eventsSince: [],
  passesFilter: () => true,
  ...changes,
});

describe('validateDeferredNote', () => {
  it('R-NOTE-3: a fresh note with consent, no flag, nothing appended and a passing filter is shown', () => {
    expect(validateDeferredNote(input())).toBe(true);
    // ordinary activity in between does not drop it
    const ordinary = [
      eventAfter({ type: 'check_in', forDay: GREEN_NEW_USER.today, mood: 'okay', craving: 'none', noteId: null }, 11),
      eventAfter({ type: 'day_reported', forDay: GREEN_NEW_USER.today, status: 'af', grams: null, planned: null, drinkingNow: false, approximate: false, provisional: true, source: 'check_in' }, 12),
      eventAfter({ type: 'recovery_action', action: 'journal', refId: null }, 13),
      eventAfter({ type: 'ceremony_seen', ceremonyId: 'trail:1' }, 14),
    ];
    expect(validateDeferredNote(input({ eventsSince: ordinary }))).toBe(true);
  });

  it('R-NOTE-3: not expired (36 hours, R-NOTE-1)', () => {
    expect(validateDeferredNote(input({ now: addHours(T0, 35) }))).toBe(true);
    expect(validateDeferredNote(input({ now: addHours(T0, 36) }))).toBe(false);
    expect(validateDeferredNote(input({ now: addHours(T0, 60) }))).toBe(false);
    // a note cannot outlive 36 hours by claiming a later validUntil, and one from "the future" is not trusted
    expect(validateDeferredNote(input({ note: { ...NOTE, validUntil: addHours(T0, 100) }, now: addHours(T0, 40) }))).toBe(false);
    expect(validateDeferredNote(input({ now: addHours(T0, -1) }))).toBe(false);
    expect(validateDeferredNote(input({ note: { ...NOTE, validUntil: asIsoInstant('2027-03-06T21:00:00.000Z') }, now: asIsoInstant('2027-03-06T22:00:00.000Z') }))).toBe(false);
  });

  it('R-NOTE-3: AI consent still granted', () => {
    expect(validateDeferredNote(input({ aiConsent: false }))).toBe(false);
  });

  it.each<[string, Partial<SafetyFlags>]>([
    ['softLanding', { softLandingUntil: addHours(T0, 72) }],
    ['gentleDay', { gentleDayUntil: addHours(T0, 24) }],
    ['crisisActive', { crisisActiveUntil: addHours(T0, 24) }],
    ['intoxicated', { intoxicatedUntil: addHours(T0, 12) }],
    ['quietWindow', { quietWindow: true }],
    ['paused', { paused: true }],
    ['minorSignal', { minorSignal: true }],
  ])('R-NOTE-3: dropped while the %s flag is set', (_name, flags) => {
    expect(validateDeferredNote(input({ state: journeyState(GREEN_NEW_USER, { flags }) }))).toBe(false);
  });

  it.each<[string, EventDraft]>([
    ['a drinking-day report', { type: 'day_reported', forDay: GREEN_NEW_USER.today, status: 'drank', grams: null, planned: null, drinkingNow: false, approximate: false, provisional: false, source: 'check_in' }],
    ['a lapse flow', { type: 'lapse_flow', forDay: GREEN_NEW_USER.today, step: 'opened' }],
    ['a safety check', { type: 'safety_check_completed', answers: (ONBOARDED_EVENTS[0] as Extract<JourneyEvent, { type: 'safety_check_completed' }>).answers, outcome: (ONBOARDED_EVENTS[0] as Extract<JourneyEvent, { type: 'safety_check_completed' }>).outcome }],
    ['a risk flag', { type: 'risk_flag_set', reason: 'logged_heavy_daily' }],
    ['a crisis card', { type: 'crisis_card_shown', category: 'crisis', layer: 'device' }],
    ['a drinking-now chip', { type: 'crisis_card_shown', category: 'drinking_now', layer: 'device' }],
  ])('R-NOTE-3: dropped when %s has been appended since logSeqAtCreation', (_name, draft) => {
    expect(validateDeferredNote(input({ eventsSince: [eventAfter(draft)] }))).toBe(false);
    // the same event from BEFORE the note was requested does not count, even if a caller passes it
    expect(validateDeferredNote(input({ eventsSince: [eventAfter(draft, NOTE.logSeqAtCreation)] }))).toBe(true);
  });

  it('R-NOTE-3: it passes the on-device output filter again, and a filter that throws fails closed', () => {
    const seen: string[] = [];
    expect(validateDeferredNote(input({ passesFilter: (line) => { seen.push(line); return false; } }))).toBe(false);
    expect(seen).toEqual([NOTE.wireText]);
    expect(validateDeferredNote(input({ passesFilter: () => { throw new Error('filter unavailable'); } }))).toBe(false);
    expect(validateDeferredNote(input({ note: { ...NOTE, wireText: '   ' } }))).toBe(false);
  });

  it('R-NOTE-3: over generated states, a note is never shown under any of the listed flags or without consent', () => {
    fc.assert(
      fc.property(arbJourneyState(), fc.boolean(), fc.boolean(), (state, aiConsent, filterOk) => {
        const shown = validateDeferredNote(input({ state, aiConsent, passesFilter: () => filterOk }));
        const { flags } = state;
        const flagged =
          flags.softLandingUntil !== null || flags.gentleDayUntil !== null || flags.crisisActiveUntil !== null || flags.intoxicatedUntil !== null ||
          flags.quietWindow || flags.paused || flags.minorSignal;
        expect(shown).toBe(aiConsent && filterOk && !flagged);
      }),
      { numRuns: 300 }
    );
  });
});
