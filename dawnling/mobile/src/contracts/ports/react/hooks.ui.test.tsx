// The React side of the contracts: provider, hooks and slots, rendered with React Native Testing Library.
// Runs in the `ui` Jest project (file name ends in .ui.test.tsx).
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Text, View } from 'react-native';
import type { ReactElement } from 'react';

import { TEST_IDS } from '../../testIds';
import { FIXTURE_PET, FIXTURE_REASON, FIXTURE_SUPPORTER, GREEN_ANSWERS, ONBOARDED_EVENTS, PAUSED, RED_TIER_QUIET_WINDOW } from '../../testing/fixtures';
import { renderWithPorts } from '../../testing/renderWithPorts';
import type { JourneyState } from '../../types';
import { createFakePorts } from '../fakes';
import {
  HavenSlot, PetSlot, PodSlot, PortsProvider, shallowEqual, useAiStatus, useAppLock, useAppStatus, useChatTurns, useContent, useDeriveInput,
  useHaptics, useJourney, useJourneyEvents, useNow, usePet, usePorts, useRootGate, useSafetyKit, useSettings, useStore,
} from '.';

const selectRoots = (state: JourneyState): number => state.roots;
const selectCounters = (state: JourneyState): { roots: number; stage: number } => ({ roots: state.roots, stage: state.stage });

describe('PortsProvider and usePorts', () => {
  it('gives a screen every port', async () => {
    function Probe(): ReactElement {
      const ports = usePorts();
      return <Text testID="probe">{`${typeof ports.commands.checkIn}|${typeof ports.companion.reply}|${ports.copy.help.button}`}</Text>;
    }
    await renderWithPorts(<Probe />);
    expect(screen.getByTestId('probe')).toHaveTextContent('function|function|Help');
  });

  it('throws a clear error when there is no provider', async () => {
    function Lost(): ReactElement {
      usePorts();
      return <View />;
    }
    const silence = jest.spyOn(console, 'error').mockImplementation(() => {});
    await expect(render(<Lost />)).rejects.toThrow('usePorts() needs a <PortsProvider>');
    silence.mockRestore();
  });

  it('renderWithPorts returns the fakes it built, or uses the ones it is given', async () => {
    function Stage(): ReactElement {
      return <Text testID="stage">{String(useJourney((state) => state.stage))}</Text>;
    }
    const first = await renderWithPorts(<Stage />, { journey: PAUSED });
    expect(first.ports.journey.getState()).toBe(PAUSED);
    expect(screen.getByTestId('stage')).toHaveTextContent('2');
    await first.unmount();

    const ports = createFakePorts({ journey: RED_TIER_QUIET_WINDOW });
    const second = await renderWithPorts(<Stage />, { with: ports });
    expect(second.ports).toBe(ports);
    expect(screen.getByTestId('stage')).toHaveTextContent('1');
  });
});

