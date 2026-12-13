// An in-tree sheet (spec 6.1: no native modal anywhere). It fills the overlay host's box, which starts below
// the ScreenFrame header, so neither the sheet nor its scrim can ever cover the Help button. The sheet rises
// from the bottom, is at most as tall as that box, and scrolls inside when the text is large.
//
// Modality without hiding Help: the sheet does not mark itself modal (that would take the header away from
// a screen reader too). Instead the overlay host publishes "a sheet is open" and ScreenFrame takes the BODY
// under the sheet out of the focus order and the accessibility tree; the header row stays reachable.
import { useContext, useEffect, useRef } from 'react';
import type { ComponentRef, ReactElement, ReactNode } from 'react';
import { AccessibilityInfo, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { usePorts } from '@/contracts/ports/react';
import { TEST_IDS } from '@/contracts/testIds';
import { MIN_TARGET } from '@/contracts/theme/tokens';

import { useInsets } from '../frame/useInsets';
import { OverlayActiveContext } from '../navigation';
import { AppText } from '../primitives/AppText';
import { IconButton } from '../primitives/Button';
import { CONTENT_MAX_WIDTH } from '../primitives/layout';
import { useTheme } from '../theme/ThemeProvider';
import { focusedElement } from './webFocus';

export interface SheetProps {
  /** Names the sheet: its test id is `TEST_IDS.sheet(kind)`, e.g. 'sheet-help'. */
  kind: string;
  /** Shown at the top and used as the sheet's spoken name. */
  title?: string | null;
  /** The sheet's spoken name when it shows no title of its own (a safety card, the break card). */
  accessibilityLabel?: string | null;
  /** The close control, the scrim, the hardware back button and Escape all call this. */
  onClose: () => void;
  /** Spoken name of the close control. Default: the kit's "Close". */
  closeLabel?: string;
  /** 'safety': the plain safety surface (Help, safety cards). */
  surface?: 'default' | 'safety';
  children: ReactNode;
}

// Registered, not inline: react-native-web drops an inline `pointerEvents`, and this wrapper lies over the
// whole scrim. Without it a tap on the dimmed area above the sheet would never reach the scrim.
const styles = StyleSheet.create({
  panelWrap: { flex: 1, justifyContent: 'flex-end', pointerEvents: 'box-none' },
});

export function Sheet({ kind, title, accessibilityLabel, onClose, closeLabel, surface = 'default', children }: SheetProps): ReactElement {
  const theme = useTheme();
  const insets = useInsets();
  const { copy } = usePorts();
  const active = useContext(OverlayActiveContext);
  const panel = useRef<ComponentRef<typeof View>>(null);

  // Move the screen reader (and the keyboard, on web) into the sheet when it opens, and again when a sheet
  // that covered it has closed. Giving focus BACK when the sheet goes is the overlay host's job: only it
  // knows what had focus before the screen under the sheet was taken out of the focus order.
  useEffect(() => {
    const node = panel.current;
    if (node === null || !active) return;
    if (Platform.OS === 'web') {
      const element = node as unknown as HTMLElement;
      // Focus that is already inside (handed back by the sheet that just closed) stays where it is.
      if (typeof element.contains === 'function' && element.contains(focusedElement())) return;
      element.focus?.();
    } else AccessibilityInfo.sendAccessibilityEvent(node, 'focus');
  }, [active]);

  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable
        testID={TEST_IDS.overlayScrim}
        aria-hidden
        accessible={false}
        importantForAccessibility="no"
        tabIndex={-1}
        onPress={onClose}
        style={[StyleSheet.absoluteFill, { backgroundColor: theme.derived.scrim }]}
      />
      <View style={styles.panelWrap}>
        <View
          ref={panel}
          testID={TEST_IDS.sheet(kind)}
          role="dialog"
          accessibilityLabel={title ?? accessibilityLabel ?? undefined}
          tabIndex={-1}
          style={{
            width: '100%',
            maxWidth: CONTENT_MAX_WIDTH + 2 * theme.spacing.lg,
            maxHeight: '100%',
            alignSelf: 'center',
            backgroundColor: surface === 'safety' ? theme.colors.safetySurface : theme.colors.bg,
            borderTopLeftRadius: theme.radii.lg,
            borderTopRightRadius: theme.radii.lg,
            borderWidth: 1,
            borderBottomWidth: 0,
            borderColor: theme.derived.border,
            paddingBottom: insets.bottom,
            outlineWidth: 0,
          }}
        >
          <View
            style={{
              minHeight: MIN_TARGET + theme.spacing.sm,
              flexDirection: 'row',
              alignItems: 'center',
              gap: theme.spacing.sm,
              paddingLeft: theme.spacing.lg,
              paddingRight: theme.spacing.xs,
              paddingTop: theme.spacing.xs,
            }}
          >
            <View style={{ flex: 1 }}>
              {title ? (
                <AppText variant="title" weight="bold" header>
                  {title}
                </AppText>
              ) : null}
            </View>
            <IconButton testID={TEST_IDS.sheetClose} icon="close" accessibilityLabel={closeLabel ?? copy.common.close} onPress={onClose} />
          </View>
          <ScrollView
            style={{ flexShrink: 1 }}
            contentContainerStyle={{ paddingHorizontal: theme.spacing.lg, paddingTop: theme.spacing.xs, paddingBottom: theme.spacing.xl, gap: theme.spacing.md }}
            keyboardShouldPersistTaps="handled"
            // iOS never resizes for the keyboard: this keeps a field inside a sheet above it.
            automaticallyAdjustKeyboardInsets
          >
            {children}
          </ScrollView>
        </View>
      </View>
    </View>
  );
}
