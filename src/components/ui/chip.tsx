import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';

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
  const content = (
    <>
      {icon ? (
        <Ionicons
          name={icon}
          size={13}
          color={active ? colors.gold : colors.textSecondary}
        />
      ) : null}
      <Text style={[styles.label, active && styles.labelActive]}>{label}</Text>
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
    paddingHorizontal: 12,
    minHeight: 34,
    paddingVertical: 6,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.border,
  },
  control: { minHeight: 44 },
  chipActive: {
    backgroundColor: colors.goldTint,
    borderColor: colors.goldBorderStrong,
  },
  label: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 12,
  },
  labelActive: {
    color: colors.gold,
    fontFamily: fonts.bold,
  },
  disabled: {
    opacity: 0.45,
  },
});
