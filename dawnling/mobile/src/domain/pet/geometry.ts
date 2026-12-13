// The vector vocabulary of the pet: four primitives (ellipse, circle, rounded rect, path), two gradient
// kinds, and the arithmetic to build, measure and transform them. No bitmap exists anywhere (spec 4): every
// creature is these shapes, drawn from numbers. The renderer (mobile/src/pet) maps each shape to one
// react-native-svg element and never computes geometry of its own.
// Pure: no react, react-native or expo import.

export interface Point {
  x: number;
  y: number;
}

/** An axis-aligned box in viewBox units. */
export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * What a shape is for. Tests and the silhouette builder read it; the renderer may ignore it.
 *   shadow      the ground shadow and soft glows behind the creature
 *   silhouette  an outer part of the creature: its edge must reach 3:1 against the background (12.8 rule 1)
 *   surface     a patch drawn on the creature (belly, muzzle, moss highlight)
 *   detail      a decorative line or dot inside the creature
 *   mark        one of the nine marks (4.4): part `mark-n` when filled, `mark-n-socket` while still to come
 *   freckle     one of the three seeded freckles (4.1 "Seed")
 *   wardrobe    a worn item (4.9)
 *   feature     eyes, brows, mouth, nose, whiskers: must reach 3:1 against what they sit on
 *   fx          sparkles, the "z", confetti
 */
export type ShapeRole = 'shadow' | 'silhouette' | 'surface' | 'detail' | 'mark' | 'freckle' | 'wardrobe' | 'feature' | 'fx';

/** Paint of a shape. A colour is '#RRGGBB' or `url(#gradientId)`; an absent fill or stroke is not drawn. */
export interface ShapeStyle {
  fill?: string;
  fillOpacity?: number;
  stroke?: string;
  /** In the units of the shape's own coordinates (the stage transform scales it with the shape). */
  strokeWidth?: number;
  strokeOpacity?: number;
  strokeLinecap?: 'round' | 'butt';
  strokeLinejoin?: 'round' | 'miter';
  /** Whole-shape opacity. */
  opacity?: number;
}

interface ShapeBase extends ShapeStyle {
  /** Stable name, unique inside its layer: a React key, a test handle ('body', 'mark-3', 'eye-left'). */
  part: string;
  role: ShapeRole;
}
export interface EllipseShape extends ShapeBase {
  kind: 'ellipse';
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}
export interface CircleShape extends ShapeBase {
  kind: 'circle';
  cx: number;
  cy: number;
  r: number;
}
export interface RectShape extends ShapeBase {
  kind: 'rect';
  x: number;
  y: number;
  width: number;
  height: number;
  /** Corner radius. */
  rx: number;
}
export interface PathShape extends ShapeBase {
  kind: 'path';
  /** SVG path data with absolute commands only (M L H V C Q A Z). */
  d: string;
}
export type Shape = EllipseShape | CircleShape | RectShape | PathShape;

export interface GradientStop {
  /** 0 to 1. */
  offset: number;
  color: string;
  opacity?: number;
}
/** Gradients use gradientUnits="userSpaceOnUse": their coordinates are in the same space as the shapes. */
export type GradientDef =
  | { kind: 'linear'; id: string; x1: number; y1: number; x2: number; y2: number; stops: GradientStop[] }
  | { kind: 'radial'; id: string; cx: number; cy: number; r: number; stops: GradientStop[] };

/** The static content of one rig layer: one <Svg> holding <Defs> and the shapes in paint order. */
export interface LayerArt {
  defs: GradientDef[];
  shapes: Shape[];
}

export const EMPTY_LAYER: LayerArt = { defs: [], shapes: [] };

// ---------------------------------------------------------------------------------------------------
// Numbers and points
// ---------------------------------------------------------------------------------------------------

