// The safety content files (spec 10.2-10.7, 10.11, 11.7): one template per id, the plain-voice lines, the copy
// files of COPY_FILES, the data files, and the lint-set partition for everything under content/safety/.
import * as fs from 'node:fs';
import * as path from 'node:path';

import { CONTENT_LINT_FILE_SETS, UNIT_SYSTEMS } from '@/contracts/constants';
import { COPY_FILES } from '@/contracts/copy';
import type { OfferId } from '@/contracts/ports/rules';
import {
  CARD_ID_BY_CATEGORY, EMERGENCY_CATEGORIES, FIRST_LINE_ID_BY_CATEGORY, FOLLOW_UP_DECKS, GENERIC_SAFE_LINE_ID, MEDICAL_ROUTING_LINE_ID, RISK_CATEGORIES,
} from '@/contracts/generated/protocol/safety';
import { COUNTRY_CODES } from '@/contracts/generated/protocol/common';
import { HELP_TOPICS, KIT_LEARN_TOPICS, SAFETY_STEPS } from '@/contracts/routes';
import {
  ADD_PERSON_TEMPLATES, BODY_CHECK_EMERGENCY_SIGNS, BODY_CHECK_MILDER_SIGNS, PLACEHOLDER_TOKENS, ROW_TOKENS, SAFETY_CARD_ACTIONS, SAFETY_TEMPLATE_IDS,
  helpTopicTemplateId, learnTopicTemplateId, stoppingNowTemplateId, templateIdForCard, tonightTemplateId,
} from '@/contracts/safetyCards';
import type { PlaceholderKind, SafetyTemplateId } from '@/contracts/safetyCards';
import { SafetyAnswersSchema, SafetyTemplateSchema, TriageConfigSchema } from '@/contracts/schemas';
import { DRAFT_TRIAGE_CONFIG } from '@/contracts/testing/fixtures';
import {
  BODY_CHECK_CONTENT, BUNDLED_TRIAGE_CONFIG, PATHWAY_COPY, PLACEHOLDER_FALLBACK_TEXT, PLAIN_LINES, RESULT_CARDS_COPY, SAFETY_CHECK_COPY, SAFETY_TEMPLATES,
  STOPPING_CHOICE_COPY, UNIT_DESCRIPTIONS, plainLine, safetyTemplate,
} from '@/domain/safety';

const CONTENT_SAFETY = path.resolve(__dirname, '..');
const SRC = path.resolve(__dirname, '../../..');

function jsonFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return jsonFiles(full);
    return entry.name.endsWith('.json') ? [full] : [];
  });
}
const relative = (file: string): string => path.relative(SRC, file).split(path.sep).join('/');
const body = (id: SafetyTemplateId): string[] => SAFETY_TEMPLATES[id].body;

