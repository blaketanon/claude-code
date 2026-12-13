// The persisted-state schemas: what they accept, what they refuse, and that the fixtures are valid data.
import { z } from 'zod';

import { EMPTY_HIGH_WATER, EMPTY_UI_MEMORY, EMPTY_USER_CONTENT, defaultSettings, newConsents } from '../defaults';
import {
  DRAFT_TRIAGE_CONFIG, FIXTURE_CONSENTS, FIXTURE_GATE, FIXTURE_PET, FIXTURE_PLAN, FIXTURE_REASON, FIXTURE_SETTINGS, FIXTURE_SUPPORTER,
  GREEN_ANSWERS, GREEN_OUTCOME, RED_OUTCOME, T0, TEST_REGISTRY, testId,
} from '../testing/fixtures';
import type { ExportFile, JourneyEvent } from '../types';
import {
  BackupEnvelopeSchema, ChatTurnSchema, ChatTurnsSchema, ConsentsSchema, EventDraftSchema, ExportFileSchema, FIRST_SEQ, GateStateSchema,
  GoalSchema, IdSchema, IsoInstantSchema, JOURNEY_EVENT_TYPES, JourneyEventSchema, KeepsakeSchema, LocalDaySchema, LogManifestSchema,
  MetaSchema, OutboxSchema, PetSchema, RegistrySchema, SafetyAnswersSchema, SettingsSchema, STORE_SCHEMAS, TriageConfigSchema,
  TriageOutcomeSchema, UserContentSchema, addDays, asId, asIsoInstant, asLocalDay, dayFromIndex, dayIndex, daysBetween, findLogIssue,
  isLocalDay, isoInstant, persistedSchema,
} from '.';

const base = { id: testId(1), seq: 1, at: T0, tz: 'Europe/London', tzOffsetMin: 0, day: asLocalDay('2027-03-06'), v: 1 as const };

describe('primitives', () => {
  it('accepts a uuid v4 and nothing else as an Id', () => {
    expect(IdSchema.safeParse('00000000-0000-4000-8000-000000000001').success).toBe(true);
    expect(IdSchema.safeParse('00000000-0000-1000-8000-000000000001').success).toBe(false);
    expect(IdSchema.safeParse('not-an-id').success).toBe(false);
    expect(() => asId('x')).toThrow(TypeError);
  });

  it('accepts only the canonical UTC instant form, so string order is time order', () => {
    expect(IsoInstantSchema.safeParse('2027-03-06T20:00:00.000Z').success).toBe(true);
    for (const bad of ['2027-03-06T20:00:00Z', '2027-03-06T20:00:00.000+01:00', '2027-03-06 20:00:00.000Z', '2027-13-06T20:00:00.000Z', 1]) {
      expect(IsoInstantSchema.safeParse(bad).success).toBe(false);
    }
    expect(isoInstant(Date.UTC(2027, 2, 6, 20))).toBe('2027-03-06T20:00:00.000Z');
    expect(asIsoInstant('2027-03-06T20:00:00.000Z') < asIsoInstant('2027-03-06T20:00:00.001Z')).toBe(true);
  });

  it('accepts real calendar days only', () => {
    expect(LocalDaySchema.safeParse('2028-02-29').success).toBe(true);
    for (const bad of ['2027-02-29', '2027-02-30', '2027-3-6', '2027-00-10', '20270306', '']) expect(isLocalDay(bad)).toBe(false);
  });

  it('R-T2: day arithmetic goes through dayIndex = days since 1970-01-01', () => {
    expect(dayIndex(asLocalDay('1970-01-01'))).toBe(0);
    expect(dayIndex(asLocalDay('1970-01-02'))).toBe(1);
    expect(dayFromIndex(dayIndex(asLocalDay('2027-03-06')))).toBe('2027-03-06');
    expect(addDays(asLocalDay('2027-02-28'), 1)).toBe('2027-03-01');
    expect(addDays(asLocalDay('2028-02-28'), 1)).toBe('2028-02-29');
    expect(addDays(asLocalDay('2027-03-06'), -6)).toBe('2027-02-28');
    expect(daysBetween(asLocalDay('2027-03-06'), asLocalDay('2027-06-04'))).toBe(90);
  });
});

