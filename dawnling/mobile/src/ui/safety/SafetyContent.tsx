// What every safety card is made of: a title, the body paragraphs with their placeholders resolved, helpline
// rows from the registry, and the card's buttons. SafetyTemplateView, ResultCardView and BodyCheckResult are
// thin layers over this one component, so calls, fallbacks and gates behave the same everywhere.
import { useContext, useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { View } from 'react-native';

import type { FixedCardAction } from '@/contracts/copy';
import type { Region } from '@/contracts/ports/safety';
import { usePorts, useRootGate, useSafetyKit } from '@/contracts/ports/react';
import { ROUTES } from '@/contracts/routes';
import { ROW_TOKENS } from '@/contracts/safetyCards';
import type { CardActionId, PlaceholderKind } from '@/contracts/safetyCards';
import type { ResourceEntry } from '@/contracts/types';

import { OverlayScopeContext, useCloseOverlay, useKitNavigation } from '../navigation';
import { AppText } from '../primitives/AppText';
import { Button } from '../primitives/Button';
import type { ButtonVariant } from '../primitives/Button';
import type { IconName } from '../primitives/Icon';
import { useTheme } from '../theme/ThemeProvider';
import { buildCardButtons, cardActionTestId, helplineRowsAboveButtons, regionLinks, splitRows } from './actions';
import type { CardButton } from './actions';
import { HelplineRow, SafetyCard } from './SafetyCard';
import type { CardFoldProps } from './SafetyCard';

/** Why a card closed: one of its closing buttons, or the one-tap dismiss control. */
export type CardCloseReason = Extract<FixedCardAction, 'im_okay' | 'done' | 'continue' | 'understand' | 'leave_screen'> | 'dismiss';

/** A screen's own behaviour for a button, replacing the kit's default for it. */
export type CardActionHandlers = Partial<Record<Exclude<FixedCardAction, 'find_helpline' | 'find_service'>, () => void>>;

export interface CardBehaviourProps {
  /** Replaces the default behaviour of the named buttons (see `useCardActions` for the defaults). */
  handlers?: CardActionHandlers;
  /**
   * Called when the card should go away: after [I'm okay], [Done], [Continue], [I understand], [Leave this
   * screen] and the dismiss control. Without it the enclosing sheet closes, or an ordinary screen goes back
   * (so no closing button is ever dead).
   */
  onClose?: (reason: CardCloseReason) => void;
  /** Shows the one-tap dismiss control. */
  dismissible?: boolean;
  /**
   * 'sos': a missing support person becomes [Add a person] (SOS, Reach a person, the Tonight card); 'card'
   * (default): the button is hidden (10.11).
   */
  surface?: 'card' | 'sos';
  /** Resolve numbers for this region instead of the declared one (the Help sheet's region switcher). */
  region?: Region;
}

const CLOSING: readonly FixedCardAction[] = ['done', 'continue', 'understand'];

function variantOf(button: CardButton, index: number, buttons: readonly CardButton[]): ButtonVariant {
  if (button.type === 'call' && button.kind === 'emergency') return 'emergency';
  if (button.type === 'fixed' && button.id === 'im_okay') return 'quiet';
  // One filled button per card: the first call when no emergency call leads the card, else the closing button.
  const firstCall = buttons.findIndex((candidate) => candidate.type === 'call');
  const leadIsEmergency = firstCall >= 0 && (buttons[firstCall] as Extract<CardButton, { type: 'call' }>).kind === 'emergency';
  if (button.type === 'call' && index === firstCall && !leadIsEmergency) return 'primary';
  const hasFilledCall = firstCall >= 0 && !leadIsEmergency;
  if (button.type === 'fixed' && CLOSING.includes(button.id) && !hasFilledCall) return 'primary';
  return 'secondary';
}

const iconOf = (button: CardButton): IconName | undefined =>
  button.type === 'call' ? 'phone' : button.type === 'text' ? 'message' : button.type === 'link' ? 'external' : undefined;

/**
 * Runs a card button. Calls and texts go to the dialler port (the user completes them; the app sends
 * nothing). Defaults for the fixed buttons:
 *   open_safety_plan, show_someone, emergency_signs, doctor_script, retake_safety_check, add_person: navigate (ROUTES);
 *   im_okay: `commands.clearFlag('crisis')` at once (R-FLAG-3), then close;
 *   check_in_later: `commands.requestCrisisFollowUp()` (R-FLAG-4); the button then shows a tick;
 *   leave_screen: forget the unsaved message (`chat.discardHeld()`), close, and replace the screen with Home;
 *   done, continue, understand: close.
 */
export function useCardActions({ handlers, onClose }: Pick<CardBehaviourProps, 'handlers' | 'onClose'>): {
  press: (button: Exclude<CardButton, { type: 'note' }>) => void;
  /** Closes the card the way its closing buttons do (used by the dismiss control). */
  close: (reason: CardCloseReason) => void;
  /** The follow-up has been asked for: [Check in with me later] shows a tick. */
  followUpRequested: boolean;
  /** A link-out could not be opened (offline): show "Dial your local emergency number" (10.11). */
  linkFailed: boolean;
} {
  const { dialer, commands, chat, diagnostics } = usePorts();
  const navigation = useKitNavigation();
  const closeOverlay = useCloseOverlay();
  const inOverlay = useContext(OverlayScopeContext) !== null;
  const [followUpRequested, setFollowUpRequested] = useState(false);
  const [linkFailed, setLinkFailed] = useState(false);

  const note = (error: unknown): void => diagnostics.record(error, null);
  // The screen's own handler first; else the enclosing sheet closes; else, on an ordinary screen, go back.
  const close = (reason: CardCloseReason): void => {
    if (onClose) onClose(reason);
    else if (inOverlay) closeOverlay();
    else navigation.back();
  };

  const runFixed = (id: Exclude<FixedCardAction, 'find_helpline' | 'find_service'>): void => {
    const own = handlers?.[id];
    if (own) {
      own();
      return;
    }
    switch (id) {
      case 'open_safety_plan':
        navigation.push(ROUTES.kitSafetyPlan);
        return;
      case 'show_someone':
        navigation.push(ROUTES.helpShowSomeone);
        return;
      case 'emergency_signs':
        navigation.push(ROUTES.helpSigns);
        return;
      case 'doctor_script':
        navigation.push(ROUTES.kitLearn('talking-to-a-doctor'));
        return;
      case 'retake_safety_check':
        navigation.push(ROUTES.settings.safetyCheck);
        return;
      case 'add_person':
        navigation.push(ROUTES.kitPeople());
        return;
      case 'im_okay':
        commands.clearFlag('crisis').catch(note);
        close('im_okay');
        return;
      case 'check_in_later':
        setFollowUpRequested(true);
        commands.requestCrisisFollowUp().catch(note);
        return;
      case 'leave_screen':
        chat.discardHeld();
        if (onClose) onClose('leave_screen');
        navigation.replace(ROUTES.tabs.home);
        return;
      case 'done':
      case 'continue':
      case 'understand':
        close(id);
        return;
    }
  };

  const press = (button: Exclude<CardButton, { type: 'note' }>): void => {
    if (button.type === 'call') dialer.call(button.number).catch(note);
    else if (button.type === 'text') dialer.text(button.number, button.body ?? undefined).catch(note);
    else if (button.type === 'link') {
      dialer
        .openUrl(button.url)
        .then((opened) => setLinkFailed(!opened))
        .catch((error: unknown) => {
          setLinkFailed(true);
          note(error);
        });
    } else runFixed(button.id);
  };

  return { press, close, followUpRequested, linkFailed };
}

/** A card button, with the registry row of its helpline directly above it where the card draws that row nowhere else. */
function CardButtonRow({ row, kind, children }: { row: ResourceEntry | null; kind: PlaceholderKind | null; children: ReactNode }): ReactElement {
  const theme = useTheme();
  if (row === null || kind === null) return <>{children}</>;
  return (
    <View style={{ gap: theme.spacing.sm }}>
      <HelplineRow kind={kind} entry={row} />
      {children}
    </View>
  );
}

export interface SafetyContentProps extends CardBehaviourProps, CardFoldProps {
  testID?: string;
  /** Unresolved, as authored: placeholders are filled here. null for a one-line card. */
  title: string | null;
  body: readonly string[];
  actions: readonly CardActionId[];
  /** true: the fixed last line of every safety card. A string: that line instead (result cards). false: none. */
  lastLine: boolean | string;
  size?: 'normal' | 'large';
  /** Drawn between the body and the buttons. */
  children?: ReactNode;
}

export function SafetyContent({
  testID, title, body, actions, lastLine, size = 'normal', children, handlers, onClose, dismissible = false, surface = 'card', region,
  collapsed, onToggle, toggleTestID,
}: SafetyContentProps): ReactElement {
  const theme = useTheme();
  const { copy } = usePorts();
  const safety = useSafetyKit();
  const { gate } = useRootGate();
  const { press, close, followUpRequested, linkFailed } = useCardActions({ handlers, onClose });

  const where = region ?? safety.region();
  const resolve = (kind: PlaceholderKind) => safety.resolve(kind, { region, surface });
  // Wire text has one renderer. For another country's numbers (the Help sheet's region switcher) it is told
  // the region; otherwise it speaks for the declared one.
  const render = (text: string): string => (region === undefined ? safety.renderLine(text) : safety.renderLine(text, {}, { region }));
  const buttons = buildCardButtons({ actions, gate, copy, resolve, links: regionLinks(safety.registry(), where) });
  const hasDialNote = buttons.some((button) => button.type === 'note');

  const paragraphs = body.flatMap((paragraph, index) =>
    splitRows(paragraph, ROW_TOKENS).map((part, partIndex) => ({ key: `${index}-${partIndex}`, part }))
  );
  // A helpline button carries the line's name. Where the card's own words place no row for that line (the
  // alcohol helpline, urgent advice), its registry row is drawn above the button, so the number, the text
  // routes, the cost and the hours are on the card (10.11).
  const rowsInBody = new Set<PlaceholderKind>(paragraphs.flatMap(({ part }) => ('row' in part ? [part.row] : [])));
  const rowAbove = helplineRowsAboveButtons(buttons, rowsInBody, resolve);

  return (
    <SafetyCard
      testID={testID}
      title={title === null ? null : render(title)}
      lastLine={lastLine === true}
      size={size}
      onDismiss={dismissible ? () => close('dismiss') : undefined}
      collapsed={collapsed}
      onToggle={onToggle}
      toggleTestID={toggleTestID}
    >
      {paragraphs.map(({ key, part }) => {
        if ('row' in part) {
          // No entry of this kind in the region: the row is omitted from the card (10.11).
          const entry = resolve(part.row).entry;
          return entry === null ? null : <HelplineRow key={key} kind={part.row} entry={entry} />;
        }
        return (
          <AppText key={key} variant={size === 'large' ? 'hero' : 'body'} weight={size === 'large' ? 'medium' : 'regular'}>
            {render(part.text)}
          </AppText>
        );
      })}
      {children}
      {buttons.length > 0 ? (
        <View style={{ gap: theme.spacing.md, paddingTop: theme.spacing.xs }}>
          {buttons.map((button, index) =>
            button.type === 'note' ? (
              <AppText key={button.id} testID={cardActionTestId(button.id)} weight="bold">
                {button.text}
              </AppText>
            ) : (
              <CardButtonRow key={button.id} row={rowAbove.get(button.id) ?? null} kind={button.type === 'call' || button.type === 'text' ? button.kind : null}>
                <Button
                  testID={cardActionTestId(button.id)}
                  label={button.label}
                  variant={variantOf(button, index, buttons)}
                  icon={iconOf(button)}
                  selected={button.type === 'fixed' && button.id === 'check_in_later' && followUpRequested ? true : undefined}
                  onPress={() => press(button)}
                />
              </CardButtonRow>
            )
          )}
          {linkFailed && !hasDialNote ? (
            <AppText testID={cardActionTestId('dial_local_emergency')} weight="bold" accessibilityLiveRegion="polite">
              {copy.help.dialLocalEmergency}
            </AppText>
          ) : null}
        </View>
      ) : null}
      {typeof lastLine === 'string' ? (
        <AppText variant="small" tone="textSecondary">
          {render(lastLine)}
        </AppText>
      ) : null}
    </SafetyCard>
  );
}
