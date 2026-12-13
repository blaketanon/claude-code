// The mood engine: every rule of spec 8.8 by number, the read-the-room caps of 4.7, the static-pose rule
// (per mood: the contracts' STATIC_POSE_RULE, checked by the shared `petRulesContract` suite at the end),
// and the closed set (I-CLOSED). Test names carry the rule ids they cover.
import * as fc from 'fast-check';

import { DEFAULT_QUIET_HOURS, PET_MOODS, PET_MOOD_WORDS } from '@/contracts/constants';
import { petRulesContract } from '@/contracts/ports/__contract__';
import type { ActiveFlow, MoodTrigger, SelectMoodInput } from '@/contracts/ports/rules';
import { asIsoInstant, asLocalDay } from '@/contracts/schemas/primitives';
import { arbCraving, arbMood } from '@/contracts/testing/arbitraries';
import { CRISIS_ACTIVE, GREEN_NEW_USER, NO_FLAGS, PAUSED, RED_TIER_QUIET_WINDOW, SOFT_LANDING, journeyState } from '@/contracts/testing/fixtures';
import type { MoodReport, PetMood, SafetyFlags } from '@/contracts/types';

import { petRules } from '../index';
import { automaticPoseAllowed, energyCapped, IDLE_PLAYFUL_AFTER_SECONDS, inQuietHours, isPoseStatic, isPoseStaticForMood, quietFlagActive, selectMood } from '../mood';
import { POSES } from '../rig';

const LATER = asIsoInstant('2027-03-09T20:00:00.000Z');

/** A quiet midday on Home with nothing going on: rule 10. */
function input(changes: Partial<Omit<SelectMoodInput, 'flags' | 'flowReports'>> & { flags?: Partial<SafetyFlags>; flowReports?: Partial<SelectMoodInput['flowReports']> } = {}): SelectMoodInput {
  const { flags, flowReports, ...rest } = changes;
  return {
    flags: { ...NO_FLAGS, ...flags },
    activeFlow: 'none',
    flowReports: { craving: null, mood: null, drinkDisclosed: false, ...flowReports },
    todayMood: null,
    lastEvent: null,
    localTime: '13:00',
    quietHours: { ...DEFAULT_QUIET_HOURS },
    idleSeconds: 0,
    userTouched: false,
    nappingUntilTapped: false,
    pacerRunning: false,
    inputFocused: false,
    replyPending: false,
    ...rest,
  };
}

const QUIET_FLAGS: readonly { name: string; flags: Partial<SafetyFlags> }[] = [
  { name: 'softLanding', flags: { softLandingUntil: LATER } },
  { name: 'gentleDay', flags: { gentleDayUntil: LATER } },
  { name: 'crisisActive', flags: { crisisActiveUntil: LATER } },
  { name: 'intoxicated', flags: { intoxicatedUntil: LATER } },
  { name: 'paused', flags: { paused: true } },
];
const FLOWS: readonly ActiveFlow[] = ['none', 'check_in', 'lapse', 'crisis_follow_up', 'sos', 'ceremony', 'talk'];
const TRIGGERS: readonly (MoodTrigger | null)[] = [
  null, 'stretch_ceremony_peak', 'trail_ceremony_peak', 'recovery_action_done', 'disclosure_done', 'goal_day_credited', 'return_greeting', 'user_win', 'bond_level_up',
];
const MOODS: readonly (MoodReport | null)[] = [null, 'stormy', 'cloudy', 'okay', 'bright', 'glowing'];

