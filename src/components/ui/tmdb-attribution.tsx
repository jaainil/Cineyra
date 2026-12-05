import { Linking, Pressable, StyleSheet, Text } from 'react-native';

import { colors, fonts } from '@/constants/tokens';

/**
 * TMDB requires an attribution notice anywhere their data is shown. Add the
 * official TMDB logo asset alongside this text before store submission.
 */
export function TmdbAttribution({ compact = false }: { compact?: boolean }) {
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel="Open The Movie Database website"
      onPress={() => void Linking.openURL('https://www.themoviedb.org/')}
      style={({ pressed }) => [styles.wrap, pressed && styles.pressed]}>
      <Text style={[styles.text, compact && styles.compact]}>
        This product uses the TMDB API but is not endorsed or certified by TMDB. Metadata and
        images are provided by The Movie Database.
      </Text>
    </Pressable>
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
  pressed: { opacity: 0.7 },
});
