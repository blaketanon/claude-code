// Spec 7.1, "crisis registry and templates".
import type { RiskCategory } from './checkin';
import type { CountryCode, IsoInstant } from './primitives';

// ---------- crisis registry and templates ----------
export type ResourceKind = 'emergency' | 'crisis_line' | 'alcohol_helpline' | 'urgent_advice' | 'poison'
  | 'violence' | 'youth' | 'treatment_finder' | 'directory';
export interface ResourceEntry { id: string; kind: ResourceKind; name: string; call: string | null; sms: string | null;
  textRelay: string | null; url: string | null;
  free: boolean | null;               // true = free to call; false = charges may apply; null = not verified (nothing is claimed)
  alwaysOpen: boolean; hours: string; // hours is shown when alwaysOpen is false
  subRegions: string[] | null;        // ISO 3166-2 codes this entry is limited to (e.g. a provincial line); null = whole country
  note: string | null;
  lastVerifiedOn: string | null; verifiedBy: string | null; source: string }
export interface Registry { version: number; issuedAt: IsoInstant; regions: Record<CountryCode, ResourceEntry[]> }
export interface SignedRegistry { payloadB64: string; sigB64: string; keyId: string }   // Ed25519 over the raw payload bytes
export interface SafetyTemplate { id: string; version: number; locale: 'en';
  category: RiskCategory | 'withdrawal_info' | 'medical_routing' | 'pregnancy' | 'pregnancy_urgent' | 'bystander'
    | 'tolerance' | 'before_you_stop' | 'stopping_now';
  title: string; body: string[]; actions: ResourceKind[]; clinicalSignOff: { reviewer: string; date: string } | null }
export interface PlainLine { id: string; version: number; category: RiskCategory | 'medical_routing' | 'generic';
  role: 'first' | 'follow_up'; text: string; clinicalSignOff: { reviewer: string; date: string } | null }   // shared/safety/plain-lines.json
