// Scriptable fakes for the services, the safety kit and the injected pet and journey rules.
import { CARD_ID_BY_CATEGORY, FIRST_LINE_ID_BY_CATEGORY } from '../../generated/protocol/safety';
import { EMPTY_CONFIG_CACHE, EMPTY_MEMORY, EMPTY_OUTBOX, EMPTY_UI_MEMORY, EMPTY_USER_CONTENT, defaultSettings, newSessionInfo } from '../../defaults';
import {
  BODY_CHECK_EMERGENCY_SIGNS, BODY_CHECK_MILDER_SIGNS, LINE_SLOT_TOKENS, PLACEHOLDER_TOKENS, RESULT_CARD_ACTIONS, SAFETY_CARD_ACTIONS,
  SAFETY_TEMPLATE_IDS,
} from '../../safetyCards';
import type { BodyCheckContent, PlaceholderKind, ResultCardContent, SafetyTemplateId } from '../../safetyCards';
import { LANTERNS, PALETTE_DAWN_ID, PET_MOOD_WORDS, SPECIES, STAGE_NAMES, WEARABLE_LIMIT, WEARABLE_PLACE } from '../../constants';
import bundledPlainLines from '../../generated/safety/plain-lines.json';
import { TEST_REGISTRY } from '../../testing/fixtures';
import type {
  CompanionInput, CompanionOutput, DeferredNote, MoodReport, PetMood, PlainLine, Registry, ResourceEntry, ResourceKind, RiskCategory,
  SafetyFlags, SafetyTemplate,
} from '../../types';
import type { Clock } from '../clock';
import type { Vignette } from '../pet';
import type { IsPoseStatic, JourneyRules, KeepsakeState, OfferId, PetRules, ResolveResource, SelectMoodInput } from '../rules';
import type { LineSlots, PlaceholderFallback, Region, SafetyKit, ScreenResult } from '../safety';
import type {
  AiLineReportInput, AiService, AiStatus, AppStatus, DataService, DiagnosticsService, ExportOutcome, NotificationService, RemoteService,
  ReplyVia, ReportOutcome, ReportService, RestoreOutcome, SelectorOutput, SelectorPort, UsageService,
} from '../services';
import type { FakeJourneyStore } from './journey';
import type { FakeAppLock, FakeNotificationsScheduler } from './platform';
import { createFakeStore } from './stores';
import type { FakeChatStore, FakeStore, FakeStores } from './stores';

// ---------------------------------------------------------------------------------------------------
// CompanionPort
// ---------------------------------------------------------------------------------------------------

type ScriptedOutput = CompanionOutput & { via?: ReplyVia };
type Scripted = ScriptedOutput | Error | ((input: CompanionInput) => ScriptedOutput | Promise<ScriptedOutput>);

export interface FakeCompanion extends SelectorPort {
  /** Every input, in order. */
  readonly calls: CompanionInput[];
  /**
   * Queues the answer to the next call: an output (its `via` is inferred when left out), a function of the
   * input, or an Error. An Error makes the fake reject, which the real selector never does: use it only to
   * prove that a screen survives a programming error.
   */
  enqueue(...answers: Scripted[]): void;
  /** What answers when the queue is empty. Default: a scripted line `[fake:{moment}]`. */
  setDefault(answer: (input: CompanionInput) => ScriptedOutput): void;
  /** Holds every reply until `release()` is called (to assert the `listening` pose and the "thinking it over" label). */
  hold(): void;
  release(): void;
}

/** The path a bare `CompanionOutput` most plausibly took, for outputs scripted without a `via`. */
export function inferVia(output: CompanionOutput): ReplyVia {
  if (output.origin === 'ai') return 'ai';
  if (output.origin === 'scripted') return 'scripted';
  if (output.sig !== null) return 'server_template';
  return output.cardIds.length > 0 ? 'device_lexicon' : 'fail_closed';
}

