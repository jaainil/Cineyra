import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { memo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import { PressScale } from '@/components/ui/press-scale';
import { colors, fonts, backdropUrl, posterUrl, radius } from '@/constants/tokens';
import { compactNumber, formatScore, releaseYear } from '@/lib/format';
import { COUNTDOWN_COLORS, countdownTone, getReleaseStatus } from '@/lib/release';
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
  onFeedback?: (movie: MovieSummary) => void;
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
  const reducedMotion = useReducedMotion();
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const posterSize = width <= 110 ? 'w185' : width <= 170 ? 'w342' : 'w500';
  const uri = posterUrl(movie.posterPath, posterSize);
  const release = getReleaseStatus(movie.releaseDate);
  const tone = countdownTone(release);
  const statusLabel = badgeLabel || (
    release.kind === 'new' ? 'New' : release.kind === 'upcoming' ? `${release.days}d` : ''
  );
  const year = movie.releaseDate ? releaseYear(movie.releaseDate) : null;
  const metaBase = [
    typeLabel,
    year,
    communityCount ? `${compactNumber(communityCount)} active` : null,
  ].filter(Boolean).join(' · ');
  const showScore = !communityCount && movie.voteAverage > 0;

  function open() {
    // Warm the detail screen's artwork while the route pushes, so the cover is
    // already in the cache instead of reloading on the next screen.
    if (onPress) {
      onPress();
      return;
    }
    const urls = [
      posterUrl(movie.posterPath, 'w500'),
      movie.backdropPath ? backdropUrl(movie.backdropPath, 'w1280') : posterUrl(movie.posterPath, 'w780'),
    ].filter((url): url is string => !!url);
    if (urls.length) void Image.prefetch(urls, 'memory-disk').catch(() => {});
    router.push(`/${kind}/${movie.id}`);
  }

  const card = (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={[
        movie.title,
        year,
        typeLabel,
        rank ? `ranked number ${rank}` : null,
        entry?.status === 'watched' ? 'watched' : entry?.status === 'watchlist' ? 'on your watchlist' : null,
        entry?.favorite ? 'favourite' : null,
        entry?.rating ? `rated ${entry.rating} out of 10` : null,
        communityCount ? `${communityCount} community reviews` : null,
        movie.voteAverage > 0 ? `TMDB score ${formatScore(movie.voteAverage)}` : null,
        statusLabel || null,
        reason,
        subtitle,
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
            recyclingKey={`${kind}:${movie.id}:${uri}`}
            transition={reducedMotion ? 0 : 200}
            onError={() => setFailedUri(uri)}
          />
        ) : (
          <View style={[StyleSheet.absoluteFill, styles.placeholder]}>
            <View style={styles.placeholderFrame} />
            <Text style={styles.placeholderLetter}>
              {String.fromCodePoint(movie.title.trim().codePointAt(0) ?? 0x2014).toUpperCase()}
            </Text>
          </View>
        )}

        {rank ? (
          <View style={[styles.rank, rank <= 3 && styles.rankTop]}>
            <Text style={[styles.rankText, rank <= 3 && styles.rankTextTop]}>{rank}</Text>
          </View>
        ) : null}

        {!onFeedback && statusLabel ? (
          <View style={[styles.statusBadge, { backgroundColor: COUNTDOWN_COLORS[tone] }]}>
            <Text style={[styles.statusText, tone === 'brand' && styles.statusTextOnGold]}>
              {statusLabel}
            </Text>
          </View>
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
          ) : metaBase || showScore ? (
            <View style={styles.subRow}>
              {metaBase ? <Text style={styles.sub} numberOfLines={1}>{metaBase}</Text> : null}
              {showScore ? (
                <>
                  {metaBase ? <View style={styles.subDot} /> : null}
                  <Ionicons name="star" size={10} color={colors.gold} />
                  <Text style={styles.subScore}>{formatScore(movie.voteAverage)}</Text>
                </>
              ) : null}
            </View>
          ) : null}
        </View>
      ) : null}
    </PressScale>
  );

  if (!onFeedback) return card;

  return (
    <View style={{ width }}>
      {card}
      <PressScale
        accessibilityRole="button"
        accessibilityLabel={`Tune recommendations for ${movie.title}`}
        haptic="selection"
        onPress={() => onFeedback(movie)}
        containerStyle={styles.feedbackButton}>
        <View style={styles.feedbackIcon}>
          <Ionicons name="ellipsis-horizontal" size={13} color={colors.text} />
        </View>
      </PressScale>
    </View>
  );
}

/** Memoized: rails/grids keep cards mounted while parents re-render. */
export const PosterCard = memo(PosterCardComponent);

const styles = StyleSheet.create({
  posterWrap: {
    width: '100%',
    borderRadius: radius.lg,
    overflow: 'hidden',
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.border,
  },
  placeholder: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panelRaised,
  },
  placeholderFrame: {
    position: 'absolute',
    top: '14%',
    bottom: '14%',
    left: '14%',
    right: '14%',
    borderWidth: 1,
    borderColor: colors.goldBorder,
    borderRadius: radius.sm,
  },
  placeholderLetter: {
    color: colors.gold,
    fontFamily: fonts.displayItalic,
    fontSize: 48,
  },
  rank: {
    position: 'absolute',
    top: 6,
    left: 6,
    minWidth: 24,
    height: 24,
    paddingHorizontal: 5,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.inkGlass,
    borderWidth: 1,
    borderColor: colors.goldBorderStrong,
  },
  rankTop: {
    backgroundColor: colors.gold,
    borderColor: colors.gold,
  },
  rankText: {
    color: colors.gold,
    fontFamily: fonts.bold,
    fontSize: 11,
  },
  rankTextTop: {
    color: colors.ink,
  },
  savedBadge: {
    position: 'absolute',
    bottom: 6,
    right: 6,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.gold,
  },
  statusBadge: {
    position: 'absolute',
    top: 6,
    right: 6,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: radius.sm,
  },
  statusText: {
    color: colors.white,
    fontFamily: fonts.semibold,
    fontSize: 10,
  },
  statusTextOnGold: {
    color: colors.ink,
  },
  meta: {
    marginTop: 8,
    gap: 2,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 13,
    lineHeight: 18,
  },
  subRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    marginTop: 1,
  },
  sub: {
    flexShrink: 1,
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 11,
  },
  subDot: {
    width: 2.5,
    height: 2.5,
    borderRadius: 2,
    backgroundColor: colors.textFaint,
    marginHorizontal: 1,
  },
  subScore: {
    color: colors.textSecondary,
    fontFamily: fonts.semibold,
    fontSize: 10.5,
  },
  reason: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 11.5,
    lineHeight: 16,
  },
  feedbackButton: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: 44,
    height: 44,
    alignItems: 'flex-end',
    padding: 6,
  },
  feedbackIcon: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.inkGlass,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
});
