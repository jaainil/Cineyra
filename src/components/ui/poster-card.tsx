import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { memo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, fonts, backdropUrl, posterUrl, radius, spacing, typeSize } from '@/constants/tokens';
import { compactNumber, releaseYear } from '@/lib/format';
import { COUNTDOWN_GRADIENTS, countdownTone, getReleaseStatus } from '@/lib/release';
import type { LibraryEntry, MediaKind, MovieSummary } from '@/types/movie';

type PosterCardProps = {
  movie: MovieSummary;
  width?: number;
  rank?: number;
  entry?: LibraryEntry;
  onPress?: () => void;
  showMeta?: boolean;
  communityCount?: number;
  typeLabel?: string;
  reason?: string;
  /** Overrides the release/countdown badge, e.g. "S5 E8". */
  badgeLabel?: string;
  /** Overrides the default votes/year line, e.g. "New season · 3 Dec". */
  subtitle?: string;
  onFeedback?: () => void;
  /**
   * Media kind for image recycling identity. MovieSummary.mediaType is always
   * 'movie' by type, but rails/grids mix or override kinds (TV rails, Discover
   * mixed results); without this, movie 500 and series 500 share a recycling
   * key and can show each other's poster.
   */
  mediaType?: MediaKind;
};

function PosterCardComponent({
  movie,
  width = 136,
  rank,
  entry,
  onPress,
  showMeta = true,
  communityCount,
  typeLabel,
  reason,
  badgeLabel,
  subtitle,
  onFeedback,
  mediaType,
}: PosterCardProps) {
  const kind = mediaType ?? movie.mediaType;
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const posterSize = width <= 110 ? 'w185' : width <= 170 ? 'w342' : 'w500';
  const uri = posterUrl(movie.posterPath, posterSize);
  const backdrop = movie.backdropPath ? backdropUrl(movie.backdropPath, 'w1280') : null;
  const release = getReleaseStatus(movie.releaseDate);
  const tone = countdownTone(release);
  const statusLabel = badgeLabel || (
    release.kind === 'new' ? 'NEW' : release.kind === 'upcoming' ? `IN ${release.days}D` : ''
  );

  function open() {
    void Haptics.selectionAsync();
    // Warm the detail screen's artwork while the route pushes, so the cover is
    // already in the cache instead of reloading on the next screen.
    const urls = [uri, backdrop].filter((url): url is string => !!url);
    if (urls.length) void Image.prefetch(urls, 'memory-disk').catch(() => {});
    onPress?.();
  }

  const card = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[
        movie.title,
        releaseYear(movie.releaseDate),
        typeLabel,
        rank ? `ranked number ${rank}` : null,
        entry?.status === 'watched' ? 'watched' : entry?.status === 'watchlist' ? 'on your watchlist' : null,
        entry?.favorite ? 'favourite' : null,
        entry?.rating ? `rated ${entry.rating} out of 10` : null,
        communityCount ? `${communityCount} community reviews` : null,
        statusLabel || null,
        reason,
        subtitle,
      ].filter(Boolean).join(', ')}
      onPress={open}
      style={({ pressed }) => [{ width }, pressed && styles.pressed]}>
      <View style={[styles.posterWrap, { height: width * 1.5 }]}>
        {uri && failedUri !== uri ? (
          <Image
            source={{ uri }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            cachePolicy="memory-disk"
            recyclingKey={`${kind}:${movie.id}`}
            transition={200}
            onError={() => setFailedUri(uri)}
          />
        ) : (
          <View style={[StyleSheet.absoluteFill, styles.placeholder]}>
            <Text style={styles.placeholderLetter}>{movie.title.slice(0, 1)}</Text>
          </View>
        )}

        <LinearGradient
          colors={['transparent', 'rgba(8,8,11,0.55)']}
          style={styles.bottomGradient}
        />

        {rank ? (
          <View style={styles.rank}>
            <Text style={styles.rankText}>{rank}</Text>
          </View>
        ) : null}

        {!onFeedback && statusLabel ? (
          <LinearGradient
            colors={COUNTDOWN_GRADIENTS[tone]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.statusBadge}>
            <Text style={[styles.statusText, tone === 'brand' && styles.statusTextOnGold]}>
              {statusLabel}
            </Text>
          </LinearGradient>
        ) : null}

        {entry ? (
          <View style={styles.savedBadge}>
            <Ionicons
              name={entry.favorite ? 'heart' : entry.status === 'watched' ? 'checkmark' : 'bookmark'}
              size={12}
              color={colors.ink}
            />
          </View>
        ) : null}

        {movie.voteAverage > 0 ? (
          <View style={styles.rating}>
            <Ionicons name="star" size={10} color={colors.gold} />
            <Text style={styles.ratingText}>{movie.voteAverage.toFixed(1)}</Text>
          </View>
        ) : null}
      </View>

      {showMeta ? (
        <View style={styles.meta}>
          <Text style={styles.title} numberOfLines={2}>
            {movie.title}
          </Text>
          {reason ? (
            <Text style={styles.reason} numberOfLines={2}>{reason}</Text>
          ) : subtitle ? (
            <Text style={styles.reason} numberOfLines={2}>{subtitle}</Text>
          ) : (
            <Text style={styles.sub} numberOfLines={1}>
              {typeLabel ? `${typeLabel} · ` : ''}
              {releaseYear(movie.releaseDate)}
              {communityCount
                ? ` · ${compactNumber(communityCount)} active`
                : movie.voteCount > 0 ? ` · ${compactNumber(movie.voteCount)} votes` : ''}
            </Text>
          )}
        </View>
      ) : null}
    </Pressable>
  );

  if (!onFeedback) return card;

  return (
    <View style={{ width }}>
      {card}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Tune recommendations for ${movie.title}`}
        onPress={() => {
          void Haptics.selectionAsync();
          onFeedback();
        }}
        style={styles.feedbackButton}>
        <View style={styles.feedbackIcon}>
          <Ionicons name="ellipsis-horizontal" size={13} color={colors.text} />
        </View>
      </Pressable>
    </View>
  );
}

/** Memoized: rails/grids keep cards mounted while parents re-render. */
export const PosterCard = memo(PosterCardComponent);

const styles = StyleSheet.create({
  pressed: {
    opacity: 0.82,
    transform: [{ scale: 0.985 }],
  },
  posterWrap: {
    width: '100%',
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
  placeholderLetter: {
    color: colors.textFaint,
    fontFamily: fonts.display,
    fontSize: 58,
  },
  bottomGradient: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '45%',
  },
  rank: {
    position: 'absolute',
    top: 8,
    left: 8,
    minWidth: 26,
    height: 26,
    paddingHorizontal: 6,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(8,8,11,0.7)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(233,182,76,0.55)',
  },
  rankText: {
    color: colors.gold,
    fontFamily: fonts.bold,
    fontSize: 12,
  },
  savedBadge: {
    position: 'absolute',
    bottom: 8,
    right: 8,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.gold,
  },
  statusBadge: {
    position: 'absolute',
    top: 8,
    right: 8,
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 6,
    overflow: 'hidden',
  },
  statusText: {
    color: '#FFFFFF',
    fontFamily: fonts.bold,
    fontSize: 8,
    letterSpacing: 0.6,
  },
  statusTextOnGold: {
    color: colors.ink,
  },
  rating: {
    position: 'absolute',
    left: 8,
    bottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(8,8,11,0.74)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  ratingText: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 10,
  },
  meta: {
    marginTop: spacing.sm,
    gap: spacing.xs,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: typeSize.secondary,
    lineHeight: 19,
  },
  sub: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: typeSize.caption,
  },
  reason: {
    color: colors.gold,
    fontFamily: fonts.medium,
    fontSize: typeSize.caption,
    lineHeight: 16,
  },
  feedbackButton: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: 48,
    height: 48,
    alignItems: 'flex-end',
    padding: 8,
  },
  feedbackIcon: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(8,8,11,0.66)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.18)',
  },
});
