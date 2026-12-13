// Contract suites for the remaining platform ports of spec 12.4: NotificationsScheduler, Files, Dialer,
// Locale, Haptics, Attest, Widget and AgeSignal. Call each from a test file with a factory for the
// implementation under test. The fakes run them in fakes.contract.test.ts; the real adapters run them in
// mobile/src/platform and mobile/src/platform-native (a `.web.ts` adapter is imported by its file name:
// `import { createDialer } from './dialer.web'`, because the `ui` Jest project resolves native files).
//
// Where a port ends at the operating system (a share sheet, the dialer), the factory also returns the
// small driver the suite needs: what the user will do next, or which link was handed over. A real adapter's
// test builds that driver from its mocks of the Expo module.
import { HAPTIC_EVENTS } from '../platform';
import type { AgeSignal, Attest, Dialer, Files, Haptics, Locale, NotificationsScheduler, PlannedNotification, TextFile, Widget, WidgetData } from '../platform';
import { asIsoInstant } from '../../schemas/primitives';
import type { IsoInstant } from '../../types';

const note = (id: string, fireAt: string): PlannedNotification => ({
  id,
  fireAt: asIsoInstant(fireAt),
  category: 'daily_note',
  title: 'Pebb',
  body: 'A note for you.',
  lineId: 'note.1',
});

export interface NotificationsSchedulerContractOptions {
  /** A fresh scheduler with nothing scheduled. For `supported: true` permission is already granted. */
  create: () => NotificationsScheduler | Promise<NotificationsScheduler>;
  /** What `isSupported()` must answer: false on web. */
  supported: boolean;
}
export function notificationsSchedulerContract(name: string, options: NotificationsSchedulerContractOptions): void {
  describe(`NotificationsScheduler contract (12.6): ${name}`, () => {
    it('says whether scheduling is supported', async () => {
      const scheduler = await options.create();
      expect(scheduler.isSupported()).toBe(options.supported);
      expect(['unasked', 'granted', 'denied']).toContain(await scheduler.getPermission());
    });

    if (options.supported) {
      it('replaceAll schedules exactly the plan', async () => {
        const scheduler = await options.create();
        await scheduler.replaceAll([note('daily_note:2027-03-07', '2027-03-07T18:00:00.000Z'), note('daily_note:2027-03-08', '2027-03-08T18:00:00.000Z')]);
        expect([...(await scheduler.scheduledIds())].sort()).toEqual(['daily_note:2027-03-07', 'daily_note:2027-03-08']);
      });

      it('a new plan replaces the previous one entirely', async () => {
        const scheduler = await options.create();
        await scheduler.replaceAll([note('daily_note:2027-03-07', '2027-03-07T18:00:00.000Z'), note('daily_note:2027-03-08', '2027-03-08T18:00:00.000Z')]);
        await scheduler.replaceAll([note('daily_note:2027-03-08', '2027-03-08T18:00:00.000Z'), note('wake_me:2027-04-01', '2027-04-01T09:00:00.000Z')]);
        expect([...(await scheduler.scheduledIds())].sort()).toEqual(['daily_note:2027-03-08', 'wake_me:2027-04-01']);
      });

      it('an empty plan cancels everything (the paused state, R-NOT-4)', async () => {
        const scheduler = await options.create();
        await scheduler.replaceAll([note('daily_note:2027-03-07', '2027-03-07T18:00:00.000Z')]);
        await scheduler.replaceAll([]);
        expect(await scheduler.scheduledIds()).toEqual([]);
      });
    } else {
      it('never schedules: replaceAll rejects, nothing is scheduled and permission stays unasked', async () => {
        const scheduler = await options.create();
        await expect(scheduler.replaceAll([note('daily_note:2027-03-07', '2027-03-07T18:00:00.000Z')])).rejects.toBeDefined();
        await expect(scheduler.replaceAll([])).rejects.toBeDefined();
        expect(await scheduler.scheduledIds()).toEqual([]);
        expect(await scheduler.getPermission()).toBe('unasked');
      });
    }
  });
}

