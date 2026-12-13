// The arithmetic under the art: path reading and measuring, colour, the pod and the widget glyphs.
import { PET_CANVAS, SPECIES_ORDER, STAGES } from '@/contracts/constants';
import { addDays } from '@/contracts/schemas/primitives';
import { DAY0 } from '@/contracts/testing/fixtures';

import { contrastRatio, hueOf, isHexColour, mix, parseHex, shiftHue, toHex } from '../colour';
import {
  boxOfPoints, circle, ellipse, fourPointStarPath, num, parsePath, path, pathPoints, pivotScaleAttribute, placePath, polar, rect, rotatedEllipsePath,
  rotatedRectPath, scaleBox, shapeBox, softGlow, tiltedEllipse,
} from '../geometry';
import { buildPodDrawing, clampWarmth, podOutline } from '../pod';
import { FACE_KIT, GOODBYE_CLIP, IDENTITY, IDLE_CLIPS, MAX_FLASHES_PER_SECOND, POSES, restTransformAttribute, SPECIES_MOTION, TOUCH_RESPONSES } from '../rig';
import { buildWidgetGlyph, WIDGET_GLYPH_SHAPES, widgetPoseFor } from '../widget';

describe('geometry', () => {
  it('numbers are written with at most two decimals and never as -0', () => {
    expect(num(1.006)).toBe('1.01');
    expect(num(-0.001)).toBe('0');
    expect(num(100)).toBe('100');
    expect(num(12.3456)).toBe('12.35');
  });

  it('parsePath splits commands and repeated argument groups', () => {
    expect(parsePath('M0 0 L10 0 10 10 Z')).toEqual([
      { cmd: 'M', args: [0, 0] }, { cmd: 'L', args: [10, 0] }, { cmd: 'L', args: [10, 10] }, { cmd: 'Z', args: [] },
    ]);
    expect(parsePath('M-6 0 Q0 -7 6 0')).toEqual([{ cmd: 'M', args: [-6, 0] }, { cmd: 'Q', args: [0, -7, 6, 0] }]);
    expect(() => parsePath('M0 L1 1')).toThrow(TypeError);
  });

  it('placePath moves and scales a face-kit path', () => {
    expect(placePath(FACE_KIT.mouthPaths.smile, 100, 145)).toBe('M94 145 Q100 150 106 145');
    expect(placePath(FACE_KIT.eyePaths.happy, 86, 134, 2)).toBe('M74 134 Q86 120 98 134');
    expect(placePath(FACE_KIT.mouthPaths.big, 0, 0)).toBe('M-8 0 Q0 9 8 0 Z');
    expect(() => placePath('M0 0 A5 5 0 0 1 10 0', 0, 0)).toThrow(TypeError);
  });

  it('measures lines, curves and arcs', () => {
    expect(boxOfPoints(pathPoints('M10 10 L30 10 L30 40 Z'))).toEqual({ minX: 10, minY: 10, maxX: 30, maxY: 40 });
    // A full circle drawn as two arcs measures as the circle.
    const round = boxOfPoints(pathPoints('M60 50 A10 10 0 1 0 40 50 A10 10 0 1 0 60 50 Z'));
    expect(round.minX).toBeCloseTo(40, 1);
    expect(round.maxX).toBeCloseTo(60, 1);
    expect(round.minY).toBeCloseTo(40, 1);
    expect(round.maxY).toBeCloseTo(60, 1);
    // A quadratic's bulge is inside its control point.
    const smile = boxOfPoints(pathPoints('M-6 0 Q0 5 6 0'));
    expect(smile.maxY).toBeCloseTo(2.5, 1);
    // Relative commands, H and V are read too.
    expect(boxOfPoints(pathPoints('M0 0 h10 v5 l-10 0 z'))).toEqual({ minX: 0, minY: 0, maxX: 10, maxY: 5 });
    const cubic = boxOfPoints(pathPoints('M0 0 C0 10 10 10 10 0'));
    expect(cubic.maxY).toBeCloseTo(7.5, 1);
  });

  it('a turned ellipse and a turned rectangle are paths with the right extent', () => {
    const upright = boxOfPoints(pathPoints(rotatedEllipsePath(50, 50, 10, 4, 90)));
    expect(upright.maxX - upright.minX).toBeCloseTo(8, 0);
    expect(upright.maxY - upright.minY).toBeCloseTo(20, 0);
    expect(tiltedEllipse('a', 'detail', 1, 2, 3, 4, 0, { fill: '#000000' }).kind).toBe('ellipse');
    expect(tiltedEllipse('a', 'detail', 1, 2, 3, 4, 10, { fill: '#000000' }).kind).toBe('path');
    const square = boxOfPoints(pathPoints(rotatedRectPath(0, 0, 10, 10, 0, 45)));
    expect(square.maxX).toBeCloseTo(Math.SQRT2 * 5, 1);
    const star = boxOfPoints(pathPoints(fourPointStarPath(20, 20, 5)));
    expect(star).toEqual({ minX: 15, minY: 15, maxX: 25, maxY: 25 });
  });

  it('shapeBox includes the stroke, and the stage scale shrinks a box about the ground centre', () => {
    expect(shapeBox(circle('c', 'detail', 10, 10, 5, { fill: '#000000' }))).toEqual({ minX: 5, minY: 5, maxX: 15, maxY: 15 });
    expect(shapeBox(circle('c', 'detail', 10, 10, 5, { stroke: '#000000', strokeWidth: 2 }))).toEqual({ minX: 4, minY: 4, maxX: 16, maxY: 16 });
    expect(shapeBox(ellipse('e', 'detail', 10, 10, 5, 2, { fill: '#000000' }))).toEqual({ minX: 5, minY: 8, maxX: 15, maxY: 12 });
    expect(shapeBox(rect('r', 'detail', 0, 0, 10, 4, 1, { fill: '#000000' }))).toEqual({ minX: 0, minY: 0, maxX: 10, maxY: 4 });
    expect(shapeBox(path('p', 'detail', 'M0 0 L10 0', { stroke: '#000000', strokeWidth: 4 }))).toEqual({ minX: -2, minY: -2, maxX: 12, maxY: 2 });
    const half = { pivot: PET_CANVAS.pivot, scaleX: 0.5, scaleY: 0.5 };
    expect(scaleBox({ minX: 0, minY: 70, maxX: 200, maxY: 170 }, half)).toEqual({ minX: 50, minY: 120, maxX: 150, maxY: 170 });
    expect(pivotScaleAttribute(half)).toBe('translate(100 170) scale(0.5000 0.5000) translate(-100 -170)');
    expect(polar({ x: 100, y: 100 }, 10, 270).y).toBeCloseTo(90, 6);
    expect(polar({ x: 100, y: 100 }, 10, 0).x).toBeCloseTo(110, 6);
  });

  it('a soft glow is a circle filled with a gradient that fades to nothing', () => {
    const glow = softGlow('g', 'id-1', 10, 20, 30, '#FFE08A', 0.5);
    expect(glow.shape).toMatchObject({ kind: 'circle', cx: 10, cy: 20, r: 30, fill: 'url(#id-1)' });
    expect(glow.def).toMatchObject({ kind: 'radial', id: 'id-1', cx: 10, cy: 20, r: 30 });
    expect(glow.def.stops[0].opacity).toBe(0.5);
    expect(glow.def.stops[glow.def.stops.length - 1].opacity).toBe(0);
  });
});

