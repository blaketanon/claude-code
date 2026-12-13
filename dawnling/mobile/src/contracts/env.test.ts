// The two public build variables and the end-to-end overrides (spec 12.3, 12.9). Each case loads ./env.ts
// afresh, because the build variables are read once, when the module is loaded.
type Env = typeof import('./env');

function loadEnv(vars: { url?: string; e2e?: string }, storage?: Record<string, string>): Env {
  const saved = { url: process.env.EXPO_PUBLIC_COMPANION_API_URL, e2e: process.env.EXPO_PUBLIC_E2E };
  const globals = globalThis as { localStorage?: unknown };
  const savedStorage = globals.localStorage;
  const set = (name: 'EXPO_PUBLIC_COMPANION_API_URL' | 'EXPO_PUBLIC_E2E', value: string | undefined): void => {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  };
  set('EXPO_PUBLIC_COMPANION_API_URL', vars.url);
  set('EXPO_PUBLIC_E2E', vars.e2e);
  if (storage) globals.localStorage = { getItem: (key: string) => storage[key] ?? null };
  else delete globals.localStorage;
  let loaded: Env | undefined;
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    loaded = require('./env') as Env;
  });
  const env = loaded as Env;
  // The functions read storage when called, so capture what the test needs before restoring.
  const snapshot = { ...env, companionApiUrl: (() => { const value = env.companionApiUrl(); return () => value; })() };
  const required = env.e2eAgeSignalRequired({ country: 'US', subRegion: 'US-UT' });
  const override = env.readE2eOverride(env.E2E_OVERRIDE_KEYS.ageSignal);
  set('EXPO_PUBLIC_COMPANION_API_URL', saved.url);
  set('EXPO_PUBLIC_E2E', saved.e2e);
  if (savedStorage === undefined) delete globals.localStorage;
  else globals.localStorage = savedStorage;
  return { ...snapshot, e2eAgeSignalRequired: () => required, readE2eOverride: () => override };
}

describe('build variables', () => {
  it('no URL means no backend: the companion is scripted only', () => {
    const env = loadEnv({});
    expect(env.COMPANION_API_URL).toBeNull();
    expect(env.companionApiUrl()).toBeNull();
    expect(env.IS_E2E).toBe(false);
    expect(loadEnv({ url: '   ' }).companionApiUrl()).toBeNull();
  });

  it('the URL is trimmed and loses its trailing slashes', () => {
    expect(loadEnv({ url: ' https://api.example.org/// ' }).companionApiUrl()).toBe('https://api.example.org');
  });

  it('an end-to-end override is honoured only in an E2E build', () => {
    const storage = { 'e2e/companion-api-url': 'http://127.0.0.1:8787/', 'e2e/age-signal': 'under_18' };
    const production = loadEnv({ url: 'https://api.example.org' }, storage);
    expect(production.companionApiUrl()).toBe('https://api.example.org');
    expect(production.readE2eOverride('e2e/age-signal')).toBeNull();
    expect(production.e2eAgeSignalRequired({ country: 'US', subRegion: 'US-UT' })).toBe(false);

    const e2e = loadEnv({ e2e: '1' }, storage);
    expect(e2e.IS_E2E).toBe(true);
    expect(e2e.COMPANION_API_URL).toBeNull();
    expect(e2e.companionApiUrl()).toBe('http://127.0.0.1:8787');
    expect(e2e.readE2eOverride('e2e/age-signal')).toBe('under_18');
    expect(e2e.e2eAgeSignalRequired({ country: 'US', subRegion: 'US-UT' })).toBe(true);
    // With no override stored, an E2E build is scripted only, like any build without a URL.
    expect(loadEnv({ e2e: '1' }, {}).companionApiUrl()).toBeNull();
    expect(loadEnv({ e2e: '1' }).companionApiUrl()).toBeNull();
  });

  it('the override keys are outside dl/, so "erase everything" leaves them alone', () => {
    const env = loadEnv({});
    for (const key of Object.values(env.E2E_OVERRIDE_KEYS)) expect(key.startsWith('dl/')).toBe(false);
    expect(env.E2E_AGE_SIGNAL_REGION).toEqual({ country: 'US', subRegion: 'US-UT' });
  });
});
