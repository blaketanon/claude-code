// Cairnlet (default name Pebb): a squat river pebble balancing a growing stack of stones. Spec 4.2.
// All numbers are full-size coordinates in the 200 x 200 viewBox, ground line y = 170.
//
// Where this drawing departs from the numbers of 4.2, and why: the arms are tilted 14 degrees and drawn in front
// of the flanks at (56,136) / (144,136) (behind the body only a sliver showed); the lichen rosettes sit lower
// on the left flank, near (68,156), clear of the cheek and the arm; the `half` lid takes the belly's colour.
// Pure: no react, react-native or expo import.
import type { Stage } from '@/contracts/types';

import { mix } from '../colour';
import type { GradientDef, Point, Shape } from '../geometry';
import { circle, ellipse, num, path, rotatedEllipsePath, softGlow, tiltedEllipse } from '../geometry';
import { FACE_KIT, OUTLINE_WIDTH } from '../rig';
import { fiveDotFlowerPath, freckleAnchors, freckleShapes, markShapes, scallopedCapPath, sheen } from './shared';
import type { DrawContext, FaceSpec, GlyphShape, SpeciesDef, SpeciesPalette, StageGeometry } from './types';

/** 4.2 "Palette", exactly as written. */
const C = {
  body: '#9AA3AE',
  belly: '#C9CFD6',
  outlineLight: '#5C6672',
  outlineDark: '#C9CFD6',
  stoneDark: '#7B8591',
  stoneLight: '#B4BCC6',
  moss: '#4E7A3C',
  mossLight: '#8DB86B',
  accent: '#E6C65C',
  features: '#2E3440',
  cheeks: '#E8A6A0',
  lamp: '#FFE08A',
  flower: '#FFFFFF',
} as const;

const palette: SpeciesPalette = {
  body: C.body,
  belly: C.belly,
  outlineLight: C.outlineLight,
  outlineDark: C.outlineDark,
  features: C.features,
  cheeks: C.cheeks,
  accent: C.accent,
  dawnAccent: '#F2A88C',
  sparkle: C.lamp,
  faceSurfaces: [
    { feature: C.features, surface: C.body },
    { feature: C.features, surface: C.belly },
  ],
  named: { stoneDark: C.stoneDark, stoneLight: C.stoneLight, moss: C.moss, mossHighlight: C.mossLight, lichenLamp: C.lamp, flower: C.flower },
};

/** Body ellipse cx 100 cy 130 rx 46 ry 38 with a 50 px flat base at y = 166. */
const BODY = { cx: 100, cy: 130, rx: 46, ry: 38 } as const;
const BODY_PATH = 'M75 166 L125 166 C140 166 146 150 146 130 A46 38 0 0 0 54 130 C54 150 60 166 75 166 Z';
const BODY_TOP = BODY.cy - BODY.ry;

/** Lichen dots r 2.5 at the nine anchors of 4.2. */
const MARKS: readonly Point[] = [
  { x: 64, y: 122 }, { x: 73, y: 116 }, { x: 82, y: 112 }, { x: 91, y: 110 }, { x: 100, y: 109 },
  { x: 109, y: 110 }, { x: 118, y: 112 }, { x: 127, y: 116 }, { x: 136, y: 122 },
];

/** The stack: ellipses on x = 100 rising from y = 90, each nudged 2-3 px alternately left and right. */
const STONES = [
  { cx: 102, cy: 87, rx: 16, ry: 8, fill: C.stoneDark, tilt: -3 },
  { cx: 97.5, cy: 74, rx: 13, ry: 7, fill: C.stoneLight, tilt: 4 },
  { cx: 102, cy: 62.5, rx: 10, ry: 6, fill: C.stoneDark, tilt: -4 },
  { cx: 98.5, cy: 52.5, rx: 7, ry: 5, fill: C.stoneLight, tilt: 3 },
] as const;
/** Stones by stage: none, 1, 2, 3, 4. */
const STONE_COUNT: Record<Stage, number> = { 1: 0, 2: 1, 3: 2, 4: 3, 5: 4 };

function stackTop(stage: Stage): number {
  const count = STONE_COUNT[stage];
  if (count === 0) return BODY_TOP;
  const top = STONES[count - 1];
  return top.cy - top.ry - (stage === 5 ? 9 : 0);
}

