// Test support for mobile/src/domain: a tiny stand-in for the state module that plays user actions into a
// log exactly as the store would (stamps by R-T1, appends what `dueEvents` owes after every batch). It holds
// no rule of its own: every number a test reads comes from `journeyRules`. Not part of the app.
import { DEFAULT_ROLLOVER_HOUR, FIRST_SEQ } from '@/contracts/constants';
import type { IdGenerator } from '@/contracts/ports/clock';
import type { DeriveInput } from '@/contracts/ports/rules';
import { addDays, asId, instantMs, isoInstant } from '@/contracts/schemas/primitives';
import { DRAFT_TRIAGE_CONFIG, GREEN_ANSWERS, GREEN_OUTCOME, RED_ANSWERS, RED_OUTCOME } from '@/contracts/testing/fixtures';
import type {
  Craving, DraftOf, EventDraft, EventOf, Goal, Grams, HighWater, Id, IsoInstant, JourneyEvent, JourneyState, LastDrink, LocalDay, MoodReport,
  RecoveryAction, SafetyAnswers, TriageConfig, TriageOutcome,
} from '@/contracts/types';

import { journeyDay } from '../../time';
import { journeyRules } from '../index';

export const day = (text: string): LocalDay => text as LocalDay;
export const instant = (text: string): IsoInstant => text as IsoInstant;
/** The n-th deterministic uuid v4 of a namespace. */
export const simId = (namespace: number, n: number): Id => asId(`00000000-0000-4000-8${namespace.toString(16).padStart(3, '0')}-${n.toString(16).padStart(12, '0')}`);

export type Answer = 'af' | 'drank' | { status: 'drank'; grams: Grams | null; planned?: boolean | null; drinkingNow?: boolean } | { status: 'af' };

export interface SimOptions {
  tzOffsetMin?: number;
  tz?: string;
  rolloverHour?: number;
  /** Append what `dueEvents` owes after every batch, as the store does. Default true. */
  follow?: boolean;
  /** Drop `risk_flag_set` drafts from the follow-ups (the paired-log invariants hold "every flag event the same"). */
  withoutRiskFlags?: boolean;
  triageConfig?: TriageConfig;
}

export class Sim {
  events: JourneyEvent[] = [];
  now: IsoInstant;
  tzOffsetMin: number;
  tz: string;
  rolloverHour: number;
  follow: boolean;
  withoutRiskFlags: boolean;
  triageConfig: TriageConfig;
  highWater: HighWater | null = null;
  belowPurchaseAge = false;
  integrityDegraded = false;
  /** Rounds of follow-ups the last append needed (I-IDEMP expects at most one). */
  lastFollowUpRounds = 0;
  private idCount = 0;
  private eventCount = 0;
  readonly ids: IdGenerator = { next: () => simId(0xaaa, (this.idCount += 1)) };

  constructor(now: string, options: SimOptions = {}) {
    this.now = instant(now);
    this.tzOffsetMin = options.tzOffsetMin ?? 0;
    this.tz = options.tz ?? 'Europe/London';
    this.rolloverHour = options.rolloverHour ?? DEFAULT_ROLLOVER_HOUR;
    this.follow = options.follow ?? true;
    this.withoutRiskFlags = options.withoutRiskFlags ?? false;
    this.triageConfig = options.triageConfig ?? DRAFT_TRIAGE_CONFIG;
  }

  // ---- clock ----
  at(now: string): this {
    this.now = instant(now);
    return this;
  }
  /** Sets the clock to local wall-clock `time` ('HH:mm') on local calendar date `date`. */
  atLocal(date: string, time: string): this {
    const [hours, minutes] = time.split(':').map(Number);
    this.now = isoInstant(Date.parse(`${date}T00:00:00.000Z`) + (hours * 60 + minutes - this.tzOffsetMin) * 60_000);
    return this;
  }
  advance(by: { days?: number; hours?: number; minutes?: number }): this {
    this.now = isoInstant(instantMs(this.now) + ((by.days ?? 0) * 1440 + (by.hours ?? 0) * 60 + (by.minutes ?? 0)) * 60_000);
    return this;
  }
  travel(tzOffsetMin: number, tz = 'Etc/Test'): this {
    this.tzOffsetMin = tzOffsetMin;
    this.tz = tz;
    return this;
  }

  // ---- reading ----
  input(overrides: Partial<DeriveInput> = {}): DeriveInput {
    return {
      events: this.events,
      now: this.now,
      tzOffsetMin: this.tzOffsetMin,
      rolloverHour: this.rolloverHour,
      highWater: this.highWater,
      triageConfig: this.triageConfig,
      belowPurchaseAge: this.belowPurchaseAge,
      integrityDegraded: this.integrityDegraded,
      ...overrides,
    };
  }
  state(): JourneyState {
    return journeyRules.derive(this.input());
  }
  get today(): LocalDay {
    return this.state().today;
  }
  /** R-T1 of the clock: the day the next event is stamped with. */
  get stampDay(): LocalDay {
    return journeyDay(this.now, this.tzOffsetMin, this.rolloverHour);
  }
  grants(ledger: 'roots' | 'bond'): EventOf<'grant'>[] {
    return this.events.filter((event): event is EventOf<'grant'> => event.type === 'grant' && event.ledger === ledger);
  }
  keepsakeTitles(): string[] {
    return journeyRules.keepsakes(this.events).map((entry) => entry.keepsake.title);
  }
  tallyOf(title: string): number {
    return journeyRules.keepsakes(this.events).find((entry) => entry.keepsake.title === title)?.keepsake.tally ?? 0;
  }

