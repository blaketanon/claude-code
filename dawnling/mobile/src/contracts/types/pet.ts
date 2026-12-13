// Spec 7.1, "companion".
import type { Id, IsoInstant, LocalDay } from './primitives';

// ---------- companion ----------
export type SpeciesId = 'cairnlet' | 'lullmere' | 'duskloaf';
export type Stage = 1 | 2 | 3 | 4 | 5;
export type PetMood = 'content' | 'joyful' | 'sleepy' | 'concerned_loving' | 'proud' | 'playful'
  | 'listening' | 'calm_breathing' | 'celebrating';             // closed: no negative member exists
export interface Pet { species: SpeciesId; name: string; seed: number; hatchedAt: IsoInstant;
  wearing: string[]; display: [string | null, string | null, string | null]; lastChangedOn: LocalDay | null }
export interface PetView { species: SpeciesId; stage: Stage; mood: PetMood; marks: number; seed: number;
  wearing: string[]; theme: 'light' | 'dark'; reducedMotion: boolean; a11yLabel: string }
export type KeepsakeKind = 'day_we_met' | 'arrived_with' | 'stretch' | 'trail' | 'full_turn' | 'brave_telling'
  | 'way_back' | 'wave_jar' | 'postcard' | 'found_object' | 'user_win' | 'trail_friend';
export interface Keepsake { id: Id; kind: KeepsakeKind; ref: string; title: string; day: LocalDay; tally: number }   // lives in the log: NO free text
export interface KeepsakeText { userWords: string | null; caption: string | null }   // lives in UserContent; editable and deletable