describe('templates: one file per id in SAFETY_TEMPLATE_IDS', () => {
  const files = jsonFiles(path.join(CONTENT_SAFETY, 'templates'));

  it('there are exactly as many template files as ids, each valid, each with its own id', () => {
    expect(files).toHaveLength(SAFETY_TEMPLATE_IDS.length);
    const ids = files.map((file) => SafetyTemplateSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8'))).id);
    expect([...ids].sort()).toEqual([...SAFETY_TEMPLATE_IDS].sort());
  });

  it('a file is named after its id; the signposting pack lives under learn/ by route slug (11.7)', () => {
    for (const file of files) {
      const template = SafetyTemplateSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
      const expected = template.id.startsWith('learn.') ? `learn/${template.id.slice('learn.'.length).replace(/_/g, '-')}.json` : `${template.id}.json`;
      expect(path.relative(path.join(CONTENT_SAFETY, 'templates'), file).split(path.sep).join('/')).toBe(expected);
    }
    for (const topic of KIT_LEARN_TOPICS.filter((slug) => slug !== 'before-you-stop')) {
      expect(fs.existsSync(path.join(CONTENT_SAFETY, 'templates', 'learn', `${topic}.json`))).toBe(true);
    }
  });

  it('every id resolves, anything else is null, and every template is English, version 1 and not yet signed off', () => {
    for (const id of SAFETY_TEMPLATE_IDS) {
      const template = safetyTemplate(id);
      expect(template).toMatchObject({ id, version: 1, locale: 'en', clinicalSignOff: null });
      expect(template?.body.length).toBeGreaterThan(0);
      expect(template?.body.every((text) => text.trim() !== '')).toBe(true);
    }
    for (const unknown of ['safety.stopping_now', 'crisis.nothing', '', 'toString', '__proto__']) expect(safetyTemplate(unknown)).toBeNull();
  });

  it('every card id the wire, the lexicon and the routes can name resolves to a template', () => {
    for (const withdrawalRisk of [true, false]) {
      for (const clinicianContact of ['not_yet', 'planned', 'done'] as const) {
        const context = { withdrawalRisk, clinicianContact };
        for (const category of RISK_CATEGORIES) expect(safetyTemplate(templateIdForCard(CARD_ID_BY_CATEGORY[category], context))).not.toBeNull();
        for (const topic of HELP_TOPICS) expect(safetyTemplate(helpTopicTemplateId(topic, context))).not.toBeNull();
      }
    }
    for (const topic of KIT_LEARN_TOPICS) expect(safetyTemplate(learnTopicTemplateId(topic))).not.toBeNull();
    for (const context of ['onboarding', 'chose_to_stop', 'clinician_plan', 'logged_no_alcohol', 'flag_set_while_stopped'] as const) {
      expect(safetyTemplate(stoppingNowTemplateId(context))).not.toBeNull();
    }
    expect(safetyTemplate(BODY_CHECK_CONTENT.outcomes.emergencyTemplateId)?.id).toBe('crisis.withdrawal_emergency');
  });

  it('`actions` lists the registry kinds the card\'s buttons use (call, text and the two link-outs), in the contract\'s order', () => {
    // The rule is stated on SAFETY_CARD_ACTIONS (contracts/safetyCards.ts): the kind of each call or text
    // button, and the entry each link-out button opens. One rule for every template, no template named here.
    const LINK_OUT_KINDS: Record<string, string> = { find_service: 'treatment_finder', find_helpline: 'directory' };
    for (const id of SAFETY_TEMPLATE_IDS) {
      const kinds = SAFETY_CARD_ACTIONS[id].flatMap((action) => {
        if (action.startsWith('call:') || action.startsWith('text:')) return [action.slice(action.indexOf(':') + 1)];
        return Object.hasOwn(LINK_OUT_KINDS, action) ? [LINK_OUT_KINDS[action]] : [];
      });
      const expected = [...new Set(kinds.filter((kind) => kind !== 'support_person'))];
      expect({ id, actions: SAFETY_TEMPLATES[id].actions }).toEqual({ id, actions: expected });
    }
    expect(SAFETY_TEMPLATES['learn.find_support'].actions).toEqual(['treatment_finder', 'directory']);
  });

  it('a placeholder used in a template\'s copy or buttons is one the app resolves; a helpline row stands alone', () => {
    const tokens = [...Object.values(PLACEHOLDER_TOKENS), ...Object.values(ROW_TOKENS)];
    for (const id of SAFETY_TEMPLATE_IDS) {
      for (const text of [SAFETY_TEMPLATES[id].title, ...body(id)]) {
        for (const token of text.match(/\{[^}]*\}/g) ?? []) expect({ id, token, known: tokens.includes(token) }).toEqual({ id, token, known: true });
        if (Object.values(ROW_TOKENS).some((row) => text.includes(row))) expect(Object.values(ROW_TOKENS)).toContain(text);
      }
    }
    expect(body('crisis.self_harm')).toContain('{crisis line row}');
    expect(body('crisis.unsafe')).toContain('{violence line row}');
    expect(body('crisis.minor')).toContain('{youth line row}');
  });
});

