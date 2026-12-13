// Lullmere (default name Sola): a wide, pillowy shore creature with a ribbed fan behind its head and two
// upright sail-ears. Spec 4.2 (the revision-2 design: warm sand and teal, a fan and never a spiral).
// All numbers are full-size coordinates in the 200 x 200 viewBox, ground line y = 170.
//
// Layering (4.1): the fan is in the `signature` layer, which is drawn IN FRONT of the body, yet it has to
// read as standing BEHIND the head. So the fan's plates begin exactly at the body's top edge (they never
// paint over the body), a small plain root of the fan sits in the `back` layer to fill the seam when the
// signature wrapper lifts, and the ears are drawn in `signature` after the fan so they stand in front of it.
//
// Where this drawing departs from the numbers of 4.2, and why (each was checked on rendered sheets):
//   - The fan's hub sits just under the top of the head (5 px down) instead of at (100,128). With the hub at
//     (100,128) two thirds of the fan is behind the body, and a hatchling's bud (fanR 14) is wholly hidden.
//   - The ears stand lower than "ry 15 at (78,104)": they must stay inside the ring of pearls or they cover it.
//     They are still upright leaves that lean 8 degrees outward, and they grow with every stage.
//   - The pearls sit on the fan's rim from stage 4, where the fan can carry nine of them clear of the ears (at
//     0.93 fanR rather than 0.85). At stages 1 to 3 they are a circlet across the brow, on the same bearings.
// Pure: no react, react-native or expo import.
import type { Stage } from '@/contracts/types';

import { mix } from '../colour';
import type { GradientDef, Point, Shape } from '../geometry';
import { circle, ellipse, ellipseEdgeY, fourPointStarPath, num, path, polar, softGlow } from '../geometry';
import { FACE_KIT, OUTLINE_WIDTH } from '../rig';
import { freckleAnchors, freckleShapes, markShapes, sheen } from './shared';
import type { DrawContext, FaceSpec, GlyphShape, SpeciesDef, SpeciesPalette, StageGeometry } from './types';

/** 4.2 "Palette", exactly as written. */
const C = {
  body: '#E7C7A2',
  belly: '#FFF3E0',
  outlineLight: '#8A5A3C',
  outlineDark: '#F3DFC6',
  fan: '#2F7F86',
  rib: '#174A50',
  pearls: '#FFF6E5',
  features: '#3A2A22',
  cheeks: '#F2A48C',
  feet: '#D4AE84',
  fanMid: '#7CC6A4',
  fanTip: '#FFD9B8',
} as const;

const palette: SpeciesPalette = {
  body: C.body,
  belly: C.belly,
  outlineLight: C.outlineLight,
  outlineDark: C.outlineDark,
  features: C.features,
  cheeks: C.cheeks,
  accent: C.fan,
  dawnAccent: '#C9627A',
  sparkle: C.pearls,
  faceSurfaces: [
    { feature: C.features, surface: C.body },
    { feature: C.features, surface: C.belly },
  ],
  named: { fan: C.fan, fanRibs: C.rib, pearls: C.pearls, feet: C.feet, fanGradientMid: C.fanMid, fanGradientTip: C.fanTip },
};

interface StageShape {
  /** Body ellipse. */
  body: { cx: number; cy: number; rx: number; ry: number };
  belly: { rx: number; ry: number };
  /** Fan radius and plate count (each plate is a 28 degree sector, centred on straight up). */
  fanR: number;
  plates: number;
  /** How far the fan's hub sits below the top of the head. */
  hubDepth: number;
  /** Ear: distance from the centre line, half width, and how far the tip stands above the head. */
  earX: number;
  earHalf: number;
  earHeight: number;
  feet: boolean;
  /** Where the pearls sit: on the brow while the fan is small, along the fan's rim once it can carry them. */
  pearlsOnFan: boolean;
}

