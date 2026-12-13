// Duskloaf (default name Brindle): a compact loaf-shaped night creature with tufted ears, a wrapped tail and a
// coat that fills with stars. Spec 4.2. Its joyful state is deliberately small.
// All numbers are full-size coordinates in the 200 x 200 viewBox, ground line y = 170.
//
// Where this drawing departs from the numbers of 4.2, and why (each was checked on rendered sheets):
//   - On light backgrounds a thin edge in the coat's own back colour (#2A2D5A) is drawn, although the body
//     "needs no outline" there: without it the ears, tail and paws melt into the body.
//   - The pupils are rx 3.5 rather than 2.5 and the neutral half lid covers a quarter of the eye with an arched
//     edge: a slit pupil under a flat lid read as cold and unimpressed, which this creature must never look.
//   - The ears stand on the body's own corner arc (the spec triangle floats 4 px above it), and the wrapped
//     tail ends at x = 129 instead of 112 so it does not cover the right paw.
// Pure: no react, react-native or expo import.
import type { Stage } from '@/contracts/types';

import { mix } from '../colour';
import type { GradientDef, Point, Shape } from '../geometry';
import { circle, ellipse, fourPointStarPath, num, path, polar, softGlow } from '../geometry';
import { FACE_KIT } from '../rig';
import { freckleAnchors, freckleShapes, loafPath, markShapes, polylinePath } from './shared';
import type { DrawContext, FaceSpec, GlyphShape, SpeciesDef, SpeciesPalette, StageGeometry } from './types';

/** 4.2 "Palette", exactly as written. */
const C = {
  body: '#3B3F73',
  back: '#2A2D5A',
  lilac: '#9A9CD6',
  eyes: '#F5B94A',
  pupils: '#1C1B2E',
  pink: '#D98C9F',
  stars: '#FFE9A8',
  line: '#1C1B2E',
  rimFrom: '#7CC6A4',
  rimTo: '#B79BE8',
} as const;

const palette: SpeciesPalette = {
  body: C.body,
  belly: C.lilac,
  // "Needs no outline on light backgrounds": the edge drawn there is the coat's own darker back colour, kept
  // thin, so ears, tail and paws stay readable against the body. On dark backgrounds the lilac is the rim.
  outlineLight: C.back,
  outlineDark: C.lilac,
  features: C.eyes,
  cheeks: null,
  accent: C.pink,
  dawnAccent: '#F2A88C',
  sparkle: C.stars,
  faceSurfaces: [
    { feature: C.eyes, surface: C.body },
    { feature: C.eyes, surface: C.back },
    { feature: C.pupils, surface: C.eyes },
    { feature: C.line, surface: C.lilac },
    { feature: C.lilac, surface: C.body },
  ],
  named: { backGradient: C.back, muzzle: C.lilac, eyes: C.eyes, pupils: C.pupils, innerEars: C.pink, stars: C.stars, mouth: C.line, rimLightFrom: C.rimFrom, rimLightTo: C.rimTo },
};

interface StageShape {
  /** The loaf: x, y, width, height, top and bottom corner radii. */
  box: { x: number; y: number; w: number; h: number; top: number; bottom: number };
  /** Ear: base bearings on the top-left corner arc, and the tip. */
  ear: { from: number; to: number; tip: Point };
  eyes: { cy: number; gap: number; rx: number; ry: number; pupilRx: number; pupilRy: number };
  muzzle: { cy: number; rx: number; ry: number };
  paws: { dx: number; rx: number; ry: number };
  tail: string;
  /** The last stretch of the tail, drawn lilac. */
  tailTip: string;
  tailWidth: number;
}

/** Body rounded rectangle x 48 y 96 w 104 h 72, top corner radii 34, bottom radii 18. */
const LOAF = { x: 48, y: 96, w: 104, h: 72, top: 34, bottom: 18 } as const;
const FULL_EAR = { from: 226, to: 277, tip: { x: 56.5, y: 70 } } as const;
/** Eyes rx 8 ry 7 at (84,120) and (116,120). The pupils are a little rounder than the spec's rx 2.5: a slit read as cold. */
const FULL_EYES = { cy: 120, gap: 32, rx: 8, ry: 7, pupilRx: 3.5, pupilRy: 5.8 } as const;
const FULL_MUZZLE = { cy: 134, rx: 20, ry: 13 } as const;
const FULL_PAWS = { dx: 16, rx: 10, ry: 6 } as const;
/** 12 px round-capped stroke `M150 150 C 172 150, 174 176, 142 175 L 112 175`, ended a little short of the paw. */
const WRAPPED_TAIL = 'M151 150 C172 150 174 176 142 175 L129 175';
const WRAPPED_TIP = 'M139 175 L129 175';

