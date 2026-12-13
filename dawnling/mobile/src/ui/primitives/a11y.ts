// State and keyboard helpers shared by the kit's controls.
//
// State is given with the `aria-*` props (`aria-checked`, `aria-expanded`, `aria-disabled`, ...), never with
// `accessibilityState` / `accessibilityValue` alone: React Native maps the aria props to the platform's
// accessibility state, and react-native-web forwards them to the DOM, whereas it drops `accessibilityState`
// and `accessibilityValue` entirely (a ticked box would then be announced as unticked in a browser).
import { Platform } from 'react-native';
import type { PressableProps } from 'react-native';

type KeyDownHandler = NonNullable<PressableProps['onKeyDown']>;

/**
 * Web only: lets the Space key operate a radio, a tick box or a switch, as it does a native one. Without it
 * only Enter works (react-native-web answers Space for buttons alone). Spread onto the Pressable. On a phone
 * it adds nothing.
 */
export function spaceKeyProps(onPress: () => void, disabled = false): Pick<PressableProps, 'onKeyDown'> {
  if (Platform.OS !== 'web') return {};
  const onKeyDown: KeyDownHandler = (event) => {
    const key = event.nativeEvent.key;
    if (key !== ' ' && key !== 'Spacebar') return;
    // Space scrolls the page unless it is taken here; a held key must not toggle over and over.
    event.preventDefault();
    if (!disabled && event.nativeEvent.repeat !== true) onPress();
  };
  return { onKeyDown };
}

/**
 * "This control's choice has been made" (a tick is drawn too). A phone says "selected". In a browser the
 * state a button may carry is `aria-pressed` (`aria-selected` is not allowed on a button), and a link
 * carries none.
 */
export function chosenProps(chosen: boolean | undefined, role: 'button' | 'link' = 'button'): { 'aria-selected'?: boolean; 'aria-pressed'?: boolean } {
  if (chosen === undefined) return {};
  if (Platform.OS !== 'web') return { 'aria-selected': chosen };
  return role === 'button' ? { 'aria-pressed': chosen } : {};
}
