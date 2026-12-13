// Production-startup refusals (spec 12.7 "Environment", 9.9 "Production bypass", decision D21) and the
// parsing of every variable.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { ENV_VAR_NAMES, EnvError, loadEnv, loadEnvOrExit } from '../../src/env.ts';
import { API_PATHS } from '../../src/generated/protocol/common.ts';
import { installId, jsonInit, makeApp, OTHER_KEY, productionSource, TEST_INSTALL_KEY, TEST_TOKEN_KEY, TEST_TURN_KEY, testSource } from './helpers.ts';

function problemsOf(source: Record<string, string | undefined>): string[] {
  try {
    loadEnv(source);
  } catch (error) {
    if (error instanceof EnvError) return [...error.problems];
    throw error;
  }
  return [];
}

describe('production-startup refusals (12.7)', () => {
  it('starts with a safe production environment: AI off, nothing cleared, no dev switch', () => {
    const env = loadEnv(productionSource());
    expect(env.nodeEnv).toBe('production');
    expect(env.aiEnabled).toBe(false);
    expect(env.clearedJurisdictions).toEqual([]);
    expect(env.anthropicRetention).toBeNull();
    expect(env.devAllowUnattested).toBe(false);
    expect(env.mockClaude).toBe(false);
    expect(env.ephemeralKeys).toEqual([]);
    expect(env.allowedOrigins).toEqual([]);
    expect(env.trustedProxyHops).toBe(1);
    expect(env.warnings).toEqual([]);
  });

  it('refuses a production start that does not say how many proxies are in front (9.9 per-IP limits, decision D9)', () => {
    for (const unset of [undefined, '', '   ']) {
      const problems = problemsOf(productionSource({ TRUSTED_PROXY_HOPS: unset }));
      expect(problems).toHaveLength(1);
      expect(problems[0]).toContain('TRUSTED_PROXY_HOPS is required when NODE_ENV=production');
    }
    // An explicit 0 is a statement, not an omission: a directly exposed server. It starts, with a warning.
    const direct = loadEnv(productionSource({ TRUSTED_PROXY_HOPS: '0' }));
    expect(direct.trustedProxyHops).toBe(0);
    expect(direct.warnings).toEqual(['TRUSTED_PROXY_HOPS=0: per-IP limits use the socket address, which is right only when no proxy is in front of the server']);
    expect(loadEnv(productionSource({ TRUSTED_PROXY_HOPS: '2' })).trustedProxyHops).toBe(2);
    // Outside production the default of 0 stays: a developer's machine has no proxy.
    expect(loadEnv(testSource()).trustedProxyHops).toBe(0);
    expect(loadEnv(testSource()).warnings).toEqual([]);
    expect(problemsOf(productionSource({ TRUSTED_PROXY_HOPS: '9' }))).toEqual(['TRUSTED_PROXY_HOPS must be a whole number (0-8)']);
  });

  it('with the answer given, clients behind the host proxy are limited one by one; with a wrong 0 they would share one bucket', async () => {
    const behindProxy = (hops: string) => {
      const t = makeApp({ env: { TRUSTED_PROXY_HOPS: hops } });
      // Fourteen different clients, every request arriving from the proxy's own socket address.
      return Promise.all(
        Array.from({ length: 14 }, (_, client) =>
          t.request(API_PATHS.challenge, { headers: { 'x-forwarded-for': `198.51.100.${client + 1}` } }, '10.0.0.5').then(async (challenge) => {
            const { challengeId } = (await challenge.json()) as { challengeId: string };
            const session = await t.request(
              API_PATHS.session,
              { ...jsonInit('POST', { installId: installId(client), platform: 'web', challengeId, attestation: null }), headers: { 'content-type': 'application/json', 'x-forwarded-for': `198.51.100.${client + 1}` } },
              '10.0.0.5'
            );
            return session.status;
          })
        )
      );
    };
    expect(await behindProxy('1')).toEqual(Array(14).fill(200));
    // What the silent default did: ten sessions an hour for everybody together.
    const shared = await behindProxy('0');
    expect(shared.filter((status) => status === 200)).toHaveLength(10);
    expect(shared.filter((status) => status === 429)).toHaveLength(4);
  });

  it('refuses DEV_ALLOW_UNATTESTED in production (9.9 "Production bypass")', () => {
    expect(problemsOf(productionSource({ DEV_ALLOW_UNATTESTED: '1' }))).toEqual([
      'DEV_ALLOW_UNATTESTED must not be set when NODE_ENV=production',
    ]);
  });

  it('refuses MOCK_CLAUDE in production', () => {
    expect(problemsOf(productionSource({ MOCK_CLAUDE: '1' }))).toEqual(['MOCK_CLAUDE must not be set when NODE_ENV=production']);
  });

  it.each(['TOKEN_SIGNING_KEY', 'TURN_SIGNING_KEY', 'INSTALL_HMAC_KEY'])('refuses a missing %s in production', (name) => {
    const problems = problemsOf(productionSource({ [name]: '' }));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(`${name} is required when NODE_ENV=production`);
    expect(problemsOf(productionSource({ [name]: undefined }))).toHaveLength(1);
  });

  it.each(['TOKEN_SIGNING_KEY', 'TURN_SIGNING_KEY', 'INSTALL_HMAC_KEY'])('refuses a short %s (fewer than 32 bytes)', (name) => {
    // 31 bytes, base64url.
    const short = Buffer.alloc(31, 7).toString('base64url');
    const problems = problemsOf(productionSource({ [name]: short }));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(`${name} is too short`);
    // A short key is a mistake in every environment, not only in production.
    expect(problemsOf(testSource({ [name]: short }))[0]).toContain(`${name} is too short`);
  });

  it('refuses a signing key that is not base64url text, and a placeholder', () => {
    expect(problemsOf(productionSource({ TOKEN_SIGNING_KEY: 'not a key! '.repeat(5) }))[0]).toContain('TOKEN_SIGNING_KEY must be base64url');
    expect(problemsOf(productionSource({ TURN_SIGNING_KEY: 'A'.repeat(43) }))[0]).toContain('TURN_SIGNING_KEY looks like a placeholder');
  });

  it('refuses two signing keys with the same value in production', () => {
    expect(problemsOf(productionSource({ TURN_SIGNING_KEY: TEST_TOKEN_KEY }))).toEqual([
      'TOKEN_SIGNING_KEY and TURN_SIGNING_KEY must be different keys',
    ]);
  });

  it('refuses AI_ENABLED while the retention mode is missing (gate G5)', () => {
    expect(problemsOf(productionSource({ AI_ENABLED: '1' }))).toEqual(['AI_ENABLED needs ANTHROPIC_RETENTION_MODE (gate G5)']);
  });

  it('D21: refuses scheduled_expiry without ANTHROPIC_EXPIRY_ACCEPTED=1, with AI on or off', () => {
    const base = { ANTHROPIC_RETENTION_MODE: 'scheduled_expiry', ANTHROPIC_RETENTION_DAYS: '30' };
    const expected = 'ANTHROPIC_RETENTION_MODE=scheduled_expiry needs ANTHROPIC_EXPIRY_ACCEPTED=1 (decision D21)';
    expect(problemsOf(productionSource({ ...base, AI_ENABLED: '1' }))).toEqual([expected]);
    expect(problemsOf(productionSource(base))).toEqual([expected]);
  });

  it('D21: accepts scheduled_expiry once it is accepted, and serves its days', () => {
    const env = loadEnv(
      productionSource({ AI_ENABLED: '1', ANTHROPIC_RETENTION_MODE: 'scheduled_expiry', ANTHROPIC_RETENTION_DAYS: '30', ANTHROPIC_EXPIRY_ACCEPTED: '1' })
    );
    expect(env.aiEnabled).toBe(true);
    expect(env.anthropicRetention).toEqual({ mode: 'scheduled_expiry', days: 30 });
  });

  it('accepts AI_ENABLED under zero data retention', () => {
    const env = loadEnv(productionSource({ AI_ENABLED: '1', ANTHROPIC_RETENTION_MODE: 'zdr', CLEARED_JURISDICTIONS: 'US-TX, GB' }));
    expect(env.aiEnabled).toBe(true);
    expect(env.anthropicRetention).toEqual({ mode: 'zdr', days: null });
    expect(env.clearedJurisdictions).toEqual(['US-TX', 'GB']);
  });

  it('refuses provider_delete in production: no provider deletion mechanism is documented and tested', () => {
    const problems = problemsOf(productionSource({ ANTHROPIC_RETENTION_MODE: 'provider_delete', ANTHROPIC_RETENTION_DAYS: '30' }));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('provider_delete cannot be used when NODE_ENV=production');
  });

  it('refuses a daily chat allowance below the public floor of 10 (9.9, 13.5)', () => {
    expect(problemsOf(productionSource({ DAILY_CHAT_TURNS: '9' }))[0]).toContain('DAILY_CHAT_TURNS must be at least 10');
    expect(loadEnv(productionSource({ DAILY_CHAT_TURNS: '10' })).limits.dailyTurns.chat).toBe(10);
  });

  it('reports every problem at once and never repeats a value', () => {
    const secretish = 'c2VjcmV0LXNlY3JldC1zZWNyZXQ';
    const problems = problemsOf(productionSource({ DEV_ALLOW_UNATTESTED: '1', MOCK_CLAUDE: '1', AI_ENABLED: '1', TOKEN_SIGNING_KEY: secretish }));
    expect(problems).toHaveLength(4);
    expect(problems.join('\n')).not.toContain(secretish);
    expect(problems.join('\n')).not.toContain(TEST_TURN_KEY);
  });

  it('treats a missing NODE_ENV as production', () => {
    expect(
      problemsOf({ DEV_ALLOW_UNATTESTED: '1', TOKEN_SIGNING_KEY: TEST_TOKEN_KEY, TURN_SIGNING_KEY: TEST_TURN_KEY, INSTALL_HMAC_KEY: TEST_INSTALL_KEY, TRUSTED_PROXY_HOPS: '1' })
    ).toEqual(['DEV_ALLOW_UNATTESTED must not be set when NODE_ENV=production']);
    // Nothing at all: the three keys and the proxy count.
    expect(problemsOf({})).toHaveLength(4);
  });

  it('loadEnvOrExit reports the problems and exits with status 1 before anything is returned', () => {
    const reported: string[] = [];
    class Exit extends Error {
      readonly code: number;
      constructor(code: number) {
        super('exit');
        this.code = code;
      }
    }
    const run = () =>
      loadEnvOrExit(productionSource({ DEV_ALLOW_UNATTESTED: '1' }), {
        report: (message) => reported.push(message),
        exit: (code) => {
          throw new Exit(code);
        },
      });
    expect(run).toThrowError(Exit);
    try {
      run();
    } catch (error) {
      expect(error instanceof Exit && error.code).toBe(1);
    }
    expect(reported[0]).toContain('DEV_ALLOW_UNATTESTED must not be set when NODE_ENV=production');
  });

  it('loadEnvOrExit returns the environment and reports warnings when it is safe', () => {
    const reported: string[] = [];
    const env = loadEnvOrExit(productionSource({ TRUSTED_PROXY_HOPS: '0' }), {
      report: (message) => reported.push(message),
      exit: () => {
        throw new Error('must not exit');
      },
    });
    expect(env.nodeEnv).toBe('production');
    expect(reported).toHaveLength(1);
    expect(reported[0]).toContain('warning: TRUSTED_PROXY_HOPS=0');
  });

  it('loadEnvOrExit exits when the proxy count is missing', () => {
    const reported: string[] = [];
    expect(() =>
      loadEnvOrExit(productionSource({ TRUSTED_PROXY_HOPS: undefined }), {
        report: (message) => reported.push(message),
        exit: (code) => {
          throw new Error(`exit ${code}`);
        },
      })
    ).toThrowError('exit 1');
    expect(reported.join('\n')).toContain('TRUSTED_PROXY_HOPS is required when NODE_ENV=production');
  });
});