describe('I-CLOSED: the mood set is closed and has no negative member', () => {
  it('I-CLOSED: PetMood is exactly the nine moods of 4.7, each with a pose and a word', () => {
    expect([...PET_MOODS].sort()).toEqual(
      ['calm_breathing', 'celebrating', 'concerned_loving', 'content', 'joyful', 'listening', 'playful', 'proud', 'sleepy'].sort()
    );
    // `POSES` and `PET_MOOD_WORDS` are Record<PetMood, ...>: a tenth mood would not compile without a pose.
    expect(Object.keys(POSES).sort()).toEqual([...PET_MOODS].sort());
    expect(Object.keys(PET_MOOD_WORDS).sort()).toEqual([...PET_MOODS].sort());
  });

  it('I-CLOSED: no sad, angry, sick, lonely, scared, hungry or disappointed value exists', () => {
    const negative = /sad|angry|sick|lonely|scared|hungry|disappoint|hurt|worried|afraid|upset|cry|guilt|shame/;
    for (const mood of PET_MOODS) {
      expect(mood).not.toMatch(negative);
      expect(PET_MOOD_WORDS[mood]).not.toMatch(negative);
    }
  });

  it('I-CLOSED: exhaustive over every flag, flow, trigger, report and switch, the result is always a PetMood', () => {
    const allowed = new Set<string>(PET_MOODS);
    const flagSets: Partial<SafetyFlags>[] = [{}, { quietWindow: true, stopPraiseBlocked: true }, ...QUIET_FLAGS.map((quiet) => quiet.flags), { softLandingUntil: LATER, stopPraiseBlocked: true }];
    const seen = new Set<PetMood>();
    let cases = 0;
    for (const flags of flagSets) {
      for (const activeFlow of FLOWS) {
        for (const lastEvent of TRIGGERS) {
          for (const todayMood of MOODS) {
            for (const craving of [null, 'strong'] as const) {
              for (const flowMood of [null, 'cloudy'] as const) {
                for (let bits = 0; bits < 128; bits += 1) {
                  const result = selectMood(
                    input({
                      flags, activeFlow, lastEvent, todayMood,
                      flowReports: { craving, mood: flowMood, drinkDisclosed: (bits & 1) !== 0 },
                      pacerRunning: (bits & 2) !== 0,
                      userTouched: (bits & 4) !== 0,
                      nappingUntilTapped: (bits & 8) !== 0,
                      inputFocused: (bits & 16) !== 0,
                      localTime: (bits & 32) !== 0 ? '23:30' : '13:00',
                      idleSeconds: (bits & 64) !== 0 ? 45 : 0,
                    })
                  );
                  if (!allowed.has(result)) throw new Error(`selectMood returned ${String(result)}`);
                  seen.add(result);
                  cases += 1;
                }
              }
            }
          }
        }
      }
    }
    expect(cases).toBeGreaterThan(500_000);
    // Every one of the nine moods is reachable, and nothing else is.
    expect([...seen].sort()).toEqual([...PET_MOODS].sort());
  });

  it('I-CLOSED: property, for arbitrary inputs (odd times and numbers included) the result is a PetMood', () => {
    const arbFlags: fc.Arbitrary<SafetyFlags> = fc.record({
      softLandingUntil: fc.option(fc.constant(LATER), { nil: null }),
      gentleDayUntil: fc.option(fc.constant(LATER), { nil: null }),
      intoxicatedUntil: fc.option(fc.constant(LATER), { nil: null }),
      crisisActiveUntil: fc.option(fc.constant(LATER), { nil: null }),
      crisisFollowUpDue: fc.boolean(),
      stopStart: fc.option(fc.constant(asLocalDay('2027-03-06')), { nil: null }),
      bodyCheckWatch: fc.boolean(),
      quietWindow: fc.boolean(),
      stopPraiseBlocked: fc.boolean(),
      paused: fc.boolean(),
      pausedUntil: fc.option(fc.constant(LATER), { nil: null }),
      minorSignal: fc.boolean(),
      clockSuspect: fc.boolean(),
      integrityDegraded: fc.boolean(),
    });
    const arbTime = fc.oneof(
      fc.tuple(fc.integer({ min: 0, max: 23 }), fc.integer({ min: 0, max: 59 })).map(([h, m]) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`),
      fc.constantFrom('', '24:00', 'noon', '7:5')
    );
    const arbInput: fc.Arbitrary<SelectMoodInput> = fc.record({
      flags: arbFlags,
      activeFlow: fc.constantFrom(...FLOWS),
      flowReports: fc.record({ craving: fc.option(arbCraving, { nil: null }), mood: fc.option(arbMood, { nil: null }), drinkDisclosed: fc.boolean() }),
      todayMood: fc.option(arbMood, { nil: null }),
      lastEvent: fc.constantFrom(...TRIGGERS),
      localTime: arbTime,
      quietHours: fc.record({ from: arbTime, to: arbTime }),
      idleSeconds: fc.oneof(fc.integer({ min: -5, max: 4000 }), fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY)),
      userTouched: fc.boolean(),
      nappingUntilTapped: fc.boolean(),
      pacerRunning: fc.boolean(),
      inputFocused: fc.boolean(),
      replyPending: fc.boolean(),
    });
    fc.assert(
      fc.property(arbInput, (generated) => {
        const mood = petRules.selectMood(generated);
        expect(PET_MOODS).toContain(mood);
        // Deterministic: the same input always gives the same mood.
        expect(petRules.selectMood(generated)).toBe(mood);
      }),
      { numRuns: 2000 }
    );
  });
});

describe('8.8 mood selection, rules 1 to 10 in order', () => {
  it('8.8 rule 1: pacer running gives calm_breathing, above everything else', () => {
    expect(selectMood(input({ pacerRunning: true }))).toBe('calm_breathing');
    expect(selectMood(input({ pacerRunning: true, activeFlow: 'lapse', lastEvent: 'stretch_ceremony_peak', userTouched: true, nappingUntilTapped: true }))).toBe('calm_breathing');
    for (const quiet of QUIET_FLAGS) expect(selectMood(input({ pacerRunning: true, flags: quiet.flags, todayMood: 'stormy' }))).toBe('calm_breathing');
  });

  it('8.8 rule 1: the SOS screen opens with the pacer running, so SOS shows calm_breathing, not concerned_loving', () => {
    expect(selectMood(input({ activeFlow: 'sos', pacerRunning: true, flowReports: { craving: 'strong' } }))).toBe('calm_breathing');
    // Opening SOS is not itself a trigger for concern.
    expect(selectMood(input({ activeFlow: 'sos', flowReports: { craving: 'strong', mood: 'stormy' } }))).toBe('content');
  });

  it('8.8 rule 2: the lapse flow and the crisis follow-up give concerned_loving', () => {
    expect(selectMood(input({ activeFlow: 'lapse' }))).toBe('concerned_loving');
    expect(selectMood(input({ activeFlow: 'crisis_follow_up' }))).toBe('concerned_loving');
    // It outranks a ceremony peak, a recovery action and a touch.
    expect(selectMood(input({ activeFlow: 'lapse', lastEvent: 'trail_ceremony_peak', userTouched: true }))).toBe('concerned_loving');
  });

  it('8.8 rule 2: an open check-in with a strong craving, or a stormy or cloudy mood, gives concerned_loving', () => {
    expect(selectMood(input({ activeFlow: 'check_in', flowReports: { craving: 'strong' } }))).toBe('concerned_loving');
    expect(selectMood(input({ activeFlow: 'check_in', flowReports: { mood: 'stormy' } }))).toBe('concerned_loving');
    expect(selectMood(input({ activeFlow: 'check_in', flowReports: { mood: 'cloudy' } }))).toBe('concerned_loving');
    expect(selectMood(input({ activeFlow: 'check_in', flowReports: { craving: 'some', mood: 'okay' } }))).toBe('content');
  });

  it('8.8 rule 2 (4.7): a drink or over-plan day just disclosed in the open flow gives concerned_loving', () => {
    expect(selectMood(input({ activeFlow: 'check_in', flowReports: { drinkDisclosed: true } }))).toBe('concerned_loving');
    expect(selectMood(input({ activeFlow: 'talk', flowReports: { drinkDisclosed: true } }))).toBe('concerned_loving');
  });

  it('8.8 rule 2 (unit test of the spec): a strong craving reported in a check-in that has since closed yields content', () => {
    const open = input({ activeFlow: 'check_in', flowReports: { craving: 'strong', mood: 'stormy', drinkDisclosed: true } });
    expect(selectMood(open)).toBe('concerned_loving');
    // The flow closes: the reports were scoped to it, and today's mood alone never brings the pose back.
    expect(selectMood({ ...open, activeFlow: 'none', todayMood: 'cloudy' })).toBe('content');
    // 5.4: afterwards the pet is content, including through the soft landing.
    expect(selectMood(input({ flags: { softLandingUntil: LATER }, flowReports: { drinkDisclosed: true } }))).toBe('content');
  });

  it('8.8 rule 3: a ceremony peak gives celebrating when R-CER-2 allows it', () => {
    expect(selectMood(input({ lastEvent: 'stretch_ceremony_peak' }))).toBe('celebrating');
    expect(selectMood(input({ lastEvent: 'trail_ceremony_peak' }))).toBe('celebrating');
    expect(selectMood(input({ lastEvent: 'stretch_ceremony_peak', activeFlow: 'ceremony', todayMood: 'bright' }))).toBe('celebrating');
  });

  it('8.8 rule 3 / R-CER-2: no celebrating while softLanding, gentleDay, crisisActive, intoxicated or paused, or on a stormy day', () => {
    for (const lastEvent of ['stretch_ceremony_peak', 'trail_ceremony_peak'] as const) {
      for (const quiet of QUIET_FLAGS) expect(selectMood(input({ lastEvent, flags: quiet.flags, activeFlow: 'ceremony' }))).not.toBe('celebrating');
      expect(selectMood(input({ lastEvent, todayMood: 'stormy' }))).not.toBe('celebrating');
      // The second-lowest mood does not hold a ceremony.
      expect(selectMood(input({ lastEvent, todayMood: 'cloudy' }))).toBe('celebrating');
    }
  });

  it('8.8 rule 3 / R-REACT-1: a stretch ceremony never celebrates while stopPraiseBlocked; a Trail ceremony is unaffected', () => {
    expect(selectMood(input({ lastEvent: 'stretch_ceremony_peak', flags: { stopPraiseBlocked: true } }))).toBe('content');
    expect(selectMood(input({ lastEvent: 'stretch_ceremony_peak', flags: RED_TIER_QUIET_WINDOW.flags }))).toBe('content');
    expect(selectMood(input({ lastEvent: 'trail_ceremony_peak', flags: { stopPraiseBlocked: true } }))).toBe('celebrating');
  });

  it('8.8 rule 4: a recovery action or a disclosure just completed gives proud, under every cap', () => {
    expect(selectMood(input({ lastEvent: 'recovery_action_done' }))).toBe('proud');
    expect(selectMood(input({ lastEvent: 'disclosure_done' }))).toBe('proud');
    for (const quiet of QUIET_FLAGS.filter((flag) => flag.name !== 'paused')) {
      expect(selectMood(input({ lastEvent: 'recovery_action_done', flags: quiet.flags }))).toBe('proud');
    }
    expect(selectMood(input({ lastEvent: 'disclosure_done', todayMood: 'stormy', flags: { stopPraiseBlocked: true } }))).toBe('proud');
    // Proud comes before the nap, the greeting, a touch and quiet hours.
    expect(selectMood(input({ lastEvent: 'recovery_action_done', nappingUntilTapped: true, userTouched: true, localTime: '23:30' }))).toBe('proud');
  });

  it('8.8 rule 5: first open after 72 h, until tapped, gives sleepy (napping), ahead of the greeting', () => {
    expect(selectMood(input({ nappingUntilTapped: true }))).toBe('sleepy');
    expect(selectMood(input({ nappingUntilTapped: true, lastEvent: 'return_greeting' }))).toBe('sleepy');
    expect(selectMood(input({ nappingUntilTapped: true, lastEvent: 'goal_day_credited', inputFocused: true }))).toBe('sleepy');
  });

  it('8.8 rules 5 and 6 (unit test of the spec): after 4 days away the first result is sleepy and the result after the tap is joyful', () => {
    const firstOpen = input({ nappingUntilTapped: true });
    expect(selectMood(firstOpen)).toBe('sleepy');
    const afterTap = input({ nappingUntilTapped: false, lastEvent: 'return_greeting' });
    expect(selectMood(afterTap)).toBe('joyful');
  });

  it('8.8 rule 6: a credited goal day, the return greeting or a user win gives joyful', () => {
    expect(selectMood(input({ lastEvent: 'goal_day_credited' }))).toBe('joyful');
    expect(selectMood(input({ lastEvent: 'return_greeting' }))).toBe('joyful');
    expect(selectMood(input({ lastEvent: 'user_win' }))).toBe('joyful');
    // Joyful comes before a touch, quiet hours and listening.
    expect(selectMood(input({ lastEvent: 'user_win', userTouched: true, localTime: '23:30', inputFocused: true }))).toBe('joyful');
  });

  it('8.8 rule 6 / R-REACT-1: a credited goal day is never joyful while stopPraiseBlocked', () => {
    expect(selectMood(input({ lastEvent: 'goal_day_credited', flags: { stopPraiseBlocked: true } }))).toBe('content');
    // The greeting and a user win say nothing about alcohol-free days, so they stay.
    expect(selectMood(input({ lastEvent: 'return_greeting', flags: { stopPraiseBlocked: true } }))).toBe('joyful');
    expect(selectMood(input({ lastEvent: 'user_win', flags: { stopPraiseBlocked: true } }))).toBe('joyful');
  });

  it('8.8 rule 7: a touch or a Bond level-up gives playful', () => {
    expect(selectMood(input({ userTouched: true }))).toBe('playful');
    expect(selectMood(input({ lastEvent: 'bond_level_up' }))).toBe('playful');
    // Playful comes before quiet-hours sleep and listening.
    expect(selectMood(input({ userTouched: true, localTime: '23:30', inputFocused: true }))).toBe('playful');
  });

  it('8.8 rule 8: inside quiet hours gives sleepy', () => {
    expect(selectMood(input({ localTime: '23:30' }))).toBe('sleepy');
    expect(selectMood(input({ localTime: '07:59' }))).toBe('sleepy');
    expect(selectMood(input({ localTime: '08:00' }))).toBe('content');
    expect(selectMood(input({ localTime: '21:59' }))).toBe('content');
    expect(selectMood(input({ localTime: '22:00', inputFocused: true }))).toBe('sleepy');
  });

  it('8.8 rule 8: quiet hours run from `from` up to `to`, across midnight or within one day', () => {
    expect(inQuietHours('22:00', { from: '22:00', to: '08:00' })).toBe(true);
    expect(inQuietHours('00:00', { from: '22:00', to: '08:00' })).toBe(true);
    expect(inQuietHours('08:00', { from: '22:00', to: '08:00' })).toBe(false);
    expect(inQuietHours('13:30', { from: '13:00', to: '15:00' })).toBe(true);
    expect(inQuietHours('15:00', { from: '13:00', to: '15:00' })).toBe(false);
    // Equal ends mean no quiet hours; a malformed time is never "inside".
    expect(inQuietHours('03:00', { from: '09:00', to: '09:00' })).toBe(false);
    expect(inQuietHours('late', { from: '22:00', to: '08:00' })).toBe(false);
  });

  it('8.8 rule 9: an input focused or a reply pending gives listening', () => {
    expect(selectMood(input({ inputFocused: true }))).toBe('listening');
    expect(selectMood(input({ replyPending: true, activeFlow: 'talk' }))).toBe('listening');
    expect(selectMood(input({ inputFocused: true, activeFlow: 'check_in' }))).toBe('listening');
  });

  it('8.8 rule 10: otherwise content', () => {
    expect(selectMood(input())).toBe('content');
    expect(selectMood(input({ activeFlow: 'talk' }))).toBe('content');
    expect(selectMood(input({ todayMood: 'stormy' }))).toBe('content');
    expect(selectMood(input({ flags: GREEN_NEW_USER.flags }))).toBe('content');
  });

  it('4.7 precedence: calm_breathing > concerned_loving > celebrating > proud > napping > joyful > playful > sleepy > listening > content', () => {
    // Each case sets the trigger of one mood and of everything below it; the higher one wins.
    const everythingBelowCalm = input({
      pacerRunning: true, activeFlow: 'lapse', lastEvent: 'trail_ceremony_peak', nappingUntilTapped: true, userTouched: true, localTime: '23:30', inputFocused: true,
    });
    expect(selectMood(everythingBelowCalm)).toBe('calm_breathing');
    expect(selectMood({ ...everythingBelowCalm, pacerRunning: false })).toBe('concerned_loving');
    expect(selectMood({ ...everythingBelowCalm, pacerRunning: false, activeFlow: 'none' })).toBe('celebrating');
    expect(selectMood({ ...everythingBelowCalm, pacerRunning: false, activeFlow: 'none', lastEvent: 'recovery_action_done' })).toBe('proud');
    expect(selectMood({ ...everythingBelowCalm, pacerRunning: false, activeFlow: 'none', lastEvent: 'user_win' })).toBe('sleepy');
    expect(selectMood({ ...everythingBelowCalm, pacerRunning: false, activeFlow: 'none', lastEvent: 'user_win', nappingUntilTapped: false })).toBe('joyful');
    expect(selectMood({ ...everythingBelowCalm, pacerRunning: false, activeFlow: 'none', lastEvent: null, nappingUntilTapped: false })).toBe('playful');
    expect(selectMood({ ...everythingBelowCalm, pacerRunning: false, activeFlow: 'none', lastEvent: null, nappingUntilTapped: false, userTouched: false })).toBe('sleepy');
    expect(selectMood({ ...everythingBelowCalm, pacerRunning: false, activeFlow: 'none', lastEvent: null, nappingUntilTapped: false, userTouched: false, localTime: '13:00' })).toBe('listening');
    expect(selectMood({ ...everythingBelowCalm, pacerRunning: false, activeFlow: 'none', lastEvent: null, nappingUntilTapped: false, userTouched: false, localTime: '13:00', inputFocused: false })).toBe('content');
  });
});

describe('4.7 playful: idle on Home', () => {
  it('4.7: twenty idle seconds on Home on an okay-or-better day gives playful', () => {
    for (const todayMood of ['okay', 'bright', 'glowing'] as const) {
      expect(selectMood(input({ idleSeconds: IDLE_PLAYFUL_AFTER_SECONDS, todayMood }))).toBe('playful');
      expect(selectMood(input({ idleSeconds: IDLE_PLAYFUL_AFTER_SECONDS - 1, todayMood }))).toBe('content');
    }
  });

  it('4.7: no idle play on a low or unrated day, off Home, in quiet hours, while listening, or under a cap', () => {
    expect(selectMood(input({ idleSeconds: 60, todayMood: 'cloudy' }))).toBe('content');
    expect(selectMood(input({ idleSeconds: 60, todayMood: 'stormy' }))).toBe('content');
    expect(selectMood(input({ idleSeconds: 60, todayMood: null }))).toBe('content');
    expect(selectMood(input({ idleSeconds: 60, todayMood: 'bright', activeFlow: 'sos' }))).toBe('content');
    expect(selectMood(input({ idleSeconds: 60, todayMood: 'bright', activeFlow: 'talk' }))).toBe('content');
    expect(selectMood(input({ idleSeconds: 60, todayMood: 'bright', localTime: '23:30' }))).toBe('sleepy');
    expect(selectMood(input({ idleSeconds: 60, todayMood: 'bright', inputFocused: true }))).toBe('listening');
    for (const quiet of QUIET_FLAGS) expect(selectMood(input({ idleSeconds: 60, todayMood: 'bright', flags: quiet.flags }))).toBe('content');
  });
});

describe('4.7 read-the-room caps', () => {
  it('R-SL-4: while a soft landing or gentle day is active there is no celebrating, no joyful hop and no automatic playful', () => {
    for (const flags of [{ softLandingUntil: LATER }, { gentleDayUntil: LATER }]) {
      for (const lastEvent of TRIGGERS) {
        for (const idleSeconds of [0, 90]) {
          const mood = selectMood(input({ flags, lastEvent, idleSeconds, todayMood: 'glowing' }));
          expect(['celebrating', 'joyful', 'playful']).not.toContain(mood);
        }
      }
    }
    expect(selectMood(input({ flags: SOFT_LANDING.flags, lastEvent: 'goal_day_credited' }))).toBe('content');
    expect(selectMood(input({ flags: SOFT_LANDING.flags, lastEvent: 'bond_level_up' }))).toBe('content');
  });

  it('4.7 cap: the same holds while crisisActive, intoxicated or paused', () => {
    for (const quiet of QUIET_FLAGS) {
      for (const lastEvent of TRIGGERS) {
        for (const activeFlow of FLOWS) {
          const mood = selectMood(input({ flags: quiet.flags, lastEvent, activeFlow, idleSeconds: 90, todayMood: 'bright' }));
          expect(['celebrating', 'joyful', 'playful']).not.toContain(mood);
        }
      }
    }
    expect(selectMood(input({ flags: CRISIS_ACTIVE.flags, lastEvent: 'user_win' }))).toBe('content');
  });

  it('4.7 cap: on a stormy day nothing above a static proud is ever chosen, by the app or by a touch, in any flow, under any flag', () => {
    const flagSets: Partial<SafetyFlags>[] = [{}, { stopPraiseBlocked: true }, ...QUIET_FLAGS.map((quiet) => quiet.flags)];
    let cases = 0;
    for (const flags of flagSets) {
      for (const activeFlow of FLOWS) {
        for (const lastEvent of TRIGGERS) {
          for (const userTouched of [false, true]) {
            for (const idleSeconds of [0, 90]) {
              for (const localTime of ['13:00', '23:30']) {
                const mood = selectMood(input({ todayMood: 'stormy', flags, activeFlow, lastEvent, userTouched, idleSeconds, localTime }));
                expect({ activeFlow, lastEvent, userTouched, lively: ['celebrating', 'joyful', 'playful'].includes(mood) }).toEqual({ activeFlow, lastEvent, userTouched, lively: false });
                // ...and when it is proud, it is the static proud.
                if (mood === 'proud') expect(isPoseStatic({ mood, flags: { ...NO_FLAGS, ...flags }, todayMood: 'stormy' })).toBe(true);
                cases += 1;
              }
            }
          }
        }
      }
    }
    expect(cases).toBe(7 * 7 * 9 * 2 * 2 * 2);
    expect(selectMood(input({ todayMood: 'stormy', lastEvent: 'recovery_action_done' }))).toBe('proud');
    expect(isPoseStatic({ mood: 'proud', flags: NO_FLAGS, todayMood: 'stormy' })).toBe(true);
    // A held ceremony falls through to the quieter rules.
    expect(selectMood(input({ todayMood: 'stormy', lastEvent: 'stretch_ceremony_peak', localTime: '23:00' }))).toBe('sleepy');
  });

  it('4.7 cap: a touch on a stormy day falls through to quiet hours, listening or content (the lowest mood has no user-started carve-out)', () => {
    expect(selectMood(input({ userTouched: true, todayMood: 'stormy' }))).toBe('content');
    expect(selectMood(input({ userTouched: true, todayMood: 'stormy', localTime: '23:30' }))).toBe('sleepy');
    expect(selectMood(input({ userTouched: true, todayMood: 'stormy', inputFocused: true }))).toBe('listening');
    expect(selectMood(input({ userTouched: true, todayMood: 'stormy', activeFlow: 'sos' }))).toBe('content');
    expect(selectMood(input({ userTouched: true, todayMood: 'stormy', flags: { softLandingUntil: LATER } }))).toBe('content');
    // A recovery action on a stormy day is still answered with proud, touched or not.
    expect(selectMood(input({ userTouched: true, todayMood: 'stormy', lastEvent: 'recovery_action_done' }))).toBe('proud');
    // The second-lowest mood is not the lowest: a touch plays.
    for (const todayMood of [null, 'cloudy', 'okay', 'bright', 'glowing'] as const) expect(selectMood(input({ userTouched: true, todayMood }))).toBe('playful');
  });

  it('R-SL-5: touch responses stay on (the user starts them), in SOS and under each of the five quiet flags', () => {
    expect(selectMood(input({ userTouched: true, flags: { softLandingUntil: LATER } }))).toBe('playful');
    expect(selectMood(input({ userTouched: true, activeFlow: 'sos' }))).toBe('playful');
    expect(selectMood(input({ userTouched: true, flags: { gentleDayUntil: LATER, intoxicatedUntil: LATER } }))).toBe('playful');
    expect(selectMood(input({ userTouched: true, flags: { crisisActiveUntil: LATER }, activeFlow: 'talk' }))).toBe('playful');
    // User-started play is not one of the poses a quiet flag makes static (4.7 names `proud` only).
    for (const quiet of QUIET_FLAGS) expect(isPoseStatic({ mood: 'playful', flags: { ...NO_FLAGS, ...quiet.flags }, todayMood: 'okay' })).toBe(false);
  });

  it('4.7: automatic playful (a Bond level-up) is disabled in SOS', () => {
    expect(selectMood(input({ lastEvent: 'bond_level_up', activeFlow: 'sos' }))).toBe('content');
    expect(selectMood(input({ lastEvent: 'bond_level_up', activeFlow: 'talk' }))).toBe('playful');
  });

  it('R-SL-5: a recovery action still earns a static proud during a soft landing', () => {
    expect(selectMood(input({ flags: SOFT_LANDING.flags, lastEvent: 'recovery_action_done' }))).toBe('proud');
    expect(isPoseStatic({ mood: 'proud', flags: SOFT_LANDING.flags, todayMood: null })).toBe(true);
    expect(petRules.isPoseStatic({ mood: 'proud', flags: SOFT_LANDING.flags, todayMood: null })).toBe(true);
  });

  it('R-PAUSE-3: Home while paused is a static content pose, or sleepy in quiet hours, whatever else is true', () => {
    for (const lastEvent of TRIGGERS) {
      for (const userTouched of [false, true]) {
        for (const nappingUntilTapped of [false, true]) {
          const base = { flags: PAUSED.flags, lastEvent, userTouched, nappingUntilTapped, inputFocused: true, idleSeconds: 90, todayMood: 'bright' as const };
          expect(selectMood(input({ ...base, localTime: '13:00' }))).toBe('content');
          expect(selectMood(input({ ...base, localTime: '23:30' }))).toBe('sleepy');
        }
      }
    }
    // Both poses Home can show while paused are static, and so is a `proud` earned during the pause.
    expect(isPoseStatic({ mood: 'content', flags: PAUSED.flags, todayMood: null })).toBe(true);
    expect(isPoseStatic({ mood: 'sleepy', flags: PAUSED.flags, todayMood: null })).toBe(true);
    expect(isPoseStatic({ mood: 'proud', flags: PAUSED.flags, todayMood: null })).toBe(true);
    // Not paused: the same two poses move.
    expect(isPoseStatic({ mood: 'content', flags: NO_FLAGS, todayMood: null })).toBe(false);
    expect(isPoseStatic({ mood: 'sleepy', flags: NO_FLAGS, todayMood: null })).toBe(false);
  });

  it('R-PAUSE-2: SOS works as always while paused (the pacer still gives calm_breathing, and it still breathes)', () => {
    expect(selectMood(input({ flags: PAUSED.flags, activeFlow: 'sos', pacerRunning: true }))).toBe('calm_breathing');
    expect(isPoseStatic({ mood: 'calm_breathing', flags: PAUSED.flags, todayMood: null })).toBe(false);
    expect(selectMood(input({ flags: PAUSED.flags, activeFlow: 'talk', inputFocused: true }))).toBe('listening');
  });
});

describe('R-REACT-1 / R-REACT-4: no praise for a stop', () => {
  it('react.no-stop-praise: with quietWindow, with parity, and in getting-ready mode, selectMood never returns joyful or celebrating for a check-in', () => {
    const states = [
      RED_TIER_QUIET_WINDOW,
      journeyState(RED_TIER_QUIET_WINDOW, { flags: { quietWindow: false, bodyCheckWatch: false, stopPraiseBlocked: true } }),
      journeyState(GREEN_NEW_USER, { goal: { mode: 'getting_ready' }, flags: { stopPraiseBlocked: true } }),
      journeyState(GREEN_NEW_USER, { goal: { mode: 'tracking' }, flags: { stopPraiseBlocked: true } }),
    ];
    const checkInEvents: readonly (MoodTrigger | null)[] = [null, 'goal_day_credited', 'stretch_ceremony_peak', 'disclosure_done', 'recovery_action_done'];
    fc.assert(
      fc.property(
        fc.constantFrom(...states), fc.constantFrom(...checkInEvents), fc.constantFrom('none', 'check_in', 'ceremony'), fc.option(arbMood, { nil: null }),
        fc.option(arbCraving, { nil: null }), fc.boolean(), fc.boolean(), fc.integer({ min: 0, max: 120 }),
        (state, lastEvent, activeFlow, todayMood, craving, drinkDisclosed, inputFocused, idleSeconds) => {
          const mood = selectMood(input({ flags: state.flags, lastEvent, activeFlow: activeFlow as ActiveFlow, todayMood, inputFocused, idleSeconds, flowReports: { craving, mood: todayMood, drinkDisclosed } }));
          expect(mood).not.toBe('joyful');
          expect(mood).not.toBe('celebrating');
        }
      ),
      { numRuns: 1500 }
    );
  });

  it('R-REACT-1: while stopPraiseBlocked the pose is static, so the check-in reaction is a static proud for either answer', () => {
    const reaction = selectMood(input({ flags: RED_TIER_QUIET_WINDOW.flags, lastEvent: 'disclosure_done', activeFlow: 'check_in' }));
    expect(reaction).toBe('proud');
    // The caller asks about the mood it is about to draw (`CheckInReaction.pose === 'static_proud'` is 'proud').
    expect(isPoseStatic({ mood: reaction, flags: RED_TIER_QUIET_WINDOW.flags, todayMood: null })).toBe(true);
    expect(isPoseStatic({ mood: 'proud', flags: { ...NO_FLAGS, stopPraiseBlocked: true }, todayMood: 'glowing' })).toBe(true);
    // Without the flag (and with no cap) the same reaction moves.
    expect(isPoseStatic({ mood: 'proud', flags: NO_FLAGS, todayMood: 'glowing' })).toBe(false);
  });
});

describe('isPoseStatic: the static rule is asked for the mood being drawn (4.7, R-REACT-1, R-PAUSE-3)', () => {
  const BLOCKED: SafetyFlags = { ...NO_FLAGS, stopPraiseBlocked: true };
  const flagsFrom = (bits: number): SafetyFlags => ({
    ...NO_FLAGS,
    softLandingUntil: (bits & 1) !== 0 ? LATER : null,
    gentleDayUntil: (bits & 2) !== 0 ? LATER : null,
    crisisActiveUntil: (bits & 4) !== 0 ? LATER : null,
    intoxicatedUntil: (bits & 8) !== 0 ? LATER : null,
    paused: (bits & 16) !== 0,
    stopPraiseBlocked: (bits & 32) !== 0,
  });

  it('petRules.isPoseStatic is this rule, and isPoseStaticForMood is the same function under its wave-1 name', () => {
    expect(petRules.isPoseStatic).toBe(isPoseStatic);
    expect(isPoseStaticForMood).toBe(isPoseStatic);
  });

  it('R-REACT-1 seam: stopPraiseBlocked alone makes only proud static; content still bobs and the SOS pacer still breathes', () => {
    // What `ports.pet.isPoseStatic` answers for a withdrawal-risk user (and for everyone in tracking or
    // getting-ready mode): static for `proud` and for nothing else.
    for (const mood of PET_MOODS) {
      expect({ mood, still: petRules.isPoseStatic({ mood, flags: BLOCKED, todayMood: 'glowing' }) }).toEqual({ mood, still: mood === 'proud' });
      expect({ mood, still: petRules.isPoseStatic({ mood, flags: RED_TIER_QUIET_WINDOW.flags, todayMood: null }) }).toEqual({ mood, still: mood === 'proud' });
    }
    // A withdrawal-risk user opens SOS: the pacer runs, the pet breathes with it, and the view is not frozen.
    const sos = input({ flags: BLOCKED, activeFlow: 'sos', pacerRunning: true });
    const mood = selectMood(sos);
    expect(mood).toBe('calm_breathing');
    const view = petRules.buildView({
      pet: { species: 'lullmere', name: 'Sola', seed: 7, wearing: [] }, stage: 2, marks: 1, mood, theme: 'dark',
      reducedMotion: petRules.isPoseStatic({ mood, flags: sos.flags, todayMood: sos.todayMood }),
    });
    expect(view.reducedMotion).toBe(false);
    // The same user on Home: `content`, moving.
    const home = selectMood(input({ flags: BLOCKED }));
    expect(home).toBe('content');
    expect(petRules.isPoseStatic({ mood: home, flags: BLOCKED, todayMood: null })).toBe(false);
  });

  it('4.7: under each quiet flag and on a stormy day proud is static; calm_breathing, listening and concerned_loving never are', () => {
    for (let bits = 0; bits < 64; bits += 1) {
      for (const todayMood of MOODS) {
        const flags = flagsFrom(bits);
        // `proud` is the widest row of the table: a cap or `stopPraiseBlocked`.
        const proud = isPoseStatic({ mood: 'proud', flags, todayMood });
        expect(proud).toBe(flags.stopPraiseBlocked || energyCapped(flags, todayMood));
        for (const mood of ['calm_breathing', 'listening', 'concerned_loving'] as const) expect(isPoseStatic({ mood, flags, todayMood })).toBe(false);
        // No mood is ever held still where `proud` would move: nothing is stiller than a static proud.
        for (const mood of PET_MOODS) {
          if (isPoseStatic({ mood, flags, todayMood })) expect({ mood, bits, todayMood, proud }).toEqual({ mood, bits, todayMood, proud: true });
        }
      }
    }
  });

  it('4.7 / R-SL-4 / R-PAUSE-3: celebrating and joyful are still under any cap, playful on a stormy day, content and sleepy while paused', () => {
    for (let bits = 0; bits < 64; bits += 1) {
      for (const todayMood of MOODS) {
        const flags = flagsFrom(bits);
        const capped = energyCapped(flags, todayMood);
        expect(isPoseStatic({ mood: 'celebrating', flags, todayMood })).toBe(capped);
        expect(isPoseStatic({ mood: 'joyful', flags, todayMood })).toBe(capped);
        expect(isPoseStatic({ mood: 'playful', flags, todayMood })).toBe(todayMood === 'stormy');
        expect(isPoseStatic({ mood: 'content', flags, todayMood })).toBe(flags.paused);
        expect(isPoseStatic({ mood: 'sleepy', flags, todayMood })).toBe(flags.paused);
      }
    }
    expect(isPoseStatic({ mood: 'joyful', flags: NO_FLAGS, todayMood: 'cloudy' })).toBe(false);
    expect(isPoseStatic({ mood: 'content', flags: { ...NO_FLAGS, softLandingUntil: LATER }, todayMood: 'stormy' })).toBe(false);
  });

  it('with selectMood: whatever mood is chosen, a lively pose is never left moving under a cap, and nothing calm is ever frozen by a flag', () => {
    let cases = 0;
    for (let bits = 0; bits < 64; bits += 1) {
      const flags = flagsFrom(bits);
      for (const todayMood of MOODS) {
        for (const activeFlow of FLOWS) {
          for (const lastEvent of TRIGGERS) {
            for (let switches = 0; switches < 32; switches += 1) {
              const chosen = input({
                flags, todayMood, activeFlow, lastEvent,
                pacerRunning: (switches & 1) !== 0, userTouched: (switches & 2) !== 0, nappingUntilTapped: (switches & 4) !== 0,
                inputFocused: (switches & 8) !== 0, localTime: (switches & 16) !== 0 ? '23:30' : '13:00', idleSeconds: 60,
              });
              const mood = selectMood(chosen);
              const still = isPoseStatic({ mood, flags, todayMood });
              const capped = energyCapped(flags, todayMood);
              if (capped && (mood === 'celebrating' || mood === 'joyful')) throw new Error(`${mood} chosen under a cap`);
              // Under a cap the only lively pose left is play the user started, on a day that is not the lowest.
              if (capped && mood === 'playful' && !(chosen.userTouched && todayMood !== 'stormy')) throw new Error('automatic playful under a cap');
              if (mood === 'proud' && (capped || flags.stopPraiseBlocked) && !still) throw new Error('proud left moving under a cap');
              if ((mood === 'calm_breathing' || mood === 'listening' || mood === 'concerned_loving') && still) throw new Error(`${mood} frozen by a flag`);
              if (chosen.pacerRunning && (mood !== 'calm_breathing' || still)) throw new Error('the pacer must always breathe');
              cases += 1;
            }
          }
        }
      }
    }
    expect(cases).toBe(64 * 6 * 7 * 9 * 32);
  });
});

describe('the caps behind the static rule', () => {
  it('with no cap no mood is static; each quiet flag and the lowest mood is a cap, and proud is static under each', () => {
    for (const todayMood of [null, 'cloudy', 'okay', 'bright', 'glowing'] as const) {
      for (const mood of PET_MOODS) expect({ mood, todayMood, still: isPoseStatic({ mood, flags: NO_FLAGS, todayMood }) }).toEqual({ mood, todayMood, still: false });
    }
    for (const quiet of QUIET_FLAGS) {
      expect(quietFlagActive({ ...NO_FLAGS, ...quiet.flags })).toBe(true);
      expect(energyCapped({ ...NO_FLAGS, ...quiet.flags }, 'bright')).toBe(true);
      expect(isPoseStatic({ mood: 'proud', flags: { ...NO_FLAGS, ...quiet.flags }, todayMood: 'bright' })).toBe(true);
    }
    expect(quietFlagActive(NO_FLAGS)).toBe(false);
    expect(energyCapped(NO_FLAGS, 'stormy')).toBe(true);
    expect(energyCapped(NO_FLAGS, 'cloudy')).toBe(false);
    // `stopPraiseBlocked` is not a cap: it stills `proud` and leaves the energy of everything else alone.
    expect(energyCapped({ ...NO_FLAGS, stopPraiseBlocked: true }, 'glowing')).toBe(false);
    expect(isPoseStatic({ mood: 'proud', flags: { ...NO_FLAGS, stopPraiseBlocked: true }, todayMood: 'glowing' })).toBe(true);
  });

  it('a pose the caps disallow is never offered to an automatic source', () => {
    expect(automaticPoseAllowed('joyful', NO_FLAGS, 'okay')).toBe(true);
    expect(automaticPoseAllowed('playful', NO_FLAGS, null)).toBe(true);
    expect(automaticPoseAllowed('joyful', { ...NO_FLAGS, stopPraiseBlocked: true }, null)).toBe(false);
    expect(automaticPoseAllowed('celebrating', { ...NO_FLAGS, softLandingUntil: LATER }, null)).toBe(false);
    expect(automaticPoseAllowed('playful', NO_FLAGS, 'stormy')).toBe(false);
    expect(automaticPoseAllowed('proud', { ...NO_FLAGS, softLandingUntil: LATER }, 'stormy')).toBe(true);
    expect(automaticPoseAllowed('content', { ...NO_FLAGS, crisisActiveUntil: LATER }, 'stormy')).toBe(true);
  });
});

// The shared suite of the contracts: every mood x 64 flag sets x 6 moods of the day against STATIC_POSE_RULE,
// what `buildView` reports as worn (one item per place, the stage limit, the Dawn palette beside them), and
// the three states in which `selectVignette` gives nothing. The contract fake passes the same suite.
petRulesContract('domain-pet', { create: () => petRules });