describe('fixtures are valid persisted data', () => {
  it.each([
    ['pet', PetSchema, FIXTURE_PET],
    ['settings', SettingsSchema, FIXTURE_SETTINGS],
    ['default settings', SettingsSchema, defaultSettings('ZZ', T0)],
    ['consents', ConsentsSchema, FIXTURE_CONSENTS],
    ['new consents', ConsentsSchema, newConsents(T0, { p19: '2027-09', p21: '2029-09' })],
    ['gate', GateStateSchema, FIXTURE_GATE],
    ['content', UserContentSchema, { ...EMPTY_USER_CONTENT, reasons: [FIXTURE_REASON], supporters: [FIXTURE_SUPPORTER], plans: [FIXTURE_PLAN] }],
    ['green answers', SafetyAnswersSchema, GREEN_ANSWERS],
    ['green outcome', TriageOutcomeSchema, GREEN_OUTCOME],
    ['red outcome', TriageOutcomeSchema, RED_OUTCOME],
    ['draft triage config', TriageConfigSchema, DRAFT_TRIAGE_CONFIG],
    ['registry', RegistrySchema, TEST_REGISTRY],
  ] as [string, z.ZodType<unknown>, unknown][])('%s', (_name, schema, value) => {
    expect(schema.safeParse(value).error?.issues ?? []).toEqual([]);
  });

  it('every store schema accepts its default and survives a JSON round trip', () => {
    const defaults: Record<keyof typeof STORE_SCHEMAS, unknown> = {
      pet: null, content: EMPTY_USER_CONTENT, memory: { facts: [], pending: [] }, settings: defaultSettings('US', T0), consents: null,
      deferredNote: null, config: { remoteConfig: null, registry: null, fetchedAt: null }, outbox: { counts: [], nextSendAt: null }, diag: [],
      ui: EMPTY_UI_MEMORY,
    };
    for (const name of Object.keys(STORE_SCHEMAS) as (keyof typeof STORE_SCHEMAS)[]) {
      const wrapped = persistedSchema(STORE_SCHEMAS[name] as z.ZodType<unknown>);
      const stored = JSON.parse(JSON.stringify({ schemaVersion: 1, savedAt: T0, data: defaults[name] }));
      expect(wrapped.safeParse(stored).success).toBe(true);
      expect(wrapped.safeParse({ schemaVersion: 1, data: defaults[name] }).success).toBe(false);
    }
  });
});

describe('goals and safety vocabulary', () => {
  it('a break needs one of the four lengths and both dates', () => {
    expect(GoalSchema.safeParse({ mode: 'break', lengthDays: 30, startDay: '2027-03-06', endsOn: '2027-04-04' }).success).toBe(true);
    expect(GoalSchema.safeParse({ mode: 'break', lengthDays: 21, startDay: '2027-03-06', endsOn: '2027-03-26' }).success).toBe(false);
    expect(GoalSchema.safeParse({ mode: 'break', lengthDays: 30 }).success).toBe(false);
    expect(GoalSchema.safeParse({ mode: 'moderation' }).success).toBe(false);
  });

  it('safety answers take the non-answers the spec lists and no others', () => {
    expect(SafetyAnswersSchema.safeParse({ ...GREEN_ANSWERS, typicalDayGrams: 'undisclosed' }).success).toBe(true);
    expect(SafetyAnswersSchema.safeParse({ ...GREEN_ANSWERS, daysPerWeek: '0', typicalDayGrams: 'not_asked' }).success).toBe(true);
    expect(SafetyAnswersSchema.safeParse({ ...GREEN_ANSWERS, symptomsWithout: 'never_gone_without' }).success).toBe(true);
    expect(SafetyAnswersSchema.safeParse({ ...GREEN_ANSWERS, morningDrink: 'not_sure' }).success).toBe(false);
    expect(SafetyAnswersSchema.safeParse({ ...GREEN_ANSWERS, dateOfBirth: '1990-01-01' }).success).toBe(false);
  });

  it('a keepsake in the log holds no free text field', () => {
    const keepsake = { id: testId(5), kind: 'stretch', ref: '7', title: 'Seven Mornings', day: '2027-03-13', tally: 1 };
    expect(KeepsakeSchema.safeParse(keepsake).success).toBe(true);
    expect(KeepsakeSchema.safeParse({ ...keepsake, userWords: 'first easy Friday' }).success).toBe(false);
    expect(KeepsakeSchema.safeParse({ ...keepsake, tally: 0 }).success).toBe(false);
  });
});

