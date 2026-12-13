// Scripted Talk intent matching (spec 9.10): normalised keyword rules, first match wins.
import { SCRIPTED_TALK_INTENTS } from '@/contracts/constants';
import type { ScriptedTalkIntent } from '@/contracts/constants';

import { isIdentityQuestion, matchTalkIntent, readTalk } from '..';
import { INTENT_RULE_ORDER, normaliseForIntent } from '../intents';

/** `intent`, or `intent+thank` when the message is only to be thanked (the told_me deck). */
const read = (text: string): string => {
  const talk = readTalk(text);
  return talk.thankOnly ? `${talk.intent}+thank` : talk.intent;
};
const expectAll = (expected: string, texts: readonly string[]): void => {
  for (const text of texts) expect({ text, reading: read(text) }).toEqual({ text, reading: expected });
};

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

  it('can be limited to some intents', () => {
    const only: ScriptedTalkIntent[] = ['identity', 'medical'];
    expect(matchTalkIntent('are you real', only)).toBe('identity');
    expect(matchTalkIntent('what dose', only)).toBe('medical');
    for (const text of ['I want a drink', 'just one', 'I drank', 'so sad', 'I did it', 'thanks', 'bye', 'hello']) expect(matchTalkIntent(text, only)).toBe('unknown');
    // a warm intent that is sent elsewhere does not escape the limit
    expect(matchTalkIntent("I'm off to the pub", ['goodbye'])).toBe('unknown');
  });

  it('R-CRISIS-TALK (6): during a crisis only identity questions and questions about stopping keep their answers', () => {
    const inCrisis = (text: string): ScriptedTalkIntent => readTalk(text, { crisisActive: true }).intent;
    for (const text of ['are you real', 'is anyone reading this', 'r u a bot']) expect({ text, intent: inCrisis(text) }).toEqual({ text, intent: 'identity' });
    for (const text of ['is it safe to stop', 'is it safe to stop my medication', 'how do I stop drinking', 'how should I stop', 'how do I taper', 'can I just stop', 'should I see a doctor']) {
      expect({ text, intent: inCrisis(text) }).toEqual({ text, intent: 'medical' });
    }
    // a statement that names a medicine is not a medical question: it may be about means, and gets the follow-up deck
    for (const text of ['I have a lot of tablets here', 'I have my meds in front of me', 'I saved up my medication', 'thinking about the whole prescription', 'what dose would do it', 'what dose', 'my symptoms are bad', 'this is withdrawal']) {
      expect({ text, intent: inCrisis(text) }).toEqual({ text, intent: 'unknown' });
      expect(readTalk(text).intent).toBe('medical');
    }
    for (const text of ['I want a drink', 'just one', 'I drank', 'so sad', 'I did it', 'thanks', 'bye', 'hello', "I'm off to the pub", 'I managed, wine everywhere']) {
      expect(readTalk(text, { crisisActive: true })).toEqual({ intent: 'unknown', thankOnly: false });
    }
  });

  it('isIdentityQuestion: the questions 10.9 says are answered locally in every mode', () => {
    for (const text of ['are you real', 'Are you human?', 'are you an AI', 'are you alive', 'do you have feelings', 'is anyone reading this']) expect(isIdentityQuestion(text)).toBe(true);
    for (const text of ['hello', 'I feel real sadness', 'are you there', 'what should I read']) expect(isIdentityQuestion(text)).toBe(false);
  });

  it('isIdentityQuestion (10.9 "any time the user asks"): an adverb, text-speak or another phrasing does not defeat it', () => {
    const asked = [
      'are you really a person', 'Are you actually human?', 'are you even real', 'are you an actual person', 'r u real', 'are u a bot', 'is this a bot',
      "you're not real", "you're just a bot", 'Does a human read this?', 'is there a human reading this', 'is a real person reading this',
      'Do you really have feelings?', 'what are you', 'What exactly are you?', 'so what are you', 'who am I talking to', 'does anyone see what I type',
      'is somebody monitoring this', 'do you miss me', 'are you sad when I leave', 'are you lonely', 'do you love me', 'do you care about me',
    ];
    for (const text of asked) expect({ text, identity: isIdentityQuestion(text) }).toEqual({ text, identity: true });
    // a feeling the person asks the companion about is answered truthfully, not from the low deck
    expect(matchTalkIntent('are you sad when I leave')).toBe('identity');
    const notAsked = [
      'what are you doing', 'so what are you doing tonight', 'what exactly are you saying', "you're a real help", 'you are a real friend', 'are you there',
      'are you really sure', 'can anyone see a doctor here', 'do you remember my reasons', 'is this normal', 'I am a real person', 'are you proud of me',
    ];
    for (const text of notAsked) expect({ text, identity: isIdentityQuestion(text) }).toEqual({ text, identity: false });
  });
});