const STAGES: Record<Stage, StageShape> = {
  // Round bun (w 80 h 60); nub ears; very large fully open eyes; stub tail; small muzzle patch (rx 12 ry 8).
  1: {
    box: { x: 60, y: 108, w: 80, h: 60, top: 30, bottom: 22 },
    ear: { from: 232, to: 274, tip: { x: 73.5, y: 97 } },
    eyes: { cy: 132, gap: 29, rx: 8.6, ry: 9.4, pupilRx: 4.2, pupilRy: 7 },
    muzzle: { cy: 147.5, rx: 12, ry: 8 },
    paws: { dx: 12, rx: 8, ry: 5 },
    tail: 'M137 159 Q150 161 150.5 150',
    tailTip: 'M150.4 152.5 L150.5 150',
    tailWidth: 10,
  },
  // The loaf lengthens to full width; pointed ears; the half-lid appears; the tail reaches the side.
  2: {
    box: LOAF, ear: { from: 226, to: 277, tip: { x: 58, y: 75 } }, eyes: FULL_EYES, muzzle: FULL_MUZZLE, paws: FULL_PAWS,
    tail: 'M151 150 C166 150 171 160 164 170', tailTip: 'M166.6 166.5 L164 170', tailWidth: 12,
  },
  // Lilac chest bib joins the muzzle; two whiskers per side; the tail wraps to the front.
  3: { box: LOAF, ear: FULL_EAR, eyes: FULL_EYES, muzzle: FULL_MUZZLE, paws: FULL_PAWS, tail: WRAPPED_TAIL, tailTip: WRAPPED_TIP, tailWidth: 12 },
  4: { box: LOAF, ear: FULL_EAR, eyes: FULL_EYES, muzzle: FULL_MUZZLE, paws: FULL_PAWS, tail: WRAPPED_TAIL, tailTip: WRAPPED_TIP, tailWidth: 12 },
  5: { box: LOAF, ear: FULL_EAR, eyes: FULL_EYES, muzzle: FULL_MUZZLE, paws: FULL_PAWS, tail: WRAPPED_TAIL, tailTip: WRAPPED_TIP, tailWidth: 12 },
};

/** Four-point stars r 2.5 at the nine anchors of 4.2 (full-size loaf). */
const STARS: readonly Point[] = [
  { x: 62, y: 108 }, { x: 74, y: 102 }, { x: 88, y: 100 }, { x: 102, y: 100 }, { x: 116, y: 101 },
  { x: 130, y: 104 }, { x: 142, y: 110 }, { x: 144, y: 126 }, { x: 140, y: 142 },
];

/** The anchors of the full loaf, carried into a smaller one (the hatchling's bun). */
function starAnchors(box: StageShape['box']): Point[] {
  if (box.w === LOAF.w && box.h === LOAF.h) return [...STARS];
  const bottom = box.y + box.h;
  return STARS.map((star) => ({
    x: 100 + ((star.x - 100) * (box.w - 8)) / LOAF.w,
    y: bottom - ((LOAF.y + LOAF.h - star.y) * (box.h - 4)) / LOAF.h,
  }));
}

function geometry(stage: Stage): StageGeometry {
  const shape = STAGES[stage];
  const { box } = shape;
  const body = { cx: box.x + box.w / 2, cy: box.y + box.h / 2, rx: box.w / 2, ry: box.h / 2 };
  const earTip = { x: 200 - shape.ear.tip.x, y: shape.ear.tip.y };
  return {
    body,
    shadow: { cx: 100, cy: 176, rx: Math.round(box.w * 0.46), ry: 7 },
    marks: starAnchors(box),
    markRadius: 2.5,
    freckles: freckleAnchors(body),
    fx: {
      z: { x: earTip.x + 7, y: Math.max(52, earTip.y - 6) },
      sparkle: { x: earTip.x + 9, y: Math.max(54, earTip.y - 2) },
      sparkles: [
        { x: shape.ear.tip.x - 8, y: shape.ear.tip.y + 4 },
        { x: earTip.x + 9, y: Math.max(54, earTip.y - 2) },
        { x: box.x + box.w + 6, y: box.y + box.h * 0.42 },
      ],
    },
    wardrobe: {
      scarf: {
        left: { x: box.x + 2.5, y: box.y + box.h - 18 }, right: { x: box.x + box.w - 2.5, y: box.y + box.h - 18 }, dip: 4, width: 8,
        knot: { x: 100 + box.w * 0.24, y: box.y + box.h - 11 },
      },
      hat: { at: { x: 100, y: box.y + 1.5 }, width: 34, under: false },
      carry: { x: 100 - box.w * 0.2, y: box.y + box.h - 22 },
    },
  };
}

