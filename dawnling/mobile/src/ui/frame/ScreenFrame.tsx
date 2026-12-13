// The wrapper of every screen (spec 6.1). Its header row always holds the Help button; the row is exactly
// HEADER_HEIGHT tall and sits directly under the top safe-area inset, which is the line the overlay host
// starts its sheets below. Test `routes.help.test.ts` asserts that every route file renders this component.
//
// Two things a screen cannot do for itself, because the frame owns both the scrolling body and the pinned
// footer, are done here:
//   - room for the on-screen keyboard (iOS never resizes for it): the frame pads its bottom by the keyboard's
//     height, so the footer and a field low on the screen stay above it;
//   - stepping back while a sheet is open: the body under the sheet leaves the focus order and the
//     accessibility tree, and the back control closes the sheet. The header row itself stays reachable.
import { useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, View, useWindowDimensions } from 'react-native';

import { usePorts } from '@/contracts/ports/react';
import { TEST_IDS } from '@/contracts/testIds';
import { HEADER_HEIGHT, lineHeight, typeScale } from '@/contracts/theme/tokens';

import { useKitNavigation } from '../navigation';
import { closeTopOverlay, useOverlayOpen } from '../overlay/overlayPresence';
import { AppText } from '../primitives/AppText';
import { IconButton } from '../primitives/Button';
import { CONTENT_MAX_WIDTH, ScreenBody } from '../primitives/layout';
import type { Gap } from '../primitives/layout';
import { useTheme } from '../theme/ThemeProvider';
import { HEADER_MAX_FONT_SCALE, HelpButton } from './HelpButton';
import { useInsets } from './useInsets';

/** The header title may shrink to fit, but never below the smallest size of the type scale (15 of 17). */
export const HEADER_TITLE_MIN_FONT_SCALE = typeScale.small / typeScale.body;

/**
 * How many lines the header title gets at an OS text scale: two while two lines of body text fit the fixed
 * header row (the usual case), one once the text is so large that they would not.
 */
export function headerTitleLines(fontScale: number): 1 | 2 {
  const scale = Math.min(HEADER_MAX_FONT_SCALE, Math.max(1, Number.isFinite(fontScale) ? fontScale : 1));
  return 2 * lineHeight(typeScale.body) * scale <= HEADER_HEIGHT ? 2 : 1;
}

export interface ScreenFrameProps {
  /** The route, for the screen's root test id: 'check-in' gives `screen-check-in` (TEST_IDS.screen). */
  name: string;
  /** A short name in the header row (up to two lines). The screen's real heading belongs in the body, where it can wrap freely. */
  title?: string;
  /**
   * The control at the left of the header. `true`: go back (or Home when there is nothing to go back to);
   * a function: call it instead. Omitted: no control (tabs, gates, the first step of a flow). While a sheet
   * is open the control closes the sheet instead, as Android's back button does.
   */
  back?: boolean | (() => void);
  /** 'close' draws a cross and says "Close": for flows that slide up from the bottom. Default 'back'. */
  backStyle?: 'back' | 'close';
  children: ReactNode;
  /** Pinned under the body, above the bottom inset and the keyboard: the screen's main action, reachable by either thumb. */
  footer?: ReactNode;
  /** false: the body does not scroll (the screen brings its own list). Default true. */
  scroll?: boolean;
  /** Gap between the body's children. Default 'lg'. */
  gap?: Gap;
  /** 'safety': the plain safety surface colour behind the body (crisis and Tonight screens). Default 'default'. */
  surface?: 'default' | 'safety';
  /** false on tab screens, where the tab bar already keeps clear of the bottom inset. Default true. */
  bottomInset?: boolean;
}

