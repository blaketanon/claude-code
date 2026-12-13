// `renderLine` (spec 7.1, 9.6 step 4): placeholder and slot resolution at render time.
import * as fc from 'fast-check';

import type { RenderLineContext } from '@/contracts/ports/rules';
import type { Region, ResolvedResource } from '@/contracts/ports/safety';
import { PLACEHOLDER_TOKENS, ROW_TOKENS } from '@/contracts/safetyCards';
import type { PlaceholderKind } from '@/contracts/safetyCards';
import { FIXTURE_SUPPORTER } from '@/contracts/testing/fixtures';
import type { CountryCode, Supporter } from '@/contracts/types';

import { BUNDLED_REGISTRY, PLAIN_LINES, SAFETY_TEMPLATES, plainLine, safetyRules } from '../index';

function contextFor(country: CountryCode, extra: Partial<RenderLineContext> = {}, subRegion: string | null = null, supporters: Supporter[] = []): RenderLineContext {
  const region: Region = { country, subRegion };
  return {
    nickname: null,
    petName: 'Pebb',
    resolve: (kind: PlaceholderKind): ResolvedResource => safetyRules.resolveResource(kind, { registry: BUNDLED_REGISTRY, region, supporters, surface: 'card' }),
    ...extra,
  };
}
const render = (text: string, country: CountryCode = 'GB', extra: Partial<RenderLineContext> = {}): string => safetyRules.renderLine(text, contextFor(country, extra));
const lineText = (id: string): string => {
  const line = plainLine(id);
  if (line === null) throw new Error(`no line ${id}`);
  return line.text;
};

describe('renderLine: registry placeholders (10.11)', () => {
  it('{emergency} becomes the number of the declared region', () => {
    expect(render('Call {emergency} now.', 'US')).toBe('Call 911 now.');
    expect(render('Call {emergency} now.', 'GB')).toBe('Call 999 now.');
    expect(render('Call {emergency} now.', 'CA')).toBe('Call 911 now.');
    expect(render('Call {emergency} now.', 'AU')).toBe('Call 000 now.');
  });

  it('{emergency} in ZZ becomes "your local emergency number"', () => {
    expect(render('Call {emergency} now.', 'ZZ')).toBe('Call your local emergency number now.');
    expect(render(lineText('withdrawal_emergency.first'), 'ZZ')).toBe("This needs real help right now. Please call your local emergency number. I'm an AI and can't call for you.");
  });

  it('the other registry placeholders become the name of the entry, or the fallback words of the table', () => {
    expect(render(lineText('self_harm.follow.2'), 'GB')).toBe("If it gets heavier, please call Samaritans or 999. I'll stay right here while you do.");
    expect(render(lineText('self_harm.follow.2'), 'ZZ')).toBe("If it gets heavier, please call a crisis line or your local emergency number. I'll stay right here while you do.");
    expect(render('contact {urgent advice} today', 'GB')).toBe('contact NHS 111 today');
    expect(render('contact {urgent advice} today', 'US')).toBe('contact your doctor or local urgent care today');
    expect(render('ask {alcohol helpline}', 'CA')).toBe('ask a local alcohol service');
    expect(render('ask {alcohol helpline}', 'AU')).toBe('ask National Alcohol and Other Drug Hotline');
    // no youth entry: the crisis_line rules apply, so the region's crisis line is named; with no crisis line either, the fallback words
    expect(render('try {youth line}', 'US')).toBe('try 988 Suicide and Crisis Lifeline');
    expect(render('try {youth line}', 'ZZ')).toBe('try a crisis line');
  });

  it('fallback words take a capital at the start of a sentence; a name is left as written', () => {
    expect(render(lineText('violence.follow.3'), 'ZZ')).toBe(
      "None of this is your fault. A helpline can talk through what you could do next. If you're in danger now, call your local emergency number."
    );
    expect(render(lineText('violence.follow.3'), 'GB')).toBe(
      "None of this is your fault. National Domestic Abuse Helpline can talk through what you could do next. If you're in danger now, call 999."
    );
    expect(render('{urgent advice} can help.', 'AU')).toBe('healthdirect can help.');
    expect(render('{alcohol helpline} can point you to local services.', 'ZZ')).toBe('A local alcohol service can point you to local services.');
  });

  it('{support person} becomes the supporter\'s label, or "someone you trust"', () => {
    const withSupporter = contextFor('GB', {}, null, [FIXTURE_SUPPORTER]);
    expect(safetyRules.renderLine('Call {support person}.', withSupporter)).toBe('Call my sister.');
    expect(render('Call {support person}.')).toBe('Call someone you trust.');
  });

  it('the sub-region entry is used when the declared sub-region has one', () => {
    const scotland = contextFor('GB', {}, 'GB-SCT');
    expect(safetyRules.renderLine('ask {alcohol helpline}', scotland)).toBe('ask Drinkline Scotland');
  });

  it('every plain-voice line and every template string renders with no placeholder left, in every region', () => {
    const texts = [...PLAIN_LINES.map((line) => line.text), ...Object.values(SAFETY_TEMPLATES).flatMap((template) => [template.title, ...template.body])];
    for (const country of ['US', 'GB', 'CA', 'AU', 'ZZ'] as const) {
      for (const text of texts) {
        const rendered = safetyRules.renderLine(text, contextFor(country));
        expect({ text, rendered, clean: !/[{}]/.test(rendered) }).toEqual({ text, rendered, clean: true });
      }
    }
  });

  it('a helpline-row token is drawn by the safety surface as a row, never as text: here it is removed', () => {
    for (const token of Object.values(ROW_TOKENS)) expect(render(token)).toBe('');
    expect(render('Before. {crisis line row} After.')).toBe('Before. After.');
  });

  it('a placeholder the line does not contain costs nothing, and an unknown token is removed rather than shown raw', () => {
    expect(render('I\'m still here. Are you somewhere safe right now?')).toBe("I'm still here. Are you somewhere safe right now?");
    expect(render('See {something else} here.')).toBe('See here.');
    for (const token of Object.values(PLACEHOLDER_TOKENS)) expect(render(`x ${token} y`)).not.toContain('{');
  });
});

