// L7: the deterministic output filter re-run on the device for `origin: 'ai'` lines only (spec 9.6 step 3,
// 10.8). Never run on template lines, plain-voice lines or disclosure strings. The engine is the shared one
// (shared/safety/engine); this file binds it to the bundled rule classes and lists.
// Pure: no react, react-native or expo import.
import { z } from 'zod';

import { MOMENTS } from '@/contracts/generated/protocol/companion';
import { createOutputFilter } from '@/contracts/generated/safety/engine/outputFilter';
import type { OutputFilter, OutputFilterData } from '@/contracts/generated/safety/engine/outputFilter';
import medicineNamesJson from '@/contracts/generated/safety/lists/medicine-names.json';
import methodTermsJson from '@/contracts/generated/safety/lists/method-terms.json';
import outputFilterJson from '@/contracts/generated/safety/output-filter.json';
import type { FilterAllowedClasses, FilterOutput } from '@/contracts/ports/rules';

import { FILTER_ALLOW_ENTRIES } from './content';

const strings = z.array(z.string().min(1));
const GUARDRAIL_KEYS = ['noModerationTalk', 'noQuitCelebration', 'softLanding', 'intoxicated', 'crisisActive', 'lowMoodCap'] as const;

/** shared/safety/output-filter.json */
export const OutputFilterFileSchema = z.strictObject({
  version: z.string().min(1),
  status: z.string(),
  classes: z.array(
    z.strictObject({
      id: z.string().min(1),
      blocks: z.string().min(1),
      regex: strings.optional(),
      terms: strings.optional(),
      list: z.enum(['medicine-names', 'method-terms']).optional(),
      near: z.array(z.strictObject({ a: z.string().min(1), b: z.string().min(1), within: z.number().int().min(0) })).optional(),
      builtin: z.enum(['emoji', 'shape']).optional(),
      guardrail: z.enum(GUARDRAIL_KEYS).optional(),
      moment: z.enum(MOMENTS).optional(),
    })
  ),
});
const TermListSchema = z.strictObject({ version: z.string().min(1), status: z.string(), notes: z.array(z.string()), terms: strings });

/** The bundled filter data, validated. */
export const OUTPUT_FILTER_DATA: OutputFilterData = {
  filter: OutputFilterFileSchema.parse(outputFilterJson),
  medicineNames: TermListSchema.parse(medicineNamesJson),
  methodTerms: TermListSchema.parse(methodTermsJson),
};

export const outputFilter: OutputFilter = createOutputFilter(OUTPUT_FILTER_DATA);

export const filterOutput: FilterOutput = (line, context) => outputFilter.filterOutput(line, context);

const NO_CLASSES: readonly string[] = Object.freeze([]);
const FILTER_ALLOWED_BY_TEXT: ReadonlyMap<string, readonly string[]> = new Map(
  FILTER_ALLOW_ENTRIES.map((entry) => [entry.textId, Object.freeze([...entry.classes])])
);

/**
 * The filter classes an AUTHORED text of the general lint set may trip: the `filterAllow` list of
 * content/safety/lint-allow.json, by text id; [] for every text that has no entry. Only the cross-module
 * content lint (contracts/__integration__/content.lint.test.ts) reads this, to tell a reviewed spec line from
 * a content defect. `filterOutput` above
 * never consults it: for model output the filter decides with no exception.
 */
export const filterAllowedClasses: FilterAllowedClasses = (textId) => FILTER_ALLOWED_BY_TEXT.get(textId) ?? NO_CLASSES;
