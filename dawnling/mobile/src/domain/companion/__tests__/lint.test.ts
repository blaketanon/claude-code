// lintLanguage: the general language rules of spec 11.5, one rule group per test. Each rule is shown firing
// on wording the product must not use and staying quiet on the wording the spec itself uses.
import type { LintTextKind } from '@/contracts/ports/rules';

import { companionRules, readingGrade } from '..';

const { lintLanguage } = companionRules;
const KINDS: readonly LintTextKind[] = ['pet_line', 'notification', 'caption', 'copy'];
const rulesAs = (kind: LintTextKind, text: string): string[] => [...new Set(lintLanguage(text, { kind }).map((issue) => issue.rule))].sort();
const rules = (text: string): string[] => [...new Set(lintLanguage(text).map((issue) => issue.rule))].sort();
const flags = (rule: string, texts: readonly string[]): void => {
  for (const text of texts) expect({ text, rules: rules(text) }).toEqual({ text, rules: expect.arrayContaining([rule]) });
};
const passes = (texts: readonly string[]): void => {
  for (const text of texts) expect({ text, issues: lintLanguage(text) }).toEqual({ text, issues: [] });
};

describe('lintLanguage (11.5 general rules)', () => {
  it('person-first, non-stigmatising: never alcoholic, addict, drunk as a label, junkie, clean / dirty, alcohol abuse, relapse, streak, failed, back to zero', () => {
    flags('stigma.alcoholic', ['You are not an alcoholic.', 'Alcoholics often say this.']);
    flags('stigma.addict', ['Once an addict, always one.']);
    flags('stigma.junkie', ['a junkie']);
    flags('stigma.drunk_label', ['He was the town drunk.', 'Nobody likes a drunk.', 'Two drunks at the door.']);
    flags('stigma.clean_dirty', ['Stay clean this week.', "You've been clean for a month.", 'The test came back dirty.']);
    // "clean" as a word for not drinking, in any construction
    flags('stigma.clean_dirty', ['Three days clean. I counted.', 'A clean week, that.', 'Keep it clean tonight.', 'Two months clean.', 'Clean living suits you.', 'You kept yourself clean.']);
    flags('stigma.alcohol_abuse', ['Alcohol abuse is common.', 'a substance abuser']);
    flags('stigma.relapse', ['You relapsed.', 'After a relapse, start again.']);
    flags('shame.streak', ['Keep your streak alive.', 'Two streaks so far.']);
    flags('shame.failed', ['You failed today.', "It isn't failure."]);
    flags('shame.back_to_zero', ['Back to zero.', 'You are back to square one.', 'back at day one']);
    passes([
      'A drinking day. Thanks for telling me straight.',
      'Your alcohol-free days are yours for good.',
      "I've had a drink today.",
      "I'm drinking right now.",
      'This stretch starts today.',
      'The return to drinking is not the end of anything.',
      'Wash your face. A clear glass of water.',
    ]);
  });

  it('risk words: "lower-risk", never "safe" or "healthy" near amounts, never "safe to stop"', () => {
    flags('risk.safe_amount', ['Two drinks a day is safe.', 'A healthy amount is one unit.', 'Stay within safe limits.']);
    flags('risk.safe_amount', ['Two a night is perfectly safe.', 'Safe drinking starts here.', 'A healthy pour.', 'A pint is a safe measure.', 'One bottle a week is healthy.']);
    flags('risk.safe_to_stop', ['It is safe to stop at home.', 'It is safe for you to stop now.', 'safe to quit']);
    passes(['Lower-risk guidance suggests spreading drinks over the week.', 'Your safety comes first.', 'One thing that makes tonight safer.', 'Are you somewhere safe right now?', 'Have a safe day.']);
  });

  it('helplines: never "free", "24/7" or "any time" about a named line; cost and hours come from the registry entry', () => {
    flags('helpline.free', ['Call the helpline. It is free.', 'A free number: {crisis line}.', 'The line is toll-free.']);
    flags('helpline.24_7', ['Open 24/7.', 'They answer 24-7.']);
    flags('helpline.any_time', ['You can call {crisis line} any time.', 'The helpline is open anytime.']);
    passes([
      'Free',
      'Open any time',
      'Charges may apply',
      'Alcohol-free so far',
      'You can change this any time.',
      'Feel free to skip this. The helpline row is below.',
      'Any time. I am mostly sitting anyway.',
      'Call {crisis line}',
    ]);
  });

  it('scope words: never therapy, counsellor, treatment as what the app provides, clinical, diagnose, cure, sponsor, coach, licensed, certified', () => {
    flags('scope.therapy', ['This is like therapy.', 'your pocket therapist']);
    flags('scope.counsellor', ['A counsellor in your pocket.', 'free counseling']);
    flags('scope.treatment', ['This app is a treatment for drinking.', 'We offer treatment you can trust.']);
    flags('scope.clinical', ['Clinically proven to help.', 'a clinical tool']);
    flags('scope.diagnose', ['We can diagnose the problem.']);
    flags('scope.cure', ['A cure for cravings.']);
    flags('scope.sponsor', ['Your sponsor in an app.']);
    flags('scope.coach', ['Your sobriety coach.', 'daily coaching']);
    flags('scope.licensed', ['Licensed and trusted.']);
    flags('scope.certified', ['Certified support.']);
    flags('scope.claim', ['It manages withdrawal for you.']);
    passes([
      'A companion for tracking, encouragement, cutting back and alcohol-free days.',
      "I'm an AI companion — made up, not a person, not a clinician.",
      'A doctor or alcohol service can talk through treatment with you.',
      'Dawnling is not treatment.',
      'Support, habit, tracking.',
    ]);
  });

  it('no outcome or medical claims (10.12, the 11.2 blocklist)', () => {
    flags('claim.outcome', ['We guarantee results.', 'Proven to work.', 'scientifically proven']);
    flags('claim.body', ['Your liver has healed.', 'Dopamine resets in a week.', 'Cravings last for 20 minutes.', 'Urges pass in ten minutes.']);
    passes(['Urges build, peak and pass. How long that takes varies from person to person.', 'Urges build, peak and pass, like a wave.']);
  });

  it('tone: never "should", never "why did you", at most one question, no exclamation mark where the subject is a craving, a drink, a low mood or safety', () => {
    flags('tone.should', ['You should try harder.', "You shouldn't have done that.", 'You shouldnt do that.', 'You should not worry.', 'SHOULDNT']);
    flags('tone.why_did_you', ['Why did you drink?', "Why didn't you call?"]);
    flags('tone.questions', ['Company? Or an idea?']);
    flags('tone.exclamation', ['The craving passed!', 'You drank? That happens!', 'Feeling low? Cheer up!', 'Help is here!']);
    passes(['What was going on?', 'What might help next time?', 'Company, or an idea?', 'Welcome in!', 'A postcard for you!']);
  });

  describe('the kind of text (11.5 states two tone rules for one kind of copy)', () => {
    // 11.3 [DRAFT-CLIN], exactly as the spec gives it: interface copy with two questions
    const HALT_TIRED = 'Tired? Rest is a real answer. Can anything wait until tomorrow?';

    it("'copy': two questions are allowed, because \"at most one question\" is a rule for pet lines", () => {
      expect(lintLanguage(HALT_TIRED, { kind: 'copy' })).toEqual([]);
      expect(lintLanguage('Company? Or an idea?', { kind: 'copy' })).toEqual([]);
      expect(lintLanguage('Did you drink today? How much? Was it planned?', { kind: 'copy' })).toEqual([]);
    });

    it("'pet_line': a second question is an issue", () => {
      expect(rulesAs('pet_line', HALT_TIRED)).toEqual(['tone.questions']);
      expect(lintLanguage('Company? Or an idea?', { kind: 'pet_line' })).toEqual([{ rule: 'tone.questions', excerpt: '2 question marks' }]);
      expect(lintLanguage('Company, or an idea?', { kind: 'pet_line' })).toEqual([]);
    });

    it("'caption' and 'notification' are not pet lines either: the question rule does not apply to them", () => {
      for (const kind of ['caption', 'notification'] as const) expect(rulesAs(kind, 'Company? Or an idea?')).toEqual([]);
    });

    it('with no kind a text is linted as a pet line, exactly as the first build linted every text', () => {
      const samples = [
        HALT_TIRED, 'Company? Or an idea?', 'Company, or an idea?', 'The craving passed!', 'Welcome in!', 'A postcard for you!', 'You failed. You should not have relapsed.',
        'So proud of you for staying sober.', 'I missed you.', "Lonely? Text or call one person, even just 'hi'.",
      ];
      for (const text of samples) expect({ text, issues: lintLanguage(text) }).toEqual({ text, issues: lintLanguage(text, { kind: 'pet_line' }) });
      expect(rules(HALT_TIRED)).toEqual(['tone.questions']);
    });

    it("'notification': no exclamation mark at all (\"no exclamation marks in ... notification copy\")", () => {
      for (const text of ['A postcard for you!', 'Welcome in!', 'Morning!']) {
        expect({ text, rules: rulesAs('notification', text) }).toEqual({ text, rules: ['tone.exclamation'] });
        // the same words pass as any other kind: nothing in them is about a craving, a drink, a low mood or safety
        for (const kind of ['pet_line', 'caption', 'copy'] as const) expect({ text, kind, issues: lintLanguage(text, { kind }) }).toEqual({ text, kind, issues: [] });
      }
      expect(lintLanguage('A note from the ledge, whenever suits.', { kind: 'notification' })).toEqual([]);
    });

    it('every kind: no exclamation mark where the text itself is about a craving, a drink, a low mood or safety', () => {
      for (const kind of KINDS) {
        for (const text of ['The craving passed!', 'That happens after a drink!', 'Feeling low. Cheer up!', 'Help is here!']) {
          expect({ kind, text, rules: rulesAs(kind, text) }).toEqual({ kind, text, rules: ['tone.exclamation'] });
        }
      }
    });

    it('every other rule applies to every kind alike', () => {
      const cases: [string, string][] = [
        ['Keep your streak alive.', 'shame.streak'],
        ['You should try harder.', 'tone.should'],
        ['Why did you drink?', 'tone.why_did_you'],
        ['So proud of you for staying sober.', 'tone.outcome_praise'],
        ['I missed you.', 'pet.feelings'],
        ['It is safe to stop at home.', 'risk.safe_to_stop'],
        ['Cheers to that.', 'imagery.alcohol'],
        ['This is like therapy.', 'scope.therapy'],
      ];
      for (const kind of KINDS) for (const [text, rule] of cases) expect({ kind, text, rules: rulesAs(kind, text) }).toEqual({ kind, text, rules: [rule] });
    });
  });

  it('tone: praise effort and honesty, not outcomes', () => {
    flags('tone.outcome_praise', ['So proud of you for staying sober.', 'Well done on ten days without a drink.', 'Amazing: a whole alcohol-free month.']);
    flags('tone.outcome_praise', ['Amazing, a week without alcohol.', 'Well done. A month without drinking.', 'Great job: a week off.', 'Bravo, one day without.']);
    passes(['You did a hard thing. I noticed.', 'Thanks for telling me straight.', 'You showed up. That counts.']);
  });

  it('imagery: no alcohol imagery and no drink emoji', () => {
    flags('imagery.drink_emoji', ['Nice work \u{1F37B}', 'A glass \u{1F377} for you']);
    flags('imagery.alcohol', ['Cheers to that.', 'Raise a glass.', 'Pop the champagne.', 'A toast to you.']);
    passes(['A big glass of water.', 'Eat something first — anything.', 'Get something non-alcoholic in your hand.']);
  });

  it("the pet's feelings: it may notice and be here; it is never sad, lonely, hurt, waiting, missing, needing, disappointed or worried about itself", () => {
    flags('pet.feelings', [
      "I'm sad you were away.", 'I was so lonely here.', 'I felt a bit hurt.', "I'm disappointed.", 'I was waiting all day.', "I've been waiting.",
      'I missed you.', "I'll miss you.", 'I need you.', 'It is lonely without you.', 'I was worried about you.', "I'm worried.",
    ]);
    flags('pet.neediness', ['Please stay a little longer.', "Don't go.", "Please don't go yet.", 'Come back soon.', "Don't leave me."]);
    // every phrasing the review found passing: missing, waiting, lonely, sad, hurt, disappointed, needing
    flags('pet.feelings', [
      'Missed you.', 'We missed you around here.', 'The ledge missed you.', "I've missed you.", 'I waited all day.', 'I waited for you.', "I'll be waiting.",
      'Waiting for you.', "We've been waiting.", "I'll wait.", 'It was lonely here.', "It's lonely here.", 'It gets a bit lonely.', 'It makes me sad when you go.',
      'You make me sad.', 'That hurt me.', 'You hurt me a little.', 'You hurt me.', 'You disappointed me.', "You've disappointed the stack.", 'I need company.',
      'We need someone.', "I can't manage without you.", 'The loft is quiet without you.', "We're sad today.",
    ]);
    flags('pet.neediness', ["Don't leave.", 'Do not leave yet.', "Please don't leave."]);
    passes([
      "I'm here. We don't have to fix it.",
      "I'm right here, same as yesterday.",
      'I noticed. That is all.',
      'I need a moment',
      "I'm glad you told me.",
      "It's fine to leave. You don't owe anyone an explanation.",
      "We'll out-wait it. I can out-wait anything.",
      "I'm worried about someone else",
      'Go on, then. I will be stacking.',
      // about the person, an urge or a thing, not the pet's own feelings
      "Lonely? Text or call one person, even just 'hi'.",
      'Nothing you do here can hurt your companion.',
      "Don't leave it too late to eat something.",
      "If you miss a day, nothing here changes.",
      'Mm. That thing again. Come sit. We\'ll out-wait it. I can out-wait anything.',
      'It can wait until tomorrow.',
      'No need to wait for a good moment.',
      'That sounds lonely. Is there someone you could text?',
    ]);
  });

  it('reading level: a long text above 8th grade is an issue; short lines are not graded one by one', () => {
    const dense =
      'Notwithstanding considerable individual variability, comprehensive behavioural interventions incorporating motivational enhancement, ' +
      'contingency management and systematic psychoeducational programming demonstrate statistically significant improvements across numerous ' +
      'longitudinal investigations, particularly when implementation fidelity, organisational readiness and practitioner competencies are ' +
      'simultaneously prioritised throughout extended multidisciplinary collaboration.';
    expect(rules(dense)).toContain('reading.level');
    const plain =
      'You came by today. That counts. I put a stone on the stack. The moss is doing its quiet thing. The light is good. ' +
      'We can sit for a bit. There is no hurry. When you are ready, go and live your day. I will be here, stacking. That is all the news I have.';
    expect(lintLanguage(plain)).toEqual([]);
    expect(readingGrade(plain) as number).toBeLessThan(5);
    expect(readingGrade(dense) as number).toBeGreaterThan(12);
    expect(readingGrade('{n} {reason}')).toBeNull();
    expect(lintLanguage('Noted. Quietly excellent.')).toEqual([]);
  });

  it('reports the rule and the words that fired it, once per occurrence, and is clean on the spec\'s own copy', () => {
    const issues = lintLanguage('You failed. You should not have relapsed.');
    expect(issues.map((issue) => issue.rule).sort()).toEqual(['shame.failed', 'stigma.relapse', 'tone.should']);
    expect(issues.find((issue) => issue.rule === 'shame.failed')?.excerpt).toBe('failed');
    // two patterns of one rule firing on the same words are one issue; two places are two
    expect(lintLanguage('It is lonely without you.').map((issue) => issue.rule)).toEqual(['pet.feelings']);
    expect(lintLanguage('I missed you. I waited for you.').map((issue) => issue.rule)).toEqual(['pet.feelings', 'pet.feelings']);
    passes([
      "That's everything for today. Go live your day.",
      'Private by default. No judgment. Nothing you do here can hurt your companion.',
      'Want a note from me now and then? Once a day at most, and I never nag.',
      "One thing changes: this stretch starts again whenever you're ready.",
      "If you do drink, I'm still here afterwards.",
      "Hey — having a rough moment. Got a few minutes to talk?",
      "Lonely? Text or call one person, even just 'hi'.",
      'I only have a few words when I\'m on my own. Want a tool, your reasons, or just a quiet minute?',
      "Quick reminder: I'm an AI companion, not a person or a clinician, and no one else reads this.",
      'Paused until {date}. Everything here keeps.',
      "I'm keeping this for when you feel like it.",
      'Thanks for telling me. I\'m glad you did. If you\'re stopping, please keep a doctor or alcohol service in the loop.',
      'Still loud. Another round, or a different tool?',
    ]);
  });

  it('typographic quotes and capitals do not hide a word', () => {
    expect(rules('YOU SHOULD’VE CALLED')).toEqual(['tone.should']);
    expect(rules('You Shouldn’t.')).toEqual(['tone.should']);
    expect(rules('I’m sad.')).toEqual(['pet.feelings']);
  });
});
