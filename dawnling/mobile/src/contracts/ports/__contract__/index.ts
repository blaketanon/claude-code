// Reusable contract suites: functions that take a factory and run assertions (Jest globals). Every port
// of spec 12.4 has one, as do the log, the stores and the commands; the fake and the real implementation
// must both pass (14.4). The fakes run them all in fakes.contract.test.ts.
export { kvContract, secureKvContract } from './kv.contract';
export type { KvContractOptions } from './kv.contract';
export { cryptoContract } from './crypto.contract';
export type { CryptoContractOptions } from './crypto.contract';
export { eventLogContract, journeyStoreContract } from './log.contract';
export type { EventLogContractOptions, JourneyStoreContractOptions } from './log.contract';
export { appLockContract, chatStoreContract, storeContract } from './store.contract';
export type { AppLockContractOptions, ChatStoreContractOptions, StoreContractOptions } from './store.contract';
export {
  ageSignalContract, attestContract, dialerContract, filesContract, hapticsContract, localeContract, notificationsSchedulerContract, widgetContract,
} from './platform.contract';
export type {
  AgeSignalContractOptions, AttestContractOptions, DialerContractOptions, FilesContractOptions, LocaleContractOptions,
  NotificationsSchedulerContractOptions, WidgetContractOptions,
} from './platform.contract';
export { companionContract, expectValidCompanionOutput } from './companion.contract';
export type { CompanionContractOptions } from './companion.contract';
export { commandsContract } from './commands.contract';
export type { CommandsContractOptions } from './commands.contract';
export { petRulesContract } from './petRules.contract';
export type { PetRulesContractOptions } from './petRules.contract';
export { PLACEHOLDER_FALLBACK_WORDS, resolveResourceContract, safetyKitContract } from './safety.contract';
export type { SafetyKitContractOptions } from './safety.contract';
