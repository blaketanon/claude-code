// /dev/spike: the wave-0 pet-rig spike (spec 4.1 and 14.3).
//
// It proves the layering rule the pet renderer is built on: the creature is five absolutely-positioned,
// same-size Animated.View wrappers (back, body, signature, face, fx), each holding ONE static
// <Svg viewBox="0 0 200 200">. Only `transform` and `opacity` on those wrappers are animated, with
// Reanimated shared values. No SVG prop is ever animated. A pose change is a discrete swap of the static
// face (and fx) content behind a 200 ms opacity fade.
//
// Every pose has a static form, used when the build was exported with EXPO_PUBLIC_E2E=1 or when the
// operating system asks for reduced motion. In those modes no animation is started at all.
//
// The drawing is a simplified draft of the Cairnlet at stage 3. The real geometry, species and stages
// belong to the pet renderer (`src/pet`, shown at /dev/rig); nothing here is imported by the app.
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Ellipse, G, Path } from 'react-native-svg';

const E2E = process.env.EXPO_PUBLIC_E2E === '1';

/** Edge of the square pet canvas in dp, and the dp length of one viewBox unit. */
const CANVAS = 280;
const UNIT = CANVAS / 200;

/** The ground centre (100,170) of the viewBox as a transform origin, so squash and tilt pivot on the ground. */
const GROUND_ORIGIN = '50% 85%';

const POSES = ['content', 'joyful', 'sleepy'] as const;
type PoseId = (typeof POSES)[number];
type EyeVariant = 'open' | 'happy' | 'sleep';
type MouthVariant = 'smile' | 'big' | 'flat';

const POSE: Record<PoseId, { eyes: EyeVariant; mouth: MouthVariant; fx: 'none' | 'z'; restY: number; mood: string }> = {
  content: { eyes: 'open', mouth: 'smile', fx: 'none', restY: 0, mood: 'content' },
  joyful: { eyes: 'happy', mouth: 'big', fx: 'none', restY: 0, mood: 'joyful' },
  sleepy: { eyes: 'sleep', mouth: 'flat', fx: 'z', restY: 3, mood: 'sleepy' },
};

// Draft Cairnlet palette (spec 4.2).
const C = {
  body: '#9AA3AE',
  belly: '#C9CFD6',
  outline: '#5C6672',
  stoneDark: '#7B8591',
  stoneLight: '#B4BCC6',
  moss: '#4E7A3C',
  mossLight: '#8DB86B',
  accent: '#E6C65C',
  features: '#2E3440',
  cheeks: '#E8A6A0',
};

const SINE = Easing.inOut(Easing.sin);
/** Half of the 200 ms pose fade. It still plays under reduced motion, which keeps fades (spec 12.8). */
const FADE_MS = 100;
const FADE = { duration: FADE_MS, reduceMotion: ReduceMotion.Never };

// ---------------------------------------------------------------------------------------------------
// Static drawings: one <Svg> per layer. Nothing in here is animated.
// ---------------------------------------------------------------------------------------------------

/** Stage 3 is drawn at 0.86 about the ground centre (100,170). */
function Stage({ children }: { children: ReactNode }) {
  return <G transform="translate(100 170) scale(0.86) translate(-100 -170)">{children}</G>;
}

function Layer({ children }: { children?: ReactNode }) {
  return (
    <Svg width={CANVAS} height={CANVAS} viewBox="0 0 200 200">
      {children}
    </Svg>
  );
}

const outline = { stroke: C.outline, strokeWidth: 3, strokeLinejoin: 'round' as const };
const line = { stroke: C.features, strokeWidth: 2, strokeLinecap: 'round' as const, fill: 'none' };

function BackArt() {
  return <Ellipse cx={100} cy={176} rx={44} ry={7} fill="#000000" opacity={0.12} />;
}

function BodyArt() {
  return (
    <Stage>
      <Ellipse cx={80} cy={167} rx={10} ry={6} fill={C.stoneDark} {...outline} />
      <Ellipse cx={120} cy={167} rx={10} ry={6} fill={C.stoneDark} {...outline} />
      <Ellipse cx={56} cy={134} rx={7} ry={10} fill={C.body} {...outline} />
      <Ellipse cx={144} cy={134} rx={7} ry={10} fill={C.body} {...outline} />
      <Path
        d="M75 166 L125 166 C140 166 146 150 146 130 A46 38 0 0 0 54 130 C54 150 60 166 75 166 Z"
        fill={C.body}
        {...outline}
      />
      <Ellipse cx={100} cy={142} rx={26} ry={18} fill={C.belly} />
      <Path
        d="M56.4 118 A46 38 0 0 1 143.6 118 Q134.9 125 126.2 118 Q117.4 125 108.7 118 Q100 125 91.3 118 Q82.6 125 73.8 118 Q65.1 125 56.4 118 Z"
        fill={C.moss}
        {...outline}
      />
      <Ellipse cx={82} cy={103} rx={7} ry={3} fill={C.mossLight} />
      <Ellipse cx={119} cy={107} rx={6} ry={3} fill={C.mossLight} />
      {[
        [64, 122],
        [73, 116],
        [82, 112],
        [91, 110],
        [100, 109],
        [109, 110],
        [118, 112],
        [127, 116],
        [136, 122],
      ].map(([cx, cy]) => (
        <Circle key={cx} cx={cx} cy={cy} r={2.5} fill={C.accent} />
      ))}
    </Stage>
  );
}