describe('journey hooks', () => {
  it('useJourney re-renders when the selected value changes and not otherwise', async () => {
    let renders = 0;
    function Roots(): ReactElement {
      renders += 1;
      return <Text testID="roots">{String(useJourney(selectRoots))}</Text>;
    }
    const { ports } = await renderWithPorts(<Roots />);
    expect(screen.getByTestId('roots')).toHaveTextContent('4');
    const before = renders;

    await act(async () => {
      ports.journey.patchState({ showUpDays: 2 });
    });
    expect(renders).toBe(before);

    await act(async () => {
      ports.journey.patchState({ roots: 10 });
    });
    expect(screen.getByTestId('roots')).toHaveTextContent('10');
    expect(renders).toBe(before + 1);
  });

  it('a selector may build an object when it is compared with shallowEqual', async () => {
    let renders = 0;
    function Counters(): ReactElement {
      renders += 1;
      const counters = useJourney(selectCounters, shallowEqual);
      return <Text testID="counters">{`${counters.roots}/${counters.stage}`}</Text>;
    }
    const { ports } = await renderWithPorts(<Counters />);
    const before = renders;
    await act(async () => {
      ports.journey.patchState({ bondXp: 50 });
    });
    expect(renders).toBe(before);
    await act(async () => {
      ports.journey.patchState({ roots: 18, stage: 2 });
    });
    expect(screen.getByTestId('counters')).toHaveTextContent('18/2');
  });

  it('an inline selector works too', async () => {
    function Paused(): ReactElement {
      const paused = useJourney((state) => state.flags.paused);
      return <Text testID="paused">{paused ? 'paused' : 'running'}</Text>;
    }
    const { ports } = await renderWithPorts(<Paused />);
    expect(screen.getByTestId('paused')).toHaveTextContent('running');
    await act(async () => {
      ports.journey.patchFlags({ paused: true });
    });
    expect(screen.getByTestId('paused')).toHaveTextContent('paused');
  });

  it('useJourney() with no selector returns the whole state; useJourneyEvents follows the log', async () => {
    function Log(): ReactElement {
      const state = useJourney();
      const count = useJourneyEvents((events) => events.length);
      const all = useJourneyEvents();
      return <Text testID="log">{`${state.today}|${count}|${all.length}`}</Text>;
    }
    const { ports } = await renderWithPorts(<Log />, { events: [] });
    expect(screen.getByTestId('log')).toHaveTextContent('2027-03-06|0|0');
    await act(async () => {
      await ports.commands.recordRecoveryAction({ action: 'journal', refId: null });
    });
    expect(screen.getByTestId('log')).toHaveTextContent('2027-03-06|1|1');
  });

  it('stops listening when the component unmounts', async () => {
    function Roots(): ReactElement {
      return <Text>{String(useJourney(selectRoots))}</Text>;
    }
    const { ports, unmount } = await renderWithPorts(<Roots />);
    await unmount();
    const before = ports.journey.notifications();
    ports.journey.patchState({ roots: 11 });
    expect(ports.journey.notifications()).toBe(before + 1);
  });
});

