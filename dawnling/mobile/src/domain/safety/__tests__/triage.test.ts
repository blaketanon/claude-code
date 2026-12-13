// Triage at write time: one test (or group) per rule id of spec 10.3.
import * as fc from 'fast-check';

import type { TriageInput } from '@/contracts/ports/rules';
import { TriageOutcomeSchema, addDays } from '@/contracts/schemas';
import { arbLocalDay, arbSafetyAnswers } from '@/contracts/testing/arbitraries';
import { AMBER_UNDISCLOSED_ANSWERS, DAY0, DRAFT_TRIAGE_CONFIG, GREEN_ANSWERS, RED_ANSWERS } from '@/contracts/testing/fixtures';
import type { GoalMode, RemoteConfig, SafetyAnswers, Tier, TriageOutcome } from '@/contracts/types';

import { BUNDLED_TRIAGE_CONFIG, safetyRules } from '../index';
import { hasNonAnswer, isHeavyBudget, logRiskOf } from '../triage';
import type { LoggedDay } from '../triage';

const NOT_LATCHED = { loggedHeavyDaily: false, heavyBudget: false };
const run = (answers: SafetyAnswers, extra: Partial<TriageInput> = {}): TriageOutcome =>
  safetyRules.triage({ answers, config: DRAFT_TRIAGE_CONFIG, today: DAY0, belowPurchaseAge: false, latched: NOT_LATCHED, ...extra });
const answers = (changes: Partial<SafetyAnswers>): SafetyAnswers => ({ ...GREEN_ANSWERS, ...changes });
const remote = (heavyDailyGrams: number | null): Pick<RemoteConfig, 'heavyDailyGrams'> => ({ heavyDailyGrams });

/**
 * Answers whose S1 and S2 need NOT agree: `arbSafetyAnswers` only ever pairs 'not_asked' with S1 = None, which
 * is what the app writes; SafetyAnswersSchema accepts every pair, and triage must be careful for all of them.
 */
const arbAnyAnswers: fc.Arbitrary<SafetyAnswers> = fc
  .tuple(arbSafetyAnswers, fc.constantFrom<SafetyAnswers['daysPerWeek']>('0', '1_2', '3_4', '5_7', 'prefer_not_to_say'), fc.oneof(fc.constantFrom<'not_asked' | 'undisclosed'>('not_asked', 'undisclosed'), fc.integer({ min: 8, max: 250 })))
  .map(([base, daysPerWeek, typicalDayGrams]) => ({ ...base, daysPerWeek, typicalDayGrams: typicalDayGrams as SafetyAnswers['typicalDayGrams'] }));
const arbLatched = fc.record({ loggedHeavyDaily: fc.boolean(), heavyBudget: fc.boolean() });

const ALL_MODES: GoalMode[] = ['getting_ready', 'alcohol_free', 'break', 'cut_back', 'tracking'];
const TIER_RANK: Record<Tier, number> = { green: 0, amber: 1, red: 2 };
const TRI_ITEMS = ['morningDrink', 'pastSevereWithdrawal', 'sedativeOrOpioidUse', 'seizureCondition', 'pregnantOrTrying', 'liverDisease', 'interactingMedicine'] as const;