/** Stage table of 4.2: rounder hatchling with ear nubs and a fan bud; fanR 14, 22, 30, 36, 40. */
const STAGES: Record<Stage, StageShape> = {
  1: { body: { cx: 100, cy: 142, rx: 42, ry: 28 }, belly: { rx: 23, ry: 13 }, fanR: 14, plates: 1, hubDepth: 3, earX: 18, earHalf: 5.5, earHeight: 7, feet: false, pearlsOnFan: false },
  2: { body: { cx: 100, cy: 142, rx: 56, ry: 28 }, belly: { rx: 30, ry: 14 }, fanR: 22, plates: 3, hubDepth: 5, earX: 22, earHalf: 6.5, earHeight: 11, feet: true, pearlsOnFan: false },
  3: { body: { cx: 100, cy: 142, rx: 56, ry: 28 }, belly: { rx: 30, ry: 14 }, fanR: 30, plates: 5, hubDepth: 5, earX: 22, earHalf: 7, earHeight: 14, feet: true, pearlsOnFan: false },
  4: { body: { cx: 100, cy: 142, rx: 56, ry: 28 }, belly: { rx: 30, ry: 14 }, fanR: 36, plates: 5, hubDepth: 5, earX: 22, earHalf: 7, earHeight: 15.5, feet: true, pearlsOnFan: true },
  5: { body: { cx: 100, cy: 142, rx: 56, ry: 28 }, belly: { rx: 30, ry: 14 }, fanR: 40, plates: 5, hubDepth: 5, earX: 22, earHalf: 7, earHeight: 18.5, feet: true, pearlsOnFan: true },
};

const PLATE_DEGREES = 28;
/** Pearls sit just inside the rim: angle 206 + 16k degrees about the fan's hub, k = 0..8. */
const PEARL_START = 206;
const PEARL_STEP = 16;
const PEARL_RING = 0.93;
const PEARL_RADIUS = 2.2;

function hubOf(shape: StageShape): Point {
  return { x: shape.body.cx, y: shape.body.cy - shape.body.ry + shape.hubDepth };
}

function markAnchors(shape: StageShape): Point[] {
  const out: Point[] = [];
  for (let k = 0; k < 9; k += 1) {
    const degrees = PEARL_START + PEARL_STEP * k;
    if (shape.pearlsOnFan) {
      out.push(polar(hubOf(shape), shape.fanR * PEARL_RING, degrees));
    } else {
      // A circlet across the brow, on the same nine bearings.
      const radians = (degrees * Math.PI) / 180;
      out.push({ x: shape.body.cx + shape.body.rx * 0.79 * Math.cos(radians), y: shape.body.cy + shape.body.ry * 0.72 * Math.sin(radians) });
    }
  }
  return out;
}

function geometry(stage: Stage): StageGeometry {
  const shape = STAGES[stage];
  const hub = hubOf(shape);
  const fanTop = hub.y - shape.fanR;
  const earTop = shape.body.cy - shape.body.ry - shape.earHeight;
  // The fx stand clear of whichever reaches further: the fan's shoulder or the ear.
  const beside = 100 + Math.max(shape.fanR * 0.86, shape.earX + shape.earHalf + 2) + 8;
  const above = Math.max(58, Math.min(fanTop + 6, earTop - 9));
  return {
    body: shape.body,
    shadow: { cx: 100, cy: 176, rx: Math.round(shape.body.rx * 0.9), ry: 7 },
    marks: markAnchors(shape),
    markRadius: PEARL_RADIUS,
    freckles: freckleAnchors(shape.body),
    fx: {
      z: { x: beside, y: above },
      sparkle: { x: beside + 1, y: above + 2 },
      sparkles: [
        { x: 100 - shape.body.rx + 2, y: hub.y - 12 },
        { x: beside + 1, y: above + 2 },
        { x: 100 + shape.body.rx + 1, y: hub.y - 4 },
      ],
    },
    wardrobe: {
      scarf: {
        left: { x: 100 - shape.body.rx * 0.82, y: 153.5 }, right: { x: 100 + shape.body.rx * 0.82, y: 153.5 }, dip: 6.5, width: 7.5,
        knot: { x: 100 + shape.body.rx * 0.46, y: 160.5 },
      },
      hat: { at: { x: 100, y: shape.body.cy - shape.body.ry + 2.5 }, width: 30, under: false },
      carry: { x: 100 - shape.body.rx - 3, y: 149 },
    },
  };
}

