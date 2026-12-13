// The pure public surface of the contracts layer in one import: types, constants, routes, test ids, the
// safety-card vocabulary, defaults, selectors, the UI bus and every port interface.
// No React here: the provider, hooks and slots are `@/contracts/ports/react`; zod schemas are
// `@/contracts/schemas`; theme tokens are `@/contracts/theme/tokens`; fakes and test helpers are
// `@/contracts/ports/fakes` and `@/contracts/testing/*`. Each name is exported from exactly one file.
export type * from './types';
export * from './constants';
export * from './routes';
export * from './testIds';
export * from './safetyCards';
export * from './defaults';
export * from './selectors';
export * from './env';
export * from './ports';
export { COPY_FILES, COPY_SLOTS, WIRE_SLOTS, countForm, fillSlots, slotsOf } from './copy';
export type {
  ClinicalSignOffRecord, CopyFile, CopyFileSpec, CopySlot, CopyValue, CountForms, DisclosuresCopy, FixedCardAction, PathwayCopy, SafetyCheckCopy,
  SafetyQuestionId, SignedCopyFile, StoppingChoiceCopy, UiKitCopy, UnitsCopy,
} from './copy';
export { OVERLAY_KINDS, createUiBus } from './uiBus';
export type { ConfirmRequest, OverlayKind, OverlayRequest, ReportTarget, UiBus, UiEvent, UiEventOf, UiEventType } from './uiBus';
