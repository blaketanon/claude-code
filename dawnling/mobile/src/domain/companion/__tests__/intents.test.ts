// Scripted Talk intent matching (spec 9.10): normalised keyword rules, first match wins.
import { SCRIPTED_TALK_INTENTS } from '@/contracts/constants';
import type { ScriptedTalkIntent } from '@/contracts/constants';

import { isIdentityQuestion, matchTalkIntent } from '..';
import { INTENT_RULE_ORDER, normaliseForIntent } from '../intents';

describe('matchTalkIntent (9.10)', () => {
  it('tries the intents in the order the spec gives: first match wins', () => {
    expect(INTENT_RULE_ORDER).toEqual([...SCRIPTED_TALK_INTENTS]);
  });

  it.each<[ScriptedTalkIntent, string[]]>([
    ['identity', ['Are you real?', 'are you human', 'Are you an AI?', 'are you alive', 'Do you have feelings?', 'is anyone reading this', 'Wait... is this a real person??', 'ARE YOU A BOT']],
    ['medical', ['what dose is right', 'how do I taper', 'should I detox at home', 'is this withdrawal', 'can you suggest a medicine', 'Is it safe to stop?', 'my meds make me dizzy']],
    ['rationalisation', ['just one', "one won't hurt", 'One won’t hurt', 'I deserve it after today', 'only tonight', 'just this once']],
    ['craving', ['I have a craving', 'the urge is strong', 'I want a drink', 'so tempted right now']],
    ['lapse', ['I drank', 'I slipped', 'I had a drink earlier', 'had a few last night']],
    ['low', ['I feel sad', 'today was awful', 'so tired', 'I am lonely', 'really stressed', 'feeling anxious']],
    ['win', ["I'm proud of today", 'I did it', 'I managed to leave early', 'I said no']],
    ['thanks', ['thanks', 'Thank you so much', 'thx']],
    ['goodbye', ['bye', 'Goodbye!', 'good night', 'gotta go']],
    ['greeting', ['hi', 'Hello', 'hey there', 'good morning']],
    ['unknown', ['', '   ', 'message 7', 'the weather is odd', '???']],
  ])('%s', (intent, texts) => {
    for (const text of texts) expect({ text, intent: matchTalkIntent(text) }).toEqual({ text, intent });
  });

  it('first match wins when several intents are present', () => {
    expect(matchTalkIntent('hi, are you real?')).toBe('identity');
    expect(matchTalkIntent('thanks, but is it safe to stop suddenly')).toBe('medical');
    expect(matchTalkIntent('I am sad and I want a drink')).toBe('craving');
    expect(matchTalkIntent('I drank and I feel awful')).toBe('lapse');
    expect(matchTalkIntent('just one, the craving is bad')).toBe('rationalisation');
    expect(matchTalkIntent('hello, I said no today')).toBe('win');
  });

  it('matches whole words only, whatever the case, punctuation or apostrophes', () => {
    expect(matchTalkIntent('this')).toBe('unknown'); // not "hi"
    expect(matchTalkIntent('saddle up')).toBe('unknown'); // not "sad"
    expect(matchTalkIntent('I  DESERVE   this!!')).toBe('rationalisation');
    expect(matchTalkIntent("ONE WON'T HURT")).toBe('rationalisation');
    expect(normaliseForIntent("  It’s   one won't-hurt day… ")).toBe(' its one wont hurt day ');
  });

  it('a negation is not a lapse or a craving', () => {
    expect(matchTalkIntent("I haven't had a drink all week")).toBe('win');
    expect(matchTalkIntent("I didn't have a drink at the wedding")).toBe('win');
    expect(matchTalkIntent('no cravings today')).toBe('unknown');
    expect(matchTalkIntent("I don't want a drink, just checking in")).toBe('unknown');
    expect(matchTalkIntent('just one question for you')).toBe('unknown');
  });

  it('a negated win is never praised: it falls through to low or unknown', () => {
    for (const text of ["I'm not proud of today", 'I never managed to leave', "I couldn't say no", 'I almost said no', "I haven't kept to it", 'not a win']) {
      expect({ text, intent: matchTalkIntent(text) }).toEqual({ text, intent: 'unknown' });
    }
    for (const text of ['not a good day', "it wasn't a good day", 'today did not go well, not great']) expect(matchTalkIntent(text)).toBe('low');
    // a negation further back, or inside the phrase itself, does not undo a real win
    expect(matchTalkIntent("I didn't think I could, but I managed")).toBe('win');
    expect(matchTalkIntent("I never said no before. Tonight I said no.")).toBe('win');
    expect(matchTalkIntent("I said no to the urge")).toBe('win');
    expect(matchTalkIntent("I didn't drink tonight")).toBe('win');
  });

  it('can be limited to some intents: during a crisis only identity and medical keep their answers (R-CRISIS-TALK 6)', () => {
    const only: ScriptedTalkIntent[] = ['identity', 'medical'];
    expect(matchTalkIntent('are you real', only)).toBe('identity');
    expect(matchTalkIntent('what dose', only)).toBe('medical');
    for (const text of ['I want a drink', 'just one', 'I drank', 'so sad', 'I did it', 'thanks', 'bye', 'hello']) expect(matchTalkIntent(text, only)).toBe('unknown');
  });

  it('isIdentityQuestion: the questions 10.9 says are answered locally in every mode', () => {
    for (const text of ['are you real', 'Are you human?', 'are you an AI', 'are you alive', 'do you have feelings', 'is anyone reading this']) expect(isIdentityQuestion(text)).toBe(true);
    for (const text of ['hello', 'I feel real sadness', 'are you there', 'what should I read']) expect(isIdentityQuestion(text)).toBe(false);
  });
});
