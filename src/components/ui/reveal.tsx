import type { ReactNode } from 'react';
import { useMemo } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, {
  FadeIn,
  FadeInDown,
  FadeInUp,
  useReducedMotion,
} from 'react-native-reanimated';

import { DURATION, EASE_OUT } from '@/constants/motion';

type RevealProps = {
  children: ReactNode;
  /** Stagger offset in ms; keep under 80ms between siblings. */
  delay?: number;
  /** Direction the content settles from. */
  from?: 'down' | 'up' | 'none';
  style?: StyleProp<ViewStyle>;
};

/**
 * One-shot entrance for content the user is waiting on after a load or a
 * state change. Never place on a row inside a virtualized list — recycled rows
 * would replay it while scrolling.
 */
export function Reveal({ children, delay = 0, from = 'down', style }: RevealProps) {
  const reduced = useReducedMotion();
  const entering = useMemo(() => {
    if (reduced) return FadeIn.duration(DURATION.state).easing(EASE_OUT);
    const base = from === 'up' ? FadeInUp : from === 'none' ? FadeIn : FadeInDown;
    return base.duration(DURATION.enter).delay(delay).easing(EASE_OUT);
  }, [delay, from, reduced]);

  return (
    <Animated.View style={style} entering={entering}>
      {children}
    </Animated.View>
  );
}