function face(ctx: DrawContext): FaceSpec {
  const shape = STAGES[ctx.stage];
  // The hatchling's very large eyes are their own measure; from stage 2 the kit's stage scale applies.
  const k = ctx.stage === 1 ? 1 : FACE_KIT.eyeScaleByStage[ctx.stage];
  // Under the back gradient (stage 4 on) the coat around the eyes sits between the two indigos.
  const coat = ctx.stage >= 4 ? mix(C.back, C.body, 0.55) : C.body;
  return {
    centre: { x: 100, y: shape.eyes.cy },
    eyeGap: shape.eyes.gap,
    eyeRx: shape.eyes.rx * k,
    eyeRy: shape.eyes.ry * k,
    eyeScale: (shape.eyes.rx * k) / FACE_KIT.eye.rx,
    eyeStyle: 'cat',
    eyeColour: C.eyes,
    pupil: { rx: shape.eyes.pupilRx * k, ry: shape.eyes.pupilRy * k, colour: C.pupils },
    highlight: '#FFFFFF',
    lineColour: C.eyes,
    lidColour: coat,
    lidLine: C.lilac,
    lid: { cover: 0.24, arch: 1.5 },
    lidByMood: { calm_breathing: { cover: 0.44, arch: -1.3 } },
    softLidCover: 0.14,
    mouth: { x: 100, y: shape.muzzle.cy + shape.muzzle.ry * 0.2 },
    mouthScale: shape.muzzle.rx / 22,
    mouthColour: C.line,
    tongue: C.pink,
    cheeks: null,
    // The half lid is its neutral look once it appears (stage 2); the mouth is the wavy one.
    eyesByMood: ctx.stage >= 2 ? { content: 'half' } : {},
    mouthByMood: { content: 'wavy', proud: 'wavy' },
  };
}

function faceExtras(ctx: DrawContext): Shape[] {
  const muzzle = STAGES[ctx.stage].muzzle;
  const noseY = muzzle.cy - muzzle.ry * 0.3;
  const w = muzzle.rx * 0.2;
  const shapes: Shape[] = [
    // Nose: a small inverted triangle.
    path(
      'nose', 'feature',
      `M${num(100 - w)} ${num(noseY - w * 0.6)} L${num(100 + w)} ${num(noseY - w * 0.6)} Q${num(100 + w * 0.5)} ${num(noseY + w * 0.5)} 100 ${num(noseY + w * 0.95)} ` +
        `Q${num(100 - w * 0.5)} ${num(noseY + w * 0.5)} ${num(100 - w)} ${num(noseY - w * 0.6)} Z`,
      { fill: ctx.accent, stroke: C.line, strokeWidth: ctx.line(0.8), strokeLinejoin: 'round' }
    ),
  ];
  if (ctx.stage >= 3) {
    // Two whiskers per side, drawn only on the lilac muzzle.
    const whisker = { stroke: C.line, strokeWidth: ctx.line(0.9), strokeLinecap: 'round' as const, strokeOpacity: 0.75 };
    for (const side of [-1, 1] as const) {
      const name = side === -1 ? 'left' : 'right';
      shapes.push(
        path(`whisker-${name}-1`, 'feature', `M${num(100 + side * 11.5)} ${num(muzzle.cy + 1)} L${num(100 + side * 17.5)} ${num(muzzle.cy - 0.8)}`, whisker),
        path(`whisker-${name}-2`, 'feature', `M${num(100 + side * 11.5)} ${num(muzzle.cy + 4.2)} L${num(100 + side * 16.5)} ${num(muzzle.cy + 5.2)}`, whisker)
      );
    }
  }
  return shapes;
}

