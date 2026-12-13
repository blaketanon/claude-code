// The drawing data the renderer consumes: five layers per view, deterministic from the seed, every shape
// inside the 200 x 200 viewBox, marks that only fill, wardrobe within the stage limit.
import * as fc from 'fast-check';

import { PET_CANVAS, PET_LAYERS, PET_MOODS, SPECIES_ORDER, STAGE_SCALE, STAGES, WEARABLE_LIMIT } from '@/contracts/constants';
import { arbStage } from '@/contracts/testing/arbitraries';
import type { PetMood, PetView, SpeciesId, Stage } from '@/contracts/types';

import { shiftHue } from '../colour';
import { buildConfetti, buildPetDrawing, buildPetSilhouette, portraitViewBox } from '../drawing';
import type { PetDrawing } from '../drawing';
import type { Box, Shape } from '../geometry';
import { parsePath, scaleBox, shapeBox } from '../geometry';
import { FACE_KIT, POSES, restTransform } from '../rig';
import { MARK_COUNT, markPart, SPECIES_DATA } from '../species';
import { WEARABLE_IDS } from '../wardrobe';

const THEMES = ['light', 'dark'] as const;
const WARDROBES: readonly string[][] = [
  [], ['scarf_teal'], ['scarf_plum', 'knitted_hat'], ['scarf_sun', 'leaf_cap'], ['knitted_hat', 'carried_object'], ['leaf_cap', 'carried_object', 'palette_dawn'],
];

function view(species: SpeciesId, stage: Stage, mood: PetMood = 'content', changes: Partial<PetView> = {}): PetView {
  return { species, stage, mood, marks: 5, seed: 123456789, wearing: [], theme: 'light', reducedMotion: true, a11yLabel: '', ...changes };
}

function everyDrawing(visit: (drawing: PetDrawing, label: string) => void): number {
  let count = 0;
  for (const species of SPECIES_ORDER) {
    for (const stage of STAGES) {
      for (const mood of PET_MOODS) {
        for (const theme of THEMES) {
          visit(buildPetDrawing(view(species, stage, mood, { theme })), `${species} stage ${stage} ${mood} ${theme}`);
          count += 1;
        }
      }
    }
  }
  return count;
}

const numbersOf = (shape: Shape): number[] => {
  const style = [shape.strokeWidth, shape.fillOpacity, shape.strokeOpacity, shape.opacity].filter((value): value is number => value !== undefined);
  if (shape.kind === 'ellipse') return [...style, shape.cx, shape.cy, shape.rx, shape.ry];
  if (shape.kind === 'circle') return [...style, shape.cx, shape.cy, shape.r];
  if (shape.kind === 'rect') return [...style, shape.x, shape.y, shape.width, shape.height, shape.rx];
  return [...style, ...parsePath(shape.d).flatMap((command) => command.args)];
};

const inside = (box: Box): boolean => box.minX >= 0 && box.minY >= 0 && box.maxX <= PET_CANVAS.viewBox && box.maxY <= PET_CANVAS.viewBox;

