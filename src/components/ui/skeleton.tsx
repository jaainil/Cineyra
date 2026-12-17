import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { css, useReducedMotion } from 'react-native-reanimated';

import { CSS_EASE_IN_OUT } from '@/constants/motion';
import { colors, radius } from '@/constants/tokens';

type SkeletonProps = {
  width?: ViewStyle['width'];
  height?: ViewStyle['height'];
  radius?: number;
  style?: StyleProp<ViewStyle>;
};

const pulseKeyframes = css.keyframes({
  '0%': { opacity: 0.4 },
  '100%': { opacity: 0.85 },
});

/**
 * A quiet pulsing placeholder used while real content is loading. The pulse is
 * a Reanimated CSS keyframe animation, so it runs off the JS thread. With
 * reduced motion it settles at a static tone.
 */
export function Skeleton({ width, height = 12, radius = 8, style }: SkeletonProps) {
  const reduced = useReducedMotion();

  return (
    <Animated.View
      style={[
        styles.base,
        { width, height, borderRadius: radius },
        style,
        reduced
          ? styles.reduced
          : {
              animationName: pulseKeyframes,
              animationDuration: 1600,
              animationIterationCount: 'infinite',
              animationDirection: 'alternate',
              animationTimingFunction: CSS_EASE_IN_OUT,
            },
      ]}
    />
  );
}

/** A poster-grid placeholder that mirrors the library and discover layouts. */
export function PosterGridSkeleton({
  cardWidth,
  gap = 12,
  rowGap = gap,
  count = 6,
}: {
  cardWidth: number;
  gap?: number;
  rowGap?: number;
  count?: number;
}) {
  return (
    <View style={[styles.grid, { columnGap: gap, rowGap }]}>
      {Array.from({ length: count }, (_, index) => (
        <View key={index} style={{ width: cardWidth, gap: 8 }}>
          <Skeleton width={cardWidth} height={cardWidth * 1.5} radius={radius.lg} />
          <Skeleton width={cardWidth * 0.82} height={11} />
          <Skeleton width={cardWidth * 0.45} height={9} />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  base: { backgroundColor: colors.panelRaised },
  reduced: { opacity: 0.7 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
});
