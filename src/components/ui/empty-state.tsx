import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';

import { PressScale } from '@/components/ui/press-scale';
import { colors, fonts, radius, spacing } from '@/constants/tokens';

type EmptyStateProps = {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  body: string;
  actionLabel?: string;
  onAction?: () => void;
  compact?: boolean;
};

export function EmptyState({
  icon,
  title,
  body,
  actionLabel,
  onAction,
  compact,
}: EmptyStateProps) {
  return (
    <View style={[styles.wrap, compact && styles.wrapCompact]}>
      <View style={styles.iconWrap}>
        <Ionicons name={icon} size={20} color={colors.gold} />
      </View>
      <Text accessibilityRole="header" style={styles.title}>{title}</Text>
      <Text style={styles.body}>{body}</Text>
      {actionLabel && onAction ? (
        <PressScale
          accessibilityRole="button"
          accessibilityLabel={actionLabel}
          haptic="selection"
          hitSlop={4}
          onPress={onAction}
          style={styles.action}>
          <Text style={styles.actionText}>{actionLabel}</Text>
        </PressScale>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'flex-start',
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.xxxl,
    gap: spacing.sm,
  },
  wrapCompact: {
    paddingVertical: spacing.xl,
  },
  iconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.goldTint,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.goldBorder,
    marginBottom: spacing.xs,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 20,
    lineHeight: 24,
  },
  body: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 13.5,
    lineHeight: 21,
    maxWidth: 340,
  },
  action: {
    marginTop: spacing.sm,
    paddingHorizontal: 18,
    minHeight: 44,
    paddingVertical: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.panelRaised,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionText: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 12.5,
    textAlign: 'center',
  },
});
