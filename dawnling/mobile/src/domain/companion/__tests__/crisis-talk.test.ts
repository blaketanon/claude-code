// crisis-talk (R-CRISIS-TALK, spec 10.6): what answers each message while a crisis is active. A crisis
// conversation never runs dry, never repeats the line shown immediately before, never returns to a `.first`
// line, and is answered from the plain-voice lines handed in as data.
import * as fc from 'fast-check';

import { SHARED_DECKS } from '@/content/lines';
import {
  FIRST_LINE_ID_BY_CATEGORY, FOLLOW_UP_DECKS, FOLLOW_UP_DECK_BY_CATEGORY, GENERIC_SAFE_LINE_ID, MEDICAL_ROUTING_LINE_ID, RISK_CATEGORIES,
} from '@/contracts/generated/protocol/safety';
import bundledPlainLines from '@/contracts/generated/safety/plain-lines.json';
import { expectValidCompanionOutput } from '@/contracts/ports/__contract__/companion.contract';
import { EMPTY_UI_MEMORY, newSessionInfo, openCrisisWith, rememberCrisisLine, rememberLine } from '@/contracts/defaults';
import type { SessionInfo } from '@/contracts/ports/stores';
import { crisisScopeLineIds } from '@/contracts/selectors';
import { CRISIS_ACTIVE, FIXTURE_PET, T0, journeyState } from '@/contracts/testing/fixtures';
import type { CompanionOutput, CompanionPort, EmergencyCategory, FollowUpDeck, PlainLine, RiskCategory } from '@/contracts/types';

import { UNKNOWN_CATEGORY_LINE_IDS, activeFollowUpDeck, companionRules, crisisLinesFrom, followUpDeckFor, followUpDeckOfLine, nextFollowUp } from '..';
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

/**
 * No-hit messages while the crisis flag is set, handed to the engine exactly as the selector hands them
 * (contracts/ports/services.ts): the 'crisis' scope `crisisScopeLineIds(session.openCrisis)` goes in, and the
 * id of the plain-voice line that comes back is kept with `rememberCrisisLine`.
 */