/** A scripted (non-AI) line: no reply id, no signature. */
export function scriptedOutput(wireText: string, lineId: string | null = 'fake.line', extra: Partial<SelectorOutput> = {}): SelectorOutput {
  return { wireText, origin: 'scripted', lineId, intent: 'none', memoryCandidate: null, cardIds: [], replyId: null, sig: null, via: 'scripted', ...extra };
}
/** An AI line as the selector returns it after every check passed. */
export function aiOutput(wireText: string, extra: Partial<SelectorOutput> = {}): SelectorOutput {
  return { wireText, origin: 'ai', lineId: null, intent: 'none', memoryCandidate: null, cardIds: [], replyId: 'reply-1', sig: 'sig-1', via: 'ai', ...extra };
}
/** What the selector returns for a DEVICE lexicon hit: the first plain-voice line of the most serious category and every card, unsigned. */
export function deviceHitOutput(categories: readonly RiskCategory[], wireText = '[plain-voice line]'): SelectorOutput {
  return {
    wireText,
    origin: 'template',
    lineId: FIRST_LINE_ID_BY_CATEGORY[categories[0]],
    intent: 'none',
    memoryCandidate: null,
    cardIds: categories.map((category) => CARD_ID_BY_CATEGORY[category]),
    replyId: null,
    sig: null,
    via: 'device_lexicon',
  };
}
/** A signed template from the SERVER (its lexicon or classifier caught what the device did not): 9.8 steps 3 and 5. */
export function serverTemplateOutput(categories: readonly RiskCategory[], wireText = '[plain-voice line]'): SelectorOutput {
  return { ...deviceHitOutput(categories, wireText), replyId: 'reply-t1', sig: 'sig-t1', via: 'server_template' };
}
/** 9.6 step 5: the server answered `generic.safe`; the selector returns the scripted reply and Talk adds the "Help is here" chip. */
export function failClosedOutput(wireText = '[scripted reply]', lineId = 'fake.talk.unknown'): SelectorOutput {
  return scriptedOutput(wireText, lineId, { via: 'fail_closed' });
}
/** 9.6 step 6: HTTP error, timeout, invalid body or filter hit; Talk adds the "offline voice" tag. */
export function unreachableOutput(wireText = '[scripted reply]', lineId = 'fake.talk.unknown'): SelectorOutput {
  return scriptedOutput(wireText, lineId, { via: 'unreachable' });
}

export function createFakeCompanion(): FakeCompanion {
  const calls: CompanionInput[] = [];
  const queue: Scripted[] = [];
  let fallback = (input: CompanionInput): ScriptedOutput => scriptedOutput(`[fake:${input.moment}]`, `fake.${input.moment}`);
  let gate: Promise<void> | null = null;
  let open: (() => void) | null = null;
  const withVia = (output: ScriptedOutput): SelectorOutput => ({ ...output, via: output.via ?? inferVia(output) });
  return {
    calls,
    async reply(input) {
      calls.push(input);
      if (gate !== null) await gate;
      const next = queue.shift();
      if (next === undefined) return withVia(fallback(input));
      if (next instanceof Error) throw next;
      return withVia(typeof next === 'function' ? await next(input) : next);
    },
    enqueue(...answers) {
      queue.push(...answers);
    },
    setDefault(answer) {
      fallback = answer;
    },
    hold() {
      gate = new Promise<void>((resolve) => {
        open = resolve;
      });
    },
    release() {
      open?.();
      gate = null;
      open = null;
    },
  };
}

// ---------------------------------------------------------------------------------------------------
// AiService
// ---------------------------------------------------------------------------------------------------

export interface FakeAiService extends AiService {
  /** Replaces the status (merged with the current one). Default: unavailable, reason 'no_backend'. */
  setStatus(status: Partial<AiStatus>): void;
  /** The note `takeArrivalNote` returns once; null afterwards. */
  setArrivalNote(note: DeferredNote | null): void;
  readonly calls: string[];
}
export const AI_OFF_STATUS: AiStatus = { available: false, reason: 'no_backend', consentCardEligible: false, updateNeeded: false, retention: null };
export const AI_ON_STATUS: AiStatus = { available: true, reason: null, consentCardEligible: false, updateNeeded: false, retention: { mode: 'zdr', days: null } };

export function createFakeAiService(deps: { stores: FakeStores; clock: Clock }): FakeAiService {
  let status = AI_OFF_STATUS;
  let note: DeferredNote | null = null;
  const calls: string[] = [];
  const listeners = new Set<() => void>();
  const decide = async (granted: boolean): Promise<void> => {
    const at = deps.clock.now();
    await deps.stores.consents.update((consents) => (consents === null ? consents : { ...consents, ai: { ...consents.ai, granted, at } }));
  };
  return {
    calls,
    getStatus: () => status,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    async grantConsent() {
      calls.push('grantConsent');
      await decide(true);
    },
    async declineConsent() {
      calls.push('declineConsent');
      await decide(false);
    },
    async withdrawConsent() {
      calls.push('withdrawConsent');
      await decide(false);
      note = null;
    },
    async requestArrivalNote() {
      calls.push('requestArrivalNote');
    },
    async takeArrivalNote() {
      calls.push('takeArrivalNote');
      const taken = note;
      note = null;
      return taken;
    },
    setStatus(next) {
      status = { ...status, ...next };
      for (const listener of [...listeners]) listener();
    },
    setArrivalNote(next) {
      note = next;
    },
  };
}

