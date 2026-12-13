// mobile/eas.json (spec 12.10): three build profiles, and no over-the-air update configuration (2.2:
// clinician-signed content changes only through store releases).
//
// The file was also read, offline, by the schema eas-cli itself uses (@expo/eas-json 28.3.1): it is valid,
// every build and submit profile resolves for android and ios, and production resolves to a store build.
// That package is not a dependency of this project, so the check is not repeated here. What still needs a
// networked machine and an Expo account is the project link and credentials (`eas init`, `eas build`).
import appConfig from '../../../app.json';
import easConfig from '../../../eas.json';
import packageJson from '../../../package.json';

/** Every object key found anywhere inside a JSON value. */
function keysOf(value: unknown, found: string[] = []): string[] {
  if (Array.isArray(value)) for (const item of value) keysOf(item, found);
  else if (typeof value === 'object' && value !== null) {
    for (const [key, child] of Object.entries(value)) {
      found.push(key);
      keysOf(child, found);
    }
  }
  return found;
}

const profile = (name: string): Record<string, unknown> => {
  const profiles: Record<string, Record<string, unknown>> = easConfig.build;
  return profiles[name] ?? {};
};

describe('12.10 EAS build profiles', () => {
  it('12.10: has exactly the development, preview and production profiles', () => {
    expect(Object.keys(easConfig.build).sort()).toEqual(['development', 'preview', 'production']);
  });

  it('12.10: development is a dev client for internal distribution', () => {
    expect(profile('development').developmentClient).toBe(true);
    expect(profile('development').distribution).toBe('internal');
  });

  it('12.10: preview is internal distribution of a release build', () => {
    expect(profile('preview').distribution).toBe('internal');
    expect(profile('preview').developmentClient).toBeUndefined();
  });

  it('12.10: production is a store build, submitted through EAS Submit', () => {
    expect(profile('production').developmentClient).toBeUndefined();
    expect(profile('production').distribution).toBeUndefined();
    expect(Object.keys(easConfig.submit)).toEqual(['production']);
  });

  it('12.10: no over-the-air JavaScript updates: no channel, update or runtime-version setting anywhere', () => {
    const banned = ['channel', 'updates', 'runtimeVersion'];
    expect(keysOf(easConfig).filter((key) => banned.includes(key))).toEqual([]);
    expect(keysOf(appConfig).filter((key) => banned.includes(key))).toEqual([]);
    expect(keysOf({ ...packageJson.dependencies, ...packageJson.devDependencies })).not.toContain('expo-updates');
    expect(JSON.stringify(easConfig)).not.toMatch(/expo-updates|eas update/i);
  });

  it('12.3: no profile makes an E2E build', () => {
    // An E2E build honours test overrides (contracts/env.ts), so it must never come out of a build profile.
    expect(JSON.stringify(easConfig)).not.toContain('EXPO_PUBLIC_E2E');
  });
});
