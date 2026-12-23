import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { memo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { PressScale } from '@/components/ui/press-scale';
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
  onPress?: () => void;
}) {
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const posterSize = width <= 110 ? 'w185' : width <= 170 ? 'w342' : 'w500';
  const uri = posterUrl(entry.posterPath, posterSize);
  const year = entry.releaseDate ? releaseYear(entry.releaseDate) : null;

  function open() {
    const hero = posterUrl(entry.posterPath, 'w500');
    if (hero) void Image.prefetch(hero, 'memory-disk').catch(() => undefined);
    if (onPress) onPress();
    else router.push(entry.mediaType === 'tv' ? `/tv/${entry.movieId}` : `/movie/${entry.movieId}`);
  }

  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={[
        entry.title,
        year,
        entry.mediaType === 'tv' ? 'series' : 'film',
        entry.status === 'watched' ? 'watched' : 'on your watchlist',
        entry.favorite ? 'favourite' : null,
        entry.rating ? `rated ${entry.rating} out of 10` : null,
      ].filter(Boolean).join(', ')}
      haptic="selection"
      onPress={open}
      style={{ width }}>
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
        {entry.favorite ? (
          <View style={styles.heart}>
            <Ionicons name="heart" size={12} color={colors.text} />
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
        {year ? ` · ${year}` : ''}
      </Text>
    </PressScale>
  );
}

export const LibraryCard = memo(LibraryCardComponent);

const styles = StyleSheet.create({
  posterWrap: {
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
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
    backgroundColor: colors.inkGlass,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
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
    borderRadius: radius.pill,
    backgroundColor: colors.overlay,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  userRatingText: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 10,
    fontVariant: ['tabular-nums'],
  },
  cardTitle: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 13,
    lineHeight: 17,
    marginTop: 8,
  },
  cardSub: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 11,
    marginTop: 2,
  },
});
