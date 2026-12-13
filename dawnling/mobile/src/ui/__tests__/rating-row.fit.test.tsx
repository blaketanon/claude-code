// Spec 12.8 rule 4 (and 3.3 step 2): the 0-10 rating is eleven buttons in TWO rows, 0-5 and 6-10, and every
// button keeps the 48 dp minimum on a 360 dp-wide phone, at 200% text as well.
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { Dimensions } from 'react-native';

import { SOS_RATING_ROWS } from '@/contracts/constants';
import { TEST_IDS } from '@/contracts/testIds';
import { renderWithPorts } from '@/contracts/testing/renderWithPorts';
import { LINE_HEIGHT_RATIO, MIN_TARGET, spacing, typeScale } from '@/contracts/theme/tokens';

import { RATING_GAP, RATING_SELECTED_BORDER, RatingRow, ratingRowLayout } from '../primitives/RatingRow';
import { Themed, styleOf } from './testkit';

const PHONE = 360;
const AVAILABLE = PHONE - 2 * spacing.lg;
const ALL = SOS_RATING_ROWS.flat();

async function setWindowWidth(width: number, fontScale = 1): Promise<void> {
  await act(async () => {
    Dimensions.set({ window: { width, height: 760, scale: 2, fontScale }, screen: { width, height: 760, scale: 2, fontScale } });
  });
}

describe('rating-row.fit (12.8 rule 4)', () => {
  afterEach(async () => {
    await setWindowWidth(750);
  });

  it('one row of eleven 48 dp buttons cannot fit 360 dp, which is why there are two', () => {
    expect(11 * MIN_TARGET + 10 * RATING_GAP).toBeGreaterThan(PHONE);
    expect(SOS_RATING_ROWS.map((row) => row.length)).toEqual([6, 5]);
    expect(ALL).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('at 360 dp the layout gives six 48 dp buttons that fit inside the padded screen', () => {
    const layout = ratingRowLayout(AVAILABLE);
    expect(layout.size).toBeGreaterThanOrEqual(MIN_TARGET);
    expect(layout.fits).toBe(true);
    expect(layout.rowWidth).toBeLessThanOrEqual(AVAILABLE);
    expect(6 * layout.size + 5 * layout.gap).toBeLessThanOrEqual(AVAILABLE);
    expect(5 * layout.size + 4 * layout.gap).toBeLessThanOrEqual(AVAILABLE);
  });

  it('never goes below 48 dp at any width, and stops growing at 64 dp', () => {
    for (let width = 200; width <= 1200; width += 1) {
      const layout = ratingRowLayout(width);
      expect(layout.size).toBeGreaterThanOrEqual(MIN_TARGET);
      expect(layout.size).toBeLessThanOrEqual(64);
      expect(layout.fits).toBe(width >= 6 * MIN_TARGET + 5 * RATING_GAP);
    }
  });

  it('renders eleven buttons in two rows, each at least 48 x 48 dp, on a 360 dp-wide phone', async () => {
    await setWindowWidth(PHONE);
    await renderWithPorts(<RatingRow testID="rating" value={null} onSelect={() => {}} accessibilityLabel="How strong is it?" />, { wrapper: Themed });

    const group = screen.getByTestId('rating');
    const rows = group.children.filter((child): child is Exclude<typeof child, string> => typeof child !== 'string');
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getAllByRole('radio')).toHaveLength(6);
    expect(within(rows[1]).getAllByRole('radio')).toHaveLength(5);

    rows.forEach((row, index) => {
      const widths = SOS_RATING_ROWS[index].map((rating) => {
        const style = styleOf(within(row).getByTestId(TEST_IDS.sos.rating(rating)));
        expect(style.width).toBeGreaterThanOrEqual(MIN_TARGET);
        expect(style.minHeight).toBeGreaterThanOrEqual(MIN_TARGET);
        return style.width as number;
      });
      const gap = styleOf(row).gap as number;
      const rowWidth = widths.reduce((sum, width) => sum + width, 0) + gap * (widths.length - 1);
      expect(rowWidth).toBeLessThanOrEqual(AVAILABLE);
    });
  });

  it('keeps 48 dp when the container reports its real width (328 dp inside a 360 dp screen)', async () => {
    await setWindowWidth(PHONE);
    await renderWithPorts(<RatingRow testID="rating" value={7} onSelect={() => {}} />, { wrapper: Themed });
    await act(async () => {
      fireEvent(screen.getByTestId('rating'), 'layout', { nativeEvent: { layout: { x: 16, y: 0, width: AVAILABLE, height: 104 } } });
    });
    for (const rating of ALL) {
      const style = styleOf(screen.getByTestId(TEST_IDS.sos.rating(rating)));
      expect(style.width).toBe(MIN_TARGET);
      expect(style.minHeight).toBe(MIN_TARGET);
    }
  });

  it('at 200% text the widest label still fits its 48 dp button, and the button may grow taller', async () => {
    await setWindowWidth(PHONE, 2);
    await renderWithPorts(<RatingRow value={null} onSelect={() => {}} />, { wrapper: Themed });
    const button = screen.getByTestId(TEST_IDS.sos.rating(10));
    const style = styleOf(button);
    // The label is body text (17 dp). At 200% it is 34 dp; a digit of the system fonts is at most 0.6 em wide.
    const fontSize = typeScale.body * 2;
    const widestLabel = 2 * 0.6 * fontSize;
    const borders = 2 * RATING_SELECTED_BORDER;
    expect(widestLabel + borders).toBeLessThanOrEqual(style.width as number);
    // Height is a minimum, not a fixed value, so a taller line of text is never clipped.
    expect(style.height).toBeUndefined();
    expect(fontSize * LINE_HEIGHT_RATIO).toBeLessThanOrEqual((style.minHeight as number) + 1);
    // Nothing caps the text scale on the label.
    expect(within(button).getByText('10').props.maxFontSizeMultiplier).toBeUndefined();
  });

  it('is a single-tap control: one press selects, the choice is exposed as a checked radio and never by colour alone', async () => {
    const onSelect = jest.fn();
    await renderWithPorts(<RatingRow value={4} onSelect={onSelect} labelFor={(rating) => `${rating} / 10`} />, { wrapper: Themed });
    await fireEvent.press(screen.getByTestId(TEST_IDS.sos.rating(7)));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(7);

    const chosen = screen.getByTestId(TEST_IDS.sos.rating(4));
    const other = screen.getByTestId(TEST_IDS.sos.rating(5));
    expect(chosen).toBeChecked();
    expect(other).not.toBeChecked();
    expect(chosen.props.accessibilityLabel).toBe('4 / 10');
    // Besides the fill: a heavier outline and an underlined, bold number.
    expect(styleOf(chosen).borderWidth).toBeGreaterThan(styleOf(other).borderWidth as number);
    expect(styleOf(within(chosen).getByText('4')).textDecorationLine).toBe('underline');
  });
});