describe('buildPetDrawing: the five rig layers', () => {
  it('4.1 layering: every species x stage x mood x theme has the five layers of PET_LAYERS, with art in back, body and face', () => {
    const count = everyDrawing((drawing, label) => {
      expect(Object.keys(drawing.layers).sort()).toEqual([...PET_LAYERS].sort());
      expect(drawing.viewBox).toEqual({ width: 200, height: 200 });
      expect(drawing.layers.back.shapes[0]).toMatchObject({ part: 'shadow', kind: 'ellipse', fill: '#000000', fillOpacity: 0.12 });
      expect(drawing.layers.body.shapes.length).toBeGreaterThan(3);
      expect(drawing.layers.face.shapes.length).toBeGreaterThanOrEqual(3);
      for (const layer of PET_LAYERS) {
        const parts = drawing.layers[layer].shapes.map((shape) => shape.part);
        // Glints may repeat a mark's name with a suffix, but no two shapes of a layer share a name.
        if (new Set(parts).size !== parts.length) throw new Error(`${label} ${layer}: duplicate part in ${parts.join(', ')}`);
      }
    });
    expect(count).toBe(3 * 5 * 9 * 2);
  });

  it('4.1 canvas: every shape of every species x stage x mood x theme x wardrobe x seed lies inside the 200 x 200 viewBox', () => {
    let shapes = 0;
    for (const species of SPECIES_ORDER) {
      for (const stage of STAGES) {
        for (const mood of PET_MOODS) {
          for (const theme of THEMES) {
            for (const wearing of WARDROBES) {
              for (const seed of [0, 7, 123456789, 0xffffffff]) {
                const drawing = buildPetDrawing(view(species, stage, mood, { theme, wearing, seed, marks: 9 }));
                for (const layer of PET_LAYERS) {
                  for (const shape of drawing.layers[layer].shapes) {
                    const box = scaleBox(shapeBox(shape), drawing.scale);
                    if (!inside(box)) throw new Error(`${species} stage ${stage} ${mood} ${theme} [${wearing.join(',')}] ${layer}/${shape.part} leaves the viewBox: ${JSON.stringify(box)}`);
                    shapes += 1;
                  }
                }
                expect(inside(drawing.bounds)).toBe(true);
              }
            }
          }
        }
      }
    }
    expect(shapes).toBeGreaterThan(100_000);
  });

  it('4.1 canvas: the creature also stays inside the canvas in its static pose (tilt, lean, swell) and at the top of a jump', () => {
    const corners = (box: Box): [number, number][] => [[box.minX, box.minY], [box.maxX, box.minY], [box.minX, box.maxY], [box.maxX, box.maxY]];
    for (const species of SPECIES_ORDER) {
      for (const stage of STAGES) {
        for (const mood of PET_MOODS) {
          const drawing = buildPetDrawing(view(species, stage, mood, { seed: 0xffffffff, marks: 9 }));
          const motion = POSES[mood].motion;
          const lift = motion.kind === 'jump' ? motion.height : motion.kind === 'hops' ? motion.height : 0;
          for (const layer of PET_LAYERS) {
            const rest = restTransform(mood, layer);
            const radians = (rest.rotate * Math.PI) / 180;
            for (const shape of drawing.layers[layer].shapes) {
              for (const [x, y] of corners(scaleBox(shapeBox(shape), drawing.scale))) {
                const dx = (x - PET_CANVAS.pivot.x) * rest.scaleX;
                const dy = (y - PET_CANVAS.pivot.y) * rest.scaleY;
                const px = PET_CANVAS.pivot.x + dx * Math.cos(radians) - dy * Math.sin(radians) + rest.translateX;
                const py = PET_CANVAS.pivot.y + dx * Math.sin(radians) + dy * Math.cos(radians) + rest.translateY;
                if (px < 0 || px > 200 || py - (layer === 'back' ? 0 : lift) < 0 || py > 200) {
                  throw new Error(`${species} stage ${stage} ${mood} ${layer}/${shape.part} leaves the canvas at rest: (${px.toFixed(1)}, ${py.toFixed(1)})`);
                }
              }
            }
          }
        }
      }
    }
  });

  it('every number in every shape is finite, every colour is a hex colour or a declared gradient, and paths use absolute commands only', () => {
    everyDrawing((drawing, label) => {
      for (const layer of PET_LAYERS) {
        const art = drawing.layers[layer];
        const gradients = new Set(art.defs.map((def) => `url(#${def.id})`));
        expect(new Set(art.defs.map((def) => def.id)).size).toBe(art.defs.length);
        for (const def of art.defs) {
          expect(def.stops.length).toBeGreaterThanOrEqual(2);
          for (const stop of def.stops) expect(stop.color).toMatch(/^#[0-9A-F]{6}$/i);
        }
        for (const shape of art.shapes) {
          for (const value of numbersOf(shape)) if (!Number.isFinite(value)) throw new Error(`${label} ${shape.part}: ${value}`);
          for (const colour of [shape.fill, shape.stroke]) {
            if (colour === undefined) continue;
            if (!/^#[0-9A-F]{6}$/i.test(colour) && !gradients.has(colour)) throw new Error(`${label} ${layer}/${shape.part}: colour ${colour} is neither hex nor a gradient of this layer`);
          }
          if (shape.fill === undefined && shape.stroke === undefined) throw new Error(`${label} ${shape.part} paints nothing`);
          if (shape.kind === 'path') expect(shape.d).toMatch(/^M[-0-9. MLHVCQAZ]+$/);
        }
      }
    });
  });

  it('4.1 stage scale: the transform is the stage scale about the ground centre (100,170), times the seeded width', () => {
    for (const species of SPECIES_ORDER) {
      for (const stage of STAGES) {
        const drawing = buildPetDrawing(view(species, stage));
        expect(drawing.scale.pivot).toEqual({ x: 100, y: 170 });
        expect(drawing.scale.scaleY).toBe(STAGE_SCALE[stage]);
        expect(drawing.scale.scaleX).toBeCloseTo(STAGE_SCALE[stage] * drawing.appearance.bodyWidthScale, 10);
        expect(drawing.transform).toBe(`translate(100 170) scale(${drawing.scale.scaleX.toFixed(4)} ${drawing.scale.scaleY.toFixed(4)}) translate(-100 -170)`);
      }
    }
    // The creature grows with its stage.
    for (const species of SPECIES_ORDER) {
      const heights = STAGES.map((stage) => {
        const { bounds } = buildPetDrawing(view(species, stage));
        return bounds.maxY - bounds.minY;
      });
      for (let i = 1; i < heights.length; i += 1) expect(heights[i]).toBeGreaterThan(heights[i - 1]);
    }
  });

  it('4.1 pose table: each mood draws its own face, and the static fx are one z, one sparkle, or three sparkles', () => {
    for (const species of SPECIES_ORDER) {
      for (const stage of STAGES) {
        const faces = new Map<string, PetMood>();
        for (const mood of PET_MOODS) {
          const drawing = buildPetDrawing(view(species, stage, mood));
          const fx = drawing.layers.fx.shapes.map((shape) => shape.part);
          if (POSES[mood].fx === 'none') expect(fx).toEqual([]);
          if (POSES[mood].fx === 'z') expect(fx).toEqual(['z']);
          if (POSES[mood].fx === 'sparkle') expect(fx).toEqual(['sparkle']);
          if (POSES[mood].fx === 'sparkles') expect(fx).toEqual(['sparkle-1', 'sparkle-2', 'sparkle-3']);
          expect(drawing.pose).toBe(POSES[mood]);
          // No two moods of one creature are the same picture: face, fx and rest pose together are unique.
          const signature = JSON.stringify([drawing.layers.face.shapes, fx, drawing.rest]);
          const twin = faces.get(signature);
          if (twin !== undefined) throw new Error(`${species} stage ${stage}: ${mood} is drawn exactly like ${twin}`);
          faces.set(signature, mood);
        }
      }
    }
  });

  it('4.1 pose table: the static poses carry the tilts, the lean, the lowered sleep and the proud swell', () => {
    expect(restTransform('content', 'body')).toEqual({ translateX: 0, translateY: 0, rotate: 0, scaleX: 1, scaleY: 1 });
    expect(Math.abs(restTransform('playful', 'body').rotate)).toBe(6);
    expect(restTransform('listening', 'signature').rotate).toBe(8);
    expect(restTransform('sleepy', 'face').translateY).toBe(3);
    expect(restTransform('concerned_loving', 'body')).toMatchObject({ rotate: 4, scaleX: 1.03, scaleY: 1.03 });
    expect(restTransform('proud', 'body').scaleX).toBe(1.05);
    expect(restTransform('proud', 'face').translateY).toBe(-2);
    // The shadow never moves.
    for (const mood of PET_MOODS) expect(restTransform(mood, 'back')).toEqual({ translateX: 0, translateY: 0, rotate: 0, scaleX: 1, scaleY: 1 });
  });

  it('4.1 face kit: the kit carries the spec geometry, and a blink closes open eyes only', () => {
    expect(FACE_KIT.eye).toEqual({ rx: 6, ry: 8, gap: 28, highlight: { r: 2, dx: -2, dy: -3 } });
    expect(FACE_KIT.eyePaths).toEqual({ happy: 'M-6 0 Q0 -7 6 0', sleep: 'M-6 0 Q0 5 6 0' });
    expect(FACE_KIT.mouthPaths).toEqual({ smile: 'M-6 0 Q0 5 6 0', big: 'M-8 0 Q0 9 8 0 Z', flat: 'M-5 0 L5 0', wavy: 'M-6 0 Q-3 4 0 0 Q3 4 6 0' });
    expect(FACE_KIT.eyeScaleByStage).toEqual({ 1: 1.15, 2: 1.1, 3: 1.05, 4: 1.02, 5: 1 });
    expect(STAGE_SCALE).toEqual({ 1: 0.62, 2: 0.74, 3: 0.86, 4: 0.95, 5: 1 });
    for (const species of SPECIES_ORDER) {
      const open = buildPetDrawing(view(species, 3, 'content'));
      const blink = buildPetDrawing(view(species, 3, 'content'), { blink: true });
      expect(blink.layers.face.shapes).not.toEqual(open.layers.face.shapes);
      expect(blink.layers.face.shapes.filter((shape) => shape.part.startsWith('eye-')).every((shape) => shape.kind === 'path' && shape.fill === undefined)).toBe(true);
      expect(blink.layers.body).toEqual(open.layers.body);
      // Smiling eyes do not blink.
      expect(buildPetDrawing(view(species, 3, 'joyful'), { blink: true }).layers.face).toEqual(buildPetDrawing(view(species, 3, 'joyful')).layers.face);
    }
  });

  it('R-MARK-1 / 4.4: exactly the first `marks` of the nine marks are drawn FILLED, in anchor order; the rest are sockets', () => {
    // What a filled mark is painted with, by species (4.2 "Marks"): the test knows the paint, not only the name.
    const filledPaint = (species: SpeciesId, drawing: PetDrawing): { kind: Shape['kind']; fill: string } => {
      if (species === 'cairnlet') return { kind: 'circle', fill: shiftHue(SPECIES_DATA.cairnlet.palette.accent, drawing.appearance.accentHueShift) };
      if (species === 'lullmere') return { kind: 'circle', fill: '#FFF6E5' };
      return { kind: 'path', fill: '#FFE9A8' };
    };
    const centre = (shape: Shape): { x: number; y: number } => {
      const box = shapeBox({ ...shape, stroke: undefined });
      return { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 };
    };
    const width = (shape: Shape): number => {
      const box = shapeBox({ ...shape, stroke: undefined });
      return box.maxX - box.minX;
    };
    const range = (from: number, to: number): number[] => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);
    let drawings = 0;
    for (const species of SPECIES_ORDER) {
      for (const stage of STAGES) {
        const anchors = SPECIES_DATA[species].geometry(stage).marks;
        expect(anchors).toHaveLength(9);
        for (const theme of THEMES) {
          for (let marks = 0; marks <= 9; marks += 1) {
            const drawing = buildPetDrawing(view(species, stage, 'content', { marks, theme }));
            const label = `${species} stage ${stage} ${theme} marks ${marks}`;
            const all = PET_LAYERS.flatMap((layer) => drawing.layers[layer].shapes).filter((shape) => shape.role === 'mark');
            const filled = all.filter((shape) => /^mark-\d$/.test(shape.part));
            const sockets = all.filter((shape) => /^mark-\d-socket$/.test(shape.part));
            const extras = all.filter((shape) => !filled.includes(shape) && !sockets.includes(shape));
            const numberOf = (shape: Shape): number => Number(shape.part.split('-')[1]);

            // Exactly `marks` are filled, and they are marks 1..marks: the first anchors, in anchor order.
            expect({ label, filled: filled.map(numberOf) }).toEqual({ label, filled: range(1, marks) });
            expect({ label, sockets: sockets.map(numberOf) }).toEqual({ label, sockets: range(marks + 1, 9) });
            expect(filled.length + sockets.length).toBe(9);
            expect(drawing.marksFilled).toBe(marks);
            if (marks === 0) expect(filled).toEqual([]);
            if (marks === 9) expect(sockets).toEqual([]);

            const paint = filledPaint(species, drawing);
            for (const shape of filled) {
              // A filled mark is solid, in the species' mark colour, on its anchor.
              expect({ label, part: shape.part, kind: shape.kind, fill: shape.fill, fillOpacity: shape.fillOpacity, opacity: shape.opacity }).toEqual({
                label, part: shape.part, kind: paint.kind, fill: paint.fill, fillOpacity: undefined, opacity: undefined,
              });
              const anchor = anchors[numberOf(shape) - 1];
              expect(centre(shape).x).toBeCloseTo(anchor.x, 1);
              expect(centre(shape).y).toBeCloseTo(anchor.y, 1);
            }
            for (const shape of sockets) {
              // A socket is never painted like a filled mark: no solid fill, never the mark colour, and smaller.
              const solid = shape.fill !== undefined && (shape.fillOpacity ?? 1) >= 1 && (shape.opacity ?? 1) >= 1;
              expect({ label, part: shape.part, solid, markColour: shape.fill === paint.fill }).toEqual({ label, part: shape.part, solid: false, markColour: false });
              const anchor = anchors[numberOf(shape) - 1];
              expect(centre(shape).x).toBeCloseTo(anchor.x, 1);
              expect(centre(shape).y).toBeCloseTo(anchor.y, 1);
            }
            if (filled.length > 0 && sockets.length > 0) expect(Math.max(...sockets.map(width))).toBeLessThan(Math.min(...filled.map(width)));
            // Glints and glows belong to filled marks only.
            for (const shape of extras) {
              expect(shape.part).toMatch(/^mark-\d-(glint|glow)$/);
              expect(numberOf(shape)).toBeLessThanOrEqual(marks);
            }
            // No other shape is dressed as a mark.
            const strays = PET_LAYERS.flatMap((layer) => drawing.layers[layer].shapes).filter((shape) => shape.role !== 'mark' && /^mark-/.test(shape.part));
            expect(strays).toEqual([]);
            drawings += 1;
          }
        }
        // Out-of-range counts are clamped, never thrown on.
        expect(buildPetDrawing(view(species, stage, 'content', { marks: 40 })).marksFilled).toBe(9);
        expect(buildPetDrawing(view(species, stage, 'content', { marks: -3 })).marksFilled).toBe(0);
      }
    }
    expect(drawings).toBe(3 * 5 * 2 * 10);
    expect(MARK_COUNT).toBe(9);
    expect([markPart(1, true), markPart(9, true), markPart(1, false), markPart(9, false)]).toEqual(['mark-1', 'mark-9', 'mark-1-socket', 'mark-9-socket']);
  });

  it('R-MARK-1 / 4.4: marks only fill: one more mark turns exactly one socket into a filled mark and changes nothing else about the marks', () => {
    for (const species of SPECIES_ORDER) {
      for (const stage of STAGES) {
        for (const seed of [7, 123456789]) {
          for (const wearing of [[], ['palette_dawn']]) {
            let previous: Shape[] = [];
            for (let marks = 0; marks <= 9; marks += 1) {
              const drawing = buildPetDrawing(view(species, stage, 'content', { marks, seed, wearing }));
              const filled = PET_LAYERS.flatMap((layer) => drawing.layers[layer].shapes).filter((shape) => /^mark-\d$/.test(shape.part));
              expect(filled).toHaveLength(marks);
              // Everything that was filled stays filled, exactly as it was.
              expect(filled.slice(0, previous.length)).toEqual(previous);
              previous = filled;
            }
          }
        }
      }
    }
  });

  it('4.2 marks: the Cairnlet and Duskloaf anchors are the spec coordinates; the Lullmere pearls sit at 206 + 16k degrees', () => {
    expect(SPECIES_DATA.cairnlet.geometry(5).marks).toEqual([
      { x: 64, y: 122 }, { x: 73, y: 116 }, { x: 82, y: 112 }, { x: 91, y: 110 }, { x: 100, y: 109 }, { x: 109, y: 110 }, { x: 118, y: 112 }, { x: 127, y: 116 }, { x: 136, y: 122 },
    ]);
    expect(SPECIES_DATA.duskloaf.geometry(5).marks).toEqual([
      { x: 62, y: 108 }, { x: 74, y: 102 }, { x: 88, y: 100 }, { x: 102, y: 100 }, { x: 116, y: 101 }, { x: 130, y: 104 }, { x: 142, y: 110 }, { x: 144, y: 126 }, { x: 140, y: 142 },
    ]);
    const pearls = SPECIES_DATA.lullmere.geometry(5).marks;
    const hub = { x: 100, y: 142 - 28 + 5 };
    pearls.forEach((pearl, k) => {
      const degrees = (Math.atan2(pearl.y - hub.y, pearl.x - hub.x) * 180) / Math.PI;
      expect((degrees + 360) % 360).toBeCloseTo(206 + 16 * k, 6);
      // Just inside the rim of a fan of radius 40.
      expect(Math.hypot(pearl.x - hub.x, pearl.y - hub.y)).toBeLessThan(40);
      expect(Math.hypot(pearl.x - hub.x, pearl.y - hub.y)).toBeGreaterThan(0.85 * 40 - 0.001);
    });
  });

  it('4.2 stages: each stage adds what its drawing notes say', () => {
    const parts = (species: SpeciesId, stage: Stage): string[] => {
      const drawing = buildPetDrawing(view(species, stage));
      return [...drawing.layers.back.shapes, ...drawing.layers.body.shapes, ...drawing.layers.signature.shapes, ...drawing.layers.face.shapes].map((shape) => shape.part);
    };
    const count = (list: string[], pattern: RegExp): number => list.filter((part) => pattern.test(part)).length;
    // Cairnlet: no arms, moss or stack at stage 1; then 1, 2, 3, 4 stones; fern at 4; lamp, flowers and seams at 5.
    expect(STAGES.map((stage) => count(parts('cairnlet', stage), /^stone-\d$/))).toEqual([0, 1, 2, 3, 4]);
    expect(parts('cairnlet', 1)).toEqual(expect.arrayContaining(['brow-dot']));
    expect(parts('cairnlet', 1)).not.toEqual(expect.arrayContaining(['moss']));
    expect(count(parts('cairnlet', 1), /^arm-/)).toBe(0);
    expect(count(parts('cairnlet', 2), /^arm-/)).toBe(2);
    expect(count(parts('cairnlet', 3), /^rosette-\d$/)).toBe(3);
    expect(count(parts('cairnlet', 4), /^fern-leaflet-/)).toBe(5);
    expect(count(parts('cairnlet', 4), /^speckle-/)).toBe(6);
    expect(parts('cairnlet', 4)).toEqual(expect.arrayContaining(['stone-moss']));
    expect(parts('cairnlet', 5)).toEqual(expect.arrayContaining(['lamp', 'lamp-glow', 'seam-left', 'seam-right']));
    expect(count(parts('cairnlet', 5), /^flower-\d$/)).toBe(5);
    // Lullmere: one fan plate, then three, then five; feet from stage 2; halo and glints at 5. No spiral anywhere.
    expect(STAGES.map((stage) => count(parts('lullmere', stage), /^fan-plate-\d$/))).toEqual([1, 3, 5, 5, 5]);
    expect(STAGES.map((stage) => count(parts('lullmere', stage), /^foot-\d$/))).toEqual([0, 4, 4, 4, 4]);
    expect(count(parts('lullmere', 3), /^cheek-freckle-/)).toBe(6);
    expect(count(parts('lullmere', 4), /^ear-(left|right)-frill-/)).toBe(6);
    expect(count(parts('lullmere', 5), /^fan-glint-/)).toBe(3);
    expect(parts('lullmere', 5)).toEqual(expect.arrayContaining(['halo']));
    // Duskloaf: bib and whiskers from 3; tufts and constellation lines from 4; rim-light and glowing tail tip at 5.
    expect(STAGES.map((stage) => count(parts('duskloaf', stage), /^whisker-/))).toEqual([0, 0, 4, 4, 4]);
    expect(STAGES.map((stage) => count(parts('duskloaf', stage), /^bib$/))).toEqual([0, 0, 1, 1, 1]);
    expect(STAGES.map((stage) => count(parts('duskloaf', stage), /^ear-(left|right)-tuft$/))).toEqual([0, 0, 0, 2, 2]);
    expect(STAGES.map((stage) => count(parts('duskloaf', stage), /^constellation$/))).toEqual([0, 0, 0, 1, 1]);
    expect(parts('duskloaf', 5)).toEqual(expect.arrayContaining(['rim-light', 'tail-glow']));
  });

  it('4.2 Duskloaf: its neutral look is the half lid from stage 2, and the hatchling keeps fully open eyes', () => {
    const lids = (stage: Stage, mood: PetMood): number => buildPetDrawing(view('duskloaf', stage, mood)).layers.face.shapes.filter((shape) => /-lid$/.test(shape.part)).length;
    expect(lids(1, 'content')).toBe(0);
    for (const stage of [2, 3, 4, 5] as const) expect(lids(stage, 'content')).toBe(2);
    expect(lids(3, 'listening')).toBe(0);
  });

  it('4.9 wardrobe: at most WEARABLE_LIMIT items are drawn (none, one, one, two, two by stage) and unknown ids are ignored; one item per place (WEARABLE_PLACE of the contracts)', () => {
    expect(WEARABLE_LIMIT).toEqual({ 1: 0, 2: 1, 3: 1, 4: 2, 5: 2 });
    for (const species of SPECIES_ORDER) {
      for (const stage of STAGES) {
        const drawing = buildPetDrawing(view(species, stage, 'content', { wearing: ['mystery_item', ...WEARABLE_IDS] }));
        expect(drawing.worn.length).toBe(WEARABLE_LIMIT[stage]);
        const wardrobe = PET_LAYERS.flatMap((layer) => drawing.layers[layer].shapes).filter((shape) => shape.role === 'wardrobe');
        expect(wardrobe.length > 0).toBe(WEARABLE_LIMIT[stage] > 0);
      }
      // One item per place (WEARABLE_PLACE): two scarves share one neck anchor, so the second gives way to the hat.
      expect(buildPetDrawing(view(species, 5, 'content', { wearing: ['scarf_teal', 'scarf_plum', 'knitted_hat'] })).worn).toEqual(['scarf_teal', 'knitted_hat']);
      // Two items in two places are both drawn, in any order, once the stage allows two.
      for (const pair of [['scarf_plum', 'leaf_cap'], ['knitted_hat', 'carried_object'], ['carried_object', 'scarf_sun']]) {
        expect(buildPetDrawing(view(species, 4, 'content', { wearing: pair })).worn).toEqual(pair);
      }
      expect(buildPetDrawing(view(species, 2, 'content', { wearing: ['scarf_sun', 'leaf_cap'] })).worn).toEqual(['scarf_sun']);
      expect(buildPetDrawing(view(species, 1, 'content', { wearing: ['scarf_teal'] })).worn).toEqual([]);
    }
    // Scarf colours are the unlock list's.
    const scarf = (id: string): string | undefined =>
      buildPetDrawing(view('cairnlet', 3, 'content', { wearing: [id] })).layers.body.shapes.find((shape) => shape.part === 'scarf')?.stroke;
    expect(scarf('scarf_teal')).toBe('#1F6F6B');
    expect(scarf('scarf_plum')).toBe('#6B3FA0');
    expect(scarf('scarf_sun')).toBe('#E6C65C');
  });

  it('determinism: the same view always gives the same drawing, byte for byte', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...SPECIES_ORDER), arbStage, fc.constantFrom(...PET_MOODS), fc.constantFrom(...THEMES), fc.integer({ min: 0, max: 0xffffffff }),
        fc.integer({ min: 0, max: 9 }), fc.constantFrom(...WARDROBES),
        (species, stage, mood, theme, seed, marks, wearing) => {
          const a = buildPetDrawing(view(species, stage, mood, { theme, seed, marks, wearing }));
          const b = buildPetDrawing(view(species, stage, mood, { theme, seed, marks, wearing: [...wearing] }));
          expect(JSON.stringify(a)).toBe(JSON.stringify(b));
          expect(JSON.stringify(buildConfetti({ species, stage, seed }))).toBe(JSON.stringify(buildConfetti({ species, stage, seed })));
        }
      ),
      { numRuns: 150 }
    );
  });

  it('determinism: `reducedMotion` and the label do not change the art; theme changes only colours', () => {
    for (const species of SPECIES_ORDER) {
      const still = buildPetDrawing(view(species, 4, 'proud', { reducedMotion: true, a11yLabel: 'a' }));
      const moving = buildPetDrawing(view(species, 4, 'proud', { reducedMotion: false, a11yLabel: 'b' }));
      expect(moving.layers).toEqual(still.layers);
      const dark = buildPetDrawing(view(species, 4, 'proud', { theme: 'dark' }));
      expect(dark.layers.body.shapes.map((shape) => shape.part)).toEqual(still.layers.body.shapes.map((shape) => shape.part));
      // Only stroke widths differ between the themes (the Duskloaf's rim is a little wider on dark).
      expect(Math.abs(dark.bounds.maxY - still.bounds.maxY)).toBeLessThan(1.5);
    }
  });

  it('celebrating: sixteen confetti rectangles in palette colours, inside the viewBox, for motion mode only', () => {
    for (const species of SPECIES_ORDER) {
      for (const stage of STAGES) {
        const confetti = buildConfetti({ species, stage, seed: 99 });
        expect(confetti).toHaveLength(16);
        const drawing = buildPetDrawing(view(species, stage, 'celebrating'));
        for (const piece of confetti) {
          expect(piece.role).toBe('fx');
          expect(piece.fill).toMatch(/^#[0-9A-F]{6}$/i);
          expect(inside(scaleBox(shapeBox(piece), drawing.scale))).toBe(true);
        }
        // The static pose shows three still sparkles instead.
        expect(drawing.layers.fx.shapes).toHaveLength(3);
      }
    }
  });

  it('portraitViewBox frames the creature and its shadow in a square that stays inside the canvas', () => {
    for (const species of SPECIES_ORDER) {
      for (const stage of STAGES) {
        const drawing = buildPetDrawing(view(species, stage, 'sleepy'));
        const [x, y, w, h] = portraitViewBox(drawing.bounds).split(' ').map(Number);
        expect(w).toBe(h);
        expect(x).toBeGreaterThanOrEqual(0);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(x + w).toBeLessThanOrEqual(200);
        expect(y + h).toBeLessThanOrEqual(200);
        expect(x).toBeLessThanOrEqual(drawing.bounds.minX);
        expect(x + w).toBeGreaterThanOrEqual(drawing.bounds.maxX);
        expect(y).toBeLessThanOrEqual(drawing.bounds.minY);
        expect(y + h).toBeGreaterThanOrEqual(drawing.bounds.maxY);
      }
      // A hatchling fills far more of a portrait than of the full canvas.
      const hatchling = buildPetDrawing(view(species, 1));
      expect(Number(portraitViewBox(hatchling.bounds).split(' ')[2])).toBeLessThan(120);
    }
  });

  it('silhouettes: one flat colour, no face, marks or shadow, inside the viewBox (3.1 "peek at how it grows")', () => {
    for (const species of SPECIES_ORDER) {
      for (const stage of STAGES) {
        const silhouette = buildPetSilhouette({ species, stage, seed: 5 }, '#5A5F6E');
        expect(silhouette.shapes.length).toBeGreaterThan(2);
        for (const shape of silhouette.shapes) {
          expect([shape.fill, shape.stroke].filter((colour) => colour !== undefined).every((colour) => colour === '#5A5F6E')).toBe(true);
          expect(shape.fillOpacity).toBeUndefined();
          expect(['silhouette', 'surface', 'detail']).toContain(shape.role);
        }
        expect(inside(silhouette.bounds)).toBe(true);
      }
    }
  });
});