// ---------------------------------------------------------------------------------------------------
// Reports, diagnostics, remote, notifications, usage
// ---------------------------------------------------------------------------------------------------

export type SentReport = { kind: 'ai_line'; input: AiLineReportInput } | { kind: 'adverse_event'; text: string } | { kind: 'diagnostics' };
export interface FakeReportService extends ReportService {
  readonly sent: SentReport[];
  /** What every call resolves with. Default: ok with report ids report-1, report-2, ... */
  setOutcome(outcome: ReportOutcome | null): void;
}
export function createFakeReportService(deps: { stores: FakeStores }): FakeReportService {
  const sent: SentReport[] = [];
  let fixed: ReportOutcome | null = null;
  const send = async (report: SentReport): Promise<ReportOutcome> => {
    if (fixed !== null && !fixed.ok) return fixed;
    sent.push(report);
    const outcome: ReportOutcome = fixed ?? { ok: true, reportId: `report-${sent.length}` };
    if (outcome.ok) {
      const { reportId } = outcome;
      await deps.stores.content.update((content) => ({ ...content, reportIds: [...content.reportIds, reportId] }));
    }
    return outcome;
  };
  return {
    sent,
    reportAiLine: (input) => send({ kind: 'ai_line', input }),
    reportSafetyProblem: (text) => send({ kind: 'adverse_event', text }),
    sendDiagnostics: () => send({ kind: 'diagnostics' }),
    setOutcome(outcome) {
      fixed = outcome;
    },
  };
}

export interface FakeDiagnosticsService extends DiagnosticsService {
  readonly recorded: { error: unknown; route: string | null }[];
}
export function createFakeDiagnosticsService(): FakeDiagnosticsService {
  const recorded: { error: unknown; route: string | null }[] = [];
  return {
    recorded,
    record(error, route) {
      recorded.push({ error, route });
    },
    async clear() {
      recorded.length = 0;
    },
  };
}

export interface FakeRemoteService extends RemoteService {
  refreshCount(): number;
  readonly deleted: string[][];
  /** What `deleteDevice` resolves with. Default true. */
  setDeleteSucceeds(value: boolean): void;
}
export function createFakeRemoteService(): FakeRemoteService {
  let refreshes = 0;
  let deleteOk = true;
  const deleted: string[][] = [];
  return {
    deleted,
    async refresh() {
      refreshes += 1;
      return { configFetched: false, registryUpdated: false, countsSent: false };
    },
    async deleteDevice(reportIds) {
      deleted.push([...reportIds]);
      return deleteOk;
    },
    refreshCount: () => refreshes,
    setDeleteSucceeds(value) {
      deleteOk = value;
    },
  };
}

export interface FakeNotificationService extends NotificationService {
  replanCount(): number;
}
export function createFakeNotificationService(deps: { scheduler: FakeNotificationsScheduler; stores: FakeStores }): FakeNotificationService {
  let replans = 0;
  return {
    isSupported: () => deps.scheduler.isSupported(),
    async requestPermission() {
      if (!deps.scheduler.isSupported()) return 'unsupported';
      const permission = await deps.scheduler.requestPermission();
      await deps.stores.settings.update((settings) => ({ ...settings, notifications: { ...settings.notifications, permission } }));
      return permission;
    },
    async replan() {
      replans += 1;
    },
    openSystemSettings: () => deps.scheduler.openSystemSettings(),
    replanCount: () => replans,
  };
}

export interface FakeUsageService extends UsageService {
  /** Sets what the predicates return; anything left out keeps its value. */
  set(values: Partial<{ breakCardDue: boolean; windDownDue: boolean; disclosureDue: boolean; newSession: boolean }>): void;
  readonly calls: string[];
}
export function createFakeUsageService(): FakeUsageService {
  const values = { breakCardDue: false, windDownDue: false, disclosureDue: false, newSession: false };
  const calls: string[] = [];
  let firstMessage = true;
  return {
    calls,
    appBecameActive: () => void calls.push('appBecameActive'),
    appBecameInactive: () => void calls.push('appBecameInactive'),
    noteChatMessage() {
      calls.push('noteChatMessage');
      const newSession = firstMessage || values.newSession;
      firstMessage = false;
      return { newSession };
    },
    breakCardDue: () => values.breakCardDue,
    noteDisclosureShown() {
      calls.push('noteDisclosureShown');
      values.breakCardDue = false;
      values.disclosureDue = false;
    },
    windDownDue: () => values.windDownDue,
    noteWindDownShown() {
      calls.push('noteWindDownShown');
      values.windDownDue = false;
    },
    disclosureDue: () => values.disclosureDue,
    set(next) {
      Object.assign(values, next);
    },
  };
}