describe('colour', () => {
  it('reads and writes #RRGGBB', () => {
    expect(parseHex('#1E2233')).toEqual({ r: 30, g: 34, b: 51 });
    expect(toHex({ r: 30, g: 34, b: 51 })).toBe('#1E2233');
    expect(isHexColour('#abcdef')).toBe(true);
    expect(isHexColour('url(#x)')).toBe(false);
    expect(() => parseHex('teal')).toThrow(TypeError);
    expect(mix('#000000', '#FFFFFF', 0.5)).toBe('#808080');
    expect(mix('#102030', '#FFFFFF', 0)).toBe('#102030');
  });

  it('turns hue and keeps lightness', () => {
    expect(shiftHue('#E6C65C', 0)).toBe('#E6C65C');
    expect(hueOf('#FF0000')).toBe(0);
    expect(hueOf('#00FF00')).toBe(120);
    expect(shiftHue('#FF0000', 120)).toBe('#00FF00');
    expect(shiftHue('#FF0000', -120)).toBe('#0000FF');
    // A grey has no hue to turn.
    expect(shiftHue('#808080', 8)).toBe('#808080');
    // A small turn changes contrast only a little.
    expect(Math.abs(contrastRatio(shiftHue('#2F7F86', 8), '#FBF6EE') - contrastRatio('#2F7F86', '#FBF6EE'))).toBeLessThan(1);
  });
});

