// A handful of line glyphs drawn with react-native-svg, so the kit needs no icon font. Every icon is
// decoration: it is hidden from the accessibility tree and always sits next to a word (12.8 rules 3 and 6).
import type { ReactElement } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

export type IconName =
  | 'check' | 'chevron-right' | 'chevron-left' | 'chevron-down' | 'chevron-up' | 'close' | 'plus' | 'minus'
  | 'phone' | 'message' | 'external' | 'info' | 'help' | 'person' | 'flag';

// Paths on a 24 x 24 grid, stroked with round caps. `dot` adds a filled dot (the info and help marks).
const GLYPHS: Record<IconName, { paths: string[]; ring?: boolean; dot?: [number, number] }> = {
  check: { paths: ['M5 12.5 L10 17.5 L19 7'] },
  'chevron-right': { paths: ['M9 5 L16 12 L9 19'] },
  'chevron-left': { paths: ['M15 5 L8 12 L15 19'] },
  'chevron-down': { paths: ['M5 9 L12 16 L19 9'] },
  'chevron-up': { paths: ['M5 15 L12 8 L19 15'] },
  close: { paths: ['M6 6 L18 18', 'M18 6 L6 18'] },
  plus: { paths: ['M12 5 L12 19', 'M5 12 L19 12'] },
  minus: { paths: ['M5 12 L19 12'] },
  phone: {
    paths: ['M6.5 3.5 H9.5 L11 8 L8.8 9.6 C9.9 12 12 14.1 14.4 15.2 L16 13 L20.5 14.5 V17.5 C20.5 19 19.3 20.5 17.5 20.5 C10 20.5 3.5 14 3.5 6.5 C3.5 4.7 5 3.5 6.5 3.5 Z'],
  },
  message: { paths: ['M4 5.5 H20 V16.5 H11 L6.5 20 V16.5 H4 Z'] },
  external: { paths: ['M13 4 H20 V11', 'M20 4 L11 13', 'M17 14 V20 H4 V7 H10'] },
  info: { paths: ['M12 11 V17'], ring: true, dot: [12, 7.5] },
  help: { paths: ['M9.2 9.4 C9.2 7.8 10.4 6.8 12 6.8 C13.6 6.8 14.8 7.8 14.8 9.3 C14.8 11.2 12 11.4 12 13.6'], ring: true, dot: [12, 16.8] },
  person: { paths: ['M4.5 20 C4.5 16 7.8 14 12 14 C16.2 14 19.5 16 19.5 20'], dot: undefined },
  flag: { paths: ['M6 21 V4', 'M6 4.5 H18 L15.5 8.5 L18 12.5 H6'] },
};

export interface IconProps {
  name: IconName;
  /** Edge in dp. Default 20. */
  size?: number;
  color: string;
  strokeWidth?: number;
}

export function Icon({ name, size = 20, color, strokeWidth = 2 }: IconProps): ReactElement {
  const glyph = GLYPHS[name];
  return (
    <View aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        {glyph.ring ? <Circle cx={12} cy={12} r={9.5} stroke={color} strokeWidth={strokeWidth} /> : null}
        {name === 'person' ? <Circle cx={12} cy={8} r={3.5} stroke={color} strokeWidth={strokeWidth} /> : null}
        {glyph.paths.map((d) => (
          <Path key={d} d={d} stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" />
        ))}
        {glyph.dot ? <Circle cx={glyph.dot[0]} cy={glyph.dot[1]} r={strokeWidth * 0.65} fill={color} /> : null}
      </Svg>
    </View>
  );
}
