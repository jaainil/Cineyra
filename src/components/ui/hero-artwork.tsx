import type { ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  type SharedValue,
} from 'react-native-reanimated';

const PARALLAX = 0.3;

/**
 * Full-bleed hero art that drifts slower than the page and stretches to fill
 * the gap when the list is pulled past its top. `overlay` holds the scrims,
 * which stay fixed to the hero so text contrast never changes. The parent must
 * not clip, or the stretch is cut off.
 */
export function HeroArtwork({ scrollY, height, overlay, children }: {
  scrollY: SharedValue<number>;
  /** The hero's minimum height; sets how far a pull stretches it. */
  height: number;
  overlay?: ReactNode;
  children: ReactNode;
}) {
  const reduced = useReducedMotion();
  const stretch = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + Math.max(0, -scrollY.get()) / height }],
  }));
  const drift = useAnimatedStyle(() => ({
    transform: [{ translateY: reduced ? 0 : Math.max(0, scrollY.get()) * PARALLAX }],
  }));

  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.clip, stretch]}>
      <Animated.View style={[StyleSheet.absoluteFill, drift]}>{children}</Animated.View>
      {overlay}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden', transformOrigin: 'bottom' },
});