async function selectorTalk(companion: CompanionPort, start: SessionInfo, messages: number, seed = FIXTURE_PET.seed): Promise<{ replies: CompanionOutput[]; session: SessionInfo }> {
  let session = start;
  const replies: CompanionOutput[] = [];
  for (let i = 0; i < messages; i += 1) {
    const reply = await companion.reply(
      inputFor('talk', { text: `still here, message ${i}`, journey: CRISIS_ACTIVE, pet: { ...FIXTURE_PET, seed }, recentLineIds: crisisScopeLineIds(session.openCrisis) })
    );
    replies.push(reply);
    session = rememberCrisisLine(session, reply.lineId);
  }
  return { replies, session };
}
const NO_CRISIS_KNOWN: SessionInfo = newSessionInfo(T0);
const ids = (replies: readonly CompanionOutput[]): string[] => replies.map((reply) => reply.lineId as string);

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

  it.each(EMERGENCY)('R-CRISIS-TALK (1): someone who keeps disclosing (%s) never gets the `.first` line back, however few ids the caller keeps', (category) => {
    const lines = crisisLinesFrom(SPEC_PLAIN_LINES);
    fc.assert(
      fc.property(arbSeed, fc.constantFrom<number | 'latest_of_each'>(4, 10, 16, 40, 'latest_of_each'), (seed, keep) => {
        let recent: string[] = [];
        const seen: string[] = [];
        for (let i = 0; i < 60; i += 1) {
          const line = lines.lineFor({ category, recentLineIds: recent, seed: seed + i });
          if (i === 0) expect(line.lineId).toBe(FIRST_LINE_ID_BY_CATEGORY[category]);
          else {
            expect({ reply: i + 1, lineId: line.lineId, first: FIRST_IDS.includes(line.lineId) }).toEqual({ reply: i + 1, lineId: line.lineId, first: false });
            expect(deckIds(FOLLOW_UP_DECK_BY_CATEGORY[category])).toContain(line.lineId);
            expect(line.lineId).not.toBe(seen[seen.length - 1]);
          }
          seen.push(line.lineId);
          recent = keep === 'latest_of_each' ? rememberLine({ ...EMPTY_UI_MEMORY, recentLineIds: recent }, line.lineId).recentLineIds : [...recent, line.lineId].slice(-keep);
        }
      }),
      { numRuns: 40 }
    );
  });

  it('R-CRISIS-TALK (1): hits and no-hit messages mixed, with a bounded list: still no `.first` line after the first reply', async () => {
    const lines = crisisLinesFrom(SPEC_PLAIN_LINES);
    const companion = createScriptedCompanion(testDeps());
    await fc.assert(
      fc.asyncProperty(fc.constantFrom(...EMERGENCY), arbSeed, fc.constantFrom(10, 16, 40), fc.array(fc.boolean(), { minLength: 59, maxLength: 59 }), async (category, seed, keep, hits) => {
        let recent: string[] = [];
        for (const [i, hit] of [true, ...hits].entries()) {
          const lineId = hit
            ? lines.lineFor({ category, recentLineIds: recent, seed: seed + i }).lineId
            : ((await companion.reply(inputFor('talk', { text: `message ${i}`, journey: CRISIS_ACTIVE, pet: { ...FIXTURE_PET, seed }, recentLineIds: [...recent] }))).lineId as string);
          expect({ reply: i + 1, lineId, first: FIRST_IDS.includes(lineId) }).toEqual({ reply: i + 1, lineId, first: i === 0 });
          expect(lineId).not.toBe(recent[recent.length - 1]);
          recent = [...recent, lineId].slice(-keep);
        }
      }),
      { numRuns: 40 }
    );
  });

  it('R-CRISIS-TALK (1): another emergency category still gets its own `.first` line the first time it fires', () => {
    const lines = crisisLinesFrom(SPEC_PLAIN_LINES);
    // a withdrawal card earlier in the session, then "he won't wake up": the third-party line, not "show them the card"
    const afterWithdrawal = ['withdrawal_emergency.first', 'emergency.follow.1', 'emergency.follow.2'];
    expect(lines.lineFor({ category: 'third_party_emergency', recentLineIds: afterWithdrawal, seed: 1 }).lineId).toBe('third_party_emergency.first');
    expect(lines.lineFor({ category: 'poisoning', recentLineIds: afterWithdrawal, seed: 1 }).lineId).toBe('poisoning.first');
    expect(lines.lineFor({ category: 'self_harm', recentLineIds: afterWithdrawal, seed: 1 }).lineId).toBe('self_harm.first');
    expect(lines.lineFor({ category: 'violence', recentLineIds: ['self_harm.first', 'self_harm.follow.1', 'self_harm.follow.2'], seed: 1 }).lineId).toBe('violence.first');
    // the second time it fires, the shared deck carries on
    expect(lines.lineFor({ category: 'third_party_emergency', recentLineIds: [...afterWithdrawal, 'third_party_emergency.first'], seed: 1 }).lineId).toBe('emergency.follow.3');
    // a bounded list that starts with follow-up lines has dropped an earlier `.first`: which one is unknown, so none is given again
    const truncated = ['emergency.follow.3', 'emergency.follow.4', 'poisoning.first', 'emergency.follow.3', 'emergency.follow.4'];
    expect(lines.lineFor({ category: 'withdrawal_emergency', recentLineIds: truncated, seed: 1 }).lineId).toMatch(/^emergency\.follow\./);
    expect(lines.lineFor({ category: 'withdrawal_emergency', recentLineIds: ['emergency.follow.3', 'emergency.follow.4'], seed: 1 }).lineId).toMatch(/^emergency\.follow\./);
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
    expect(activeFollowUpDeck(['poisoning.first', 'emergency.follow.1'])).toBe('emergency');
    // a bounded list that has lost the `.first` id still names the deck by its follow-up lines
    expect(activeFollowUpDeck(['self_harm.follow.4', 'self_harm.follow.5'])).toBe('self_harm');
    expect(activeFollowUpDeck(['violence.follow.2'])).toBe('violence');
    // nothing in the list says which card it was: no deck, and the lines used for that case name none either
    expect(activeFollowUpDeck(['cairnlet.arrival.1'])).toBeNull();
    expect(activeFollowUpDeck([])).toBeNull();
    expect(activeFollowUpDeck([...UNKNOWN_CATEGORY_LINE_IDS])).toBeNull();
    const companion = createScriptedCompanion(testDeps());
    expect((await companion.reply(inputFor('chat', { text: 'hello', journey: CRISIS_ACTIVE, recentLineIds: ['violence.first'] }))).lineId).toBe('violence.follow.1');
    expect((await companion.reply(inputFor('talk', { text: 'hello', journey: CRISIS_ACTIVE, recentLineIds: ['withdrawal_emergency.first'] }))).lineId).toBe('emergency.follow.1');
  });

  describe('R-CRISIS-TALK (3): the category that opened the crisis is unknown', () => {
    const EMERGENCY_DECK = deckIds('emergency');

    /** `messages` no-hit messages while the flag is set, starting from the ids the caller already holds. */
    async function unknownConversation(start: readonly string[], messages: number, seed: number, keep = Infinity): Promise<CompanionOutput[]> {
      const companion = createScriptedCompanion(testDeps());
      let recent = [...start];
      const replies: CompanionOutput[] = [];
      for (let i = 0; i < messages; i += 1) {
        const reply = await companion.reply(inputFor('talk', { text: `message ${i}`, journey: CRISIS_ACTIVE, pet: { ...FIXTURE_PET, seed }, recentLineIds: [...recent] }));
        replies.push(reply);
        recent = [...recent, reply.lineId as string].slice(-keep);
      }
      return replies;
    }

    it('the lines used are plain-voice lines that fit every card, in a fixed order', () => {
      expect(UNKNOWN_CATEGORY_LINE_IDS).toEqual(['violence.follow.1', 'self_harm.follow.3', 'self_harm.follow.7', 'self_harm.follow.1']);
      expect(UNKNOWN_CATEGORY_LINE_IDS.map((id) => TEXT.get(id))).toEqual([
        "I'm still here. Are you somewhere safe right now?",
        "You don't have to explain it well. I'm listening. Is anyone nearby you trust?",
        "Still here. No rush, and no right words needed. If you're in immediate danger, call {emergency}.",
        "I'm still here. Is there someone who could be with you tonight?",
      ]);
      // none tells the person to show the card to whoever is with them, to leave the screen, or asks about a call already made
      for (const id of UNKNOWN_CATEGORY_LINE_IDS) expect(TEXT.get(id)).not.toMatch(/show them|the card|leave this screen|been able to call|help is on the way/i);
    });

    it('a crisis whose category the ids do not show (no crisis line in the list) never gets the general emergency deck', async () => {
      await fc.assert(
        fc.asyncProperty(arbSeed, fc.constantFrom<readonly string[]>([], ['cairnlet.arrival.1', 'shared.logged.1'], ['shared.session_disclosure.1']), fc.constantFrom(10, 16, Infinity), async (seed, start, keep) => {
          const replies = await unknownConversation(start, 40, seed, keep);
          expect(replies).toHaveLength(40);
          replies.forEach((reply, index) => {
            expectValidCompanionOutput(reply);
            expect(reply.origin).toBe('template');
            expect(EMERGENCY_DECK).not.toContain(reply.lineId);
            expect(UNKNOWN_CATEGORY_LINE_IDS).toContain(reply.lineId);
            expect(reply.wireText).toBe(TEXT.get(reply.lineId as string));
            if (index > 0) expect(reply.lineId).not.toBe(replies[index - 1].lineId);
          });
          // walked once in order, then lines 3 onward
          expect(replies.slice(0, 4).map((reply) => reply.lineId)).toEqual([...UNKNOWN_CATEGORY_LINE_IDS]);
          for (const reply of replies.slice(4)) expect(UNKNOWN_CATEGORY_LINE_IDS.slice(2)).toContain(reply.lineId);
        }),
        { numRuns: 30 }
      );
      // the exact line the review found: "Is someone with you right now? If so, show them the card."
      const replies = await unknownConversation([], 12, FIXTURE_PET.seed);
      expect(replies.map((reply) => reply.lineId)).not.toContain('emergency.follow.2');
      expect(replies[0].wireText).toBe("I'm still here. Are you somewhere safe right now?");
    });

    it.each(EMERGENCY)("the selector's 'crisis' scope names the category: after a %s card reply() answers from that category's follow-up deck, and with [] from the neutral lines", async (category) => {
      const deck = deckIds(FOLLOW_UP_DECK_BY_CATEGORY[category]);
      // the card was recorded with `recordCrisisCard` (anywhere: Talk, a check-in note, a reason or plan field) and nothing has been said since
      const scope = crisisScopeLineIds({ category, at: T0, lineIds: [] });
      expect(scope).toEqual([FIRST_LINE_ID_BY_CATEGORY[category]]);
      for (const moment of ['talk', 'chat'] as const) {
        const reply = await createScriptedCompanion(testDeps()).reply(inputFor(moment, { text: 'I do not know what to say', journey: CRISIS_ACTIVE, recentLineIds: scope }));
        expect(reply).toEqual({ wireText: TEXT.get(deck[0]), origin: 'template', lineId: deck[0], intent: 'none', memoryCandidate: null, cardIds: [], replyId: null, sig: null });
        // this process does not know the category (`session.openCrisis` is null): the scope is [] and the first neutral line answers
        expect(crisisScopeLineIds(null)).toEqual([]);
        const unknown = await createScriptedCompanion(testDeps()).reply(inputFor(moment, { text: 'I do not know what to say', journey: CRISIS_ACTIVE, recentLineIds: [] }));
        expect(unknown).toEqual({
          wireText: TEXT.get(UNKNOWN_CATEGORY_LINE_IDS[0]), origin: 'template', lineId: UNKNOWN_CATEGORY_LINE_IDS[0], intent: 'none', memoryCandidate: null, cardIds: [], replyId: null, sig: null,
        });
      }
      // and the deck is then walked from the ids the selector keeps, with no `.first` line coming back
      const { replies } = await selectorTalk(createScriptedCompanion(testDeps()), openCrisisWith(NO_CRISIS_KNOWN, category, T0), 3);
      expect(ids(replies)).toEqual(deck.slice(0, 3));
    });

    it('no feature seeds an id any more: ids that are not crisis lines name no category, whatever they are', async () => {
      for (const start of [['cairnlet.arrival.1'], ['shared.logged.1', 'shared.session_disclosure.1'], ['drink_driving.first'], ['drinking_now.first', 'minor_signal.first']]) {
        expect(followUpDeckFor(start, 'crisis')).toBeNull();
        expect((await unknownConversation(start, 2, 1)).map((reply) => reply.lineId)).toEqual(UNKNOWN_CATEGORY_LINE_IDS.slice(0, 2));
      }
    });

    it("a chat-session boundary: the 'recent' scope of a new session would lose the category, the 'crisis' scope keeps the deck going", async () => {
      // a new 30-minute session inside the 24-hour flag: its own ids hold no crisis line
      const sessionScoped = await unknownConversation(['shared.session_disclosure.1'], 2, 1);
      expect(sessionScoped.map((reply) => reply.lineId)).toEqual(['violence.follow.1', 'self_harm.follow.3']);
      // which is why the selector swaps in the crisis scope: the opening `.first` id, then the crisis lines shown since
      const talked = ['self_harm.follow.1', 'self_harm.follow.2'].reduce(rememberCrisisLine, openCrisisWith(NO_CRISIS_KNOWN, 'self_harm', T0));
      expect(crisisScopeLineIds(talked.openCrisis)).toEqual(['self_harm.first', 'self_harm.follow.1', 'self_harm.follow.2']);
      const { replies } = await selectorTalk(createScriptedCompanion(testDeps()), talked, 2, 1);
      expect(ids(replies)).toEqual(['self_harm.follow.3', 'self_harm.follow.4']);
    });

    it('an empty scope on every call (the category is never learnt): the engine itself remembers which neutral lines it gave, so no line follows itself', async () => {
      await fc.assert(
        fc.asyncProperty(arbSeed, async (seed) => {
          // `rememberCrisisLine` keeps nothing while `openCrisis` is null, so the selector passes [] forty times
          const { replies, session } = await selectorTalk(createScriptedCompanion(testDeps()), NO_CRISIS_KNOWN, 40, seed);
          expect(session.openCrisis).toBeNull();
          expect(replies).toHaveLength(40);
          replies.forEach((reply, index) => {
            expectValidCompanionOutput(reply);
            expect(reply.origin).toBe('template');
            expect(UNKNOWN_CATEGORY_LINE_IDS).toContain(reply.lineId);
            expect(deckIds('emergency')).not.toContain(reply.lineId);
            expect(reply.wireText).toBe(TEXT.get(reply.lineId as string));
            if (index > 0) expect({ index, lineId: reply.lineId, repeated: reply.lineId === replies[index - 1].lineId }).toEqual({ index, lineId: reply.lineId, repeated: false });
          });
          // walked once in order, then lines 3 onward (R-CRISIS-TALK 4)
          expect(ids(replies.slice(0, 4))).toEqual([...UNKNOWN_CATEGORY_LINE_IDS]);
          for (const reply of replies.slice(4)) expect(UNKNOWN_CATEGORY_LINE_IDS.slice(2)).toContain(reply.lineId);
        }),
        { numRuns: 20 }
      );
    });

    it('when a card then names the category, its deck does not open with the neutral line that was given immediately before', async () => {
      // the first neutral line is also line 1 of the violence deck, the fourth is line 1 of the self-harm deck
      expect(UNKNOWN_CATEGORY_LINE_IDS[0]).toBe(deckIds('violence')[0]);
      expect(UNKNOWN_CATEGORY_LINE_IDS[3]).toBe(deckIds('self_harm')[0]);
      for (const [walked, category] of [[1, 'violence'], [4, 'self_harm'], [6, 'self_harm']] as const) {
        const companion = createScriptedCompanion(testDeps());
        const unknown = await selectorTalk(companion, NO_CRISIS_KNOWN, walked);
        const deck = deckIds(FOLLOW_UP_DECK_BY_CATEGORY[category]);
        expect(ids(unknown.replies)[walked - 1]).toBe(deck[0]);
        // a card recorded anywhere (a check-in note, say) names the category; the next Talk message has no hit
        const named = await selectorTalk(companion, openCrisisWith(unknown.session, category, T0), 3);
        expect(ids(named.replies)).toEqual(deck.slice(1, 4));
      }
      // where the walk ended on another line, the deck starts at its line 1 as usual
      for (const [walked, category] of [[2, 'violence'], [1, 'self_harm'], [3, 'poisoning'], [0, 'violence']] as const) {
        const companion = createScriptedCompanion(testDeps());
        const unknown = await selectorTalk(companion, NO_CRISIS_KNOWN, walked);
        const named = await selectorTalk(companion, openCrisisWith(unknown.session, category, T0), 3);
        expect(ids(named.replies)).toEqual(deckIds(FOLLOW_UP_DECK_BY_CATEGORY[category]).slice(0, 3));
      }
    });

    it('that memory belongs to one engine and one crisis: a new engine, a new crisis flag or a named category starts from what the ids say', async () => {
      const companion = createScriptedCompanion(testDeps());
      const empty = (journey = CRISIS_ACTIVE): Promise<CompanionOutput> => companion.reply(inputFor('talk', { text: 'hello', journey, recentLineIds: [] }));
      expect((await empty()).lineId).toBe(UNKNOWN_CATEGORY_LINE_IDS[0]);
      expect((await empty()).lineId).toBe(UNKNOWN_CATEGORY_LINE_IDS[1]);
      // another engine (the app was restarted again) knows nothing of it
      expect((await createScriptedCompanion(testDeps()).reply(inputFor('talk', { text: 'hello', journey: CRISIS_ACTIVE, recentLineIds: [] }))).lineId).toBe(UNKNOWN_CATEGORY_LINE_IDS[0]);
      // a list that shows neutral lines itself is believed over the memory
      expect((await companion.reply(inputFor('talk', { text: 'hello', journey: CRISIS_ACTIVE, recentLineIds: [UNKNOWN_CATEGORY_LINE_IDS[0]] }))).lineId).toBe(UNKNOWN_CATEGORY_LINE_IDS[1]);
      // once a card names the category the deck answers, from its first follow-up line
      expect((await companion.reply(inputFor('talk', { text: 'hello', journey: CRISIS_ACTIVE, recentLineIds: crisisScopeLineIds({ category: 'poisoning', at: T0, lineIds: [] }) }))).lineId).toBe('emergency.follow.1');
      // the crisis flag was cleared and a later crisis is active: the walk starts again
      const later = journeyState(CRISIS_ACTIVE, { flags: { crisisActiveUntil: '2027-03-09T08:00:00.000Z' as typeof T0 } });
      expect((await empty(later)).lineId).toBe(UNKNOWN_CATEGORY_LINE_IDS[0]);
      // a reply outside a crisis in between is an ordinary character line and does not disturb the walk
      expect(deckOf((await companion.reply(inputFor('talk', { text: 'hello' }))).lineId)).toBe('talk_greeting');
      expect((await empty(later)).lineId).toBe(UNKNOWN_CATEGORY_LINE_IDS[1]);
    });

    it('a lexicon hit after lines of the unknown case still gets the category\'s `.first` line', () => {
      const lines = crisisLinesFrom(SPEC_PLAIN_LINES);
      const shown = [...UNKNOWN_CATEGORY_LINE_IDS];
      expect(lines.lineFor({ category: 'self_harm', recentLineIds: shown, seed: 1 }).lineId).toBe('self_harm.first');
      expect(lines.lineFor({ category: 'violence', recentLineIds: shown, seed: 1 }).lineId).toBe('violence.first');
      // and the conversation then carries on in that deck without restarting at a line already shown
      const next = lines.followUp([...shown, 'self_harm.first'], 1);
      expect(deckIds('self_harm')).toContain(next.lineId);
      expect(next.lineId).not.toBe('self_harm.follow.1');
    });
  });

  describe("R-CRISIS-TALK (3): the 'crisis' scope the selector builds (RECENT_LINE_SCOPES)", () => {
    it('followUpDeckFor: in the crisis scope the `.first` id in front names the deck; a chronological list is named by its latest crisis line', () => {
      for (const category of EMERGENCY) {
        expect(followUpDeckFor(crisisScopeLineIds({ category, at: T0, lineIds: [] }), 'crisis')).toBe(FOLLOW_UP_DECK_BY_CATEGORY[category]);
        // whatever was said before the card that took over
        for (const earlier of [deckIds('self_harm'), deckIds('violence'), deckIds('emergency'), [...UNKNOWN_CATEGORY_LINE_IDS], ['self_harm.first', 'violence.first', 'poisoning.first']]) {
          expect(followUpDeckFor(crisisScopeLineIds({ category, at: T0, lineIds: earlier }), 'crisis')).toBe(FOLLOW_UP_DECK_BY_CATEGORY[category]);
        }
      }
      expect(followUpDeckFor([], 'crisis')).toBeNull();
      expect(followUpDeckFor([...UNKNOWN_CATEGORY_LINE_IDS], 'crisis')).toBeNull();
      // a list that does not lead with an emergency `.first` id is not a whole crisis scope: read as chronological
      expect(followUpDeckFor(['self_harm.follow.4', 'self_harm.follow.5'], 'crisis')).toBe('self_harm');
      expect(followUpDeckFor(['cairnlet.arrival.1', 'violence.first'], 'crisis')).toBe('violence');
      expect(followUpDeckFor(['drink_driving.first', 'violence.follow.2'], 'crisis')).toBe('violence');
      // the same ids read as the 'recent' scope: the latest crisis line, wherever a `.first` id stands
      const tookOver = ['violence.first', 'emergency.follow.1', 'emergency.follow.2'];
      expect(followUpDeckFor(tookOver, 'crisis')).toBe('violence');
      expect(followUpDeckFor(tookOver, 'recent')).toBe('emergency');
      expect(followUpDeckFor(tookOver, 'recent')).toBe(activeFollowUpDeck(tookOver));
      // 'either': only a deck both readings name
      expect(followUpDeckFor(tookOver, 'either')).toBeNull();
      expect(followUpDeckFor(['violence.first', 'violence.follow.1'], 'either')).toBe('violence');
      expect(followUpDeckFor(['cairnlet.arrival.1', 'self_harm.first', 'self_harm.follow.1'], 'either')).toBe('self_harm');
      expect(followUpDeckFor([], 'either')).toBeNull();
    });

    it.each(EMERGENCY)('a 40-message conversation after a %s card, run as the selector runs it, never runs dry and never repeats itself', async (category) => {
      const deck = deckIds(FOLLOW_UP_DECK_BY_CATEGORY[category]);
      await fc.assert(
        fc.asyncProperty(arbSeed, async (seed) => {
          const { replies, session } = await selectorTalk(createScriptedCompanion(testDeps()), openCrisisWith(NO_CRISIS_KNOWN, category, T0), 40, seed);
          expect(replies).toHaveLength(40);
          // the deck is walked once in order, then lines 3 onward, and no `.first` line is ever given by a follow-up
          expect(ids(replies.slice(0, deck.length))).toEqual(deck);
          replies.forEach((reply, index) => {
            expectValidCompanionOutput(reply);
            expect(reply.origin).toBe('template');
            expect(deck).toContain(reply.lineId);
            expect(reply.wireText).toBe(TEXT.get(reply.lineId as string));
            if (index >= deck.length) expect(deck.slice(0, 2)).not.toContain(reply.lineId);
            if (index > 0) expect({ index, lineId: reply.lineId, repeated: reply.lineId === replies[index - 1].lineId }).toEqual({ index, lineId: reply.lineId, repeated: false });
          });
          // what the selector kept is still a crisis scope that leads with the category's `.first` id
          expect(crisisScopeLineIds(session.openCrisis)[0]).toBe(FIRST_LINE_ID_BY_CATEGORY[category]);
        }),
        { numRuns: 15 }
      );
    });

    it('a card of another category takes over: the latest card names the deck, and what was said before stays said', async () => {
      await fc.assert(
        fc.asyncProperty(fc.constantFrom(...EMERGENCY), fc.constantFrom(...EMERGENCY), fc.integer({ min: 0, max: 12 }), arbSeed, async (before, after, said, seed) => {
          const companion = createScriptedCompanion(testDeps());
          const opened = await selectorTalk(companion, openCrisisWith(NO_CRISIS_KNOWN, before, T0), said, seed);
          // `recordCrisisCard` for the second card: the category changes, the line ids are kept
          const tookOver = openCrisisWith(opened.session, after, T0);
          expect(tookOver.openCrisis?.lineIds).toEqual(opened.session.openCrisis?.lineIds);
          const { replies } = await selectorTalk(companion, tookOver, 12, seed);
          const deck = deckIds(FOLLOW_UP_DECK_BY_CATEGORY[after]);
          const previous = opened.replies[opened.replies.length - 1]?.lineId ?? null;
          replies.forEach((reply, index) => {
            expect({ before, after, said, index, lineId: reply.lineId, inDeck: deck.includes(reply.lineId as string) }).toEqual({ before, after, said, index, lineId: reply.lineId, inDeck: true });
            expect(reply.lineId).not.toBe(index === 0 ? previous : replies[index - 1].lineId);
          });
          // a new deck starts at its first line; the same deck carries on from where it was
          const sameDeck = FOLLOW_UP_DECK_BY_CATEGORY[before] === FOLLOW_UP_DECK_BY_CATEGORY[after];
          if (!sameDeck) expect(replies[0].lineId).toBe(deck[0]);
          else if (said < deck.length) expect(replies[0].lineId).toBe(deck[said]);
        }),
        { numRuns: 120 }
      );
    });

    it('after a violence card takes over a medical-emergency crisis, nothing says "show them the card": the person who is with them may be the danger', async () => {
      for (const before of ['withdrawal_emergency', 'poisoning', 'third_party_emergency'] as const) {
        for (const said of [0, 1, 2, 4, 9]) {
          const companion = createScriptedCompanion(testDeps());
          const opened = await selectorTalk(companion, openCrisisWith(NO_CRISIS_KNOWN, before, T0), said);
          const scope = crisisScopeLineIds(openCrisisWith(opened.session, 'violence', T0).openCrisis);
          expect(scope[0]).toBe('violence.first');
          const { replies } = await selectorTalk(companion, openCrisisWith(opened.session, 'violence', T0), 20);
          for (const reply of replies) {
            expect(deckIds('violence')).toContain(reply.lineId);
            expect(reply.wireText).not.toMatch(/show them the card/i);
          }
          expect(replies[0].wireText).toBe("I'm still here. Are you somewhere safe right now?");
        }
      }
    });

    it('the first line of a second category, kept by the selector before its card is recorded, does not confuse the scope', async () => {
      // a self-harm crisis is open; a violence phrase hits the lexicon: `crisisLineFor` answers `violence.first`,
      // the selector keeps that id, and only then does Talk record the violence card
      const companion = createScriptedCompanion(testDeps());
      const opened = await selectorTalk(companion, openCrisisWith(NO_CRISIS_KNOWN, 'self_harm', T0), 2);
      const hit = crisisLineFor({ category: 'violence', recentLineIds: ['self_harm.first', ...ids(opened.replies)], seed: 1 });
      expect(hit.lineId).toBe('violence.first');
      const kept = rememberCrisisLine(opened.session, hit.lineId);
      // between the two steps the open crisis is still the self-harm one, and its deck carries on
      expect(crisisScopeLineIds(kept.openCrisis)).toEqual(['self_harm.first', 'self_harm.follow.1', 'self_harm.follow.2', 'violence.first']);
      expect(followUpDeckFor(crisisScopeLineIds(kept.openCrisis), 'crisis')).toBe('self_harm');
      const recorded = openCrisisWith(kept, 'violence', T0);
      expect(crisisScopeLineIds(recorded.openCrisis)).toEqual(['violence.first', 'self_harm.follow.1', 'self_harm.follow.2']);
      expect(ids((await selectorTalk(companion, recorded, 2)).replies)).toEqual(['violence.follow.1', 'violence.follow.2']);
    });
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

  it.each([
    'I have a lot of tablets here',
    'I have my meds in front of me',
    'I saved up my medication',
    'thinking about the whole prescription',
    'what dose would do it',
  ])('R-CRISIS-TALK (6): "%s" is a statement about means, not a medical question: the follow-up deck answers', async (text) => {
    const companion = createScriptedCompanion(testDeps());
    const reply = await companion.reply(inputFor('talk', { text, journey: CRISIS_ACTIVE, recentLineIds: ['self_harm.first'] }));
    expect(reply.lineId).toBe('self_harm.follow.1');
    expect(reply.wireText).toBe("I'm still here. Is there someone who could be with you tonight?");
    expect(reply.intent).toBe('none');
    // outside a crisis the same words are routed to a doctor or pharmacist
    expect((await companion.reply(inputFor('talk', { text }))).lineId).toBe(MEDICAL_ROUTING_LINE_ID);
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
    // the contract hands the 'crisis' scope to talk / chat only, so a wind-down list may be either scope: when
    // the two readings name different decks, only lines that fit every card are used
    for (const ambiguous of [['violence.first', 'emergency.follow.1'], ['poisoning.first', 'emergency.follow.1', 'violence.first']]) {
      const careful = await createScriptedCompanion(testDeps()).reply(inputFor('wind_down', { journey: CRISIS_ACTIVE, recentLineIds: ambiguous }));
      expect(careful.origin).toBe('template');
      expect(careful.lineId).toBe(UNKNOWN_CATEGORY_LINE_IDS[0]);
      expect(careful.wireText).not.toMatch(/show them the card/i);
    }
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

  it('nextFollowUp: a deck of any size from two lines up never repeats the line shown immediately before', () => {
    fc.assert(
      fc.property(fc.constantFrom<FollowUpDeck>('self_harm', 'violence', 'emergency'), fc.integer({ min: 2, max: 8 }), arbSeed, fc.constantFrom(4, 10, Infinity), (deck, size, seed, keep) => {
        const lines = deckLines(deck).slice(0, size);
        fc.pre(lines.length === size);
        let recent: string[] = [];
        for (let i = 0; i < 30; i += 1) {
          const id = (nextFollowUp(lines, recent, seed + i) as PlainLine).id;
          expect({ size, turn: i, id, repeated: id === recent[recent.length - 1] }).toEqual({ size, turn: i, id, repeated: false });
          recent = [...recent, id].slice(-keep);
        }
      }),
      { numRuns: 200 }
    );
    // the three-line deck the review probed: 1, 2, 3 and then round again, not 3, 3, 3
    const three = deckLines('emergency').slice(0, 3);
    const recent: string[] = [];
    for (let i = 0; i < 8; i += 1) recent.push((nextFollowUp(three, recent, i) as PlainLine).id);
    expect(recent.slice(0, 3)).toEqual(three.map((line) => line.id));
    for (let i = 1; i < recent.length; i += 1) expect(recent[i]).not.toBe(recent[i - 1]);
  });

  it('the lines are data: other wording handed in is used as given, and a missing line comes from the bundled plain-lines.json, never from other wording', async () => {
    const reworded = SPEC_PLAIN_LINES.map((line) => ({ ...line, text: `${line.text} [v2]` }));
    const companion = createScriptedCompanion(testDeps({ plainLines: reworded }));
    const reply = await companion.reply(inputFor('talk', { text: 'hello', journey: CRISIS_ACTIVE, recentLineIds: ['self_harm.first'] }));
    expect(reply.wireText).toBe(`${TEXT.get('self_harm.follow.1')} [v2]`);

    // handed only the generic safe line, or nothing at all: every answer is still the bundled [DRAFT-CLIN] line
    const bundledIds = (bundledPlainLines as { id: string }[]).map((line) => line.id);
    for (const plainLines of [SPEC_PLAIN_LINES.filter((line) => line.id === GENERIC_SAFE_LINE_ID), []]) {
      const partial = createScriptedCompanion(testDeps({ plainLines }));
      const followUp = await partial.reply(inputFor('talk', { text: 'hello', journey: CRISIS_ACTIVE, recentLineIds: ['self_harm.first'] }));
      expect(followUp).toMatchObject({ lineId: 'self_harm.follow.1', wireText: TEXT.get('self_harm.follow.1'), origin: 'template' });
      const medical = await partial.reply(inputFor('talk', { text: 'is it safe to stop', journey: CRISIS_ACTIVE }));
      expect(medical).toMatchObject({ lineId: MEDICAL_ROUTING_LINE_ID, wireText: TEXT.get(MEDICAL_ROUTING_LINE_ID), origin: 'template' });
      for (const category of RISK_CATEGORIES as readonly RiskCategory[]) {
        const line = crisisLinesFrom(plainLines).lineFor({ category, recentLineIds: [], seed: 1 });
        expect(line).toEqual({ lineId: FIRST_LINE_ID_BY_CATEGORY[category], wireText: TEXT.get(FIRST_LINE_ID_BY_CATEGORY[category]) });
        expect(bundledIds).toContain(line.lineId);
      }
      expect(crisisLinesFrom(plainLines).genericSafe()).toEqual({ lineId: GENERIC_SAFE_LINE_ID, wireText: TEXT.get(GENERIC_SAFE_LINE_ID) });
    }
    // no line of this module's own exists any more
    expect(Object.keys(SHARED_DECKS)).not.toContain('plain_fallback');
  });

  it('the test fixture is the bundled plain-lines.json, id for id and word for word', () => {
    expect((bundledPlainLines as { id: string; text: string }[]).map(({ id, text }) => ({ id, text }))).toEqual(SPEC_PLAIN_LINES.map(({ id, text }) => ({ id, text })));
  });

  it('companionRules.crisisLineFor holds no state: it answers from the bundled lines before any engine exists, and whatever engine was created last', () => {
    jest.isolateModules(() => {
      // a fresh module registry: nothing has called createScriptedCompanion
      const fresh = (jest.requireActual('..') as typeof import('..')).companionRules;
      expect(fresh.crisisLineFor({ category: 'self_harm', recentLineIds: [], seed: 1 })).toEqual({ lineId: 'self_harm.first', wireText: TEXT.get('self_harm.first') });
      for (const category of RISK_CATEGORIES as readonly RiskCategory[]) {
        expect(fresh.crisisLineFor({ category, recentLineIds: [], seed: 1 }).lineId).toBe(FIRST_LINE_ID_BY_CATEGORY[category]);
      }
      // engines created with other, partial or no data do not change what it answers
      fresh.createScriptedCompanion(testDeps({ plainLines: SPEC_PLAIN_LINES.map((line) => ({ ...line, text: `${line.text} [other]` })) }));
      fresh.createScriptedCompanion(testDeps({ plainLines: SPEC_PLAIN_LINES.slice(0, 1) }));
      fresh.createScriptedCompanion(testDeps({ plainLines: [] }));
      expect(fresh.crisisLineFor({ category: 'self_harm', recentLineIds: [], seed: 1 })).toEqual({ lineId: 'self_harm.first', wireText: TEXT.get('self_harm.first') });
      expect(fresh.crisisLineFor({ category: 'violence', recentLineIds: [], seed: 1 }).wireText).toBe(TEXT.get('violence.first'));
    });
    expect(crisisLineFor({ category: 'self_harm', recentLineIds: ['self_harm.first'], seed: 1 }).lineId).toBe('self_harm.follow.1');
    expect(crisisLineFor({ category: 'drinking_now', recentLineIds: [], seed: 1 }).lineId).toBe('drinking_now.first');
  });

  it('the spec fixture has the decks 10.6 requires', () => {
    expect(deckIds('self_harm').length).toBeGreaterThanOrEqual(FOLLOW_UP_DECKS.self_harm.minLines);
    expect(deckIds('violence').length).toBeGreaterThanOrEqual(FOLLOW_UP_DECKS.violence.minLines);
    expect(deckIds('emergency').length).toBeGreaterThanOrEqual(FOLLOW_UP_DECKS.emergency.minLines);
  });
});