// ---------------------------------------------------------------------------------------------------
// DataService
// ---------------------------------------------------------------------------------------------------

export interface FakeDataService extends DataService {
  status: FakeStore<AppStatus>;
  readonly calls: string[];
  setExportOutcome(outcome: ExportOutcome | null): void;
  setRestoreOutcome(outcome: RestoreOutcome): void;
}

/**
 * Hydrated and ready by default. `eraseEverything` really empties the fakes (and keeps the gate fields
 * that survive an erase), so a screen can be tested across it.
 */
export function createFakeDataService(deps: {
  stores: FakeStores;
  journey: FakeJourneyStore;
  chat: FakeChatStore;
  appLock: FakeAppLock;
  clock: Clock;
  remoteErase: (reportIds: readonly string[]) => Promise<boolean>;
}): FakeDataService {
  const status = createFakeStore<AppStatus>({ hydration: 'ready', integrityDegraded: false, storageFull: false, encryption: 'none' });
  const calls: string[] = [];
  let exportOutcome: ExportOutcome | null = null;
  let restoreOutcome: RestoreOutcome = { ok: true };
  return {
    status,
    calls,
    async hydrate() {
      calls.push('hydrate');
      return status.get();
    },
    async exportEncrypted(passphrase) {
      calls.push('exportEncrypted');
      if (exportOutcome !== null) return exportOutcome;
      if (passphrase.length < 8) return { ok: false, reason: 'passphrase_too_short' };
      return { ok: true, fileName: 'dawnling.dawnling-backup.json' };
    },
    async exportReadable() {
      calls.push('exportReadable');
      return exportOutcome ?? { ok: true, fileName: 'dawnling.dawnling-export.json' };
    },
    inspectBackup(content) {
      if (content.includes('"dawnling-backup"')) return 'encrypted_backup';
      if (content.includes('"dawnling-export"')) return 'readable_copy';
      return 'unknown';
    },
    async restore() {
      calls.push('restore');
      // R-IMP-2: the safety check is due at once after an import.
      if (restoreOutcome.ok) deps.stores.ui.reset({ ...EMPTY_UI_MEMORY, safetyCheckDueAfterImport: true });
      return restoreOutcome;
    },
    async eraseEverything() {
      calls.push('eraseEverything');
      const { stores, clock } = deps;
      await deps.remoteErase(stores.content.get().reportIds);
      const gate = stores.gate.get();
      const country = stores.settings.get().country;
      stores.pet.reset(null);
      stores.content.reset(EMPTY_USER_CONTENT);
      stores.memory.reset(EMPTY_MEMORY);
      stores.settings.reset(defaultSettings(country, clock.now()));
      stores.consents.reset(null);
      stores.deferredNote.reset(null);
      stores.config.reset(EMPTY_CONFIG_CACHE);
      stores.outbox.reset(EMPTY_OUTBOX);
      stores.diag.reset([]);
      stores.ui.reset(EMPTY_UI_MEMORY);
      stores.session.reset(newSessionInfo(clock.now()));
      // 7.2: `blocked`, `recheckPending`, `minorSignalAt` and `aiPermanentlyOff` survive "erase everything".
      const keep = gate !== null && (gate.ageGate === 'blocked' || gate.recheckPending || gate.aiPermanentlyOff || gate.minorSignalAt.length > 0);
      stores.gate.reset(keep && gate !== null ? { ...gate, ageGate: gate.ageGate === 'blocked' ? 'blocked' : 'passed' } : null);
      deps.journey.setEvents([]);
      await deps.chat.clearAll();
      await deps.appLock.reset();
    },
    async startFreshKeepingOldData() {
      calls.push('startFreshKeepingOldData');
      status.reset({ ...status.get(), hydration: 'ready', integrityDegraded: false });
    },
    acknowledge(what) {
      calls.push(`acknowledge:${what}`);
      status.reset({ ...status.get(), ...(what === 'storage_full' ? { storageFull: false } : { integrityDegraded: false }) });
    },
    setExportOutcome(outcome) {
      exportOutcome = outcome;
    },
    setRestoreOutcome(outcome) {
      restoreOutcome = outcome;
    },
  };
}

// ---------------------------------------------------------------------------------------------------
// SafetyKit
// ---------------------------------------------------------------------------------------------------