function face(ctx: DrawContext): FaceSpec {
  const k = FACE_KIT.eyeScaleByStage[ctx.stage];
  return {
    centre: { x: 100, y: 138 },
    eyeGap: FACE_KIT.eye.gap,
    eyeRx: FACE_KIT.eye.rx * k,
    eyeRy: FACE_KIT.eye.ry * k,
    eyeScale: k,
    eyeStyle: 'dot',
    eyeColour: C.features,
    pupil: null,
    highlight: '#FFFFFF',
    lineColour: C.features,
    lidColour: C.body,
    lidLine: null,
    lid: { cover: FACE_KIT.halfLidCover, arch: -1.7 },
    lidByMood: {},
    softLidCover: 0,
    mouth: { x: 100, y: 148.5 },
    mouthScale: 1,
    mouthColour: C.features,
    tongue: C.cheeks,
    cheeks: { colour: C.cheeks, dx: 13, dy: 9, rx: FACE_KIT.cheek.rx, ry: FACE_KIT.cheek.ry },
    eyesByMood: {},
    mouthByMood: {},
  };
}

// ---------------------------------------------------------------------------------------------------
// The fan
// ---------------------------------------------------------------------------------------------------

interface FanFrame {
  hub: Point;
  radius: number;
  /** First and last bearing of the fan (screen degrees: 270 is straight up). */
  from: number;
  to: number;
  plates: number;
  /** The ellipse the plates start from: the body's edge pushed out by half an outline. */
  edge: { cx: number; cy: number; rx: number; ry: number };
}

function fanFrame(shape: StageShape, clearance: number): FanFrame {
  const half = (shape.plates * PLATE_DEGREES) / 2;
  return {
    hub: hubOf(shape),
    radius: shape.fanR,
    from: 270 - half,
    to: 270 + half,
    plates: shape.plates,
    edge: { cx: shape.body.cx, cy: shape.body.cy, rx: shape.body.rx + clearance, ry: shape.body.ry + clearance },
  };
}

/** Where the ray from the hub at `degrees` leaves the body: the plate's inner corner (capped at the rim). */
function innerPoint(frame: FanFrame, degrees: number): Point {
  const radians = (degrees * Math.PI) / 180;
  const dx = Math.cos(radians);
  const dy = Math.sin(radians);
  const ox = frame.hub.x - frame.edge.cx;
  const oy = frame.hub.y - frame.edge.cy;
  const a = (dx * dx) / frame.edge.rx ** 2 + (dy * dy) / frame.edge.ry ** 2;
  const b = 2 * ((ox * dx) / frame.edge.rx ** 2 + (oy * dy) / frame.edge.ry ** 2);
  const c = (ox * ox) / frame.edge.rx ** 2 + (oy * oy) / frame.edge.ry ** 2 - 1;
  const root = Math.sqrt(Math.max(0, b * b - 4 * a * c));
  const t = Math.max(0, Math.min(frame.radius, (-b + root) / (2 * a)));
  return { x: frame.hub.x + dx * t, y: frame.hub.y + dy * t };
}

const pt = (point: Point): string => `${num(point.x)} ${num(point.y)}`;

/** The outer edge of the fan between two bearings: a plain arc, or one bulging scallop per plate. */
function rimSegment(frame: FanFrame, from: number, to: number, scalloped: boolean): string {
  const end = polar(frame.hub, frame.radius, to);
  if (!scalloped) return `A${num(frame.radius)} ${num(frame.radius)} 0 0 1 ${pt(end)}`;
  const control = polar(frame.hub, frame.radius * 1.13, (from + to) / 2);
  return `Q${pt(control)} ${pt(end)}`;
}

/** One closed plate between two bearings: body edge, side, rim, side. */
function platePath(frame: FanFrame, from: number, to: number, scalloped: boolean): string {
  const innerFrom = innerPoint(frame, from);
  const innerTo = innerPoint(frame, to);
  return (
    `M${pt(innerFrom)} L${pt(polar(frame.hub, frame.radius, from))} ${rimSegment(frame, from, to, scalloped)} L${pt(innerTo)} ` +
    `A${num(frame.edge.rx)} ${num(frame.edge.ry)} 0 0 0 ${pt(innerFrom)} Z`
  );
}

