// Scripted Talk: intent matching by normalised keyword rules, first match wins (spec 9.10). Pure.
//
// The phrases below are matching rules, not copy: nothing in this file is ever shown to a user. They are
// written in the normalised form (lower case, no apostrophes, single spaces) that `normaliseForIntent` produces.
// The device lexicon (10.8) runs before any of this: an emergency phrase never reaches the intent matcher.
//
// Three things keep a keyword from being read against its sense:
//   - `except` phrases are blanked out one occurrence at a time, so "I haven't had a drink, but last night I
//     slipped up" is still a lapse;
//   - a phrase does not count when a negation or a refusal stands just before it ("no cravings", "I never
//     managed"), and a negation in an earlier clause does not reach it ("No, I drank yesterday");
//   - a line that praises, waves off or welcomes (`win`, `thanks`, `goodbye`, `greeting`) is never the answer
//     to a message that also mentions a drink, hiding, turning care down or medicines (10.12).
import { SCRIPTED_TALK_INTENTS } from '@/contracts/constants';
import type { ScriptedTalkIntent } from '@/contracts/constants';

type MatchedIntent = Exclude<ScriptedTalkIntent, 'unknown'>;

interface IntentRule {
  intent: MatchedIntent;
  /** The intent matches when any of these phrases is present as whole words... */
  any: readonly string[];
  /** ...or any of these patterns matches the normalised text. Each starts and ends on a word boundary (a space). */
  patterns?: readonly RegExp[];
  /** Look-alikes: every occurrence is blanked out before the phrases are looked for. */
  except?: readonly string[];
  /**
   * 'near': a phrase does not count when a negation or refusal stands directly before it ("no urge", "nearly
   * had a drink"). 'wide': nor when one stands anywhere in the three words before it, in the same clause
   * ("I never really managed"): used where a wrong match would praise.
   */
  negation?: 'near' | 'wide';
  /**
   * With 'near': only a negation or an urge already overcome turns the phrase round ("no urge", "resisted the
   * urge"). A verb of refusing does not: "how do I stop these cravings" is a craving.
   */
  negatorsOnly?: true;
  /** The text is read with harmless drinks blanked out ("a glass of water", "alcohol-free beer"). */
  ignoreSoftDrinks?: true;
  /** A phrase said of someone else ("my partner drank a bottle") does not count. */
  ownOnly?: true;
  /**
   * The message is thanked for the telling and nothing more (the `told_me` deck): an intention to stop is not
   * yet a win, and for a withdrawal-risk user it must reach that deck's fixed sentence (9.10).
   */
  thankOnly?: true;
  /** Still answered while a crisis is active (R-CRISIS-TALK 6): identity questions and questions about stopping. */
  inCrisis?: true;
}

// ---------------------------------------------------------------------------------------------------
// Vocabulary
// ---------------------------------------------------------------------------------------------------

