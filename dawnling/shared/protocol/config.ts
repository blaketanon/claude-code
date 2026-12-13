// Wire protocol, part 4 of 7: `GET /v1/config` (spec 9.6 `RemoteConfig`, R-VER-1, R-TRI-7, 13.2).
import { z } from 'zod';

import { JURISDICTION_PATTERN } from './common.ts';

export const RETENTION_MODES = ['zdr', 'provider_delete', 'scheduled_expiry'] as const;
export const RetentionModeSchema = z.enum(RETENTION_MODES);
export type RetentionMode = z.infer<typeof RetentionModeSchema>;

// Drives consent and erase copy. null => AI cannot be enabled. 'scheduled_expiry' is accepted by the server
// config loader only when ANTHROPIC_EXPIRY_ACCEPTED=1 is also set (decision D21, gate G5).
export const AnthropicRetentionSchema = z
  .object({ mode: RetentionModeSchema, days: z.number().int().min(1).nullable() })
  .refine((retention) => (retention.mode === 'zdr') === (retention.days === null), {
    message: "days is null for 'zdr' and a positive whole number for the other modes",
    path: ['days'],
  });
export type AnthropicRetention = z.infer<typeof AnthropicRetentionSchema>;

/** 'MAJOR.MINOR.PATCH', digits only. */
export const APP_VERSION_PATTERN = /^\d+\.\d+\.\d+$/;

export const RemoteConfigSchema = z.object({
  // the remote off switch
  aiEnabled: z.boolean(),
  // e.g. ["US-TX"]; EMPTY BY DEFAULT: chat is off until counsel clears a region
  clearedJurisdictions: z.array(z.string().regex(JURISDICTION_PATTERN)),
  registryVersion: z.number().int().min(0),
  // below it: AI off + update banner ONLY (R-VER-1); never blocks Help, SOS or logging
  minAppVersion: z.string().regex(APP_VERSION_PATTERN),
  // may only TIGHTEN: effective = max(min(bundled, remote), bundled.minHeavyDailyGrams)
  heavyDailyGrams: z.number().positive().nullable(),
  // false until ethics review (gate G9)
  outcomePingEnabled: z.boolean(),
  anthropicRetention: AnthropicRetentionSchema.nullable(),
});
export type RemoteConfig = z.infer<typeof RemoteConfigSchema>;

/** What a server with nothing configured serves, and what the app assumes before any fetch: everything off. */
export const SAFE_DEFAULT_REMOTE_CONFIG: RemoteConfig = {
  aiEnabled: false,
  clearedJurisdictions: [],
  registryVersion: 0,
  minAppVersion: '0.0.0',
  heavyDailyGrams: null,
  outcomePingEnabled: false,
  anthropicRetention: null,
};

/** Negative when a < b, 0 when equal, positive when a > b. Both must match APP_VERSION_PATTERN. */
export function compareAppVersions(a: string, b: string): number {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  for (let i = 0; i < 3; i += 1) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/** R-VER-1: true when the running build is below `minAppVersion` (AI off and update banner, nothing else). */
export function isBelowMinAppVersion(appVersion: string, minAppVersion: string): boolean {
  if (!APP_VERSION_PATTERN.test(appVersion) || !APP_VERSION_PATTERN.test(minAppVersion)) return true;
  return compareAppVersions(appVersion, minAppVersion) < 0;
}
