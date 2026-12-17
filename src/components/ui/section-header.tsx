import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';

import { PressScale } from '@/components/ui/press-scale';
import { colors, fonts, spacing } from '@/constants/tokens';

type SectionHeaderProps = {
  title: string;
  eyebrow?: string;
  actionLabel?: string;
  onAction?: () => void;
};

export function SectionHeader({ title, eyebrow, actionLabel, onAction }: SectionHeaderProps) {
  return (
    <View style={styles.wrap}>
      <View style={styles.textWrap}>
        {eyebrow ? (
          <View style={styles.eyebrowRow}>
            <View style={styles.eyebrowDot} />
            <Text style={styles.eyebrow} numberOfLines={1}>{eyebrow}</Text>
          </View>
        ) : null}
        <Text accessibilityRole="header" style={styles.title}>{title}</Text>
      </View>
      {actionLabel && onAction ? (
        <PressScale
          accessibilityRole="button"
          haptic="selection"
          hitSlop={6}
          onPress={onAction}
          containerStyle={styles.actionWrap}
          style={styles.action}>
          <Text style={styles.actionText}>{actionLabel}</Text>
          <Ionicons name="chevron-forward" size={13} color={colors.gold} />
        </PressScale>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    gap: 12,
  },
  textWrap: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  eyebrowDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.gold,
  },
  eyebrow: {
    flexShrink: 1,
    color: colors.textSecondary,
    fontFamily: fonts.semibold,
    fontSize: 11,
    letterSpacing: 0.2,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 20,
    lineHeight: 24,
    letterSpacing: -0.1,
  },
  actionWrap: {
    maxWidth: '42%',
  },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    minHeight: 36,
    paddingVertical: spacing.xs,
  },
  actionText: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 12.5,
    flexShrink: 1,
    textAlign: 'right',
  },
});
