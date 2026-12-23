import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import Animated from 'react-native-reanimated';

import { PressScale } from '@/components/ui/press-scale';
import { transitions } from '@/constants/motion';
import { colors, fonts, radius } from '@/constants/tokens';

type ChipProps = {
  label: string;
  icon?: keyof typeof Ionicons.glyphMap;
  active?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  style?: ViewStyle;
  /** Fire a selection haptic when the chip commits. */
  haptic?: boolean;
};

export function Chip({ label, icon, active, disabled, onPress, style, haptic }: ChipProps) {
  const content = (
    <>
      {icon ? (
        <Ionicons
          name={icon}
          size={13}
          color={active ? colors.ink : colors.textSecondary}
        />
      ) : null}
      <Animated.Text style={[styles.label, transitions.label, active && styles.labelActive]}>{label}</Animated.Text>
    </>
  );
  const surface = [styles.chip, active && styles.chipActive, disabled && styles.disabled, style];

  return onPress ? (
    <PressScale
      accessibilityRole="button"
      accessibilityState={{ selected: !!active, disabled }}
      disabled={disabled}
      haptic={haptic === false ? 'none' : 'selection'}
      onPress={onPress}
      style={[surface, styles.control]}>
      {content}
    </PressScale>
  ) : <View style={surface}>{content}</View>;
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    gap: 5,
    paddingHorizontal: 14,
    minHeight: 34,
    paddingVertical: 6,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panel,
  },
  control: { minHeight: 44 },
  chipActive: { backgroundColor: colors.text },
  label: {
    color: colors.textSecondary,
    // One weight in both states, so selecting a chip never nudges its neighbours.
    fontFamily: fonts.semibold,
    fontSize: 13,
  },
  labelActive: { color: colors.ink },
  disabled: {
    opacity: 0.45,
  },
});