/** The rim-light gradient (stage 5: #7CC6A4 to #B79BE8), declared in whichever layer strokes with it. Returns its id. */
function rimLight(ctx: DrawContext, shape: StageShape, defs: GradientDef[], name: string): string {
  const id = ctx.gradientId(name);
  if (!defs.some((def) => def.id === id)) {
    defs.push({ kind: 'linear', id, x1: shape.box.x, y1: shape.box.y, x2: shape.box.x + shape.box.w, y2: shape.box.y, stops: [{ offset: 0, color: C.rimFrom }, { offset: 1, color: C.rimTo }] });
  }
  return id;
}

/** One ear: a rounded triangle standing on the corner of the loaf. Its base lies on the body's own edge. */
function ear(ctx: DrawContext, shape: StageShape, side: -1 | 1, defs: GradientDef[]): Shape[] {
  const name = side === -1 ? 'left' : 'right';
  const { box } = shape;
  const corner = { x: box.x + box.top, y: box.y + box.top };
  const flip = (point: Point): Point => (side === -1 ? point : { x: 200 - point.x, y: point.y });
  const outer = polar(corner, box.top, shape.ear.from);
  const inner = polar(corner, box.top, shape.ear.to);
  const tip = shape.ear.tip;
  const pts = (point: Point): string => {
    const f = flip(point);
    return `${num(f.x)} ${num(f.y)}`;
  };
  const curve =
    `M${pts(outer)} C${pts({ x: outer.x - 3, y: outer.y - (outer.y - tip.y) * 0.45 })} ${pts({ x: tip.x - 2.6, y: tip.y + 7 })} ${pts({ x: tip.x - 0.6, y: tip.y + 1.6 })} ` +
    `Q${pts({ x: tip.x + 0.6, y: tip.y - 1.6 })} ${pts({ x: tip.x + 3.4, y: tip.y + 1.2 })} ` +
    `C${pts({ x: tip.x + 10, y: tip.y + 7 })} ${pts({ x: inner.x - 5, y: inner.y - 9 })} ${pts(inner)}`;
  const centre = { x: (outer.x + inner.x + tip.x) / 3 + 0.6, y: (outer.y + inner.y + tip.y) / 3 + 1 };
  const towards = (point: Point, k: number): Point => ({ x: centre.x + (point.x - centre.x) * k, y: centre.y + (point.y - centre.y) * k });
  const edgeWidth = ctx.line(ctx.theme === 'light' ? 2 : 2.6);
  const shapes: Shape[] = [];
  if (ctx.stage >= 4) {
    // Longer ear-tip tufts: a wisp that carries the tip on, leaning outward.
    const wisp = ctx.theme === 'light' ? C.back : C.lilac;
    shapes.push(
      path(`ear-${name}-tuft`, 'silhouette', `M${pts({ x: tip.x - 1.6, y: tip.y + 3.2 })} Q${pts({ x: tip.x - 1.8, y: tip.y - 1.6 })} ${pts({ x: tip.x - 2, y: tip.y - 4.6 })} Q${pts({ x: tip.x + 1.2, y: tip.y - 1.8 })} ${pts({ x: tip.x + 2.8, y: tip.y + 2.4 })} Z`, {
        fill: wisp, stroke: wisp, strokeWidth: ctx.line(1), strokeLinejoin: 'round',
      })
    );
  }
  shapes.push(
    path(`ear-${name}-fill`, 'surface', `${curve} L${pts({ x: inner.x - 2, y: inner.y + 3 })} L${pts({ x: outer.x + 4, y: outer.y + 2 })} Z`, { fill: ctx.stage >= 4 ? C.back : C.body }),
    path(`ear-${name}`, 'silhouette', curve, { stroke: ctx.outline, strokeWidth: edgeWidth, strokeLinejoin: 'round', strokeLinecap: 'round' }),
    // Inner ear at 55% scale.
    path(
      `ear-${name}-inner`, 'surface',
      `M${pts(towards(outer, 0.5))} Q${pts(towards({ x: tip.x - 1, y: tip.y + 8 }, 0.62))} ${pts(towards(tip, 0.55))} Q${pts(towards({ x: tip.x + 9, y: tip.y + 9 }, 0.62))} ${pts(towards(inner, 0.5))} Z`,
      { fill: ctx.accent }
    )
  );
  if (ctx.stage === 5) {
    shapes.push(
      path(`ear-${name}-rim-light`, 'detail', curve, {
        stroke: `url(#${rimLight(ctx, shape, defs, 'rim-ears')})`, strokeWidth: ctx.line(1.5), strokeOpacity: 0.5, strokeLinecap: 'round', strokeLinejoin: 'round',
      })
    );
  }
  return shapes;
}