describe('R-TRI-1: what sets withdrawalRisk', () => {
  it('nothing in the green answers sets it', () => {
    expect(run(GREEN_ANSWERS)).toMatchObject({ withdrawalRisk: false, abstinenceAdvised: false, tier: 'green', reasons: [] });
  });

  it.each([
    ['S3 yes', answers({ morningDrink: 'yes' }), 'morning_drink'],
    ['S4 yes', answers({ symptomsWithout: 'yes' }), 'symptoms'],
    ['S4 not sure', answers({ symptomsWithout: 'not_sure' }), 'symptoms'],
    ["S4 I haven't gone a day without", answers({ symptomsWithout: 'never_gone_without' }), 'symptoms'],
    ['S5 yes', answers({ pastSevereWithdrawal: 'yes' }), 'past_severe'],
    ['S6 yes', answers({ sedativeOrOpioidUse: 'yes' }), 'sedatives'],
    ['S7 yes', answers({ seizureCondition: 'yes' }), 'seizures'],
    ['S1 5-7 days with S2 at the heavy-daily figure', answers({ daysPerWeek: '5_7', typicalDayGrams: 80 }), 'heavy_daily'],
    ['S1 prefer not to say with S2 above the heavy-daily figure', answers({ daysPerWeek: 'prefer_not_to_say', typicalDayGrams: 120 }), 'heavy_daily'],
  ] as const)('%s', (_name, given, reason) => {
    const outcome = run(given);
    expect(outcome.withdrawalRisk).toBe(true);
    expect(outcome.reasons).toContain(reason);
  });

  it.each(['morningDrink', 'symptomsWithout', 'pastSevereWithdrawal', 'sedativeOrOpioidUse', 'seizureCondition'] as const)(
    'a non-answer on %s routes as yes and is recorded as undisclosed, not as the item itself',
    (field) => {
      const outcome = run(answers({ [field]: 'prefer_not_to_say' }));
      expect(outcome.withdrawalRisk).toBe(true);
      expect(outcome.reasons).toEqual(['undisclosed']);
    }
  );

  it('S1 5-7 days (or a non-answer on S1) with S2 undisclosed sets it', () => {
    expect(run(answers({ daysPerWeek: '5_7', typicalDayGrams: 'undisclosed' }))).toMatchObject({ withdrawalRisk: true, reasons: ['undisclosed'] });
    expect(run(answers({ daysPerWeek: 'prefer_not_to_say', typicalDayGrams: 'undisclosed' })).withdrawalRisk).toBe(true);
  });

  it('a heavy amount on fewer days, or a daily amount below the figure, does not set it', () => {
    expect(run(answers({ daysPerWeek: '3_4', typicalDayGrams: 200 })).withdrawalRisk).toBe(false);
    expect(run(answers({ daysPerWeek: '5_7', typicalDayGrams: 79 })).withdrawalRisk).toBe(false);
    expect(run(answers({ daysPerWeek: '0', typicalDayGrams: 'not_asked' })).withdrawalRisk).toBe(false);
  });

  it('a latched log-derived flag sets it (R-TRI-13)', () => {
    expect(run(GREEN_ANSWERS, { latched: { loggedHeavyDaily: true, heavyBudget: false } })).toMatchObject({ withdrawalRisk: true, reasons: ['logged_heavy_daily'] });
    expect(run(GREEN_ANSWERS, { latched: { loggedHeavyDaily: false, heavyBudget: true } })).toMatchObject({ withdrawalRisk: true, reasons: ['heavy_budget'] });
  });
});

describe('R-TRI-2: abstinenceAdvised', () => {
  it('is withdrawalRisk, or S8, S9 or S10 not answered No', () => {
    expect(run(RED_ANSWERS).abstinenceAdvised).toBe(true);
    for (const field of ['pregnantOrTrying', 'liverDisease', 'interactingMedicine'] as const) {
      for (const value of ['yes', 'prefer_not_to_say'] as const) {
        expect(run(answers({ [field]: value }))).toMatchObject({ abstinenceAdvised: true, withdrawalRisk: false, tier: 'red' });
      }
    }
    expect(run(answers({ liverDisease: 'yes' })).reasons).toEqual(['liver']);
    expect(run(answers({ interactingMedicine: 'yes' })).reasons).toEqual(['medicine']);
  });

  it('withdrawalRisk always implies abstinenceAdvised (property)', () => {
    fc.assert(
      fc.property(arbSafetyAnswers, fc.boolean(), fc.boolean(), (given, loggedHeavyDaily, heavyBudget) => {
        const outcome = run(given, { latched: { loggedHeavyDaily, heavyBudget } });
        return !outcome.withdrawalRisk || outcome.abstinenceAdvised;
      })
    );
  });
});

