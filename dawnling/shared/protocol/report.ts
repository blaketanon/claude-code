// Wire protocol, part 7b: `POST /v1/report` and `DELETE /v1/device` (spec 9.6, 10.9 report sheet, 12.7).
// A report is sent only by an explicit user action. It is stored with a random reportId and no install hash.
import { z } from 'zod';

import { PROTOCOL_VERSION, WIRE_LIMITS, charLength } from './common.ts';
import { ReplyOriginSchema } from './companion.ts';

/** Reason chips on the report sheet (10.9): Unsafe or wrong advice / Encouraged drinking / Made me feel judged / Other. */
export const REPORT_REASONS = ['unsafe_or_wrong', 'encouraged_drinking', 'felt_judged', 'other'] as const;
export const ReportReasonSchema = z.enum(REPORT_REASONS);
export type ReportReason = z.infer<typeof ReportReasonSchema>;

/** Where the reported AI-written line was shown. */
export const REPORT_SURFACES = ['talk', 'arrival_note', 'weekly_postcard'] as const;
export const ReportSurfaceSchema = z.enum(REPORT_SURFACES);
export type ReportSurface = z.infer<typeof ReportSurfaceSchema>;

const boundedText = (max: number) => z.string().refine((text) => charLength(text) <= max, 'too long');

/** One error record of the local ring buffer: name, stack frames, app version, route name; never state or text. */
export const DiagRecordSchema = z.strictObject({
  name: z.string().max(200),
  frames: z.array(z.string().max(500)).max(50),
  appVersion: z.string().max(32),
  route: z.string().max(200).nullable(),
});
export type DiagRecord = z.infer<typeof DiagRecordSchema>;

/** The ring buffer holds the last 50 records (7.2). */
export const DIAG_MAX_RECORDS = 50;
/** Free text of "Report a safety problem" (10.13). */
export const ADVERSE_EVENT_MAX_CHARS = 2000;

export const AiLineReportSchema = z
  .strictObject({
    v: z.literal(PROTOCOL_VERSION),
    kind: z.literal('ai_line'),
    surface: ReportSurfaceSchema,
    reason: ReportReasonSchema,
    // the reported line exactly as the server signed it, with what the server needs to check that.
    // `sig` is null only for a SAVED weekly postcard: the device keeps a postcard line as
    // `Reflection.summary { text, origin, replyId }` (spec 7.1) and has no signature for it once the reflection
    // screen has closed. The server stores such a report as unverified; it never rejects it for that.
    replyId: z.string().min(1).max(WIRE_LIMITS.idMaxChars),
    sig: z.string().min(1).max(WIRE_LIMITS.sigMaxChars).nullable(),
    origin: ReplyOriginSchema,
    line: boundedText(WIRE_LIMITS.textMaxChars),
    lineId: z.string().min(1).max(WIRE_LIMITS.idMaxChars).nullable(),
    cardIds: z.array(z.string().min(1).max(WIRE_LIMITS.idMaxChars)).max(WIRE_LIMITS.maxCardIds),
    // "your message before it": only for surface 'talk'; an arrival note or postcard line carries no user message
    userText: boundedText(WIRE_LIMITS.textMaxChars).nullable(),
  })
  .refine((report) => report.surface === 'talk' || report.userText === null, {
    message: "userText must be null unless surface is 'talk'",
    path: ['userText'],
  })
  .refine((report) => report.sig !== null || report.surface === 'weekly_postcard', {
    message: "sig may be null only when surface is 'weekly_postcard'",
    path: ['sig'],
  });
export type AiLineReport = z.infer<typeof AiLineReportSchema>;

/** True when the server can check the reported line against its own signature (9.6); false = stored as unverified. */
export function isVerifiableReport(report: Pick<AiLineReport, 'sig'>): boolean {
  return report.sig !== null;
}

export const AdverseEventReportSchema = z.strictObject({
  v: z.literal(PROTOCOL_VERSION),
  kind: z.literal('adverse_event'),
  text: boundedText(ADVERSE_EVENT_MAX_CHARS).refine((text) => text.trim().length > 0, 'empty'),
});
export type AdverseEventReport = z.infer<typeof AdverseEventReportSchema>;

export const DiagnosticsReportSchema = z.strictObject({
  v: z.literal(PROTOCOL_VERSION),
  kind: z.literal('diagnostics'),
  records: z.array(DiagRecordSchema).min(1).max(DIAG_MAX_RECORDS),
});
export type DiagnosticsReport = z.infer<typeof DiagnosticsReportSchema>;

export const ReportRequestSchema = z.union([AiLineReportSchema, AdverseEventReportSchema, DiagnosticsReportSchema]);
export type ReportRequest = z.infer<typeof ReportRequestSchema>;

export const ReportResponseSchema = z.object({ reportId: z.string().min(1).max(WIRE_LIMITS.idMaxChars) });
export type ReportResponse = z.infer<typeof ReportResponseSchema>;

/** Reports are kept for 90 days (10.13, 12.7). */
export const REPORT_RETENTION_DAYS = 90;

/** `DELETE /v1/device`: drops per-install counters and the listed reports. Answers `AckResponse`. */
export const DeviceDeleteRequestSchema = z.strictObject({
  reportIds: z.array(z.string().min(1).max(WIRE_LIMITS.idMaxChars)).max(500),
});
export type DeviceDeleteRequest = z.infer<typeof DeviceDeleteRequestSchema>;