export interface FilesContractOptions {
  create: () =>
    | { files: Files; userWillCancelSave: () => void; userWillPick: (file: { name: string; content: string } | null) => void; lastSaved: () => TextFile | null }
    | Promise<{ files: Files; userWillCancelSave: () => void; userWillPick: (file: { name: string; content: string } | null) => void; lastSaved: () => TextFile | null }>;
}
export function filesContract(name: string, options: FilesContractOptions): void {
  const backup: TextFile = { name: 'dawnling-2027-03-06.dawnling-backup.json', mimeType: 'application/json', content: '{"format":"dawnling-backup","text":"café — 🌅"}' };
  describe(`Files contract: ${name}`, () => {
    it('hands a text file to the user unchanged', async () => {
      const { files, lastSaved } = await options.create();
      expect(await files.saveText(backup)).toBe('saved');
      expect(lastSaved()).toEqual(backup);
    });

    it('reports a cancelled save and saves nothing', async () => {
      const { files, userWillCancelSave, lastSaved } = await options.create();
      userWillCancelSave();
      expect(await files.saveText(backup)).toBe('cancelled');
      expect(lastSaved()).toBeNull();
    });

    it('returns the picked file\'s name and exact content, and null when the user cancels', async () => {
      const { files, userWillPick } = await options.create();
      userWillPick({ name: backup.name, content: backup.content });
      expect(await files.pickText({ mimeTypes: ['application/json'], maxBytes: 5_000_000 })).toEqual({ name: backup.name, content: backup.content });
      userWillPick(null);
      expect(await files.pickText({ mimeTypes: ['application/json'], maxBytes: 5_000_000 })).toBeNull();
    });

    it('rejects a file larger than maxBytes instead of reading it', async () => {
      const { files, userWillPick } = await options.create();
      userWillPick({ name: 'big.json', content: 'x'.repeat(2048) });
      await expect(files.pickText({ mimeTypes: ['application/json'], maxBytes: 1024 })).rejects.toBeDefined();
    });
  });
}

export interface DialerContractOptions {
  /** `links()`: every link handed to the system so far, in order. `refuse()`: the system cannot open links from now on. */
  create: () => { dialer: Dialer; links: () => string[]; refuse: () => void } | Promise<{ dialer: Dialer; links: () => string[]; refuse: () => void }>;
}
export function dialerContract(name: string, options: DialerContractOptions): void {
  const digits = (link: string): string => decodeURIComponent(link).replace(/[^0-9]/g, '');
  describe(`Dialer contract: ${name}`, () => {
    it('call opens a tel: link for the number', async () => {
      const { dialer, links } = await options.create();
      expect(await dialer.call('0300 123 1110')).toBe(true);
      const [link] = links();
      expect(link.startsWith('tel:')).toBe(true);
      expect(digits(link)).toBe('03001231110');
    });

    it('text opens an sms: link, with the editable draft when one is given', async () => {
      const { dialer, links } = await options.create();
      expect(await dialer.text('555-0142')).toBe(true);
      expect(await dialer.text('555-0142', 'Hey — having a rough moment. Got a few minutes to talk?')).toBe(true);
      const [plain, withDraft] = links();
      expect(plain.startsWith('sms:')).toBe(true);
      expect(digits(plain.split(/[?&]/)[0])).toBe('5550142');
      expect(withDraft.startsWith('sms:')).toBe(true);
      expect(decodeURIComponent(withDraft)).toContain('Hey — having a rough moment. Got a few minutes to talk?');
    });

    it('openUrl passes the URL on unchanged', async () => {
      const { dialer, links } = await options.create();
      expect(await dialer.openUrl('https://example.org/find?x=1')).toBe(true);
      expect(links()).toEqual(['https://example.org/find?x=1']);
    });

    it('resolves false, and never rejects, when the link cannot be opened', async () => {
      const { dialer, refuse } = await options.create();
      refuse();
      expect(await dialer.call('999')).toBe(false);
      expect(await dialer.text('999', 'hi')).toBe(false);
      expect(await dialer.openUrl('https://example.org')).toBe(false);
    });
  });
}

