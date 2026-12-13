// Time helpers for fakes, fixtures and arbitraries ONLY. The app's own time rules (R-T1..T7) are implemented
// and tested in mobile/src/domain/time; nothing outside contracts/testing and contracts/ports/fakes imports this.
import { dayFromIndex, instantMs, isoInstant } from '../schemas/primitives';
import type { IsoInstant, LocalDay } from '../types';

const MS_PER_MINUTE = 60_000;
const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 86_400_000;

/** R-T1 as written: the UTC calendar date of the instant `at + tzOffsetMin minutes - rolloverHour hours`. */
export function journeyDayForTests(at: IsoInstant, tzOffsetMin: number, rolloverHour: number): LocalDay {
  const shifted = instantMs(at) + tzOffsetMin * MS_PER_MINUTE - rolloverHour * MS_PER_HOUR;
  return dayFromIndex(Math.floor(shifted / MS_PER_DAY));
}

/** The UTC instant at which local wall-clock time on journey day `day` reads `hour:minute`, for a fixed offset. */
export function instantOnDay(day: LocalDay, hour: number, minute: number, tzOffsetMin: number): IsoInstant {
  return isoInstant(Date.parse(`${day}T00:00:00.000Z`) + hour * MS_PER_HOUR + minute * MS_PER_MINUTE - tzOffsetMin * MS_PER_MINUTE);
}

export function addHours(at: IsoInstant, hours: number): IsoInstant {
  return isoInstant(instantMs(at) + hours * MS_PER_HOUR);
}
