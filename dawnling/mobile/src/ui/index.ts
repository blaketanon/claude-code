// The UI kit: everything a screen is made of (spec 12.3 `ui/`, 12.8). Import from '@/ui'.
//
//   theme        ThemeProvider (inside the PortsProvider), useTheme, useCalm
//   frame        ScreenFrame (every screen's wrapper; its header always holds HelpButton; it makes room for
//                the keyboard and steps back while a sheet is open)
//   overlays     OverlayHost (rendered once by the root layout, with `reportMessages`; driven by ports.ui),
//                useOverlayOpen (true while a sheet is open: the shell hides its tab bar from the keyboard
//                and the screen reader with it, as ScreenFrame does for a screen's body)
//   safety       SafetyCard, SafetyTemplateView (can fold to its heading), ResultCardView, HelplineRow,
//                NotSavedChip, BodyCheckForm, BodyCheckResult
//   help         HelpContent (the body of the Help sheet and of /help), HelpSheet
//   ai           AiTag, ReportControl
//   primitives   text, buttons, layout, choices, fields, feedback, RatingRow, Pacer
//
// The kit holds no user-facing words of its own: fixed strings come from `ports.copy`, safety content from
// `ports.safety`, and everything else arrives through props from the screen's own copy file.
//
// On the web (the verification target, 12.4) two things are easy to get wrong and are covered by the
// `web-*.test.tsx` files, which render the kit with react-native-web: `pointerEvents` must be in a registered
// style (StyleSheet.create), never inline, and a control's state must be given with `aria-*` props.
export { ThemeProvider, resolveThemeName, useCalm, useTheme } from './theme/ThemeProvider';
export type { ThemeProviderProps } from './theme/ThemeProvider';
export { KIT_GRAPHIC_PAIRS, KIT_TEXT_PAIRS, colorOf, kitThemes } from './theme/kitTheme';
export type { DerivedColors, KitColor, KitTheme } from './theme/kitTheme';
export { blend, contrastRatio, parseHex, relativeLuminance, withAlpha } from './theme/contrast';

export { HEADER_TITLE_MIN_FONT_SCALE, ScreenFrame, headerTitleLines } from './frame/ScreenFrame';
export type { ScreenFrameProps } from './frame/ScreenFrame';
export { HEADER_MAX_FONT_SCALE, HelpButton } from './frame/HelpButton';
export { useInsets } from './frame/useInsets';

export { OverlayHost, TOAST_MS, overlayTop } from './overlay/OverlayHost';
export type { OverlayHostProps } from './overlay/OverlayHost';
export { Sheet } from './overlay/Sheet';
export type { SheetProps } from './overlay/Sheet';
export { BREAK_CARD_OK_TEST_ID, BreakCardSheet, ConfirmSheet, HelpSheet, ReachPersonSheet, SafetyCardsSheet, StorageFullSheet, TRIM_CHAT_KEEP_TURNS } from './overlay/sheets';
export { EMPTY_OVERLAYS, isOverlayOpen, overlayReducer, topOverlay } from './overlay/overlayStack';
export type { OverlayEntry, OverlayState } from './overlay/overlayStack';
export { closeTopOverlay, isOverlayOpenOn, useOverlayOpen } from './overlay/overlayPresence';
export { OverlayActiveContext, OverlayScopeContext, useCloseOverlay, useKitNavigation } from './navigation';
export type { KitNavigation } from './navigation';

export { HelpContent } from './help/HelpContent';
export type { HelpContentProps } from './help/HelpContent';

export { HelplineRow, SafetyCard, helplineRowText } from './safety/SafetyCard';
export type { CardFoldProps, HelplineRowProps, SafetyCardProps } from './safety/SafetyCard';
export { NotSavedChip } from './safety/NotSavedChip';
export type { NotSavedChipProps } from './safety/NotSavedChip';
export { SafetyContent, useCardActions } from './safety/SafetyContent';
export type { CardActionHandlers, CardBehaviourProps, CardCloseReason, SafetyContentProps } from './safety/SafetyContent';
export { ResultCardView, SafetyTemplateView } from './safety/SafetyTemplateView';
export type { ResultCardViewProps, SafetyTemplateViewProps } from './safety/SafetyTemplateView';
export { BodyCheckForm, BodyCheckResult, bodyCheckOutcome } from './safety/BodyCheck';
export type { BodyCheckAnswer, BodyCheckFormProps, BodyCheckResultProps, BodyCheckSign } from './safety/BodyCheck';
export { buildCardButtons, cardActionTestId, fillPlaceholders, fillTarget, findEntry, regionLinks, splitRows } from './safety/actions';
export type { BuildButtonsInput, CardButton } from './safety/actions';

export { AiTag, ReportControl } from './ai/AiTag';
export type { AiTagProps, ReportControlProps } from './ai/AiTag';
export { REPORT_NOT_SENT_TEST_ID, ReportSheet, reportBodyKind } from './ai/ReportSheet';
export type { ReportMessages, ReportSheetProps } from './ai/ReportSheet';

export { AppText, Body, Heading, Hero, Small, Title } from './primitives/AppText';
export type { AppTextProps, TextTone, TextVariant, TextWeight } from './primitives/AppText';
export { Button, IconButton } from './primitives/Button';
export type { ButtonProps, ButtonVariant, IconButtonProps } from './primitives/Button';
export { Icon } from './primitives/Icon';
export type { IconName, IconProps } from './primitives/Icon';
export { CONTENT_MAX_WIDTH, Card, Divider, HStack, ScreenBody, SectionHeader, VStack } from './primitives/layout';
export type { CardProps, Gap, ScreenBodyProps, SectionHeaderProps, StackProps } from './primitives/layout';
export { CheckRow, Chip, ChoiceList, OptionButton, SegmentedControl, Tag } from './primitives/choices';
export type { ChipProps, ChoiceListProps, ChoiceOption, OptionButtonProps, Segment, SegmentedControlProps, TagProps } from './primitives/choices';
export {
  DatePartsField, EMPTY_DATE_PARTS, EMPTY_TIME_PARTS, ListRow, PLACEHOLDER_INSIDE_MAX_FONT_SCALE, SelectField, Stepper, TextField, TimePartsField, ToggleRow,
  clipToChars, countChars, parseDateParts, parseTimeParts, stepValue, timePartsOf,
} from './primitives/fields';
export type {
  DatePartKey, DateParts, DatePartsFieldProps, ListRowProps, SelectFieldProps, SelectOption, StepperProps, TextFieldProps, TimeParts,
  TimePartsFieldProps, ToggleRowProps,
} from './primitives/fields';
export { Banner, Bubble, ProgressRing } from './primitives/feedback';
export type { BannerProps, BubbleProps, ProgressRingProps } from './primitives/feedback';
export { RATING_GAP, RATING_MAX_SIZE, RatingRow, ratingRowLayout } from './primitives/RatingRow';
export type { RatingLayout, RatingRowProps } from './primitives/RatingRow';
export { Pacer, pacerAt } from './primitives/Pacer';
export type { PacerMoment, PacerPhase, PacerProps } from './primitives/Pacer';