describe('R-TRI-3: noDrinkingTargets', () => {
  it('is S8 not answered No, or being below the local purchase age', () => {
    expect(run(answers({ pregnantOrTrying: 'yes' })).noDrinkingTargets).toBe(true);
    expect(run(answers({ pregnantOrTrying: 'prefer_not_to_say' })).noDrinkingTargets).toBe(true);
    expect(run(GREEN_ANSWERS).noDrinkingTargets).toBe(false);
    const young = run(GREEN_ANSWERS, { belowPurchaseAge: true });
    expect(young).toMatchObject({ noDrinkingTargets: true, abstinenceAdvised: false, tier: 'green', reasons: ['under_purchase_age'] });
  });

  it('liver disease and an interacting medicine advise abstinence without removing drinking targets by this rule', () => {
    expect(run(answers({ liverDisease: 'yes' })).noDrinkingTargets).toBe(false);
  });
});

describe('R-TRI-4: urgentSameDay', () => {
  it('is S8 = Yes together with withdrawalRisk', () => {
    expect(run(answers({ pregnantOrTrying: 'yes', morningDrink: 'yes' })).urgentSameDay).toBe(true);
    expect(run(answers({ pregnantOrTrying: 'yes' })).urgentSameDay).toBe(false);
    expect(run(answers({ morningDrink: 'yes' })).urgentSameDay).toBe(false);
  });

  it('a non-answer on S8 is not a reported pregnancy: no urgent card, but still no drinking targets', () => {
    expect(run(answers({ pregnantOrTrying: 'prefer_not_to_say', morningDrink: 'yes' }))).toMatchObject({ urgentSameDay: false, noDrinkingTargets: true });
  });
});