describe('renderLine: companion-line slots (9.10, 11.1)', () => {
  it('{{name}} and {name} become the nickname', () => {
    expect(render('Hello, {{name}}.', 'GB', { nickname: 'Sam' })).toBe('Hello, Sam.');
    expect(render('{name}, you made it.', 'GB', { nickname: 'Sam' })).toBe('Sam, you made it.');
  });

  it('with no nickname the slot is removed and the spacing tidied', () => {
    expect(render('Hello, {{name}}.')).toBe('Hello.');
    expect(render('{{name}}, you made it.')).toBe('You made it.');
    expect(render('Well, {{name}}, there you are.')).toBe('Well, there you are.');
    expect(render('There you are {{name}}!')).toBe('There you are!');
    expect(render('Morning {{name}}. Good to see you.')).toBe('Morning. Good to see you.');
    expect(render('Morning. {{name}}, good to see you.')).toBe('Morning. Good to see you.');
    expect(render('Hello, {{name}}.', 'GB', { nickname: '   ' })).toBe('Hello.');
  });

  it('{pet} becomes the companion\'s name', () => {
    expect(render('In with {pet}\u2026 2, 3, 4.')).toBe('In with Pebb\u2026 2, 3, 4.');
    expect(render('{pet} is company for the in-between moments.', 'GB', { petName: null })).toBe('Is company for the in-between moments.');
  });

  it('{reason} is one of the user\'s reasons, verbatim, in quotes; without one the slot is removed', () => {
    expect(render('You said: {reason}. I wrote it on a flat stone.', 'GB', { reason: 'I want my mornings back' })).toBe('You said: "I want my mornings back". I wrote it on a flat stone.');
    expect(render('You said: {reason}. I wrote it down.')).toBe('You said. I wrote it down.');
  });

  it('{n} is a number, or removed', () => {
    expect(render('{n} days in a row. I counted every one.', 'GB', { n: 7 })).toBe('7 days in a row. I counted every one.');
    expect(render("You've shown up {n} days.", 'GB', { n: 12 })).toBe("You've shown up 12 days.");
    expect(render("You've shown up {n} days.", 'GB', { n: null })).toBe("You've shown up days.");
    expect(render('{n}', 'GB', { n: 0 })).toBe('0');
  });

  it('a substituted value is never read again as a placeholder', () => {
    expect(render('You said: {reason}.', 'GB', { reason: 'call {emergency} or {{name}}' })).toBe('You said: "call {emergency} or {{name}}".');
    expect(render('Hi {{name}}, call {emergency}.', 'GB', { nickname: '{emergency}' })).toBe('Hi {emergency}, call 999.');
  });

  it('text without any token comes back unchanged, whatever it holds (property)', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 200 }).filter((text) => !/[{}]/.test(text)), (text) => safetyRules.renderLine(text, contextFor('ZZ')) === text)
    );
  });

  it('never leaves a known token in the output, and never throws (property)', () => {
    const tokens = ['{{name}}', '{name}', '{pet}', '{reason}', '{n}', ...Object.values(PLACEHOLDER_TOKENS), ...Object.values(ROW_TOKENS)];
    const arbText = fc.array(fc.oneof(fc.constantFrom(...tokens), fc.constantFrom('Hello', ', ', '. ', ' and ', '?', ' ', 'call')), { maxLength: 12 }).map((parts) => parts.join(''));
    fc.assert(
      fc.property(arbText, fc.constantFrom<CountryCode>('US', 'GB', 'CA', 'AU', 'ZZ'), fc.boolean(), (text, country, withValues) => {
        const rendered = safetyRules.renderLine(text, contextFor(country, withValues ? { nickname: 'Sam', reason: 'my kids', n: 3 } : { petName: null }));
        return tokens.every((token) => !rendered.includes(token));
      })
    );
  });
});