/** A coordinate as it is written into path data: at most two decimals, never "-0", never exponent form. */
export function num(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? '0' : String(rounded);
}
export function round2(value: number): number {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

const DEG = Math.PI / 180;

/**
 * The point at `radius` from `centre` in direction `degrees`, in SCREEN convention: 0 = right, 90 = down,
 * 270 = up (the convention of the fan in 4.2: "200 to 340 degrees (the upper arc)").
 */
export function polar(centre: Point, radius: number, degrees: number): Point {
  return { x: centre.x + radius * Math.cos(degrees * DEG), y: centre.y + radius * Math.sin(degrees * DEG) };
}

/** `point` turned by `degrees` (clockwise on screen) about `about`. */
export function rotatePoint(point: Point, about: Point, degrees: number): Point {
  const cos = Math.cos(degrees * DEG);
  const sin = Math.sin(degrees * DEG);
  const dx = point.x - about.x;
  const dy = point.y - about.y;
  return { x: about.x + dx * cos - dy * sin, y: about.y + dx * sin + dy * cos };
}

/** The top edge (`side` -1) or bottom edge (+1) of an axis-aligned ellipse at `x`; the centre line outside it. */
export function ellipseEdgeY(ellipse: { cx: number; cy: number; rx: number; ry: number }, x: number, side: -1 | 1): number {
  const t = (x - ellipse.cx) / ellipse.rx;
  if (Math.abs(t) >= 1) return ellipse.cy;
  return ellipse.cy + side * ellipse.ry * Math.sqrt(1 - t * t);
}

// ---------------------------------------------------------------------------------------------------
// Shape constructors
// ---------------------------------------------------------------------------------------------------

export function ellipse(part: string, role: ShapeRole, cx: number, cy: number, rx: number, ry: number, style: ShapeStyle): EllipseShape {
  return { kind: 'ellipse', part, role, cx: round2(cx), cy: round2(cy), rx: round2(rx), ry: round2(ry), ...style };
}
export function circle(part: string, role: ShapeRole, cx: number, cy: number, r: number, style: ShapeStyle): CircleShape {
  return { kind: 'circle', part, role, cx: round2(cx), cy: round2(cy), r: round2(r), ...style };
}
export function rect(part: string, role: ShapeRole, x: number, y: number, width: number, height: number, rx: number, style: ShapeStyle): RectShape {
  return { kind: 'rect', part, role, x: round2(x), y: round2(y), width: round2(width), height: round2(height), rx: round2(rx), ...style };
}
export function path(part: string, role: ShapeRole, d: string, style: ShapeStyle): PathShape {
  return { kind: 'path', part, role, d, ...style };
}

/** Path data of an ellipse turned by `degrees` about its centre (two arcs). */
export function rotatedEllipsePath(cx: number, cy: number, rx: number, ry: number, degrees: number): string {
  const start = rotatePoint({ x: cx + rx, y: cy }, { x: cx, y: cy }, degrees);
  const end = rotatePoint({ x: cx - rx, y: cy }, { x: cx, y: cy }, degrees);
  const arc = `A${num(rx)} ${num(ry)} ${num(degrees)} 1 0`;
  return `M${num(start.x)} ${num(start.y)} ${arc} ${num(end.x)} ${num(end.y)} ${arc} ${num(start.x)} ${num(start.y)} Z`;
}
/** An ellipse turned about its centre, as a path (the renderer never needs a per-shape transform). */
export function tiltedEllipse(
  part: string, role: ShapeRole, cx: number, cy: number, rx: number, ry: number, degrees: number, style: ShapeStyle
): Shape {
  if (degrees === 0) return ellipse(part, role, cx, cy, rx, ry, style);
  return path(part, role, rotatedEllipsePath(cx, cy, rx, ry, degrees), style);
}

/** Path data of a rounded rectangle centred on (cx, cy) and turned by `degrees`. */
export function rotatedRectPath(cx: number, cy: number, width: number, height: number, radius: number, degrees: number): string {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  const hw = width / 2;
  const hh = height / 2;
  const at = (x: number, y: number): string => {
    const p = rotatePoint({ x: cx + x, y: cy + y }, { x: cx, y: cy }, degrees);
    return `${num(p.x)} ${num(p.y)}`;
  };
  if (r === 0) return `M${at(-hw, -hh)} L${at(hw, -hh)} L${at(hw, hh)} L${at(-hw, hh)} Z`;
  const arc = `A${num(r)} ${num(r)} 0 0 1`;
  return (
    `M${at(-hw + r, -hh)} L${at(hw - r, -hh)} ${arc} ${at(hw, -hh + r)} L${at(hw, hh - r)} ${arc} ${at(hw - r, hh)} ` +
    `L${at(-hw + r, hh)} ${arc} ${at(-hw, hh - r)} L${at(-hw, -hh + r)} ${arc} ${at(-hw + r, -hh)} Z`
  );
}

/**
 * A soft round glow: a circle filled with a radial gradient that fades to nothing at its edge.
 * Returns the gradient to declare in the layer's defs and the shape that uses it.
 */
export function softGlow(part: string, id: string, cx: number, cy: number, r: number, colour: string, opacity: number): { def: GradientDef; shape: CircleShape } {
  return {
    def: { kind: 'radial', id, cx: round2(cx), cy: round2(cy), r: round2(r), stops: [{ offset: 0, color: colour, opacity }, { offset: 0.55, color: colour, opacity: round2(opacity * 0.6) }, { offset: 1, color: colour, opacity: 0 }] },
    shape: circle(part, 'shadow', cx, cy, r, { fill: `url(#${id})` }),
  };
}

/** A four-point star with concave sides (the sparkle of 4.1, the stars of the Duskloaf, the glints of the fan). */
export function fourPointStarPath(cx: number, cy: number, radius: number, waist = 0.18): string {
  const w = radius * waist;
  const p = (x: number, y: number): string => `${num(cx + x)} ${num(cy + y)}`;
  return (
    `M${p(0, -radius)} Q${p(w, -w)} ${p(radius, 0)} Q${p(w, w)} ${p(0, radius)} ` +
    `Q${p(-w, w)} ${p(-radius, 0)} Q${p(-w, -w)} ${p(0, -radius)} Z`
  );
}

// ---------------------------------------------------------------------------------------------------
// Path data: reading, placing, measuring
// ---------------------------------------------------------------------------------------------------

type PathCommand = { cmd: string; args: number[] };

const ARG_COUNT: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

/** Splits path data into commands; repeated argument groups become repeated commands. */
export function parsePath(d: string): PathCommand[] {
  const out: PathCommand[] = [];
  const pattern = /([MLHVCSQTAZmlhvcsqtaz])([^MLHVCSQTAZmlhvcsqtaz]*)/g;
  let match = pattern.exec(d);
  while (match !== null) {
    const cmd = match[1];
    const args = (match[2].match(/-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? []).map(Number);
    const count = ARG_COUNT[cmd.toUpperCase()];
    if (count === 0) {
      out.push({ cmd, args: [] });
    } else {
      if (args.length === 0 || args.length % count !== 0) throw new TypeError(`bad path data near "${match[0].trim()}"`);
      for (let i = 0; i < args.length; i += count) {
        // After the first pair, extra pairs of a moveto are linetos.
        const follow = cmd === 'M' ? 'L' : cmd === 'm' ? 'l' : cmd;
        out.push({ cmd: i === 0 ? cmd : follow, args: args.slice(i, i + count) });
      }
    }
    match = pattern.exec(d);
  }
  return out;
}

/**
 * Places a face-kit path (spec 4.1 writes them about the origin, e.g. the smile `M-6 0 Q0 5 6 0`): every
 * coordinate is scaled by `scale` and moved to (cx, cy). Absolute M, L, Q, C and Z only.
 */
export function placePath(d: string, cx: number, cy: number, scale = 1): string {
  return parsePath(d)
    .map(({ cmd, args }) => {
      if (cmd === 'Z') return 'Z';
      if (!'MLQC'.includes(cmd)) throw new TypeError(`placePath supports M, L, Q, C and Z, not ${cmd}`);
      const placed = args.map((value, index) => num((index % 2 === 0 ? cx : cy) + value * scale));
      return `${cmd}${placed.join(' ')}`;
    })
    .join(' ');
}

function arcPoints(from: Point, rxIn: number, ryIn: number, rotation: number, large: boolean, sweep: boolean, to: Point): Point[] {
  // SVG 1.1 implementation notes F.6.5: endpoint to centre parameterisation.
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (rx === 0 || ry === 0 || (from.x === to.x && from.y === to.y)) return [to];
  const phi = rotation * DEG;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (from.x - to.x) / 2;
  const dy = (from.y - to.y) / 2;
  const x1 = cos * dx + sin * dy;
  const y1 = -sin * dx + cos * dy;
  const lambda = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (lambda > 1) {
    rx *= Math.sqrt(lambda);
    ry *= Math.sqrt(lambda);
  }
  const numerator = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
  const denominator = rx * rx * y1 * y1 + ry * ry * x1 * x1;
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, numerator / denominator));
  const cxp = (k * rx * y1) / ry;
  const cyp = (-k * ry * x1) / rx;
  const cx = cos * cxp - sin * cyp + (from.x + to.x) / 2;
  const cy = sin * cxp + cos * cyp + (from.y + to.y) / 2;
  const angle = (ux: number, uy: number, vx: number, vy: number): number => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const theta = angle(1, 0, (x1 - cxp) / rx, (y1 - cyp) / ry);
  let delta = angle((x1 - cxp) / rx, (y1 - cyp) / ry, (-x1 - cxp) / rx, (-y1 - cyp) / ry);
  if (!sweep && delta > 0) delta -= 2 * Math.PI;
  if (sweep && delta < 0) delta += 2 * Math.PI;
  const steps = Math.max(4, Math.ceil(Math.abs(delta) / (Math.PI / 24)));
  const points: Point[] = [];
  for (let i = 1; i <= steps; i += 1) {
    const t = theta + (delta * i) / steps;
    const ex = rx * Math.cos(t);
    const ey = ry * Math.sin(t);
    points.push({ x: cos * ex - sin * ey + cx, y: sin * ex + cos * ey + cy });
  }
  return points;
}

