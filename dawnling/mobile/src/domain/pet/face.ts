// The `face` and `fx` layers: the shared face kit of spec 4.1 drawn for one species, stage and mood.
// A pose change is a discrete swap of this layer's content, so nothing here is ever animated.
// Pure: no react, react-native or expo import.
import type { PetMood } from '@/contracts/types';

import type { Point, Shape } from './geometry';
import { circle, ellipse, fourPointStarPath, num, path, placePath } from './geometry';
import type { EyeVariant, FxKind, MouthVariant } from './rig';
import { FACE_KIT, POSES } from './rig';
import type { DrawContext, FaceSpec, StageGeometry } from './species/types';

/** The eye variant actually drawn: the pose table, the species' own substitutions, then a blink. */
export function eyesFor(spec: FaceSpec, mood: PetMood, blink: boolean): EyeVariant {
  const eyes = spec.eyesByMood[mood] ?? POSES[mood].eyes;
  // A blink swaps an open eye to `sleep` for a moment (4.1 `content`); closed and smiling eyes do not blink.
  if (blink && (eyes === 'open' || eyes === 'half' || eyes === 'soft')) return 'sleep';
  return eyes;
}

export function mouthFor(spec: FaceSpec, mood: PetMood): MouthVariant {
  return spec.mouthByMood[mood] ?? POSES[mood].mouth;
}