function geometry(stage: Stage): StageGeometry {
  const top = stackTop(stage);
  return {
    body: BODY,
    shadow: { cx: 100, cy: 176, rx: 44, ry: 7 },
    marks: MARKS,
    markRadius: 2.5,
    freckles: freckleAnchors(BODY),
    fx: {
      z: { x: 136, y: Math.max(52, top + 10) },
      sparkle: { x: 126, y: Math.max(48, top + 8) },
      sparkles: [
        { x: 48, y: 104 },
        { x: 128, y: Math.max(46, top + 6) },
        { x: 156, y: 112 },
      ],
    },
    wardrobe: {
      scarf: { left: { x: 55.5, y: 147 }, right: { x: 144.5, y: 147 }, dip: 9, width: 9, knot: { x: 128, y: 155 } },
      hat: { at: { x: 100, y: 97 }, width: 50, under: true },
      carry: { x: 156, y: 146 },
    },
  };
}

function face(ctx: DrawContext): FaceSpec {
  const k = FACE_KIT.eyeScaleByStage[ctx.stage];
  return {
    centre: { x: 100, y: 134 },
    eyeGap: FACE_KIT.eye.gap,
    eyeRx: FACE_KIT.eye.rx * k,
    eyeRy: FACE_KIT.eye.ry * k,
    eyeScale: k,
    eyeStyle: 'dot',
    eyeColour: C.features,
    pupil: null,
    highlight: '#FFFFFF',
    lineColour: C.features,
    // The eyes sit on the belly patch, so the lid takes its colour and the eye simply reads as lowered.
    lidColour: C.belly,
    lidLine: null,
    lid: { cover: FACE_KIT.halfLidCover, arch: -1.7 },
    lidByMood: {},
    softLidCover: 0,
    mouth: { x: 100, y: 145 },
    mouthScale: 1,
    mouthColour: C.features,
    tongue: C.cheeks,
    cheeks: { colour: C.cheeks, dx: 13, dy: 9.5, rx: FACE_KIT.cheek.rx, ry: FACE_KIT.cheek.ry },
    eyesByMood: {},
    mouthByMood: {},
  };
}

/** Moss by stage: a cap over the top 20% with a 3-scallop hem, then a cape over the top 35% with 5 scallops. */
function mossHem(stage: Stage): { hemY: number; scallops: number; dip: number } | null {
  if (stage === 1) return null;
  if (stage === 2) return { hemY: BODY_TOP + 0.2 * 2 * BODY.ry, scallops: 3, dip: 3.5 };
  return { hemY: BODY_TOP + 0.35 * 2 * BODY.ry, scallops: 5, dip: 3.5 };
}

function fern(ctx: DrawContext): Shape[] {
  // A curled frond with five leaflets, rising on the right from (140,120).
  const stem = 'M140 121 C149 114 157 105 157.5 95 C157.8 88 151.5 85.5 149 89.5 C147.4 92.2 150.2 95 152.6 93.2';
  const leaflets: readonly [number, number, number][] = [
    [146.5, 112.5, -62], [150.2, 119.4, 28], [153, 104.5, -70], [157.6, 110.6, 20], [160.8, 101.2, 8],
  ];
  return [
    ...leaflets.map(([x, y, tilt], i) =>
      path(`fern-leaflet-${i + 1}`, 'silhouette', rotatedEllipsePath(x, y, 4.6, 2.1, tilt), {
        fill: C.mossLight, stroke: ctx.theme === 'light' ? C.moss : ctx.outline, strokeWidth: ctx.line(1.1), strokeLinejoin: 'round',
      })
    ),
    path('fern-stem', 'silhouette', stem, { stroke: ctx.theme === 'light' ? C.moss : C.mossLight, strokeWidth: ctx.line(2.2), strokeLinecap: 'round', strokeLinejoin: 'round' }),
  ];
}

