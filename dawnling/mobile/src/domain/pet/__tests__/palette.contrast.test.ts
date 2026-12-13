// Spec 4.2 "Contrast" and 12.8 rule 1: the test is the authority. WCAG ratios are recomputed here for
//   - outline (or body where there is no outline) against the light and dark backgrounds (>= 3:1),
//   - face features against every surface the palette declares for them (>= 3:1),
//   - every silhouette shape actually drawn, for every species x stage x theme,
//   - every eye, brow and mouth actually drawn, against the fill actually painted under it (./paint.ts),
//   - the pod silhouette at every warmth,
//   - every UI text pair of the theme (>= 4.5:1).
import { PET_MOODS, SPECIES_ORDER, STAGES } from '@/contracts/constants';
import { colors, CONTRAST, TEXT_PAIRS } from '@/contracts/theme/tokens';
import type { PetMood, PetView, SpeciesId, Stage } from '@/contracts/types';

import { contrastRatio, isHexColour, mix, relativeLuminance } from '../colour';
import { buildPetDrawing, PET_BACKGROUND } from '../drawing';
import type { PetDrawing } from '../drawing';
import type { Shape } from '../geometry';
import { buildPodDrawing } from '../pod';
import { SPECIES_DATA } from '../species';
import { applyRest, gradientAt, paintUnder, samplePoints, undoRest } from './paint';

const THEMES = ['light', 'dark'] as const;
const SEEDS = [1, 123456789, 4000000000];

function view(species: SpeciesId, stage: Stage, mood: PetMood, theme: 'light' | 'dark', seed = 123456789, wearing: string[] = [], marks = 9): PetView {
  return { species, stage, mood, marks, seed, wearing, theme, reducedMotion: true, a11yLabel: '' };
}

/** The colour that meets the background at a shape's edge: its stroke when it has one, else its fill. */
function edgeColour(shape: Shape): string | null {
  const colour = shape.stroke ?? shape.fill ?? null;
  return colour !== null && isHexColour(colour) ? colour : null;
}

/** The face lines of 12.8 rule 1: eyes (open ellipses or arcs), brows and the mouth. */
const FACE_LINE = /^(eye-(left|right)|brow-(left|right)|mouth)$/;

/** A face line as it is seen on `under`: its colour, with its own opacity taken into account. */
function seenOn(shape: Shape, under: string): string {
  const colour = edgeColour(shape);
  if (colour === null) throw new Error(`${shape.part} has no flat colour`);
  const alpha = (shape.stroke !== undefined ? shape.strokeOpacity ?? 1 : shape.fillOpacity ?? 1) * (shape.opacity ?? 1);
  return mix(under, colour, alpha);
}

/** Every static face a creature can show: species x stage x theme x mood x blink x (no marks, all marks). */
function everyFace(visit: (drawing: PetDrawing, label: string) => void): number {
  let count = 0;
  for (const species of SPECIES_ORDER) {
    for (const stage of STAGES) {
      for (const theme of THEMES) {
        for (const mood of PET_MOODS) {
          for (const blink of [false, true]) {
            for (const marks of [0, 9]) {
              visit(buildPetDrawing(view(species, stage, mood, theme, 123456789, [], marks), { blink }), `${species} stage ${stage} ${theme} ${mood}${blink ? ' (blink)' : ''} marks ${marks}`);
              count += 1;
            }
          }
        }
      }
    }
  }
  return count;
}

