import { useEffect, useRef, useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { PressScale } from '@/components/ui/press-scale';
import { DURATION, EASE_IN_OUT } from '@/constants/motion';
import { colors, fonts, radius } from '@/constants/tokens';

export type SegmentedTab<T extends string> = {
  key: T;
  label: string;
};

type Layout = { x: number; width: number };

/**
 * Segmented control with a sliding pill indicator. The pill is absolutely
 * positioned and childless, so animating its width and translateX stays off
 * the layout pass. Measurement happens once via onLayout.
 */
export function SegmentedTabs<T extends string>({
  tabs,
  active,
  onChange,
  style,
}: {
  tabs: SegmentedTab<T>[];
  active: T;
  onChange: (key: T) => void;
  style?: StyleProp<ViewStyle>;
}) {
  const reduced = useReducedMotion();
  const [layouts, setLayouts] = useState<Record<string, Layout>>({});
  const x = useSharedValue(0);
  const width = useSharedValue(0);
  const positioned = useRef(false);
  const measured = layouts[active];

  useEffect(() => {
    if (!measured) return;
    if (!positioned.current || reduced) {
      positioned.current = true;
      x.set(measured.x);
      width.set(measured.width);
      return;
    }
    x.set(withTiming(measured.x, { duration: DURATION.move, easing: EASE_IN_OUT }));
    width.set(withTiming(measured.width, { duration: DURATION.move, easing: EASE_IN_OUT }));
  }, [active, measured, reduced, width, x]);

  const pillStyle = useAnimatedStyle(() => ({
    opacity: width.get() > 0 ? 1 : 0,
    width: width.get(),
    transform: [{ translateX: x.get() }],
  }));

  function measure(key: string, event: LayoutChangeEvent) {
    const { x: left, width: tabWidth } = event.nativeEvent.layout;
    setLayouts((previous) => {
      const current = previous[key];
      if (current && current.x === left && current.width === tabWidth) return previous;
      return { ...previous, [key]: { x: left, width: tabWidth } };
    });
  }

  return (
    <View accessibilityRole="tablist" style={[styles.track, style]}>
      <Animated.View pointerEvents="none" style={[styles.pill, pillStyle]} />
      {tabs.map((tab) => {
        const selected = tab.key === active;
        return (
          <PressScale
            key={tab.key}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            hitSlop={{ top: 6, bottom: 6 }}
            haptic={selected ? 'none' : 'selection'}
            onLayout={(event) => measure(tab.key, event)}
            onPress={() => {
              if (!selected) onChange(tab.key);
            }}
            containerStyle={styles.tab}
            style={styles.tabSurface}>
            <Text style={[styles.label, selected && styles.labelActive]}>{tab.label}</Text>
          </PressScale>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    backgroundColor: colors.panelInset,
    borderRadius: radius.pill,
    padding: 3,
  },
  pill: {
    position: 'absolute',
    top: 3,
    bottom: 3,
    left: 0,
    borderRadius: radius.pill,
    backgroundColor: colors.panelRaised,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  tab: {
    flex: 1,
    minHeight: 38,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabSurface: {
    paddingVertical: 6,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 12,
    textAlign: 'center',
  },
  labelActive: {
    color: colors.text,
    fontFamily: fonts.semibold,
  },
});