function body(ctx: DrawContext): Shape[] {
  const { stage, outline } = ctx;
  const stroke = { stroke: outline, strokeWidth: ctx.line(OUTLINE_WIDTH), strokeLinejoin: 'round' as const };
  const shapes: Shape[] = [
    ellipse('foot-left', 'silhouette', 80, 167, 10, 6, { fill: C.stoneDark, ...stroke }),
    ellipse('foot-right', 'silhouette', 120, 167, 10, 6, { fill: C.stoneDark, ...stroke }),
    path('body', 'silhouette', BODY_PATH, { fill: C.body, ...stroke }),
    ellipse('belly', 'surface', 100, 142, 26, 18, { fill: C.belly }),
    sheen(74, 112, 13, 9, stage === 1 ? 0.3 : 0.2),
  ];
  if (stage >= 4) {
    // Six faint body speckles (r 1.5, 20% opacity).
    const speckles: readonly [number, number][] = [[63, 132], [69, 151], [84, 160], [117, 161], [131, 151], [137, 133]];
    speckles.forEach(([x, y], i) => shapes.push(circle(`speckle-${i + 1}`, 'detail', x, y, 1.5, { fill: C.features, fillOpacity: 0.2 })));
  }
  if (stage === 5) {
    // Thin gold seam lines across the body, like mended pottery.
    const seam = { stroke: ctx.accent, strokeWidth: ctx.line(1.2), strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
    shapes.push(
      path('seam-right', 'detail', 'M141 147.5 Q134 151 135.5 157 Q136.5 161.5 130.5 165.5', seam),
      path('seam-right-branch', 'detail', 'M135 153.5 Q131 151.5 127.5 153', seam),
      path('seam-left', 'detail', 'M85 165 Q89.5 160 87.5 154', seam)
    );
  }
  const hem = mossHem(stage);
  if (hem !== null) {
    shapes.push(path('moss', 'silhouette', scallopedCapPath(BODY, hem.hemY, hem.scallops, hem.dip), { fill: C.moss, ...stroke }));
    if (stage >= 3) {
      shapes.push(
        ellipse('moss-tuft-left', 'surface', 80, 103, 7, 3, { fill: C.mossLight }),
        ellipse('moss-tuft-right', 'surface', 121, 106, 6, 2.8, { fill: C.mossLight })
      );
    } else {
      shapes.push(ellipse('moss-tuft', 'surface', 84, 99.5, 6, 2.4, { fill: C.mossLight }));
    }
  }
  if (stage === 5) {
    // Five white five-dot flowers in the moss.
    const flowers: readonly [number, number][] = [[66, 110], [79, 97], [100, 101], [122, 98], [134, 110]];
    flowers.forEach(([x, y], i) => {
      shapes.push(
        path(`flower-${i + 1}`, 'detail', fiveDotFlowerPath(x, y, 2.3, 1.25), { fill: C.flower }),
        circle(`flower-${i + 1}-heart`, 'detail', x, y, 1, { fill: ctx.accent })
      );
    });
  }
  if (stage >= 3) {
    // Three lichen rosettes (r 3, 4, 3) on the left flank.
    const rosettes: readonly [number, number, number][] = [[62.5, 150, 3], [68, 157, 4], [77, 161, 3]];
    rosettes.forEach(([x, y, r], i) => {
      shapes.push(
        circle(`rosette-${i + 1}`, 'detail', x, y, r, { fill: ctx.accent, stroke: mix(ctx.accent, C.features, 0.45), strokeWidth: ctx.line(0.8) }),
        circle(`rosette-${i + 1}-eye`, 'detail', x, y, r * 0.4, { fill: mix(ctx.accent, '#FFFFFF', 0.55) })
      );
    });
  }
  if (stage >= 4) shapes.push(...fern(ctx));
  if (stage >= 2) {
    // Arms rest in front of the flanks.
    shapes.push(
      tiltedEllipse('arm-left', 'silhouette', 56, 136, 7, 10, 14, { fill: C.body, ...stroke }),
      tiltedEllipse('arm-right', 'silhouette', 144, 136, 7, 10, -14, { fill: C.body, ...stroke })
    );
  }
  if (stage === 1) {
    // One lichen dot r 3 on the brow.
    shapes.push(circle('brow-dot', 'detail', 100, 104, 3, { fill: ctx.accent, stroke: mix(ctx.accent, C.features, 0.45), strokeWidth: ctx.line(0.8) }));
  }
  const markRadius = ctx.geometry.markRadius * Math.min(1.35, ctx.line(1));
  shapes.push(
    ...markShapes(
      ctx.geometry.marks,
      ctx.marks,
      (at, i) => [circle(`mark-${i + 1}`, 'mark', at.x, at.y, markRadius, { fill: ctx.accent, stroke: mix(ctx.accent, C.features, 0.5), strokeWidth: ctx.line(0.8) })],
      (at, i) => [circle(`mark-${i + 1}`, 'mark', at.x, at.y, markRadius * 0.72, { stroke: stage >= 3 ? C.mossLight : C.outlineLight, strokeWidth: ctx.line(0.9), strokeOpacity: 0.55 })]
    ),
    ...freckleShapes(ctx.geometry.freckles, ctx.freckles, 1.7, { fill: C.features, fillOpacity: 0.32 })
  );
  return shapes;
}

function signature(ctx: DrawContext, defs: GradientDef[]): Shape[] {
  const { stage, outline } = ctx;
  const stroke = { stroke: outline, strokeWidth: ctx.line(OUTLINE_WIDTH), strokeLinejoin: 'round' as const };
  const count = STONE_COUNT[stage];
  const shapes: Shape[] = [];
  for (let i = 0; i < count; i += 1) {
    const stone = STONES[i];
    shapes.push(
      tiltedEllipse(`stone-${i + 1}`, 'silhouette', stone.cx, stone.cy, stone.rx, stone.ry, stone.tilt, { fill: stone.fill, ...stroke }),
      ellipse(`stone-${i + 1}-sheen`, 'detail', stone.cx - stone.rx * 0.32, stone.cy - stone.ry * 0.38, stone.rx * 0.36, stone.ry * 0.22, { fill: '#FFFFFF', fillOpacity: 0.34 })
    );
    if (stage >= 4 && i === 1) {
      // Moss on the middle stone.
      shapes.push(
        path('stone-moss', 'surface', scallopedCapPath({ cx: stone.cx, cy: stone.cy, rx: stone.rx - 0.4, ry: stone.ry - 0.4 }, stone.cy - 1.2, 3, 1.3), {
          fill: C.moss, stroke: outline, strokeWidth: ctx.line(1.2), strokeLinejoin: 'round',
        })
      );
    }
  }
  if (stage === 5) {
    // The top stone carries a lichen lamp: circle r 4 with a glow r 10 at 35%.
    const top = STONES[3];
    const lampY = top.cy - top.ry - 3.2;
    const glow = softGlow('lamp-glow', ctx.gradientId('lamp'), top.cx, lampY, 12, C.lamp, 0.6);
    defs.push(glow.def);
    shapes.push(
      glow.shape,
      circle('lamp', 'silhouette', top.cx, lampY, 4, { fill: C.lamp, stroke: outline, strokeWidth: ctx.line(1.6) }),
      circle('lamp-glint', 'detail', top.cx - 1.3, lampY - 1.3, 1.1, { fill: '#FFFFFF', fillOpacity: 0.85 })
    );
  }
  return shapes;
}

function glyph(stage: Stage, _theme: 'light' | 'dark', asleep: boolean): GlyphShape[] {
  const shapes: GlyphShape[] = [{ kind: 'ellipse', cx: 100, cy: 131, rx: 46, ry: 37, rotate: 0, fill: C.body }];
  const stones = Math.min(STONE_COUNT[stage], 3);
  for (let i = 0; i < stones; i += 1) {
    const stone = STONES[i];
    shapes.push({ kind: 'ellipse', cx: stone.cx, cy: stone.cy, rx: stone.rx, ry: stone.ry, rotate: 0, fill: stone.fill });
  }
  if (stones === 0) shapes.push({ kind: 'ellipse', cx: 100, cy: 106, rx: 4, ry: 4, rotate: 0, fill: C.accent });
  for (const x of [86, 114]) {
    shapes.push(
      asleep
        ? { kind: 'roundedRect', cx: x, cy: 136, width: 12, height: 3, radius: 1.5, rotate: 0, fill: C.features }
        : { kind: 'ellipse', cx: x, cy: 134, rx: 6, ry: 8, rotate: 0, fill: C.features }
    );
  }
  return shapes;
}

export const cairnlet: SpeciesDef = {
  id: 'cairnlet',
  palette,
  geometry,
  face,
  faceExtras: () => [],
  draw: (ctx) => {
    const signatureDefs: GradientDef[] = [];
    return { back: [], body: body(ctx), signature: signature(ctx, signatureDefs), defs: { signature: signatureDefs } };
  },
  glyph,
  pod: {
    // A squat pebble pod with one small stone resting on it.
    outline: 'M100 112 C127 112 139 131 139 149 C139 163 124 170 100 170 C76 170 61 163 61 149 C61 131 73 112 100 112 Z',
    hint: `M${num(111)} ${num(107)} A11 5.5 0 1 0 ${num(89)} ${num(107)} A11 5.5 0 1 0 ${num(111)} ${num(107)} Z`,
  },
};