function SignatureArt() {
  return (
    <Stage>
      <Ellipse cx={102} cy={88} rx={16} ry={8} fill={C.stoneDark} {...outline} />
      <Ellipse cx={98} cy={75} rx={13} ry={7} fill={C.stoneLight} {...outline} />
    </Stage>
  );
}

function Eye({ x, variant }: { x: number; variant: EyeVariant }) {
  return (
    <G transform={`translate(${x} 133)`}>
      {variant === 'open' ? (
        <>
          <Ellipse cx={0} cy={0} rx={6} ry={8} fill={C.features} />
          <Circle cx={-2} cy={-3} r={2} fill="#FFFFFF" />
        </>
      ) : (
        <Path d={variant === 'happy' ? 'M-6 0 Q0 -7 6 0' : 'M-6 0 Q0 5 6 0'} {...line} strokeWidth={2.5} />
      )}
    </G>
  );
}

function FaceArt({ eyes, mouth }: { eyes: EyeVariant; mouth: MouthVariant }) {
  return (
    <Stage>
      <Ellipse cx={75} cy={143} rx={7} ry={4} fill={C.cheeks} opacity={0.5} />
      <Ellipse cx={125} cy={143} rx={7} ry={4} fill={C.cheeks} opacity={0.5} />
      <Eye x={86} variant={eyes} />
      <Eye x={114} variant={eyes} />
      <G transform="translate(100 146)">
        {mouth === 'smile' ? <Path d="M-6 0 Q0 5 6 0" {...line} /> : null}
        {mouth === 'big' ? <Path d="M-8 0 Q0 9 8 0 Z" {...line} fill={C.features} strokeLinejoin="round" /> : null}
        {mouth === 'flat' ? <Path d="M-5 0 L5 0" {...line} /> : null}
      </G>
    </Stage>
  );
}

/** The sleepy "z", drawn as a path so that it does not depend on a font. */
function FxArt({ fx }: { fx: 'none' | 'z' }) {
  return fx === 'z' ? <Path d="M136 78 H146 L136 90 H146" {...line} strokeWidth={2.5} strokeLinejoin="round" /> : null;
}

// ---------------------------------------------------------------------------------------------------
// The rig
// ---------------------------------------------------------------------------------------------------