/** The fan's open outline: up one side, along the rim, down the other. */
function fanOutlinePath(frame: FanFrame, scalloped: boolean): string {
  let d = `M${pt(innerPoint(frame, frame.from))} L${pt(polar(frame.hub, frame.radius, frame.from))}`;
  for (let i = 0; i < frame.plates; i += 1) {
    const from = frame.from + i * PLATE_DEGREES;
    d += ` ${rimSegment(frame, from, from + PLATE_DEGREES, scalloped)}`;
  }
  return `${d} L${pt(innerPoint(frame, frame.to))}`;
}

/** A band just inside the rim (stage 3: "one darker band along the rim"). */
function rimBandPath(frame: FanFrame, inner: number): string {
  const a = polar(frame.hub, frame.radius, frame.from);
  const b = polar(frame.hub, frame.radius, frame.to);
  const c = polar(frame.hub, inner, frame.to);
  const e = polar(frame.hub, inner, frame.from);
  return `M${pt(a)} A${num(frame.radius)} ${num(frame.radius)} 0 0 1 ${pt(b)} L${pt(c)} A${num(inner)} ${num(inner)} 0 0 0 ${pt(e)} Z`;
}

function fan(ctx: DrawContext, shape: StageShape): { shapes: Shape[]; defs: GradientDef[] } {
  const { stage } = ctx;
  const frame = fanFrame(shape, ctx.line(OUTLINE_WIDTH) / 2);
  const scalloped = stage >= 4;
  const fanColour = ctx.tint(C.fan);
  const defs: GradientDef[] = [];
  const shapes: Shape[] = [];
  const gradientId = ctx.gradientId('fan');
  if (stage === 5) {
    // A linear gradient up the fan: teal at the head, then sea green, then dawn peach at the rim.
    defs.push({
      kind: 'linear', id: gradientId, x1: frame.hub.x, y1: frame.hub.y - 4, x2: frame.hub.x, y2: frame.hub.y - frame.radius * 1.08,
      stops: [{ offset: 0, color: fanColour }, { offset: 0.56, color: ctx.tint(C.fanMid) }, { offset: 1, color: C.fanTip }],
    });
  }
  const bud = stage === 1 ? 0.7 : 1;
  for (let i = 0; i < frame.plates; i += 1) {
    const from = frame.from + i * PLATE_DEGREES;
    const flat = i % 2 === 0 ? fanColour : mix(fanColour, '#FFFFFF', 0.13);
    shapes.push(
      path(`fan-plate-${i + 1}`, 'surface', platePath(frame, from, from + PLATE_DEGREES, scalloped), {
        fill: stage === 5 ? `url(#${gradientId})` : flat, ...(bud < 1 ? { fillOpacity: bud } : {}),
      })
    );
    if (stage === 5 && i % 2 === 1) {
      shapes.push(path(`fan-plate-${i + 1}-shade`, 'detail', platePath(frame, from, from + PLATE_DEGREES, scalloped), { fill: '#FFFFFF', fillOpacity: 0.12 }));
    }
  }
  if (stage >= 3) {
    shapes.push(path('fan-band', 'detail', rimBandPath(frame, frame.radius * 0.84), { fill: C.rib, fillOpacity: stage === 5 ? 0.14 : 0.3 }));
  }
  // Rib lines from the head to the rim, 2.5 px, and a 2 px rim line.
  for (let i = 0; i <= frame.plates; i += 1) {
    const degrees = frame.from + i * PLATE_DEGREES;
    if (i === 0 || i === frame.plates) continue;
    shapes.push(
      path(`fan-rib-${i}`, 'detail', `M${pt(innerPoint(frame, degrees))} L${pt(polar(frame.hub, frame.radius, degrees))}`, {
        stroke: C.rib, strokeWidth: ctx.line(2.5), strokeLinecap: 'round', ...(bud < 1 ? { strokeOpacity: bud } : {}),
      })
    );
  }
  shapes.push(
    path('fan-rim', 'silhouette', fanOutlinePath(frame, scalloped), {
      stroke: ctx.theme === 'light' ? C.rib : ctx.outline, strokeWidth: ctx.line(stage === 1 ? 2 : 2.4), strokeLinejoin: 'round', strokeLinecap: 'round',
    })
  );
  if (stage === 5) {
    // Three small four-point glints on the rim.
    [228, 270, 312].forEach((degrees, i) => {
      const at = polar(frame.hub, frame.radius * 1.11, degrees);
      shapes.push(path(`fan-glint-${i + 1}`, 'detail', fourPointStarPath(at.x, at.y, 3.6), { fill: C.pearls, stroke: C.rib, strokeWidth: ctx.line(0.7), strokeLinejoin: 'round' }));
    });
  }
  return { shapes, defs };
}

