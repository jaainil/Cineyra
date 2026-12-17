import { Linking, StyleSheet, Text } from 'react-native';

import { PressScale } from '@/components/ui/press-scale';
import { colors, fonts } from '@/constants/tokens';

/**
 * TMDB requires an attribution notice anywhere their data is shown. Add the
 * official TMDB logo asset alongside this text before store submission.
 */
export function TmdbAttribution({ compact = false }: { compact?: boolean }) {
  return (
    <PressScale
      accessibilityRole="link"
      accessibilityLabel="Open The Movie Database website"
      scaleTo={0.99}
      onPress={() => {
        void Linking.openURL('https://www.themoviedb.org/').catch(() => undefined);
      }}
      style={styles.wrap}>
      <Text style={[styles.text, compact && styles.compact]}>
        This product uses the TMDB API but is not endorsed or certified by TMDB. Metadata and
        images are provided by The Movie Database.
      </Text>
    </PressScale>
  );
}

const styles = StyleSheet.create({
  wrap: {
    paddingVertical: 10,
  },
  text: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 10.5,
    lineHeight: 15,
  },
  compact: { fontSize: 9.5, lineHeight: 13 },
});
