// The general language lint of spec 11.5 over the general copy this module authors: every string of
// content/copy/** except disclosures.json, which is in the safety lint set. `lintLanguage` is the whole
// "General rules" table with no exception. The output filter over the same texts, and the allow-listed lint
// over disclosures.json, need domain-safety and are run by contracts/__integration__/content.lint.test.ts (contracts/README.md).
import { companionRules } from '@/domain/companion';

import { allCopyFiles, copyTexts } from '..';

const GENERAL = allCopyFiles().filter((entry) => entry.set === 'general');

describe('content.lint: general interface copy (11.5)', () => {
  it('covers ui.json, shell.json and one file per feature directory', () => {
    expect(GENERAL.map((entry) => entry.file).sort()).toEqual(
      [
        'ceremony', 'checkin', 'haven', 'help', 'home', 'journey', 'kit', 'lapse', 'memory', 'onboarding', 'reflection', 'returning',
        'settings', 'shelf', 'shell', 'sos', 'talk', 'ui',
      ].map((name) => `content/copy/${name}.json`)
    );
  });

  it.each(GENERAL.map((entry) => [entry.file, entry.content] as const))('lintLanguage reports nothing in %s', (_file, content) => {
    const failing = copyTexts(content)
      .map(({ path, text }) => ({ path, text, issues: companionRules.lintLanguage(text) }))
      .filter((entry) => entry.issues.length > 0);
    expect(failing).toEqual([]);
  });

  it('the lint is live: it reports the banned words it exists for', () => {
    expect(companionRules.lintLanguage('Your streak is back to zero.').map((issue) => issue.rule)).toEqual(expect.arrayContaining(['shame.streak', 'shame.back_to_zero']));
    expect(companionRules.lintLanguage('You should rest!').length).toBeGreaterThan(0);
  });

  it('no exclamation mark anywhere in the interface copy, disclosures included', () => {
    for (const { file, content } of allCopyFiles()) {
      const shouting = copyTexts(content).filter(({ text }) => text.includes('!'));
      expect({ file, shouting }).toEqual({ file, shouting: [] });
    }
  });

  it('no emoji and no drink imagery in any copy string', () => {
    // Pictographs, dingbats and symbols; the arrow of "You → AI replies" and the dot of "·" are punctuation.
    const pictograph = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/u;
    for (const { file, content } of allCopyFiles()) {
      const drawn = copyTexts(content).filter(({ text }) => pictograph.test(text));
      expect({ file, drawn }).toEqual({ file, drawn: [] });
    }
  });

  it('never the word the product does not use (5: "streak"), in any file', () => {
    for (const { file, content } of allCopyFiles()) {
      const found = copyTexts(content).filter(({ text }) => /streak/i.test(text));
      expect({ file, found }).toEqual({ file, found: [] });
    }
  });
});