const CURVE_STEPS = 16;

/** The path as points dense enough to measure it (curves and arcs are sampled). */
export function pathPoints(d: string): Point[] {
  const points: Point[] = [];
  let current: Point = { x: 0, y: 0 };
  let start: Point = { x: 0, y: 0 };
  let lastControl: Point | null = null;
  let lastKind = '';
  for (const { cmd, args } of parsePath(d)) {
    const upper = cmd.toUpperCase();
    const relative = cmd !== upper;
    const ox = relative ? current.x : 0;
    const oy = relative ? current.y : 0;
    if (upper === 'M' || upper === 'L') {
      current = { x: ox + args[0], y: oy + args[1] };
      if (upper === 'M') start = current;
      points.push(current);
    } else if (upper === 'H') {
      current = { x: ox + args[0], y: current.y };
      points.push(current);
    } else if (upper === 'V') {
      current = { x: current.x, y: oy + args[0] };
      points.push(current);
    } else if (upper === 'C' || upper === 'S') {
      const reflected: Point =
        lastControl !== null && (lastKind === 'C' || lastKind === 'S')
          ? { x: 2 * current.x - lastControl.x, y: 2 * current.y - lastControl.y }
          : current;
      const c1: Point = upper === 'C' ? { x: ox + args[0], y: oy + args[1] } : reflected;
      const rest = upper === 'C' ? args.slice(2) : args;
      const c2: Point = { x: ox + rest[0], y: oy + rest[1] };
      const end: Point = { x: ox + rest[2], y: oy + rest[3] };
      for (let i = 1; i <= CURVE_STEPS; i += 1) {
        const t = i / CURVE_STEPS;
        const u = 1 - t;
        points.push({
          x: u * u * u * current.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * end.x,
          y: u * u * u * current.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * end.y,
        });
      }
      lastControl = c2;
      current = end;
    } else if (upper === 'Q' || upper === 'T') {
      const reflected: Point =
        lastControl !== null && (lastKind === 'Q' || lastKind === 'T')
          ? { x: 2 * current.x - lastControl.x, y: 2 * current.y - lastControl.y }
          : current;
      const c: Point = upper === 'Q' ? { x: ox + args[0], y: oy + args[1] } : reflected;
      const rest = upper === 'Q' ? args.slice(2) : args;
      const end: Point = { x: ox + rest[0], y: oy + rest[1] };
      for (let i = 1; i <= CURVE_STEPS; i += 1) {
        const t = i / CURVE_STEPS;
        const u = 1 - t;
        points.push({ x: u * u * current.x + 2 * u * t * c.x + t * t * end.x, y: u * u * current.y + 2 * u * t * c.y + t * t * end.y });
      }
      lastControl = c;
      current = end;
    } else if (upper === 'A') {
      const end: Point = { x: ox + args[5], y: oy + args[6] };
      points.push(...arcPoints(current, args[0], args[1], args[2], args[3] !== 0, args[4] !== 0, end));
      current = end;
    } else if (upper === 'Z') {
      current = start;
      points.push(current);
    }
    lastKind = upper;
    if (upper !== 'C' && upper !== 'S' && upper !== 'Q' && upper !== 'T') lastControl = null;
  }
  return points;
}