describe('event log', () => {
  const samples: JourneyEvent[] = [
    { ...base, type: 'journey_started', lastDrink: { kind: 'day', day: asLocalDay('2027-03-05') } },
    { ...base, type: 'safety_check_completed', answers: GREEN_ANSWERS, outcome: GREEN_OUTCOME },
    { ...base, type: 'stopping_choice', choice: 'stopping_anyway' },
    { ...base, type: 'clinician_contact', status: 'planned' },
    { ...base, type: 'risk_flag_set', reason: 'logged_heavy_daily' },
    { ...base, type: 'goal_set', goal: { mode: 'alcohol_free' } },
    {
      ...base, type: 'day_reported', forDay: asLocalDay('2027-03-06'), status: 'af', grams: null, planned: null, drinkingNow: false,
      approximate: false, provisional: true, source: 'check_in',
    },
    { ...base, type: 'stretch_confirmed', fromDay: asLocalDay('2027-03-05'), throughDay: asLocalDay('2027-03-06') },
    { ...base, type: 'check_in', forDay: asLocalDay('2027-03-06'), mood: 'okay', craving: 'none', noteId: null },
    { ...base, type: 'stopping_now_seen', context: 'logged_no_alcohol' },
    { ...base, type: 'body_check', context: 'stop_moment', emergencySign: false, milderSign: true },
    { ...base, type: 'recovery_action', action: 'reached_out', refId: null },
    { ...base, type: 'sos_session', before: 7, after: 4, tools: ['ride_wave'], trigger: 'stress' },
    { ...base, type: 'lapse_flow', forDay: asLocalDay('2027-03-06'), step: 'opened' },
    { ...base, type: 'reflection_done', weekOf: asLocalDay('2027-03-01'), reflectionId: testId(9) },
    { ...base, type: 'plan_followup', planId: testId(10), outcome: 'partly' },
    { ...base, type: 'grant', ledger: 'roots', amount: 2, reason: 'check_in', key: '2027-03-06:check_in' },
    { ...base, type: 'keepsake_added', keepsake: { id: testId(11), kind: 'day_we_met', ref: 'day_we_met', title: 'The Day We Met', day: asLocalDay('2027-03-06'), tally: 1 } },
    { ...base, type: 'keepsake_updated', keepsakeId: testId(11), tally: 2 },
    { ...base, type: 'keepsake_hidden', keepsakeId: testId(11), hidden: true },
    { ...base, type: 'ceremony_seen', ceremonyId: 'stretch:2027-03-06:7' },
    { ...base, type: 'high_water', hw: EMPTY_HIGH_WATER },
    { ...base, type: 'crisis_card_shown', category: 'crisis', layer: 'device' },
    { ...base, type: 'crisis_follow_up', action: 'scheduled' },
    { ...base, type: 'flag_cleared', flag: 'crisis' },
    { ...base, type: 'pause_set', until: null },
    { ...base, type: 'pause_ended' },
    { ...base, type: 'pet_changed', from: 'cairnlet', to: 'duskloaf' },
    { ...base, type: 'backup_exported', kind: 'encrypted' },
    { ...base, type: 'clock_confirmed' },
  ];

  it('has one sample for each of the 30 event types of spec 7.1', () => {
    expect(JOURNEY_EVENT_TYPES).toHaveLength(30);
    expect(samples.map((event) => event.type)).toEqual(JOURNEY_EVENT_TYPES);
  });

  it.each(samples.map((event) => [event.type, event] as const))('accepts %s, as an event and as a draft', (_type, event) => {
    expect(JourneyEventSchema.safeParse(event).error?.issues ?? []).toEqual([]);
    const { id: _id, seq: _seq, at: _at, tz: _tz, tzOffsetMin: _offset, day: _day, v: _v, ...draft } = event;
    expect(EventDraftSchema.safeParse(draft).error?.issues ?? []).toEqual([]);
    expect(EventDraftSchema.safeParse(event).success).toBe(false);
  });

  it('refuses free text, an unknown type and a missing base field', () => {
    expect(JourneyEventSchema.safeParse({ ...samples[8], note: 'what I typed' }).success).toBe(false);
    expect(JourneyEventSchema.safeParse({ ...base, type: 'hw_recount' }).success).toBe(false);
    const { tz: _tz, ...withoutZone } = samples[0];
    expect(JourneyEventSchema.safeParse(withoutZone).success).toBe(false);
  });

  it('R-GROW-2: a grant amount is an integer above 0; there is no negative grant and no spend', () => {
    const grant = samples[16];
    for (const amount of [0, -1, 1.5]) expect(JourneyEventSchema.safeParse({ ...grant, amount }).success).toBe(false);
    expect(JourneyEventSchema.safeParse({ ...grant, ledger: 'dapples' }).success).toBe(false);
  });

  it('the log records only the generic card category (7.1 LoggedCardCategory)', () => {
    for (const category of ['self_harm', 'violence', 'poisoning']) {
      expect(JourneyEventSchema.safeParse({ ...base, type: 'crisis_card_shown', category, layer: 'device' }).success).toBe(false);
    }
  });

  it('a ceremony id is one of the three forms', () => {
    for (const ceremonyId of ['stretch:2027-03-06:7', 'trail:30', 'break:2027-03-06']) {
      expect(JourneyEventSchema.safeParse({ ...base, type: 'ceremony_seen', ceremonyId }).success).toBe(true);
    }
    expect(JourneyEventSchema.safeParse({ ...base, type: 'ceremony_seen', ceremonyId: 'my first easy Friday' }).success).toBe(false);
  });

  it('findLogIssue: seq continuity from 1, unique ids, no report about a future day', () => {
    const ok: JourneyEvent[] = [
      { ...samples[5], id: testId(1), seq: FIRST_SEQ },
      { ...samples[6], id: testId(2), seq: 2 },
      { ...samples[8], id: testId(3), seq: 3 },
    ];
    expect(findLogIssue(ok)).toBeNull();
    expect(findLogIssue([])).toBeNull();
    expect(findLogIssue([{ ...ok[0], seq: 2 }])).toEqual({ kind: 'seq', index: 0, expected: 1, found: 2 });
    expect(findLogIssue([ok[0], { ...ok[1], seq: 3 }])).toMatchObject({ kind: 'seq', index: 1 });
    expect(findLogIssue([ok[0], { ...ok[1], id: testId(1) }])).toMatchObject({ kind: 'duplicate_id', index: 1 });
    const future = { ...ok[1], forDay: asLocalDay('2027-03-07') } as JourneyEvent;
    expect(findLogIssue([ok[0], future])).toEqual({ kind: 'future_day', index: 1 });
  });

  it('findLogIssue allows a report about a day held ahead of the event\'s own day (R-T4, westward travel)', () => {
    const sydney: JourneyEvent = { ...samples[8], id: testId(1), seq: 1, day: asLocalDay('2027-05-12'), forDay: asLocalDay('2027-05-12') } as JourneyEvent;
    const losAngeles: JourneyEvent = { ...samples[8], id: testId(2), seq: 2, day: asLocalDay('2027-05-11'), forDay: asLocalDay('2027-05-12') } as JourneyEvent;
    expect(findLogIssue([sydney, losAngeles])).toBeNull();
  });
});