export interface FakeSafetyKit extends SafetyKit {
  /** Any text containing `phrase` (case-insensitive) hits these categories. */
  hitOn(phrase: string, ...categories: RiskCategory[]): void;
  /** Replaces the whole screen function. */
  setScreen(screen: (text: string) => ScreenResult): void;
  setRegistry(registry: Registry): void;
  /** Every text passed to `screen`, in order (to assert that an input was screened before it was saved). */
  readonly screened: string[];
  /** Marks a phrase as sensitive for memory suggestions. */
  sensitiveOn(phrase: string): void;
}

const FALLBACK_TEXT: Record<PlaceholderKind, string> = {
  emergency: 'your local emergency number',
  crisis_line: 'a crisis line',
  alcohol_helpline: 'a local alcohol service',
  urgent_advice: 'your doctor or local urgent care',
  violence: 'a helpline',
  youth: 'a crisis line',
  support_person: 'someone you trust',
};

function fakeTemplate(id: SafetyTemplateId): SafetyTemplate {
  const actions = SAFETY_CARD_ACTIONS[id]
    .filter((action) => action.startsWith('call:') && action !== 'call:support_person')
    .map((action) => action.slice('call:'.length) as ResourceKind);
  return {
    id,
    version: 1,
    locale: 'en',
    category: id === 'crisis.self_harm' ? 'self_harm' : 'withdrawal_info',
    title: `[${id}]`,
    body: [`[${id} line 1] ${PLACEHOLDER_TOKENS.emergency}`, `[${id} line 2]`],
    actions: [...new Set(actions)],
    clinicalSignOff: null,
  };
}

/** Stand-in result cards: the right ids, buttons and order, with the card id in place of the [DRAFT-CLIN] wording. */
function fakeResultCard(id: ResultCardContent['id'], oneLine: boolean): ResultCardContent {
  const withdrawal = id === 'withdrawal' || id === 'urgent_same_day';
  return {
    id,
    title: oneLine ? null : `[result:${id}]`,
    body: [`[result:${id} body]${withdrawal ? ` ${PLACEHOLDER_TOKENS.alcohol_helpline}` : ''}`],
    actions: RESULT_CARD_ACTIONS[id],
    lastLine: withdrawal ? '[result last line]' : null,
  };
}

const FAKE_BODY_CHECK: BodyCheckContent = {
  question: 'Quick body check. Any of these right now?',
  emergencySigns: BODY_CHECK_EMERGENCY_SIGNS.map((id) => ({ id, label: `[${id}]` })),
  milderSigns: BODY_CHECK_MILDER_SIGNS.map((id) => ({ id, label: `[${id}]` })),
  noneLabel: 'None of these',
  outcomes: { emergencyTemplateId: 'crisis.withdrawal_emergency', milder: '[milder signs response]', none: '[no signs response]' },
  clinicalSignOff: null,
};

/** ZZ is the unknown / international fallback: a country the registry does not hold is treated as ZZ. */
function fakeFindEntry(registry: Registry, kind: ResourceKind, where: Region): ResourceEntry | null {
  const entries = (Object.hasOwn(registry.regions, where.country) ? registry.regions[where.country] : (registry.regions.ZZ ?? [])).filter(
    (entry) => entry.kind === kind
  );
  return (
    entries.find((entry) => where.subRegion !== null && entry.subRegions !== null && entry.subRegions.includes(where.subRegion)) ??
    entries.find((entry) => entry.subRegions === null) ??
    null
  );
}

/**
 * `ResolveResource` (10.11) as `ResolvedResource` documents it, written independently of domain-safety so
 * that `resolveResourceContract` can hold both to the same answers: the NAME for every kind but emergency
 * (whose text is the number), the crisis line standing in for a missing youth entry, the region's link and
 * then ZZ's for [Find a helpline] / [Find a service], and the fallback words of the 10.11 table.
 */