export function boxOfPoints(points: readonly Point[]): Box {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const { x, y } of points) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

export function unionBox(a: Box | null, b: Box): Box {
  if (a === null) return b;
  return { minX: Math.min(a.minX, b.minX), minY: Math.min(a.minY, b.minY), maxX: Math.max(a.maxX, b.maxX), maxY: Math.max(a.maxY, b.maxY) };
}

/** The box a shape paints, its stroke included, in the shape's own coordinates. */
export function shapeBox(shape: Shape): Box {
  const pad = shape.stroke !== undefined ? (shape.strokeWidth ?? 1) / 2 : 0;
  let box: Box;
  if (shape.kind === 'ellipse') {
    box = { minX: shape.cx - shape.rx, minY: shape.cy - shape.ry, maxX: shape.cx + shape.rx, maxY: shape.cy + shape.ry };
  } else if (shape.kind === 'circle') {
    box = { minX: shape.cx - shape.r, minY: shape.cy - shape.r, maxX: shape.cx + shape.r, maxY: shape.cy + shape.r };
  } else if (shape.kind === 'rect') {
    box = { minX: shape.x, minY: shape.y, maxX: shape.x + shape.width, maxY: shape.y + shape.height };
  } else {
    box = boxOfPoints(pathPoints(shape.d));
  }
  return { minX: box.minX - pad, minY: box.minY - pad, maxX: box.maxX + pad, maxY: box.maxY + pad };
}

