import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import { PressScale } from '@/components/ui/press-scale';
import { transitions } from '@/constants/motion';
import { colors, fonts, radius } from '@/constants/tokens';

export type SegmentedTab<T extends string> = {
  key: T;
  label: string;
};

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
  const reducedMotion = useReducedMotion();
  const index = tabs.findIndex((tab) => tab.key === active);

  return (
    <View accessibilityRole="tablist" style={[styles.track, style]}>
      {index >= 0 ? (
        <View pointerEvents="none" style={styles.pillLane}>
          <Animated.View
            style={[
              styles.pill,
              !reducedMotion && transitions.move,
              // Percentages of its own width, so no measuring before first paint.
              { width: `${100 / tabs.length}%`, transform: [{ translateX: `${index * 100}%` }] },
            ]}
          />
        </View>
      ) : null}
      {tabs.map((tab) => {
        const selected = tab.key === active;
        return (
          <PressScale
            key={tab.key}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            haptic={selected ? 'none' : 'selection'}
            onPress={() => {
              if (!selected) onChange(tab.key);
            }}
            containerStyle={styles.tab}
            style={styles.tabSurface}>
            <Animated.Text style={[styles.label, transitions.label, selected && styles.labelActive]}>
              {tab.label}
            </Animated.Text>
          </PressScale>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    backgroundColor: colors.panel,
    borderRadius: radius.pill,
    padding: 3,
  },
  pillLane: { position: 'absolute', top: 3, right: 3, bottom: 3, left: 3 },
  pill: { height: '100%', borderRadius: radius.pill, backgroundColor: colors.text },
  // Equal columns, so the pill lands exactly on each tab.
  tab: { flex: 1, minWidth: 0 },
  tabSurface: {
    minHeight: 44,
    paddingHorizontal: 6,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    color: colors.textSecondary,
    fontFamily: fonts.semibold,
    fontSize: 13,
    textAlign: 'center',
  },
  labelActive: { color: colors.ink },
});