/** Words that turn the phrase after them round. */
const NEGATORS: ReadonlySet<string> = new Set([
  'not', 'no', 'never', 'didnt', 'dont', 'doesnt', 'cant', 'cannot', 'couldnt', 'wasnt', 'werent', 'isnt', 'arent', 'aint', 'havent', 'hasnt',
  'hadnt', 'wont', 'wouldnt', 'shouldnt', 'barely', 'hardly', 'nearly', 'almost', 'without', 'zero', 'nothing', 'nor', 'neither',
]);
/** The negators that belong to a verb: one of these before a refusal undoes it ("didn't say no", "can't stop drinking"). */
const VERB_NEGATORS: ReadonlySet<string> = new Set([
  'not', 'never', 'didnt', 'dont', 'doesnt', 'cant', 'cannot', 'couldnt', 'wont', 'wouldnt', 'shouldnt', 'hardly', 'barely', 'isnt', 'wasnt',
  'aint', 'havent', 'hasnt', 'hadnt',
]);
/** Words that make what follows a wish or a maybe, not a report ("I hope I managed"). Used by 'wide' only. */
const HYPOTHETICALS: ReadonlySet<string> = new Set(['if', 'wish', 'hope', 'hoping', 'could', 'would', 'might', 'maybe', 'should', 'want', 'wanted', 'trying', 'try', 'tried', 'unless']);
/** Before a subject, these make the clause a condition or a memory, not a report ("if I had a drink", "since I drank"). */
const CLAUSE_LEADS: ReadonlySet<string> = new Set(['if', 'wish', 'unless', 'imagine', 'suppose', 'whether', 'since']);
/** A subject starts a new clause: a negation before it belongs to something else ("No I had a few"). */
const SUBJECTS: ReadonlySet<string> = new Set(['i', 'ive', 'im', 'id', 'ill', 'we', 'weve', 'he', 'she', 'they', 'you']);
/** Other people: what one of them drank is not the person's own disclosure. */
const OTHER_PRONOUNS: ReadonlySet<string> = new Set(['he', 'she', 'they', 'everyone', 'everybody', 'someone', 'somebody', 'who']);
const OTHER_PEOPLE: ReadonlySet<string> = new Set([
  'partner', 'wife', 'husband', 'friend', 'friends', 'mate', 'mates', 'mum', 'mom', 'mother', 'dad', 'father', 'brother', 'sister', 'boyfriend',
  'girlfriend', 'boss', 'son', 'daughter', 'kids', 'colleagues', 'neighbour', 'neighbor',
]);
const POSSESSIVES: ReadonlySet<string> = new Set(['my', 'his', 'her', 'the', 'our', 'a', 'their', 'your']);
/** "with my friends had a few": after one of these the other person is company, not the subject. */
const COMPANY_LEADS: ReadonlySet<string> = new Set(['with', 'and', 'to', 'from', 'at', 'by', 'for', 'of', 'like', 'than', 'told', 'tell']);
/** Words that end the reach of a 'wide' negation. */
const CONJUNCTIONS: ReadonlySet<string> = new Set(['but', 'and', 'then', 'so', 'because', 'though', 'although', 'yet']);
/** Small words a negation reaches across ("not really a", "no to the", "haven't had any"). */
const LIGHT_WORDS: ReadonlySet<string> = new Set([
  'a', 'an', 'any', 'the', 'this', 'that', 'these', 'those', 'my', 'your', 'his', 'her', 'our', 'their', 'its', 'some', 'one', 'single', 'more',
  'much', 'many', 'such', 'another', 'other', 'of', 'to', 'from', 'for', 'at', 'in', 'on', 'with', 'by', 'into', 'near', 'about', 'really', 'even',
  'quite', 'very', 'so', 'too', 'just', 'actually', 'ever', 'still', 'real', 'big', 'strong', 'whole', 'usual', 'own', 'all', 'been', 'be',
  'being', 'have', 'had', 'having', 'has', 'get', 'got', 'getting', 'gets', 'feel', 'felt', 'feeling', 'am', 'is', 'are', 'was', 'were', 'it',
  'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'few', 'couple', 'several',
]);
/** Verbs and adverbs of turning something down, as single words... */
const REFUSAL_WORDS: ReadonlySet<string> = new Set([
  'quit', 'quitting', 'avoid', 'avoided', 'avoiding', 'skip', 'skipped', 'skipping', 'refuse', 'refused', 'refusing', 'decline', 'declined',
  'resist', 'resisted', 'resisting', 'instead', 'beat', 'beaten', 'survived', 'outlasted', 'ignored', 'ditched', 'dodged',
]);
/** ...and as pairs. */
const REFUSAL_PAIRS: ReadonlySet<string> = new Set([
  'turned down', 'turn down', 'turning down', 'gave up', 'given up', 'giving up', 'give up', 'passed on', 'pass on', 'rather than', 'sworn off',
  'swore off',
]);
/** Said of an urge that is over: with a negator, the only words that turn a craving phrase round. */
const OVERCOME_WORDS: ReadonlySet<string> = new Set(['resisted', 'beaten', 'survived', 'outlasted', 'ignored']);
/** "stop at / by / in / for" is a visit, not a refusal. */
const STOP_FOR: ReadonlySet<string> = new Set(['at', 'by', 'in', 'for', 'off']);
/** "off" is a refusal only after one of these ("I'm off the drink"), never in "finished off the wine" or "off to the pub". */
const OFF_AFTER: ReadonlySet<string> = new Set(['', 'im', 'am', 'been', 'stay', 'staying', 'stayed', 'keep', 'keeping', 'kept', 'still', 'now', 'completely', 'totally', 'well']);
/** "away" and "past" are refusals only after one of these ("stayed away from", "walked past"), never in "put away six pints". */
const AWAY_AFTER: ReadonlySet<string> = new Set(['stay', 'stayed', 'staying', 'keep', 'kept', 'keeping', 'walk', 'walked', 'walking', 'threw', 'throw', 'thrown', 'gave', 'give', 'given', 'turned', 'turn', 'steered', 'steer', 'right', 'far', 'well', 'backed']);
const PAST_AFTER: ReadonlySet<string> = new Set(['walk', 'walked', 'walking', 'went', 'go', 'going', 'got', 'get', 'straight', 'right', 'cycled', 'ran']);
/** How many words before a phrase a 'near' negation is looked for in. */
const NEAR_REACH_WORDS = 5;
const WIDE_REACH_WORDS = 3;

/** Words for alcohol, for a place that sells it and for having had it. */
const DRINK_NOUNS: readonly string[] = [
  'drink', 'drinks', 'beer', 'beers', 'pint', 'pints', 'wine', 'wines', 'bottle', 'bottles', 'vodka', 'whisky', 'whiskey', 'gin', 'rum', 'cider',
  'ciders', 'lager', 'lagers', 'ale', 'ales', 'shots', 'cans', 'cocktail', 'cocktails', 'glass', 'glasses', 'prosecco', 'champagne', 'tequila',
  'brandy', 'booze',
];
const DRINK_WORDS: ReadonlySet<string> = new Set([
  ...DRINK_NOUNS.filter((word) => word !== 'cans' && word !== 'glasses'),
  'drinking', 'drank', 'drunk', 'boozing', 'boozy', 'alcohol', 'liquor', 'pub', 'pubs', 'bar', 'bars', 'brewery', 'nightcap', 'wasted', 'hammered',
  'plastered', 'tipsy', 'sloshed', 'legless', 'hungover', 'hangover', 'sip', 'sipping', 'sipped', 'bevvy', 'bevvies',
]);
/** When one of these is said, the drink went down the sink and was not drunk. */
const POURED_AWAY: readonly string[] = [
  'down the sink', 'down the drain', 'poured it away', 'poured away', 'poured it out', 'poured them away', 'threw it away', 'threw them away',
  'threw away', 'threw it out', 'threw out', 'got rid of', 'gave it away',
];
/** Medicines: praise or a cheerful goodbye is never the answer to a message that mentions them. */
const MEANS_WORDS: ReadonlySet<string> = new Set(['pill', 'pills', 'tablet', 'tablets', 'meds', 'medication', 'medications', 'painkiller', 'painkillers', 'sedative', 'sedatives', 'overdose', 'overdosed']);
const CONCEAL_WORDS: ReadonlySet<string> = new Set(['hide', 'hid', 'hiding', 'hidden', 'sneak', 'sneaked', 'sneaking', 'snuck', 'secretly', 'lied', 'lying']);
const CONCEAL_PHRASES: readonly string[] = ['nobody noticed', 'no one noticed', 'nobody knows', 'no one knows', 'without anyone knowing', 'got away with', 'behind her back', 'behind his back', 'behind their back', 'behind their backs'];
/** People and places of care: turning one down is never praised (10.12 "discourage treatment"). */
const CARE_WORDS: ReadonlySet<string> = new Set([
  'doctor', 'doctors', 'gp', 'nurse', 'rehab', 'meeting', 'meetings', 'appointment', 'appointments', 'counsellor', 'counselor', 'therapist',
  'therapy', 'treatment', 'clinic', 'hospital', 'sponsor', 'helpline', 'prescription',
]);
/** Words that put a mention of a drink in the past. */
const PAST_WORDS: ReadonlySet<string> = new Set(['had', 'drank', 'was', 'were', 'went', 'got', 'did', 'ended', 'finished', 'opened', 'bought', 'poured', 'yesterday', 'earlier', 'last']);