// ---------------------------------------------------------------------------------------------------
// The stage transform
// ---------------------------------------------------------------------------------------------------

/** A scale about a pivot: what turns full-size coordinates (spec 4.2) into the drawn size of a stage. */
export interface PivotScale {
  pivot: Point;
  scaleX: number;
  scaleY: number;
}

/** The SVG `transform` attribute of a pivot scale, for the <G> that wraps a layer's shapes. */
export function pivotScaleAttribute({ pivot, scaleX, scaleY }: PivotScale): string {
  return `translate(${num(pivot.x)} ${num(pivot.y)}) scale(${scaleX.toFixed(4)} ${scaleY.toFixed(4)}) translate(${num(-pivot.x)} ${num(-pivot.y)})`;
}

export function applyPivotScale(point: Point, { pivot, scaleX, scaleY }: PivotScale): Point {
  return { x: pivot.x + (point.x - pivot.x) * scaleX, y: pivot.y + (point.y - pivot.y) * scaleY };
}

export function scaleBox(box: Box, transform: PivotScale): Box {
  const a = applyPivotScale({ x: box.minX, y: box.minY }, transform);
  const b = applyPivotScale({ x: box.maxX, y: box.maxY }, transform);
  return { minX: Math.min(a.x, b.x), minY: Math.min(a.y, b.y), maxX: Math.max(a.x, b.x), maxY: Math.max(a.y, b.y) };
}
