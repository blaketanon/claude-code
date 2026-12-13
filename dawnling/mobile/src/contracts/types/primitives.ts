// Spec 7.1, "primitives". Pure types: no react, react-native or expo import anywhere under types/.

// ---------- primitives ----------
export type Brand<T, B extends string> = T & { readonly __brand: B };
export type Id = Brand<string, 'Id'>;                 // uuid v4
export type IsoInstant = Brand<string, 'IsoInstant'>; // UTC, e.g. 2027-03-06T20:00:00.000Z
export type LocalDay = Brand<string, 'LocalDay'>;     // 'YYYY-MM-DD' journey day (rollover applied), frozen at write time
export type Grams = number;                           // grams of pure alcohol = ml x ABV x 0.789
export type CountryCode = 'US' | 'GB' | 'CA' | 'AU' | 'ZZ';   // ZZ = unknown / international fallback
export interface UnitSystem { country: CountryCode; label: 'standard drink' | 'unit'; gramsPerUnit: 14 | 8 | 13.45 | 10 }
// US 14 g, GB 8 g, CA 13.45 g, AU 10 g, ZZ 10 g ("standard drink")
