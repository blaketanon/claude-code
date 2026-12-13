// Test support: what is actually painted under a point of the face layer.
//
// The contrast rules (spec 4.2 "Contrast", 12.8 rule 1) are about a face line against the fill it sits on. A
// palette can declare the right pairs and a drawing can still put the line somewhere else, so the tests ask
// the drawing itself: take a point of an eye, brow or mouth, carry it through the static pose of the face
// wrapper onto the canvas and back into each wrapper underneath, and find the fills that contain it, topmost
// first. Translucent fills are composited over the first opaque one (or the background).
import { PET_CANVAS } from '@/contracts/constants';
import type { PetLayer } from '@/contracts/constants';

import { isHexColour, mix } from '../colour';
import { PET_BACKGROUND } from '../drawing';
import type { PetDrawing } from '../drawing';
import type { Box, GradientDef, Point, Shape, ShapeRole } from '../geometry';
import { boxOfPoints, pathPoints, rotatePoint } from '../geometry';
import type { RestTransform } from '../rig';

const PIVOT = PET_CANVAS.pivot;

/** A wrapper's rest transform applied to a point (rig.ts `restTransformAttribute`: scale, turn, then move, about the pivot). */
export function applyRest(p: Point, t: RestTransform): Point {
  const turned = rotatePoint({ x: PIVOT.x + (p.x - PIVOT.x) * t.scaleX, y: PIVOT.y + (p.y - PIVOT.y) * t.scaleY }, PIVOT, t.rotate);
  return { x: turned.x + t.translateX, y: turned.y + t.translateY };
}

/** The inverse of `applyRest`. */
export function undoRest(p: Point, t: RestTransform): Point {
  const turned = rotatePoint({ x: p.x - t.translateX, y: p.y - t.translateY }, PIVOT, -t.rotate);
  return { x: PIVOT.x + (turned.x - PIVOT.x) / t.scaleX, y: PIVOT.y + (turned.y - PIVOT.y) / t.scaleY };
}

interface Outline {
  box: Box;
  /** One polygon per subpath. */
  polygons: Point[][];
}
const outlines = new Map<string, Outline>();

function outlineOf(d: string): Outline {
  let outline = outlines.get(d);
  if (outline === undefined) {
    const polygons = d.split(/(?=M)/).map((subpath) => pathPoints(subpath));
    outline = { box: boxOfPoints(polygons.flat()), polygons };
    outlines.set(d, outline);
  }
  return outline;
}