export const fakeResolveResource: ResolveResource = (kind, context) => {
  if (kind === 'support_person') {
    const supporter = context.supporters.find((candidate) => candidate.phone !== null && candidate.phone.trim() !== '') ?? null;
    if (supporter !== null) return { kind, text: supporter.label, entry: null, supporter, call: supporter.phone, sms: supporter.phone, fallback: null };
    const fallback: PlaceholderFallback = context.surface === 'sos' ? { type: 'add_person' } : { type: 'hidden' };
    return { kind, text: FALLBACK_TEXT[kind], entry: null, supporter: null, call: null, sms: null, fallback };
  }
  const reachable = (entry: ResourceEntry | null): ResourceEntry | null => (entry !== null && (entry.call !== null || entry.sms !== null) ? entry : null);
  const entry =
    reachable(fakeFindEntry(context.registry, kind, context.region)) ??
    (kind === 'youth' ? reachable(fakeFindEntry(context.registry, 'crisis_line', context.region)) : null);
  if (entry !== null) {
    const text = kind === 'emergency' ? (entry.call ?? entry.name) : entry.name;
    return { kind, text, entry, supporter: null, call: entry.call, sms: entry.sms, fallback: null };
  }
  const international: Region = { country: 'ZZ', subRegion: null };
  const link = (linkKind: 'directory' | 'treatment_finder'): string | null =>
    fakeFindEntry(context.registry, linkKind, context.region)?.url ?? fakeFindEntry(context.registry, linkKind, international)?.url ?? null;
  const fallbacks: Record<Exclude<PlaceholderKind, 'support_person'>, PlaceholderFallback> = {
    emergency: { type: 'dial_local_emergency_text' },
    crisis_line: { type: 'find_helpline', url: link('directory') },
    youth: { type: 'find_helpline', url: link('directory') },
    alcohol_helpline: { type: 'find_service', url: link('treatment_finder') ?? link('directory') },
    urgent_advice: { type: 'hidden' },
    violence: { type: 'hidden' },
  };
  return { kind, text: FALLBACK_TEXT[kind], entry: null, supporter: null, call: null, sms: null, fallback: fallbacks[kind] };
};

/** The ids of the bundled shared/safety/plain-lines.json: the fake answers for these and for no other id. */
const PLAIN_LINE_IDS: ReadonlySet<string> = new Set((bundledPlainLines as readonly { id: string }[]).map((line) => line.id));

/**
 * A safety kit over the fictional test registry. `resolve` follows the 10.11 fallback table so both the
 * "has a number" and the "no such entry" paths can be drawn; `screen` hits nothing until a test says so.
 * Texts are stand-ins (`[crisis.self_harm]`, `[self_harm.first]`); the rules for what resolves are the real ones.
 */
