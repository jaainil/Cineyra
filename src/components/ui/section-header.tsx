import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';

import { PressScale } from '@/components/ui/press-scale';
import { colors, fonts, spacing } from '@/constants/tokens';

type SectionHeaderProps = {
  title: string;
  caption?: string;
  actionLabel?: string;
  onAction?: () => void;
};

export function SectionHeader({ title, caption, actionLabel, onAction }: SectionHeaderProps) {
  return (
    <View style={styles.wrap}>
      <View style={styles.textWrap}>
        <Text accessibilityRole="header" style={styles.title}>{title}</Text>
        {caption ? <Text style={styles.caption}>{caption}</Text> : null}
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
  caption: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 12,
    lineHeight: 18,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 29,
    lineHeight: 32,
    letterSpacing: -0.2,
  },
  actionWrap: {
    maxWidth: '42%',
  },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 44,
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
