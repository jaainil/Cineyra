import { useEffect, useState } from 'react';
import { Animated, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { colors } from '@/constants/tokens';

type SkeletonProps = {
  width?: ViewStyle['width'];
  height?: ViewStyle['height'];
  radius?: number;
  style?: StyleProp<ViewStyle>;
};

/**
 * A quiet pulsing placeholder used while real content is loading. The
 * animation runs on the native driver, so it stays smooth while JS is busy.
 */
export function Skeleton({ width, height = 12, radius = 8, style }: SkeletonProps) {
  const [pulse] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 850, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 850, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  return (
    <Animated.View
      style={[
        styles.base,
        { width, height, borderRadius: radius },
        {
          opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.4, 0.85] }),
        },
        style,
      ]}
    />
  );
}

/** A poster-grid placeholder that mirrors the library and discover layouts. */
export function PosterGridSkeleton({
  cardWidth,
  gap = 12,
  count = 6,
}: {
  cardWidth: number;
  gap?: number;
  count?: number;
}) {
  return (
    <View style={[styles.grid, { gap }]}>
      {Array.from({ length: count }, (_, index) => (
        <View key={index} style={{ width: cardWidth, gap: 8 }}>
          <Skeleton width={cardWidth} height={cardWidth * 1.5} radius={14} />
          <Skeleton width={cardWidth * 0.82} height={11} />
          <Skeleton width={cardWidth * 0.45} height={9} />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  base: { backgroundColor: colors.panelRaised },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
});
