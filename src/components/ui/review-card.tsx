import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Avatar } from '@/components/ui/avatar';
import { StarRating } from '@/components/ui/rating';
import { colors, fonts, posterUrl, radius } from '@/constants/tokens';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { releaseYear, timeAgo } from '@/lib/format';
import { verdictMeta } from '@/lib/verdict';
import type { Review } from '@/types/movie';

type ReviewCardProps = {
  review: Review;
  compact?: boolean;
  onLikeChange?: (reviewId: number, liked: boolean, likeCount: number) => void;
  onHidden?: (reviewId: number) => void;
};

export function ReviewCard({ review, compact, onLikeChange, onHidden }: ReviewCardProps) {
  const { user } = useAuth();
  const [liked, setLiked] = useState(review.likedByMe);
  const [likeCount, setLikeCount] = useState(review.likeCount);
  const [busy, setBusy] = useState(false);
  const [menuBusy, setMenuBusy] = useState(false);

  async function report() {
    try {
      await api('/api/reports', {
        method: 'POST',
        body: { reviewId: review.id, targetUserId: review.author.id, reason: 'other' },
      });
      Alert.alert('Thanks for the report', 'Our moderators will take a look.');
    } catch (error) {
      Alert.alert('Could not send report', error instanceof Error ? error.message : 'Try again.');
    }
  }

  async function block() {
    try {
      await api('/api/blocks', {
        method: 'POST',
        body: { userId: review.author.id },
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onHidden?.(review.id);
      Alert.alert('Blocked', `You will no longer see content from @${review.author.username}.`);
    } catch (error) {
      Alert.alert('Could not block', error instanceof Error ? error.message : 'Try again.');
    }
  }

  async function remove() {
    try {
      await api(`/api/reviews/${review.id}`, { method: 'DELETE' });
      onHidden?.(review.id);
    } catch (error) {
      Alert.alert('Could not delete', error instanceof Error ? error.message : 'Try again.');
    }
  }

  function openMenu() {
    if (!user) {
      router.push('/sign-in');
      return;
    }
    if (menuBusy) return;
    setMenuBusy(true);
    const done = () => setMenuBusy(false);

    if (review.isMine) {
      Alert.alert('Your review', 'Delete this review permanently?', [
        { text: 'Cancel', style: 'cancel', onPress: done },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            done();
            void remove();
          },
        },
      ]);
      return;
    }

    Alert.alert('Review options', undefined, [
      {
        text: 'Report review',
        onPress: () => {
          done();
          void report();
        },
      },
      {
        text: `Block @${review.author.username}`,
        style: 'destructive',
        onPress: () => {
          done();
          void block();
        },
      },
      { text: 'Cancel', style: 'cancel', onPress: done },
    ]);
  }

  async function toggleLike() {
    if (!user) {
      router.push('/sign-in');
      return;
    }
    if (busy) return;
    setBusy(true);

    const nextLiked = !liked;
    setLiked(nextLiked);
    setLikeCount((count) => Math.max(0, count + (nextLiked ? 1 : -1)));
    void Haptics.selectionAsync();

    try {
      const result = await api<{ liked: boolean; likeCount: number }>('/api/reviews/like', {
        method: 'POST',
        body: { reviewId: review.id },
      });
      setLiked(result.liked);
      setLikeCount(result.likeCount);
      onLikeChange?.(review.id, result.liked, result.likeCount);
    } catch {
      setLiked(!nextLiked);
      setLikeCount((count) => Math.max(0, count + (nextLiked ? -1 : 1)));
    } finally {
      setBusy(false);
    }
  }

  const poster = posterUrl(review.posterPath, 'w185');
  const openTitle = () => {
    const hero = posterUrl(review.posterPath, 'w500');
    if (hero) void Image.prefetch(hero, 'memory-disk');
    if (review.mediaType === 'tv') router.push(`/tv/${review.movieId}`);
    else router.push(`/movie/${review.movieId}`);
  };

  return (
    <View style={[styles.card, compact && styles.cardCompact]}>
      <View style={styles.header}>
        <Pressable
          style={styles.author}
          onPress={() => router.push(`/user/${review.author.username}`)}>
          <Avatar
            name={review.author.displayName}
            uri={review.author.avatarUrl}
            seed={review.author.id}
            size={30}
          />
          <View style={styles.authorText}>
            <Text style={styles.name} numberOfLines={1}>
              {review.author.displayName}
            </Text>
            <Text style={styles.handle} numberOfLines={1}>
              @{review.author.username} · {timeAgo(review.createdAt)}
            </Text>
          </View>
        </Pressable>
        <View style={styles.headerRight}>
          <StarRating value={review.rating} size={11} showValue />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Review options"
            hitSlop={8}
            onPress={openMenu}
            style={({ pressed }) => [styles.menuButton, pressed && styles.pressed]}>
            <Ionicons name="ellipsis-horizontal" size={15} color={colors.textFaint} />
          </Pressable>
        </View>
      </View>

      <Pressable
        style={styles.body}
        onPress={openTitle}>
        {poster ? (
          <Image
            source={{ uri: poster }}
            style={styles.poster}
            contentFit="cover"
            cachePolicy="memory-disk"
            recyclingKey={`review:${review.id}`}
            transition={200}
          />
        ) : (
          <View style={[styles.poster, styles.posterFallback]}>
            <Ionicons name="film-outline" size={18} color={colors.textFaint} />
          </View>
        )}
        <View style={styles.bodyText}>
          <Text style={styles.movieTitle} numberOfLines={1}>
            {review.title}
          </Text>
          <Text style={styles.movieMeta}>{releaseYear(review.releaseDate)}</Text>
          <Text style={styles.reviewBody} numberOfLines={compact ? 3 : 6}>
            {review.body}
          </Text>
        </View>
      </Pressable>

      {review.verdict ? (
        <View style={styles.verdict}>
          <Ionicons name={verdictMeta(review.verdict).icon} size={11} color={colors.gold} />
          <Text style={styles.verdictText}>{verdictMeta(review.verdict).label}</Text>
        </View>
      ) : null}

      {review.vibes?.length || Object.keys(review.genreRatings).length ? (
        <View style={styles.genreRatings}>
          {review.vibes?.map((vibe) => (
            <View key={vibe} style={styles.genreRating}><Text style={styles.genreRatingText}>{vibe}</Text></View>
          ))}
          {Object.entries(review.genreRatings)
            .slice(0, 4)
            .map(([genre, score]) => (
              <View key={genre} style={styles.genreRating}>
                <Text style={styles.genreRatingText}>
                  {genre} <Text style={styles.genreRatingScore}>{score}</Text>
                </Text>
              </View>
            ))}
        </View>
      ) : null}

      {review.tagged?.length ? (
        <Text style={styles.tagged} numberOfLines={1}>
          With {review.tagged.map((person) => `@${person.username}`).join(', ')}
        </Text>
      ) : null}

      <View style={styles.footer}>
        <Pressable
          onPress={() => void toggleLike()}
          style={({ pressed }) => [styles.likeButton, pressed && styles.pressed]}>
          <Ionicons
            name={liked ? 'heart' : 'heart-outline'}
            size={16}
            color={liked ? colors.crimson : colors.textFaint}
          />
          <Text style={[styles.likeCount, liked && styles.likeCountActive]}>
            {likeCount > 0 ? likeCount : 'Like'}
          </Text>
        </Pressable>
        <Pressable
          onPress={openTitle}
          style={({ pressed }) => [styles.filmButton, pressed && styles.pressed]}>
          <Ionicons name="film-outline" size={13} color={colors.textFaint} />
          <Text style={styles.filmButtonText}>{review.mediaType === 'tv' ? 'View series' : 'View film'}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.panel,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: 14,
    gap: 12,
  },
  cardCompact: {
    backgroundColor: 'rgba(18,18,23,0.86)',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  author: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    flex: 1,
  },
  authorText: {
    flex: 1,
    gap: 1,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  menuButton: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  name: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 12.5,
  },
  handle: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 10.5,
  },
  body: {
    flexDirection: 'row',
    gap: 12,
  },
  poster: {
    width: 58,
    height: 87,
    borderRadius: 9,
    backgroundColor: colors.panelRaised,
  },
  posterFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  bodyText: {
    flex: 1,
    gap: 2,
  },
  movieTitle: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 13,
  },
  movieMeta: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 10.5,
    marginBottom: 3,
  },
  reviewBody: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 12.5,
    lineHeight: 19,
  },
  verdict: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(233,182,76,0.08)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(233,182,76,0.28)',
  },
  verdictText: {
    color: colors.gold,
    fontFamily: fonts.bold,
    fontSize: 9.5,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  tagged: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 10.5,
    marginTop: -4,
  },
  genreRatings: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: -2,
  },
  genreRating: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: 'rgba(233,182,76,0.07)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(233,182,76,0.22)',
  },
  genreRatingText: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 9.5,
  },
  genreRatingScore: {
    color: colors.gold,
    fontFamily: fonts.bold,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 2,
  },
  likeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 4,
    paddingRight: 8,
  },
  likeCount: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 11,
  },
  likeCountActive: {
    color: colors.crimson,
  },
  filmButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 4,
  },
  filmButtonText: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 10.5,
  },
  pressed: {
    opacity: 0.6,
  },
});