describe('chat, gate, manifest, export', () => {
  const companion = {
    id: testId(2), at: T0, role: 'companion', wireText: 'Hello {{name}}. Call {emergency}.', origin: 'template', lineId: 'self_harm.first',
    replyId: null, sig: null, intent: 'none', cardIds: ['crisis.self_harm'], reported: false,
  };
  const user = { id: testId(1), at: T0, role: 'user', text: 'hi', localOnly: false, kept: true };

  it('a chat turn is a user turn or a companion turn with wireText; there is no display-text field', () => {
    expect(ChatTurnSchema.safeParse(user).success).toBe(true);
    expect(ChatTurnSchema.safeParse(companion).success).toBe(true);
    expect(ChatTurnSchema.safeParse({ ...companion, displayText: 'Hello Sam.' }).success).toBe(false);
    expect(ChatTurnSchema.safeParse({ ...companion, mood: 'joyful' }).success).toBe(false);
  });

  it('a user turn that was not kept cannot be persisted or exported (10.6 item 8)', () => {
    expect(ChatTurnsSchema.safeParse([user, companion]).success).toBe(true);
    expect(ChatTurnsSchema.safeParse([{ ...user, kept: false }, companion]).success).toBe(false);
  });

  it('the gate holds no date of birth and only the four signal values', () => {
    expect(GateStateSchema.safeParse({ ...FIXTURE_GATE, platformSignal: 'under_18', ageGate: 'blocked' }).success).toBe(true);
    expect(GateStateSchema.safeParse({ ...FIXTURE_GATE, platformSignal: 'child' }).success).toBe(false);
    expect(GateStateSchema.safeParse({ ...FIXTURE_GATE, dateOfBirth: '2011-01-01' }).success).toBe(false);
    expect(ConsentsSchema.safeParse({ ...FIXTURE_CONSENTS, ageGate: { passedAt: T0, eligibleFrom: { p19: '2027-09-14', p21: null } } }).success).toBe(false);
  });

  it('meta and manifest match 7.2', () => {
    expect(MetaSchema.safeParse({ schemaVersion: 1, createdAt: T0, encryption: 'aes-gcm-v1', keyId: 'k1' }).success).toBe(true);
    expect(MetaSchema.safeParse({ schemaVersion: 1, createdAt: T0, encryption: 'none', keyId: null }).success).toBe(true);
    expect(MetaSchema.safeParse({ schemaVersion: 1, createdAt: T0, encryption: 'rot13', keyId: null }).success).toBe(false);
    const chunk = { id: '2027-03', count: 2, firstSeq: 1, lastSeq: 2, sha256: 'a'.repeat(64) };
    expect(LogManifestSchema.safeParse({ lastSeq: 2, chunks: [chunk, { ...chunk, id: '2027-03-b', firstSeq: 3, lastSeq: 4 }], highWater: EMPTY_HIGH_WATER }).success).toBe(true);
    expect(LogManifestSchema.safeParse({ lastSeq: 2, chunks: [{ ...chunk, id: 'march' }], highWater: EMPTY_HIGH_WATER }).success).toBe(false);
  });

  it('the outbox holds content-free counts only', () => {
    expect(OutboxSchema.safeParse({ counts: [{ group: 'medical_emergency', country: 'AU', month: '2027-03', n: 3 }], nextSendAt: T0 }).success).toBe(true);
    expect(OutboxSchema.safeParse({ counts: [{ group: 'poisoning', country: 'AU', month: '2027-03', n: 3 }], nextSendAt: T0 }).success).toBe(false);
    expect(OutboxSchema.safeParse({ counts: [{ group: 'other', country: 'AU', month: '2027-03', n: 51 }], nextSendAt: T0 }).success).toBe(false);
  });

  const exportFile: ExportFile = {
    format: 'dawnling-export',
    schemaVersion: 1,
    exportedAt: T0,
    events: [{ ...base, type: 'goal_set', goal: { mode: 'tracking' } }],
    pet: FIXTURE_PET,
    content: EMPTY_USER_CONTENT,
    memory: { facts: [], pending: [] },
    chat: [],
    settings: FIXTURE_SETTINGS,
    consents: FIXTURE_CONSENTS,
    highWater: EMPTY_HIGH_WATER,
  };

  it('the export file carries everything needed to rebuild state, and nothing unknown', () => {
    expect(ExportFileSchema.safeParse(JSON.parse(JSON.stringify(exportFile))).error?.issues ?? []).toEqual([]);
    for (const key of ['events', 'pet', 'content', 'memory', 'chat', 'settings', 'consents', 'highWater'] as const) {
      const { [key]: _removed, ...rest } = exportFile;
      expect(ExportFileSchema.safeParse(rest).success).toBe(false);
    }
    expect(ExportFileSchema.safeParse({ ...exportFile, gate: FIXTURE_GATE }).success).toBe(false);
    expect(ExportFileSchema.safeParse({ ...exportFile, format: 'dawnling-backup' }).success).toBe(false);
  });

  it('the backup envelope fixes the scrypt parameters of 7.2', () => {
    const envelope = { format: 'dawnling-backup', kdf: 'scrypt', N: 32768, r: 8, p: 1, saltB64: 'AAAA', ivB64: 'AAAA', ciphertextB64: 'AAAAAA==' };
    expect(BackupEnvelopeSchema.safeParse(envelope).success).toBe(true);
    expect(BackupEnvelopeSchema.safeParse({ ...envelope, N: 1024 }).success).toBe(false);
    expect(BackupEnvelopeSchema.safeParse({ ...envelope, kdf: 'pbkdf2' }).success).toBe(false);
    expect(BackupEnvelopeSchema.safeParse({ ...envelope, ciphertextB64: 'not base64!' }).success).toBe(false);
  });
});