/** The plain root of the fan, in the `back` layer: hidden at rest, it fills the seam when the fan lifts. */
function fanRoot(ctx: DrawContext, shape: StageShape): Shape {
  const hub = hubOf(shape);
  const half = (shape.plates * PLATE_DEGREES) / 2;
  const reach = Math.min(shape.fanR * 0.7, shape.hubDepth + 9);
  const a = polar(hub, reach, 270 - half);
  const b = polar(hub, reach, 270 + half);
  return path('fan-root', 'detail', `M${pt(hub)} L${pt(a)} A${num(reach)} ${num(reach)} 0 0 1 ${pt(b)} Z`, {
    fill: ctx.tint(C.fan), ...(ctx.stage === 1 ? { fillOpacity: 0.7 } : {}),
  });
}

// ---------------------------------------------------------------------------------------------------
// Ears, body
// ---------------------------------------------------------------------------------------------------

/** One upright sail-ear, leaning 8 degrees outward. `side` is -1 (left) or 1 (right). */
function ear(ctx: DrawContext, shape: StageShape, side: -1 | 1): Shape[] {
  const name = side === -1 ? 'left' : 'right';
  const x = shape.body.cx + side * shape.earX;
  const foot = shape.earHalf * 0.72;
  const inner = { x: x - side * foot, y: ellipseEdgeY(shape.body, x - side * foot, -1) };
  const outer = { x: x + side * foot, y: ellipseEdgeY(shape.body, x + side * foot, -1) };
  const base = ellipseEdgeY(shape.body, x, -1);
  const lean = Math.tan((8 * Math.PI) / 180) * shape.earHeight;
  const tip = { x: x + side * lean, y: base - shape.earHeight };
  const h = shape.earHeight;
  // A leaf: narrow where it joins the head, widest halfway up, and round at the tip (an upright ellipse).
  const w = shape.earHalf;
  const curve =
    `C${num(outer.x + side * w * 0.7)} ${num(outer.y - h * 0.42)} ${num(tip.x + side * w * 1.05)} ${num(tip.y + h * 0.04)} ${pt(tip)} ` +
    `C${num(tip.x - side * w * 1.05)} ${num(tip.y + h * 0.04)} ${num(inner.x - side * w * 0.55)} ${num(inner.y - h * 0.42)} ${pt(inner)}`;
  const shapes: Shape[] = [];
  if (ctx.stage >= 4) {
    // Frilled ear tips: three small arcs along the outer edge.
    for (let i = 0; i < 3; i += 1) {
      const t = 0.3 + i * 0.22;
      const fx = outer.x + side * (2.6 - t * 1.2) + (tip.x - outer.x) * t;
      const fy = outer.y + (tip.y - outer.y) * t;
      shapes.push(circle(`ear-${name}-frill-${i + 1}`, 'silhouette', fx, fy, 2.3, { fill: C.body, stroke: ctx.outline, strokeWidth: ctx.line(1.6) }));
    }
  }
  shapes.push(
    // The fill runs down into the head so the ear and the head are one piece, even when the ear lifts.
    path(`ear-${name}-fill`, 'surface', `M${pt(outer)} ${curve} L${num(inner.x)} ${num(inner.y + 7)} L${num(outer.x)} ${num(outer.y + 7)} Z`, { fill: C.body }),
    path(`ear-${name}`, 'silhouette', `M${pt(outer)} ${curve}`, { stroke: ctx.outline, strokeWidth: ctx.line(OUTLINE_WIDTH), strokeLinejoin: 'round', strokeLinecap: 'round' })
  );
  // Belly-coloured inner ear at 55% scale.
  const mid = { x: (x + tip.x) / 2, y: base - h * 0.42 };
  const iw = shape.earHalf * 0.55;
  const ih = h * 0.55;
  shapes.push(
    path(
      `ear-${name}-inner`, 'surface',
      `M${num(mid.x - iw)} ${num(mid.y + ih * 0.5)} C${num(mid.x - iw)} ${num(mid.y - ih * 0.2)} ${num(mid.x - 1 + side * lean * 0.2)} ${num(mid.y - ih * 0.5)} ${num(mid.x + side * lean * 0.25)} ${num(mid.y - ih * 0.55)} ` +
        `C${num(mid.x + 1 + side * lean * 0.2)} ${num(mid.y - ih * 0.5)} ${num(mid.x + iw)} ${num(mid.y - ih * 0.2)} ${num(mid.x + iw)} ${num(mid.y + ih * 0.5)} Z`,
      { fill: C.belly }
    )
  );
  return shapes;
}

