// Stable testID constants for the elements the end-to-end list (spec 12.9) and the screen list (section 6)
// refer to. Components set `testID={TEST_IDS.x}`; Playwright finds them with `page.getByTestId(...)`
// (react-native-web renders testID as data-testid). Pure: no react, react-native or expo import.
//
// Rules: ids are kebab-case and never change once a test uses them; a builder is used wherever the set of
// elements comes from data. `help-button` is fixed by the spec (6.1).
import type { Craving, GoalMode, MoodReport, PetMood, SosTool, SpeciesId, Stage, StoppingChoice } from './types';

const slug = (value: string | number): string => String(value).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/**
 * The CSS selector an end-to-end spec must use for a test id on a tabs screen. A visited but unfocused tab
 * stays mounted on web (inert, behind the focused one), so `getByTestId('help-button')` matches one element
 * per visited tab; this selector matches only the copy on the focused screen (wave-0 navigation spike).
 * Screens under a pushed stack screen are `display: none` and need no such care.
 *   page.locator(focusedSelector(TEST_IDS.helpButton))
 */
export function focusedSelector(testId: string): string {
  return `[data-testid="${testId}"]:not([inert] *):visible`;
}

export const TEST_IDS = {
  // ---- frame and overlays (6.1) ----
  /**
   * `HelpButton` in every `ScreenFrame` header. Fixed by the spec. No overlay is ever full height (every
   * sheet, the report sheet included, starts under the header and scrolls inside), so the header button is the
   * only one on screen and stays tappable under any sheet.
   */
  helpButton: 'help-button',
  screenFrame: 'screen-frame',
  /** Root element of a screen: `screen-${name}`, where name is the route with slashes as dashes, e.g. 'screen-check-in'. */
  screen: (name: string): string => `screen-${slug(name)}`,
  backButton: 'back-button',
  overlayHost: 'overlay-host',
  overlayScrim: 'overlay-scrim',
  /** An open overlay sheet: `sheet-${kind}` for the kinds in uiBus.ts (help, report, confirm, reach-person, ...). */
  sheet: (kind: string): string => `sheet-${slug(kind)}`,
  sheetClose: 'sheet-close',
  confirmOk: 'confirm-ok',
  confirmCancel: 'confirm-cancel',
  /** The one button of the break-card sheet (R-USE-3, outside Talk). */
  breakCardOk: 'sheet-break-card-ok',
  /** The reach-a-person SHEET's "Did you reach someone?" answers. The SOS tool screen has its own (`sos.reachedYes` / `reachedNo`), and the sheet can open over it. */
  reachPerson: { yes: 'reach-person-yes', notThisTime: 'reach-person-not-this-time' },
  toast: 'toast',
  banner: (kind: string): string => `banner-${slug(kind)}`,

  // ---- tab bar (6.1): Home, Journey, [I need a moment], Talk, You ----
  tabBar: 'tab-bar',
  tab: { home: 'tab-home', journey: 'tab-journey', sos: 'tab-sos', talk: 'tab-talk', you: 'tab-you' },

  // ---- Help sheet and /help (6.1, 10.11) ----
  help: {
    sheet: 'sheet-help',
    callEmergency: 'help-call-emergency',
    emergencySigns: 'help-emergency-signs',
    crisisLine: 'help-crisis-line',
    alcoholHelpline: 'help-alcohol-helpline',
    supportPerson: 'help-support-person',
    addPerson: 'help-add-person',
    findHelpline: 'help-find-helpline',
    findService: 'help-find-service',
    regionSwitcher: 'help-region-switcher',
    region: (country: string): string => `help-region-${slug(country)}`,
    anywhereLine: 'help-anywhere-line',
    bodyCheck: 'help-body-check',
    topic: (topic: string): string => `help-topic-${slug(topic)}`,
    retakeSafetyCheck: 'help-retake-safety-check',
    reportProblem: 'help-report-problem',
    travelBanner: 'help-travel-banner',
    travelBannerAccept: 'help-travel-banner-accept',
    travelBannerDismiss: 'help-travel-banner-dismiss',
  },

  // ---- safety surface (10.6): cards, templates, body check ----
  safety: {
    /** `safety-card-${templateId}` with dots as dashes, e.g. 'safety-card-crisis-self-harm'. */
    card: (templateId: string): string => `safety-card-${slug(templateId)}`,
    /**
     * A card button: `card-action-${action}` for the ids in safetyCards.ts, e.g. 'card-action-im-okay',
     * 'card-action-call-emergency'; the "Dial your local emergency number" note is
     * 'card-action-dial-local-emergency'. ONE EXCEPTION: [I understand] carries `stoppingNowUnderstand`
     * below (the id the e2e list names), never 'card-action-understand'.
     */
    action: (action: string): string => `card-action-${slug(action)}`,
    lastLine: 'safety-card-last-line',
    helplineRow: (kind: string): string => `helpline-row-${slug(kind)}`,
    dismiss: 'safety-card-dismiss',
    emergencySignsPinned: 'emergency-signs-pinned',
    bodyCheckForm: 'body-check-form',
    bodyCheckSign: (sign: string): string => `body-check-sign-${slug(sign)}`,
    bodyCheckNone: 'body-check-none',
    bodyCheckSubmit: 'body-check-submit',
    bodyCheckResult: 'body-check-result',
    stoppingNowUnderstand: 'stopping-now-understand',
    notSavedChip: 'not-saved-chip',
    keepMessage: 'keep-message',
    nonEnglishBanner: 'banner-non-english',
  },

  // ---- AI label and report (9.7 R-NOTE-5, 10.9) ----
  ai: {
    tag: 'ai-tag',
    reportControl: 'report-control',
    reportSheet: 'sheet-report',
    reportReason: (reason: string): string => `report-reason-${slug(reason)}`,
    reportSend: 'report-send',
    reportCancel: 'report-cancel',
    /** The line shown in the report sheet when nothing was sent (`UiKitCopy.ai.reportNotSent`). */
    reportNotSent: 'sheet-report-not-sent',
    consentAccept: 'ai-consent-accept',
    consentDecline: 'ai-consent-decline',
    unavailableReason: 'ai-unavailable-reason',
    withdrawConsent: 'ai-withdraw-consent',
  },

  // ---- companion (4.1) ----
  pet: {
    /** The one accessible element of the pet canvas (role image, generated label). */
    canvas: 'pet',
    moodLabel: 'pet-mood-label',
    sayHello: 'pet-say-hello',
    haven: 'haven-scene',
    pod: 'pod',
    /** `/dev/rig` cells: `rig-${species}-${stage}-${mood}`. */
    rigCell: (species: SpeciesId, stage: Stage, mood: PetMood): string => `rig-${species}-${stage}-${slug(mood)}`,
  },

  // ---- onboarding (3.1, 6.2) ----
  onboarding: {
    start: 'onboarding-start',
    restore: 'onboarding-restore',
    dobDay: 'dob-day',
    dobMonth: 'dob-month',
    dobYear: 'dob-year',
    country: (code: string): string => `country-${slug(code)}`,
    countryPicker: 'country-picker',
    subRegionPicker: 'sub-region-picker',
    subRegion: (code: string): string => `sub-region-${slug(code)}`,
    dobNotice: 'dob-notice',
    next: 'onboarding-next',
    /** S1 and S3-S10 answers: `safety-answer-${value}`, e.g. 'safety-answer-prefer-not-to-say'. */
    safetyAnswer: (value: string): string => `safety-answer-${slug(value)}`,
    whyWeAsk: 'why-we-ask',
    unitsStepperDown: 'units-stepper-down',
    unitsStepperUp: 'units-stepper-up',
    unitsStepperValue: 'units-stepper-value',
    unitsRatherNotSay: 'units-rather-not-say',
    firstWinCard: 'first-win-card',
    resultCard: (id: string): string => `result-card-${slug(id)}`,
    goalCard: (mode: GoalMode): string => `goal-card-${slug(mode)}`,
    stoppingChoice: (choice: StoppingChoice): string => `stopping-choice-${slug(choice)}`,
    breakLength: (days: number): string => `break-length-${days}`,
    cutBackBudget: 'cut-back-budget',
    cutBackDryDays: 'cut-back-dry-days',
    cutBackCap: 'cut-back-cap',
    cutBackGuidance: 'cut-back-guidance',
    lastDrink: (answer: 'today' | 'yesterday' | 'pick' | 'not-sure' | 'rather-not-say'): string => `last-drink-${answer}`,
    lastDrinkDate: 'last-drink-date',
    choosePod: (species: SpeciesId): string => `pod-${species}`,
    stagePreview: 'stage-preview',
    hatchHold: 'hatch-hold',
    hatchButton: 'hatch-button',
    petNameInput: 'pet-name-input',
    catchUpMontage: 'catch-up-montage',
    meetLine: 'meet-line',
    firstCheckIn: (answer: 'af' | 'drank' | 'rather-not-say'): string => `first-check-in-${answer}`,
    notifyYes: 'notify-primer-yes',
    notifyNotNow: 'notify-primer-not-now',
    restorePickFile: 'restore-pick-file',
    restorePassphrase: 'restore-passphrase',
    restoreSubmit: 'restore-submit',
    restoreResult: 'restore-result',
    ageRecheckContinue: 'age-recheck-continue',
    ageRecheckRefuse: 'age-recheck-refuse',
    under18: 'under-18-card',
  },

  // ---- Home (6.3) ----
  home: {
    hero: 'home-hero',
    secondary: 'home-secondary',
    checkIn: 'home-check-in',
    doneState: 'home-done',
    sos: 'home-sos',
    kit: 'home-kit',
    arrivalNote: 'home-arrival-note',
    growthRing: 'home-growth-ring',
    /** The one card slot: `home-card-${kind}` for the kinds in HOME_CARD_PRIORITY (defaults.ts). */
    card: (kind: string): string => `home-card-${slug(kind)}`,
    cardSlot: 'home-card-slot',
    readyForUsual: 'home-ready-for-usual',
    updateBanner: 'banner-update',
    pausedLine: 'home-paused-line',
    resume: 'home-resume',
    clockQuestion: 'home-clock-question',
    clockYes: 'clock-yes',
    clockFix: 'clock-fix',
    havenNewDot: 'haven-new-dot',
    integrityNotice: 'integrity-notice',
  },

  // ---- check-in (3.2) ----
  checkIn: {
    dayAf: 'check-in-af',
    dayDrank: 'check-in-drank',
    daySkip: 'check-in-skip',
    dayToggle: 'check-in-day-toggle',
    yesterdayYes: 'check-in-yesterday-yes',
    yesterdayNotQuite: 'check-in-yesterday-not-quite',
    /** The optional "And yesterday?" row (R-T3: `primaryDay` is today and yesterday has no report at all). */
    andYesterday: 'check-in-and-yesterday',
    alreadyTold: 'check-in-already-told',
    /** The "Update" link beside "You've already told me about {day}" (R-T3). */
    update: 'check-in-update',
    drinksStepperDown: 'drinks-stepper-down',
    drinksStepperUp: 'drinks-stepper-up',
    drinksStepperValue: 'drinks-stepper-value',
    plannedToggle: 'check-in-planned',
    drinkingNow: 'check-in-drinking-now',
    mood: (mood: MoodReport): string => `check-in-mood-${mood}`,
    craving: (craving: Craving): string => `check-in-craving-${craving}`,
    note: 'check-in-note',
    submit: 'check-in-submit',
    reaction: 'check-in-reaction',
    /**
     * The reaction's line, tagged with the deck it came from: `check-in-line-${moment}`, e.g.
     * 'check-in-line-checkin-logged' (`CheckInReaction.moment`). It is what `no-stop-praise.spec.ts` reads to
     * prove that no `checkin_af` line was shown; the plain "Logged." of R-REACT-3 uses 'check-in-line-none'.
     */
    reactionLine: (moment: string | null): string => `check-in-line-${slug(moment ?? 'none')}`,
    reward: 'check-in-reward',
    smallThing: (kind: string): string => `small-thing-${slug(kind)}`,
    tellSomeone: 'check-in-tell-someone',
    done: 'check-in-done',
    planFollowUp: (outcome: string): string => `plan-follow-up-${slug(outcome)}`,
  },

  // ---- ceremony and break-complete (3.6, 8.6) ----
  ceremony: {
    keepsake: 'ceremony-keepsake',
    line: 'ceremony-line',
    confetti: 'ceremony-confetti',
    continue: 'ceremony-continue',
    heldCard: 'home-card-held-ceremony',
    whatNext: (option: string): string => `what-next-${slug(option)}`,
  },

  // ---- lapse flow and Tonight card (5.3, 10.7) ----
  lapse: {
    thanks: 'lapse-thanks',
    amountStepperUp: 'lapse-amount-up',
    amountStepperDown: 'lapse-amount-down',
    amountSkip: 'lapse-amount-skip',
    stillYours: 'lapse-still-yours',
    stillYoursFooter: 'lapse-still-yours-footer',
    debrief: (choice: 'now' | 'tomorrow' | 'no-thanks'): string => `lapse-debrief-${choice}`,
    trigger: (tag: string): string => `lapse-trigger-${slug(tag)}`,
    kindThing: (chip: string): string => `lapse-kind-thing-${slug(chip)}`,
    next: 'lapse-next',
    close: 'lapse-close',
    tonightCard: 'safety-card-safety-tonight',
    tonightDone: 'tonight-done',
  },

  // ---- SOS (3.3) ----
  sos: {
    pacer: 'sos-pacer',
    pacerText: 'sos-pacer-text',
    rating: (value: number): string => `sos-rating-${value}`,
    tool: (tool: SosTool): string => `sos-tool-${slug(tool)}`,
    youChoose: 'sos-you-choose',
    callSupport: 'sos-call-support',
    addPerson: 'sos-add-person',
    crisisLine: 'sos-crisis-line',
    findHelpline: 'sos-find-helpline',
    moreThanCraving: 'sos-more-than-craving',
    alreadyDrank: 'sos-already-drank',
    reRate: 'sos-re-rate',
    reRateResult: 'sos-re-rate-result',
    triggerTag: (tag: string): string => `sos-trigger-${slug(tag)}`,
    close: 'sos-close',
    waveMinutes: (minutes: number): string => `sos-wave-${minutes}`,
    reachedYes: 'sos-reached-yes',
    reachedNo: 'sos-reached-not-this-time',
  },

  // ---- Talk and memory (6.3, 9.5) ----
  talk: {
    label: 'talk-label',
    sessionDisclosure: 'talk-session-disclosure',
    messages: 'talk-messages',
    userTurn: 'talk-turn-user',
    companionTurn: 'talk-turn-companion',
    input: 'talk-input',
    send: 'talk-send',
    thinking: 'talk-thinking',
    offerChip: 'talk-offer-chip',
    rememberChip: 'talk-remember-chip',
    helpChip: 'talk-help-chip',
    offlineTag: 'talk-offline-tag',
    crisisCard: 'talk-crisis-card',
    crisisCardExpand: 'talk-crisis-card-expand',
    breakCard: 'talk-break-card',
    memoryFact: 'memory-fact',
    memoryPending: 'memory-pending',
    memoryDeleteAll: 'memory-delete-all',
    chatClearAll: 'chat-clear-all',
  },

  // ---- Journey, welcome back, catch-up, shelf, reflection (6.3, 6.4) ----
  journey: {
    thisStretch: 'journey-this-stretch',
    longest: 'journey-longest',
    allTogether: 'journey-all-together',
    last30: 'journey-last-30',
    showUpDays: 'journey-show-up-days',
    marks: 'journey-marks',
    trailMap: 'journey-trail-map',
    calendar: 'journey-calendar',
    calendarDay: (day: string): string => `calendar-day-${day}`,
    dayDetail: 'journey-day-detail',
    correctDay: (status: 'af' | 'drank'): string => `correct-day-${status}`,
    logFactLine: (counter: 'longest' | 'all-together'): string => `log-fact-line-${counter}`,
    dateUnsure: 'journey-date-unsure',
    thatWasToday: 'journey-that-was-today',
    welcomeBack: (answer: 'yes' | 'not-quite' | 'start-fresh'): string => `welcome-back-${answer}`,
    goalStillFits: 'welcome-back-goal-fits',
    catchUpAllAf: 'catch-up-all-af',
    catchUpDay: (day: string): string => `catch-up-day-${day}`,
    catchUpDone: 'catch-up-done',
    keepsake: (id: string): string => `keepsake-${slug(id)}`,
    keepsakeHide: 'keepsake-hide',
    keepsakeCaption: 'keepsake-caption',
    keepsakeWords: 'keepsake-words',
    postcard: 'reflect-postcard',
    postcardSummary: 'reflect-summary',
    reflectPrompt: (prompt: 'helped' | 'hard' | 'try-next'): string => `reflect-${prompt}`,
    reflectOffer: (offer: string): string => `reflect-offer-${slug(offer)}`,
    reflectDone: 'reflect-done',
  },

  // ---- You, settings, lock, recovery (6.3, 6.4) ----
  settings: {
    row: (section: string): string => `settings-row-${slug(section)}`,
    pause: (option: '7' | '30' | '90' | 'until-i-return'): string => `pause-${option}`,
    resume: 'settings-resume',
    exportEncrypted: 'export-encrypted',
    exportReadable: 'export-readable',
    exportPassphrase: 'export-passphrase',
    exportIncludeSafetyPlan: 'export-include-safety-plan',
    exportConfirm: 'export-confirm',
    erase: 'erase-everything',
    eraseSummary: 'erase-summary',
    eraseExportFirst: 'erase-export-first',
    eraseConfirm: 'erase-confirm',
    sendDiagnostics: 'send-diagnostics',
    goalMode: (mode: GoalMode): string => `settings-goal-${slug(mode)}`,
    retakeSafetyCheck: 'retake-safety-check',
    clinicianContact: (status: string): string => `clinician-contact-${slug(status)}`,
    petName: 'settings-pet-name',
    nickname: 'settings-nickname',
    changeCompanion: 'change-companion',
    theme: (theme: string): string => `theme-${slug(theme)}`,
    toggle: (name: string): string => `toggle-${slug(name)}`,
    heroCounter: (value: string): string => `hero-counter-${slug(value)}`,
    pinKey: (key: string | number): string => `pin-key-${slug(key)}`,
    pinDots: 'pin-dots',
    pinError: 'pin-error',
    forgotPin: 'pin-forgot',
    forgotPinErase: 'pin-erase-and-start-again',
    forgotPinCancel: 'pin-forgot-cancel',
    recoveryTryAgain: 'recovery-try-again',
    recoveryRestore: 'recovery-restore',
    recoveryStartFresh: 'recovery-start-fresh',
    storageFullBackup: 'storage-full-backup',
    storageFullTrimChat: 'storage-full-trim-chat',
  },
} as const;
