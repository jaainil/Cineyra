import * as Haptics from 'expo-haptics';
import type { ReactNode } from 'react';
import {
  Platform,
  Pressable,
  type GestureResponderEvent,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, { css, useReducedMotion } from 'react-native-reanimated';

import { CSS_EASE_OUT, DURATION } from '@/constants/motion';

export type HapticKind =
  | 'none'
  | 'selection'
  | 'light'
  | 'medium'
  | 'success'
  | 'error';

export function triggerHaptic(kind: HapticKind) {
  if (kind === 'selection') void Haptics.selectionAsync();
  else if (kind === 'light') void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  else if (kind === 'medium') void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  else if (kind === 'success') {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  } else if (kind === 'error') {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
  }
}

type PressScaleProps = Omit<PressableProps, 'style' | 'children'> & {
  /** Visual and internal layout styles live on the animated surface. */
  style?: StyleProp<ViewStyle>;
  /** Outer Pressable layout, e.g. flex or absolute positioning. */
  containerStyle?: StyleProp<ViewStyle>;
  children?: ReactNode;
  scaleTo?: number;
  haptic?: HapticKind;
};

const styles = css.create({
  press: {
    transitionProperty: ['transform', 'opacity', 'backgroundColor', 'borderColor'],
    transitionDuration: [DURATION.press, DURATION.press, DURATION.state, DURATION.state],
    transitionTimingFunction: CSS_EASE_OUT,
  },
});

/**
 * Press feedback for discrete controls: a 3% scale-in over 120ms, driven by a
 * Reanimated CSS transition on the UI thread. Fill and border changes, such as
 * a chip turning on, ease on the same surface. With reduced motion the scale is
 * dropped and only a gentle opacity change remains.
 */
export function PressScale({
  style,
  containerStyle,
  children,
  scaleTo = 0.97,
  haptic = 'none',
  onPress,
  disabled,
  accessibilityRole,
  accessibilityState,
  ...rest
}: PressScaleProps) {
  const reduced = useReducedMotion();
  const role = accessibilityRole ?? (onPress ? 'button' : undefined);
  const selected = rest['aria-selected'] ?? accessibilityState?.selected;
  // React Native Web doesn't translate accessibilityState into ARIA.
  const webToggle = Platform.OS === 'web' && role === 'button' && selected !== undefined;

  function handlePress(event: GestureResponderEvent) {
    if (disabled) return;
    triggerHaptic(haptic);
    onPress?.(event);
  }

  return (
    <Pressable
      {...rest}
      {...(webToggle ? { 'aria-pressed': selected } : undefined)}
      accessibilityRole={role}
      accessibilityState={accessibilityState}
      aria-busy={rest['aria-busy'] ?? accessibilityState?.busy}
      aria-checked={rest['aria-checked'] ?? accessibilityState?.checked}
      aria-expanded={rest['aria-expanded'] ?? accessibilityState?.expanded}
      aria-selected={webToggle ? undefined : selected}
      disabled={disabled}
      onPress={onPress ? handlePress : undefined}
      style={containerStyle}>
      {({ pressed }) => (
        <Animated.View
          style={[
            style,
            styles.press,
            pressed && !disabled && (reduced
              ? { opacity: 0.82 }
              : { opacity: 0.94, transform: [{ scale: scaleTo }] }),
          ]}>
          {children}
        </Animated.View>
      )}
    </Pressable>
  );
}