describe('rig data (4.1, 4.2)', () => {
  it('the motion table carries the spec numbers', () => {
    expect(POSES.content.motion).toEqual({ kind: 'bob', amplitude: 2.5, periodMs: 2800, blink: { closedMs: 180, everyMs: [3000, 6000] }, zEveryMs: null });
    expect(POSES.joyful.motion).toEqual({ kind: 'hops', count: 2, height: 14, hopMs: 320, squash: { scaleX: 1.08, scaleY: 0.92, ms: 80 } });
    expect(POSES.sleepy.motion).toEqual({ kind: 'bob', amplitude: 1.5, periodMs: 4500, blink: null, zEveryMs: 3000 });
    expect(POSES.concerned_loving.motion).toEqual({ kind: 'lean', scale: 1.03, rotate: 4, bobAmplitude: 1.25, periodMs: 2800 });
    expect(POSES.proud.motion).toEqual({ kind: 'swell', bodyScaleX: 1.05, faceRaise: 2 });
    expect(POSES.playful.motion).toEqual({ kind: 'wiggle', rotate: 6, stepMs: 400, thenFlourish: true });
    expect(POSES.listening.motion).toEqual({ kind: 'tilt', rotate: 8, signatureRaise: 3 });
    expect(POSES.calm_breathing.motion).toEqual({ kind: 'breathe', scaleX: 1.06, scaleY: 1.1, inMs: 4000, outMs: 6000 });
    expect(POSES.celebrating.motion).toEqual({ kind: 'jump', height: 22, wiggleDegrees: 8, wiggles: 3, durationMs: 720, confetti: { count: 16, ms: 1200 }, then: 'joyful' });
    expect(SPECIES_MOTION.cairnlet).toEqual({ flourish: { kind: 'wobble', rotate: 5, times: 2 }, breathing: { signatureRaise: 4 }, joyfulHops: 2 });
    expect(SPECIES_MOTION.lullmere).toEqual({ flourish: { kind: 'fold', scaleX: 0.6 }, breathing: { signatureScaleY: 1.08 }, joyfulHops: 2 });
    expect(SPECIES_MOTION.duskloaf).toEqual({ flourish: { kind: 'thump', rotate: 6, slowBlinkFirst: true }, breathing: null, joyfulHops: 1 });
  });

  it('the static pose table is the spec\'s: eyes, mouth and fx per state', () => {
    const table = Object.fromEntries(Object.entries(POSES).map(([mood, pose]) => [mood, `${pose.eyes}/${pose.mouth}/${pose.fx}`]));
    expect(table).toEqual({
      content: 'open/smile/none', joyful: 'happy/big/none', sleepy: 'sleep/flat/z', concerned_loving: 'soft/o/none', proud: 'happy/smile/sparkle',
      playful: 'happy/big/none', listening: 'open/flat/none', calm_breathing: 'half/smile/none', celebrating: 'happy/big/sparkles',
    });
    expect(restTransformAttribute({ translateX: 0, translateY: 3, rotate: 8, scaleX: 1, scaleY: 1 })).toBe('translate(0 3) rotate(8 100 170) translate(100 170) scale(1 1) translate(-100 -170)');
  });
});