export default function PetRigSpike() {
  const reducedMotion = useReducedMotion();
  const frozen = E2E || reducedMotion;
  const motionMode = E2E ? 'static-e2e' : reducedMotion ? 'static-reduced-motion' : 'animated';

  const [pose, setPose] = useState<PoseId>('content');
  const swapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Shared values are read and written with get() and set(), which the React Compiler accepts.
  const rootY = useSharedValue(0);
  const squashX = useSharedValue(1);
  const squashY = useSharedValue(1);
  const swapOpacity = useSharedValue(1);
  const fxY = useSharedValue(0);
  const fxOpacity = useSharedValue(1);

  useEffect(() => {
    const rest = POSE[pose].restY * UNIT;
    for (const value of [rootY, squashX, squashY, fxY, fxOpacity]) cancelAnimation(value);
    rootY.set(rest);
    squashX.set(1);
    squashY.set(1);
    fxY.set(0);
    fxOpacity.set(1);
    if (frozen) return;

    if (pose === 'content') {
      // Bob ±2.5 units, period 2.8 s.
      rootY.set(-2.5 * UNIT);
      rootY.set(withRepeat(withTiming(2.5 * UNIT, { duration: 1400, easing: SINE }), -1, true));
    } else if (pose === 'joyful') {
      // Two hops of 14 units (320 ms each), each landing in an 80 ms squash; repeated here so it can be seen.
      const hop = () =>
        withSequence(
          withTiming(-14 * UNIT, { duration: 160, easing: Easing.out(Easing.quad) }),
          withTiming(0, { duration: 160, easing: Easing.in(Easing.quad) })
        );
      const squash = (to: number) =>
        withSequence(withDelay(320, withTiming(to, { duration: 40 })), withTiming(1, { duration: 40 }));
      rootY.set(withRepeat(withSequence(hop(), withDelay(80, hop()), withDelay(1280, withTiming(0, { duration: 0 }))), -1));
      squashX.set(withRepeat(withSequence(squash(1.08), squash(1.08), withDelay(1200, withTiming(1, { duration: 0 }))), -1));
      squashY.set(withRepeat(withSequence(squash(0.92), squash(0.92), withDelay(1200, withTiming(1, { duration: 0 }))), -1));
    } else {
      // Lowered 3 units, bob ±1.5 units over 4.5 s, and a "z" that drifts up every 3 s.
      rootY.set(rest - 1.5 * UNIT);
      rootY.set(withRepeat(withTiming(rest + 1.5 * UNIT, { duration: 2250, easing: SINE }), -1, true));
      fxY.set(withRepeat(withTiming(-18 * UNIT, { duration: 3000, easing: Easing.out(Easing.quad) }), -1));
      fxOpacity.set(withRepeat(withTiming(0, { duration: 3000, easing: Easing.in(Easing.quad) }), -1));
    }
  }, [pose, frozen, rootY, squashX, squashY, fxY, fxOpacity]);

  useEffect(
    () => () => {
      if (swapTimer.current) clearTimeout(swapTimer.current);
    },
    []
  );

  function choosePose(next: PoseId) {
    if (swapTimer.current) clearTimeout(swapTimer.current);
    if (E2E) {
      // Under e2e a swap is immediate, so a screenshot taken right after a tap is already final.
      setPose(next);
      return;
    }
    swapOpacity.set(withTiming(0, FADE));
    swapTimer.current = setTimeout(() => {
      setPose(next);
      swapOpacity.set(withTiming(1, FADE));
    }, FADE_MS);
  }

  const rootStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: rootY.get() }, { scaleX: squashX.get() }, { scaleY: squashY.get() }],
  }));
  const faceStyle = useAnimatedStyle(() => ({
    opacity: swapOpacity.get(),
    transform: [{ translateY: rootY.get() }, { scaleX: squashX.get() }, { scaleY: squashY.get() }],
  }));
  const fxStyle = useAnimatedStyle(() => ({
    opacity: swapOpacity.get() * fxOpacity.get(),
    transform: [{ translateY: rootY.get() + fxY.get() }],
  }));

  const current = POSE[pose];

  return (
    <View style={styles.screen}>
      <Text style={styles.title}>Pet rig spike</Text>

      <View
        testID="spike-pet"
        role="img"
        aria-label={`Pebb the Cairnlet, stage 3 of 5 (Finder), looking ${current.mood}`}
        style={styles.canvas}
      >
        <Animated.View testID="spike-layer-back" style={styles.layer}>
          <Layer>
            <BackArt />
          </Layer>
        </Animated.View>
        <Animated.View testID="spike-layer-body" style={[styles.layer, rootStyle]}>
          <Layer>
            <BodyArt />
          </Layer>
        </Animated.View>
        <Animated.View testID="spike-layer-signature" style={[styles.layer, rootStyle]}>
          <Layer>
            <SignatureArt />
          </Layer>
        </Animated.View>
        <Animated.View testID="spike-layer-face" style={[styles.layer, faceStyle]}>
          <Layer>
            <FaceArt eyes={current.eyes} mouth={current.mouth} />
          </Layer>
        </Animated.View>
        <Animated.View testID="spike-layer-fx" style={[styles.layer, fxStyle]}>
          <Layer>
            <FxArt fx={current.fx} />
          </Layer>
        </Animated.View>
      </View>

      <Text testID="spike-pose-label" style={styles.label}>
        Looking {current.mood}
      </Text>
      <Text testID="spike-motion-mode" style={styles.note}>
        {motionMode}
      </Text>

      <View style={styles.row}>
        {POSES.map((id) => (
          <Pressable
            key={id}
            testID={`spike-pose-${id}`}
            role="button"
            aria-pressed={pose === id}
            onPress={() => choosePose(id)}
            style={[styles.button, pose === id && styles.buttonOn]}
          >
            <Text style={[styles.buttonText, pose === id && styles.buttonTextOn]}>{id}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', backgroundColor: '#FBF6EE', padding: 24, gap: 12 },
  title: { fontSize: 20, lineHeight: 28, color: '#2A2D3A' },
  canvas: { width: CANVAS, height: CANVAS },
  layer: { position: 'absolute', left: 0, top: 0, width: CANVAS, height: CANVAS, transformOrigin: GROUND_ORIGIN },
  label: { fontSize: 17, lineHeight: 24, color: '#2A2D3A' },
  note: { fontSize: 15, lineHeight: 21, color: '#5A5F6E' },
  row: { flexDirection: 'row', gap: 8 },
  button: {
    minWidth: 88,
    minHeight: 48,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: '#1F6F6B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonOn: { backgroundColor: '#1F6F6B' },
  buttonText: { fontSize: 15, lineHeight: 21, color: '#1F6F6B' },
  buttonTextOn: { color: '#FFFFFF' },
});
