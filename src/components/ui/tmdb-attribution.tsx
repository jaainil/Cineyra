import { Linking, StyleSheet, Text } from 'react-native';

import { PressScale } from '@/components/ui/press-scale';
import { colors, fonts, radius, spacing } from '@/constants/tokens';

/**
 * TMDB requires an attribution notice anywhere their data is shown. Add the
 * official TMDB logo asset alongside this text before store submission.
 */
export function TmdbAttribution({ compact = false }: { compact?: boolean }) {
  return (
    <PressScale
      accessibilityRole="link"
      accessibilityHint="Opens The Movie Database website"
      scaleTo={0.99}
      onPress={() => {
        void Linking.openURL('https://www.themoviedb.org/').catch(() => undefined);
      }}
      style={[styles.wrap, !compact && styles.panel]}>
      {!compact ? <Text style={styles.label}>The Movie Database</Text> : null}
      <Text style={[styles.text, compact && styles.compact]}>
        This product uses the TMDB API but is not endorsed or certified by TMDB. Metadata and
        images are provided by The Movie Database.
      </Text>
    </PressScale>
  );
}

const styles = StyleSheet.create({
  wrap: {
    minHeight: 44,
    justifyContent: 'center',
    paddingVertical: spacing.sm,
  },
  panel: {
    padding: spacing.md,
    gap: spacing.xs,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.panel,
  },
  label: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 13,
    textDecorationLine: 'underline',
  },
  text: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 20,
  },
  compact: { color: colors.textFaint, fontSize: 11, lineHeight: 16 },
});
