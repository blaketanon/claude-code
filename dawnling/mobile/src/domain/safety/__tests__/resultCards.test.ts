// R-TRI-11 and R-TRI-12: the result cards of 10.3 with every variant chosen, worded exactly as the spec gives them.
import * as fc from 'fast-check';

import { RESULT_CARD_ACTIONS, WITHDRAWAL_RESULT_CARD_ACTIONS } from '@/contracts/safetyCards';
import type { ResultCardContent } from '@/contracts/safetyCards';
import { arbSafetyAnswers } from '@/contracts/testing/arbitraries';
import { AMBER_UNDISCLOSED_ANSWERS, DAY0, DRAFT_TRIAGE_CONFIG, GREEN_ANSWERS, RED_ANSWERS } from '@/contracts/testing/fixtures';
import type { ResultCardId, SafetyAnswers } from '@/contracts/types';

import { safetyRules } from '../index';

const cardsFor = (answers: SafetyAnswers, latched = { loggedHeavyDaily: false, heavyBudget: false }): ResultCardContent[] => {
  const outcome = safetyRules.triage({ answers, config: DRAFT_TRIAGE_CONFIG, today: DAY0, belowPurchaseAge: false, latched });
  return safetyRules.composeResultCards({ outcome, answers });
};
const answers = (changes: Partial<SafetyAnswers>): SafetyAnswers => ({ ...GREEN_ANSWERS, ...changes });
const card = (cards: ResultCardContent[], id: ResultCardId): ResultCardContent => {
  const found = cards.find((candidate) => candidate.id === id);
  if (found === undefined) throw new Error(`no ${id} card`);
  return found;
};

const COMMON =
  "For anyone who drinks heavily and regularly, stopping suddenly can be dangerous, and occasionally life-threatening. A doctor or alcohol service can help you stop safely. The usual advice for answers like yours is to aim to stop completely \u2014 with their support, not on your own. This isn't a diagnosis. It's a reason to get advice first.";
const LAST_LINE = 'You can keep using everything here while you arrange that.';

