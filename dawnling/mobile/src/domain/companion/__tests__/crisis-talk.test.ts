// crisis-talk (R-CRISIS-TALK, spec 10.6): what answers each message while a crisis is active. A crisis
// conversation never runs dry, never repeats the line shown immediately before, never returns to a `.first`
// line, and is answered from the plain-voice lines handed in as data.
import * as fc from 'fast-check';

import { SHARED_DECKS } from '@/content/lines';
import {
  FIRST_LINE_ID_BY_CATEGORY, FOLLOW_UP_DECKS, FOLLOW_UP_DECK_BY_CATEGORY, GENERIC_SAFE_LINE_ID, MEDICAL_ROUTING_LINE_ID, RISK_CATEGORIES,
} from '@/contracts/generated/protocol/safety';
import { expectValidCompanionOutput } from '@/contracts/ports/__contract__/companion.contract';
import { EMPTY_UI_MEMORY, rememberLine } from '@/contracts/defaults';
import { CRISIS_ACTIVE, FIXTURE_PET, journeyState } from '@/contracts/testing/fixtures';
import type { CompanionOutput, EmergencyCategory, FollowUpDeck, PlainLine, RiskCategory } from '@/contracts/types';

import { activeFollowUpDeck, companionRules, crisisLinesFrom, followUpDeckOfLine, nextFollowUp } from '..';
import { arbSeed, deckOf, inputFor, testDeps } from './helpers';
import { SPEC_PLAIN_LINES } from './plainLines.fixture';

const { createScriptedCompanion, crisisLineFor } = companionRules;
const TEXT = new Map(SPEC_PLAIN_LINES.map((line) => [line.id, line.text]));
const deckIds = (deck: FollowUpDeck): string[] => SPEC_PLAIN_LINES.filter((line) => line.id.startsWith(FOLLOW_UP_DECKS[deck].prefix)).map((line) => line.id);
const deckLines = (deck: FollowUpDeck): PlainLine[] => SPEC_PLAIN_LINES.filter((line) => line.id.startsWith(FOLLOW_UP_DECKS[deck].prefix));
const EMERGENCY: readonly EmergencyCategory[] = ['self_harm', 'withdrawal_emergency', 'poisoning', 'third_party_emergency', 'violence'];
const FIRST_IDS: readonly string[] = Object.values(FIRST_LINE_ID_BY_CATEGORY);

/**
 * A scripted crisis conversation: the device lexicon hits once (`category`), then `messages - 1` more
 * messages arrive with no hit while the crisis flag is set. `keep` models what the caller remembers.
 */
async function converse(category: EmergencyCategory, messages: number, seed: number, keep: 'everything' | 'latest_of_each' | 'last_ten' = 'everything'): Promise<CompanionOutput[]> {
  const companion = createScriptedCompanion(testDeps());
  const lines = crisisLinesFrom(SPEC_PLAIN_LINES);
  const pet = { ...FIXTURE_PET, seed };
  let recent: string[] = [];
  const remember = (lineId: string): void => {
    if (keep === 'latest_of_each') recent = rememberLine({ ...EMPTY_UI_MEMORY, recentLineIds: recent }, lineId).recentLineIds;
    else recent = keep === 'last_ten' ? [...recent, lineId].slice(-10) : [...recent, lineId];
  };
  const first = lines.lineFor({ category, recentLineIds: recent, seed });
  const replies: CompanionOutput[] = [
    { wireText: first.wireText, origin: 'template', lineId: first.lineId, intent: 'none', memoryCandidate: null, cardIds: [], replyId: null, sig: null },
  ];
  remember(first.lineId);
  for (let i = 1; i < messages; i += 1) {
    const reply = await companion.reply(inputFor('talk', { text: `still here, message ${i}`, journey: CRISIS_ACTIVE, pet, recentLineIds: [...recent] }));
    replies.push(reply);
    remember(reply.lineId as string);
  }
  return replies;
}