describe('store hooks', () => {
  it('useSettings, usePet, useContent and useStore follow their stores', async () => {
    function Stores(): ReactElement {
      const theme = useSettings((settings) => settings.theme);
      const all = useSettings();
      const pet = usePet();
      const reasons = useContent((content) => content.reasons.length);
      const session = useStore(usePorts().stores.session, (info) => info.nappingUntilTapped);
      return <Text testID="stores">{`${theme}|${all.country}|${pet?.name ?? 'none'}|${reasons}|${session ? 'napping' : 'awake'}`}</Text>;
    }
    const { ports } = await renderWithPorts(<Stores />);
    expect(screen.getByTestId('stores')).toHaveTextContent('light|GB|Pebb|0|awake');
    await act(async () => {
      await ports.stores.settings.update((settings) => ({ ...settings, theme: 'dark', country: 'AU' }));
      await ports.stores.pet.set({ ...FIXTURE_PET, name: 'Brindle', species: 'duskloaf' });
      await ports.stores.content.update((content) => ({ ...content, reasons: [FIXTURE_REASON] }));
      await ports.stores.session.update((info) => ({ ...info, nappingUntilTapped: true }));
    });
    expect(screen.getByTestId('stores')).toHaveTextContent('dark|AU|Brindle|1|napping');
  });

  it('a first launch has no pet', async () => {
    function Pet(): ReactElement {
      return <Text testID="pet-name">{usePet()?.name ?? 'not hatched'}</Text>;
    }
    await renderWithPorts(<Pet />, { install: 'fresh' });
    expect(screen.getByTestId('pet-name')).toHaveTextContent('not hatched');
  });

  it('useChatTurns shows held turns and drops them when they are discarded', async () => {
    function Turns(): ReactElement {
      return <Text testID="turns">{String(useChatTurns().length)}</Text>;
    }
    const { ports } = await renderWithPorts(<Turns />);
    await act(async () => {
      await ports.chat.append({ id: ports.ids.next(), at: ports.clock.now(), role: 'user', text: 'a hard thing', localOnly: true, kept: false });
    });
    expect(screen.getByTestId('turns')).toHaveTextContent('1');
    expect(ports.chat.persisted()).toEqual([]);
    await act(async () => {
      ports.chat.discardHeld();
    });
    expect(screen.getByTestId('turns')).toHaveTextContent('0');
  });

  it('service hooks follow the app status, the lock and the AI status', async () => {
    function Status(): ReactElement {
      const app = useAppStatus();
      const lock = useAppLock();
      const ai = useAiStatus();
      return <Text testID="status">{`${app.hydration}|${lock.locked ? 'locked' : 'open'}|${ai.reason ?? 'ai-on'}`}</Text>;
    }
    const { ports } = await renderWithPorts(<Status />);
    expect(screen.getByTestId('status')).toHaveTextContent('ready|open|no_backend');
    await act(async () => {
      await ports.appLock.setPin('2468');
      ports.appLock.lock();
      ports.ai.setStatus({ available: true, reason: null });
      ports.data.status.reset({ ...ports.data.status.get(), hydration: 'recovery' });
    });
    expect(screen.getByTestId('status')).toHaveTextContent('recovery|locked|ai-on');
  });

  it('useSafetyKit re-renders when the registry changes', async () => {
    function Emergency(): ReactElement {
      const safety = useSafetyKit();
      return <Text testID="emergency">{safety.resolve('emergency').text}</Text>;
    }
    const { ports } = await renderWithPorts(<Emergency />);
    expect(screen.getByTestId('emergency')).toHaveTextContent('555-0110');
    const registry = ports.safety.registry();
    await act(async () => {
      ports.safety.setRegistry({ ...registry, version: 2, regions: { ...registry.regions, GB: registry.regions.GB.map((entry) => (entry.kind === 'emergency' ? { ...entry, call: '555-0199' } : entry)) } });
    });
    expect(screen.getByTestId('emergency')).toHaveTextContent('555-0199');
  });

  it('useSafetyKit re-renders when a support person is added, and returns a new kit object each time', async () => {
    const kits: unknown[] = [];
    function Sos(): ReactElement {
      const safety = useSafetyKit();
      kits.push(safety);
      const person = safety.resolve('support_person', { surface: 'sos' });
      return <Text testID="person">{person.fallback?.type ?? `call ${person.text}`}</Text>;
    }
    const { ports } = await renderWithPorts(<Sos />);
    expect(screen.getByTestId('person')).toHaveTextContent('add_person');
    await act(async () => {
      await ports.stores.content.update((content) => ({ ...content, supporters: [FIXTURE_SUPPORTER] }));
    });
    // 3.3 step 3: [Add a person] returns to the same SOS screen, which now shows the call button.
    expect(screen.getByTestId('person')).toHaveTextContent('call my sister');
    expect(kits[kits.length - 1]).not.toBe(kits[0]);
    expect(kits[kits.length - 1]).not.toBe(ports.safety);
  });

  it('useSafetyKit re-renders when the declared region or a name changes', async () => {
    function Card(): ReactElement {
      const safety = useSafetyKit();
      return <Text testID="card">{`${safety.resolve('emergency').text}|${safety.renderLine('{pet} is here, {{name}}.')}`}</Text>;
    }
    const { ports } = await renderWithPorts(<Card />);
    expect(screen.getByTestId('card')).toHaveTextContent('555-0110|Pebb is here.');
    await act(async () => {
      await ports.ageGate.changeRegion({ country: 'ZZ', subRegion: null });
    });
    expect(screen.getByTestId('card')).toHaveTextContent('your local emergency number|Pebb is here.');
    await act(async () => {
      await ports.stores.settings.update((settings) => ({ ...settings, nickname: 'Sam' }));
      await ports.stores.pet.update((pet) => (pet === null ? pet : { ...pet, name: 'Mossy' }));
    });
    expect(screen.getByTestId('card')).toHaveTextContent('your local emergency number|Mossy is here, Sam.');
  });

  it('useRootGate follows the lock, a pending age re-check and the onboarding stage', async () => {
    function Gate(): ReactElement {
      const { gate, stage } = useRootGate();
      return <Text testID="gate">{`${gate}|${stage}`}</Text>;
    }
    const { ports } = await renderWithPorts(<Gate />);
    expect(screen.getByTestId('gate')).toHaveTextContent('app|done');
    await act(async () => {
      await ports.appLock.setPin('2468');
      ports.appLock.lock();
    });
    expect(screen.getByTestId('gate')).toHaveTextContent('locked|done');
    await act(async () => {
      await ports.appLock.unlockWithPin('2468');
      await ports.commands.recordCrisisCard({ category: 'minor_signal', layer: 'device' });
    });
    expect(screen.getByTestId('gate')).toHaveTextContent('age_recheck|done');
    await act(async () => {
      await ports.data.eraseEverything();
    });
    // After an erase the kept gate still asks for the re-check; without it the user is back at the age gate.
    expect(screen.getByTestId('gate')).toHaveTextContent('age_recheck|age_gate');
  });

  it('useRootGate walks a fresh install through onboarding', async () => {
    function Gate(): ReactElement {
      const { gate, stage } = useRootGate();
      return <Text testID="gate">{`${gate}|${stage}`}</Text>;
    }
    const { ports } = await renderWithPorts(<Gate />, { install: 'fresh' });
    expect(screen.getByTestId('gate')).toHaveTextContent('onboarding|age_gate');
    await act(async () => {
      await ports.ageGate.submitAgeGate({ birth: { year: 1990, month: 1, day: 1 }, country: 'GB', subRegion: null });
      await ports.commands.completeSafetyCheck(GREEN_ANSWERS);
    });
    expect(screen.getByTestId('gate')).toHaveTextContent('onboarding|goal');
    await act(async () => {
      await ports.commands.setGoal({ mode: 'tracking' });
      await ports.commands.startJourney({ lastDrink: { kind: 'undisclosed' } });
      await ports.commands.hatch({ species: 'duskloaf', name: 'Brindle' });
      await ports.commands.checkIn({ forDay: ports.journey.getState().today, answer: null, mood: null, craving: null, note: null });
    });
    expect(screen.getByTestId('gate')).toHaveTextContent('app|done');
    await act(async () => {
      ports.data.status.reset({ ...ports.data.status.get(), hydration: 'recovery' });
    });
    expect(screen.getByTestId('gate')).toHaveTextContent('recovery|done');
  });

  it('useNow gives the clock to render and re-reads it on its interval', async () => {
    jest.useFakeTimers();
    try {
      function Clock(): ReactElement {
        return <Text testID="now">{useNow(60_000)}</Text>;
      }
      const { ports } = await renderWithPorts(<Clock />);
      expect(screen.getByTestId('now')).toHaveTextContent('2027-03-06T20:00:00.000Z');
      ports.clock.advanceMinutes(5);
      expect(screen.getByTestId('now')).toHaveTextContent('2027-03-06T20:00:00.000Z');
      await act(async () => {
        jest.advanceTimersByTime(60_000);
      });
      expect(screen.getByTestId('now')).toHaveTextContent('2027-03-06T20:05:00.000Z');
    } finally {
      jest.useRealTimers();
    }
  });

  it('useDeriveInput follows the log', async () => {
    function Input(): ReactElement {
      const input = useDeriveInput();
      return <Text testID="input">{`${input.events.length}|${input.rolloverHour}`}</Text>;
    }
    const { ports } = await renderWithPorts(<Input />);
    expect(screen.getByTestId('input')).toHaveTextContent(`${ONBOARDED_EVENTS.length}|4`);
    await act(async () => {
      await ports.commands.confirmClock();
    });
    expect(screen.getByTestId('input')).toHaveTextContent(`${ONBOARDED_EVENTS.length + 1}|4`);
  });
});