function inPolygon(points: readonly Point[], p: Point): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const a = points[i];
    const b = points[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Whether the FILL of `shape` covers `p` (the shape's own coordinates; a stroke is not counted). */
export function fillContains(shape: Shape, p: Point): boolean {
  if (shape.kind === 'ellipse') return ((p.x - shape.cx) / shape.rx) ** 2 + ((p.y - shape.cy) / shape.ry) ** 2 <= 1;
  if (shape.kind === 'circle') return Math.hypot(p.x - shape.cx, p.y - shape.cy) <= shape.r;
  if (shape.kind === 'rect') return p.x >= shape.x && p.x <= shape.x + shape.width && p.y >= shape.y && p.y <= shape.y + shape.height;
  const { box, polygons } = outlineOf(shape.d);
  if (p.x < box.minX || p.x > box.maxX || p.y < box.minY || p.y > box.maxY) return false;
  return polygons.some((polygon) => inPolygon(polygon, p));
}

/** A gradient's colour and opacity at a point (gradientUnits = userSpaceOnUse, as geometry.ts declares). */
export function gradientAt(def: GradientDef, p: Point): { colour: string; alpha: number } {
  let t: number;
  if (def.kind === 'linear') {
    const dx = def.x2 - def.x1;
    const dy = def.y2 - def.y1;
    t = ((p.x - def.x1) * dx + (p.y - def.y1) * dy) / (dx * dx + dy * dy);
  } else {
    t = Math.hypot(p.x - def.cx, p.y - def.cy) / def.r;
  }
  t = Math.max(0, Math.min(1, t));
  const { stops } = def;
  if (t <= stops[0].offset) return { colour: stops[0].color, alpha: stops[0].opacity ?? 1 };
  for (let i = 1; i < stops.length; i += 1) {
    if (t <= stops[i].offset) {
      const k = (t - stops[i - 1].offset) / (stops[i].offset - stops[i - 1].offset);
      const from = stops[i - 1].opacity ?? 1;
      const to = stops[i].opacity ?? 1;
      return { colour: mix(stops[i - 1].color, stops[i].color, k), alpha: from + (to - from) * k };
    }
  }
  const last = stops[stops.length - 1];
  return { colour: last.color, alpha: last.opacity ?? 1 };
}

function fillAt(shape: Shape, defs: readonly GradientDef[], p: Point): { colour: string; alpha: number } | null {
  if (shape.fill === undefined) return null;
  const alpha = (shape.fillOpacity ?? 1) * (shape.opacity ?? 1);
  if (isHexColour(shape.fill)) return { colour: shape.fill, alpha };
  const def = defs.find((candidate) => `url(#${candidate.id})` === shape.fill);
  if (def === undefined) throw new Error(`${shape.part}: fill ${shape.fill} is not a gradient of its layer`);
  const paint = gradientAt(def, p);
  return { colour: paint.colour, alpha: paint.alpha * alpha };
}

/** Marks and freckles are small decorations ON a surface; a face line is measured against the surface itself. */
const DECORATION_ROLES: readonly ShapeRole[] = ['mark', 'freckle'];
/** The wrappers painted under the face, topmost first (4.1: back, body, signature, face, fx). */
const UNDER_FACE: readonly PetLayer[] = ['face', 'signature', 'body', 'back'];

export interface PaintUnder {
  /** The colour a viewer sees at the point with the face shape itself removed. */
  colour: string;
  /** `layer/part` of the opaque fill at the bottom of the stack, or 'background'. */
  base: string;
  /** A mark or a freckle also covers the point. */
  onDecoration: boolean;
}

/**
 * What is painted under shape number `index` of the face layer at `p` (a point of that shape, in the face
 * layer's own full-size coordinates), in the static pose of `drawing`.
 */
export function paintUnder(drawing: PetDrawing, index: number, p: Point): PaintUnder {
  // Every layer shares the stage transform, so only the wrappers' rest transforms differ between layers.
  const canvas = applyRest(p, drawing.rest.face);
  const translucent: { colour: string; alpha: number }[] = [];
  let base: { colour: string; part: string } = { colour: PET_BACKGROUND[drawing.theme], part: 'background' };
  let onDecoration = false;
  search: for (const layer of UNDER_FACE) {
    const local = undoRest(canvas, drawing.rest[layer]);
    const { shapes, defs } = drawing.layers[layer];
    for (let i = (layer === 'face' ? index : shapes.length) - 1; i >= 0; i -= 1) {
      const shape = shapes[i];
      if (shape.fill === undefined || !fillContains(shape, local)) continue;
      if (DECORATION_ROLES.includes(shape.role)) {
        onDecoration = true;
        continue;
      }
      const paint = fillAt(shape, defs, local);
      if (paint === null || paint.alpha <= 0) continue;
      if (paint.alpha >= 0.995) {
        base = { colour: paint.colour, part: `${layer}/${shape.part}` };
        break search;
      }
      translucent.push(paint);
    }
  }
  let colour = base.colour;
  for (let i = translucent.length - 1; i >= 0; i -= 1) colour = mix(colour, translucent[i].colour, translucent[i].alpha);
  return { colour, base: base.part, onDecoration };
}

/** Points along a shape: the centre line of a path (at most `step` apart), or the edge of an ellipse or circle. */
export function samplePoints(shape: Shape, step = 0.5): Point[] {
  if (shape.kind === 'path') {
    const vertices = pathPoints(shape.d);
    const out: Point[] = [];
    vertices.forEach((b, i) => {
      if (i > 0) {
        const a = vertices[i - 1];
        const pieces = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step);
        for (let k = 1; k < pieces; k += 1) out.push({ x: a.x + ((b.x - a.x) * k) / pieces, y: a.y + ((b.y - a.y) * k) / pieces });
      }
      out.push(b);
    });
    return out;
  }
  if (shape.kind === 'rect') {
    return [{ x: shape.x, y: shape.y }, { x: shape.x + shape.width, y: shape.y }, { x: shape.x + shape.width, y: shape.y + shape.height }, { x: shape.x, y: shape.y + shape.height }];
  }
  const rx = shape.kind === 'ellipse' ? shape.rx : shape.r;
  const ry = shape.kind === 'ellipse' ? shape.ry : shape.r;
  const count = 48;
  return Array.from({ length: count }, (_, i) => ({ x: shape.cx + rx * Math.cos((2 * Math.PI * i) / count), y: shape.cy + ry * Math.sin((2 * Math.PI * i) / count) }));
}