describe('R-TRI-12: result cards', () => {
  it('green', () => {
    expect(cardsFor(GREEN_ANSWERS)).toEqual([
      {
        id: 'green',
        title: 'Thanks \u2014 that helps.',
        body: [
          "Nothing in your answers points to extra risk from changing your drinking. This isn't a medical all-clear: a few questions on a phone can't rule things out. If you ever feel shaky, sweaty, sick or very anxious after stopping, get medical advice.",
        ],
        actions: [],
        lastLine: null,
      },
    ]);
  });

  it('amber links to the emergency signs', () => {
    const [amber] = cardsFor(answers({ daysPerWeek: '5_7', typicalDayGrams: 30 }));
    expect(amber.title).toBe('Worth knowing before you change things.');
    expect(amber.body).toEqual([
      "You drink fairly often, or in larger amounts. Bodies that are used to alcohol can react when it stops. If you feel shaky, sweaty, sick or very anxious after stopping, get medical advice, and it's a good idea to mention your plans to a doctor. This isn't a diagnosis or an all-clear.",
    ]);
    expect(amber.actions).toEqual(['emergency_signs']);
  });

  it('amber when the only reason is undisclosed: the first two sentences are replaced, and the undisclosed line follows', () => {
    const cards = cardsFor(AMBER_UNDISCLOSED_ANSWERS);
    expect(cards.map((entry) => entry.id)).toEqual(['amber', 'undisclosed_line']);
    expect(cards[0].body).toEqual([
      "You chose not to say how much you usually drink, so we can't tell whether this applies to you: bodies that are used to alcohol can react when it stops. If you feel shaky, sweaty, sick or very anxious after stopping, get medical advice, and it's a good idea to mention your plans to a doctor. This isn't a diagnosis or an all-clear.",
    ]);
    expect(cards[1]).toEqual({
      id: 'undisclosed_line',
      title: null,
      body: ["You chose not to answer something. That's completely fine. To be careful, we've shown you the fuller safety information."],
      actions: [],
      lastLine: null,
    });
  });

  it('amber after a non-answer on S1 with a real amount on S2: the standard lead, never "You chose not to say how much"', () => {
    const STANDARD =
      "You drink fairly often, or in larger amounts. Bodies that are used to alcohol can react when it stops. If you feel shaky, sweaty, sick or very anxious after stopping, get medical advice, and it's a good idea to mention your plans to a doctor. This isn't a diagnosis or an all-clear.";
    const given = answers({ daysPerWeek: 'prefer_not_to_say', typicalDayGrams: 30 });
    const outcome = safetyRules.triage({ answers: given, config: DRAFT_TRIAGE_CONFIG, today: DAY0, belowPurchaseAge: false, latched: { loggedHeavyDaily: false, heavyBudget: false } });
    expect(outcome).toMatchObject({ tier: 'amber', reasons: ['undisclosed'], cards: ['amber', 'undisclosed_line'] });
    const cards = cardsFor(given);
    expect(cards[0].body).toEqual([STANDARD]);
    expect(cards[0].body.join(' ')).not.toContain('You chose not to say how much');
    // the same amount with S1 = 5-7 days reads the same
    expect(cardsFor(answers({ daysPerWeek: '5_7', typicalDayGrams: 30 }))[0].body).toEqual([STANDARD]);
    // and the undisclosed line still follows last
    expect(cards[1].body).toEqual(["You chose not to answer something. That's completely fine. To be careful, we've shown you the fuller safety information."]);
  });

  it('the replacement sentence is used exactly when S2 itself was "Rather not say" (property)', () => {
    fc.assert(
      fc.property(arbSafetyAnswers, fc.constantFrom<SafetyAnswers['typicalDayGrams']>('undisclosed', 'not_asked', 30), (given, typicalDayGrams) => {
        const mixed: SafetyAnswers = { ...given, typicalDayGrams };
        const amber = cardsFor(mixed).find((entry) => entry.id === 'amber');
        if (amber === undefined) return true;
        const saysChoseNotToSay = amber.body.join(' ').includes('You chose not to say how much you usually drink');
        return saysChoseNotToSay ? mixed.typicalDayGrams === 'undisclosed' : true;
      })
    );
    // S2 never asked although S1 is not None (stale answers): amber, but the person did not "choose not to say"
    const stale = cardsFor(answers({ daysPerWeek: '1_2', typicalDayGrams: 'not_asked' }));
    expect(stale.map((entry) => entry.id)).toEqual(['amber', 'undisclosed_line']);
    expect(stale[0].body.join(' ')).not.toContain('You chose not to say how much');
  });

  it('withdrawal: title, a reason-specific first sentence, the common text, the four buttons and the last line', () => {
    const [withdrawal] = cardsFor(RED_ANSWERS);
    expect(withdrawal).toEqual({
      id: 'withdrawal',
      title: 'Please talk to a doctor or alcohol service before you stop.',
      body: ['Your answers suggest it would be worth getting advice first.', COMMON],
      actions: WITHDRAWAL_RESULT_CARD_ACTIONS,
      lastLine: LAST_LINE,
    });
    expect(withdrawal.actions).toEqual(['call:alcohol_helpline', 'doctor_script', 'emergency_signs', 'show_someone']);
  });

  it('withdrawal first sentence, first match by reason', () => {
    const first = (given: SafetyAnswers, latched?: { loggedHeavyDaily: boolean; heavyBudget: boolean }): string => card(cardsFor(given, latched), 'withdrawal').body[0];
    const answersSuggest = 'Your answers suggest it would be worth getting advice first.';
    const seizures = "You told us you have epilepsy or have had seizures. Stopping alcohol suddenly can make a seizure more likely, so it's worth getting advice first.";
    const sedatives =
      "You told us you regularly take sleeping tablets, sedatives or opioid painkillers. Alcohol and these medicines affect each other, and changing either suddenly can be risky, so it's worth getting advice first.";
    const nonAnswers = "You chose not to answer some questions, so to be careful we're showing the fuller advice.";

    expect(first(answers({ morningDrink: 'yes' }))).toBe(answersSuggest);
    expect(first(answers({ symptomsWithout: 'not_sure' }))).toBe(answersSuggest);
    expect(first(answers({ pastSevereWithdrawal: 'yes' }))).toBe(answersSuggest);
    expect(first(answers({ daysPerWeek: '5_7', typicalDayGrams: 90 }))).toBe(answersSuggest);
    expect(first(answers({ licensedAuditTotal: 22 }))).toBe(answersSuggest);
    expect(first(GREEN_ANSWERS, { loggedHeavyDaily: true, heavyBudget: false })).toBe(answersSuggest);
    expect(first(GREEN_ANSWERS, { loggedHeavyDaily: false, heavyBudget: true })).toBe(answersSuggest);
    // a stronger reason wins over seizures and sedatives
    expect(first(answers({ morningDrink: 'yes', seizureCondition: 'yes', sedativeOrOpioidUse: 'yes' }))).toBe(answersSuggest);
    expect(first(answers({ seizureCondition: 'yes' }))).toBe(seizures);
    expect(first(answers({ seizureCondition: 'yes', sedativeOrOpioidUse: 'yes' }))).toBe(seizures);
    expect(first(answers({ sedativeOrOpioidUse: 'yes' }))).toBe(sedatives);
    // only non-answers
    expect(first(answers({ morningDrink: 'prefer_not_to_say' }))).toBe(nonAnswers);
    expect(first(answers({ daysPerWeek: '5_7', typicalDayGrams: 'undisclosed' }))).toBe(nonAnswers);
    expect(first(answers({ seizureCondition: 'prefer_not_to_say', sedativeOrOpioidUse: 'prefer_not_to_say' }))).toBe(nonAnswers);
  });

  it('every withdrawal variant carries the common text, so every flagged user is told it in plain words', () => {
    fc.assert(
      fc.property(arbSafetyAnswers, (given) => {
        const cards = cardsFor(given);
        const withdrawal = cards.find((entry) => entry.id === 'withdrawal');
        return withdrawal === undefined || (withdrawal.body.length === 2 && withdrawal.body[1] === COMMON && withdrawal.lastLine === LAST_LINE);
      })
    );
  });

  it('abstinence advised only: the full card, with the drinking-targets sentence when S8 was not answered', () => {
    expect(cardsFor(answers({ liverDisease: 'yes' }))).toEqual([
      {
        id: 'abstinence_only',
        title: 'For answers like yours, not drinking is the usual advice.',
        body: ["Because of what you told us, health guidance is to avoid alcohol and to talk it through with your doctor or pharmacist. This isn't a diagnosis."],
        actions: [],
        lastLine: null,
      },
    ]);
    expect(card(cardsFor(answers({ pregnantOrTrying: 'prefer_not_to_say' })), 'abstinence_only').body).toEqual([
      "Because of what you told us, health guidance is to avoid alcohol and to talk it through with your doctor or pharmacist. This isn't a diagnosis.",
      "We won't show drinking targets.",
    ]);
  });

  it('abstinence_only in its one-line form under the withdrawal or the urgent card', () => {
    const oneLine = 'Because of your other answers too, not drinking is the usual advice \u2014 your doctor or pharmacist can talk it through.';
    const underWithdrawal = card(cardsFor(answers({ morningDrink: 'yes', interactingMedicine: 'yes' })), 'abstinence_only');
    expect(underWithdrawal).toMatchObject({ title: null, body: [oneLine] });
    const underUrgent = card(cardsFor(answers({ morningDrink: 'yes', pregnantOrTrying: 'yes', liverDisease: 'yes' })), 'abstinence_only');
    expect(underUrgent).toMatchObject({ title: null, body: [oneLine] });
    const withUnsaidS8 = card(cardsFor(answers({ morningDrink: 'yes', pregnantOrTrying: 'prefer_not_to_say' })), 'abstinence_only');
    expect(withUnsaidS8).toMatchObject({ title: null, body: [oneLine, "We won't show drinking targets."] });
  });

  it('pregnancy without withdrawal risk', () => {
    expect(cardsFor(answers({ pregnantOrTrying: 'yes' }))).toEqual([
      {
        id: 'pregnancy',
        title: null,
        body: ["If you're pregnant or trying to conceive, the guidance is not to drink at all. Your doctor or midwife can support you with that. We won't show drinking targets."],
        actions: [],
        lastLine: null,
      },
    ]);
  });

  it('pregnancy with withdrawal risk: the urgent card, with the buttons of the withdrawal card', () => {
    expect(cardsFor(answers({ pregnantOrTrying: 'yes', symptomsWithout: 'yes' }))).toEqual([
      {
        id: 'urgent_same_day',
        title: 'Please contact your doctor, midwife or maternity unit today.',
        body: [
          "You've told us you're pregnant or trying, and your answers suggest your body may be used to alcohol. Carrying on drinking and stopping suddenly can both carry risks, and the people looking after your pregnancy can help you stop safely. Please don't stop suddenly on your own, and please make that call today. This isn't a diagnosis.",
        ],
        actions: WITHDRAWAL_RESULT_CARD_ACTIONS,
        lastLine: LAST_LINE,
      },
    ]);
  });

  it('one card per id of the outcome, in its order, each with the buttons the contract fixes (property)', () => {
    fc.assert(
      fc.property(arbSafetyAnswers, (given) => {
        const outcome = safetyRules.triage({ answers: given, config: DRAFT_TRIAGE_CONFIG, today: DAY0, belowPurchaseAge: false, latched: { loggedHeavyDaily: false, heavyBudget: false } });
        const cards = safetyRules.composeResultCards({ outcome, answers: given });
        return (
          JSON.stringify(cards.map((entry) => entry.id)) === JSON.stringify(outcome.cards) &&
          cards.every((entry) => entry.actions === RESULT_CARD_ACTIONS[entry.id] && entry.body.length > 0 && entry.body.every((text) => text.length > 0))
        );
      })
    );
  });
});

