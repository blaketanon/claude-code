// The safety surface (spec 10.6 item 1): a visually distinct, non-character panel. White or near-black, a
// 6 px bar down the left edge, no pet art, plain words. Everything about a crisis, withdrawal or the Tonight
// card is drawn on it, so it never looks like the companion talking.
import type { ReactElement, ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { fillSlots } from '@/contracts/copy';
import type { UiKitCopy } from '@/contracts/copy';
import { usePorts } from '@/contracts/ports/react';
import type { ResourceEntry } from '@/contracts/types';
import { TEST_IDS } from '@/contracts/testIds';
import { MIN_TARGET, SAFETY_BAR_WIDTH } from '@/contracts/theme/tokens';

import { AppText, Small } from '../primitives/AppText';
import { IconButton } from '../primitives/Button';
import { Icon } from '../primitives/Icon';
import { useTheme } from '../theme/ThemeProvider';
import { fillTarget } from './actions';

/**
 * A card that can fold down to its heading and open again with one tap: Talk's pinned crisis card
 * (R-CRISIS-TALK 5: "the card stays pinned (collapsed, one tap to expand)"). The screen owns the state.
 */
export interface CardFoldProps {
  /**
   * true: only the heading is drawn, as the one-tap control that opens the card, with the fixed last line
   * under it; the words, the helpline rows and the buttons come back when it is tapped. false: the whole
   * card, with the heading as the control that folds it. Leave undefined for an ordinary card. It needs `onToggle` and a card with
   * a heading: without either the card is always drawn in full, never hidden.
   */
  collapsed?: boolean;
  /** Called by the heading control: the screen flips `collapsed`. */
  onToggle?: () => void;
  /** Test id of the heading control (Talk: `TEST_IDS.talk.crisisCardExpand`). */
  toggleTestID?: string;
}

export interface SafetyCardProps extends CardFoldProps {
  children: ReactNode;
  /** The card's heading. Text sizes follow `size`. */
  title?: string | null;
  /**
   * The fixed last line of every safety card: "No person is reading this, and this app can't send help."
   * (10.6 item 9). On by default; off only for the things CARDS_WITHOUT_LAST_LINE names.
   */
  lastLine?: boolean;
  /** With a handler the card shows a one-tap close control (10.6 item 1: "dismissed with one tap"). */
  onDismiss?: () => void;
  /** 'large': the bystander card, read by someone else at arm's length. */
  size?: 'normal' | 'large';
  testID?: string;
}

export function SafetyCard({
  children, title, lastLine = true, onDismiss, size = 'normal', testID, collapsed, onToggle, toggleTestID,
}: SafetyCardProps): ReactElement {
  const theme = useTheme();
  const { copy } = usePorts();
  const foldable = collapsed !== undefined && onToggle !== undefined && !!title;
  const folded = foldable && collapsed === true;
  return (
    <View
      testID={testID}
      style={{
        flexDirection: 'row',
        alignSelf: 'stretch',
        backgroundColor: theme.colors.safetySurface,
        borderRadius: theme.radii.md,
        borderWidth: 1,
        borderColor: theme.derived.border,
        overflow: 'hidden',
      }}
    >
      <View aria-hidden style={{ width: SAFETY_BAR_WIDTH, backgroundColor: theme.colors.safetyBar }} />
      <View style={{ flex: 1, padding: theme.spacing.lg, gap: theme.spacing.md }}>
        {title || onDismiss ? (
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: theme.spacing.sm }}>
            <View style={{ flex: 1 }}>
              {title && foldable ? (
                // The heading is the control: one tap opens or folds the card. Its state is said as
                // expanded / collapsed, and shown by the chevron.
                <Pressable
                  testID={toggleTestID}
                  accessibilityRole="button"
                  accessibilityLabel={title}
                  aria-expanded={!folded}
                  onPress={onToggle}
                  style={({ pressed }) => ({ minHeight: MIN_TARGET, flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm, opacity: pressed ? 0.7 : 1 })}
                >
                  <View style={{ flex: 1 }}>
                    <AppText variant={size === 'large' ? 'hero' : 'heading'}>{title}</AppText>
                  </View>
                  <Icon name={folded ? 'chevron-down' : 'chevron-up'} color={theme.colors.text} />
                </Pressable>
              ) : title ? (
                <AppText variant={size === 'large' ? 'hero' : 'heading'} header>
                  {title}
                </AppText>
              ) : null}
            </View>
            {onDismiss ? <IconButton testID={TEST_IDS.safety.dismiss} icon="close" accessibilityLabel={copy.safetyCard.dismiss} onPress={onDismiss} /> : null}
          </View>
        ) : null}
        {folded ? null : children}
        {/* Folded or not: every safety card ends with this line (10.6 item 9). */}
        {lastLine ? <Small testID={TEST_IDS.safety.lastLine}>{copy.safetyCard.lastLine}</Small> : null}
      </View>
    </View>
  );
}

export interface HelplineRowProps {
  /** Which placeholder the row stands for; names the test id (`helpline-row-crisis-line`). */
  kind: string;
  entry: ResourceEntry;
}

/**
 * One helpline, rendered from its registry entry and never from copy (10.6, 10.11):
 * "{name}: {call / text / text-relay details} · {Free | Charges may apply | nothing when unverified} · {Open any time | hours}".
 * This row is where a helpline's NUMBERS are shown: its buttons carry the line's name ("Call {name}").
 * The text-relay route (10.11, for deaf, hard-of-hearing and speech-impaired users) is listed with the
 * other routes whenever the entry has one.
 */
export function helplineRowText(entry: ResourceEntry, copy: UiKitCopy): string {
  const routes = [
    entry.call !== null ? fillTarget(copy.actions.call, entry.call) : null,
    entry.sms !== null ? fillTarget(copy.actions.text, entry.sms) : null,
    entry.textRelay !== null && entry.textRelay.trim() !== '' ? fillSlots(copy.helpline.textRelay, { number: entry.textRelay }) : null,
  ].filter((route): route is string => route !== null);
  const cost = entry.free === true ? copy.helpline.free : entry.free === false ? copy.helpline.chargesMayApply : null;
  const hours = entry.alwaysOpen ? copy.helpline.openAnyTime : entry.hours.trim() === '' ? null : entry.hours;
  const head = routes.length > 0 ? `${entry.name}: ${routes.join(' / ')}` : entry.name;
  return [head, cost, hours].filter((part): part is string => part !== null).join(' · ');
}

export function HelplineRow({ kind, entry }: HelplineRowProps): ReactElement {
  const { copy } = usePorts();
  return (
    <AppText testID={TEST_IDS.safety.helplineRow(kind)} weight="medium">
      {helplineRowText(entry, copy)}
    </AppText>
  );
}
