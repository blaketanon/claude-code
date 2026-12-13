// The 0-10 rating (spec 3.3, 12.8 rule 4): eleven single-tap buttons in TWO rows, 0-5 and 6-10. In one row
// eleven 48 dp buttons need 528 dp plus gaps and do not fit a 360 dp phone; six and five do.
import { useState } from 'react';
import type { ReactElement } from 'react';
import { Pressable, View, useWindowDimensions } from 'react-native';

import { SOS_RATING_ROWS } from '@/contracts/constants';
import { TEST_IDS } from '@/contracts/testIds';
import { MIN_TARGET, spacing } from '@/contracts/theme/tokens';

import { useTheme } from '../theme/ThemeProvider';
import { spaceKeyProps } from './a11y';
import { AppText } from './AppText';

/** The gap between rating buttons, and between the two rows. */
export const RATING_GAP = spacing.sm;
/** Outline of the chosen button: heavier than the others, and thin enough that "10" at 200% text still fits 48 dp. */
export const RATING_SELECTED_BORDER = 3;
/** Buttons stop growing here, so a tablet does not get saucer-sized numbers. */
export const RATING_MAX_SIZE = 64;

export interface RatingLayout {
  /** Edge of every button in dp: never below the 48 dp minimum. */
  size: number;
  gap: number;
  /** Width of the widest row (six buttons). */
  rowWidth: number;
  /** false when even 48 dp buttons do not fit in `available`; the rows then wrap instead of shrinking. */
  fits: boolean;
}

/**
 * Button size for a container `available` dp wide: the six buttons of the first row share the width, held
 * between 48 and 64 dp. At 360 dp with the standard 16 dp screen padding, 328 dp are available and six 48 dp
 * buttons with five 8 dp gaps take exactly 328.
 */
export function ratingRowLayout(available: number): RatingLayout {
  const perRow = SOS_RATING_ROWS[0].length;
  const share = Math.floor((available - RATING_GAP * (perRow - 1)) / perRow);
  const size = Math.max(MIN_TARGET, Math.min(RATING_MAX_SIZE, share));
  const rowWidth = perRow * size + (perRow - 1) * RATING_GAP;
  return { size, gap: RATING_GAP, rowWidth, fits: rowWidth <= available };
}

export interface RatingRowProps {
  /** The chosen number, or null before the first tap. */
  value: number | null;
  onSelect: (value: number) => void;
  /** The question ("How strong is it?"), for screen readers. */
  accessibilityLabel?: string;
  /** Spoken name of one button, from the screen's copy: (7) => "7 out of 10". Default: the number. */
  labelFor?: (value: number) => string;
  /** Default `TEST_IDS.sos.rating`. */
  testIDFor?: (value: number) => string;
  testID?: string;
}

export function RatingRow({ value, onSelect, accessibilityLabel, labelFor, testIDFor = TEST_IDS.sos.rating, testID }: RatingRowProps): ReactElement {
  const theme = useTheme();
  const window = useWindowDimensions();
  // Until the container reports its own width, assume the standard screen padding on both sides.
  const [measured, setMeasured] = useState<number | null>(null);
  const layout = ratingRowLayout(measured ?? window.width - 2 * theme.spacing.lg);
  return (
    <View
      testID={testID}
      accessibilityRole="radiogroup"
      accessibilityLabel={accessibilityLabel}
      onLayout={(event) => setMeasured(Math.round(event.nativeEvent.layout.width))}
      style={{ alignSelf: 'stretch', gap: layout.gap }}
    >
      {SOS_RATING_ROWS.map((row) => (
        <View key={row[0]} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: layout.gap }}>
          {row.map((rating) => {
            const on = rating === value;
            return (
              <Pressable
                key={rating}
                testID={testIDFor(rating)}
                accessibilityRole="radio"
                accessibilityLabel={labelFor ? labelFor(rating) : String(rating)}
                aria-checked={on}
                onPress={() => onSelect(rating)}
                {...spaceKeyProps(() => onSelect(rating))}
                style={({ pressed }) => ({
                  width: layout.size,
                  minHeight: layout.size,
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: theme.radii.md,
                  borderWidth: on ? RATING_SELECTED_BORDER : 2,
                  borderColor: on ? theme.colors.text : theme.derived.border,
                  backgroundColor: on ? theme.colors.action : theme.colors.surface,
                  opacity: pressed ? 0.8 : 1,
                })}
              >
                <AppText variant="body" weight={on ? 'bold' : 'medium'} tone={on ? 'onAction' : 'text'} underline={on}>
                  {String(rating)}
                </AppText>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}
