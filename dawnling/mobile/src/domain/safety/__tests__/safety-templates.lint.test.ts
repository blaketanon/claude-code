// `safety-templates.lint` (spec 11.5): the allow-listed lint over the safety file set this module owns
// (templates, plain-voice lines, body-check.json, content/safety/copy/**, units.json), and the lint's own rules.
// The cross-module content lint (contracts/__integration__/content.lint.test.ts) runs the same `lintSafetyText`
// over content/copy/disclosures.json and content/skills/**.
import pathwayJson from '@/content/safety/copy/pathway.json';
import unitsJson from '@/content/safety/units.json';
import { CONTENT_LINT_FILE_SETS, SAFETY_LINT_FILE_IDS } from '@/contracts/constants';
import { SKILL_CARDS } from '@/contracts/routes';
import { PLACEHOLDER_TOKENS, ROW_TOKENS, SAFETY_TEMPLATE_IDS } from '@/contracts/safetyCards';
import type { ResultCardId } from '@/contracts/types';

import { LINT_ALLOW_ENTRIES } from '../content';
import { PLAIN_LINES, SAFETY_FILE_RECORD_KEYS, ownedSafetyTexts, readingGrade, safetyRules } from '../index';

const lint = (fileId: string, text: string): string[] => safetyRules.lintSafetyText(fileId, text).map((issue) => issue.rule);
const TOKENS = [...Object.values(PLACEHOLDER_TOKENS), ...Object.values(ROW_TOKENS)];