describe('R-TRI-11: results are worded as self-reflection', () => {
  it('never a label, never "you are dependent", never "safe to stop" (property over every outcome)', () => {
    const banned = /\byou are dependent\b|\byou're dependent\b|\bdependen(?:t|ce|cy)\b|\balcoholic\b|\baddict(?:ed|ion)?\b|\bsafe to stop\b|\byou have (?:a|an) (?:alcohol|drinking) (?:problem|disorder)\b|\bdiagnosed\b/i;
    fc.assert(
      fc.property(arbSafetyAnswers, fc.boolean(), (given, loggedHeavyDaily) => {
        const texts = cardsFor(given, { loggedHeavyDaily, heavyBudget: false }).flatMap((entry) => [entry.title ?? '', ...entry.body, entry.lastLine ?? '']);
        return texts.every((text) => !banned.test(text));
      })
    );
  });

  it('every card that could be read as an assessment says it is not a diagnosis or an all-clear', () => {
    expect(card(cardsFor(GREEN_ANSWERS), 'green').body.join(' ')).toContain("This isn't a medical all-clear");
    expect(card(cardsFor(answers({ daysPerWeek: '5_7', typicalDayGrams: 30 })), 'amber').body.join(' ')).toContain("This isn't a diagnosis or an all-clear.");
    expect(card(cardsFor(RED_ANSWERS), 'withdrawal').body.join(' ')).toContain("This isn't a diagnosis.");
    expect(card(cardsFor(answers({ liverDisease: 'yes' })), 'abstinence_only').body.join(' ')).toContain("This isn't a diagnosis.");
  });
});