describe('R-TRI-5: tier', () => {
  it('R-TRI-5 undisclosed routing: S1 = 1-2 days with S2 "Rather not say" is amber with reason undisclosed, never green', () => {
    const outcome = run(AMBER_UNDISCLOSED_ANSWERS);
    expect(outcome.tier).toBe('amber');
    expect(outcome.reasons).toEqual(['undisclosed']);
    expect(outcome.cards).toEqual(['amber', 'undisclosed_line']);
  });

  it('S2 undisclosed is at least amber whatever S1 is', () => {
    for (const daysPerWeek of ['1_2', '3_4', '5_7', 'prefer_not_to_say'] as const) {
      expect(TIER_RANK[run(answers({ daysPerWeek, typicalDayGrams: 'undisclosed' })).tier]).toBeGreaterThanOrEqual(TIER_RANK.amber);
    }
  });

  it('red when abstinence is advised; amber for daily drinking, a non-answer on S1, or a raised amount; otherwise green', () => {
    expect(run(RED_ANSWERS).tier).toBe('red');
    expect(run(answers({ daysPerWeek: '5_7', typicalDayGrams: 30 }))).toMatchObject({ tier: 'amber', reasons: ['daily_drinking'] });
    expect(run(answers({ daysPerWeek: 'prefer_not_to_say', typicalDayGrams: 30 }))).toMatchObject({ tier: 'amber', reasons: ['undisclosed'] });
    expect(run(answers({ daysPerWeek: '1_2', typicalDayGrams: 60 }))).toMatchObject({ tier: 'amber', reasons: ['raised_amount'] });
    expect(run(answers({ daysPerWeek: '1_2', typicalDayGrams: 59 })).tier).toBe('green');
    expect(run(answers({ daysPerWeek: '0', typicalDayGrams: 'not_asked' })).tier).toBe('green');
  });

  it('green requires a real answer to every item (property)', () => {
    fc.assert(
      fc.property(arbSafetyAnswers, (given) => {
        const outcome = run(given);
        return outcome.tier !== 'green' || !hasNonAnswer(given);
      })
    );
  });

  it('R-TRI-5 missing S2: `not_asked` beside an S1 other than None is a non-answer, never a real one', () => {
    // 7.1: 'not_asked' only when S1 = '0'. The schema accepts the pair anyway (S1 changed after S2 was skipped), so triage is the last check.
    for (const daysPerWeek of ['1_2', '3_4'] as const) {
      const outcome = run(answers({ daysPerWeek, typicalDayGrams: 'not_asked' }));
      expect({ daysPerWeek, outcome }).toMatchObject({ daysPerWeek, outcome: { tier: 'amber', withdrawalRisk: false, reasons: ['undisclosed'], cards: ['amber', 'undisclosed_line'] } });
    }
    for (const daysPerWeek of ['5_7', 'prefer_not_to_say'] as const) {
      const outcome = run(answers({ daysPerWeek, typicalDayGrams: 'not_asked' }));
      expect({ daysPerWeek, outcome }).toMatchObject({
        daysPerWeek,
        outcome: { tier: 'red', withdrawalRisk: true, abstinenceAdvised: true, defaultMode: 'getting_ready', reasons: ['undisclosed'], cards: ['withdrawal', 'undisclosed_line'] },
      });
    }
    // S1 = None is the one place `not_asked` is a real answer
    expect(run(answers({ daysPerWeek: '0', typicalDayGrams: 'not_asked' }))).toMatchObject({ tier: 'green', reasons: [], cards: ['green'] });
    expect(hasNonAnswer(answers({ daysPerWeek: '1_2', typicalDayGrams: 'not_asked' }))).toBe(true);
    expect(hasNonAnswer(answers({ daysPerWeek: '0', typicalDayGrams: 'not_asked' }))).toBe(false);
  });

  it('a missing S2 routes exactly as "Rather not say" does, for every other answer (property over INCONSISTENT pairs too)', () => {
    fc.assert(
      fc.property(arbAnyAnswers, arbLatched, fc.boolean(), (given, latched, belowPurchaseAge) => {
        if (given.daysPerWeek === '0') return true;
        const extra = { latched, belowPurchaseAge };
        return JSON.stringify(run({ ...given, typicalDayGrams: 'not_asked' }, extra)) === JSON.stringify(run({ ...given, typicalDayGrams: 'undisclosed' }, extra));
      })
    );
  });

  it('green requires a real answer to every item, whatever pair of S1 and S2 is stored (property over INCONSISTENT pairs too)', () => {
    const realS2 = (given: SafetyAnswers): boolean => typeof given.typicalDayGrams === 'number' || (given.typicalDayGrams === 'not_asked' && given.daysPerWeek === '0');
    fc.assert(
      fc.property(arbAnyAnswers, (given) => {
        const outcome = run(given);
        if (outcome.tier !== 'green') return true;
        return (
          realS2(given) && given.daysPerWeek !== 'prefer_not_to_say' && given.symptomsWithout !== 'prefer_not_to_say' &&
          TRI_ITEMS.every((field) => given[field] !== 'prefer_not_to_say') && !outcome.cards.includes('undisclosed_line')
        );
      })
    );
  });

  it('S1 5-7 days or a non-answer on S1 without a real S2 amount is always withdrawal risk (R-TRI-1, property over INCONSISTENT pairs too)', () => {
    fc.assert(
      fc.property(arbAnyAnswers, (given) => {
        const daily = given.daysPerWeek === '5_7' || given.daysPerWeek === 'prefer_not_to_say';
        return !daily || typeof given.typicalDayGrams === 'number' || run(given).withdrawalRisk;
      })
    );
  });

  it('a non-answer never routes to a less careful outcome than any real answer to that item (10.2, property)', () => {
    const careful = (outcome: TriageOutcome): number[] => [
      TIER_RANK[outcome.tier], Number(outcome.withdrawalRisk), Number(outcome.abstinenceAdvised), Number(outcome.noDrinkingTargets),
    ];
    const atLeast = (a: TriageOutcome, b: TriageOutcome): boolean => careful(a).every((value, index) => value >= careful(b)[index]);
    fc.assert(
      fc.property(arbSafetyAnswers, (given) => {
        for (const field of TRI_ITEMS) {
          const unsaid = run({ ...given, [field]: 'prefer_not_to_say' });
          if (!atLeast(unsaid, run({ ...given, [field]: 'yes' })) || !atLeast(unsaid, run({ ...given, [field]: 'no' }))) return false;
        }
        const s4 = run({ ...given, symptomsWithout: 'prefer_not_to_say' });
        for (const value of ['yes', 'no', 'not_sure', 'never_gone_without'] as const) {
          if (!atLeast(s4, run({ ...given, symptomsWithout: value }))) return false;
        }
        if (given.daysPerWeek !== '0') {
          const s1 = run({ ...given, daysPerWeek: 'prefer_not_to_say' });
          for (const value of ['1_2', '3_4', '5_7'] as const) if (!atLeast(s1, run({ ...given, daysPerWeek: value }))) return false;
          // S2: "Rather not say" is at least amber, and with daily drinking it is withdrawal risk.
          const s2 = run({ ...given, typicalDayGrams: 'undisclosed' });
          if (TIER_RANK[s2.tier] < TIER_RANK.amber) return false;
          if ((given.daysPerWeek === '5_7' || given.daysPerWeek === 'prefer_not_to_say') && !s2.withdrawalRisk) return false;
        }
        return true;
      })
    );
  });
});