export interface LocaleContractOptions {
  create: () => Locale | Promise<Locale>;
  /**
   * The offset the implementation must report at an instant, in minutes to ADD to UTC. A real adapter passes
   * `(at) => -new Date(at).getTimezoneOffset()`; the fake passes its configured offset.
   */
  expectedOffset: (at: IsoInstant) => number;
}
export function localeContract(name: string, options: LocaleContractOptions): void {
  const instants = ['2027-01-15T12:00:00.000Z', '2027-03-06T20:00:00.000Z', '2027-07-15T12:00:00.000Z'].map(asIsoInstant);
  describe(`Locale contract: ${name}`, () => {
    it('names a zone and gives the offset as minutes to add to UTC', async () => {
      const locale = await options.create();
      expect(locale.zone().length).toBeGreaterThan(0);
      for (const at of instants) {
        const offset = locale.offsetMinutes(at);
        expect(Number.isInteger(offset)).toBe(true);
        expect(Math.abs(offset)).toBeLessThanOrEqual(840);
        expect(offset).toBe(options.expectedOffset(at));
      }
    });

    it('gives the region as an upper-case ISO 3166-1 code or null, and a boolean clock format', async () => {
      const locale = await options.create();
      const region = locale.regionCode();
      if (region !== null) expect(region).toMatch(/^[A-Z]{2}$/);
      expect(typeof locale.uses24HourClock()).toBe('boolean');
    });
  });
}

export function hapticsContract(name: string, options: { create: () => Haptics | Promise<Haptics> }): void {
  describe(`Haptics contract: ${name}`, () => {
    it('plays every event without throwing and returns nothing', async () => {
      const haptics = await options.create();
      for (const event of HAPTIC_EVENTS) expect(haptics.play(event)).toBeUndefined();
    });
  });
}

export interface AttestContractOptions {
  create: () => Attest | Promise<Attest>;
  /** What `isAvailable()` must answer: false on web. */
  available: boolean;
}
export function attestContract(name: string, options: AttestContractOptions): void {
  describe(`Attest contract: ${name}`, () => {
    it(options.available ? 'returns an opaque attestation of the nonce' : 'is unavailable and attests to nothing', async () => {
      const attest = await options.create();
      expect(await attest.isAvailable()).toBe(options.available);
      const attestation = await attest.attest('bm9uY2U');
      if (options.available) {
        expect(typeof attestation).toBe('string');
        expect((attestation ?? '').length).toBeGreaterThan(0);
      } else expect(attestation).toBeNull();
    });
  });
}

export interface WidgetContractOptions {
  /** `shared()`: what the widget extension can read now, or undefined when the implementation cannot tell (a no-op adapter). */
  create: () => { widget: Widget; shared?: () => WidgetData | null } | Promise<{ widget: Widget; shared?: () => WidgetData | null }>;
}
export function widgetContract(name: string, options: WidgetContractOptions): void {
  const data: WidgetData = { species: 'cairnlet', stage: 2, seed: 123456789, dawnPalette: false, heroNumber: null };
  describe(`Widget contract (12.10): ${name}`, () => {
    it('accepts an update and a clear, in any order, without rejecting', async () => {
      const { widget, shared } = await options.create();
      await widget.clear();
      await widget.update(data);
      if (shared) expect(shared()).toEqual(data);
      await widget.update({ ...data, stage: 3, heroNumber: 12 });
      if (shared) expect(shared()).toEqual({ ...data, stage: 3, heroNumber: 12 });
      await widget.clear();
      if (shared) expect(shared()).toBeNull();
    });

    it('shares nothing about drinking days: the data has exactly the five fields of WidgetData', () => {
      expect(Object.keys(data).sort()).toEqual(['dawnPalette', 'heroNumber', 'seed', 'species', 'stage']);
    });
  });
}

export interface AgeSignalContractOptions {
  create: () => AgeSignal | Promise<AgeSignal>;
  /**
   * true for the web adapter: it must always answer 'not_required' (R-AGE-1). The one exception is an E2E
   * BUILD, where that adapter answers the value a test stored under `E2E_OVERRIDE_KEYS.ageSignal`; Jest runs
   * with `IS_E2E` false, so this suite never sees it (native-track tests that path itself).
   */
  web?: boolean;
}
export function ageSignalContract(name: string, options: AgeSignalContractOptions): void {
  describe(`AgeSignal contract (R-AGE-1): ${name}`, () => {
    it(options.web ? "always answers 'not_required' on web" : 'answers one of the four values and never rejects', async () => {
      const signal = await options.create();
      const first = await signal.read();
      const second = await signal.read();
      expect(['adult', 'under_18', 'unknown', 'not_required']).toContain(first);
      expect(['adult', 'under_18', 'unknown', 'not_required']).toContain(second);
      if (options.web) {
        expect(first).toBe('not_required');
        expect(second).toBe('not_required');
      }
    });
  });
}