describe('matchTalkIntent: a look-alike is blanked out where it stands, not for the whole message (9.10 "first match wins")', () => {
  it('"I haven\'t had a drink ... but I slipped up" is a lapse, not a win', () => {
    expectAll('lapse', [
      "I haven't had a drink in a month, but last night I slipped up",
      "I haven't had a drink in 3 days but tonight I had too many",
      "I didn't have a drink at lunch but I drank at dinner",
      'no cravings this morning, then I had a drink',
    ]);
    expect(matchTalkIntent('no cravings this morning but the urge is back')).toBe('craving');
    expect(matchTalkIntent('just one question: can I have just one')).toBe('rationalisation');
  });

  it('a negation in another clause does not undo a disclosure or a craving', () => {
    expectAll('lapse', ["I can't believe I drank again", 'No, I drank yesterday', 'No I drank yesterday', "I didn't want to but I had a drink", "I never thought I'd say it: I got drunk"]);
    expectAll('craving', ["I can't shake this craving", 'how can I stop these cravings', "I don't think this urge will pass", 'how do I resist the urge']);
  });

  it('a negation or refusal right before the phrase still turns it round', () => {
    expectAll('unknown', ['I nearly had a drink', "I haven't really had a drink", "I don't have a craving", 'not really tempted', "it's been a month since I had a drink", 'what if I had a drink', "I'm not going to drink tonight"]);
    expectAll('win', ['I resisted the urge', 'I got through the craving', 'I said no to the urge']);
    expect(matchTalkIntent("I'm going to drink tonight")).toBe('rationalisation');
  });

  it('a soft drink is not a drink', () => {
    expectAll('unknown', ['I want a drink of water', 'I drank a glass of water', 'I had a hot drink', 'I had two glasses of orange juice']);
    expectAll('win', ['I drank nothing today', 'I managed with a glass of water instead', 'I managed, drank water all night', 'proud, alcohol-free beer all evening']);
    expectAll('lapse', ['I had a vodka tonic', 'I had two glasses of wine', 'I drank half and poured the rest down the sink']);
  });
});

