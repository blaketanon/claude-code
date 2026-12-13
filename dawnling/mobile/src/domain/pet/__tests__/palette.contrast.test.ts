// Spec 4.2 "Contrast" and 12.8 rule 1: the test is the authority. WCAG ratios are recomputed here for
//   - outline (or body where there is no outline) against the light and dark backgrounds (>= 3:1),
//   - face features against every surface they are drawn on (>= 3:1),
//   - every silhouette shape and every face feature actually drawn, for every species x stage x theme,
//   - the pod silhouette at every warmth,
//   - every UI text pair of the theme (>= 4.5:1).
import { PET_MOODS, SPECIES_ORDER, STAGES } from '@/contracts/constants';
import { colors, CONTRAST, TEXT_PAIRS } from '@/contracts/theme/tokens';
import type { PetMood, PetView, SpeciesId, Stage } from '@/contracts/types';

import { contrastRatio, isHexColour, relativeLuminance } from '../colour';
import { buildPetDrawing, PET_BACKGROUND } from '../drawing';
import type { Shape } from '../geometry';
import { buildPodDrawing } from '../pod';
import { SPECIES_DATA } from '../species';

const THEMES = ['light', 'dark'] as const;
const SEEDS = [1, 123456789, 4000000000];

function view(species: SpeciesId, stage: Stage, mood: PetMood, theme: 'light' | 'dark', seed = 123456789, wearing: string[] = []): PetView {
  return { species, stage, mood, marks: 9, seed, wearing, theme, reducedMotion: true, a11yLabel: '' };
}

/** The colour that meets the background at a shape's edge: its stroke when it has one, else its fill. */
function edgeColour(shape: Shape): string | null {
  const colour = shape.stroke ?? shape.fill ?? null;
  return colour !== null && isHexColour(colour) ? colour : null;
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

  it('12.8 rule 1: every face line drawn (eyes, brows, mouth) reaches 3:1 against a surface the palette declares for it', () => {
    for (const species of SPECIES_ORDER) {
      const { palette } = SPECIES_DATA[species];
      for (const stage of STAGES) {
        for (const theme of THEMES) {
          for (const mood of PET_MOODS) {
            const drawing = buildPetDrawing(view(species, stage, mood, theme));
            const lines = drawing.layers.face.shapes.filter((shape) => /^(eye-(left|right)|brow-(left|right)|mouth)$/.test(shape.part));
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