function body(ctx: DrawContext, shape: StageShape): { shapes: Shape[]; defs: GradientDef[] } {
  const { stage, outline } = ctx;
  const b = shape.body;
  const stroke = { stroke: outline, strokeWidth: ctx.line(OUTLINE_WIDTH), strokeLinejoin: 'round' as const };
  const defs: GradientDef[] = [];
  const shapes: Shape[] = [
    // A rounded tail nub behind the right flank.
    ellipse('tail', 'silhouette', b.cx + b.rx + 1.5, 147, 6.5, 5.5, { fill: C.body, ...stroke }),
  ];
  if (shape.feet) {
    const feet: readonly [number, number][] = [[66, 167], [88, 169], [112, 169], [134, 167]];
    feet.forEach(([x, y], i) => shapes.push(ellipse(`foot-${i + 1}`, 'silhouette', x, y, 9, 5, { fill: C.feet, ...stroke })));
  }
  shapes.push(ellipse('body', 'silhouette', b.cx, b.cy, b.rx, b.ry, { fill: C.body, ...stroke }));
  let bellyFill: string = C.belly;
  if (stage >= 4) {
    // Belly gradient from cream down into the sand of the body.
    const id = ctx.gradientId('belly');
    defs.push({ kind: 'linear', id, x1: 100, y1: 150 - shape.belly.ry, x2: 100, y2: 150 + shape.belly.ry, stops: [{ offset: 0, color: C.belly }, { offset: 0.45, color: C.belly }, { offset: 1, color: C.body }] });
    bellyFill = `url(#${id})`;
  }
  shapes.push(ellipse('belly', 'surface', 100, 150, shape.belly.rx, shape.belly.ry, { fill: bellyFill }), sheen(b.cx - b.rx * 0.52, b.cy - b.ry * 0.5, b.rx * 0.26, b.ry * 0.3, 0.26));
  if (stage >= 3) {
    // Three freckles per cheek.
    const dots: readonly [number, number][] = [[-3.4, -1.6], [0.6, 0.9], [-2.6, 2.6]];
    for (const side of [-1, 1] as const) {
      dots.forEach(([dx, dy], i) => {
        shapes.push(circle(`cheek-freckle-${side === -1 ? 'left' : 'right'}-${i + 1}`, 'detail', 100 + side * (27.5 + dx), 141.5 + dy, 0.95, { fill: C.outlineLight, fillOpacity: 0.7 }));
      });
    }
  }
  if (!shape.pearlsOnFan) shapes.push(...pearls(ctx));
  shapes.push(...freckleShapes(ctx.geometry.freckles, ctx.freckles, 1.6, { fill: C.outlineLight, fillOpacity: 0.5 }));
  return { shapes, defs };
}

