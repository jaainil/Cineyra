import { useState, type ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, { FadeIn, Keyframe, useReducedMotion } from 'react-native-reanimated';

import { DURATION, EASE_OUT } from '@/constants/motion';

const POP = new Keyframe({
  0: { opacity: 0.2, transform: [{ scale: 0.8 }] },
  100: { opacity: 1, transform: [{ scale: 1 }], easing: EASE_OUT },
}).duration(DURATION.state);

const RISE = new Keyframe({
  0: { opacity: 0, transform: [{ translateY: 10 }] },
  100: { opacity: 1, transform: [{ translateY: 0 }], easing: EASE_OUT },
}).duration(DURATION.enter);

const FADE = FadeIn.duration(DURATION.state).easing(EASE_OUT);

/**
 * Animates its children in whenever `id` changes, but never on first mount, so
 * a screen that opens in its final state stays still. Use `pop` for icons that
 * flip state and `rise` for a block of copy that is replaced in place.
 */
export function Swap({ id, variant = 'pop', style, children }: {
  id: string | number;
  variant?: 'pop' | 'rise';
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const reduced = useReducedMotion();
  const [shown, setShown] = useState({ id, swaps: 0 });
  if (shown.id !== id) setShown({ id, swaps: shown.swaps + 1 });

  const entering = !shown.swaps ? undefined : reduced ? FADE : variant === 'pop' ? POP : RISE;
  return (
    <Animated.View key={shown.swaps} entering={entering} style={style}>
      {children}
    </Animated.View>
  );
}