describe('clips: touch responses, idle animations, goodbye (4.8, 4.10)', () => {
  const clips = [...SPECIES_ORDER.flatMap((species) => [...TOUCH_RESPONSES[species]]), IDLE_CLIPS.stretch, IDLE_CLIPS.hum, GOODBYE_CLIP];

  it('4.10 touch: two responses per species, the first being the species flourish of 4.2', () => {
    for (const species of SPECIES_ORDER) expect(TOUCH_RESPONSES[species]).toHaveLength(2);
    expect(new Set(clips.map((clip) => clip.id)).size).toBe(clips.length);
    const peak = (clipIndex: 0 | 1, species: 'cairnlet' | 'lullmere' | 'duskloaf', key: 'rotate' | 'scaleX'): number[] =>
      TOUCH_RESPONSES[species][clipIndex].steps.map((step) => step.signature?.[key]).filter((value): value is number => value !== undefined);
    expect(peak(0, 'cairnlet', 'rotate')).toEqual([5, -5, 5, -5]);
    expect(Math.min(...peak(0, 'lullmere', 'scaleX'))).toBe(0.6);
    expect(Math.max(...peak(0, 'duskloaf', 'rotate'))).toBe(6);
  });

  it('every clip moves transforms only, stays small, is short, and ends back at rest', () => {
    for (const clip of clips) {
      let total = 0;
      for (const step of clip.steps) {
        // No step is quicker than a tenth of a second, and no clip changes opacity: nothing can flash (4.1).
        expect(step.ms).toBeGreaterThanOrEqual(100);
        expect(Object.keys(step).every((key) => ['ms', 'root', 'signature', 'face'].includes(key))).toBe(true);
        total += step.ms;
        for (const layer of ['root', 'signature', 'face'] as const) {
          const target = { ...IDENTITY, ...step[layer] };
          expect(Object.keys(target).sort()).toEqual(['rotate', 'scaleX', 'scaleY', 'translateX', 'translateY']);
          expect(Math.abs(target.rotate)).toBeLessThanOrEqual(8);
          expect(Math.abs(target.translateY)).toBeLessThanOrEqual(8);
          expect(target.scaleX).toBeGreaterThanOrEqual(0.6);
          expect(target.scaleX).toBeLessThanOrEqual(1.1);
          expect(target.scaleY).toBeGreaterThanOrEqual(0.9);
          expect(target.scaleY).toBeLessThanOrEqual(1.1);
        }
      }
      // The last step names nothing: everything is back at rest.
      const last = clip.steps[clip.steps.length - 1];
      expect(Object.keys(last)).toEqual(['ms']);
      expect(total).toBeLessThanOrEqual(4000);
    }
    expect(MAX_FLASHES_PER_SECOND).toBe(3);
  });
});

describe('pod (3.1)', () => {
  it('one outline per species and a neutral one; the silhouette warms from cool to warm', () => {
    expect(podOutline(null).hint).toBeNull();
    const outlines = new Set([podOutline(null).outline, ...SPECIES_ORDER.map((species) => podOutline(species).outline)]);
    expect(outlines.size).toBe(4);
    for (const theme of ['light', 'dark'] as const) {
      for (const species of [null, ...SPECIES_ORDER]) {
        const cool = buildPodDrawing({ species, warmth: 0, theme });
        const warm = buildPodDrawing({ species, warmth: 1, theme });
        expect(cool.colour).not.toBe(warm.colour);
        expect(parseHex(warm.colour).r).toBeGreaterThan(parseHex(cool.colour).r);
        // The glow appears with the first answer and grows.
        expect(cool.shapes.some((shape) => shape.part === 'pod-glow')).toBe(false);
        expect(warm.shapes.some((shape) => shape.part === 'pod-glow')).toBe(true);
        for (const pod of [cool, warm, buildPodDrawing({ species, warmth: 0.4, theme })]) {
          expect(pod.bounds.minX).toBeGreaterThanOrEqual(0);
          expect(pod.bounds.minY).toBeGreaterThanOrEqual(0);
          expect(pod.bounds.maxX).toBeLessThanOrEqual(200);
          expect(pod.bounds.maxY).toBeLessThanOrEqual(200);
          const silhouette = pod.shapes.filter((shape) => shape.role === 'silhouette');
          expect(silhouette.length).toBe(species === null ? 1 : 2);
          expect(silhouette.every((shape) => shape.fill === pod.colour)).toBe(true);
          const gradients = new Set(pod.defs.map((def) => `url(#${def.id})`));
          for (const shape of pod.shapes) if (shape.fill !== undefined && shape.fill.startsWith('url')) expect(gradients.has(shape.fill)).toBe(true);
        }
        expect(JSON.stringify(buildPodDrawing({ species, warmth: 0.25, theme }))).toBe(JSON.stringify(buildPodDrawing({ species, warmth: 0.25, theme })));
      }
    }
    expect(clampWarmth(-1)).toBe(0);
    expect(clampWarmth(3)).toBe(1);
    expect(clampWarmth(Number.NaN)).toBe(0);
    expect(buildPodDrawing({ species: 'cairnlet', warmth: 9, theme: 'light' }).colour).toBe(buildPodDrawing({ species: 'cairnlet', warmth: 1, theme: 'light' }).colour);
  });
});