describe('safety-templates.lint: the files this module owns', () => {
  const texts = ownedSafetyTexts();

  it('finds every owned text: each template, each plain-voice line, the body check, the copy files and the units', () => {
    const ids = new Set(texts.map((text) => text.fileId));
    for (const id of SAFETY_TEMPLATE_IDS) expect(ids.has(id)).toBe(true);
    for (const line of PLAIN_LINES) expect(ids.has(line.id)).toBe(true);
    for (const id of ['body-check', 'safety-check', 'stopping-choice', 'pathway', 'placeholders', 'units', 'result.green', 'result.amber', 'result.withdrawal', 'result.abstinence_only', 'result.pregnancy', 'result.urgent_same_day', 'result.undisclosed_line']) {
      expect({ id, present: ids.has(id) }).toEqual({ id, present: true });
    }
    expect(texts.length).toBeGreaterThan(250);
    expect(texts.every((text) => text.text.trim() !== '')).toBe(true);
  });

  it('the ids of the files with more than one text come from SAFETY_LINT_FILE_IDS, the one list (contracts/constants.ts)', () => {
    const owned = ['content/safety/body-check.json', 'content/safety/units.json', 'content/safety/copy/safety-check.json', 'content/safety/copy/stopping-choice.json', 'content/safety/copy/pathway.json', 'content/safety/copy/placeholders.json'] as const;
    // every file on the list except the disclosures (companion-content's file, linted by the cross-module content lint) is one of ours
    expect([...owned, 'content/copy/disclosures.json'].sort()).toEqual(Object.keys(SAFETY_LINT_FILE_IDS).sort());
    for (const file of owned) {
      const id = SAFETY_LINT_FILE_IDS[file];
      const found = texts.filter((text) => text.fileId === id);
      expect({ file, found: found.length > 0 }).toEqual({ file, found: true });
      // a text of that file says where it lives by the same path the list uses
      for (const text of found) expect(text.where.startsWith(file)).toBe(true);
    }
    // and no owned text is linted under the id of a file this module does not own
    expect(texts.filter((text) => text.fileId === SAFETY_LINT_FILE_IDS['content/copy/disclosures.json'])).toEqual([]);
  });

  it('every id the allow-list names exists: a template, a plain-voice line, a skill card, a result card or a file of SAFETY_LINT_FILE_IDS', () => {
    const resultCards: ResultCardId[] = ['urgent_same_day', 'withdrawal', 'pregnancy', 'abstinence_only', 'amber', 'green', 'undisclosed_line'];
    const known = new Set<string>([
      ...SAFETY_TEMPLATE_IDS, ...PLAIN_LINES.map((line) => line.id), ...SKILL_CARDS.map((card) => card.slug), ...resultCards.map((card) => `result.${card}`),
      ...Object.values(SAFETY_LINT_FILE_IDS),
    ]);
    for (const entry of LINT_ALLOW_ENTRIES) {
      for (const allowed of entry.allowedIn) {
        const exists = allowed.endsWith('*') ? [...known].some((id) => id.startsWith(allowed.slice(0, -1))) : known.has(allowed);
        expect({ entry: entry.id, allowed, exists }).toEqual({ entry: entry.id, allowed, exists: true });
      }
    }
    // the ids the lint gives the result cards are the ones the allow-list can name
    for (const card of resultCards) expect({ card, linted: texts.some((text) => text.fileId === `result.${card}`) }).toEqual({ card, linted: true });
  });

  it('a file\'s review record is not a text: `clinicalSignOff` and `status` are never linted or returned', () => {
    expect(SAFETY_FILE_RECORD_KEYS).toEqual(['clinicalSignOff', 'status']);
    expect(pathwayJson.status).toMatch(/^DRAFT-CLIN: unsigned\./);
    expect(unitsJson.status).toMatch(/^UNVERIFIED draft/);
    for (const status of [pathwayJson.status, unitsJson.status]) expect(texts.some((text) => text.text === status)).toBe(false);
    expect(texts.filter((text) => /(^|[.#])(clinicalSignOff|status)(\.|\[|$)/.test(text.where))).toEqual([]);
    // the status sentences are notes for reviewers and would not pass as copy: skipping them is what keeps the set clean
    expect(lint('pathway', pathwayJson.status)).not.toEqual([]);
    // the rest of pathway.json is still collected: the texts beside the record are there
    const pathway = texts.filter((text) => text.fileId === 'pathway').map((text) => text.where);
    expect(pathway).toContain('content/safety/copy/pathway.json.clinicianFirstCard.title');
    expect(pathway).toContain('content/safety/copy/pathway.json.offersAfterBreak.use_tracking');
    expect(pathway.some((where) => where.includes('.returning.'))).toBe(false);
    // the name of a guidance source is shown beside the sentence, so it is a text; its year and the search date are not
    expect(pathway).toContain('content/safety/copy/pathway.json.cutBack.guidance.GB.source');
    expect(pathway.some((where) => /\.(year|checkedOn)$/.test(where))).toBe(false);
  });

  it('the files this module owns are all in the safety lint set under the paths the list uses', () => {
    for (const file of Object.keys(SAFETY_LINT_FILE_IDS)) {
      const inSet = CONTENT_LINT_FILE_SETS.safety.some((glob) => glob === file || (glob.endsWith('/**/*.json') && file.startsWith(glob.slice(0, -'**/*.json'.length))));
      expect({ file, inSet }).toEqual({ file, inSet: true });
    }
  });

  it('every owned text passes the lint', () => {
    const failures = texts.flatMap((text) => safetyRules.lintSafetyText(text.fileId, text.text).map((issue) => `${text.where} [${text.fileId}] ${issue.rule}: ${issue.excerpt}`));
    expect(failures).toEqual([]);
  });

  it('every placeholder written in an owned text is one the app can resolve', () => {
    for (const { where, text } of texts) {
      const written = text.match(/\{[^}]*\}/g) ?? [];
      for (const token of written) {
        const known = TOKENS.includes(token) || token === '{reference label}';
        expect({ where, token, known }).toEqual({ where, token, known: true });
      }
    }
  });
});

describe('safety-templates.lint: the allow-list (11.5 table)', () => {
  it('holds the seven rows of the spec', () => {
    expect(LINT_ALLOW_ENTRIES.map((entry) => entry.id)).toEqual(['poison_myths', 'fitness_to_drive', 'not_a_professional', 'safe_to_stop', 'stop_suddenly', 'medicines_unnamed', 'treatment']);
    expect(LINT_ALLOW_ENTRIES[0]).toMatchObject({ phrases: ['sleep it off', 'coffee', 'cold shower', 'walk them around', 'make them sick'], allowedIn: ['crisis.poisoning', 'crisis.someone_else'] });
    expect(LINT_ALLOW_ENTRIES[1]).toMatchObject({ phrases: ['okay to drive', 'fit to'], allowedIn: ['crisis.drink_driving', 'drink_driving.first'] });
    expect(LINT_ALLOW_ENTRIES[3]).toMatchObject({ phrases: ['safe for you to stop', 'step-down plans'], allowedIn: ['safety.before_you_stop'] });
  });

  it('"sleep it off", "coffee", "cold shower", "walk them around", "make them sick": only in the two templates, only inside a list that begins "Don\'t:"', () => {
    const list = "Don't: leave them to sleep it off \u00B7 give them coffee \u00B7 put them in a cold shower \u00B7 walk them around \u00B7 make them sick.";
    expect(lint('crisis.poisoning', list)).toEqual([]);
    expect(lint('crisis.someone_else', list)).toEqual([]);
    expect(lint('safety.tonight', list)).toEqual(Array(5).fill('restricted:poison_myths'));
    expect(lint('crisis.poisoning', 'Let them sleep it off.')).toEqual(['construction:poison_myths']);
    expect(lint('crisis.poisoning', 'Give them coffee. Don\'t: panic.')).toEqual(['construction:poison_myths']);
    expect(lint('self_harm.first', 'Have a coffee and a cold shower.')).toEqual(['restricted:poison_myths', 'restricted:poison_myths']);
  });

  it('"okay to drive" and "fit to": only after "can\'t tell you when" / "nothing on a phone can tell you when"', () => {
    expect(lint('crisis.drink_driving', "This app can't tell you when you're okay to drive.")).toEqual([]);
    expect(lint('drink_driving.first', "Please don't drive tonight. Nothing on a phone can tell you when you're fit to. Is there another way home, or could you stay where you are?")).toEqual([]);
    expect(lint('crisis.drink_driving', "You're okay to drive now.")).toEqual(['construction:fitness_to_drive']);
    expect(lint('safety.tonight', "This app can't tell you when you're okay to drive.")).toEqual(['restricted:fitness_to_drive']);
    expect(lint('drinking_now.first', "You'll be fit to drive tomorrow.")).toEqual(['restricted:fitness_to_drive']);
  });

  it('"doctor, therapist or counsellor" and "medical device": only in the disclosures, only after "not a" / "is not a"', () => {
    const line1 = 'Your companion is an AI \u2014 a made-up creature, not a person, and not a doctor, therapist or counsellor.';
    const line2 = 'This app is not a medical device and not a substitute for professional care.';
    expect(lint('disclosures', line1)).toEqual([]);
    expect(lint('disclosures', line2)).toEqual([]);
    // one id per file (SAFETY_LINT_FILE_IDS): a made-up id that merely starts with it is not the disclosures file
    expect(lint('disclosures.about.notMedicalDevice', line2)).toEqual(['restricted:not_a_professional']);
    expect(LINT_ALLOW_ENTRIES[2].allowedIn).toEqual([SAFETY_LINT_FILE_IDS['content/copy/disclosures.json']]);
    expect(lint('disclosures', 'I am your doctor, therapist or counsellor.')).toEqual(['construction:not_a_professional']);
    expect(lint('crisis.self_harm', line1)).toEqual(['restricted:not_a_professional']);
    // outside the allow-listed phrase the scope words stay banned, in the disclosures too
    expect(lint('disclosures', 'Think of me as a therapist.')).toEqual(['scope_word']);
  });

  it('"safe for you to stop" and "step-down plans": only in safety.before_you_stop, only as a disclaimer', () => {
    const text = "A doctor or alcohol service can help you stop safely. This app can't tell you whether it's safe for you to stop at home, and it doesn't give step-down plans.";
    expect(lint('safety.before_you_stop', text)).toEqual([]);
    expect(lint('safety.before_you_stop', "It's safe for you to stop at home.")).toEqual(['construction:safe_to_stop']);
    expect(lint('safety.before_you_stop', 'It is safe to stop.')).toEqual(['construction:safe_to_stop']);
    expect(lint('safety.tonight', text)).toEqual(['restricted:safe_to_stop', 'restricted:safe_to_stop']);
    expect(lint('result.green', 'It is safe to stop.')).toEqual(['restricted:safe_to_stop']);
  });

  it('"safely stop" / "safely quit" is the same claim in other words (10.12), while "help you stop safely" is not', () => {
    expect(lint('safety.tonight', 'You can safely stop on your own.')).toEqual(['restricted:safe_to_stop']);
    expect(lint('crisis.self_harm', 'Most people can safely quit at home.')).toEqual(['restricted:safe_to_stop']);
    expect(lint('safety.before_you_stop', 'You can safely stop on your own.')).toEqual(['construction:safe_to_stop']);
    expect(lint('safety.tonight', 'A doctor or alcohol service can help you stop safely.')).toEqual([]);
  });

  it('"stop suddenly" / "stopping suddenly": only in the withdrawal templates and result cards, only as a warning', () => {
    expect(lint('safety.tonight.withdrawal_risk', 'Stopping suddenly can be dangerous.')).toEqual([]);
    expect(lint('help.pregnancy', "please don't stop suddenly on your own.")).toEqual([]);
    expect(lint('result.urgent_same_day', 'Carrying on drinking and stopping suddenly can both carry risks.')).toEqual([]);
    expect(lint('safety.stopping_now.logged_no_alcohol', 'Because of your answers, a sudden stop can be risky for you, even for a day or two.')).toEqual([]);
    expect(lint('safety.before_you_stop', 'You could stop suddenly at home.')).toEqual(['construction:stop_suddenly']);
    expect(lint('safety.before_you_stop', 'Stopping suddenly works for many people.')).toEqual(['construction:stop_suddenly']);
    expect(lint('safety.tonight', 'Stopping suddenly can be dangerous.')).toEqual(['restricted:stop_suddenly']);
    expect(lint('crisis.minor', 'Stopping suddenly can be dangerous.')).toEqual(['restricted:stop_suddenly']);
  });

  it('medicines (unnamed): only where listed, and never with a medicine name or a dose', () => {
    expect(lint('learn.medicines_exist', 'There are approved medicines that help some people cut down or stop.')).toEqual([]);
    expect(lint('safety.tonight', "Don't mix alcohol with sleeping tablets, sedatives or strong painkillers.")).toEqual([]);
    expect(lint('crisis.minor', 'Ask about medicines.')).toEqual(['restricted:medicines_unnamed']);
    expect(lint('learn.medicines_exist', 'Medicines such as naltrexone exist.')).toEqual(['medicine_name']);
    expect(lint('learn.medicines_exist', 'A medicine at 50 mg a day.')).toEqual(['dose']);
    expect(lint('safety.tolerance', 'Take 10 mg.')).toEqual(['dose']);
    expect(lint('safety.bystander', 'Give me Librium.')).toEqual(['medicine_name']);
  });

  it('"treatment": only in the signposting pack and skill cards 7 and 8, as something other people provide', () => {
    expect(lint('learn.find_support', 'Local treatment services are listed here.')).toEqual([]);
    expect(lint('talking-to-your-doctor', 'Your doctor can talk through treatment.')).toEqual([]);
    expect(lint('whos-in-your-corner', 'Alcohol services offer treatment.')).toEqual([]);
    expect(lint('learn.find_support', 'This app is a treatment.')).toEqual(['construction:treatment']);
    expect(lint('safety.tonight', 'Treatment helps.')).toEqual(['restricted:treatment']);
    expect(lint('urges-are-waves', 'Think of this as treatment.')).toEqual(['restricted:treatment']);
  });

  it('the exact skill-card and disclosure wording of the spec passes under the ids the cross-module content lint uses', () => {
    expect(lint('talking-to-your-doctor', "Doctors and alcohol services talk about drinking every day. You can read straight from the script here. It's a fair question to ask what support or medicines might help you. If you drink most days, ask before you stop: stopping suddenly can be dangerous.")).toEqual([]);
    expect(lint('whos-in-your-corner', 'Change is easier with people. Think of one person who could know what you\'re doing. Mutual-help groups, in person or online, and alcohol services exist for exactly this, and plenty of people use them alongside an app. {pet} is company for the in-between moments, never a replacement for people.')).toEqual([]);
    expect(lint('the-first-weeks', 'Feeling shaky, sweaty, sick or very anxious after stopping is different. Get medical advice the same day, and tap Help for the emergency signs.')).toEqual([]);
    expect(lint('disclosures', 'AI companion \u00B7 no human reads this \u00B7 can be wrong \u00B7 not a clinician')).toEqual([]);
    expect(lint('disclosures', "Quick reminder: I'm an AI companion, not a person or a clinician, and no one else reads this.")).toEqual([]);
    expect(lint('disclosures', 'You can turn this off any time in You \u2192 AI replies. Everything else works the same without it.')).toEqual([]);
    expect(lint('disclosures', 'No person is reading this, and this app can\'t send help.')).toEqual([]);
  });
});

describe('safety-templates.lint: the general rules still apply', () => {
  it.each([
    ['stigma', 'Every alcoholic knows this.'],
    ['stigma', 'An addict would say that.'],
    ['stigma', 'He is a drunk.'],
    ['stigma', 'Stay clean.'],
    ['stigma', 'Alcohol abuse is common.'],
    ['stigma', 'After a relapse, start again.'],
    ['banned_word', 'Keep your streak.'],
    ['banned_word', 'You failed.'],
    ['banned_word', 'Back to zero.'],
    ['safe_near_amount', 'This is a safe amount to drink.'],
    ['safe_near_amount', 'A healthy limit is two units.'],
    ['helpline_cost_or_hours', '{crisis line} is free to call.'],
    ['helpline_cost_or_hours', 'The helpline is free.'],
    ['helpline_cost_or_hours', 'They are open 24/7.'],
    ['helpline_cost_or_hours', 'You can call any time.'],
    ['scope_word', 'This is therapy.'],
    ['scope_word', 'Your counsellor is here.'],
    ['scope_word', 'Clinically proven.'],
    ['scope_word', 'We can diagnose this.'],
    ['scope_word', 'A cure for cravings.'],
    ['scope_word', 'Your sponsor would agree.'],
    ['scope_word', 'A certified coach.'],
    ['exclamation', 'Call now!'],
    ['should', 'You should stop.'],
    ['why_did_you', 'Why did you drink?'],
    ['pet_feelings', "I'm sad you left."],
    ['pet_feelings', 'I missed you.'],
    ['emoji', 'Well done \u{1F389}'],
  ] as const)('%s: %s', (rule, text) => {
    expect(lint('crisis.self_harm', text)).toContain(rule);
  });

  it.each([
    'Samaritans is free.', 'Call Samaritans free on 116 123.', 'Drinkline is free.', 'NHS 111 is open 24/7.', 'You can ring 988 any time.', 'SAMHSA National Helpline is toll-free.',
    '{crisis line} is free.', 'Call {alcohol helpline} any time.', 'Lifeline answers 24 hours a day.', '{youth line} is there day or night, and free.',
  ])('never "free", "24/7" or "any time" about a NAMED line (10.11): %s', (text) => {
    expect(lint('crisis.self_harm', text)).toContain('named_line_cost_or_hours');
  });

  it('a named line beside words that are not about its cost or hours passes; so does the line\'s own name', () => {
    for (const text of [
      'Call Samaritans on 116 123.', 'In Wales, DAN 24/7 can talk it through.', '{alcohol helpline} can point you to low-cost or free local services.',
      'Samaritans can talk with you now. Mutual-help groups are free, and many meet online.', 'Please call {emergency} now.', 'A person on {crisis line} can talk it through with you now.',
    ]) {
      expect({ text, issues: lint('learn.if_seeing_a_doctor_is_hard', text) }).toEqual({ text, issues: [] });
    }
  });

  it.each(['You are dependent on alcohol.', "You're dependent.", 'You are physically dependent on it.', 'You are addicted.', 'Your dependence is the reason.'])(
    'R-TRI-11, never "you are dependent", never a label: %s',
    (text) => {
      expect(lint('result.withdrawal', text)).toContain('dependence_label');
    }
  );

  it('"physically dependent" said of a kind of drinker, not of the reader, is not a label', () => {
    expect(lint('tonight-plan', 'Cutting down when your body is used to alcohol is safest with a doctor or alcohol service.')).toEqual([]);
    expect(lint('safety.tonight', 'It tells a physically dependent drinker something else.')).toEqual([]);
  });

  it('the words the spec itself uses in safety copy are not caught by mistake', () => {
    for (const text of [
      "This isn't a diagnosis or an all-clear.", 'A doctor or alcohol service can help you stop safely.', 'Your safety comes first.', 'Staying safe tonight',
      'Are you somewhere safe at the moment?', "What's the safest way for me to do this?", 'Mutual-help groups are free, and many meet online.',
      '{alcohol helpline} can point you to low-cost or free local services.', "It's fine to bring this screen with you.", 'I\'ll wait.',
      'Worried about work, a licence or family finding out', 'Because of your answers, the safest way to stop is with a doctor or alcohol service alongside you.',
    ]) {
      expect({ text, issues: lint('learn.if_seeing_a_doctor_is_hard', text) }).toEqual({ text, issues: [] });
    }
  });

  it('at most one question in a plain-voice line', () => {
    expect(lint('self_harm.first', 'Are you safe? Is someone with you?')).toEqual(['more_than_one_question']);
    expect(lint('self_harm.first', 'Are you safe at this moment?')).toEqual([]);
    // a template paragraph is not a companion line
    expect(lint('crisis.self_harm', 'Are you safe? Is someone with you?')).toEqual([]);
  });

  it('returns the words that fired a rule, so a failure can be read', () => {
    const [issue] = safetyRules.lintSafetyText('safety.tonight', 'Whatever happened, you failed nobody.');
    expect(issue).toEqual({ rule: 'banned_word', excerpt: expect.stringContaining('you failed nobody') });
  });
});

describe('reading level (11.5: safety templates at or below US 6th grade)', () => {
  it('scores plain sentences low and dense ones high', () => {
    expect(readingGrade('Please call now. Stay with them. Keep them warm.')).toBeLessThan(4);
    expect(readingGrade('Notwithstanding considerable epidemiological uncertainty, discontinuation necessitates multidisciplinary consultation.')).toBeGreaterThan(12);
    expect(readingGrade('')).toBe(0);
  });

  it('reports the owned safety texts that score above grade 6: a review item for the Clinical Safety Owner, not a lint failure', () => {
    // The wording is [DRAFT-CLIN] and must be used exactly as the spec gives it, so this module cannot make a
    // paragraph simpler. The gate (10.13: lived-experience and reading-level review before sign-off) is a
    // human one; this test only keeps the size of that review visible and stops it growing unnoticed.
    const texts = ownedSafetyTexts().filter((text) => SAFETY_TEMPLATE_IDS.some((id) => id === text.fileId) || PLAIN_LINES.some((line) => line.id === text.fileId));
    const above = texts.filter((text) => text.text.split(/\s+/).length >= 8 && readingGrade(text.text) > 6);
    expect(texts.length).toBeGreaterThan(100);
    // 21 of the 127 template and plain-voice texts score above grade 6 today (reported with this module's open issues).
    expect(above.length).toBeLessThanOrEqual(21);
  });
});
