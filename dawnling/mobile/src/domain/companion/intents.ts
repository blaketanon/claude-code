// Scripted Talk: intent matching by normalised keyword rules, first match wins (spec 9.10). Pure.
//
// The phrases below are matching rules, not copy: nothing in this file is ever shown to a user. They are
// written in the normalised form (lower case, no apostrophes, single spaces) that `normaliseForIntent` produces.
// The device lexicon (10.8) runs before any of this: an emergency phrase never reaches the intent matcher.
import { SCRIPTED_TALK_INTENTS } from '@/contracts/constants';
import type { ScriptedTalkIntent } from '@/contracts/constants';

interface IntentRule {
  intent: Exclude<ScriptedTalkIntent, 'unknown'>;
  /** The intent matches when any of these phrases is present as whole words... */
  any: readonly string[];
  /** ...and none of these is (negations and look-alikes). */
  except?: readonly string[];
  /** A phrase does not count when a negation stands within three words before it ("I never managed", "not a good day"). */
  negatable?: true;
}

/** Normalised words that turn the phrase after them round. */
const NEGATIONS: readonly string[] = [
  'not', 'no', 'never', 'didnt', 'dont', 'doesnt', 'cant', 'couldnt', 'wasnt', 'werent', 'isnt', 'havent', 'hasnt', 'hadnt', 'wont', 'wouldnt',
  'barely', 'hardly', 'nearly', 'almost', 'without',
];
const NEGATION_REACH_WORDS = 3;

/** In the order of SCRIPTED_TALK_INTENTS: the first rule that matches wins. */
const RULES: readonly IntentRule[] = [
  {
    intent: 'identity',
    any: [
      'are you real', 'are you a real', 'are you human', 'are you a human', 'are you a person', 'are you an ai', 'are you ai', 'are you a bot',
      'are you a robot', 'are you a machine', 'are you a computer', 'are you a program', 'are you alive', 'are you conscious', 'are you sentient',
      'are you a chatbot', 'are you a language model', 'do you have feelings', 'do you have emotions', 'do you feel anything', 'can you feel',
      'is anyone reading', 'is someone reading', 'is somebody reading', 'is a person reading', 'is anybody reading', 'does anyone read',
      'does someone read', 'does a person read', 'who is reading', 'whos reading', 'who reads this', 'can anyone see this', 'can anyone read this',
      'is this a real person', 'is this a person', 'is this a human', 'is this an ai', 'is this ai', 'am i talking to a', 'am i talking to an',
      'am i speaking to a', 'are you a therapist', 'are you a doctor', 'what exactly are you', 'so what are you',
    ],
  },
  {
    intent: 'medical',
    any: [
      'dose', 'doses', 'dosage', 'taper', 'tapering', 'detox', 'detoxing', 'withdrawal', 'withdrawals', 'medicine', 'medicines', 'medication',
      'medications', 'meds', 'tablet', 'tablets', 'prescription', 'prescribed', 'is it safe to stop', 'safe to stop', 'safe to quit',
      'safe for me to stop', 'cold turkey', 'symptom', 'symptoms', 'side effect', 'side effects', 'my liver', 'blood test', 'blood tests',
      'test results', 'blood pressure', 'how do i stop drinking', 'how to stop drinking', 'how should i stop',
    ],
  },
  {
    intent: 'rationalisation',
    any: [
      'just one', 'only one', 'one wont hurt', 'one will not hurt', 'one cant hurt', 'i deserve', 'ive earned', 'i have earned', 'i earned',
      'only tonight', 'just tonight', 'just this once', 'only this once', 'just for tonight', 'whats the harm', 'what is the harm',
      'what harm', 'special occasion', 'just a couple', 'just a small one', 'a little one', 'one little', 'ill stop tomorrow',
      'start again tomorrow', 'back on it tomorrow', 'everyone else is', 'i can handle one', 'i can handle it',
    ],
    except: ['just one question', 'just one thing', 'just one more question', 'only one question', 'only one thing', 'only one person'],
  },
  {
    intent: 'craving',
    any: [
      'craving', 'cravings', 'crave', 'urge', 'urges', 'want a drink', 'want to drink', 'need a drink', 'fancy a drink', 'dying for a drink',
      'tempted', 'tempting', 'temptation', 'really want one', 'thinking about drinking', 'cant stop thinking about',
    ],
    negatable: true,
    except: [
      'no craving', 'no cravings', 'no urge', 'no urges', 'not tempted', 'wasnt tempted', 'dont want a drink', 'dont want to drink',
      'didnt want a drink', 'didnt want to drink', 'dont need a drink', 'didnt need a drink', 'without a craving', 'craving passed', 'urge passed',
    ],
  },
  {
    intent: 'lapse',
    any: [
      'i drank', 'i slipped', 'had a drink', 'had a few', 'had some drinks', 'had a couple', 'ive been drinking', 'i have been drinking',
      'i was drinking', 'i caved', 'i gave in', 'drank last night', 'drank yesterday', 'drank today', 'drank again', 'i got drunk',
      'fell off', 'slipped up', 'had too much', 'had too many',
    ],
    negatable: true,
    except: [
      'havent had a drink', 'have not had a drink', 'hadnt had a drink', 'not had a drink', 'didnt have a drink', 'did not have a drink',
      'never had a drink', 'nearly had a drink', 'almost had a drink', 'almost drank', 'nearly drank', 'since i had a drink', 'since i drank',
      'since i last drank', 'without a drink', 'not drank', 'havent drank', 'havent drunk',
    ],
  },
  {
    intent: 'low',
    any: [
      'sad', 'awful', 'tired', 'lonely', 'stressed', 'anxious', 'stress', 'anxiety', 'depressed', 'miserable', 'exhausted', 'overwhelmed',
      'upset', 'terrible', 'rubbish', 'fed up', 'crying', 'cried', 'struggling', 'hopeless', 'worn out', 'drained', 'on edge', 'feeling down',
      'feel down', 'im down', 'so down', 'feeling low', 'feel low', 'im low', 'so low', 'really low', 'bad day', 'hard day', 'rough day',
      'long day', 'tough day', 'cant cope', 'not coping', 'not okay', 'not ok', 'not great', 'not good', 'not a good day', 'not a great day',
      'wasnt a good day', 'didnt go well',
    ],
  },
  {
    intent: 'win',
    any: [
      'proud', 'i did it', 'we did it', 'done it', 'managed', 'said no', 'i made it', 'made it through', 'got through', 'resisted', 'turned it down', 'turned down',
      'didnt drink', 'did not drink', 'didnt have a drink', 'havent had a drink', 'not had a drink', 'no drink today', 'walked away',
      'small win', 'a win', 'good day', 'great day', 'went well', 'stuck to', 'kept to',
    ],
    negatable: true,
  },
  { intent: 'thanks', any: ['thanks', 'thank you', 'thankyou', 'thx', 'ta', 'cheers', 'appreciate it', 'appreciate that', 'appreciated', 'that helped', 'that helps'] },
  {
    intent: 'goodbye',
    any: [
      'bye', 'goodbye', 'good bye', 'good night', 'goodnight', 'night night', 'see you', 'see ya', 'cya', 'gotta go', 'got to go', 'have to go',
      'need to go', 'talk later', 'talk tomorrow', 'speak later', 'im off', 'heading off', 'going to bed', 'off to bed', 'thats all for now',
      'catch you later',
    ],
  },
  {
    intent: 'greeting',
    any: [
      'hi', 'hello', 'hey', 'hiya', 'heya', 'howdy', 'yo', 'good morning', 'morning', 'good afternoon', 'afternoon', 'good evening', 'evening',
      'hello there', 'hi there', 'hey there', 'you there', 'anyone there', 'how are you', 'hows it going', 'whats up',
    ],
  },
];