describe('palette.contrast', () => {
  it('the backgrounds are the theme tokens of 12.8', () => {
    expect(PET_BACKGROUND.light).toBe(colors.light.bg);
    expect(PET_BACKGROUND.dark).toBe(colors.dark.bg);
    expect(PET_BACKGROUND).toEqual({ light: '#FBF6EE', dark: '#1E2233' });
  });

  it('WCAG arithmetic: black on white is 21:1, a colour on itself is 1:1', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#9AA3AE', '#9AA3AE')).toBe(1);
    expect(relativeLuminance('#FFFFFF')).toBeCloseTo(1, 5);
    expect(contrastRatio('#FBF6EE', '#1E2233')).toBeCloseTo(contrastRatio('#1E2233', '#FBF6EE'), 10);
  });

  it.each(SPECIES_ORDER)('4.2 contrast: %s outline (or body) reaches 3:1 on the light and on the dark background', (species) => {
    const { palette } = SPECIES_DATA[species];
    expect(contrastRatio(palette.outlineLight, PET_BACKGROUND.light)).toBeGreaterThanOrEqual(CONTRAST.graphics);
    expect(contrastRatio(palette.outlineDark, PET_BACKGROUND.dark)).toBeGreaterThanOrEqual(CONTRAST.graphics);
  });

  it('4.2 contrast: the Duskloaf body needs no outline on a light background (and takes a lilac rim on a dark one)', () => {
    const { palette } = SPECIES_DATA.duskloaf;
    expect(contrastRatio(palette.body, PET_BACKGROUND.light)).toBeGreaterThanOrEqual(CONTRAST.graphics);
    expect(contrastRatio(palette.body, PET_BACKGROUND.dark)).toBeLessThan(CONTRAST.graphics);
    expect(palette.outlineDark).toBe('#9A9CD6');
  });

  it.each(SPECIES_ORDER)('4.2 contrast: %s features reach 3:1 against every surface they sit on', (species) => {
    const { palette } = SPECIES_DATA[species];
    expect(palette.faceSurfaces.length).toBeGreaterThan(0);
    for (const { feature, surface } of palette.faceSurfaces) {
      expect({ feature, surface, ok: contrastRatio(feature, surface) >= CONTRAST.graphics }).toEqual({ feature, surface, ok: true });
    }
    expect(contrastRatio(palette.features, palette.body)).toBeGreaterThanOrEqual(CONTRAST.graphics);
  });

  it('12.8 rule 1: every silhouette shape drawn, for every species x stage x mood x seed, reaches 3:1 on both backgrounds', () => {
    let checked = 0;
    for (const species of SPECIES_ORDER) {
      for (const stage of STAGES) {
        for (const theme of THEMES) {
          for (const mood of PET_MOODS) {
            for (const seed of SEEDS) {
              const drawing = buildPetDrawing(view(species, stage, mood, theme, seed));
              for (const layer of [drawing.layers.body, drawing.layers.signature]) {
                for (const shape of layer.shapes.filter((candidate) => candidate.role === 'silhouette')) {
                  const edge = edgeColour(shape);
                  if (edge === null) throw new Error(`${species} ${stage} ${theme} ${shape.part}: a silhouette needs a flat edge colour`);
                  const ratio = contrastRatio(edge, PET_BACKGROUND[theme]);
                  if (ratio < CONTRAST.graphics) throw new Error(`${species} stage ${stage} ${theme} ${shape.part}: ${edge} is ${ratio.toFixed(2)}:1`);
                  checked += 1;
                }
              }
            }
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(5000);
  });

  it('12.8 rule 1: every face line drawn (eyes, brows, mouth) uses a feature colour the palette declares, and each declared pair reaches 3:1', () => {
    for (const species of SPECIES_ORDER) {
      const { palette } = SPECIES_DATA[species];
      for (const stage of STAGES) {
        for (const theme of THEMES) {
          for (const mood of PET_MOODS) {
            const drawing = buildPetDrawing(view(species, stage, mood, theme));
            const lines = drawing.layers.face.shapes.filter((shape) => FACE_LINE.test(shape.part));
            expect(lines.length).toBeGreaterThanOrEqual(3);
            for (const shape of lines) {
              const colour = edgeColour(shape);
              if (colour === null) throw new Error(`${species} ${shape.part} has no flat colour`);
              const surfaces = palette.faceSurfaces.filter((pair) => pair.feature === colour);
              if (surfaces.length === 0) throw new Error(`${species} ${stage} ${mood} ${shape.part}: ${colour} is not a declared feature colour`);
              for (const { surface } of surfaces) expect(contrastRatio(colour, surface)).toBeGreaterThanOrEqual(CONTRAST.graphics);
            }
          }
        }
      }
    }
  });

  it('the hit test sees what is painted: belly under a mouth, coat under an eye, gradients by position, poses carried through', () => {
    // A Cairnlet's mouth sits on its belly patch and its eyes' outer edge on the body, in every pose (the proud
    // pose widens the body wrapper and raises the face wrapper; the leaning ones turn both together).
    for (const mood of PET_MOODS) {
      const drawing = buildPetDrawing(view('cairnlet', 3, mood, 'light'));
      const shapes = drawing.layers.face.shapes;
      const mouth = shapes.findIndex((shape) => shape.part === 'mouth');
      expect(paintUnder(drawing, mouth, { x: 100, y: 146 })).toMatchObject({ colour: '#C9CFD6', base: 'body/belly' });
      const eye = shapes.findIndex((shape) => shape.part === 'eye-left');
      expect(paintUnder(drawing, eye, { x: 79, y: 130 })).toMatchObject({ colour: '#9AA3AE', base: 'body/body' });
      // Off the creature there is only the background.
      expect(paintUnder(drawing, mouth, { x: 100, y: 20 })).toEqual({ colour: '#FBF6EE', base: 'background', onDecoration: false });
    }
    expect(paintUnder(buildPetDrawing(view('cairnlet', 3, 'content', 'dark')), 0, { x: 100, y: 20 }).colour).toBe('#1E2233');
    // An eye is not "under" itself, but it is under the brow drawn after it.
    const soft = buildPetDrawing(view('lullmere', 2, 'concerned_loving', 'light'));
    const eyeIndex = soft.layers.face.shapes.findIndex((shape) => shape.part === 'eye-left');
    const browIndex = soft.layers.face.shapes.findIndex((shape) => shape.part === 'brow-left');
    expect(paintUnder(soft, eyeIndex, { x: 81, y: 133 }).base).toBe('body/body');
    expect(paintUnder(soft, eyeIndex, { x: 86, y: 138 }).base).toBe('body/belly');
    expect(paintUnder(soft, browIndex, { x: 86, y: 138 }).base).toBe('face/eye-left');
    // The Duskloaf's coat is a gradient from stage 4: the back colour at the top, the body colour lower down.
    const coat = buildPetDrawing(view('duskloaf', 4, 'content', 'light'));
    expect(paintUnder(coat, 0, { x: 100, y: 97 }).colour).toBe('#2A2D5A');
    expect(paintUnder(coat, 0, { x: 70, y: 160 })).toMatchObject({ colour: '#3B3F73', base: 'body/body' });
    expect(paintUnder(coat, 0, { x: 100, y: 138 })).toMatchObject({ colour: '#9A9CD6', base: 'body/muzzle' });
    expect(gradientAt({ kind: 'linear', id: 'g', x1: 0, y1: 0, x2: 0, y2: 10, stops: [{ offset: 0, color: '#000000' }, { offset: 1, color: '#FFFFFF' }] }, { x: 3, y: 5 })).toEqual({ colour: '#808080', alpha: 1 });
    // A filled mark is a decoration on the surface, not the surface.
    const stars = buildPetDrawing(view('duskloaf', 3, 'content', 'light'));
    const star = SPECIES_DATA.duskloaf.geometry(3).marks[3];
    expect(paintUnder(stars, 0, star)).toEqual({ colour: '#3B3F73', base: 'body/body', onDecoration: true });
    // Rest transforms invert exactly.
    const rest = { translateX: 2, translateY: -3, rotate: 8, scaleX: 1.05, scaleY: 0.97 };
    const back = undoRest(applyRest({ x: 64, y: 122 }, rest), rest);
    expect(back.x).toBeCloseTo(64, 9);
    expect(back.y).toBeCloseTo(122, 9);
  });

  it('12.8 rule 1: every face line drawn (eyes, brows, mouth) reaches 3:1 against the fill actually painted under it', () => {
    // The one place a face line may cross a surface it does not stand out from: the spec's own geometry puts the
    // Duskloaf's eyes (rx 8 ry 7 at y 120) against the top of its muzzle (ellipse cy 134 ry 13), so the lower
    // edge of an eye, and the inner ends of its arcs, lie on the lilac. Never more than this share of an eye.
    const MAX_EYE_ON_MUZZLE = 0.3;
    let lines = 0;
    let points = 0;
    let lowest = Infinity;
    const drawings = everyFace((drawing, label) => {
      drawing.layers.face.shapes.forEach((shape, index) => {
        if (!FACE_LINE.test(shape.part)) return;
        const samples = samplePoints(shape);
        expect(samples.length).toBeGreaterThanOrEqual(8);
        let onMuzzle = 0;
        for (const point of samples) {
          const under = paintUnder(drawing, index, point);
          const ratio = contrastRatio(seenOn(shape, under.colour), under.colour);
          if (ratio >= CONTRAST.graphics) {
            lowest = Math.min(lowest, ratio);
            continue;
          }
          if (drawing.species === 'duskloaf' && /^eye-/.test(shape.part) && under.base === 'body/muzzle') {
            onMuzzle += 1;
            continue;
          }
          throw new Error(`${label} ${shape.part}: ${edgeColour(shape) ?? '?'} on ${under.base} (${under.colour}) is ${ratio.toFixed(2)}:1 at (${point.x.toFixed(1)}, ${point.y.toFixed(1)})`);
        }
        if (onMuzzle / samples.length > MAX_EYE_ON_MUZZLE) throw new Error(`${label} ${shape.part}: ${((100 * onMuzzle) / samples.length).toFixed(0)}% of the eye lies on the muzzle`);
        lines += 1;
        points += samples.length;
      });
    });
    expect(drawings).toBe(3 * 5 * 2 * 9 * 2 * 2);
    expect(lines).toBeGreaterThanOrEqual(drawings * 3);
    expect(points).toBeGreaterThan(100_000);
    // Nothing is merely scraping through.
    expect(lowest).toBeGreaterThan(3.5);
  });

  it('12.8 rule 1: no eye or mouth is ever drawn across a mark or a freckle; a brow is only in the three young shapes listed here', () => {
    // Marks and freckles are decorations on a surface, so the test above measures a face line against the
    // surface and this one keeps the two apart. Known art limit, pinned so it cannot spread: the raised inner
    // end of a `soft` brow reaches the mark row on the smallest foreheads (the Lullmere's brow circlet of
    // pearls at stages 1 and 2, the Duskloaf hatchling's stars).
    const BROW_MAY_TOUCH_MARKS: Record<SpeciesId, readonly Stage[]> = { cairnlet: [], lullmere: [1, 2], duskloaf: [1] };
    const touching = new Set<string>();
    for (const species of SPECIES_ORDER) {
      for (const stage of STAGES) {
        for (const mood of PET_MOODS) {
          for (const blink of [false, true]) {
            for (const marks of [0, 9]) {
              for (const seed of SEEDS) {
                const drawing = buildPetDrawing(view(species, stage, mood, 'light', seed, [], marks), { blink });
                drawing.layers.face.shapes.forEach((shape, index) => {
                  if (!FACE_LINE.test(shape.part)) return;
                  if (!samplePoints(shape).some((point) => paintUnder(drawing, index, point).onDecoration)) return;
                  if (!/^brow-/.test(shape.part)) throw new Error(`${species} stage ${stage} ${mood} marks ${marks} seed ${seed}: ${shape.part} is drawn across a mark or a freckle`);
                  touching.add(`${species} ${stage}`);
                });
              }
            }
          }
        }
      }
    }
    const allowed = SPECIES_ORDER.flatMap((species) => BROW_MAY_TOUCH_MARKS[species].map((stage) => `${species} ${stage}`));
    expect([...touching].sort()).toEqual([...allowed].sort());
  });

  it('4.2 Duskloaf: mouth and whiskers are dark lines drawn only on the lilac muzzle', () => {
    let lines = 0;
    for (const stage of STAGES) {
      for (const theme of THEMES) {
        for (const mood of PET_MOODS) {
          const drawing = buildPetDrawing(view('duskloaf', stage, mood, theme));
          drawing.layers.face.shapes.forEach((shape, index) => {
            if (!/^(mouth|whisker-.+)$/.test(shape.part)) return;
            expect(edgeColour(shape)).toBe('#1C1B2E');
            for (const point of samplePoints(shape)) {
              const under = paintUnder(drawing, index, point);
              if (under.colour !== '#9A9CD6') throw new Error(`duskloaf stage ${stage} ${mood} ${shape.part} leaves the muzzle at (${point.x.toFixed(1)}, ${point.y.toFixed(1)}): on ${under.base}`);
            }
            lines += 1;
          });
        }
      }
    }
    // A mouth in every drawing, four whiskers from stage 3.
    expect(lines).toBe(5 * 2 * 9 + 3 * 2 * 9 * 4);
  });

  it('12.8 rule 1: the pod silhouette reaches 3:1 on both backgrounds at every warmth, for every species and the neutral pod', () => {
    for (const theme of THEMES) {
      for (const species of [null, ...SPECIES_ORDER]) {
        for (let step = 0; step <= 20; step += 1) {
          const pod = buildPodDrawing({ species, warmth: step / 20, theme });
          expect(contrastRatio(pod.colour, PET_BACKGROUND[theme])).toBeGreaterThanOrEqual(CONTRAST.graphics);
        }
      }
    }
  });

  it.each(THEMES)('12.8 rule 1: every UI text pair of the %s theme reaches 4.5:1', (theme) => {
    for (const [foreground, background] of TEXT_PAIRS) {
      const ratio = contrastRatio(colors[theme][foreground], colors[theme][background]);
      expect({ pair: `${foreground} on ${background}`, ok: ratio >= CONTRAST.text }).toEqual({ pair: `${foreground} on ${background}`, ok: true });
    }
  });

  it('the palettes carry the hex colours of 4.2 exactly', () => {
    expect(SPECIES_DATA.cairnlet.palette).toMatchObject({
      body: '#9AA3AE', belly: '#C9CFD6', outlineLight: '#5C6672', outlineDark: '#C9CFD6', accent: '#E6C65C', features: '#2E3440', cheeks: '#E8A6A0',
      named: { stoneDark: '#7B8591', stoneLight: '#B4BCC6', moss: '#4E7A3C', mossHighlight: '#8DB86B', lichenLamp: '#FFE08A' },
    });
    expect(SPECIES_DATA.lullmere.palette).toMatchObject({
      body: '#E7C7A2', belly: '#FFF3E0', outlineLight: '#8A5A3C', outlineDark: '#F3DFC6', features: '#3A2A22', cheeks: '#F2A48C',
      named: { fan: '#2F7F86', fanRibs: '#174A50', pearls: '#FFF6E5', feet: '#D4AE84', fanGradientMid: '#7CC6A4', fanGradientTip: '#FFD9B8' },
    });
    expect(SPECIES_DATA.duskloaf.palette).toMatchObject({
      body: '#3B3F73', outlineDark: '#9A9CD6',
      named: { backGradient: '#2A2D5A', muzzle: '#9A9CD6', eyes: '#F5B94A', pupils: '#1C1B2E', innerEars: '#D98C9F', stars: '#FFE9A8', mouth: '#1C1B2E', rimLightFrom: '#7CC6A4', rimLightTo: '#B79BE8' },
    });
  });
});
