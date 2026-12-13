// Spec 12.8 rule 1 (and 4.2 "every UI text pair in the theme"): text contrast is at least 4.5:1 and UI
// graphics at least 3:1, in both themes. The ratios are recomputed here from the tokens; this test is the
// authority, not a number quoted anywhere else.
import { CONTRAST, TEXT_PAIRS, colors } from '@/contracts/theme/tokens';
import type { ThemeName } from '@/contracts/theme/tokens';

import { blend, contrastRatio, parseHex, relativeLuminance, withAlpha } from '../theme/contrast';
import { KIT_GRAPHIC_PAIRS, KIT_TEXT_PAIRS, colorOf, kitThemes } from '../theme/kitTheme';

const THEMES: ThemeName[] = ['light', 'dark'];

describe('contrast arithmetic', () => {
  it('matches the WCAG reference values', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#FFFFFF', '#FFFFFF')).toBeCloseTo(1, 5);
    // #767676 on white is the well-known "just passes AA" grey.
    expect(contrastRatio('#767676', '#FFFFFF')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#777777', '#FFFFFF')).toBeLessThan(4.5);
    expect(contrastRatio('#123456', '#FEDCBA')).toBeCloseTo(contrastRatio('#FEDCBA', '#123456'), 10);
    expect(relativeLuminance('#fff')).toBeCloseTo(1, 5);
  });

  it('parses and mixes hex colours, and refuses anything that is not one', () => {
    expect(parseHex('#1F6F6B')).toEqual([31, 111, 107]);
    expect(parseHex('#abc')).toEqual([170, 187, 204]);
    expect(() => parseHex('teal')).toThrow(RangeError);
    expect(() => parseHex('rgba(0,0,0,0.5)')).toThrow(RangeError);
    expect(blend('#000000', '#FFFFFF', 0.5)).toBe('#808080');
    expect(blend('#123456', '#FFFFFF', 1)).toBe('#123456');
    expect(withAlpha('#2A2D3A', 0.45)).toBe('rgba(42, 45, 58, 0.45)');
  });
});

describe('12.8 rule 1: token contrast', () => {
  describe.each(THEMES)('%s theme', (name) => {
    it.each(TEXT_PAIRS.map(([foreground, background]) => [foreground, background] as const))(
      'contract text pair %s on %s is at least 4.5:1',
      (foreground, background) => {
        expect(contrastRatio(colors[name][foreground], colors[name][background])).toBeGreaterThanOrEqual(CONTRAST.text);
      }
    );

    it.each(KIT_TEXT_PAIRS.map(([foreground, background]) => [foreground, background] as const))(
      'kit text pair %s on %s is at least 4.5:1',
      (foreground, background) => {
        const theme = kitThemes[name];
        expect(contrastRatio(colorOf(theme, foreground), colorOf(theme, background))).toBeGreaterThanOrEqual(CONTRAST.text);
      }
    );

    it.each(KIT_GRAPHIC_PAIRS.map(([foreground, background]) => [foreground, background] as const))(
      'kit graphic %s on %s is at least 3:1',
      (foreground, background) => {
        const theme = kitThemes[name];
        expect(contrastRatio(colorOf(theme, foreground), colorOf(theme, background))).toBeGreaterThanOrEqual(CONTRAST.graphics);
      }
    );

    it('derives every extra colour from the tokens as an opaque hex (the scrim is the one wash)', () => {
      const { derived } = kitThemes[name];
      for (const key of ['border', 'divider', 'selected', 'track'] as const) expect(() => parseHex(derived[key])).not.toThrow();
      expect(derived.scrim).toMatch(/^rgba\(/);
    });

    it('keeps the tokens themselves untouched', () => {
      expect(kitThemes[name].colors).toBe(colors[name]);
      expect(kitThemes[name].minTarget).toBe(48);
    });
  });

  it('red is the emergency token only: no other token or derived colour is a red', () => {
    for (const name of THEMES) {
      const theme = kitThemes[name];
      const isReddish = (hex: string): boolean => {
        const [r, g, b] = parseHex(hex);
        return r > 150 && r > g * 1.25 && r > b * 1.25;
      };
      const others = Object.entries(theme.colors).filter(([token]) => token !== 'emergency' && token !== 'onEmergency');
      for (const [token, hex] of others) expect([token, isReddish(hex)]).toEqual([token, false]);
      for (const key of ['border', 'divider', 'selected', 'track'] as const) expect([key, isReddish(theme.derived[key])]).toEqual([key, false]);
    }
  });
});
