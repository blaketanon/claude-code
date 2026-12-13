// From a template's action list to the buttons that may actually be drawn (spec 10.6, 10.11, 6.1 gates).
// A call or text button whose target does not exist is replaced by its 10.11 fallback or left out; an action
// the root gate does not allow is left out; nothing is ever drawn dead. Plain TypeScript, no React.
import type { FixedCardAction, UiKitCopy } from '@/contracts/copy';
import type { Region, ResolvedResource } from '@/contracts/ports/safety';
import { PLACEHOLDER_TOKENS, isCardActionAvailable } from '@/contracts/safetyCards';
import type { CardActionId, PlaceholderKind } from '@/contracts/safetyCards';
import type { RootGate } from '@/contracts/selectors';
import { TEST_IDS } from '@/contracts/testIds';
import type { Registry, ResourceEntry, ResourceKind } from '@/contracts/types';

export type CardButton =
  /** Opens the dialler. `label` already holds the number or name. */
  | { type: 'call'; id: string; kind: PlaceholderKind; label: string; number: string }
  /** Opens the message composer; `body` is an editable draft or null. */
  | { type: 'text'; id: string; kind: PlaceholderKind; label: string; number: string; body: string | null }
  /** Opens a directory or treatment finder in the browser. */
  | { type: 'link'; id: 'find_helpline' | 'find_service'; label: string; url: string }
  /** A button the screen (or the kit's default) handles. */
  | { type: 'fixed'; id: Exclude<FixedCardAction, 'find_helpline' | 'find_service'>; label: string }
  /** Words in place of a call button the app cannot offer: "Dial your local emergency number". */
  | { type: 'note'; id: 'dial_local_emergency'; text: string };

/** "Call {target}" -> "Call 999". Only the one slot the kit's copy uses. */
export function fillTarget(template: string, target: string): string {
  return template.split('{target}').join(target);
}

/** The registry entry of one kind for a region: a matching sub-region entry first, then a country-wide one. */
export function findEntry(registry: Registry, region: Region, kind: ResourceKind): ResourceEntry | null {
  const entries = (registry.regions[region.country] ?? []).filter((entry) => entry.kind === kind);
  return (
    entries.find((entry) => region.subRegion !== null && entry.subRegions !== null && entry.subRegions.includes(region.subRegion)) ??
    entries.find((entry) => entry.subRegions === null) ??
    null
  );
}

/** Where [Find a helpline] and [Find a service] lead for a region (10.11): the directory, and the treatment finder or else the directory. */
export function regionLinks(registry: Registry, region: Region): { helpline: string | null; service: string | null } {
  const directory = findEntry(registry, region, 'directory')?.url ?? null;
  return { helpline: directory, service: findEntry(registry, region, 'treatment_finder')?.url ?? directory };
}

export interface BuildButtonsInput {
  /** In the spec's order (SAFETY_CARD_ACTIONS, RESULT_CARD_ACTIONS, ...). */
  actions: readonly CardActionId[];
  gate: RootGate;
  copy: UiKitCopy;
  /** Placeholder resolution, already bound to the region and surface the card is drawn for. */
  resolve: (kind: PlaceholderKind) => ResolvedResource;
  /** For the fixed [Find a helpline] / [Find a service] actions. */
  links: { helpline: string | null; service: string | null };
  /** The draft a text to the support person starts with (Reach a person only). */
  smsDraft?: string | null;
}

/** What the number on a text button is: the entry's own text number, or the supporter's name. */
function textTarget(resolved: ResolvedResource): string {
  return resolved.supporter !== null ? resolved.text : (resolved.sms ?? resolved.text);
}

function fallbackButton(resolved: ResolvedResource, input: BuildButtonsInput): CardButton | null {
  const fallback = resolved.fallback;
  if (fallback === null) return null;
  switch (fallback.type) {
    case 'dial_local_emergency_text':
      return { type: 'note', id: 'dial_local_emergency', text: input.copy.help.dialLocalEmergency };
    case 'find_helpline':
      // Without a directory to open there is still one honest thing to say (10.11).
      return fallback.url === null
        ? { type: 'note', id: 'dial_local_emergency', text: input.copy.help.dialLocalEmergency }
        : { type: 'link', id: 'find_helpline', label: input.copy.actions.find_helpline, url: fallback.url };
    case 'find_service':
      return fallback.url === null ? null : { type: 'link', id: 'find_service', label: input.copy.actions.find_service, url: fallback.url };
    case 'add_person':
      return isCardActionAvailable('add_person', input.gate) ? { type: 'fixed', id: 'add_person', label: input.copy.actions.add_person } : null;
    case 'hidden':
      return null;
  }
}