describe('development and test leniency', () => {
  it('generates keys for the process when none are set, and says so', () => {
    const env = loadEnv({ NODE_ENV: 'development' });
    expect(env.ephemeralKeys).toEqual(['TOKEN_SIGNING_KEY', 'TURN_SIGNING_KEY', 'INSTALL_HMAC_KEY']);
    expect(env.tokenSigningKey).toHaveLength(32);
    expect(Buffer.from(env.tokenSigningKey).equals(Buffer.from(env.turnSigningKey))).toBe(false);
    expect(env.warnings.join(' ')).toContain('generated for this process only');
  });

  it('allows the dev switches outside production', () => {
    const env = loadEnv(testSource({ MOCK_CLAUDE: '1' }));
    expect(env.devAllowUnattested).toBe(true);
    expect(env.mockClaude).toBe(true);
  });

  it('keeps AI off when AI_ENABLED has no retention mode, or the mode is unaccepted scheduled_expiry', () => {
    expect(loadEnv(testSource({ AI_ENABLED: '1' })).aiEnabled).toBe(false);
    const env = loadEnv(testSource({ AI_ENABLED: '1', ANTHROPIC_RETENTION_MODE: 'scheduled_expiry', ANTHROPIC_RETENTION_DAYS: '30' }));
    expect(env.aiEnabled).toBe(false);
    expect(env.anthropicRetention).toBeNull();
  });
});

