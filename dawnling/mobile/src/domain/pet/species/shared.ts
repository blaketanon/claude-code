// Helpers the three species share: the freckle anchors of 4.1, mark sockets, and a few path builders.
// Pure: no react, react-native or expo import.
import type { Point, Shape, ShapeStyle } from '../geometry';
import { circle, num, path, polar } from '../geometry';

/** How many marks a creature has (4.4) and how many freckle anchors a species offers (4.1). */
export const MARK_COUNT = 9;
export const FRECKLE_ANCHOR_COUNT = 12;
export const FRECKLES_PER_CREATURE = 3;

/**
 * 4.1 "Seed" (1): twelve anchors on the LOWER body at 70% of the body radius, at angles 200 to 340 degrees in
 * twelve equal steps. The spec measures these angles counter-clockwise from the right (200-340 is the lower
 * half), so on screen they are the same sweep with y turned over.
 */
export function freckleAnchors(body: { cx: number; cy: number; rx: number; ry: number }): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < FRECKLE_ANCHOR_COUNT; i += 1) {
    const degrees = 200 + (140 * i) / (FRECKLE_ANCHOR_COUNT - 1);
    const radians = (degrees * Math.PI) / 180;
    out.push({ x: body.cx + 0.7 * body.rx * Math.cos(radians), y: body.cy - 0.7 * body.ry * Math.sin(radians) });
  }
  return out;
}

/** The three seeded freckles as small dots. */
export function freckleShapes(anchors: readonly Point[], chosen: readonly number[], radius: number, style: ShapeStyle): Shape[] {
  return chosen
    .filter((index) => index >= 0 && index < anchors.length)
    .map((index, n) => circle(`freckle-${n + 1}`, 'freckle', anchors[index].x, anchors[index].y, radius, style));
}

/**
 * The part name of the n-th mark (n = 1..9). A FILLED mark is `mark-n`; one still to come is `mark-n-socket`.
 * The name is the only thing that says which is which without knowing a species' paint, so it is decided
 * here, once, and never by a species file. Extra shapes of a filled mark take the name as a prefix
 * (`mark-n-glint`, `mark-n-glow`).
 */
export function markPart(n: number, filled: boolean): string {
  return filled ? `mark-${n}` : `mark-${n}-socket`;
}

/**
 * The nine marks (R-MARK-1, 4.4): the first `filledCount` anchors, in anchor order, are drawn by `filled`; each
 * of the rest is a quiet socket drawn by `socket`, so the creature always shows where its marks will be without
 * ever looking emptied (they only fill). Each callback is handed the part name its main shape must carry.
 */
export function markShapes(
  anchors: readonly Point[],
  filledCount: number,
  filled: (at: Point, part: string) => Shape[],
  socket: (at: Point, part: string) => Shape[]
): Shape[] {
  return anchors.flatMap((at, index) => (index < filledCount ? filled(at, markPart(index + 1, true)) : socket(at, markPart(index + 1, false))));
}

const p = (point: Point): string => `${num(point.x)} ${num(point.y)}`;

/** A box with one radius for its two top corners and another for its two bottom corners. */
export function loafPath(x: number, y: number, width: number, height: number, topRadius: number, bottomRadius: number): string {
  const right = x + width;
  const bottom = y + height;
  return (
    `M${num(x + topRadius)} ${num(y)} L${num(right - topRadius)} ${num(y)} A${num(topRadius)} ${num(topRadius)} 0 0 1 ${num(right)} ${num(y + topRadius)} ` +
    `L${num(right)} ${num(bottom - bottomRadius)} A${num(bottomRadius)} ${num(bottomRadius)} 0 0 1 ${num(right - bottomRadius)} ${num(bottom)} ` +
    `L${num(x + bottomRadius)} ${num(bottom)} A${num(bottomRadius)} ${num(bottomRadius)} 0 0 1 ${num(x)} ${num(bottom - bottomRadius)} ` +
    `L${num(x)} ${num(y + topRadius)} A${num(topRadius)} ${num(topRadius)} 0 0 1 ${num(x + topRadius)} ${num(y)} Z`
  );
}

/**
 * The part of an ellipse above a horizontal line, closed by a hem of `scallops` rounded dips (the moss cap).
 * `hemY` is the line; `dip` is how far each scallop hangs below it.
 */
export function scallopedCapPath(
  ellipse: { cx: number; cy: number; rx: number; ry: number }, hemY: number, scallops: number, dip: number
): string {
  const t = (hemY - ellipse.cy) / ellipse.ry;
  const half = ellipse.rx * Math.sqrt(Math.max(0, 1 - t * t));
  const left = ellipse.cx - half;
  const right = ellipse.cx + half;
  const step = (right - left) / scallops;
  let d = `M${num(left)} ${num(hemY)} A${num(ellipse.rx)} ${num(ellipse.ry)} 0 0 1 ${num(right)} ${num(hemY)}`;
  for (let i = 0; i < scallops; i += 1) {
    const from = right - step * i;
    d += ` Q${num(from - step / 2)} ${num(hemY + dip * 2)} ${num(from - step)} ${num(hemY)}`;
  }
  return `${d} Z`;
}

/** Five round petals about a centre, as one path (the Cairnlet's five-dot flowers). */
export function fiveDotFlowerPath(cx: number, cy: number, ring: number, petal: number): string {
  let d = '';
  for (let i = 0; i < 5; i += 1) {
    const c = polar({ x: cx, y: cy }, ring, -90 + i * 72);
    d += `${i === 0 ? '' : ' '}M${num(c.x + petal)} ${num(c.y)} A${num(petal)} ${num(petal)} 0 1 0 ${num(c.x - petal)} ${num(c.y)} A${num(petal)} ${num(petal)} 0 1 0 ${num(c.x + petal)} ${num(c.y)} Z`;
  }
  return d;
}

/** An open polyline through points. */
export function polylinePath(points: readonly Point[]): string {
  return points.map((point, index) => `${index === 0 ? 'M' : 'L'}${p(point)}`).join(' ');
}

/** A soft sheen on the upper left of a body: one translucent white ellipse. */
export function sheen(cx: number, cy: number, rx: number, ry: number, opacity: number): Shape {
  return path(
    'sheen', 'detail',
    `M${num(cx - rx)} ${num(cy + ry * 0.4)} Q${num(cx - rx * 0.6)} ${num(cy - ry)} ${num(cx + rx)} ${num(cy - ry * 0.7)} Q${num(cx)} ${num(cy - ry * 0.1)} ${num(cx - rx)} ${num(cy + ry * 0.4)} Z`,
    { fill: '#FFFFFF', fillOpacity: opacity }
  );
}