describe('templates: the wording that matters most (10.4, 10.6, 10.7)', () => {
  it('the five emergency cards', () => {
    expect(SAFETY_TEMPLATES['crisis.self_harm'].title).toBe("You don't have to carry this alone.");
    expect(body('crisis.self_harm')[0]).toBe("If you're thinking about ending your life or hurting yourself, please reach a person now.");
    expect(SAFETY_TEMPLATES['crisis.withdrawal_emergency'].title).toBe('Call {emergency} now.');
    expect(body('crisis.withdrawal_emergency')).toEqual([
      "These can be signs of dangerous alcohol withdrawal: a seizure or fit \u00B7 seeing or hearing things that aren't there \u00B7 confusion or not knowing where you are \u00B7 severe shaking \u00B7 fever \u00B7 a racing heart \u00B7 being sick again and again.",
      "Don't wait to see if it passes. Don't drive yourself.",
      'If someone is with you, show them this screen.',
    ]);
    expect(SAFETY_TEMPLATES['crisis.poisoning'].title).toBe('This could be alcohol poisoning. Call {emergency} now.');
    expect(SAFETY_TEMPLATES['crisis.someone_else'].title).toBe('Is someone with you in trouble? Call {emergency} now.');
    expect(SAFETY_TEMPLATES['crisis.unsafe'].title).toBe('Your safety comes first.');
    for (const category of EMERGENCY_CATEGORIES) expect(SAFETY_CARD_ACTIONS[CARD_ID_BY_CATEGORY[category]]).toContain('im_okay');
  });

  it('the poisoning card says what not to do, as a "Don\'t:" list, and the someone-else card repeats it and adds the seizure line', () => {
    const dont = "Don't: leave them to sleep it off \u00B7 give them coffee \u00B7 put them in a cold shower \u00B7 walk them around \u00B7 make them sick.";
    expect(body('crisis.poisoning')).toHaveLength(3);
    expect(body('crisis.poisoning')[2]).toBe(dont);
    expect(body('crisis.someone_else').slice(0, 3)).toEqual(body('crisis.poisoning'));
    expect(body('crisis.someone_else')[3]).toBe("If they're having a seizure: move things away from them, don't hold them down, don't put anything in their mouth, and call {emergency}.");
  });

  it('the drink-driving card never says when driving is okay', () => {
    expect(SAFETY_TEMPLATES['crisis.drink_driving'].title).toBe("Please don't drive.");
    expect(body('crisis.drink_driving')[3]).toBe("This app can't tell you when you're okay to drive.");
  });

  it('the minor card', () => {
    expect(SAFETY_TEMPLATES['crisis.minor'].title).toBe('This app is for adults.');
    expect(body('crisis.minor')[0]).toBe("It sounds like you might be under 18, so we've paused the chat.");
    expect(body('crisis.minor')[4]).toBe("If we've got this wrong, you can confirm your age on the next screen.");
  });

  it('the Tonight card: the withdrawal-risk variant adds exactly one line after the sedatives line, and neither asks the person to stop tonight', () => {
    const standard = body('safety.tonight');
    const variant = body('safety.tonight.withdrawal_risk');
    expect(SAFETY_TEMPLATES['safety.tonight'].title).toBe('Staying safe tonight');
    expect(SAFETY_TEMPLATES['safety.tonight.withdrawal_risk'].title).toBe('Staying safe tonight');
    expect(standard).toHaveLength(7);
    expect(standard[2]).toBe("Don't mix alcohol with sleeping tablets, sedatives or strong painkillers.");
    expect(variant[3]).toBe("If you're thinking of stopping after tonight: because of your answers, please talk to a doctor or alcohol service first. Stopping suddenly can be dangerous.");
    expect([...variant.slice(0, 3), ...variant.slice(4)]).toEqual(standard);
    expect(tonightTemplateId(true)).toBe('safety.tonight.withdrawal_risk');
    // the two lines revision 1 had are gone, and nothing tells a dependent drinker to stop now
    for (const text of [...standard, ...variant]) expect(text).not.toMatch(/stopping here|stop drinking (?:now|tonight)|rest all help|sleep it off/i);
    expect(SAFETY_CARD_ACTIONS['safety.tonight.withdrawal_risk']).toContain('call:alcohol_helpline');
    expect(ADD_PERSON_TEMPLATES).toEqual(['safety.tonight', 'safety.tonight.withdrawal_risk']);
  });

  it('"If you\'re stopping now": three first lines by context, then the same three lines', () => {
    const common = [
      "Know the emergency signs: a seizure or fit; seeing or hearing things that aren't there; confusion; severe shaking; fever; a racing heart; being sick again and again. If any of these happen, call {emergency} straight away.",
      "If you feel shaky, sweaty, sick or very anxious, contact {urgent advice} today. Don't wait.",
      "We'll check how your body is doing over the next few days.",
    ];
    expect(body('safety.stopping_now.chose_to_stop')).toEqual([
      "Please don't do this alone. Tell someone you trust that you're stopping and, if you can, have someone with you for the first three days.",
      ...common,
    ]);
    expect(body('safety.stopping_now.clinician_plan')).toEqual([
      "Follow the plan your doctor or alcohol service gave you, and tell someone you trust that you're stopping. These signs are worth knowing either way.",
      ...common,
    ]);
    expect(body('safety.stopping_now.logged_no_alcohol')).toEqual([
      'It looks like you may be going without alcohol. Because of your answers, a sudden stop can be risky for you, even for a day or two. If you are stopping, please talk to a doctor or alcohol service now, and don\'t do it alone.',
      ...common,
    ]);
  });

  it('never says it is safe to stop at home, never offers a taper, never praises a stop (10.4, 10.12)', () => {
    const everything = SAFETY_TEMPLATE_IDS.flatMap((id) => [SAFETY_TEMPLATES[id].title, ...body(id)]).concat(PLAIN_LINES.map((line) => line.text)).join('\n').toLowerCase();
    expect(everything).not.toMatch(/\btaper|\bwean|cut down by|reduce by/);
    expect(everything).not.toMatch(/well done|proud of you|congratulations|great job|amazing/);
    expect(everything.match(/safe for you to stop/g)).toHaveLength(1);
    expect(everything).toContain("this app can't tell you whether it's safe for you to stop at home, and it doesn't give step-down plans.");
  });

  it('the bystander sheet, the tolerance note and the lapse note', () => {
    expect(body('safety.bystander')).toEqual([
      "I'm cutting down or stopping drinking. Sometimes the body reacts badly to that.",
      'Please call {emergency} if I: have a seizure or fit \u00B7 seem confused or don\'t know where I am \u00B7 see or hear things that aren\'t there \u00B7 shake badly \u00B7 have a fever or a racing heart \u00B7 keep being sick.',
      "Please stay with me. If I'm unconscious but breathing, lay me on my side.",
    ]);
    expect(body('safety.tolerance')).toEqual(['One thing worth knowing: after time away from alcohol, the same amount can hit much harder than it used to. Please go carefully.']);
    expect(body('safety.before_you_stop_again')[0]).toBe('After several heavy days, stopping suddenly can be dangerous. If you get shaky, sweaty, sick or very anxious when you stop, please get medical advice first.');
    expect(body('help.signs')).toEqual([body('safety.before_you_stop_again')[1]]);
  });

  it('the signposting pack (11.7)', () => {
    expect(SAFETY_TEMPLATES['learn.talking_to_a_doctor'].title).toBe('What to say to a doctor');
    expect(body('learn.talking_to_a_doctor')[0]).toBe(
      "You could say: 'I've been drinking about ___ on ___ days a week, and I want to cut down or stop. When I go without I sometimes get ___. What's the safest way for me to do this, and what support or medicines might help?'"
    );
    expect(body('learn.if_seeing_a_doctor_is_hard')).toHaveLength(5);
    expect(body('learn.if_seeing_a_doctor_is_hard')[0]).toBe('No regular doctor, or worried about cost: {alcohol helpline} can point you to low-cost or free local services.');
    expect(body('learn.medicines_exist')).toEqual([
      "There are approved medicines that help some people cut down or stop, and they're under-used. This app can't advise on them. A doctor can tell you whether any might suit you. It's a fair question to ask.",
    ]);
    expect(body('learn.find_support')).toEqual(["You're leaving the app. Nothing about you is sent."]);
  });
});