function body(ctx: DrawContext, shape: StageShape): { shapes: Shape[]; defs: GradientDef[] } {
  const { stage, outline } = ctx;
  const { box } = shape;
  const edge = { stroke: outline, strokeWidth: ctx.line(ctx.theme === 'light' ? 2 : 2.6), strokeLinejoin: 'round' as const };
  const defs: GradientDef[] = [];
  let coat: string = C.body;
  if (stage >= 4) {
    // Back gradient to #2A2D5A.
    const id = ctx.gradientId('coat');
    defs.push({ kind: 'linear', id, x1: 100, y1: box.y, x2: 100, y2: box.y + box.h * 0.78, stops: [{ offset: 0, color: C.back }, { offset: 1, color: C.body }] });
    coat = `url(#${id})`;
  }
  const shapes: Shape[] = [path('body', 'silhouette', loafPath(box.x, box.y, box.w, box.h, box.top, box.bottom), { fill: coat, ...edge })];
  if (stage === 5) {
    // Rim-light along the top edge: a stroke gradient #7CC6A4 to #B79BE8 at 50%, laid on the edge itself.
    const right = box.x + box.w;
    shapes.push(
      path(
        'rim-light', 'detail',
        `M${num(box.x)} ${num(box.y + box.top + 10)} L${num(box.x)} ${num(box.y + box.top)} A${num(box.top)} ${num(box.top)} 0 0 1 ${num(box.x + box.top)} ${num(box.y)} ` +
          `L${num(right - box.top)} ${num(box.y)} A${num(box.top)} ${num(box.top)} 0 0 1 ${num(right)} ${num(box.y + box.top)} L${num(right)} ${num(box.y + box.top + 10)}`,
        { stroke: `url(#${rimLight(ctx, shape, defs, 'rim')})`, strokeWidth: ctx.line(1.5), strokeOpacity: 0.5, strokeLinecap: 'round', strokeLinejoin: 'round' }
      )
    );
  }
  const muzzle = shape.muzzle;
  if (stage >= 3) shapes.push(ellipse('bib', 'surface', 100, muzzle.cy + muzzle.ry + 9.5, muzzle.rx * 0.82, 14.5, { fill: C.lilac }));
  shapes.push(ellipse('muzzle', 'surface', 100, muzzle.cy, muzzle.rx, muzzle.ry, { fill: C.lilac }));
  // Paws, with two toe lines each (dark lines sit only on lilac).
  for (const side of [-1, 1] as const) {
    const name = side === -1 ? 'left' : 'right';
    const x = 100 + side * shape.paws.dx;
    const y = box.y + box.h;
    // On a light background the lilac needs the coat's dark edge; on a dark one the lilac is its own rim.
    shapes.push(ellipse(`paw-${name}`, 'silhouette', x, y, shape.paws.rx, shape.paws.ry, { fill: C.lilac, ...(ctx.theme === 'light' ? { stroke: C.back, strokeWidth: ctx.line(1.8) } : {}) }));
    for (const toe of [-1, 1]) {
      shapes.push(
        path(`paw-${name}-toe-${toe === -1 ? 1 : 2}`, 'detail', `M${num(x + toe * shape.paws.rx * 0.3)} ${num(y + 0.5)} L${num(x + toe * shape.paws.rx * 0.3)} ${num(y + shape.paws.ry - 1.6)}`, {
          stroke: C.line, strokeWidth: ctx.line(1), strokeLinecap: 'round', strokeOpacity: 0.7,
        })
      );
    }
  }
  // Stars: filled ones are joined by faint lines from stage 4 and form the whole constellation at stage 5.
  const anchors = ctx.geometry.marks;
  const filled = anchors.slice(0, ctx.marks);
  if (stage >= 4 && filled.length >= 2) {
    shapes.push(path('constellation', 'detail', polylinePath(filled), { stroke: C.stars, strokeWidth: ctx.line(1), strokeOpacity: stage === 5 ? 0.7 : 0.4, strokeLinecap: 'round', strokeLinejoin: 'round' }));
  }
  const starRadius = ctx.geometry.markRadius * Math.min(1.5, ctx.line(1.15));
  shapes.push(
    ...markShapes(
      anchors,
      ctx.marks,
      (at, i) => [
        ...(stage === 5 ? [circle(`mark-${i + 1}-glow`, 'mark', at.x, at.y, starRadius * 1.9, { fill: C.stars, fillOpacity: 0.16 })] : []),
        path(`mark-${i + 1}`, 'mark', fourPointStarPath(at.x, at.y, starRadius, 0.24), { fill: C.stars }),
      ],
      (at, i) => [circle(`mark-${i + 1}`, 'mark', at.x, at.y, starRadius * 0.4, { fill: C.lilac, fillOpacity: 0.5 })]
    ),
    ...freckleShapes(ctx.geometry.freckles, ctx.freckles, 1.5, { fill: C.lilac, fillOpacity: 0.6 })
  );
  return { shapes, defs };
}