describe('parsing (every variable of 12.7)', () => {
  it('uses the spec defaults for limits, deadlines and models', () => {
    const env = loadEnv(testSource());
    expect(env.limits).toEqual({
      ratePerMinute: 6,
      crisisRatePerMinute: 12,
      dailyTurns: { chat: 30, arrival_note: 2, weekly_postcard: 1 },
      installDailyUsdCap: 0.75,
      crisisDailyRequestCap: 200,
      crisisDailyUsdCap: 3,
      globalDailyUsdCap: 50,
      globalCrisisReserveUsd: 25,
      ip: { challengePerHour: 20, sessionPerHour: 10, sessionPerDay: 30, reportPerDay: 5, metricsPerDay: 10 },
    });
    expect(env.deadlines).toEqual({ classifierMs: 3000, replyMs: 7000, auditMs: 2500, requestMs: 10_000 });
    expect(env.replyModel).toBe('claude-opus-5-5');
    expect(env.classifierModel).toBe('claude-haiku-5-5');
    expect(env.auditModel).toBe('claude-haiku-5-5');
    expect(env.port).toBe(8787);
    expect(env.dataDir).toBe('./data');
    expect(env.registryFile).toBe('./data/registry.signed.json');
    expect(env.sessionTtlSec).toBe(24 * 60 * 60);
    expect(env.minAppVersion).toBe('0.0.0');
    expect(env.heavyDailyGrams).toBeNull();
    expect(env.outcomePingEnabled).toBe(false);
    expect(env.anthropicApiKey).toBeNull();
    expect(env.trustedProxyHops).toBe(0);
  });

  it('reads every variable .env.example names', () => {
    const publicKey = Buffer.from(Array.from({ length: 32 }, (_, i) => i * 5 + 3)).toString('base64');
    const env = loadEnv(
      testSource({
        ANTHROPIC_API_KEY: 'sk-ant-test',
        REPLY_MODEL: 'claude-opus-5-5',
        CLASSIFIER_MODEL: 'claude-haiku-5-5',
        AUDIT_MODEL: 'claude-haiku-5-5',
        AI_ENABLED: '1',
        CLEARED_JURISDICTIONS: 'US-TX',
        ANTHROPIC_RETENTION_MODE: 'zdr',
        OUTCOME_PING_ENABLED: '1',
        MIN_APP_VERSION: '1.4.0',
        HEAVY_DAILY_GRAMS: '56',
        CRISIS_DAILY_USD_CAP: '3.00',
        GLOBAL_DAILY_USD_CAP: '50',
        GLOBAL_CRISIS_RESERVE_USD: '25',
        ALLOWED_ORIGINS: 'http://localhost:8081,http://127.0.0.1:4173',
        PORT: '8787',
        TRUSTED_PROXY_HOPS: '1',
        DATA_DIR: '/var/lib/dawnling',
        REGISTRY_FILE: '/srv/registry/registry.signed.json',
        REGISTRY_PUBLIC_KEYS: `registry-2026a=${publicKey}`,
        MOCK_CLAUDE: '1',
        TOKEN_SIGNING_KEY: OTHER_KEY,
      })
    );
    expect(env.anthropicApiKey).toBe('sk-ant-test');
    expect(env.aiEnabled).toBe(true);
    expect(env.outcomePingEnabled).toBe(true);
    expect(env.minAppVersion).toBe('1.4.0');
    expect(env.heavyDailyGrams).toBe(56);
    expect(env.allowedOrigins).toEqual(['http://localhost:8081', 'http://127.0.0.1:4173']);
    expect(env.trustedProxyHops).toBe(1);
    expect(env.dataDir).toBe('/var/lib/dawnling');
    expect(env.registryFile).toBe('/srv/registry/registry.signed.json');
    expect(env.registryPublicKeys).toEqual({ 'registry-2026a': publicKey });
    expect(Buffer.from(env.tokenSigningKey).toString('base64url')).toBe(OTHER_KEY);
    // Without REGISTRY_FILE the registry is looked for inside DATA_DIR.
    expect(loadEnv(testSource({ DATA_DIR: '/var/lib/dawnling' })).registryFile).toBe('/var/lib/dawnling/registry.signed.json');
  });

  it('.env.example names exactly the variables env.ts reads, and loads as it stands', () => {
    const example = readFileSync(join(import.meta.dirname, '..', '..', '.env.example'), 'utf8');
    // `NAME=value` lines, and the optional ones that are listed commented out (`# NAME=value`).
    const named = new Set([...example.matchAll(/^#? ?([A-Z][A-Z0-9_]*)=/gm)].map((match) => match[1] ?? ''));
    expect([...named].sort()).toEqual([...ENV_VAR_NAMES].sort());

    // The file is a working development setup: every value it sets is accepted, and it is not a production one.
    const set: Record<string, string> = {};
    for (const match of example.matchAll(/^([A-Z][A-Z0-9_]*)=(.*)$/gm)) set[match[1] ?? ''] = match[2] ?? '';
    const env = loadEnv(set);
    expect(env.nodeEnv).toBe('development');
    expect(env.mockClaude).toBe(true);
    expect(env.aiEnabled).toBe(false);
    expect(env.devAllowUnattested).toBe(false);
    expect(env.ephemeralKeys).toHaveLength(3);
    // It holds no secret and no real setting for a secret.
    for (const name of ['ANTHROPIC_API_KEY', 'TOKEN_SIGNING_KEY', 'TURN_SIGNING_KEY', 'INSTALL_HMAC_KEY']) expect(set[name], name).toBe('');
    // The optional values it shows are the defaults in force.
    const shown: Record<string, string> = {};
    for (const match of example.matchAll(/^# ([A-Z][A-Z0-9_]*)=(\S+)/gm)) shown[match[1] ?? ''] = match[2] ?? '';
    expect(Object.keys(shown).length).toBeGreaterThan(10);
    const withShown = loadEnv({ ...set, ...shown });
    expect(withShown.limits).toEqual(env.limits);
    expect(withShown.deadlines).toEqual(env.deadlines);
    expect(withShown.sessionTtlSec).toBe(env.sessionTtlSec);
    expect(withShown.challengeTtlSec).toBe(env.challengeTtlSec);
  });

  it.each([
    ['NODE_ENV', 'staging'],
    ['PORT', '80a'],
    ['AI_ENABLED', 'true'],
    ['DEV_ALLOW_UNATTESTED', '0'],
    ['MOCK_CLAUDE', 'yes'],
    ['ANTHROPIC_RETENTION_MODE', 'forever'],
    ['ANTHROPIC_RETENTION_DAYS', 'many'],
    ['RATE_PER_MINUTE', '-1'],
    ['CRISIS_DAILY_USD_CAP', 'three'],
    ['GLOBAL_DAILY_USD_CAP', '1e9'],
    ['MIN_APP_VERSION', 'v9'],
    ['SESSION_TTL_SEC', '86401'],
    ['REPLY_MODEL', 'claude opus'],
  ])('refuses %s=%s in every environment', (name, value) => {
    const problems = problemsOf(testSource({ [name]: value }));
    expect(problems).toHaveLength(1);
    expect(problems[0]?.startsWith(name)).toBe(true);
    expect(problems[0]).not.toContain(value);
  });

  it('a session can never be configured to last more than 24 hours', () => {
    expect(problemsOf(testSource({ SESSION_TTL_SEC: String(25 * 60 * 60) }))).toHaveLength(1);
    expect(loadEnv(testSource({ SESSION_TTL_SEC: '3600' })).sessionTtlSec).toBe(3600);
  });

  it('refuses a cleared jurisdiction that is unknown, malformed or ZZ', () => {
    for (const value of ['US-ZZ', 'FR', 'us-tx', 'ZZ', 'US-TX,XX']) {
      expect(problemsOf(testSource({ CLEARED_JURISDICTIONS: value }))).toHaveLength(1);
    }
  });

  it('refuses a wildcard or malformed CORS origin', () => {
    for (const value of ['*', 'localhost:8081', 'http://localhost:8081/path', 'ftp://example.org']) {
      expect(problemsOf(testSource({ ALLOWED_ORIGINS: value }))).toHaveLength(1);
    }
  });

  it('retention days belong to the mode: none under zdr, required otherwise', () => {
    expect(problemsOf(testSource({ ANTHROPIC_RETENTION_MODE: 'zdr', ANTHROPIC_RETENTION_DAYS: '30' }))).toHaveLength(1);
    expect(problemsOf(testSource({ ANTHROPIC_RETENTION_MODE: 'scheduled_expiry', ANTHROPIC_EXPIRY_ACCEPTED: '1' }))).toHaveLength(1);
    expect(problemsOf(testSource({ ANTHROPIC_RETENTION_DAYS: '30' }))).toHaveLength(1);
  });

  it('the request deadline cannot be shorter than a stage deadline', () => {
    expect(problemsOf(testSource({ REQUEST_DEADLINE_MS: '5000' }))).toHaveLength(1);
  });

  it('reads registry public keys as keyId=key pairs of 32 bytes, base64 or hex', () => {
    const bytes = Buffer.from(Array.from({ length: 32 }, (_, i) => i * 7 + 1));
    const key = bytes.toString('base64');
    expect(loadEnv(testSource({ REGISTRY_PUBLIC_KEYS: `k1=${key}` })).registryPublicKeys).toEqual({ k1: key });
    expect(loadEnv(testSource({ REGISTRY_PUBLIC_KEYS: `k1=${bytes.toString('hex')}, DEV-ONLY-registry-key-2=${bytes.toString('hex').toUpperCase()}` })).registryPublicKeys).toEqual({
      k1: key,
      'DEV-ONLY-registry-key-2': key,
    });
    for (const value of ['k1=short', 'k1', '=abc', `bad id=${key}`, `k1=${bytes.subarray(0, 31).toString('hex')}`]) {
      expect(problemsOf(testSource({ REGISTRY_PUBLIC_KEYS: value }))).toHaveLength(1);
    }
  });
});
