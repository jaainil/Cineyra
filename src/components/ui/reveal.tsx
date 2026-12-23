import type { ReactNode } from 'react';
import { useMemo } from 'react';
import type { ViewProps } from 'react-native';
import Animated, {
  FadeIn,
  FadeInDown,
  FadeInUp,
  useReducedMotion,
} from 'react-native-reanimated';

import { DURATION, EASE_OUT } from '@/constants/motion';

/** Far enough to read as settling, short enough not to read as sliding. */
const TRAVEL = 12;

type RevealProps = ViewProps & {
  children: ReactNode;
  /** Stagger offset in ms; keep under 80ms between siblings. */
  delay?: number;
  /** Direction the content settles from. */
  from?: 'down' | 'up' | 'none';
};

/**
 * One-shot entrance for content the user is waiting on after a load or a
 * state change. Never place on a row inside a virtualized list — recycled rows
 * would replay it while scrolling.
 */
export function Reveal({ children, delay = 0, from = 'down', ...rest }: RevealProps) {
  const reduced = useReducedMotion();
  const entering = useMemo(() => {
    if (reduced) return FadeIn.duration(DURATION.state).easing(EASE_OUT);
    if (from === 'none') return FadeIn.duration(DURATION.enter).delay(delay).easing(EASE_OUT);
    return (from === 'up' ? FadeInUp : FadeInDown)
      .withInitialValues({
        opacity: 0,
        transform: [{ translateY: from === 'up' ? -TRAVEL : TRAVEL }],
      })
      .duration(DURATION.enter)
      .delay(delay)
      .easing(EASE_OUT);
  }, [delay, from, reduced]);

  return (
    <Animated.View {...rest} entering={entering}>
      {children}
    </Animated.View>
  );
}
