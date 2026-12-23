import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import { VERDICT_COLORS } from '@/components/ui/community-palette';
import { PressScale } from '@/components/ui/press-scale';
import { transitions } from '@/constants/motion';
import { colors, fonts, radius } from '@/constants/tokens';
import { useLayoutDimensions } from '@/hooks/use-layout-dimensions';
import { VERDICTS, type Verdict } from '@/lib/verdict';

/** The four verdicts as one row of tiles, each in its own colour. */
export function VerdictPicker({
  value,
  onSelect,
  labelFor,
}: {
  value?: Verdict | null;
  onSelect: (verdict: Verdict) => void;
  labelFor: (label: string) => string;
}) {
  const { width, fontScale } = useLayoutDimensions();
  const reducedMotion = useReducedMotion();
  const twoRows = width < 350 || fontScale > 1.2;

  return (
    <View style={styles.row}>
      {VERDICTS.map((item) => {
        const active = value === item.id;
        const tone = VERDICT_COLORS[item.id];
        return (
          <PressScale
            key={item.id}
            accessibilityRole="button"
            accessibilityLabel={labelFor(item.label)}
            accessibilityState={value === undefined ? undefined : { selected: active }}
            haptic="selection"
            onPress={() => onSelect(item.id)}
            containerStyle={[styles.wrap, twoRows && styles.wrapHalf]}
            style={[styles.tile, active && { backgroundColor: tone }]}>
            <Animated.View
              style={!reducedMotion && [transitions.move, active && styles.iconActive]}>
              <Ionicons name={item.icon} size={22} color={active ? colors.ink : tone} />
            </Animated.View>
            <Animated.Text
              style={[styles.label, transitions.label, active && styles.labelActive]}
              numberOfLines={1}>
              {item.label}
            </Animated.Text>
          </PressScale>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  wrap: { flexGrow: 1, flexBasis: '20%', minWidth: 0 },
  wrapHalf: { flexBasis: '40%' },
  tile: {
    minHeight: 76,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: 4,
    paddingVertical: 10,
    borderRadius: radius.lg,
    backgroundColor: 'rgba(250,243,233,0.07)',
  },
  label: { color: colors.text, fontFamily: fonts.semibold, fontSize: 12, lineHeight: 16 },
  labelActive: { color: colors.ink },
  iconActive: { transform: [{ scale: 1.14 }] },
});