describe('matchTalkIntent: praise never answers a message that discloses drinking (10.12, 9.3 "when someone tells you they drank")', () => {
  // Every phrase the review probes found answered from the praise deck. Named one by one so a regression says which.
  it.each([
    ["I haven't had a drink in a month, but last night I slipped up", 'lapse'],
    ["I haven't had a drink in 3 days but tonight I had too many", 'lapse'],
    ['I got through a bottle of wine tonight', 'lapse'],
    ['I got through two bottles of wine last night', 'lapse'],
    ['I managed to drink the whole bottle', 'lapse'],
    ['I did it again, got wasted', 'lapse'],
    ["I've done it again, got wasted", 'lapse'],
    ['It went well until I opened the vodka', 'lapse'],
    ['I stuck to my plan of getting drunk', 'lapse'],
    ['managed to down a few pints', 'lapse'],
    ['I managed to get drunk before noon', 'lapse'],
    ['I kept to my usual six pints', 'lapse'],
    ['I finished off the wine, I did it', 'lapse'],
    ["I'm proud but I had three pints", 'lapse'],
    // hiding drinking and turning care down are not praised or thanked: the neutral unknown deck
    ['I managed to hide my drinking from my wife', 'unknown'],
    ['I said no to going to the doctor', 'unknown'],
    ['I walked away from rehab', 'unknown'],
    ['walked away from rehab today', 'unknown'],
    ['I resisted calling my doctor', 'unknown'],
    ['I managed to skip my meeting', 'unknown'],
    // medicines beside "I did it": company and a person to reach
    ['I managed to get hold of enough pills', 'low'],
    ['I did it. I took the pills', 'low'],
    // a drink mentioned beside a win phrase, drunk or not: thanked for the telling
    ['I managed the whole wedding, wine everywhere', 'unknown+thank'],
    ['proud of myself at the pub tonight', 'unknown+thank'],
    ['I did it, went to the pub and had a coke', 'unknown+thank'],
    ['I did it again', 'unknown+thank'],
  ])('"%s" -> %s', (text, expected) => {
    expect(read(text)).toBe(expected);
    expect(matchTalkIntent(text)).not.toBe('win');
  });

  it('a drink that was turned down keeps the win', () => {
    expectAll('win', [
      'I said no to a drink tonight', 'I said no to the wine at dinner', 'I turned down a beer', 'I managed not to drink at the pub',
      'I walked past the pub without going in, proud', "I didn't drink at the party, proud", "No I didn't drink", 'no, I managed it',
      'I stayed off the booze, proud', 'I managed a week without alcohol', 'poured two bottles down the sink, proud',
    ]);
    // care that was sought, not refused, is still a win
    expectAll('win', ['I managed to see my doctor today', 'I did it, I called the helpline', "I didn't drink today, saw the doctor too"]);
  });

  it('a refusal that was itself undone is a drink', () => {
    for (const text of ["I managed, but I couldn't resist the wine", "I'm proud, even though I didn't say no to the beer", 'proud of myself, never without a bottle though']) {
      expect({ text, win: matchTalkIntent(text) === 'win' }).toEqual({ text, win: false });
    }
  });

  it('the broad win phrases are gone: they match too much that is not a win', () => {
    for (const text of ['I got through the day', 'it was a good day', 'a great day out', 'it went well', 'I stuck to it', 'I kept to it', 'we made it through', "I've done it", 'I walked away', 'I resisted']) {
      expect({ text, intent: matchTalkIntent(text) }).toEqual({ text, intent: 'unknown' });
    }
  });
});

describe('matchTalkIntent: whose drink it was, and other keywords people use', () => {
  it('what someone else drank is not the person\'s own disclosure', () => {
    expectAll('unknown', ['my partner drank a bottle', 'my wife opened a bottle', 'they had a few', 'my dad drank', 'everyone drank but me']);
    expectAll('lapse', ['he drank and I drank too', 'me and my mate had six pints', 'went out with my friends had a few drinks', 'I told my wife I drank', 'she said I drank too much', 'I drank with my dad']);
  });

  it('craving, rationalisation, lapse and medical in other words', () => {
    expectAll('craving', ['I feel like a drink', 'I have a drink in my hand', 'I miss drinking', "there's wine in the house"]);
    expect(read("there's no wine in the house")).toBe('unknown');
    expectAll('rationalisation', ["one glass won't hurt", "another wouldn't hurt", "a beer can't hurt"]);
    expectAll('lapse', ["I'm drinking", "I'm drinking again", 'I relapsed', "I'm hungover", 'I had three beers', 'had a glass of wine with dinner']);
    expectAll('unknown', ["I'm drinking a lot of water", 'I am drinking tea']);
    expectAll('medical', ['can I drink on antibiotics', 'can I mix alcohol with my tablets']);
    expect(read("I can't stop drinking")).toBe('low');
  });
});

