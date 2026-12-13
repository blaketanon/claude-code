// `GET /v1/config` (spec 9.6 `RemoteConfig`). Built from the environment and the hosted registry.
//
// Everything here can only make the app more careful: AI stays off unless AI_ENABLED is set AND a
// retention mode is in force; the cleared list is empty by default; `heavyDailyGrams` may only tighten the
// bundled threshold (the device takes the lower of the two, never below its bundled minimum);
// `minAppVersion` turns AI off and shows a banner, nothing else (R-VER-1).
import type { Env } from '../env.ts';
import { RemoteConfigSchema, SAFE_DEFAULT_REMOTE_CONFIG } from '../generated/protocol/config.ts';
import type { RemoteConfig } from '../generated/protocol/config.ts';

export type RemoteConfigEnv = Pick<
  Env,
  'aiEnabled' | 'clearedJurisdictions' | 'minAppVersion' | 'heavyDailyGrams' | 'outcomePingEnabled' | 'anthropicRetention'
>;

export function buildRemoteConfig(env: RemoteConfigEnv, registryVersion: number): RemoteConfig {
  const candidate: RemoteConfig = {
    // null retention => AI cannot be enabled (13.2), whatever the switch says.
    aiEnabled: env.aiEnabled && env.anthropicRetention !== null,
    clearedJurisdictions: [...env.clearedJurisdictions],
    registryVersion: Number.isSafeInteger(registryVersion) && registryVersion > 0 ? registryVersion : 0,
    minAppVersion: env.minAppVersion,
    heavyDailyGrams: env.heavyDailyGrams,
    outcomePingEnabled: env.outcomePingEnabled,
    anthropicRetention: env.anthropicRetention === null ? null : { ...env.anthropicRetention },
  };
  // A config that does not satisfy the wire schema is never served; "everything off" is.
  const checked = RemoteConfigSchema.safeParse(candidate);
  return checked.success ? checked.data : { ...SAFE_DEFAULT_REMOTE_CONFIG, clearedJurisdictions: [] };
}