export function createFakeSafetyKit(deps: { stores: FakeStores }): FakeSafetyKit {
  let registry: Registry = TEST_REGISTRY;
  const rules: { phrase: string; categories: RiskCategory[] }[] = [];
  const sensitive: string[] = [];
  const screened: string[] = [];
  const listeners = new Set<() => void>();
  let customScreen: ((text: string) => ScreenResult) | null = null;
  const notify = (): void => {
    for (const listener of [...listeners]) listener();
  };
  // The kit's answers depend on the region and nickname (settings), the supporters (content) and the pet's name.
  deps.stores.settings.subscribe(notify);
  deps.stores.content.subscribe(notify);
  deps.stores.pet.subscribe(notify);

  const region = (): Region => {
    const settings = deps.stores.settings.get();
    return { country: settings.country, subRegion: settings.subRegion };
  };
  const resolve: SafetyKit['resolve'] = (kind, options = {}) =>
    fakeResolveResource(kind, {
      registry,
      region: options.region ?? region(),
      supporters: deps.stores.content.get().supporters,
      surface: options.surface ?? 'card',
    });
  // "the app will fill it in or remove it" (9.3): a removed slot takes its stray comma and spaces with it.
  const tidy = (text: string): string =>
    text.replace(/\s+([,.!?])/g, '$1').replace(/,\s*([.!?])/g, '$1').replace(/\s{2,}/g, ' ').replace(/^[,\s]+/, '').trim();

  return {
    screened,
    screen(text) {
      screened.push(text);
      if (customScreen !== null) return customScreen(text);
      const lower = text.toLowerCase();
      const categories = [...new Set(rules.filter((rule) => lower.includes(rule.phrase)).flatMap((rule) => rule.categories))];
      return { categories, nonEnglish: false };
    },
    isSensitiveForMemory: (text) => sensitive.some((phrase) => text.toLowerCase().includes(phrase)),
    template: (id) => ((SAFETY_TEMPLATE_IDS as readonly string[]).includes(id) ? fakeTemplate(id as SafetyTemplateId) : null),
    resultCards: ({ outcome }) =>
      outcome.cards.map((id) => fakeResultCard(id, id === 'undisclosed_line' || (id === 'abstinence_only' && outcome.cards.some((other) => other === 'withdrawal' || other === 'urgent_same_day')))),
    bodyCheck: () => FAKE_BODY_CHECK,
    plainLine(lineId): PlainLine | null {
      // The contract: null for an id plain-lines.json does not hold. The text is a stand-in, the id set is the real one.
      if (!PLAIN_LINE_IDS.has(lineId)) return null;
      return { id: lineId, version: 1, category: 'generic', role: lineId.endsWith('.first') ? 'first' : 'follow_up', text: `[${lineId}]`, clinicalSignOff: null };
    },
    registry: () => registry,
    region,
    resolve,
    renderLine(wireText, slots: LineSlots = {}, options = {}) {
      let text = wireText;
      for (const kind of Object.keys(PLACEHOLDER_TOKENS) as PlaceholderKind[]) {
        text = text.split(PLACEHOLDER_TOKENS[kind]).join(resolve(kind, { region: options.region }).text);
      }
      const nickname = deps.stores.settings.get().nickname ?? '';
      const petName = deps.stores.pet.get()?.name ?? '';
      text = text.split(LINE_SLOT_TOKENS.nameSigned).join(nickname).split(LINE_SLOT_TOKENS.name).join(nickname);
      text = text.split(LINE_SLOT_TOKENS.pet).join(petName);
      text = text.split(LINE_SLOT_TOKENS.reason).join(slots.reason ? `"${slots.reason}"` : '');
      text = text.split(LINE_SLOT_TOKENS.n).join(slots.n === undefined || slots.n === null ? '' : String(slots.n));
      return tidy(text);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    hitOn(phrase, ...categories) {
      rules.push({ phrase: phrase.toLowerCase(), categories });
    },
    setScreen(screen) {
      customScreen = screen;
    },
    setRegistry(next) {
      registry = next;
      notify();
    },
    sensitiveOn(phrase) {
      sensitive.push(phrase.toLowerCase());
    },
  };
}

// ---------------------------------------------------------------------------------------------------
// PetRules
// ---------------------------------------------------------------------------------------------------

export interface FakePetRules extends PetRules {
  /** The mood `selectMood` returns from now on; null restores the default ('content', or 'calm_breathing' while the pacer runs). */
  setMood(mood: PetMood | null): void;
  /** The vignette `selectVignette` returns from now on (default null: no vignette). It is still withheld while paused or in a crisis. */
  setVignette(vignette: Vignette | null): void;
  readonly moodInputs: SelectMoodInput[];
}

/** A read-the-room cap (4.7): one of the five quiet flags, or today's mood is the lowest. */
function energyCapped(flags: SafetyFlags, todayMood: MoodReport | null): boolean {
  return (
    flags.softLandingUntil !== null || flags.gentleDayUntil !== null || flags.crisisActiveUntil !== null || flags.intoxicatedUntil !== null ||
    flags.paused || todayMood === 'stormy'
  );
}

/**
 * The static-pose table of `IsPoseStatic` (../rules.ts), written out independently of domain-pet:
 * `petRulesContract` holds this function and the real rule to the same table.
 */
export const fakeIsPoseStatic: IsPoseStatic = ({ mood, flags, todayMood }) => {
  switch (mood) {
    case 'proud':
      return flags.stopPraiseBlocked || energyCapped(flags, todayMood);
    case 'celebrating':
    case 'joyful':
      return energyCapped(flags, todayMood);
    case 'playful':
      return todayMood === 'stormy';
    case 'content':
    case 'sleepy':
      return flags.paused;
    case 'listening':
    case 'concerned_loving':
    case 'calm_breathing':
      return false;
  }
};

/** What `buildView` draws of `Pet.wearing`: known wearables, one per place, at most the stage's limit; the Dawn palette rides along. */
function drawnWearing(wearing: readonly string[], stage: keyof typeof WEARABLE_LIMIT): string[] {
  const worn: string[] = [];
  const places = new Set<string>();
  for (const id of wearing) {
    if (worn.length >= WEARABLE_LIMIT[stage]) break;
    // An own key of the table only: 'constructor' or 'toString' is not a wearable.
    const place = Object.hasOwn(WEARABLE_PLACE, id) ? (WEARABLE_PLACE as Record<string, string>)[id] : undefined;
    if (place === undefined || places.has(place)) continue;
    places.add(place);
    worn.push(id);
  }
  return wearing.includes(PALETTE_DAWN_ID) ? [...worn, PALETTE_DAWN_ID] : worn;
}

/**
 * A stand-in for domain-pet: a fixed mood, the real static-pose table, the real label format for a pet that
 * wears nothing, and a Haven view that copies its inputs.
 *
 * THE LABEL OF A DRESSED PET DIFFERS FROM THE REAL ONE: domain-pet ends it ", wearing a plain scarf" with
 * words from its own content (./content/labels.json, general lint set), and this fake has no such words and
 * does not copy them. What the two agree on is `PetView.wearing` (the ids actually drawn) and the label up to
 * the mood word (`petRulesContract`). A feature test asserts those, never the whole label of a dressed pet.
 */
export function createFakePetRules(): FakePetRules {
  let forced: PetMood | null = null;
  let vignette: Vignette | null = null;
  const moodInputs: SelectMoodInput[] = [];
  return {
    moodInputs,
    selectVignette: ({ flags, nappingUntilTapped }) => (flags.paused || flags.crisisActiveUntil !== null || nappingUntilTapped ? null : vignette),
    setVignette(next) {
      vignette = next;
    },
    selectMood(input) {
      moodInputs.push(input);
      if (forced !== null) return forced;
      return input.pacerRunning ? 'calm_breathing' : 'content';
    },
    isPoseStatic: fakeIsPoseStatic,
    buildView: ({ pet, stage, marks, mood, theme, reducedMotion }) => ({
      species: pet.species,
      stage,
      mood,
      marks,
      seed: pet.seed,
      wearing: drawnWearing(pet.wearing, stage),
      theme,
      reducedMotion,
      a11yLabel: `${pet.name} the ${SPECIES[pet.species].name}, stage ${stage} of 5 (${STAGE_NAMES[stage]}), looking ${PET_MOOD_WORDS[mood]}`,
    }),
    buildHavenView: ({ pet, journey, daysAway, wayBackLanterns, newDot, vignette: shown, theme, reducedMotion }) => {
      const n = journey.showUpDays % LANTERNS.yearDays;
      return {
        species: pet.species,
        timeBucket: 'evening',
        season: 'spring',
        structures: journey.trailStructures,
        lanterns: {
          moonLamps: Math.floor(n / LANTERNS.daysPerMoonLamp),
          weekLamps: Math.floor((n % LANTERNS.daysPerMoonLamp) / LANTERNS.perWeekLamp),
          lanterns: n % LANTERNS.perWeekLamp,
        },
        display: pet.display,
        wildflowers: daysAway !== null && daysAway >= 30,
        wayBackLanterns,
        newDot,
        vignette: shown,
        bondLevel: journey.bondLevel,
        seed: pet.seed,
        theme,
        reducedMotion,
      };
    },
    setMood(mood) {
      forced = mood;
    },
  };
}

// ---------------------------------------------------------------------------------------------------
// JourneyRules (the part injected into Ports)
// ---------------------------------------------------------------------------------------------------

const BREAK_AF_CUT_BACK: readonly OfferId[] = ['start_break', 'go_alcohol_free', 'set_cut_back'];
const CUT_BACK_OFFERS: readonly OfferId[] = ['set_cut_back', 'adjust_plan', 'step_plan_down'];

/**
 * R-OFFER-1 as `FilterOffers` documents it, in its simplest faithful form, and the mechanical fold of
 * R-KEEP-5. A stand-in for domain-journey: good enough for a screen test to see the right buttons.
 */
export function createFakeJourneyRules(): Pick<JourneyRules, 'filterOffers' | 'keepsakes'> {
  return {
    filterOffers(offers, risk) {
      const out: OfferId[] = [];
      const push = (offer: OfferId): void => {
        if (!out.includes(offer)) out.push(offer);
      };
      for (const offer of offers) {
        if (risk.withdrawalRisk && (BREAK_AF_CUT_BACK.includes(offer) || CUT_BACK_OFFERS.includes(offer))) push('talk_to_doctor_or_service');
        else if ((risk.abstinenceAdvised || risk.noDrinkingTargets) && CUT_BACK_OFFERS.includes(offer)) {
          push('go_alcohol_free');
          push('talk_to_doctor_or_pharmacist');
        } else push(offer);
      }
      return out;
    },
    keepsakes(events) {
      const byId = new Map<string, KeepsakeState>();
      for (const event of events) {
        if (event.type === 'keepsake_added') byId.set(event.keepsake.id, { keepsake: event.keepsake, hidden: false, addedSeq: event.seq });
        else if (event.type === 'keepsake_updated') {
          const known = byId.get(event.keepsakeId);
          if (known) byId.set(event.keepsakeId, { ...known, keepsake: { ...known.keepsake, tally: Math.max(known.keepsake.tally, event.tally) } });
        } else if (event.type === 'keepsake_hidden') {
          const known = byId.get(event.keepsakeId);
          if (known) byId.set(event.keepsakeId, { ...known, hidden: event.hidden });
        }
      }
      return [...byId.values()].sort((a, b) => a.addedSeq - b.addedSeq);
    },
  };
}