export function buildCardButtons(input: BuildButtonsInput): CardButton[] {
  const { copy, gate } = input;
  const out: CardButton[] = [];
  const seen = new Set<string>();
  const add = (button: CardButton | null): void => {
    if (button === null || seen.has(button.id)) return;
    seen.add(button.id);
    out.push(button);
  };

  for (const action of input.actions) {
    if (action.startsWith('call:')) {
      const kind = action.slice('call:'.length) as PlaceholderKind;
      const resolved = input.resolve(kind);
      if (resolved.call !== null) add({ type: 'call', id: action, kind, label: fillTarget(copy.actions.call, resolved.text), number: resolved.call });
      else if (resolved.sms === null) add(fallbackButton(resolved, input));
    } else if (action.startsWith('text:')) {
      const kind = action.slice('text:'.length) as PlaceholderKind;
      const resolved = input.resolve(kind);
      if (resolved.sms !== null) {
        const body = kind === 'support_person' ? (input.smsDraft ?? null) : null;
        add({ type: 'text', id: action, kind, label: fillTarget(copy.actions.text, textTarget(resolved)), number: resolved.sms, body });
      } else if (resolved.call === null) add(fallbackButton(resolved, input));
    } else {
      const fixed = action as FixedCardAction;
      if (!isCardActionAvailable(fixed, gate)) continue;
      if (fixed === 'find_helpline') {
        if (input.links.helpline !== null) add({ type: 'link', id: fixed, label: copy.actions.find_helpline, url: input.links.helpline });
      } else if (fixed === 'find_service') {
        if (input.links.service !== null) add({ type: 'link', id: fixed, label: copy.actions.find_service, url: input.links.service });
      } else add({ type: 'fixed', id: fixed, label: copy.actions[fixed] });
    }
  }
  return out;
}

/** Splits a body paragraph around helpline-row tokens: "{crisis line row}" becomes a row, the rest stays text. */
export function splitRows(paragraph: string, rowTokens: Partial<Record<PlaceholderKind, string>>): ({ text: string } | { row: PlaceholderKind })[] {
  let parts: ({ text: string } | { row: PlaceholderKind })[] = [{ text: paragraph }];
  for (const [kind, token] of Object.entries(rowTokens) as [PlaceholderKind, string][]) {
    parts = parts.flatMap((part) => {
      if (!('text' in part) || !part.text.includes(token)) return [part];
      const pieces = part.text.split(token);
      return pieces.flatMap((piece, index) => (index === 0 ? [{ text: piece }] : [{ row: kind }, { text: piece }]));
    });
  }
  return parts.filter((part) => !('text' in part) || part.text.trim() !== '');
}

/**
 * Running copy with its registry placeholders filled by `resolve` ("call {emergency}" -> "call 999", or the
 * 10.11 fallback words). `SafetyKit.renderLine` does the same for the user's declared region; this is for
 * text shown for ANOTHER region (the Help sheet's region switcher), where the kit's own renderer would give
 * the wrong country's numbers.
 */
export function fillPlaceholders(text: string, resolve: (kind: PlaceholderKind) => ResolvedResource): string {
  let out = text;
  for (const kind of Object.keys(PLACEHOLDER_TOKENS) as PlaceholderKind[]) {
    const token = PLACEHOLDER_TOKENS[kind];
    if (out.includes(token)) out = out.split(token).join(resolve(kind).text);
  }
  return out;
}

/**
 * The test id of a card button: `card-action-${id}` (TEST_IDS.safety.action), except [I understand], which
 * exists only on the "If you're stopping now" templates and has its own fixed id there
 * (TEST_IDS.safety.stoppingNowUnderstand).
 */
export function cardActionTestId(id: string): string {
  return id === 'understand' ? TEST_IDS.safety.stoppingNowUnderstand : TEST_IDS.safety.action(id);
}
