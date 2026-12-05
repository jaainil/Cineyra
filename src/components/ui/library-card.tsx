import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { memo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, fonts, posterUrl, radius } from '@/constants/tokens';
import { releaseYear } from '@/lib/format';
import type { LibraryEntry } from '@/types/movie';

function LibraryCardComponent({
  entry,
  width,
  onPress,
}: {
  entry: LibraryEntry;
  width: number;
  onPress: () => void;
}) {
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const posterSize = width <= 110 ? 'w185' : width <= 170 ? 'w342' : 'w500';
  const uri = posterUrl(entry.posterPath, posterSize);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[
        entry.title,
        releaseYear(entry.releaseDate),
        entry.mediaType === 'tv' ? 'series' : 'film',
        entry.status === 'watched' ? 'watched' : 'on your watchlist',
        entry.favorite ? 'favourite' : null,
        entry.rating ? `rated ${entry.rating} out of 10` : null,
      ].filter(Boolean).join(', ')}
      onPress={onPress}
      style={({ pressed }) => [{ width }, pressed && styles.pressed]}>
      <View style={[styles.posterWrap, { height: width * 1.5 }]}>
        {uri && failedUri !== uri ? (
          <Image
            source={{ uri }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            cachePolicy="memory-disk"
            recyclingKey={`${entry.mediaType}:${entry.movieId}`}
            transition={200}
            onError={() => setFailedUri(uri)}
          />
        ) : (
          <View style={[StyleSheet.absoluteFill, styles.placeholder]}>
            <Ionicons name={entry.mediaType === 'tv' ? 'tv-outline' : 'film-outline'} size={22} color={colors.textFaint} />
          </View>
        )}
        <LinearGradient
          colors={['transparent', 'rgba(8,8,11,0.7)']}
          style={styles.posterGradient}
        />
        {entry.favorite ? (
          <View style={styles.heart}>
            <Ionicons name="heart" size={11} color={colors.ink} />
          </View>
        ) : null}
        {entry.rating ? (
          <View style={styles.userRating}>
            <Ionicons name="star" size={10} color={colors.gold} />
            <Text style={styles.userRatingText}>{entry.rating}/10</Text>
          </View>
        ) : entry.status === 'watched' ? (
          <View style={styles.userRating}>
            <Ionicons name="checkmark" size={11} color={colors.gold} />
            <Text style={styles.userRatingText}>Watched</Text>
          </View>
        ) : null}
      </View>
      <Text style={styles.cardTitle} numberOfLines={2}>
        {entry.title}
      </Text>
      <Text style={styles.cardSub}>
        {entry.mediaType === 'tv' ? 'Series' : 'Film'}
        {releaseYear(entry.releaseDate) ? ` · ${releaseYear(entry.releaseDate)}` : ''}
      </Text>
    </Pressable>
  );
}

export const LibraryCard = memo(LibraryCardComponent);

const styles = StyleSheet.create({
  pressed: { opacity: 0.75 },
  posterWrap: {
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  posterGradient: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '50%',
  },
  placeholder: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panelRaised,
  },
  heart: {
    position: 'absolute',
    top: 7,
    right: 7,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.crimson,
    alignItems: 'center',
    justifyContent: 'center',
  },
  userRating: {
    position: 'absolute',
    left: 7,
    bottom: 7,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 999,
    backgroundColor: 'rgba(8,8,11,0.75)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  userRatingText: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 9,
  },
  cardTitle: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 12,
    lineHeight: 15,
    marginTop: 8,
  },
  cardSub: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 10,
    marginTop: 1,
  },
});