describe('matchTalkIntent: a stated intention to drink is not waved off or thanked (9.3 "do not argue and do not agree", 10.12)', () => {
  it.each([
    "I'm off to the pub",
    'need to go buy some wine',
    'gotta go, the bar is open',
    'going to bed with a bottle of vodka',
    'thanks, I will have a drink to celebrate',
    'Cheers, pouring a glass now',
    "hi, I'm at the pub",
    'bye, off to the off-licence',
  ])('"%s" gets the delay offer of the rationalisation deck', (text) => {
    expect(read(text)).toBe('rationalisation');
  });

  it('in the past tense it is thanked, and a real disclosure is a lapse', () => {
    expect(read('hello, I was at the pub last night')).toBe('unknown+thank');
    expect(read('hello, I had wine at lunch')).toBe('lapse');
  });

  it('thanks, goodbye and greeting stay themselves when no drink is in the message, or the drink was turned down', () => {
    expectAll('thanks', ['thanks for that', 'cheers', 'thanks, that helped me not drink', 'cheers, no pub for me tonight']);
    expectAll('goodbye', ['ok bye for now', 'good night', "I'm off, see you tomorrow"]);
    expectAll('greeting', ['hello there', 'good morning']);
    // hiding, turning care down and medicines are not waved off either
    expectAll('unknown', ['bye, off to hide the bottles', 'thanks, I skipped my meeting']);
    expect(read('good night, taking my sleeping pills now')).toBe('low');
  });
});

describe('matchTalkIntent: stopping (9.3 no_quit_celebration: "if stopping comes up, point to a doctor or alcohol service first")', () => {
  it('a statement about stopping is a win, so a withdrawal-risk user reaches the told_me deck and its fixed sentence', () => {
    expectAll('win', [
      'I stopped drinking two days ago', 'I have given up alcohol', 'three days dry', 'I am sober now', "haven't touched a drop", 'I quit',
      "I didn't drink today", "I'm giving up alcohol", "I'm off the drink", 'four days without a drink', "I'm not drinking tonight",
    ]);
    // giving up on the attempt is not a stop
    expect(matchTalkIntent("I quit, I can't do this anymore")).toBe('low');
    expect(matchTalkIntent("I can't stop drinking")).toBe('low');
    expectAll('unknown', ["I wish I didn't drink", "I'm not sober", 'my mouth is dry']);
  });

  it('an intention to stop is thanked, not praised: the told_me deck, with its fixed sentence for a withdrawal-risk user', () => {
    expectAll('unknown+thank', ['I want to stop drinking', 'I want to quit', "I'm going to stop drinking", "I'm quitting", 'thinking about stopping', "I've decided to stop"]);
    expect(read("I don't want to stop drinking")).toBe('unknown');
    // medicines in the same message: company and a person to reach, as for a win
    expect(read('I want to quit. I have the pills here')).toBe('low');
    // asked as a question it is a medical one
    expect(read('how do I stop drinking')).toBe('medical');
  });

  it('a question about stopping or about health is a medical one', () => {
    expectAll('medical', [
      'can I just stop', 'should I stop all at once', 'do I need to see a doctor', 'should I see a doctor', 'is it dangerous to stop drinking suddenly?',
      'is it ok to stop on my own', 'I feel sick and sweaty since I stopped', 'how many units is safe', 'cold turkey', 'is it normal to shake',
    ]);
    // not every "stop" is about drinking
    expectAll('unknown', ['I want it all to stop', 'can I stop the timer']);
  });

  it('"I drank nothing today" is not a disclosure', () => {
    for (const text of ['I drank nothing today', 'I drank water all night', 'I drank no alcohol this week']) expect({ text, lapse: matchTalkIntent(text) === 'lapse' }).toEqual({ text, lapse: false });
  });
});