  // ---- writing ----
  private stamp(drafts: readonly EventDraft[]): JourneyEvent[] {
    // Like the store: `seq` continues from the last event (also when a test dropped earlier ones), ids are never reused.
    const last = this.events[this.events.length - 1];
    const firstSeq = last === undefined ? FIRST_SEQ : last.seq + 1;
    const stamped = drafts.map((draft, index) => ({
      ...draft,
      id: simId(0xbbb, (this.eventCount += 1)),
      seq: firstSeq + index,
      at: this.now,
      tz: this.tz,
      tzOffsetMin: this.tzOffsetMin,
      day: this.stampDay,
      v: 1,
    })) as JourneyEvent[];
    this.events = [...this.events, ...stamped];
    return stamped;
  }
  private withoutKnownGrants(drafts: readonly EventDraft[], followUp = false): EventDraft[] {
    const keys = new Set(this.events.flatMap((event) => (event.type === 'grant' ? [event.key] : [])));
    return drafts.filter((draft) => {
      if (followUp && this.withoutRiskFlags && draft.type === 'risk_flag_set') return false;
      if (draft.type !== 'grant') return true;
      if (keys.has(draft.key)) return false;
      keys.add(draft.key);
      return true;
    });
  }
  /** What the rules owe right now, appended (the store's loop). Returns what was added. */
  settle(): JourneyEvent[] {
    const added: JourneyEvent[] = [];
    this.lastFollowUpRounds = 0;
    for (let round = 0; round < 10; round += 1) {
      const owed = this.withoutKnownGrants(journeyRules.dueEvents(this.input(), this.ids), true);
      if (owed.length === 0) break;
      this.lastFollowUpRounds += 1;
      added.push(...this.stamp(owed));
    }
    return added;
  }
  append(...drafts: EventDraft[]): JourneyEvent[] {
    const appended = this.stamp(this.withoutKnownGrants(drafts));
    return this.follow ? [...appended, ...this.settle()] : appended;
  }
  /** Replays an already stamped user event (from `arbGeneratedLog`) at its own instant and offset. */
  replay(event: JourneyEvent): JourneyEvent[] {
    this.now = event.at;
    this.tzOffsetMin = event.tzOffsetMin;
    this.tz = event.tz;
    const { id: _id, seq: _seq, at: _at, tz: _tz, tzOffsetMin: _offset, day: _day, v: _v, ...draft } = event;
    return this.append(draft as EventDraft);
  }