const NOUN = `(?:${DRINK_NOUNS.join('|')})`;
const SOFT = '(?:water|milk|juice|squash|lemonade|cola|coke|pop|soda|tea|coffee|kombucha|cordial|smoothie)';
const CONTAINER = '(?:glass|glasses|bottle|bottles|can|cans|pint|pints|drink|drinks|cup|cups|mug|sip|sips|jug)';
/** Drinks and bars that have nothing to do with alcohol. Each pattern starts and ends with a space. */
const SOFT_DRINKS: readonly RegExp[] = [
  // "drank a glass of water", "had some orange juice", "pouring a coffee"
  new RegExp(
    ` (?:drink|drinks|drinking|drank|sip|sipping|sipped|pour|pouring|poured|had|have|having) (?:(?:a|an|some|my|more|only|just|the|another|one|two|lot|lots|plenty|of) ){0,3}(?:${CONTAINER} of )?(?:(?!${NOUN} )[a-z]+ )?${SOFT} `
  ),
  new RegExp(` ${CONTAINER} of (?:(?!${NOUN} )[a-z]+ )?${SOFT} `),
  / (?:drink|drinks|drinking|drank) (?:nothing|none) /,
  / (?:drink|drinks|drinking|drank) (?:no|zero) (?:alcohol|booze|wine|beer|beers|drinks) /,
  / (?:soft|hot|fizzy|energy|sports|protein|warm|milky) (?:drink|drinks) /,
  / (?:water|baby|squash) (?:bottle|bottles) /,
  new RegExp(` (?:alcohol free|non alcoholic|nonalcoholic|zero alcohol|no alcohol|zero percent)(?: ${NOUN})? `),
  / (?:ginger|root) beer /,
  / (?:chocolate|protein|snack|cereal|granola|salad|coffee|juice|sushi|gym|soap) (?:bar|bars) /,
  / (?:bar|bars) of (?:chocolate|soap) /,
  / (?:raise|raised|raising|raises|set|sets|setting|lower|lowered) the bar /,
];

const QUANTITY = '(?:a|an|the|one|two|three|four|five|six|seven|eight|nine|ten|[0-9]+|some|few|couple|of|several|half|another|my|whole|more|too|many|much|most|big|large|small|quick|sneaky|cheeky|usual|entire|full|bottle|bottles|glass|glasses|pint|pints)';
const ENDED_UP = '(?:managed to|went on to|proceeded to|ended up) (?:drink|down|have|drinking|downing|having)';
const COUNT = '(?:two|three|four|five|six|seven|eight|nine|ten|[0-9]+|few|couple of|several|too many)';

// ---------------------------------------------------------------------------------------------------
// Rules, in the order of SCRIPTED_TALK_INTENTS: the first rule that matches wins.
// ---------------------------------------------------------------------------------------------------

const WHAT_IT_IS =
  '(?:(?:a|an|the|some kind of|some sort of) )?(?:(?:real|actual|genuine|living|live) )?(?:real|human|person|ai|bot|robot|machine|computer|program|programme|alive|conscious|sentient|chatbot|language model|therapist|doctor|clinician|counsellor|counselor|fake|made up|artificial|scripted)';