function eye(spec: FaceSpec, variant: EyeVariant, mood: PetMood, side: -1 | 1, ctx: DrawContext): Shape[] {
  const name = side === -1 ? 'left' : 'right';
  const x = spec.centre.x + (side * spec.eyeGap) / 2;
  const y = spec.centre.y;
  const k = spec.eyeScale;
  const arc = { stroke: spec.lineColour, strokeWidth: ctx.line(2.6), strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  if (variant === 'happy') return [path(`eye-${name}`, 'feature', placePath(FACE_KIT.eyePaths.happy, x, y + 2.4 * k, k), arc)];
  if (variant === 'sleep') return [path(`eye-${name}`, 'feature', placePath(FACE_KIT.eyePaths.sleep, x, y + 0.6 * k, k), arc)];

  const shapes: Shape[] = [ellipse(`eye-${name}`, 'feature', x, y, spec.eyeRx, spec.eyeRy, { fill: spec.eyeColour })];
  if (spec.pupil !== null) shapes.push(ellipse(`eye-${name}-pupil`, 'feature', x, y + spec.eyeRy * 0.04, spec.pupil.rx, spec.pupil.ry, { fill: spec.pupil.colour }));
  const highlight = FACE_KIT.eye.highlight;
  const glint = circle(`eye-${name}-glint`, 'feature', x + highlight.dx * k, y + highlight.dy * k, highlight.r * k, { fill: spec.highlight });
  const lidOver = (cover: number, arch: number): Shape[] => {
    const lidY = y - spec.eyeRy + cover * 2 * spec.eyeRy;
    const rx = spec.eyeRx + 0.7;
    const ry = spec.eyeRy + 0.7;
    const half = rx * Math.sqrt(Math.max(0, 1 - ((lidY - y) / ry) ** 2));
    const lid: Shape[] = [
      path(`eye-${name}-lid`, 'feature', `M${num(x - half)} ${num(lidY)} A${num(rx)} ${num(ry)} 0 ${cover > 0.5 ? 1 : 0} 1 ${num(x + half)} ${num(lidY)} Q${num(x)} ${num(lidY - arch * 2)} ${num(x - half)} ${num(lidY)} Z`, { fill: spec.lidColour }),
    ];
    if (spec.lidLine !== null) {
      lid.push(path(`eye-${name}-lid-line`, 'feature', `M${num(x + half + 0.6)} ${num(lidY)} Q${num(x)} ${num(lidY - arch * 2)} ${num(x - half - 0.6)} ${num(lidY)}`, { stroke: spec.lidLine, strokeWidth: ctx.line(1.5), strokeLinecap: 'round' }));
    }
    return lid;
  };
  if (variant === 'half') {
    // A lid over the top of the open eye; the glint moves below it.
    const { cover, arch } = spec.lidByMood[mood] ?? spec.lid;
    const lidY = y - spec.eyeRy + cover * 2 * spec.eyeRy;
    shapes.push(...lidOver(cover, arch));
    if (arch >= 0) shapes.push(circle(`eye-${name}-glint`, 'feature', x + highlight.dx * k, Math.min(y + spec.eyeRy * 0.45, lidY + highlight.r * k * 1.2), highlight.r * k * 0.8, { fill: spec.highlight }));
    return shapes;
  }
  shapes.push(glint);
  if (variant === 'soft') {
    if (spec.softLidCover > 0) shapes.push(...lidOver(spec.softLidCover, spec.lid.arch));
    // A 6 px brow whose inner end is raised 3 px: short and light, a look of care and never of alarm.
    const { length, innerRaise } = FACE_KIT.brow;
    const browY = y - spec.eyeRy - 1.6 * k;
    shapes.push(
      path(`brow-${name}`, 'feature', `M${num(x + side * (length / 2) * k)} ${num(browY)} L${num(x - side * (length / 2) * k)} ${num(browY - innerRaise * k)}`, {
        stroke: spec.lineColour, strokeWidth: ctx.line(1.9), strokeLinecap: 'round', strokeOpacity: 0.85,
      })
    );
  }
  return shapes;
}

function mouth(spec: FaceSpec, variant: MouthVariant, ctx: DrawContext): Shape[] {
  const { x, y } = spec.mouth;
  const s = spec.mouthScale;
  const line = { stroke: spec.mouthColour, strokeWidth: ctx.line(FACE_KIT.strokeWidth), strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  if (variant === 'o') return [circle('mouth', 'feature', x, y + 1.5 * s, FACE_KIT.mouthO.r * s, { fill: spec.mouthColour })];
  if (variant === 'big') {
    const shapes: Shape[] = [path('mouth', 'feature', placePath(FACE_KIT.mouthPaths.big, x, y - 0.5 * s, s), { fill: spec.mouthColour, ...line })];
    if (spec.tongue !== null) shapes.push(ellipse('mouth-tongue', 'feature', x, y + 2.6 * s, 3.2 * s, 1.5 * s, { fill: spec.tongue }));
    return shapes;
  }
  return [path('mouth', 'feature', placePath(FACE_KIT.mouthPaths[variant], x, y, s), line)];
}

/** Everything on the `face` layer for one mood: the species' own extras, cheeks, eyes and mouth. */
export function drawFace(spec: FaceSpec, extras: readonly Shape[], mood: PetMood, ctx: DrawContext, blink: boolean): Shape[] {
  const eyes = eyesFor(spec, mood, blink);
  const shapes: Shape[] = [...extras];
  if (spec.cheeks !== null) {
    for (const side of [-1, 1] as const) {
      const x = spec.centre.x + (side * spec.eyeGap) / 2 + side * spec.cheeks.dx;
      shapes.push(
        ellipse(`cheek-${side === -1 ? 'left' : 'right'}`, 'detail', x, spec.centre.y + spec.cheeks.dy, spec.cheeks.rx, spec.cheeks.ry, {
          fill: spec.cheeks.colour, fillOpacity: FACE_KIT.cheek.opacity,
        })
      );
    }
  }
  shapes.push(...eye(spec, eyes, mood, -1, ctx), ...eye(spec, eyes, mood, 1, ctx), ...mouth(spec, mouthFor(spec, mood), ctx));
  return shapes;
}

function sparkle(part: string, at: Point, radius: number, colour: string, ctx: DrawContext): Shape {
  return path(part, 'fx', fourPointStarPath(at.x, at.y, radius), { fill: colour, stroke: ctx.outline, strokeWidth: ctx.line(1), strokeLinejoin: 'round' });
}

/** The static content of the `fx` layer: one "z", one sparkle near the signature feature, or three still sparkles. */
export function drawFx(kind: FxKind, geometry: StageGeometry, sparkleColour: string, ctx: DrawContext): Shape[] {
  if (kind === 'none') return [];
  if (kind === 'z') {
    // A lower-case "z", drawn rather than typeset so it never depends on a font.
    const { x, y } = geometry.fx.z;
    const w = ctx.line(8);
    const h = ctx.line(8.5);
    return [
      path('z', 'fx', `M${num(x)} ${num(y)} L${num(x + w)} ${num(y)} L${num(x)} ${num(y + h)} L${num(x + w)} ${num(y + h)}`, {
        stroke: ctx.outline, strokeWidth: ctx.line(2.4), strokeLinecap: 'round', strokeLinejoin: 'round',
      }),
    ];
  }
  if (kind === 'sparkle') return [sparkle('sparkle', geometry.fx.sparkle, ctx.line(7), sparkleColour, ctx)];
  const sizes = [5.5, 7.5, 5];
  return geometry.fx.sparkles.map((at, i) => sparkle(`sparkle-${i + 1}`, at, ctx.line(sizes[i]), sparkleColour, ctx));
}
