// Placeholder resolution (spec 10.11, `resolveResource(kind, region)`): what a placeholder in safety copy
// stands for in a region, and what takes its place when the region has no such entry or no support person
// has been added. A button whose target is missing is replaced or hidden, never shown dead.
// Pure: no react, react-native or expo import.
import type { ResolveContext, ResolveResource } from '@/contracts/ports/rules';
import type { PlaceholderFallback, Region, ResolvedResource } from '@/contracts/ports/safety';
import type { PlaceholderKind } from '@/contracts/safetyCards';
import type { CountryCode, Registry, ResourceEntry, ResourceKind, Supporter } from '@/contracts/types';

import { PLACEHOLDER_FALLBACK_TEXT } from './content';

/** ZZ is the unknown / international fallback: a country the registry does not hold is treated as ZZ. */
const FALLBACK_COUNTRY: CountryCode = 'ZZ';

function entriesOf(registry: Registry, country: CountryCode): readonly ResourceEntry[] {
  return Object.hasOwn(registry.regions, country) ? registry.regions[country] : (registry.regions[FALLBACK_COUNTRY] ?? []);
}

/**
 * The entry of a kind for a region: the one limited to the declared sub-region first (a provincial or state
 * line), otherwise the country-wide entry. An entry limited to OTHER sub-regions is never used.
 */
export function findEntry(registry: Registry, kind: ResourceKind, region: Region): ResourceEntry | null {
  const entries = entriesOf(registry, region.country).filter((entry) => entry.kind === kind);
  const subRegion = region.subRegion;
  return (
    (subRegion !== null ? entries.find((entry) => entry.subRegions !== null && entry.subRegions.includes(subRegion)) : undefined) ??
    entries.find((entry) => entry.subRegions === null) ??
    null
  );
}

/**
 * The link a [Find a helpline] / [Find a service] button opens. The region's own entry first; a region
 * without one uses the international (ZZ) entry of that kind, so the button has somewhere to go wherever
 * the registry has a directory at all.
 */
function linkOf(registry: Registry, kind: 'directory' | 'treatment_finder', region: Region): string | null {
  return findEntry(registry, kind, region)?.url ?? findEntry(registry, kind, { country: FALLBACK_COUNTRY, subRegion: null })?.url ?? null;
}

function fallbackFor(kind: Exclude<PlaceholderKind, 'support_person'>, registry: Registry, region: Region): PlaceholderFallback {
  switch (kind) {
    case 'emergency':
      return { type: 'dial_local_emergency_text' };
    case 'crisis_line':
    case 'youth':
      return { type: 'find_helpline', url: linkOf(registry, 'directory', region) };
    case 'alcohol_helpline':
      return { type: 'find_service', url: linkOf(registry, 'treatment_finder', region) ?? linkOf(registry, 'directory', region) };
    case 'urgent_advice':
    case 'violence':
      return { type: 'hidden' };
  }
}

function resolveSupporter(supporters: readonly Supporter[], surface: ResolveContext['surface']): ResolvedResource {
  const supporter = supporters.find((candidate) => candidate.phone !== null && candidate.phone.trim() !== '') ?? null;
  if (supporter !== null) {
    return { kind: 'support_person', text: supporter.label, entry: null, supporter, call: supporter.phone, sms: supporter.phone, fallback: null };
  }
  return {
    kind: 'support_person',
    text: PLACEHOLDER_FALLBACK_TEXT.support_person,
    entry: null,
    supporter: null,
    call: null,
    sms: null,
    fallback: surface === 'sos' ? { type: 'add_person' } : { type: 'hidden' },
  };
}

/** An entry a person can call or text; an entry with neither is treated as missing. */
function reachable(entry: ResourceEntry | null): ResourceEntry | null {
  return entry !== null && (entry.call !== null || entry.sms !== null) ? entry : null;
}

/**
 * `{youth line}` without a `youth` entry: "the `crisis_line` rules above apply" (10.11). The region's crisis
 * line stands in (its row, its call and text buttons), so the under-18 card always shows a number wherever
 * the region has a crisis line; only when that is missing too do the words "a crisis line" and
 * [Find a helpline] take its place. The result keeps `kind: 'youth'`; `entry.kind` says which entry it is.
 *
 * `text` is what replaces the placeholder in running copy: the number for `{emergency}` ("Call 911 now."),
 * the entry's name for every other kind ("contact NHS 111 today"), or the fallback words of the 10.11 table.
 */
export const resolveResource: ResolveResource = (kind, context) => {
  if (kind === 'support_person') return resolveSupporter(context.supporters, context.surface);
  const entry = reachable(findEntry(context.registry, kind, context.region)) ?? (kind === 'youth' ? reachable(findEntry(context.registry, 'crisis_line', context.region)) : null);
  if (entry !== null) {
    const text = kind === 'emergency' ? (entry.call ?? entry.name) : entry.name;
    return { kind, text, entry, supporter: null, call: entry.call, sms: entry.sms, fallback: null };
  }
  return {
    kind,
    text: PLACEHOLDER_FALLBACK_TEXT[kind],
    entry: null,
    supporter: null,
    call: null,
    sms: null,
    fallback: fallbackFor(kind, context.registry, context.region),
  };
};
