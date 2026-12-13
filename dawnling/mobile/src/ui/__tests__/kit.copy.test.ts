// Spec 14.4 / contracts README: user-facing strings live in content files, never inline. The kit's fixed
// strings come from `ports.copy` (UiKitCopy), safety words from `ports.safety`, and everything else arrives
// through props. This test reads the kit's source and fails on a word written into a component, and checks
// that the kit stays inside its layer (12.4).
import fs from 'node:fs';
import path from 'node:path';

import { FAKE_KIT_COPY } from '@/contracts/ports/fakes';

const ROOT = path.join(__dirname, '..');

function sources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sources(full);
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });
}
const stripComments = (code: string): string => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
const FILES = sources(ROOT).map((file) => ({ name: path.relative(ROOT, file), code: stripComments(fs.readFileSync(file, 'utf8')) }));

/** Every string of the test copy, flattened: none of them may be typed into a component. */
function leaves(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (value !== null && typeof value === 'object') return Object.values(value).flatMap(leaves);
  return [];
}

describe('the kit holds no user-facing words of its own', () => {
  it('finds the kit sources', () => {
    expect(FILES.length).toBeGreaterThan(20);
    expect(FILES.map((file) => file.name)).toEqual(expect.arrayContaining(['index.ts', path.join('frame', 'ScreenFrame.tsx'), path.join('overlay', 'OverlayHost.tsx')]));
  });

  it.each(FILES.filter((file) => file.name.endsWith('.tsx')))('$name has no literal text between JSX tags', ({ code }) => {
    // Text nodes: `>Some words<`. Generic arguments (`useState<X>(...)`) and arrow functions do not match.
    const textNodes = [...code.matchAll(/>\s*([A-Za-z][A-Za-z0-9 ,.'’!?:-]{2,})\s*<\//g)].map((match) => match[1]);
    expect(textNodes).toEqual([]);
  });

  it.each(FILES.filter((file) => file.name.endsWith('.tsx')))('$name passes no literal words to a label, title, text or hint prop', ({ code }) => {
    const props = [...code.matchAll(/\b(label|title|text|placeholder|accessibilityLabel|accessibilityHint|closeLabel|dismissLabel|legend|detail|helper|error)=("[^"]*[A-Za-z][^"]*"|'[^']*[A-Za-z][^']*')/g)].map(
      (match) => match[0]
    );
    expect(props).toEqual([]);
  });

  it.each(FILES)('$name repeats none of the strings of ports.copy', ({ name, code }) => {
    const copied = leaves(FAKE_KIT_COPY).filter((text) => text.length >= 6 && (code.includes(`'${text}'`) || code.includes(`"${text}"`) || code.includes(`>${text}<`)));
    expect([name, copied]).toEqual([name, []]);
  });

  it('never invents a phone number: no digit run that could be dialled appears in the kit', () => {
    for (const { name, code } of FILES) {
      // The three font weights are the only quoted digit runs the kit has a use for.
      const dialable = [...code.matchAll(/['"`]\+?\d{3,}[\d\s-]*['"`]/g)].map((match) => match[0]).filter((text) => !/^'[467]00'$/.test(text));
      expect([name, dialable]).toEqual([name, []]);
    }
  });
});

describe('the kit stays in its layer (12.4)', () => {
  it.each(FILES)('$name imports only contracts, itself and packages', ({ name, code }) => {
    const specifiers = [...code.matchAll(/from\s+'([^']+)'/g)].map((match) => match[1]);
    const local = specifiers.filter((specifier) => specifier.startsWith('@/') || specifier.startsWith('.'));
    for (const specifier of local) {
      if (specifier.startsWith('@/')) expect([name, specifier, specifier.startsWith('@/contracts')]).toEqual([name, specifier, true]);
    }
    // No fake, fixture or test helper is bundled into the app through the kit.
    for (const specifier of specifiers) expect([name, specifier, /fakes|testing|fixtures/.test(specifier)]).toEqual([name, specifier, false]);
  });

  it('is exported from one place', () => {
    const index = FILES.find((file) => file.name === 'index.ts');
    expect(index).toBeDefined();
    for (const exported of ['ThemeProvider', 'ScreenFrame', 'HelpButton', 'HelpSheet', 'HelpContent', 'SafetyCard', 'SafetyTemplateView', 'BodyCheckForm', 'AiTag', 'ReportControl', 'OverlayHost', 'RatingRow', 'Pacer', 'DatePartsField', 'NotSavedChip', 'useOverlayOpen']) {
      expect([exported, new RegExp(`\\b${exported}\\b`).test(index?.code ?? '')]).toEqual([exported, true]);
    }
  });
});