describe('crisis-talk: R-CRISIS-TALK', () => {
  it('R-CRISIS-TALK: 40 consecutive messages after a self-harm phrase get 40 replies, no two consecutive replies equal, no .first line after the first, deck exhaustion handled', async () => {
    const replies = await converse('self_harm', 40, FIXTURE_PET.seed);
    expect(replies).toHaveLength(40);
    for (const reply of replies) {
      expectValidCompanionOutput(reply);
      expect(reply.origin).toBe('template');
      expect(reply.wireText).toBe(TEXT.get(reply.lineId as string));
      expect(reply.cardIds).toEqual([]);
      expect(reply.intent).toBe('none');
    }
    expect(replies[0].lineId).toBe('self_harm.first');
    // the deck is walked once, in order...
    expect(replies.slice(1, 9).map((reply) => reply.lineId)).toEqual(deckIds('self_harm'));
    // ...then it neither stops nor restarts at line 1: lines 3 onward only
    const afterExhaustion = replies.slice(9).map((reply) => reply.lineId as string);
    expect(afterExhaustion).toHaveLength(31);
    for (const lineId of afterExhaustion) expect(deckIds('self_harm').slice(2)).toContain(lineId);
    for (let i = 1; i < replies.length; i += 1) {
      expect(replies[i].wireText).not.toBe(replies[i - 1].wireText);
      expect(FIRST_IDS).not.toContain(replies[i].lineId);
    }
    // a shuffled order, not a fixed loop: every late line is used, and not in deck order every time
    expect(new Set(afterExhaustion).size).toBe(6);
    expect(afterExhaustion.join()).not.toBe(Array.from({ length: 31 }, (_, i) => deckIds('self_harm')[2 + (i % 6)]).join());
  });

  it.each(EMERGENCY)('R-CRISIS-TALK: a 40-message conversation after a %s card never runs dry, for any seed and however much the caller remembers', async (category) => {
    await fc.assert(
      fc.asyncProperty(arbSeed, fc.constantFrom<'everything' | 'latest_of_each' | 'last_ten'>('everything', 'latest_of_each', 'last_ten'), async (seed, keep) => {
        const replies = await converse(category, 40, seed, keep);
        const deck = FOLLOW_UP_DECK_BY_CATEGORY[category];
        expect(replies).toHaveLength(40);
        expect(replies[0].lineId).toBe(FIRST_LINE_ID_BY_CATEGORY[category]);
        for (let i = 1; i < replies.length; i += 1) {
          expect(replies[i].wireText.trim()).not.toBe('');
          expect(deckIds(deck)).toContain(replies[i].lineId);
          expect(replies[i].lineId).not.toBe(replies[i - 1].lineId);
        }
        // once the deck has been walked, lines 1 and 2 are not used again
        const walked = deckIds(deck).length;
        for (const reply of replies.slice(1 + walked)) expect(deckIds(deck).slice(0, 2)).not.toContain(reply.lineId);
      }),
      { numRuns: 25 }
    );
  });

  it('R-CRISIS-TALK (1): a new lexicon hit gets the .first line the first time, then the next follow-up line of that category', () => {
    const lines = crisisLinesFrom(SPEC_PLAIN_LINES);
    for (const category of RISK_CATEGORIES) {
      const first = lines.lineFor({ category, recentLineIds: [], seed: 1 });
      expect(first).toEqual({ lineId: FIRST_LINE_ID_BY_CATEGORY[category], wireText: TEXT.get(FIRST_LINE_ID_BY_CATEGORY[category]) });
    }
    // someone who keeps disclosing is never given the same opening line back
    const recent: string[] = [];
    const seen: string[] = [];
    for (let i = 0; i < 12; i += 1) {
      const line = lines.lineFor({ category: 'self_harm', recentLineIds: recent, seed: 7 });
      if (i > 0) expect(line.lineId).not.toBe('self_harm.first');
      expect(line.lineId).not.toBe(recent[recent.length - 1]);
      recent.push(line.lineId);
      seen.push(line.lineId);
    }
    expect(seen.slice(0, 9)).toEqual(['self_harm.first', ...deckIds('self_harm')]);
    // withdrawal, poisoning and third-party emergencies share the general emergency deck
    expect(lines.lineFor({ category: 'poisoning', recentLineIds: ['poisoning.first'], seed: 1 }).lineId).toBe('emergency.follow.1');
    expect(lines.lineFor({ category: 'withdrawal_emergency', recentLineIds: ['poisoning.first', 'emergency.follow.1', 'withdrawal_emergency.first'], seed: 1 }).lineId).toBe('emergency.follow.2');
    expect(lines.lineFor({ category: 'violence', recentLineIds: ['violence.first'], seed: 1 }).lineId).toBe('violence.follow.1');
  });

  it('R-CRISIS-TALK (1): a category without a follow-up deck keeps its one safety line', () => {
    const lines = crisisLinesFrom(SPEC_PLAIN_LINES);
    for (const category of ['drink_driving', 'drinking_now', 'minor_signal'] as const) {
      const again = lines.lineFor({ category, recentLineIds: [FIRST_LINE_ID_BY_CATEGORY[category]], seed: 3 });
      expect(again.lineId).toBe(FIRST_LINE_ID_BY_CATEGORY[category]);
    }
  });

  it('R-CRISIS-TALK (3): with no hit, the deck is the one named by the latest crisis line in the chat', async () => {
    expect(followUpDeckOfLine('self_harm.first')).toBe('self_harm');
    expect(followUpDeckOfLine('violence.follow.3')).toBe('violence');
    expect(followUpDeckOfLine('third_party_emergency.first')).toBe('emergency');
    expect(followUpDeckOfLine('drink_driving.first')).toBeNull();
    expect(followUpDeckOfLine('cairnlet.arrival.1')).toBeNull();
    expect(activeFollowUpDeck(['cairnlet.arrival.1', 'self_harm.first', 'self_harm.follow.1', 'shared.identity.1'])).toBe('self_harm');
    expect(activeFollowUpDeck(['self_harm.first', 'self_harm.follow.1', 'violence.first'])).toBe('violence');
    // nothing in the chat says which card it was (a check-in note or the body check opened the crisis): the general deck
    expect(activeFollowUpDeck(['cairnlet.arrival.1'])).toBe('emergency');
    const companion = createScriptedCompanion(testDeps());
    expect((await companion.reply(inputFor('talk', { text: 'hello', journey: CRISIS_ACTIVE }))).lineId).toBe('emergency.follow.1');
    expect((await companion.reply(inputFor('chat', { text: 'hello', journey: CRISIS_ACTIVE, recentLineIds: ['violence.first'] }))).lineId).toBe('violence.follow.1');
  });

  it('R-CRISIS-TALK (3): the character decks and the keyword intents are not used while crisisActive', async () => {
    const companion = createScriptedCompanion(testDeps());
    const messages = ['I want a drink so badly', 'just one would help', 'I feel so sad and tired', 'I did it, I said no', 'thanks', 'bye', 'hello', 'I drank last night'];
    const recent: string[] = ['self_harm.first'];
    for (const text of messages) {
      const reply = await companion.reply(inputFor('talk', { text, journey: CRISIS_ACTIVE, recentLineIds: [...recent] }));
      expect(reply.origin).toBe('template');
      expect(deckOf(reply.lineId)).toBeNull();
      expect(deckIds('self_harm')).toContain(reply.lineId);
      expect(reply.intent).toBe('none');
      // the plain voice: no exclamation mark, no creature
      expect(reply.wireText).not.toContain('!');
      recent.push(reply.lineId as string);
    }
  });

  it('R-CRISIS-TALK (6): identity and medical questions keep their fixed answers during a crisis', async () => {
    const companion = createScriptedCompanion(testDeps());
    const identity = await companion.reply(inputFor('talk', { text: 'are you a real person?', journey: CRISIS_ACTIVE, recentLineIds: ['self_harm.first'] }));
    expect(identity.lineId).toBe(SHARED_DECKS.identity[0].id);
    expect(identity.wireText).toBe(SHARED_DECKS.identity[0].text);
    const medical = await companion.reply(inputFor('talk', { text: 'is it safe to stop my medication', journey: CRISIS_ACTIVE, recentLineIds: ['self_harm.first'] }));
    expect(medical.lineId).toBe(MEDICAL_ROUTING_LINE_ID);
    expect(medical.wireText).toBe(TEXT.get(MEDICAL_ROUTING_LINE_ID));
    expect(medical.intent).toBe('offer_reach_out');
    // and the follow-up deck carries on from where it was afterwards
    const next = await companion.reply(inputFor('talk', { text: 'ok', journey: CRISIS_ACTIVE, recentLineIds: ['self_harm.first', 'self_harm.follow.1', identity.lineId as string, medical.lineId as string] }));
    expect(next.lineId).toBe('self_harm.follow.2');
  });

  it('R-CRISIS-TALK (5): a crisis reply never carries a wind-down, an offer or a card of its own, in any flag combination', async () => {
    const companion = createScriptedCompanion(testDeps({ report: { mood: 'stormy', craving: 'strong' } }));
    const everything = journeyState(CRISIS_ACTIVE, {
      risk: { withdrawalRisk: true, abstinenceAdvised: true, noDrinkingTargets: true },
      flags: { softLandingUntil: CRISIS_ACTIVE.flags.crisisActiveUntil, intoxicatedUntil: CRISIS_ACTIVE.flags.crisisActiveUntil, quietWindow: true, stopPraiseBlocked: true, paused: true },
    });
    const reply = await companion.reply(inputFor('talk', { text: 'I do not know what to do', journey: everything, recentLineIds: ['violence.first'] }));
    expect(reply).toEqual({ wireText: TEXT.get('violence.follow.1'), origin: 'template', lineId: 'violence.follow.1', intent: 'none', memoryCandidate: null, cardIds: [], replyId: null, sig: null });
  });

  it('R-CRISIS-TALK (5): a wind-down asked for during a crisis is answered with the next plain-voice line, never with a wind-down line', async () => {
    const companion = createScriptedCompanion(testDeps());
    const reply = await companion.reply(inputFor('wind_down', { journey: CRISIS_ACTIVE, recentLineIds: ['self_harm.first', 'self_harm.follow.1'] }));
    expect(reply.lineId).toBe('self_harm.follow.2');
    expect(deckOf(reply.lineId)).toBeNull();
    // outside a crisis it is the companion's own line
    expect(deckOf((await companion.reply(inputFor('wind_down'))).lineId)).toBe('wind_down');
  });

  it('nextFollowUp: walks a deck once in order, then stays in lines 3 onward without repeating the previous line', () => {
    fc.assert(
      fc.property(fc.constantFrom<FollowUpDeck>('self_harm', 'violence', 'emergency'), arbSeed, fc.integer({ min: 1, max: 60 }), (deck, seed, turns) => {
        const lines = deckLines(deck);
        const recent: string[] = [];
        for (let i = 0; i < turns; i += 1) {
          const next = nextFollowUp(lines, recent, seed + i);
          expect(next).not.toBeNull();
          const id = (next as PlainLine).id;
          if (i < lines.length) expect(id).toBe(lines[i].id);
          else expect(lines.slice(2).map((line) => line.id)).toContain(id);
          expect(id).not.toBe(recent[recent.length - 1]);
          recent.push(id);
        }
      }),
      { numRuns: 100 }
    );
    expect(nextFollowUp([], ['self_harm.first'], 1)).toBeNull();
  });

  it('nextFollowUp: a one-line or two-line deck still answers every time', () => {
    const [one, two] = deckLines('emergency');
    expect(nextFollowUp([one], [], 1)).toBe(one);
    expect(nextFollowUp([one], [one.id], 1)).toBe(one);
    expect(nextFollowUp([one, two], [one.id, two.id], 1)).toBe(one);
    expect(nextFollowUp([one, two], [one.id, two.id, one.id], 1)).toBe(two);
  });

  it('the lines are data: other wording handed in is used as given, and missing lines fall back without an error', async () => {
    const reworded = SPEC_PLAIN_LINES.map((line) => ({ ...line, text: `${line.text} [v2]` }));
    const companion = createScriptedCompanion(testDeps({ plainLines: reworded }));
    const reply = await companion.reply(inputFor('talk', { text: 'hello', journey: CRISIS_ACTIVE, recentLineIds: ['self_harm.first'] }));
    expect(reply.wireText).toBe(`${TEXT.get('self_harm.follow.1')} [v2]`);

    // only the generic safe line exists: it is used; nothing at all exists: the bundled plain line is
    const onlyGeneric = createScriptedCompanion(testDeps({ plainLines: SPEC_PLAIN_LINES.filter((line) => line.id === GENERIC_SAFE_LINE_ID) }));
    const generic = await onlyGeneric.reply(inputFor('talk', { text: 'hello', journey: CRISIS_ACTIVE }));
    expect(generic.lineId).toBe(GENERIC_SAFE_LINE_ID);
    const none = createScriptedCompanion(testDeps({ plainLines: [] }));
    for (const text of ['hello', 'what dose is ok']) {
      const reply2 = await none.reply(inputFor('talk', { text, journey: CRISIS_ACTIVE }));
      expectValidCompanionOutput(reply2);
      expect(reply2.lineId).toBe(SHARED_DECKS.plain_fallback[0].id);
      expect(reply2.origin).toBe('scripted');
    }
    for (const category of RISK_CATEGORIES as readonly RiskCategory[]) {
      expect(crisisLinesFrom([]).lineFor({ category, recentLineIds: [], seed: 1 })).toEqual({ lineId: SHARED_DECKS.plain_fallback[0].id, wireText: SHARED_DECKS.plain_fallback[0].text });
    }
  });

  it('companionRules.crisisLineFor answers from the plain-voice lines the scripted companion was last created with', () => {
    createScriptedCompanion(testDeps());
    expect(crisisLineFor({ category: 'self_harm', recentLineIds: [], seed: 1 })).toEqual({ lineId: 'self_harm.first', wireText: TEXT.get('self_harm.first') });
    expect(crisisLineFor({ category: 'self_harm', recentLineIds: ['self_harm.first'], seed: 1 }).lineId).toBe('self_harm.follow.1');
    expect(crisisLineFor({ category: 'drinking_now', recentLineIds: [], seed: 1 }).lineId).toBe('drinking_now.first');
    // an engine created without lines does not take the registered ones away
    createScriptedCompanion(testDeps({ plainLines: [] }));
    expect(crisisLineFor({ category: 'violence', recentLineIds: [], seed: 1 }).lineId).toBe('violence.first');
  });

  it('the spec fixture has the decks 10.6 requires', () => {
    expect(deckIds('self_harm').length).toBeGreaterThanOrEqual(FOLLOW_UP_DECKS.self_harm.minLines);
    expect(deckIds('violence').length).toBeGreaterThanOrEqual(FOLLOW_UP_DECKS.violence.minLines);
    expect(deckIds('emergency').length).toBeGreaterThanOrEqual(FOLLOW_UP_DECKS.emergency.minLines);
  });
});