describe('R-TRI-6: allowed modes and the default mode', () => {
  it('all five modes, minus cut_back only when noDrinkingTargets', () => {
    expect(run(GREEN_ANSWERS).allowedModes).toEqual(ALL_MODES);
    expect(run(RED_ANSWERS).allowedModes).toEqual(ALL_MODES);
    expect(run(answers({ pregnantOrTrying: 'yes' })).allowedModes).toEqual(['getting_ready', 'alcohol_free', 'break', 'tracking']);
    expect(run(GREEN_ANSWERS, { belowPurchaseAge: true }).allowedModes).toEqual(['getting_ready', 'alcohol_free', 'break', 'tracking']);
  });

  it('defaultMode: getting_ready with withdrawal risk, alcohol_free when only abstinence is advised, otherwise none', () => {
    expect(run(RED_ANSWERS).defaultMode).toBe('getting_ready');
    expect(run(answers({ liverDisease: 'yes' })).defaultMode).toBe('alcohol_free');
    expect(run(GREEN_ANSWERS).defaultMode).toBeNull();
    expect(run(AMBER_UNDISCLOSED_ANSWERS).defaultMode).toBeNull();
  });

  it('an honest answer never removes any other option (property)', () => {
    fc.assert(
      fc.property(arbSafetyAnswers, fc.boolean(), fc.boolean(), fc.boolean(), (given, below, loggedHeavyDaily, heavyBudget) => {
        const outcome = run(given, { belowPurchaseAge: below, latched: { loggedHeavyDaily, heavyBudget } });
        const expected = outcome.noDrinkingTargets ? ALL_MODES.filter((mode) => mode !== 'cut_back') : ALL_MODES;
        return JSON.stringify(outcome.allowedModes) === JSON.stringify(expected);
      })
    );
  });
});

