// The Store seam (spec 12.7). `JsonFileStore` is NOT re-exported here: it imports `node:fs`, and this
// barrel is reachable from the runtime-agnostic app. The composition root imports it by file:
//   import { JsonFileStore } from './store/jsonFileStore.ts';
export { MemoryStore } from './memoryStore.ts';
export type { MemoryStoreOptions } from './memoryStore.ts';
export { readCounter, REPORT_KINDS, StoreError } from './types.ts';
export type { JsonValue, ReportKind, Store, StoredReport, StoreErrorCode, WriteOptions } from './types.ts';
export { MAX_TTL_SEC, MAX_VALUE_BYTES, REPORT_ID_PATTERN, STORE_KEY_PATTERN } from './validate.ts';
