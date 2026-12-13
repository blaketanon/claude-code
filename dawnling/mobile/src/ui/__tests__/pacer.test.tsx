// Spec 3.3 step 2 and 12.8 rule 2: the pacer runs 4 s in, 6 s out; with motion allowed a disc breathes, and
// under OS reduce-motion or the "calm visuals" setting nothing moves and a text countdown runs instead.
import { act, screen, within } from '@testing-library/react-native';

import { PACER } from '@/contracts/constants';
import { TEST_IDS } from '@/contracts/testIds';
import { renderWithPorts } from '@/contracts/testing/renderWithPorts';

import { Pacer, pacerAt } from '../primitives/Pacer';
import { Calm, Moving, Themed } from './testkit';

const tick = async (seconds: number): Promise<void> => {
  for (let i = 0; i < seconds; i += 1) {
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
  }
};

describe('pacerAt', () => {
  it('breathes in for 4 seconds and out for 6, then starts again', () => {
    expect(PACER).toEqual({ inSeconds: 4, outSeconds: 6 });
    expect(pacerAt(0)).toEqual({ phase: 'in', remaining: 4, into: 0 });
    expect(pacerAt(3)).toEqual({ phase: 'in', remaining: 1, into: 3 });
    expect(pacerAt(4)).toEqual({ phase: 'out', remaining: 6, into: 0 });
    expect(pacerAt(9)).toEqual({ phase: 'out', remaining: 1, into: 5 });
    expect(pacerAt(10)).toEqual({ phase: 'in', remaining: 4, into: 0 });
    expect(pacerAt(10 * 37 + 5).phase).toBe('out');
    // The countdown never shows zero or a negative number.
    for (let second = 0; second < 40; second += 1) expect(pacerAt(second).remaining).toBeGreaterThanOrEqual(1);
  });
});

describe('Pacer', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('calm: is already running when it appears, as words with a text countdown, 4 in and 6 out', async () => {
    await renderWithPorts(<Pacer inLabel="Breathe in" outLabel="Breathe out" />, { wrapper: Calm });
    const text = screen.getByTestId(TEST_IDS.sos.pacerText);
    expect(screen.getByTestId(TEST_IDS.sos.pacer)).toBeTruthy();
    expect(within(text).getByText('Breathe in')).toBeTruthy();
    expect(within(text).getByText('4')).toBeTruthy();

    const seen: string[] = [];
    const read = (): string => within(text).getAllByText(/.+/).map((node) => String(node.props.children)).join(' ');
    seen.push(read());
    for (let second = 1; second <= 10; second += 1) {
      await tick(1);
      seen.push(read());
    }
    expect(seen).toEqual([
      'Breathe in 4', 'Breathe in 3', 'Breathe in 2', 'Breathe in 1',
      'Breathe out 6', 'Breathe out 5', 'Breathe out 4', 'Breathe out 3', 'Breathe out 2', 'Breathe out 1',
      'Breathe in 4',
    ]);
  });

  it('the setting "calm visuals" alone is enough to get the text countdown', async () => {
    await renderWithPorts(<Pacer inLabel="In" outLabel="Out" />, { wrapper: Themed, settings: { calmVisuals: true } });
    expect(within(screen.getByTestId(TEST_IDS.sos.pacerText)).getByText('4')).toBeTruthy();
  });

  it('moving: shows the phase in words (never motion alone) and no countdown', async () => {
    await renderWithPorts(<Pacer inLabel="Breathe in" outLabel="Breathe out" />, { wrapper: Moving });
    const text = screen.getByTestId(TEST_IDS.sos.pacerText);
    expect(within(text).getByText('Breathe in')).toBeTruthy();
    expect(within(text).queryByText('4')).toBeNull();
    await tick(4);
    expect(within(text).getByText('Breathe out')).toBeTruthy();
    expect(within(text).getByText('Breathe out').props.accessibilityLiveRegion).toBe('polite');
  });

  it('tells the screen at the start of every phase (for the pacer haptic), and not while held', async () => {
    const onPhase = jest.fn();
    const view = await renderWithPorts(<Pacer inLabel="In" outLabel="Out" onPhase={onPhase} />, { wrapper: Calm });
    expect(onPhase.mock.calls).toEqual([['in']]);
    await tick(4);
    expect(onPhase.mock.calls).toEqual([['in'], ['out']]);
    await tick(6);
    expect(onPhase.mock.calls).toEqual([['in'], ['out'], ['in']]);
    await view.unmount();

    const held = jest.fn();
    await renderWithPorts(<Pacer inLabel="In" outLabel="Out" running={false} onPhase={held} />, { wrapper: Calm });
    await tick(12);
    expect(held).not.toHaveBeenCalled();
    expect(within(screen.getByTestId(TEST_IDS.sos.pacerText)).getByText('4')).toBeTruthy();
  });

  it('promises no duration: the only numbers on screen are the seconds of the current breath', async () => {
    await renderWithPorts(<Pacer inLabel="Breathe in" outLabel="Breathe out" />, { wrapper: Calm });
    await tick(25);
    const numbers = screen.getAllByText(/^\d+$/).map((node) => Number(node.props.children));
    expect(numbers).toHaveLength(1);
    expect(numbers[0]).toBeLessThanOrEqual(6);
  });

  it('stops its timer when it leaves the screen', async () => {
    const onPhase = jest.fn();
    const clear = jest.spyOn(globalThis, 'clearInterval');
    const view = await renderWithPorts(<Pacer inLabel="In" outLabel="Out" onPhase={onPhase} />, { wrapper: Calm });
    await tick(4);
    expect(onPhase).toHaveBeenCalledTimes(2);
    const cleared = clear.mock.calls.length;
    await view.unmount();
    expect(clear.mock.calls.length).toBeGreaterThan(cleared);
    jest.advanceTimersByTime(30_000);
    expect(onPhase).toHaveBeenCalledTimes(2);
    clear.mockRestore();
  });
});
