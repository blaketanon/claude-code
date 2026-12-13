// Contract suite for `CompanionPort` (spec 9.10, 12.4): the port the offline scripted engine
// (companion-content), the selector (services) and the fake all implement. Run it with AI UNAVAILABLE, which
// is the state every install starts in: nothing here may reach the network.
//
//   companionContract('scripted engine', { kind: 'scripted', create: () => companionRules.createScriptedCompanion(deps) });
//   companionContract('selector, no backend', { kind: 'selector', create: () => createServicePorts(deps).companion });
import { SCRIPTED_MOMENTS } from '../../constants';
import { UI_INTENTS } from '../../generated/protocol/common';
import { MOMENTS } from '../../generated/protocol/companion';
import { CARD_IDS } from '../../generated/protocol/safety';
import { FIXTURE_PET, FIXTURE_REASON, GREEN_NEW_USER, RED_TIER_QUIET_WINDOW } from '../../testing/fixtures';
import type { CompanionInput, CompanionOutput, CompanionPort } from '../../types';
import type { ReplyVia } from '../services';

const VIAS: readonly ReplyVia[] = ['ai', 'server_template', 'device_lexicon', 'scripted', 'fail_closed', 'unreachable'];

/**
 * The invariants every `CompanionOutput` satisfies, whoever produced it. Exported so a module can run it on
 * outputs of its own tests (for example the selector's AI path under a mocked proxy).
 */
export function expectValidCompanionOutput(output: CompanionOutput & { via?: ReplyVia }): void {
  expect(typeof output.wireText).toBe('string');
  expect(output.wireText.trim().length).toBeGreaterThan(0);
  expect(['ai', 'template', 'scripted']).toContain(output.origin);
  expect(UI_INTENTS as readonly string[]).toContain(output.intent);
  expect(Array.isArray(output.cardIds)).toBe(true);
  for (const cardId of output.cardIds) expect(CARD_IDS as readonly string[]).toContain(cardId);
  if (output.origin === 'ai') {
    // A model line is signed by the server and comes from no deck.
    expect(typeof output.replyId).toBe('string');
    expect(typeof output.sig).toBe('string');
    expect(output.lineId).toBeNull();
    expect(output.cardIds).toEqual([]);
  } else {
    // Nothing a device or a template says is offered for memory (9.5, 10.6 item 6).
    expect(output.memoryCandidate).toBeNull();
  }
  if (output.origin === 'scripted') {
    expect(output.replyId).toBeNull();
    expect(output.sig).toBeNull();
  }
  if (output.origin === 'template') {
    // A template line is looked up by id in plain-lines.json (9.6 step 3).
    expect(typeof output.lineId).toBe('string');
    // Signed by the server, or unsigned from the device: never one without the other.
    expect(output.replyId === null).toBe(output.sig === null);
  }
  if (output.via !== undefined) {
    expect(VIAS).toContain(output.via);
    expect(output.via === 'ai').toBe(output.origin === 'ai');
    if (output.via === 'server_template') expect(output.sig).not.toBeNull();
    if (output.via === 'device_lexicon') expect(output.sig).toBeNull();
  }
}

export interface CompanionContractOptions {
  /** A fresh companion with no backend and no AI consent. */
  create: () => CompanionPort | Promise<CompanionPort>;
  /** 'selector' additionally requires `via` on every output and that nothing is answered by 'ai'. */
  kind: 'scripted' | 'selector';
}

export function companionContract(name: string, options: CompanionContractOptions): void {
  const input = (moment: CompanionInput['moment'], changes: Partial<CompanionInput> = {}): CompanionInput => ({
    moment,
    text: moment === 'talk' || moment === 'chat' ? 'hello there' : '',
    journey: GREEN_NEW_USER,
    pet: FIXTURE_PET,
    reasons: [FIXTURE_REASON],
    recentLineIds: [],
    ...changes,
  });
  const check = (output: CompanionOutput & { via?: ReplyVia }): void => {
    expectValidCompanionOutput(output);
    expect(output.origin).not.toBe('ai');
    expect(output.replyId).toBeNull();
    expect(output.sig).toBeNull();
    if (options.kind === 'selector') {
      expect(output.via).toBeDefined();
      expect(output.via).not.toBe('ai');
      expect(output.via).not.toBe('server_template');
    }
  };

  describe(`CompanionPort contract (9.10): ${name}`, () => {
    it.each(SCRIPTED_MOMENTS)('answers the scripted moment %s with a line and never rejects', async (moment) => {
      const companion = await options.create();
      check(await companion.reply(input(moment)));
    });

    it.each(MOMENTS)('answers the wire moment %s without a backend (chat as talk, arrival_note as arrival, weekly_postcard as postcard)', async (moment) => {
      const companion = await options.create();
      check(await companion.reply(input(moment)));
    });

    it('answers a flagged user in a quiet window too', async () => {
      const companion = await options.create();
      for (const moment of ['checkin_logged', 'arrival', 'talk'] as const) check(await companion.reply(input(moment, { journey: RED_TIER_QUIET_WINDOW })));
    });

    it('keeps placeholders in wireText: the same input with another pet name gives the same line', async () => {
      const first = await (await options.create()).reply(input('arrival'));
      const second = await (await options.create()).reply(input('arrival', { pet: { ...FIXTURE_PET, name: 'Zzyzx' } }));
      expect(second.wireText).toBe(first.wireText);
      expect(second.lineId).toBe(first.lineId);
      expect(first.wireText).not.toContain(FIXTURE_PET.name);
    });

    it('answers every message of a long conversation (no blank bubble, no error)', async () => {
      const companion = await options.create();
      const recentLineIds: string[] = [];
      for (let i = 0; i < 25; i += 1) {
        const output = await companion.reply(input('talk', { text: `message ${i}`, recentLineIds: [...recentLineIds] }));
        check(output);
        if (output.lineId !== null) recentLineIds.push(output.lineId);
      }
    });
  });
}
