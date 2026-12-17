import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, type ViewStyle } from 'react-native';

import { PressScale } from '@/components/ui/press-scale';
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
  return (
    <PressScale
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityState={{ selected: active, disabled }}
      disabled={disabled || !onPress}
      hitSlop={6}
      haptic={haptic === false ? 'none' : 'selection'}
      onPress={onPress}
      style={[styles.chip, active && styles.chipActive, disabled && styles.disabled, style]}>
      {icon ? (
        <Ionicons
          name={icon}
          size={13}
          color={active ? colors.ink : colors.textSecondary}
        />
      ) : null}
      <Text style={[styles.label, active && styles.labelActive]}>{label}</Text>
    </PressScale>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    gap: 5,
    paddingHorizontal: 12,
    minHeight: 34,
    paddingVertical: 6,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  chipActive: {
    backgroundColor: colors.gold,
    borderColor: colors.gold,
  },
  label: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 12,
  },
  labelActive: {
    color: colors.ink,
    fontFamily: fonts.semibold,
  },
  disabled: {
    opacity: 0.45,
  },
});