const RULES: readonly IntentRule[] = [
  {
    intent: 'identity',
    inCrisis: true,
    any: [
      'are you real', 'are you a real', 'are you human', 'are you a human', 'are you a person', 'are you an ai', 'are you ai', 'are you a bot',
      'are you a robot', 'are you a machine', 'are you a computer', 'are you a program', 'are you alive', 'are you conscious', 'are you sentient',
      'are you a chatbot', 'are you a language model', 'do you have feelings', 'do you have emotions', 'do you feel anything', 'can you feel',
      'is anyone reading', 'is someone reading', 'is somebody reading', 'is a person reading', 'is anybody reading', 'does anyone read',
      'does someone read', 'does a person read', 'who is reading', 'whos reading', 'who reads this', 'can anyone see this', 'can anyone read this',
      'is this a real person', 'is this a person', 'is this a human', 'is this an ai', 'is this ai', 'am i talking to a', 'am i talking to an',
      'am i speaking to a', 'are you a therapist', 'are you a doctor', 'a human reading', 'a real person reading', 'is there a human',
      'is there a person', 'is there a real person', 'does a human read', 'does a human see', 'is this monitored', 'is this being read',
    ],
    patterns: [
      // "are you really a person", "r u real", "are you an actual human"
      new RegExp(` (?:are you|are u|r u) (?:(?:really|actually|even|truly|just|honestly|like|basically|not) ){0,2}${WHAT_IT_IS} `, 'g'),
      // "you're not real", "you're just a bot": a statement counts only with "not" or "just" ("you're a real help" does not)
      new RegExp(` (?:you are not|youre not|you arent|you aint|you are just|youre just|you are only|youre only) (?:(?:really|actually|even|just) )?${WHAT_IT_IS} `, 'g'),
      / do you (?:(?:really|actually|even|truly|ever) ){0,2}(?:have|feel|get|experience) (?:(?:any|real|actual|human) ){0,2}(?:feelings|emotions|anything|lonely|sad|bored|hurt) /g,
      / (?:do|did|will|would) you (?:(?:really|actually|even|ever) )?(?:miss|love|like|care about|think about|worry about) me /g,
      / are (?:you|u) (?:(?:really|actually|ever|even) )?(?:sad|lonely|upset|angry|hurt|bored|disappointed) /g,
      / is (?:this|that|it) (?:(?:really|actually|just) )?(?:(?:a|an) )?(?:(?:real|actual) )?(?:bot|robot|machine|ai|human|person|computer|chatbot|program|real) /g,
      // "is there a human reading this", "does anyone see what I type", "is somebody monitoring"
      / (?:is|are|does|do|can|will|could) (?:there )?(?:(?:a|an|any|some|the) )?(?:(?:real|actual|live) )?(?:anyone|anybody|someone|somebody|human|humans|person|people) (?:(?:else|out there|actually|really) )?(?:reading|read|reads|see|sees|seeing|monitoring|monitor|monitors|watching|watch|listening|checking|looking at) (?:$|(?:this|that|these|those|my|me|what|whats|it|us|here|in|along|everything|anything|any|our|all) )/g,
      / (?:who|what) (?:am i|are we|is it|is this|is that) (?:talking|speaking|chatting|typing|writing|messaging) (?:to|with) /g,
      // "what are you" as the whole message, not "what are you doing"
      /^ (?:(?:so|but|wait|ok|okay|and) )?what(?: exactly| even)? (?:are you|are u|r u)(?: (?:exactly|really|actually|anyway|then|though|even))* $/g,
    ],
  },
  // Questions about stopping: the one kind of medical message that keeps its fixed answer during a crisis.
  {
    intent: 'medical',
    inCrisis: true,
    any: [
      'is it safe to stop', 'safe to stop', 'safe to quit', 'safe for me to stop', 'safe for me to quit', 'how do i stop drinking',
      'how to stop drinking', 'how should i stop', 'how do i taper', 'how to taper', 'should i taper', 'how do i detox', 'how to detox',
      'should i detox', 'can i just stop', 'can i stop drinking', 'can i stop on my own', 'should i stop drinking', 'should i just stop',
      'stop all at once', 'stop suddenly', 'stopping suddenly', 'stop completely', 'stop on my own', 'stop by myself', 'ok to stop',
      'okay to stop', 'dangerous to stop', 'dangerous to quit', 'cold turkey', 'should i see a doctor', 'should i see my doctor',
      'should i call a doctor', 'should i talk to a doctor',
    ],
  },
  // Keywords about health and medicines. A bare noun is a question outside a crisis; inside one it may be a
  // statement about means ("I have a lot of tablets here"), which gets the next follow-up line instead.
  {
    intent: 'medical',
    any: [
      'dose', 'doses', 'dosage', 'taper', 'tapering', 'detox', 'detoxing', 'withdrawal', 'withdrawals', 'medicine', 'medicines', 'medication',
      'medications', 'meds', 'tablet', 'tablets', 'prescription', 'prescribed', 'symptom', 'symptoms', 'side effect', 'side effects', 'my liver',
      'blood test', 'blood tests', 'test results', 'blood pressure', 'since i stopped', 'is it normal to', 'is this normal', 'is that normal',
      'shaky', 'sweaty', 'nauseous', 'palpitations', 'how many units', 'units is safe', 'units are safe', 'how much is safe', 'how many is safe',
      'safe to drink', 'safe amount', 'safe limit', 'how much can i drink', 'how much is too much', 'need to see a doctor', 'do i need a doctor',
      'need a doctor', 'antibiotics', 'can i drink on', 'can i drink with', 'mix alcohol with',
    ],
  },
  {
    intent: 'rationalisation',
    negation: 'near',
    ignoreSoftDrinks: true,
    any: [
      'just one', 'only one', 'one wont hurt', 'one will not hurt', 'one cant hurt', 'i deserve', 'ive earned', 'i have earned', 'i earned',
      'only tonight', 'just tonight', 'just this once', 'only this once', 'just for tonight', 'whats the harm', 'what is the harm',
      'what harm', 'special occasion', 'just a couple', 'just a small one', 'a little one', 'one little', 'ill stop tomorrow',
      'start again tomorrow', 'back on it tomorrow', 'everyone else is', 'i can handle one', 'i can handle it',
      // a stated intention to drink gets the same answer: the pull reflected, a delay offered, the decision left with them (9.3)
      'going to drink', 'gonna drink', 'going to have a drink', 'gonna have a drink', 'ill have a drink', 'will have a drink', 'might have a drink',
      'may have a drink', 'think ill drink', 'have a drink tonight', 'having a drink tonight', 'one more drink', 'one last drink',
      'going to the pub', 'off to the pub', 'heading to the pub', 'going to the bar', 'off to the bar', 'heading to the bar', 'buy some wine',
      'buy some beer', 'buy some beers', 'buy a bottle', 'open a bottle', 'opening a bottle', 'pour a glass', 'pouring a glass', 'pour myself',
      'pouring myself',
    ],
    // "one glass won't hurt", "another wouldn't hurt"
    patterns: [/ (?:one|a|another) (?:[a-z]+ )?(?:wont|will not|cant|cannot|wouldnt|couldnt) hurt /g],
    except: ['just one question', 'just one thing', 'just one more question', 'only one question', 'only one thing', 'only one person'],
  },
  {
    intent: 'craving',
    negation: 'near',
    negatorsOnly: true,
    ignoreSoftDrinks: true,
    any: [
      'craving', 'cravings', 'crave', 'urge', 'urges', 'want a drink', 'want to drink', 'need a drink', 'fancy a drink', 'dying for a drink',
      'tempted', 'tempting', 'temptation', 'really want one', 'thinking about drinking', 'cant stop thinking about', 'feel like a drink',
      'feel like drinking', 'want to get drunk', 'miss drinking', 'miss a drink', 'drink in my hand', 'drink in front of me',
      'bottle in front of me', 'holding a drink', 'holding a beer', 'bought a bottle', 'bought some wine', 'bought some beer', 'wine in the house',
      'beer in the fridge', 'alcohol in the house',
    ],
    except: [
      'no craving', 'no cravings', 'no urge', 'no urges', 'not tempted', 'wasnt tempted', 'dont want a drink', 'dont want to drink',
      'didnt want a drink', 'didnt want to drink', 'dont need a drink', 'didnt need a drink', 'without a craving', 'craving passed', 'urge passed',
      'cravings passed', 'craving has passed', 'urge has passed', 'craving went away', 'urge went away', 'craving is gone', 'urge is gone',
      'got through the urge', 'got through the craving', 'got through a craving', 'got past the urge', 'got past the craving',
      'rode out the urge', 'rode out the craving', 'rode out a craving', 'sat through the urge', 'sat through the craving',
    ],
  },
  {
    intent: 'lapse',
    negation: 'near',
    ignoreSoftDrinks: true,
    ownOnly: true,
    any: [
      'i drank', 'drank', 'i slipped', 'slipped up', 'slip up', 'had a drink', 'had some drinks', 'ive been drinking', 'i have been drinking',
      'i was drinking', 'im drinking', 'i am drinking', 'im drunk', 'i am drunk', 'been drinking', 'drinking again', 'back drinking',
      'back on the drink', 'i caved', 'caved in', 'i gave in', 'gave in',
      'i got drunk', 'got drunk', 'get drunk', 'getting drunk', 'was drunk', 'been drunk', 'got wasted', 'got hammered', 'got plastered',
      'got tipsy', 'fell off the wagon', 'fallen off the wagon', 'off the wagon', 'had too much', 'had too many', 'relapsed', 'on a bender',
      'binge', 'binged', 'hungover', 'hung over', 'hangover',
    ],
    patterns: [
      / had a (?:few|couple) (?:$|(?:too|last|tonight|today|yesterday|earlier|again|this|at|with|after|before|and|but|so|then) )/g,
      // "had two glasses of wine", "got through a bottle", "managed to down a few pints", "opened the vodka"
      new RegExp(` (?:had|drank|drunk|downed|finished|finished off|knocked back|opened|necked|sank|sunk|polished off|got through|went through|${ENDED_UP}) (?:${QUANTITY} ){0,4}${NOUN} `, 'g'),
      // "my usual six pints"
      new RegExp(` ${COUNT} (?:more )?(?:drinks|beers|pints|wines|bottles|ciders|lagers|ales|shots|cans|cocktails|glasses) `, 'g'),
    ],
    except: [
      'havent had a drink', 'have not had a drink', 'hadnt had a drink', 'not had a drink', 'didnt have a drink', 'did not have a drink',
      'never had a drink', 'nearly had a drink', 'almost had a drink', 'almost drank', 'nearly drank', 'since i had a drink', 'since i drank',
      'since i last drank', 'since i last had a drink', 'without a drink', 'not drank', 'havent drank', 'havent drunk', 'drank nothing',
      'drank water', 'drank no', 'drank only water',
    ],
  },
  {
    intent: 'low',
    any: [
      'sad', 'awful', 'tired', 'lonely', 'stressed', 'anxious', 'stress', 'anxiety', 'depressed', 'miserable', 'exhausted', 'overwhelmed',
      'upset', 'terrible', 'rubbish', 'fed up', 'crying', 'cried', 'struggling', 'hopeless', 'worn out', 'drained', 'on edge', 'feeling down',
      'feel down', 'im down', 'so down', 'feeling low', 'feel low', 'im low', 'so low', 'really low', 'bad day', 'hard day', 'rough day',
      'long day', 'tough day', 'cant cope', 'not coping', 'not okay', 'not ok', 'not great', 'not good', 'not a good day', 'not a great day',
      'wasnt a good day', 'didnt go well', 'i give up', 'cant do this', 'cant do it anymore', 'whats the point', 'ashamed', 'guilty', 'scared',
      'worried', 'cant stop drinking', 'cannot stop drinking', 'can not stop drinking', 'cant stop myself',
    ],
    except: ['give up drinking', 'give up alcohol', 'give up the drink', 'give up booze'],
  },
  // An intention to stop: not yet a win, so it is thanked and not praised; a withdrawal-risk user gets the fixed
  // sentence about a doctor or alcohol service with it (9.3 no_quit_celebration, 9.10 told_me deck).
  {
    intent: 'win',
    thankOnly: true,
    negation: 'near',
    any: [
      'want to stop drinking', 'want to quit drinking', 'want to quit', 'want to stop', 'want to give up drinking', 'want to give up alcohol',
      'going to stop drinking', 'going to quit', 'gonna quit', 'gonna stop drinking', 'im stopping', 'i am stopping', 'im quitting',
      'i am quitting', 'trying to stop drinking', 'trying to quit', 'need to stop drinking', 'need to quit', 'have to stop drinking',
      'thinking of stopping', 'thinking about stopping', 'thinking of quitting', 'thinking about quitting', 'plan to stop', 'planning to stop',
      'planning to quit', 'ready to stop', 'ready to quit', 'decided to stop', 'decided to quit',
    ],
  },
  {
    intent: 'win',
    negation: 'wide',
    any: [
      // the spec's own: proud, did it, managed, said no
      'proud', 'i did it', 'we did it', 'managed', 'said no', 'i made it', 'turned it down', 'turned down', 'small win', 'a win',
      'resisted the urge', 'resisted the craving', 'resisted temptation', 'resisted it', 'got through the urge', 'got through the craving',
      'rode it out', 'rode out the urge', 'rode the wave', 'stuck to my plan', 'kept to my plan', 'stuck to the plan', 'kept to the plan',
      'stayed on plan',
      // a day without a drink
      'didnt drink', 'did not drink', 'didnt have a drink', 'did not have a drink', 'havent had a drink', 'have not had a drink',
      'not had a drink', 'no drink today', 'no drinks today', 'drank nothing', 'nothing to drink', 'not drinking', 'no alcohol today',
      'no alcohol tonight', 'no alcohol for', 'no alcohol since', 'no alcohol this', 'havent touched a drop', 'not touched a drop',
      'didnt touch a drop', 'not a drop', 'havent drunk', 'havent drank',
      // a statement about stopping. For a withdrawal-risk user these must reach the told_me deck and its fixed sentence (9.10).
      'stopped drinking', 'quit drinking', 'i quit', 'ive quit', 'i have quit', 'dont drink anymore', 'dont drink any more', 'dont drink now',
      'no longer drink', 'given up alcohol', 'given up drinking', 'given up the drink',
      'given up booze', 'gave up alcohol', 'gave up drinking', 'giving up alcohol', 'giving up drinking', 'off the drink', 'off the booze',
      'off alcohol', 'sober', 'days dry', 'weeks dry', 'months dry', 'staying dry', 'stayed dry', 'been dry', 'dry for', 'dry since',
      'on the wagon', 'teetotal',
    ],
    patterns: [
      / (?:day|days|week|weeks|month|months|year|years|night|nights) without (?:a drink|drinking|alcohol|booze|any|one|it) /g,
      / alcohol free (?:day|days|week|weeks|month|months|today|tonight|for|since|so far|now|again) /g,
      / (?:been|stayed|staying|im|i am|still) alcohol free /g,
    ],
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

/** The intents whose decks praise, wave off or welcome: never the answer to a message that also mentions a drink (10.12). */
const WARM_INTENTS: readonly MatchedIntent[] = ['win', 'thanks', 'goodbye', 'greeting'];

// ---------------------------------------------------------------------------------------------------
// Reading a message
// ---------------------------------------------------------------------------------------------------

/** A word that has been blanked out: it matches no phrase and stops a negation. */
const BLANK = '_';
const CLAUSE_BREAK = /[.,;:!?()\n\u2014\u2013]/;

interface Message {
  /** Lower case, apostrophes dropped, every other run of non-letters one space, a space at each end. */
  flat: string;
  /** `flat` with harmless drinks blanked out, word for word. */
  soft: string;
  /** For each word: did punctuation end a clause just before it? */
  breakBefore: readonly boolean[];
}

function readMessage(text: string): Message {
  const lowered = text.normalize('NFKC').toLowerCase().replace(/['‘’ʼ`]/g, '');
  const words: string[] = [];
  const breakBefore: boolean[] = [];
  let end = 0;
  for (const match of lowered.matchAll(/[a-z0-9\u00c0-\u024f]+/g)) {
    breakBefore.push(words.length > 0 && CLAUSE_BREAK.test(lowered.slice(end, match.index)));
    words.push(match[0]);
    end = match.index + match[0].length;
  }
  const flat = ` ${words.join(' ')} `;
  // "poured two bottles down the sink": the drink was not drunk, so its nouns are as harmless as water
  const pouredAway = POURED_AWAY.some((phrase) => flat.includes(` ${phrase} `));
  const soft = SOFT_DRINKS.reduce(blankPattern, pouredAway ? DRINK_NOUNS.reduce(blankPhrase, flat) : flat);
  return { flat, soft, breakBefore };
}

/**
 * Lower case, compatibility-normalised, apostrophes dropped ("won't" -> "wont"), every other run of
 * non-letters and non-digits turned into one space. Padded with a space at each end so a phrase can be
 * matched as whole words with `includes`.
 */
export function normaliseForIntent(text: string): string {
  return readMessage(text).flat;
}

const wordsOf = (flat: string): string[] => (flat.trim() === '' ? [] : flat.trim().split(' '));
const blanks = (phrase: string): string => phrase.trim().split(' ').map(() => BLANK).join(' ');

/** Every occurrence of the phrase replaced by as many blanks as it has words, so word positions stay put. */
function blankPhrase(flat: string, phrase: string): string {
  const needle = ` ${phrase} `;
  let out = flat;
  for (let at = out.indexOf(needle); at !== -1; at = out.indexOf(needle)) out = `${out.slice(0, at)} ${blanks(phrase)} ${out.slice(at + needle.length)}`;
  return out;
}

/** The same for a pattern that starts and ends with a space (not global). */
function blankPattern(flat: string, pattern: RegExp): string {
  let out = flat;
  for (let match = pattern.exec(out); match !== null; match = pattern.exec(out)) {
    out = `${out.slice(0, match.index)} ${blanks(match[0])} ${out.slice(match.index + match[0].length)}`;
  }
  return out;
}

/** The index of the word that starts at the space at `at`. */
const wordIndexAt = (flat: string, at: number): number => flat.slice(0, at).split(' ').length - 1;

/** Where the rule's phrases and patterns start in the text, as word indexes. */
function occurrences(rule: IntentRule, flat: string): number[] {
  const found: number[] = [];
  for (const phrase of rule.any) {
    const needle = ` ${phrase} `;
    for (let at = flat.indexOf(needle); at !== -1; at = flat.indexOf(needle, at + 1)) found.push(wordIndexAt(flat, at));
  }
  for (const pattern of rule.patterns ?? []) {
    for (const match of flat.matchAll(pattern)) found.push(wordIndexAt(flat, match.index));
  }
  return found;
}

// ---------------------------------------------------------------------------------------------------
// Negation and refusal
// ---------------------------------------------------------------------------------------------------

interface Scan { words: readonly string[]; breakBefore: readonly boolean[] }

/** Does the word at `j` turn round what follows it: a negator, or a way of turning something down? */
function isRefusal(words: readonly string[], j: number, negatorsOnly: boolean): boolean {
  const word = words[j];
  const before = j > 0 ? words[j - 1] : '';
  const after = j + 1 < words.length ? words[j + 1] : '';
  if (NEGATORS.has(word)) return true;
  if (negatorsOnly) return OVERCOME_WORDS.has(word);
  if (word === 'off') return after !== 'to' && OFF_AFTER.has(before);
  if (word === 'away') return AWAY_AFTER.has(before);
  if (word === 'past') return PAST_AFTER.has(before);
  if (word === 'stop' || word === 'stopped' || word === 'stopping') return !STOP_FOR.has(after);
  return REFUSAL_WORDS.has(word) || REFUSAL_PAIRS.has(`${before} ${word}`);
}

/** "didn't say no", "can't stop drinking", "never refused": a verb negator before a refusal undoes it. */
function isUndone(scan: Scan, j: number): boolean {
  const { words, breakBefore } = scan;
  const first = j > 0 && REFUSAL_PAIRS.has(`${words[j - 1]} ${words[j]}`) ? j - 1 : j;
  for (let k = first - 1, seen = 0; k >= 0 && seen < 2; k -= 1, seen += 1) {
    if (breakBefore[k + 1] || SUBJECTS.has(words[k])) return false;
    if (VERB_NEGATORS.has(words[k])) return true;
  }
  return false;
}

/**
 * Is what starts at `index` negated or turned down by the words just before it? Small words are skipped
 * ("no to the", "haven't had any"); punctuation, a subject or any other word ends the reach, so "No, I drank"
 * and "I can't shake this craving" are not negated. With `step`, one other word that is not a conjunction
 * may stand between a negation and a noun ("didn't buy any wine").
 */
function refusedBefore(scan: Scan, index: number, options: { step?: boolean; negatorsOnly?: boolean } = {}): boolean {
  const { words, breakBefore } = scan;
  let mayStep = options.step === true;
  // a phrase that brings its own subject ("i drank") can only be turned round by what leads the clause
  let afterSubject = SUBJECTS.has(words[index]);
  for (let j = index - 1, seen = 0; j >= 0 && seen < NEAR_REACH_WORDS; j -= 1, seen += 1) {
    if (breakBefore[j + 1]) return false;
    const word = words[j];
    if (afterSubject) return CLAUSE_LEADS.has(word);
    if (SUBJECTS.has(word)) {
      afterSubject = true;
      continue;
    }
    if (isRefusal(words, j, options.negatorsOnly === true)) return !isUndone(scan, j);
    if (LIGHT_WORDS.has(word)) continue;
    if (!mayStep || CONJUNCTIONS.has(word)) return false;
    mayStep = false;
  }
  return false;
}

/** The 'wide' check: any negation or maybe in the three words before, up to a clause break. */
function negatedWidely(scan: Scan, index: number): boolean {
  const { words, breakBefore } = scan;
  const ownNegation = NEGATORS.has(words[index]);
  for (let j = index - 1, seen = 0; j >= 0 && seen < WIDE_REACH_WORDS; j -= 1, seen += 1) {
    const word = words[j];
    if (breakBefore[j + 1] || CONJUNCTIONS.has(word)) return false;
    // "no I didn't drink": the "no" answers a question, it does not undo the phrase's own negation
    if (ownNegation && (word === 'no' || word === 'nope' || word === 'nah')) continue;
    if (NEGATORS.has(word) || HYPOTHETICALS.has(word)) return true;
  }
  return false;
}

/** "my partner drank a bottle", "they had a few": is the subject just before `index` someone else? */
function saidOfSomeoneElse(scan: Scan, index: number): boolean {
  const { words, breakBefore } = scan;
  for (let j = index - 1, seen = 0; j >= 0 && seen < 3; j -= 1, seen += 1) {
    if (breakBefore[j + 1]) return false;
    const word = words[j];
    if (OTHER_PRONOUNS.has(word)) return true;
    if (OTHER_PEOPLE.has(word)) return j > 0 && POSSESSIVES.has(words[j - 1]) && !(j > 1 && COMPANY_LEADS.has(words[j - 2]));
    if (!LIGHT_WORDS.has(word)) return false;
  }
  return false;
}

function ruleMatches(rule: IntentRule, message: Message): boolean {
  const start = rule.ignoreSoftDrinks ? message.soft : message.flat;
  // longest first, so a longer look-alike is not broken up by a shorter one
  const flat = [...(rule.except ?? [])].sort((a, b) => b.length - a.length).reduce(blankPhrase, start);
  const found = occurrences(rule, flat);
  if (rule.negation === undefined && rule.ownOnly === undefined) return found.length > 0;
  const scan: Scan = { words: wordsOf(flat), breakBefore: message.breakBefore };
  return found.some((index) => {
    if (rule.ownOnly && saidOfSomeoneElse(scan, index)) return false;
    return rule.negation === 'wide' ? !negatedWidely(scan, index) : !refusedBefore(scan, index, { negatorsOnly: rule.negatorsOnly });
  });
}

// ---------------------------------------------------------------------------------------------------
// What a warm line must not answer (10.12)
// ---------------------------------------------------------------------------------------------------

interface Hazards {
  /** A drink, a drinking place or a drunk state is mentioned and not turned down. */
  drink: boolean;
  /** ...and the wording is in the past. */
  past: boolean;
  means: boolean;
  concealment: boolean;
  /** A person or place of care is mentioned as something turned down. */
  careRefused: boolean;
  /** "did it again": more likely a drink than a win. */
  again: boolean;
}

function hazardsOf(message: Message): Hazards {
  const words = wordsOf(message.soft);
  const scan: Scan = { words, breakBefore: message.breakBefore };
  const has = (phrases: readonly string[]): boolean => phrases.some((phrase) => message.flat.includes(` ${phrase} `));
  const openDrink = words.some((word, index) => DRINK_WORDS.has(word) && !refusedBefore(scan, index, { step: true }));
  return {
    drink: openDrink || has(['off licence', 'off license', 'liquor store', 'bottle shop']),
    past: words.some((word) => PAST_WORDS.has(word)),
    means: words.some((word) => MEANS_WORDS.has(word)),
    concealment: words.some((word) => CONCEAL_WORDS.has(word)) || has(CONCEAL_PHRASES),
    careRefused: words.some((word, index) => CARE_WORDS.has(word) && refusedBefore(scan, index, { step: true })),
    again: has(['did it again', 'done it again', 'do it again']),
  };
}

/** How scripted Talk answers one message. */
export interface TalkReading {
  /** The intent of 9.10. */
  intent: ScriptedTalkIntent;
  /**
   * The message tells the companion something that a praise line or a cheerful goodbye must not answer
   * (a drink mentioned beside "I managed"): it is thanked for the telling from the neutral `told_me` deck,
   * which is true either way. Only ever true with `intent: 'unknown'`.
   */
  thankOnly: boolean;
}

const reading = (intent: ScriptedTalkIntent, thankOnly = false): TalkReading => ({ intent, thankOnly });

/** Where a message goes instead when a warm intent matched but the message holds something it must not answer. */
function instead(intent: MatchedIntent, hazards: Hazards): TalkReading | null {
  // medicines beside "I did it": the careful answer is company and a person to reach, never praise or thanks
  if (hazards.means) return reading('low');
  if (hazards.concealment || hazards.careRefused) return reading('unknown');
  if (hazards.drink) {
    // "I managed ... wine", "hello, I was at the pub": thanked, nothing praised, nothing assumed
    if (intent === 'win' || hazards.past) return reading('unknown', true);
    // "I'm off to the pub", "thanks, pouring a glass now": not waved off; the delay offer of 9.3
    return reading('rationalisation');
  }
  if (intent === 'win' && hazards.again) return reading('unknown', true);
  return null;
}

export interface ReadTalkOptions {
  /** Restricts the search to these intents. */
  only?: readonly ScriptedTalkIntent[];
  /**
   * A crisis card is active: only identity questions and questions about stopping keep their fixed answers
   * (R-CRISIS-TALK 6). A bare medical noun ("tablets", "dose") is not treated as a question then.
   */
  crisisActive?: boolean;
}

/** The scripted Talk reading of a message (9.10): the first rule that matches wins. */
export function readTalk(text: string, options: ReadTalkOptions = {}): TalkReading {
  const { only, crisisActive = false } = options;
  const allowed = (intent: ScriptedTalkIntent): boolean => only === undefined || only.includes(intent);
  const message = readMessage(text);
  for (const rule of RULES) {
    if (!allowed(rule.intent) || (crisisActive && rule.inCrisis !== true)) continue;
    if (!ruleMatches(rule, message)) continue;
    if (!WARM_INTENTS.includes(rule.intent)) return reading(rule.intent);
    const other = instead(rule.intent, hazardsOf(message));
    if (other === null) return rule.thankOnly ? reading('unknown', true) : reading(rule.intent);
    return allowed(other.intent) ? other : reading('unknown');
  }
  return reading('unknown');
}

/**
 * The scripted Talk intent of a message (9.10). `only` restricts the search to those intents. A message that
 * is only to be thanked (`readTalk(...).thankOnly`) has the intent `unknown` here: it is never `win`.
 */
export function matchTalkIntent(text: string, only?: readonly ScriptedTalkIntent[]): ScriptedTalkIntent {
  return readTalk(text, { only }).intent;
}

/** "Are you real / human / an AI / alive; do you have feelings; is anyone reading" (9.10, 10.9): answered locally in every mode. */
export function isIdentityQuestion(text: string): boolean {
  return matchTalkIntent(text, ['identity']) === 'identity';
}

/** The order rules are tried in is the contract's (`SCRIPTED_TALK_INTENTS`); a test keeps the two in step. */
export const INTENT_RULE_ORDER: readonly ScriptedTalkIntent[] = [...new Set<ScriptedTalkIntent>(RULES.map((rule) => rule.intent)), 'unknown'];
export { SCRIPTED_TALK_INTENTS };