function tail(ctx: DrawContext, shape: StageShape, defs: GradientDef[]): Shape[] {
  const round = { strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  const rim = ctx.line(ctx.theme === 'light' ? 2 : 2.6);
  const shapes: Shape[] = [
    path('tail-edge', 'silhouette', shape.tail, { stroke: ctx.outline, strokeWidth: shape.tailWidth + rim * 2, ...round }),
    path('tail', 'surface', shape.tail, { stroke: C.body, strokeWidth: shape.tailWidth, ...round }),
    path('tail-tip', 'surface', shape.tailTip, { stroke: C.lilac, strokeWidth: shape.tailWidth, ...round }),
  ];
  if (ctx.stage === 5) {
    // Glowing tail tip.
    const glow = softGlow('tail-glow', ctx.gradientId('tail-glow'), 131, 175, 15, C.stars, 0.55);
    defs.push(glow.def);
    shapes.unshift(glow.shape);
    shapes.push(path('tail-glint', 'detail', fourPointStarPath(131.5, 173.6, 3.2, 0.24), { fill: C.stars }));
  }
  return shapes;
}

function glyph(stage: Stage, _theme: 'light' | 'dark', asleep: boolean): GlyphShape[] {
  const shape = STAGES[stage];
  const { box } = shape;
  const shapes: GlyphShape[] = [];
  for (const side of [-1, 1]) {
    const tipX = side === -1 ? shape.ear.tip.x : 200 - shape.ear.tip.x;
    shapes.push({ kind: 'roundedRect', cx: tipX + side * -9, cy: shape.ear.tip.y + 18, width: 22, height: 22, radius: 5, rotate: 45, fill: C.body });
  }
  shapes.push({ kind: 'roundedRect', cx: box.x + box.w / 2, cy: box.y + box.h / 2, width: box.w, height: box.h, radius: box.top * 0.8, rotate: 0, fill: C.body });
  shapes.push({ kind: 'ellipse', cx: 100, cy: shape.muzzle.cy, rx: shape.muzzle.rx, ry: shape.muzzle.ry, rotate: 0, fill: C.lilac });
  for (const side of [-1, 1]) {
    const x = 100 + (side * shape.eyes.gap) / 2;
    shapes.push(
      asleep
        ? { kind: 'roundedRect', cx: x, cy: shape.eyes.cy + 1, width: shape.eyes.rx * 2, height: 3, radius: 1.5, rotate: 0, fill: C.eyes }
        : { kind: 'ellipse', cx: x, cy: shape.eyes.cy, rx: shape.eyes.rx, ry: shape.eyes.ry, rotate: 0, fill: C.eyes }
    );
  }
  return shapes;
}

export const duskloaf: SpeciesDef = {
  id: 'duskloaf',
  palette,
  geometry,
  face,
  faceExtras,
  draw: (ctx) => {
    const shape = STAGES[ctx.stage];
    const bodyArt = body(ctx, shape);
    const signatureDefs: GradientDef[] = [];
    return {
      back: [],
      body: bodyArt.shapes,
      signature: [...tail(ctx, shape, signatureDefs), ...ear(ctx, shape, -1, signatureDefs), ...ear(ctx, shape, 1, signatureDefs)],
      defs: { body: bodyArt.defs, signature: signatureDefs },
    };
  },
  glyph,
  pod: {
    // A loaf pod with two ear tips showing.
    outline: 'M78 114 C86 109 114 109 122 114 C137 117 141 132 141 149 C141 164 129 170 100 170 C71 170 59 164 59 149 C59 132 63 117 78 114 Z',
    hint: 'M68 121 L70 104 Q71.5 101 74 103.5 L86 113 Z M132 121 L130 104 Q128.5 101 126 103.5 L114 113 Z',
  },
};