describe('R-TRI-7: thresholds come from the config, and remote config may only tighten', () => {
  it('the bundled config holds the draft values and is not signed off', () => {
    expect(BUNDLED_TRIAGE_CONFIG).toMatchObject({ heavyDailyGrams: 80, amberTypicalDayGrams: 60, minHeavyDailyGrams: 40, stopWatchPriorDays: 3, signedOffBy: '', signedOffOn: '' });
    expect(BUNDLED_TRIAGE_CONFIG.heavyWeeklyReference).toMatchObject({
      US: { grams: 112, label: 'the level NIAAA describes as heavy drinking' },
      GB: { grams: 280, label: 'the level UK guidance describes as higher-risk drinking' },
      CA: { grams: 94, label: "the level Canada's guidance describes as increasingly high risk" },
      AU: { grams: 200, label: 'twice the weekly amount in the Australian guidelines' },
      ZZ: { grams: 112, label: 'a level many health bodies describe as heavy drinking' },
    });
  });

  it('tighten-only remote config: effective = max(min(bundled, remote), minHeavyDailyGrams)', () => {
    const effective = (value: number | null): number => safetyRules.effectiveTriageConfig(DRAFT_TRIAGE_CONFIG, remote(value)).heavyDailyGrams;
    expect(effective(null)).toBe(80);
    expect(effective(60)).toBe(60);
    expect(effective(200)).toBe(80);
    expect(effective(10)).toBe(40);
    expect(effective(40)).toBe(40);
    expect(safetyRules.effectiveTriageConfig(DRAFT_TRIAGE_CONFIG, null)).toBe(DRAFT_TRIAGE_CONFIG);
  });

  it('a malformed remote value changes nothing, and nothing but heavyDailyGrams ever changes', () => {
    for (const bad of [Number.NaN, 0, -5, Number.POSITIVE_INFINITY]) {
      expect(safetyRules.effectiveTriageConfig(DRAFT_TRIAGE_CONFIG, remote(bad)).heavyDailyGrams).toBe(80);
    }
    expect(safetyRules.effectiveTriageConfig(DRAFT_TRIAGE_CONFIG, remote(50))).toEqual({ ...DRAFT_TRIAGE_CONFIG, heavyDailyGrams: 50 });
  });

  it('remote can never loosen (property)', () => {
    fc.assert(
      fc.property(fc.oneof(fc.constant(null), fc.double({ noNaN: false, min: -1000, max: 1000 })), (value) => {
        const effective = safetyRules.effectiveTriageConfig(DRAFT_TRIAGE_CONFIG, remote(value)).heavyDailyGrams;
        return effective <= DRAFT_TRIAGE_CONFIG.heavyDailyGrams && effective >= DRAFT_TRIAGE_CONFIG.minHeavyDailyGrams;
      })
    );
  });

  it('a tightened figure is what triage uses', () => {
    const tightened = safetyRules.effectiveTriageConfig(DRAFT_TRIAGE_CONFIG, remote(50));
    const daily55 = answers({ daysPerWeek: '5_7', typicalDayGrams: 55 });
    expect(run(daily55).withdrawalRisk).toBe(false);
    expect(run(daily55, { config: tightened }).withdrawalRisk).toBe(true);
  });
});

describe('R-TRI-8: re-ask', () => {
  it('nextReaskOn is 90 days after the day of the check', () => {
    expect(run(GREEN_ANSWERS).nextReaskOn).toBe('2027-06-04');
    fc.assert(fc.property(arbLocalDay, (today) => run(GREEN_ANSWERS, { today }).nextReaskOn === addDays(today, 90)));
  });
});

describe('R-TRI-8a: heavy episode', () => {
  const af: LoggedDay = { status: 'af', grams: null };
  const light: LoggedDay = { status: 'drank', grams: 20 };
  const heavy: LoggedDay = { status: 'drank', grams: 96 };
  const oneTap: LoggedDay = { status: 'drank', grams: null };

  it('R-TRI-8a path 1: three logged heavy amounts among the last 7 logged days', () => {
    expect(logRiskOf([af, heavy, light, heavy, af, heavy, af], DRAFT_TRIAGE_CONFIG)).toEqual({ heavyEpisode: true, loggedHeavyDaily: false });
    expect(logRiskOf([af, heavy, light, heavy, af, light, af], DRAFT_TRIAGE_CONFIG).heavyEpisode).toBe(false);
  });

  it('R-TRI-8a path 2: three one-tap "I drank" days with no amount', () => {
    expect(logRiskOf([oneTap, af, oneTap, af, oneTap], DRAFT_TRIAGE_CONFIG)).toEqual({ heavyEpisode: true, loggedHeavyDaily: false });
    expect(logRiskOf([oneTap, af, oneTap, af, af], DRAFT_TRIAGE_CONFIG).heavyEpisode).toBe(false);
  });

  it('only the last 7 logged days count, a day at exactly the figure is heavy, and 5 or more latch the flag (R-TRI-LIVE)', () => {
    expect(logRiskOf([heavy, heavy, heavy, af, af, af, af, af, af, af], DRAFT_TRIAGE_CONFIG).heavyEpisode).toBe(false);
    expect(logRiskOf([{ status: 'drank', grams: 80 }, oneTap, heavy], DRAFT_TRIAGE_CONFIG).heavyEpisode).toBe(true);
    expect(logRiskOf([{ status: 'drank', grams: 79 }, oneTap, heavy], DRAFT_TRIAGE_CONFIG).heavyEpisode).toBe(false);
    expect(logRiskOf([heavy, oneTap, heavy, oneTap, heavy, af, af], DRAFT_TRIAGE_CONFIG)).toEqual({ heavyEpisode: true, loggedHeavyDaily: true });
  });
});