export function ScreenFrame({
  name, title, back, backStyle = 'back', children, footer, scroll = true, gap, surface = 'default', bottomInset = true,
}: ScreenFrameProps): ReactElement {
  const theme = useTheme();
  const insets = useInsets();
  const { copy, ui } = usePorts();
  const navigation = useKitNavigation();
  const overlayOpen = useOverlayOpen();
  const { fontScale } = useWindowDimensions();
  const background = surface === 'safety' ? theme.colors.safetySurface : theme.colors.bg;
  const bottom = bottomInset ? insets.bottom : 0;
  // Two lines are planned from the OS text scale. Where the text turns out taller than the row all the same
  // (a browser's text-only zoom is invisible to that number), the title goes back to one line, which is
  // then cut at its end with an ellipsis instead of being sliced through the middle of both lines.
  const titleKey = `${title ?? ''}|${fontScale}`;
  const [tooTallFor, setTooTallFor] = useState<string | null>(null);
  const titleLines = tooTallFor === titleKey ? 1 : headerTitleLines(fontScale);
  const onBack = (): void => {
    // With a sheet open the chevron means "leave the sheet", not "leave the screen behind it": it does what
    // Android's back button does there.
    if (closeTopOverlay(ui)) return;
    if (typeof back === 'function') back();
    else navigation.back();
  };

  return (
    // The frame is the keyboard-avoiding view (not just the body) so that its own top edge is the top of the
    // screen, which is what the keyboard overlap is measured from.
    <KeyboardAvoidingView
      testID={TEST_IDS.screenFrame}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={{ flex: 1, backgroundColor: background, paddingLeft: insets.left, paddingRight: insets.right }}
    >
      <View style={{ paddingTop: insets.top }}>
        <View
          style={{
            height: HEADER_HEIGHT,
            flexDirection: 'row',
            alignItems: 'center',
            gap: theme.spacing.sm,
            paddingHorizontal: theme.spacing.md,
          }}
        >
          {back ? (
            <IconButton
              testID={TEST_IDS.backButton}
              icon={backStyle === 'close' ? 'close' : 'chevron-left'}
              accessibilityLabel={backStyle === 'close' ? copy.common.close : copy.common.back}
              onPress={onBack}
            />
          ) : null}
          <View style={{ flex: 1, maxHeight: HEADER_HEIGHT, justifyContent: 'center', overflow: 'hidden' }}>
            {title ? (
              // Two lines where they fit the row; the name may shrink a little to fit, never below the
              // smallest size of the type scale, and is cut with an ellipsis only after that.
              <AppText
                variant="body"
                weight="bold"
                header
                numberOfLines={titleLines}
                onLayout={(event) => {
                  if (titleLines > 1 && event.nativeEvent.layout.height > HEADER_HEIGHT) setTooTallFor(titleKey);
                }}
                adjustsFontSizeToFit
                minimumFontScale={HEADER_TITLE_MIN_FONT_SCALE}
                maxFontSizeMultiplier={HEADER_MAX_FONT_SCALE}
              >
                {title}
              </AppText>
            ) : null}
          </View>
          <HelpButton />
        </View>
      </View>
      <View
        testID={TEST_IDS.screen(name)}
        style={{ flex: 1 }}
        // Under an open sheet: out of the accessibility tree on every platform, and out of the focus order
        // and the pointer's reach on the web (`inert`).
        aria-hidden={overlayOpen}
        accessibilityElementsHidden={overlayOpen}
        importantForAccessibility={overlayOpen ? 'no-hide-descendants' : 'auto'}
        {...(Platform.OS === 'web' ? { inert: overlayOpen } : null)}
      >
        <ScreenBody scroll={scroll} gap={gap} bottomSpace={footer ? 0 : bottom}>
          {children}
        </ScreenBody>
        {footer ? (
          <View
            style={{
              width: '100%',
              maxWidth: CONTENT_MAX_WIDTH,
              alignSelf: 'center',
              paddingHorizontal: theme.spacing.lg,
              paddingTop: theme.spacing.md,
              paddingBottom: theme.spacing.lg + bottom,
              gap: theme.spacing.md,
              backgroundColor: background,
            }}
          >
            {footer}
          </View>
        ) : null}
      </View>
    </KeyboardAvoidingView>
  );
}