  // ---- user actions, as the commands of contracts/ports/journey.ts write them ----
  safetyCheck(outcome: TriageOutcome = GREEN_OUTCOME, answers?: SafetyAnswers): this {
    this.append({ type: 'safety_check_completed', answers: answers ?? (outcome.withdrawalRisk ? RED_ANSWERS : GREEN_ANSWERS), outcome });
    return this;
  }
  setGoal(goal: Goal | 'alcohol_free' | 'tracking' | 'getting_ready' | { breakDays: 7 | 14 | 30 | 90 }): this {
    let resolved: Goal;
    if (typeof goal === 'string') resolved = { mode: goal };
    else if ('breakDays' in goal) resolved = { mode: 'break', lengthDays: goal.breakDays, startDay: this.today, endsOn: addDays(this.today, goal.breakDays - 1) };
    else resolved = goal;
    this.append({ type: 'goal_set', goal: resolved });
    return this;
  }
  start(lastDrink: LastDrink | 'yesterday' | 'today' | 'unknown' | 'undisclosed' | { daysAgo: number }): this {
    let resolved: LastDrink;
    if (lastDrink === 'yesterday') resolved = { kind: 'day', day: addDays(this.stampDay, -1) };
    else if (typeof lastDrink === 'string') resolved = { kind: lastDrink };
    else if ('daysAgo' in lastDrink) resolved = { kind: 'day', day: addDays(this.stampDay, -lastDrink.daysAgo) };
    else resolved = lastDrink;
    const drafts: EventDraft[] = [{ type: 'journey_started', lastDrink: resolved }];
    if (resolved.kind === 'today') drafts.push(this.reportDraft(this.today, { status: 'drank', grams: null, drinkingNow: true }, 'check_in'));
    this.append(...drafts);
    return this;
  }
  /** Onboarding in one go: safety check, goal, last drink. */
  onboard(options: { outcome?: TriageOutcome; goal?: Parameters<Sim['setGoal']>[0]; lastDrink?: Parameters<Sim['start']>[0] } = {}): this {
    return this.safetyCheck(options.outcome).setGoal(options.goal ?? 'alcohol_free').start(options.lastDrink ?? 'yesterday');
  }
  reportDraft(forDay: LocalDay, answer: Answer, source: EventOf<'day_reported'>['source']): DraftOf<'day_reported'> {
    const resolved = typeof answer === 'string' ? (answer === 'af' ? { status: 'af' as const } : { status: 'drank' as const, grams: null }) : answer;
    const drank = resolved.status === 'drank';
    return {
      type: 'day_reported',
      forDay,
      status: resolved.status,
      grams: drank ? resolved.grams : null,
      planned: drank ? (resolved.planned ?? null) : null,
      drinkingNow: drank ? (resolved.drinkingNow ?? false) : false,
      approximate: false,
      // The rule of `DayAnswer` (R-DAY-7).
      provisional: !drank && forDay >= this.stampDay,
      source,
    };
  }
  checkIn(options: { about?: 'today' | 'yesterday' | LocalDay; answer?: Answer | null; mood?: MoodReport | null; craving?: Craving | null; note?: boolean } = {}): this {
    const today = this.today;
    const forDay = options.about === undefined || options.about === 'today' ? today : options.about === 'yesterday' ? addDays(today, -1) : options.about;
    const drafts: EventDraft[] = [];
    const answer = options.answer === undefined ? 'af' : options.answer;
    if (answer !== null) drafts.push(this.reportDraft(forDay, answer, 'check_in'));
    drafts.push({ type: 'check_in', forDay, mood: options.mood ?? null, craving: options.craving ?? null, noteId: options.note ? simId(0xccc, this.events.length + 1) : null });
    this.append(...drafts);
    return this;
  }
  report(forDay: LocalDay | string, answer: Answer, source: Exclude<EventOf<'day_reported'>['source'], 'check_in'> = 'correction'): this {
    this.append(this.reportDraft(day(forDay), answer, source));
    return this;
  }
  confirm(fromDay: LocalDay | string, throughDay?: LocalDay | string): this {
    this.append({ type: 'stretch_confirmed', fromDay: day(fromDay), throughDay: day(throughDay ?? fromDay) });
    return this;
  }
  confirmYesterday(): this {
    return this.confirm(addDays(this.today, -1));
  }
  /** Confirms exactly what `confirmableRange` offers; returns false when there is nothing to confirm. */
  confirmOffered(): boolean {
    const range = journeyRules.confirmableRange(this.input());
    if (range === null) return false;
    this.confirm(range.fromDay, range.throughDay);
    return true;
  }
  act(action: RecoveryAction = 'coping_exercise'): this {
    this.append({ type: 'recovery_action', action, refId: null });
    return this;
  }
  sos(tools: EventOf<'sos_session'>['tools'] = ['ride_wave']): this {
    const drafts: EventDraft[] = [{ type: 'sos_session', before: 7, after: 4, tools, trigger: null }];
    if (tools.length > 0) drafts.push({ type: 'recovery_action', action: 'sos_tool', refId: null });
    this.append(...drafts);
    return this;
  }
  reflect(weekOf?: LocalDay): this {
    this.append(
      { type: 'reflection_done', weekOf: weekOf ?? addDays(this.today, -6), reflectionId: simId(0xddd, this.events.length + 1) },
      { type: 'recovery_action', action: 'reflection', refId: null }
    );
    return this;
  }
  pause(days: number | null): this {
    this.append({ type: 'pause_set', until: days === null ? null : isoInstant(instantMs(this.now) + days * 86_400_000) });
    return this;
  }
  resume(): this {
    this.append({ type: 'pause_ended' });
    return this;
  }
  seen(ceremony: string): this {
    this.append({ type: 'ceremony_seen', ceremonyId: ceremony });
    return this;
  }
}

/** A green user straight after onboarding in alcohol-free mode on Sat 6 Mar 2027 at 20:00 (spec 5.8, Example 1). */
export function greenUser(options: SimOptions = {}): Sim {
  return new Sim('2027-03-06T20:00:00.000Z', options).onboard();
}

/** A withdrawal-risk user (red tier) straight after onboarding. */
export function redUser(goal: Parameters<Sim['setGoal']>[0] = 'alcohol_free', options: SimOptions & { lastDrink?: Parameters<Sim['start']>[0] } = {}): Sim {
  return new Sim('2027-03-06T20:00:00.000Z', options).onboard({ outcome: RED_OUTCOME, goal, lastDrink: options.lastDrink ?? 'yesterday' });
}

/**
 * Plays a generated user-action log (`arbGeneratedLog`) through the rules the way the store would: each event
 * is appended at its own instant, followed by whatever `dueEvents` owes. `afterEach` sees the state after
 * every user event.
 */
export function foldUserLog(
  events: readonly JourneyEvent[],
  options: SimOptions & { afterEach?: (sim: Sim, event: JourneyEvent, index: number) => void } = {}
): Sim {
  const sim = new Sim(events.length > 0 ? events[0].at : '2027-01-01T00:00:00.000Z', options);
  events.forEach((event, index) => {
    sim.replay(event);
    options.afterEach?.(sim, event, index);
  });
  return sim;
}
