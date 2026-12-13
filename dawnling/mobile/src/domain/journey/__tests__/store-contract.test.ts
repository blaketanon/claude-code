// The real rules behind the contracts' journey store: `journeyRules.derive` and `journeyRules.dueEvents`
// plug into `createFakeJourneyStore` exactly as the README says, the store contract suite still passes, and
// the fake commands drive a whole onboarding through them.
import { journeyStoreContract } from '@/contracts/ports/__contract__/log.contract';
import { createFakeClock, createFakeIds, createFakeLocale } from '@/contracts/ports/fakes/clock';
import { createFakeJourneyStore } from '@/contracts/ports/fakes/journey';
import { EventDraftSchema, findLogIssue } from '@/contracts/schemas/events';
import { asLocalDay } from '@/contracts/schemas/primitives';
import { GREEN_ANSWERS, GREEN_NEW_USER, GREEN_OUTCOME } from '@/contracts/testing/fixtures';

import { journeyRules } from '../index';

journeyStoreContract('the fake store with the real journey rules', {
  create: () => {
    const clock = createFakeClock();
    const store = createFakeJourneyStore({ clock, ids: createFakeIds(), timeZone: createFakeLocale(), derive: journeyRules.derive, dueEvents: journeyRules.dueEvents });
    return { store, advanceClock: (minutes) => clock.advanceMinutes(minutes) };
  },
});

describe('the real rules behind the store', () => {
  it('every draft the rules owe passes the event schema, and one round of follow-ups is enough', async () => {
    const clock = createFakeClock();
    const rounds: number[] = [];
    const store = createFakeJourneyStore({
      clock,
      ids: createFakeIds(),
      timeZone: createFakeLocale(),
      derive: journeyRules.derive,
      dueEvents: (input, ids) => {
        const drafts = journeyRules.dueEvents(input, ids);
        rounds.push(drafts.length);
        for (const draft of drafts) EventDraftSchema.parse(draft);
        return drafts;
      },
    });
    // Spec 5.8, Example 1, Sat 6 Mar 20:00: safety check, goal, last drink yesterday, first check-in "No alcohol so far".
    await store.appendBatch([{ type: 'safety_check_completed', answers: GREEN_ANSWERS, outcome: GREEN_OUTCOME }]);
    await store.appendBatch([{ type: 'goal_set', goal: { mode: 'alcohol_free' } }]);
    await store.appendBatch([{ type: 'journey_started', lastDrink: { kind: 'day', day: asLocalDay('2027-03-05') } }]);
    const result = await store.appendBatch([
      { type: 'day_reported', forDay: asLocalDay('2027-03-06'), status: 'af', grams: null, planned: null, drinkingNow: false, approximate: false, provisional: true, source: 'check_in' },
      { type: 'check_in', forDay: asLocalDay('2027-03-06'), mood: null, craving: null, noteId: null },
    ]);
    expect(findLogIssue(store.getEvents())).toBeNull();
    // The drafts first, then everything `dueEvents` added.
    expect(result.appended.map((event) => event.type)).toEqual(['day_reported', 'check_in', 'grant', 'grant', 'high_water']);
    // After each batch: one call that owes something, one that owes nothing.
    for (let i = 0; i + 1 < rounds.length; i += 2) expect(rounds[i + 1]).toBe(0);
    // The state the contracts' fixture describes for this moment, except where the fixture and the spec disagree.
    const state = store.getState();
    const { last30, hoursSinceLastDrink, flags, pendingCeremonies, ...rest } = GREEN_NEW_USER;
    expect(state).toMatchObject(rest);
    // The first check-in lights the door lantern (3.1 step 13): its quiet Trail ceremony is owed until it is marked seen.
    expect(pendingCeremonies).toEqual([]);
    expect(state.pendingCeremonies).toEqual(['trail:1']);
    expect(state.flags).toEqual({ ...flags, stopStart: '2027-03-06' });
    // Spec 5.8 Example 1 counts the journey's own days in the last 30 (the fixture also counts the pre-install drink).
    expect(state.last30).toEqual({ ...last30, drank: 0, unknown: 29 });
    // R-STR-5: from the rollover that ENDED the last-drink day (the fixture counts from its start).
    expect(state.hoursSinceLastDrink).toEqual({ hours: (hoursSinceLastDrink?.hours ?? 0) - 24, approximate: true });
    // Time moves only when the test moves it: at the rollover the store's refresh sees the new day.
    clock.advanceHours(8);
    store.refresh();
    expect(store.getState().today).toBe('2027-03-07');
    expect(store.getState().dayStatus['2027-03-06']).toBe('presumed');
  });
});
