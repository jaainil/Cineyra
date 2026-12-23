import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { PressScale } from '@/components/ui/press-scale';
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
  return (
    <View accessibilityRole="tablist" style={[styles.track, style]}>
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
            style={[styles.tabSurface, selected && styles.tabSelected]}>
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
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 3,
    gap: 3,
  },
  tab: {
    flex: 1,
    minWidth: 0,
    borderRadius: radius.md,
  },
  tabSurface: {
    flex: 1,
    minHeight: 44,
    paddingVertical: 7,
    paddingHorizontal: 4,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabSelected: {
    backgroundColor: colors.goldTint,
    borderColor: colors.goldBorder,
  },
  label: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 12,
    textAlign: 'center',
  },
  labelActive: {
    color: colors.gold,
    fontFamily: fonts.bold,
  },
});
