// Theme tokens (spec 12.8). Pure data: no react, react-native or expo import.
// Red is used only on emergency call buttons, never for counters, gauges or anything about a lapse.

export interface ColorTokens {
  bg: string;
  surface: string;
  text: string;
  textSecondary: string;
  action: string;
  onAction: string;
  sos: string;
  onSos: string;
  safetySurface: string;
  safetyBar: string;
  /** Call buttons only. */
  emergency: string;
  onEmergency: string;
  /** Cut-back gauge; never red. */
  gauge: string;
}
export type ThemeName = 'light' | 'dark';

export const lightColors: ColorTokens = {
  bg: '#FBF6EE',
  surface: '#FFFFFF',
  text: '#2A2D3A',
  textSecondary: '#5A5F6E',
  action: '#1F6F6B',
  onAction: '#FFFFFF',
  sos: '#6B3FA0',
  onSos: '#FFFFFF',
  safetySurface: '#FFFFFF',
  safetyBar: '#2A2D3A',
  emergency: '#B3261E',
  onEmergency: '#FFFFFF',
  gauge: '#3F8FC4',
};

export const darkColors: ColorTokens = {
  bg: '#1E2233',
  surface: '#262B40',
  text: '#F4F1EA',
  textSecondary: '#B9BDCC',
  action: '#7CC6A4',
  onAction: '#1E2233',
  sos: '#B79BE8',
  onSos: '#1E2233',
  safetySurface: '#11131F',
  safetyBar: '#F4F1EA',
  emergency: '#F2B8B5',
  onEmergency: '#1E2233',
  gauge: '#8DBBE0',
};

export const colors: Record<ThemeName, ColorTokens> = { light: lightColors, dark: darkColors };

/** Spacing 4 / 8 / 12 / 16 / 24 / 32. */
export const spacing = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
/** Radii 12 / 20 / 999. */
export const radii = { md: 12, lg: 20, pill: 999 } as const;
/** Type sizes 15 / 17 / 20 / 24 / 32 with line height 1.4. */
export const typeScale = { small: 15, body: 17, title: 20, heading: 24, hero: 32 } as const;
export const LINE_HEIGHT_RATIO = 1.4;
export const lineHeight = (fontSize: number): number => Math.round(fontSize * LINE_HEIGHT_RATIO);
/** Minimum target 48 x 48 dp. */
export const MIN_TARGET = 48;
/**
 * Height in dp of the `ScreenFrame` header row (below the top safe-area inset). The overlay host starts its
 * sheets and scrim at `insets.top + HEADER_HEIGHT`, which is what keeps the header's Help button uncovered
 * and tappable while any sheet is open (6.1; verified in the wave-0 navigation spike).
 */
export const HEADER_HEIGHT = 56;
/** The safety surface's left bar (10.6: "white or near-black panel, 6 px left bar, no pet art"). */
export const SAFETY_BAR_WIDTH = 6;
/** Discrete pose swaps cross-fade over 200 ms (4.1, 12.8 rule 2). */
export const CROSS_FADE_MS = 200;
/** WCAG 2.2 AA minimums asserted by palette.contrast.test.ts (4.2, 12.8 rule 1). */
export const CONTRAST = { text: 4.5, graphics: 3 } as const;

/** Every text / background pair of the theme that must reach CONTRAST.text. */
export const TEXT_PAIRS: readonly (readonly [foreground: keyof ColorTokens, background: keyof ColorTokens])[] = [
  ['text', 'bg'],
  ['text', 'surface'],
  ['textSecondary', 'bg'],
  ['textSecondary', 'surface'],
  ['onAction', 'action'],
  ['onSos', 'sos'],
  ['text', 'safetySurface'],
  ['onEmergency', 'emergency'],
];

export interface Theme {
  name: ThemeName;
  colors: ColorTokens;
  spacing: typeof spacing;
  radii: typeof radii;
  typeScale: typeof typeScale;
  minTarget: number;
}
export const themes: Record<ThemeName, Theme> = {
  light: { name: 'light', colors: lightColors, spacing, radii, typeScale, minTarget: MIN_TARGET },
  dark: { name: 'dark', colors: darkColors, spacing, radii, typeScale, minTarget: MIN_TARGET },
};