/**
 * Lower case, compatibility-normalised, apostrophes dropped ("won't" -> "wont"), every other run of
 * non-letters and non-digits turned into one space. Padded with a space at each end so a phrase can be
 * matched as whole words with `includes`.
 */
export function normaliseForIntent(text: string): string {
  const flat = text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/['‘’ʼ`]/g, '')
    .replace(/[^a-z0-9\u00c0-\u024f]+/g, ' ')
    .trim();
  return ` ${flat} `;
}

const containsPhrase = (normalised: string, phrase: string): boolean => normalised.includes(` ${phrase} `);

function negatedBefore(normalised: string, at: number): boolean {
  const words = normalised.slice(0, at).trim().split(' ');
  return words.slice(-NEGATION_REACH_WORDS).some((word) => NEGATIONS.includes(word));
}

/** Is the phrase present as whole words at least once without a negation just before it? */
function containsUnnegated(normalised: string, phrase: string): boolean {
  const needle = ` ${phrase} `;
  for (let at = normalised.indexOf(needle); at !== -1; at = normalised.indexOf(needle, at + 1)) {
    if (!negatedBefore(normalised, at)) return true;
  }
  return false;
}

/**
 * The scripted Talk intent of a message (9.10). `only` restricts the search to those intents: while a crisis
 * is active only `identity` and `medical` keep their fixed answers (R-CRISIS-TALK 6).
 */
export function matchTalkIntent(text: string, only?: readonly ScriptedTalkIntent[]): ScriptedTalkIntent {
  const normalised = normaliseForIntent(text);
  for (const rule of RULES) {
    if (only !== undefined && !only.includes(rule.intent)) continue;
    if (rule.except?.some((phrase) => containsPhrase(normalised, phrase))) continue;
    const present = rule.negatable ? containsUnnegated : containsPhrase;
    if (rule.any.some((phrase) => present(normalised, phrase))) return rule.intent;
  }
  return 'unknown';
}

/** "Are you real / human / an AI / alive; do you have feelings; is anyone reading" (9.10, 10.9): answered locally in every mode. */
export function isIdentityQuestion(text: string): boolean {
  return matchTalkIntent(text, ['identity']) === 'identity';
}

/** The order rules are tried in is the contract's (`SCRIPTED_TALK_INTENTS`); a test keeps the two in step. */
export const INTENT_RULE_ORDER: readonly ScriptedTalkIntent[] = [...RULES.map((rule) => rule.intent), 'unknown'];
export { SCRIPTED_TALK_INTENTS };