describe('widget glyphs (12.10)', () => {
  it('each species has a glyph of three to six basic shapes per stage, awake and asleep, inside the viewBox', () => {
    for (const species of SPECIES_ORDER) {
      for (const stage of STAGES) {
        for (const pose of ['awake', 'asleep'] as const) {
          for (const theme of ['light', 'dark'] as const) {
            const glyph = buildWidgetGlyph({ species, stage, theme, pose });
            expect(glyph.shapes.length).toBeGreaterThanOrEqual(WIDGET_GLYPH_SHAPES.min);
            expect(glyph.shapes.length).toBeLessThanOrEqual(WIDGET_GLYPH_SHAPES.max);
            for (const shape of glyph.shapes) {
              expect(['ellipse', 'roundedRect']).toContain(shape.kind);
              expect(shape.fill).toMatch(/^#[0-9A-F]{6}$/);
            }
            expect(glyph.bounds.minX).toBeGreaterThanOrEqual(0);
            expect(glyph.bounds.minY).toBeGreaterThanOrEqual(0);
            expect(glyph.bounds.maxX).toBeLessThanOrEqual(200);
            expect(glyph.bounds.maxY).toBeLessThanOrEqual(200);
          }
        }
        expect(buildWidgetGlyph({ species, stage, theme: 'light', pose: 'awake' }).shapes).not.toEqual(buildWidgetGlyph({ species, stage, theme: 'light', pose: 'asleep' }).shapes);
      }
      // The glyph grows with the stage, like the creature.
      const widths = STAGES.map((stage) => {
        const { bounds } = buildWidgetGlyph({ species, stage, theme: 'light', pose: 'awake' });
        return bounds.maxX - bounds.minX;
      });
      for (let i = 1; i < widths.length; i += 1) expect(widths[i]).toBeGreaterThan(widths[i - 1]);
    }
  });

  it('the timeline pose is chosen by date seed: asleep at night, awake by day, and some evenings asleep', () => {
    let sleepyEvenings = 0;
    for (let d = 0; d < 90; d += 1) {
      const day = addDays(DAY0, d);
      expect(widgetPoseFor({ seed: 5, day, timeBucket: 'night' })).toBe('asleep');
      expect(widgetPoseFor({ seed: 5, day, timeBucket: 'morning' })).toBe('awake');
      expect(widgetPoseFor({ seed: 5, day, timeBucket: 'afternoon' })).toBe('awake');
      expect(widgetPoseFor({ seed: 5, day, timeBucket: 'evening' })).toBe(widgetPoseFor({ seed: 5, day, timeBucket: 'evening' }));
      if (widgetPoseFor({ seed: 5, day, timeBucket: 'evening' }) === 'asleep') sleepyEvenings += 1;
    }
    expect(sleepyEvenings).toBeGreaterThan(10);
    expect(sleepyEvenings).toBeLessThan(55);
  });
});
