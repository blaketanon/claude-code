// Deterministic fakes for the pure-domain seams: clock, ids and time zone.
import { asId, asIsoInstant, instantMs, isoInstant } from '../../schemas/primitives';
import { T0, TEST_OFFSET_MIN, TEST_ZONE } from '../../testing/fixtures';
import type { Id, IsoInstant } from '../../types';
import type { Clock, IdGenerator } from '../clock';
import type { Locale } from '../platform';

export interface FakeClock extends Clock {
  /** Jumps to an instant ('2027-03-07T09:00:00.000Z'). */
  set(at: string): void;
  advanceMs(ms: number): void;
  advanceMinutes(minutes: number): void;
  advanceHours(hours: number): void;
  advanceDays(days: number): void;
}

/** A clock that only moves when a test moves it. Starts at Sat 6 Mar 2027 20:00 UTC (spec 5.8, Example 1). */
export function createFakeClock(start: string = T0): FakeClock {
  let now: IsoInstant = asIsoInstant(start);
  const advanceMs = (ms: number): void => {
    now = isoInstant(instantMs(now) + ms);
  };
  return {
    now: () => now,
    set(at) {
      now = asIsoInstant(at);
    },
    advanceMs,
    advanceMinutes: (minutes) => advanceMs(minutes * 60_000),
    advanceHours: (hours) => advanceMs(hours * 3_600_000),
    advanceDays: (days) => advanceMs(days * 86_400_000),
  };
}

export interface FakeIds extends IdGenerator {
  /** The id `next()` will return on its n-th call from now (1 = the next one), without consuming it. */
  peek(n?: number): Id;
  /** How many ids have been handed out. */
  count(): number;
}

/** Ids 00000000-0000-4000-8000-000000000001, ...02, ... (valid uuid v4, in order). `first` moves the start. */
export function createFakeIds(first = 1): FakeIds {
  let counter = first - 1;
  const format = (n: number): Id => asId(`00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`);
  return {
    next() {
      counter += 1;
      return format(counter);
    },
    peek: (n = 1) => format(counter + n),
    count: () => counter - (first - 1),
  };
}

export interface FakeLocale extends Locale {
  setZone(zone: string, offsetMinutes: number): void;
  setRegion(regionCode: string | null): void;
  set24Hour(value: boolean): void;
}

/** A fixed zone and offset (default Europe/London, +0), changeable mid-test for the travel cases (I-TZ). */
export function createFakeLocale(options: { zone?: string; offsetMinutes?: number; regionCode?: string | null } = {}): FakeLocale {
  let zone = options.zone ?? TEST_ZONE;
  let offset = options.offsetMinutes ?? TEST_OFFSET_MIN;
  let region = options.regionCode === undefined ? 'GB' : options.regionCode;
  let hour24 = true;
  return {
    zone: () => zone,
    offsetMinutes: () => offset,
    regionCode: () => region,
    uses24HourClock: () => hour24,
    setZone(nextZone, nextOffset) {
      zone = nextZone;
      offset = nextOffset;
    },
    setRegion(regionCode) {
      region = regionCode;
    },
    set24Hour(value) {
      hour24 = value;
    },
  };
}