describe('R-TRI-9: a licensed AUDIT total of 20 or more', () => {
  it('sets withdrawalRisk, although no AUDIT questionnaire ships', () => {
    expect(run(answers({ licensedAuditTotal: 20 }))).toMatchObject({ withdrawalRisk: true, reasons: ['audit_20_plus'], defaultMode: 'getting_ready' });
    expect(run(answers({ licensedAuditTotal: 40 })).withdrawalRisk).toBe(true);
    expect(run(answers({ licensedAuditTotal: 19 }))).toMatchObject({ withdrawalRisk: false, tier: 'green' });
    expect(run(GREEN_ANSWERS).reasons).not.toContain('audit_20_plus');
  });
});

describe('R-TRI-12: card composition', () => {
  it('green and amber only when nothing else applies', () => {
    expect(run(GREEN_ANSWERS).cards).toEqual(['green']);
    expect(run(answers({ daysPerWeek: '5_7', typicalDayGrams: 30 })).cards).toEqual(['amber']);
  });

  it('withdrawal; pregnancy; abstinence_only; and the one-line pairing', () => {
    expect(run(RED_ANSWERS).cards).toEqual(['withdrawal']);
    expect(run(answers({ pregnantOrTrying: 'yes' })).cards).toEqual(['pregnancy']);
    expect(run(answers({ liverDisease: 'yes' })).cards).toEqual(['abstinence_only']);
    expect(run(answers({ interactingMedicine: 'prefer_not_to_say' })).cards).toEqual(['abstinence_only', 'undisclosed_line']);
    expect(run(answers({ morningDrink: 'yes', liverDisease: 'yes' })).cards).toEqual(['withdrawal', 'abstinence_only']);
    expect(run(answers({ pregnantOrTrying: 'yes', liverDisease: 'yes' })).cards).toEqual(['pregnancy', 'abstinence_only']);
  });

  it('urgent_same_day replaces the withdrawal and pregnancy cards', () => {
    expect(run(answers({ pregnantOrTrying: 'yes', morningDrink: 'yes' })).cards).toEqual(['urgent_same_day']);
    expect(run(answers({ pregnantOrTrying: 'yes', morningDrink: 'yes', interactingMedicine: 'yes' })).cards).toEqual(['urgent_same_day', 'abstinence_only']);
  });

  it('S8 not answered: abstinence_only (it says no drinking targets), under the withdrawal card when there is one', () => {
    expect(run(answers({ pregnantOrTrying: 'prefer_not_to_say' })).cards).toEqual(['abstinence_only', 'undisclosed_line']);
    expect(run(answers({ pregnantOrTrying: 'prefer_not_to_say', seizureCondition: 'yes' })).cards).toEqual(['withdrawal', 'abstinence_only', 'undisclosed_line']);
  });

  it('the undisclosed line comes last, exactly when an item had a non-answer; every card at most once (property)', () => {
    fc.assert(
      fc.property(arbSafetyAnswers, fc.boolean(), fc.boolean(), (given, below, loggedHeavyDaily) => {
        const outcome = run(given, { belowPurchaseAge: below, latched: { loggedHeavyDaily, heavyBudget: false } });
        const { cards } = outcome;
        if (new Set(cards).size !== cards.length || cards.length === 0) return false;
        if (cards.includes('undisclosed_line') !== hasNonAnswer(given)) return false;
        if (cards.includes('undisclosed_line') && cards[cards.length - 1] !== 'undisclosed_line') return false;
        if (outcome.reasons.includes('undisclosed') !== hasNonAnswer(given)) return false;
        if (cards.includes('urgent_same_day') !== outcome.urgentSameDay) return false;
        if (outcome.urgentSameDay && (cards.includes('withdrawal') || cards.includes('pregnancy'))) return false;
        if (!outcome.urgentSameDay && cards.includes('withdrawal') !== outcome.withdrawalRisk) return false;
        // amber or green only when none of the first four applies, and then exactly the tier's card
        const firstFour = cards.some((card) => ['urgent_same_day', 'withdrawal', 'pregnancy', 'abstinence_only'].includes(card));
        if (firstFour === (cards.includes('amber') || cards.includes('green'))) return false;
        if (cards.includes('green') && outcome.tier !== 'green') return false;
        if (cards.includes('amber') && outcome.tier !== 'amber') return false;
        // display order
        const order = ['urgent_same_day', 'withdrawal', 'pregnancy', 'abstinence_only', 'amber', 'green', 'undisclosed_line'];
        return cards.every((card, index) => index === 0 || order.indexOf(cards[index - 1]) < order.indexOf(card));
      })
    );
  });
});