/** Pearls r 2.2, fill #FFF6E5, stroke #174A50 0.75 px. One still to come is a small quiet socket. */
function pearls(ctx: DrawContext): Shape[] {
  const radius = ctx.geometry.markRadius * Math.min(1.3, ctx.line(1));
  return markShapes(
    ctx.geometry.marks,
    ctx.marks,
    (at, i) => [
      circle(`mark-${i + 1}`, 'mark', at.x, at.y, radius, { fill: C.pearls, stroke: C.rib, strokeWidth: ctx.line(0.75) }),
      circle(`mark-${i + 1}-glint`, 'mark', at.x - radius * 0.3, at.y - radius * 0.3, radius * 0.3, { fill: '#FFFFFF' }),
    ],
    (at, i) => [circle(`mark-${i + 1}`, 'mark', at.x, at.y, radius * 0.62, { fill: C.rib, fillOpacity: 0.16, stroke: C.rib, strokeWidth: ctx.line(0.6), strokeOpacity: 0.5 })]
  );
}

function glyph(stage: Stage, _theme: 'light' | 'dark', asleep: boolean): GlyphShape[] {
  const shape = STAGES[stage];
  const hub = hubOf(shape);
  const b = shape.body;
  const earTop = ellipseEdgeY(b, b.cx - shape.earX, -1);
  const shapes: GlyphShape[] = [
    { kind: 'ellipse', cx: hub.x, cy: hub.y - shape.fanR * 0.36, rx: shape.fanR * 0.8, ry: shape.fanR * 0.8, rotate: 0, fill: C.fan },
    { kind: 'ellipse', cx: b.cx - shape.earX, cy: earTop - shape.earHeight * 0.25, rx: shape.earHalf, ry: shape.earHeight * 0.85, rotate: -8, fill: C.body },
    { kind: 'ellipse', cx: b.cx + shape.earX, cy: earTop - shape.earHeight * 0.25, rx: shape.earHalf, ry: shape.earHeight * 0.85, rotate: 8, fill: C.body },
    { kind: 'ellipse', cx: b.cx, cy: b.cy, rx: b.rx, ry: b.ry, rotate: 0, fill: C.body },
  ];
  for (const x of [86, 114]) {
    shapes.push(
      asleep
        ? { kind: 'roundedRect', cx: x, cy: 140, width: 12, height: 3, radius: 1.5, rotate: 0, fill: C.features }
        : { kind: 'ellipse', cx: x, cy: 138, rx: 6, ry: 8, rotate: 0, fill: C.features }
    );
  }
  return shapes;
}

export const lullmere: SpeciesDef = {
  id: 'lullmere',
  palette,
  geometry,
  face,
  faceExtras: () => [],
  draw: (ctx) => {
    const shape = STAGES[ctx.stage];
    const bodyArt = body(ctx, shape);
    const fanArt = fan(ctx, shape);
    const back: Shape[] = [];
    const backDefs: GradientDef[] = [];
    if (ctx.stage === 5) {
      // A soft halo circle r 44 behind the fan at 25% opacity.
      const hub = hubOf(shape);
      const halo = softGlow('halo', ctx.gradientId('halo'), hub.x, hub.y - 10, 50, C.fanTip, 0.5);
      backDefs.push(halo.def);
      back.push(halo.shape);
    }
    back.push(fanRoot(ctx, shape));
    return {
      back,
      body: bodyArt.shapes,
      signature: [...fanArt.shapes, ...(shape.pearlsOnFan ? pearls(ctx) : []), ...ear(ctx, shape, -1), ...ear(ctx, shape, 1)],
      defs: { back: backDefs, body: bodyArt.defs, signature: fanArt.defs },
    };
  },
  glyph,
  pod: {
    // A wide, low pod with a fan bud standing on it.
    outline: 'M100 122 C132 122 149 136 149 151 C149 164 130 170 100 170 C70 170 51 164 51 151 C51 136 68 122 100 122 Z',
    hint: 'M100 125 L92.5 110.5 Q100 104.5 107.5 110.5 Z',
  },
};