describe('useHaptics', () => {
  function Buttons(): ReactElement {
    const play = useHaptics();
    return (
      <View>
        <Text testID="reward" onPress={() => play('check_in_reward')}>reward</Text>
        <Text testID="pacer" onPress={() => play('pacer_breath')}>pacer</Text>
      </View>
    );
  }

  it('plays when the settings allow it', async () => {
    const { ports } = await renderWithPorts(<Buttons />);
    await fireEvent.press(screen.getByTestId('reward'));
    await fireEvent.press(screen.getByTestId('pacer'));
    expect(ports.haptics.played).toEqual(['check_in_reward', 'pacer_breath']);
  });

  it('the pacer setting silences only the pacer; the haptics setting silences everything', async () => {
    const { ports } = await renderWithPorts(<Buttons />, { settings: { pacerHaptics: false } });
    await fireEvent.press(screen.getByTestId('reward'));
    await fireEvent.press(screen.getByTestId('pacer'));
    expect(ports.haptics.played).toEqual(['check_in_reward']);
    await act(async () => {
      await ports.stores.settings.update((settings) => ({ ...settings, haptics: false }));
    });
    await fireEvent.press(screen.getByTestId('reward'));
    expect(ports.haptics.played).toEqual(['check_in_reward']);
  });
});