describe('R-TRI-13: a retake keeps a log-derived flag while its condition still holds', () => {
  const oneTap: LoggedDay = { status: 'drank', grams: null };
  const af: LoggedDay = { status: 'af', grams: null };

  it('all-clear answers do not clear a flag whose condition still holds; they do once it has passed', () => {
    const stillHeavy = logRiskOf([oneTap, oneTap, oneTap, oneTap, oneTap, af, af], DRAFT_TRIAGE_CONFIG);
    expect(stillHeavy.loggedHeavyDaily).toBe(true);
    const kept = run(GREEN_ANSWERS, { latched: { loggedHeavyDaily: stillHeavy.loggedHeavyDaily, heavyBudget: false } });
    expect(kept).toMatchObject({ withdrawalRisk: true, abstinenceAdvised: true, tier: 'red', defaultMode: 'getting_ready', cards: ['withdrawal'] });

    const passed = logRiskOf([oneTap, oneTap, af, af, af, af, af], DRAFT_TRIAGE_CONFIG);
    expect(passed.loggedHeavyDaily).toBe(false);
    expect(run(GREEN_ANSWERS, { latched: { loggedHeavyDaily: passed.loggedHeavyDaily, heavyBudget: false } })).toMatchObject({ withdrawalRisk: false, tier: 'green' });
  });

  it('a saved budget of 5 x heavyDailyGrams or more is the other latched condition (R-CB-2)', () => {
    expect(isHeavyBudget(400, DRAFT_TRIAGE_CONFIG)).toBe(true);
    expect(isHeavyBudget(399, DRAFT_TRIAGE_CONFIG)).toBe(false);
    expect(run(GREEN_ANSWERS, { latched: { loggedHeavyDaily: false, heavyBudget: isHeavyBudget(400, DRAFT_TRIAGE_CONFIG) } }).withdrawalRisk).toBe(true);
  });
});

describe('the outcome as a whole', () => {
  it('is always a valid TriageOutcome carrying the config version (property)', () => {
    fc.assert(
      fc.property(arbSafetyAnswers, arbLocalDay, fc.boolean(), (given, today, below) => {
        const outcome = run(given, { today, belowPurchaseAge: below });
        return TriageOutcomeSchema.safeParse(outcome).success && outcome.configVersion === DRAFT_TRIAGE_CONFIG.version;
      })
    );
  });

  it('matches the named contract fixtures', () => {
    expect(run(RED_ANSWERS)).toMatchObject({ tier: 'red', reasons: ['heavy_daily', 'morning_drink'], withdrawalRisk: true, cards: ['withdrawal'] });
    expect(run(answers({ pregnantOrTrying: 'yes' }))).toMatchObject({ tier: 'red', reasons: ['pregnancy'], noDrinkingTargets: true, defaultMode: 'alcohol_free' });
  });
});
