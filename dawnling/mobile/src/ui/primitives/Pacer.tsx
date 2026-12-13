// The breathing pacer (spec 3.3: 4 s in, 6 s out). With motion allowed a disc grows and shrinks and the
// phase word changes with it; when motion is calmed (OS reduce-motion, "calm visuals", an E2E build) nothing
// moves and a text countdown runs under the word instead (12.8 rule 2). The phase is always in words.
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { View } from 'react-native';
import Animated, { Easing, ReduceMotion, cancelAnimation, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { PACER } from '@/contracts/constants';
import { TEST_IDS } from '@/contracts/testIds';

import { useCalm, useTheme } from '../theme/ThemeProvider';
import { AppText } from './AppText';

export type PacerPhase = 'in' | 'out';

export interface PacerMoment {
  phase: PacerPhase;
  /** Whole seconds left in the phase, counting down to 1. */
  remaining: number;
  /** Seconds into the current phase, from 0. */
  into: number;
}

/** Where a breath cycle is after `elapsedSeconds` whole seconds. Pure. */
export function pacerAt(elapsedSeconds: number, inSeconds: number = PACER.inSeconds, outSeconds: number = PACER.outSeconds): PacerMoment {
  const cycle = inSeconds + outSeconds;
  const position = ((Math.floor(elapsedSeconds) % cycle) + cycle) % cycle;
  if (position < inSeconds) return { phase: 'in', remaining: inSeconds - position, into: position };
  return { phase: 'out', remaining: cycle - position, into: position - inSeconds };
}

const SMALL = 0.6;
const EASE = Easing.inOut(Easing.sin);

export interface PacerProps {
  /** The words for the two phases, from the screen's copy ("Breathe in", "Breathe out"). */
  inLabel: string;
  outLabel: string;
  inSeconds?: number;
  outSeconds?: number;
  /** false holds the pacer at the start of a breath. Default true: it is already running when the screen opens. */
  running?: boolean;
  /** Called at the start of every phase (the screen plays the pacer haptic here). */
  onPhase?: (phase: PacerPhase) => void;
  /** Diameter of the disc at full size, in dp. Default 168. */
  size?: number;
  /** Default `TEST_IDS.sos.pacer` and `TEST_IDS.sos.pacerText`. */
  testID?: string;
  textTestID?: string;
}

export function Pacer({
  inLabel, outLabel, inSeconds = PACER.inSeconds, outSeconds = PACER.outSeconds, running = true, onPhase, size = 168,
  testID = TEST_IDS.sos.pacer, textTestID = TEST_IDS.sos.pacerText,
}: PacerProps): ReactElement {
  const theme = useTheme();
  const calm = useCalm();
  const [elapsed, setElapsed] = useState(0);
  const scale = useSharedValue(calm ? 1 : SMALL);

  useEffect(() => {
    if (!running) return undefined;
    const timer = setInterval(() => setElapsed((seconds) => seconds + 1), 1000);
    return () => clearInterval(timer);
  }, [running]);

  const { phase, remaining } = pacerAt(elapsed, inSeconds, outSeconds);

  useEffect(() => {
    if (running) onPhase?.(phase);
    // The phase word, not the handler's identity, is what starts a breath.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, running]);

  useEffect(() => {
    if (calm || !running) {
      cancelAnimation(scale);
      scale.set(calm ? 1 : SMALL);
      return undefined;
    }
    const seconds = phase === 'in' ? inSeconds : outSeconds;
    // ReduceMotion.Never: whether anything may move is decided above, by `calm`, not by Reanimated's own
    // load-time reading of the OS setting (which would jump the disc to its end value instead).
    scale.set(withTiming(phase === 'in' ? 1 : SMALL, { duration: seconds * 1000, easing: EASE, reduceMotion: ReduceMotion.Never }));
    return () => cancelAnimation(scale);
  }, [calm, running, phase, inSeconds, outSeconds, scale]);

  const discStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  const label = phase === 'in' ? inLabel : outLabel;

  return (
    <View testID={testID} style={{ alignItems: 'center', gap: theme.spacing.md }}>
      <View aria-hidden style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ position: 'absolute', width: size, height: size, borderRadius: size / 2, borderWidth: 2, borderColor: theme.derived.track }} />
        <Animated.View style={[{ width: size, height: size, borderRadius: size / 2, backgroundColor: theme.colors.sos, opacity: 0.85 }, discStyle]} />
      </View>
      <View testID={textTestID} style={{ alignItems: 'center' }}>
        <AppText variant="heading" align="center" accessibilityLiveRegion="polite">
          {label}
        </AppText>
        {calm ? (
          <AppText variant="hero" align="center">
            {String(remaining)}
          </AppText>
        ) : null}
      </View>
    </View>
  );
}