describe('pet renderer slots', () => {
  it('a feature draws the creature without importing the renderer', async () => {
    const onPress = jest.fn();
    function Home(): ReactElement {
      const { pet: rules, clock } = usePorts();
      const pet = usePet() ?? FIXTURE_PET;
      const journey = useJourney();
      const view = rules.buildView({ pet, stage: journey.stage, marks: journey.marks, mood: 'content', theme: 'light', reducedMotion: true });
      const haven = rules.buildHavenView({
        pet, journey, now: clock.now(), tzOffsetMin: 0, country: 'GB', daysAway: null, wayBackLanterns: 0, newDot: false, vignette: null, theme: 'light',
        reducedMotion: true,
      });
      return (
        <HavenSlot view={haven}>
          <PetSlot view={view} onPress={onPress} />
          <PodSlot species={null} warmth={0.25} theme="light" />
        </HavenSlot>
      );
    }
    await renderWithPorts(<Home />);
    const pet = screen.getByTestId(TEST_IDS.pet.canvas);
    expect(pet.props.accessibilityRole).toBe('image');
    expect(pet.props.accessibilityLabel).toBe('Pebb the Cairnlet, stage 1 of 5 (Hatchling), looking content');
    expect(screen.getByTestId(`${TEST_IDS.pet.canvas}-data`)).toHaveTextContent('cairnlet|1|content|0|static');
    expect(screen.getByTestId(`${TEST_IDS.pet.haven}-data`)).toHaveTextContent('door_lantern');
    expect(screen.getByTestId(`${TEST_IDS.pet.pod}-data`)).toHaveTextContent('none|0.25');
    await fireEvent.press(pet);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('without a renderer the slots draw nothing, and the Haven still shows what is inside it', async () => {
    const ports = createFakePorts();
    const view = ports.pet.buildView({ pet: FIXTURE_PET, stage: 1, marks: 0, mood: 'content', theme: 'dark', reducedMotion: false });
    const vignette = { id: 'cairnlet.sweeping', pose: 'content', spot: 2, prop: 'broom', caption: 'Sweeping the ledge.' } as const;
    ports.pet.setVignette(vignette);
    const shown = ports.pet.selectVignette({ species: 'cairnlet', stage: 1, seed: FIXTURE_PET.seed, today: ports.journey.getState().today, timeBucket: 'evening', flags: ports.journey.getState().flags, todayMood: null, nappingUntilTapped: false });
    const haven = ports.pet.buildHavenView({
      pet: FIXTURE_PET, journey: ports.journey.getState(), now: ports.clock.now(), tzOffsetMin: 0, country: 'GB', daysAway: 40, wayBackLanterns: 1, newDot: true,
      vignette: shown, theme: 'dark', reducedMotion: false,
    });
    expect(haven.wildflowers).toBe(true);
    // Beat-2 lanterns, the "something new" dot and the vignette are data in; the Bond level comes from the journey.
    expect(haven).toMatchObject({ wayBackLanterns: 1, newDot: true, vignette, bondLevel: ports.journey.getState().bondLevel });
    expect(ports.pet.selectVignette({ species: 'cairnlet', stage: 1, seed: 1, today: PAUSED.today, timeBucket: 'evening', flags: PAUSED.flags, todayMood: null, nappingUntilTapped: false })).toBeNull();
    await render(
      <PortsProvider ports={ports}>
        <HavenSlot view={haven}>
          <Text testID="inside">inside</Text>
          <PetSlot view={view} />
        </HavenSlot>
      </PortsProvider>
    );
    expect(screen.getByTestId('inside')).toBeTruthy();
    expect(screen.queryByTestId(TEST_IDS.pet.canvas)).toBeNull();
  });
});