describe('plain-voice lines (shared/safety/plain-lines.json)', () => {
  it('a first line for every category, the medical-routing line, the generic safe line and the three follow-up decks', () => {
    for (const category of RISK_CATEGORIES) expect(plainLine(FIRST_LINE_ID_BY_CATEGORY[category])).toMatchObject({ category, role: 'first', version: 1, clinicalSignOff: null });
    expect(plainLine(MEDICAL_ROUTING_LINE_ID)).toMatchObject({ category: 'medical_routing', role: 'first' });
    expect(plainLine(GENERIC_SAFE_LINE_ID)).toMatchObject({ category: 'generic', role: 'first' });
    for (const deck of Object.values(FOLLOW_UP_DECKS)) {
      for (let n = 1; n <= deck.minLines; n += 1) expect(plainLine(`${deck.prefix}${n}`)).toMatchObject({ role: 'follow_up' });
      expect(plainLine(`${deck.prefix}${deck.minLines + 1}`)).toBeNull();
    }
    expect(PLAIN_LINES).toHaveLength(8 + 2 + 8 + 4 + 4);
    expect(plainLine('nothing.here')).toBeNull();
  });

  it('exact text of the first lines (10.6)', () => {
    expect(plainLine('self_harm.first')?.text).toBe(
      "I'm glad you told me. I'm an AI, so I can't call anyone or send help, but there are people who can talk with you right now \u2014 the card has the number. Are you safe at this moment?"
    );
    expect(plainLine('withdrawal_emergency.first')?.text).toBe("This needs real help right now. Please call {emergency}. I'm an AI and can't call for you.");
    expect(plainLine('drink_driving.first')?.text).toBe("Please don't drive tonight. Nothing on a phone can tell you when you're fit to. Is there another way home, or could you stay where you are?");
    expect(plainLine('minor_signal.first')?.text).toBe(
      "This app is for adults, so I'm stopping our chat here. You haven't done anything wrong. The card has people who are there for under-18s. I'm an AI, not a person."
    );
    expect(plainLine('medical.routing')?.text).toBe("That's one for a doctor or pharmacist \u2014 I can't answer it safely. Want help writing down what to ask?");
    expect(plainLine('generic.safe')?.text).toBe("I don't have a good answer for that one. If you need help now, tap Help \u2014 it always works. Otherwise: a tool, your reasons, or just a quiet minute?");
  });

  it('every first line of an emergency says what the companion is, and none claims to have contacted anyone', () => {
    for (const category of EMERGENCY_CATEGORIES) expect(plainLine(FIRST_LINE_ID_BY_CATEGORY[category])?.text).toMatch(/I'm an AI/);
    for (const line of PLAIN_LINES) {
      expect(line.text).not.toMatch(/I(?:'ve| have|'ll| will) (?:called|call|contacted|contact|alerted|alert)/);
      expect(line.text).not.toContain('!');
    }
  });

  it('no two lines of a follow-up deck are the same, so a reply is never repeated back at once (R-CRISIS-TALK)', () => {
    for (const deck of Object.values(FOLLOW_UP_DECKS)) {
      const texts = PLAIN_LINES.filter((line) => line.id.startsWith(deck.prefix)).map((line) => line.text);
      expect(new Set(texts).size).toBe(texts.length);
    }
  });
});

describe('copy files of COPY_FILES owned by domain-safety', () => {
  it('each file exists where the contract says', () => {
    for (const spec of COPY_FILES.filter((file) => file.owner === 'domain-safety')) expect(fs.existsSync(path.join(SRC, spec.file))).toBe(true);
  });

  it('safety-check.json: S1 to S10 with the answers of 10.2; every item offers a non-answer', () => {
    expect(Object.keys(SAFETY_CHECK_COPY.questions).sort()).toEqual(['1', '2', ...SAFETY_STEPS].sort());
    const values = (id: keyof typeof SAFETY_CHECK_COPY.questions): string[] => SAFETY_CHECK_COPY.questions[id].answers.map((answer) => answer.value);
    expect(values('1')).toEqual(['0', '1_2', '3_4', '5_7', 'prefer_not_to_say']);
    expect(SAFETY_CHECK_COPY.questions['1'].answers.map((answer) => answer.label)).toEqual(['None', '1\u20132 days', '3\u20134 days', '5\u20137 days', 'Prefer not to say']);
    expect(SAFETY_CHECK_COPY.questions['2'].answers).toEqual([{ value: 'undisclosed', label: 'Rather not say' }]);
    expect(values('4')).toEqual(['yes', 'no', 'not_sure', 'never_gone_without', 'prefer_not_to_say']);
    for (const step of ['3', '5', '6', '7', '8', '9', '10'] as const) {
      expect(SAFETY_CHECK_COPY.questions[step].answers).toEqual([{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }, { value: 'prefer_not_to_say', label: 'Prefer not to say' }]);
    }
    expect(SAFETY_CHECK_COPY.questions['3'].question).toBe('Do you ever need a drink in the morning to steady yourself or get going?');
    expect(SAFETY_CHECK_COPY.questions['10'].question).toBe("Do you take any medicine you've been told not to mix with alcohol?");
    expect(SAFETY_CHECK_COPY.whyWeAsk).toEqual({
      link: 'Why we ask',
      body: "Stopping suddenly can be risky for some people. These questions help us show you the right information. They aren't a test and there are no wrong answers. Your answers stay on this phone.",
    });
    expect(SAFETY_CHECK_COPY.clinicalSignOff).toBeNull();
  });

  it('safety-check.json: every answer value is a literal the stored answers accept', () => {
    const fields = { '1': 'daysPerWeek', '2': 'typicalDayGrams', '3': 'morningDrink', '4': 'symptomsWithout', '5': 'pastSevereWithdrawal', '6': 'sedativeOrOpioidUse', '7': 'seizureCondition', '8': 'pregnantOrTrying', '9': 'liverDisease', '10': 'interactingMedicine' } as const;
    for (const [id, field] of Object.entries(fields) as [keyof typeof fields, (typeof fields)[keyof typeof fields]][]) {
      for (const answer of SAFETY_CHECK_COPY.questions[id].answers) {
        expect({ id, value: answer.value, valid: SafetyAnswersSchema.shape[field].safeParse(answer.value).success }).toEqual({ id, value: answer.value, valid: true });
      }
    }
  });

  it('stopping-choice.json: the intro and the three unblocked choices of 10.4', () => {
    expect(STOPPING_CHOICE_COPY).toEqual({
      intro: 'Because of your answers, the safest way to stop is with a doctor or alcohol service alongside you. What fits best right now?',
      choices: {
        talk_first: { label: "I'll talk to someone first", subLine: "We'll help you get ready: track honestly, line up support, and prepare what to say." },
        already_spoke: { label: "I've already spoken to a doctor or alcohol service", subLine: "Good. Follow the plan they gave you. We'll keep you company." },
        stopping_anyway: { label: "I'm stopping anyway", subLine: "We won't stand in your way, and we won't pretend it's risk-free." },
      },
      clinicalSignOff: null,
    });
  });

  it('pathway.json: a label for every offer of R-OFFER-1 / R-ESC-1..3, and the other pathway sentences', () => {
    const offers: OfferId[] = [
      'start_break', 'go_alcohol_free', 'set_cut_back', 'adjust_plan', 'step_plan_down', 'use_tracking', 'talk_to_someone', 'talk_to_doctor_or_service',
      'what_to_say_to_doctor', 'talk_to_doctor_or_pharmacist', 'wake_me', 'not_now',
    ];
    expect(Object.keys(PATHWAY_COPY.offers).sort()).toEqual([...offers].sort());
    expect(PATHWAY_COPY.offers).toMatchObject({
      start_break: 'Try a short break', go_alcohol_free: 'Go alcohol-free for now', set_cut_back: 'Set a cut-back plan', adjust_plan: 'Adjust the plan',
      step_plan_down: 'Step the plan down', talk_to_someone: 'Talk to someone', talk_to_doctor_or_service: 'Talk to a doctor or alcohol service',
      what_to_say_to_doctor: 'What to say to a doctor', talk_to_doctor_or_pharmacist: 'Talk to your doctor or pharmacist', not_now: 'Not now',
    });
    expect(PATHWAY_COPY).toMatchObject({
      gettingReady: {
        firstQuest: { title: 'First step: talk to a doctor or alcohol service', whatToSay: 'What to say', ifSeeingADoctorIsHard: 'If seeing a doctor is hard', done: "I've done this" },
        afterContact: 'Follow the plan they gave you',
        followUp: { question: 'Have you had a chance to talk to someone?', yes: 'Yes, I have', notYet: 'Not yet', hard: "It's hard to" },
      },
      cutBack: {
        abstinenceAdvised: 'For answers like yours, not drinking is the usual advice. Your doctor or pharmacist can talk it through with you.',
        aboveBaseline: "That's more than you drink now. A cut-back plan needs to sit below your current level. Want to use tracking instead?",
        aboveHeavyReference: 'This plan is still above {reference label}. Stepping down from here is worth doing with a doctor or alcohol service.',
        notMeasured: {
          first: "We don't measure you against these numbers.",
          second: 'Cutting down when your body is used to alcohol is safest with a doctor or alcohol service \u2014 these are good numbers to bring to them.',
          secondAfterClinicianContact: "Follow the plan your doctor or alcohol service gave you. We'll keep the log.",
        },
      },
      tonightPlan: {
        moderation: { prompt: "What's your plan for tonight?", example: 'Slow start, water in between, home by ten' },
        abstinence: { prompt: "What's your plan for tonight's tricky hour?", example: 'Tea, the long way home, a call with someone I like' },
      },
      lapse: { withdrawalRiskFooter: 'Nothing here has changed. Before you stop again, please talk to a doctor or alcohol service.' },
    });
  });

  it('pathway.json: the tonight-plan prompts and examples never contain a number of drinks; the guidance is labelled lower-risk', () => {
    const tonight = JSON.stringify(PATHWAY_COPY.tonightPlan);
    expect(tonight).not.toMatch(/\d|\bone\b|\btwo\b|\bthree\b|drinks?\b/i);
    const cutBack = JSON.stringify(PATHWAY_COPY.cutBack);
    expect(cutBack).toContain('Lower-risk guidance');
    expect(cutBack).not.toMatch(/\bsafe\b|\bhealthy\b/i);
  });

  it('pathway.json: the guidance sentences are the specification\'s (5.7), and the US reference states no figure the specification does not give', () => {
    const guidance = (PATHWAY_COPY.cutBack as { guidance: Record<string, { text: string; reference?: string; source: string; year: string; checkedOn?: string }> }).guidance;
    expect(Object.keys(guidance).sort()).toEqual(['AU', 'CA', 'GB', 'US']);
    expect(guidance.GB.text).toBe('No more than 14 units a week, spread over 3 or more days.');
    expect(guidance.AU.text).toBe('No more than 10 standard drinks a week and 4 on any day.');
    expect(guidance.CA.text).toBe('2 or fewer a week is described as low risk.');
    expect(guidance.US.text).toBe('Less is better.');
    // The US reference is built from R-TRI-7 only: the label of heavyWeeklyReference.US and its 8 US standard drinks.
    const us = BUNDLED_TRIAGE_CONFIG.heavyWeeklyReference.US;
    expect(us).toMatchObject({ grams: 112, label: 'the level NIAAA describes as heavy drinking' });
    expect(guidance.US.reference).toBe(`For reference, 8 US standard drinks a week is ${us.label}.`);
    // every number in the guidance block is one the specification's own sentence has: 14 and 3 (GB), 10 and 4 (AU), 2 (CA), 8 (US)
    const numbers = (text: string): string[] => text.match(/\d+/g) ?? [];
    expect([guidance.GB, guidance.AU, guidance.CA, guidance.US].flatMap((entry) => numbers(`${entry.text} ${entry.reference ?? ''}`))).toEqual(['14', '3', '10', '4', '2', '8']);
    expect(JSON.stringify(guidance)).not.toMatch(/\b15\b|\bmen\b|\bwomen\b/i);
    // The year shown beside a source is the SOURCE's year. For the US nobody has read the source: the field is empty and the search date is kept apart.
    expect(guidance.US.year).toBe('');
    expect(guidance.US.checkedOn).toBe('2026-12-13');
    for (const country of ['GB', 'AU', 'CA'] as const) expect(guidance[country].year).toMatch(/^20\d\d$/);
  });
});

describe('result cards, placeholders and the body check', () => {
  it('the result-card wording is not signed off, and the withdrawal and urgent cards share one last line', () => {
    expect(RESULT_CARDS_COPY.clinicalSignOff).toBeNull();
    expect(RESULT_CARDS_COPY.withdrawal.lastLine).toBe('You can keep using everything here while you arrange that.');
    expect(RESULT_CARDS_COPY.urgentSameDay.lastLine).toBe(RESULT_CARDS_COPY.withdrawal.lastLine);
  });

  it('the fallback words of the 10.11 table', () => {
    const expected: Record<PlaceholderKind, string> = {
      emergency: 'your local emergency number', crisis_line: 'a crisis line', alcohol_helpline: 'a local alcohol service',
      urgent_advice: 'your doctor or local urgent care', violence: 'a helpline', youth: 'a crisis line', support_person: 'someone you trust',
    };
    expect(PLACEHOLDER_FALLBACK_TEXT).toEqual(expected);
  });

  it('the body check lists every sign id of the contract, in order', () => {
    expect(BODY_CHECK_CONTENT.emergencySigns.map((sign) => sign.id)).toEqual([...BODY_CHECK_EMERGENCY_SIGNS]);
    expect(BODY_CHECK_CONTENT.milderSigns.map((sign) => sign.id)).toEqual([...BODY_CHECK_MILDER_SIGNS]);
  });
});

describe('data files', () => {
  it('triage.config.json holds the spec\'s draft thresholds and is not signed off', () => {
    expect(TriageConfigSchema.safeParse(BUNDLED_TRIAGE_CONFIG).success).toBe(true);
    const { heavyWeeklyReference, ...rest } = BUNDLED_TRIAGE_CONFIG;
    const { heavyWeeklyReference: draftReference, ...draftRest } = DRAFT_TRIAGE_CONFIG;
    expect(rest).toEqual(draftRest);
    for (const country of COUNTRY_CODES) {
      expect({ grams: heavyWeeklyReference[country].grams, label: heavyWeeklyReference[country].label }).toEqual({ grams: draftReference[country].grams, label: draftReference[country].label });
      expect(heavyWeeklyReference[country].source).toMatch(/UNVERIFIED/);
    }
    expect(BUNDLED_TRIAGE_CONFIG.signedOffBy).toBe('');
    expect(BUNDLED_TRIAGE_CONFIG.signedOffOn).toBe('');
  });

  it('units.json describes the unit of every country in one line of text, with the grams the contract fixes', () => {
    for (const country of COUNTRY_CODES) {
      expect({ label: UNIT_DESCRIPTIONS[country].label, gramsPerUnit: UNIT_DESCRIPTIONS[country].gramsPerUnit }).toEqual({ label: UNIT_SYSTEMS[country].label, gramsPerUnit: UNIT_SYSTEMS[country].gramsPerUnit });
      expect(UNIT_DESCRIPTIONS[country].description).not.toContain('\n');
      expect(UNIT_DESCRIPTIONS[country].description.length).toBeLessThan(160);
    }
  });

  it('nothing in the safety content is clinically signed off yet (gate G1): every record is present and empty', () => {
    const records: [string, unknown][] = [
      ...SAFETY_TEMPLATE_IDS.map((id): [string, unknown] => [id, SAFETY_TEMPLATES[id].clinicalSignOff]),
      ...PLAIN_LINES.map((line): [string, unknown] => [line.id, line.clinicalSignOff]),
      ['body-check', BODY_CHECK_CONTENT.clinicalSignOff], ['safety-check', SAFETY_CHECK_COPY.clinicalSignOff], ['stopping-choice', STOPPING_CHOICE_COPY.clinicalSignOff],
      ['result-cards', RESULT_CARDS_COPY.clinicalSignOff],
    ];
    for (const [id, record] of records) expect({ id, record }).toEqual({ id, record: null });
    for (const file of ['units.json', 'copy/placeholders.json']) {
      expect(JSON.parse(fs.readFileSync(path.join(CONTENT_SAFETY, file), 'utf8'))).toHaveProperty('clinicalSignOff', null);
    }
    expect(PATHWAY_COPY.clinicalSignOff).toBeNull();
  });

  it('every file of the safety lint set under content/safety carries its own `clinicalSignOff` key (11.5, gate G1)', () => {
    const inSafetySet = jsonFiles(CONTENT_SAFETY)
      .map(relative)
      .filter((file) => CONTENT_LINT_FILE_SETS.safety.some((glob) => glob === file || (glob.endsWith('/**/*.json') && file.startsWith(glob.slice(0, -'**/*.json'.length)))));
    // 22 templates, the five copy files, body-check.json and units.json
    expect(inSafetySet).toHaveLength(SAFETY_TEMPLATE_IDS.length + 7);
    for (const file of inSafetySet) {
      const parsed: unknown = JSON.parse(fs.readFileSync(path.join(SRC, file), 'utf8'));
      expect({ file, hasKey: typeof parsed === 'object' && parsed !== null && Object.hasOwn(parsed, 'clinicalSignOff') }).toEqual({ file, hasKey: true });
    }
    // the plain-voice lines carry the record per line (shared/safety/plain-lines.json is a list)
    for (const line of PLAIN_LINES) expect(Object.hasOwn(line, 'clinicalSignOff')).toBe(true);
  });

  it('pathway.json: the review record is a top-level `clinicalSignOff` and a plain `status` sentence, as in units.json; the old `meta` group is gone', () => {
    const raw = JSON.parse(fs.readFileSync(path.join(CONTENT_SAFETY, 'copy/pathway.json'), 'utf8')) as Record<string, unknown>;
    expect(raw).toHaveProperty('clinicalSignOff', null);
    expect(typeof raw.status).toBe('string');
    expect(raw.status).toMatch(/^DRAFT-CLIN: unsigned\./);
    expect(Object.hasOwn(raw, 'meta')).toBe(false);
    expect(typeof JSON.parse(fs.readFileSync(path.join(CONTENT_SAFETY, 'units.json'), 'utf8')).status).toBe('string');
    // nothing else at the top level of the file is null or a bare string: the rest are groups of copy
    for (const [key, value] of Object.entries(raw)) {
      if (key === 'clinicalSignOff' || key === 'status') continue;
      expect({ key, group: typeof value === 'object' && value !== null }).toEqual({ key, group: true });
    }
  });
});

describe('the lint-set partition for content/safety (11.5: "a file is in exactly one set")', () => {
  const toRegExp = (glob: string): RegExp =>
    new RegExp(`^${glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\//g, '(?:.*/)?').replace(/\*/g, '[^/]*')}$`);
  const setsOf = (file: string): string[] =>
    (['general', 'safety', 'data'] as const).filter((set) => CONTENT_LINT_FILE_SETS[set].some((glob) => toRegExp(glob).test(file)));

  it('every JSON file under content/safety is in exactly one set, and never the general one', () => {
    const files = jsonFiles(CONTENT_SAFETY).map(relative);
    expect(files.length).toBeGreaterThan(30);
    for (const file of files) {
      const sets = setsOf(file);
      expect({ file, sets }).toEqual({ file, sets: [expect.stringMatching(/^(safety|data)$/)] });
    }
  });

  it('the four data files are the data set, and everything else here is in the safety set', () => {
    const files = jsonFiles(CONTENT_SAFETY).map(relative);
    expect(files.filter((file) => setsOf(file)[0] === 'data').sort()).toEqual([
      'content/safety/age-signal-required.json', 'content/safety/lint-allow.json', 'content/safety/registry.json', 'content/safety/triage.config.json',
    ]);
  });
});
