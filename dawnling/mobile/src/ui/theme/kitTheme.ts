// The kit's theme: the contract tokens (spec 12.8) plus the few colours the tokens do not name but every
// component needs (hairlines, the scrim, a pressed wash). All of them are derived from tokens, so the palette
// stays the one in `@/contracts/theme/tokens`. Plain TypeScript: no react, react-native or expo import.
import { themes } from '@/contracts/theme/tokens';
import type { ColorTokens, Theme, ThemeName } from '@/contracts/theme/tokens';

import { blend, withAlpha } from './contrast';

export interface DerivedColors {
  /** Outline of inputs, option buttons and secondary buttons: a UI graphic, so at least 3:1 on bg and surface. */
  border: string;
  /** Decorative hairline between rows. */
  divider: string;
  /** Behind a sheet. It never covers the ScreenFrame header. */
  scrim: string;
  /** Background of a selected option, chip or segment (the selection is also marked with a tick, never by colour alone). */
  selected: string;
  /** Unfilled part of a progress ring, switch track and pacer disc. */
  track: string;
}

export interface KitTheme extends Theme {
  derived: DerivedColors;
}

function derive(name: ThemeName, colors: ColorTokens): DerivedColors {
  return {
    border: colors.textSecondary,
    divider: blend(colors.textSecondary, colors.surface, 0.25),
    scrim: withAlpha(name === 'light' ? colors.text : '#000000', name === 'light' ? 0.45 : 0.6),
    selected: blend(colors.action, colors.surface, name === 'light' ? 0.12 : 0.2),
    track: blend(colors.textSecondary, colors.surface, 0.3),
  };
}

export const kitThemes: Record<ThemeName, KitTheme> = {
  light: { ...themes.light, derived: derive('light', themes.light.colors) },
  dark: { ...themes.dark, derived: derive('dark', themes.dark.colors) },
};

/** A colour a component may use for text, by name: a token, or one of the derived backgrounds. */
export type KitColor = keyof ColorTokens | `derived.${keyof DerivedColors}`;

export function colorOf(theme: KitTheme, color: KitColor): string {
  if (color.startsWith('derived.')) return theme.derived[color.slice('derived.'.length) as keyof DerivedColors];
  return theme.colors[color as keyof ColorTokens];
}

/**
 * Every text / background pair the kit's components paint, beyond the contract's TEXT_PAIRS. Test
 * `palette.contrast.test.ts` holds each of them to 4.5:1 in both themes (spec 12.8 rule 1).
 */
export const KIT_TEXT_PAIRS: readonly (readonly [foreground: KitColor, background: KitColor])[] = [
  // secondary and quiet buttons, links, the selected tick
  ['action', 'bg'],
  ['action', 'surface'],
  ['action', 'safetySurface'],
  // selected options, chips and segments
  ['text', 'derived.selected'],
  ['action', 'derived.selected'],
  // secondary words on the safety surface (helpline rows, the last line)
  ['textSecondary', 'safetySurface'],
  // the toast is painted in the inverse of the theme
  ['bg', 'text'],
];

/**
 * Graphics that carry meaning (outlines of controls, the progress ring, the safety bar) against the
 * backgrounds they sit on: at least 3:1 (spec 12.8 rule 1).
 */
export const KIT_GRAPHIC_PAIRS: readonly (readonly [foreground: KitColor, background: KitColor])[] = [
  ['derived.border', 'bg'],
  ['derived.border', 'surface'],
  ['derived.border', 'safetySurface'],
  ['safetyBar', 'safetySurface'],
  ['safetyBar', 'bg'],
  ['action', 'derived.track'],
  ['gauge', 'bg'],
  ['gauge', 'surface'],
  ['sos', 'bg'],
  ['emergency', 'bg'],
  ['emergency', 'surface'],
  ['emergency', 'safetySurface'],
];
