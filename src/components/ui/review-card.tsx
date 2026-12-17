import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { memo, useEffect, useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
} from 'react-native-reanimated';

import { Avatar } from '@/components/ui/avatar';
import { PressScale } from '@/components/ui/press-scale';
import { StarRating } from '@/components/ui/rating';
import { VerdictBadge } from '@/components/ui/verdict-badge';
import { colors, fonts, posterUrl, radius } from '@/constants/tokens';
import { api } from '@/lib/api';
import { confirmAction } from '@/lib/confirm';
import { useAuth } from '@/lib/auth-context';
import { releaseYear, timeAgo } from '@/lib/format';
import type { Review } from '@/types/movie';

type ReviewCardProps = {
  review: Review;
  compact?: boolean;
  /** Set false when the surrounding screen already shows the title. */
  showTitle?: boolean;
  /** `reel` is the editorial layout used on The Reel feed. */
  variant?: 'card' | 'reel';
  onLikeChange?: (reviewId: number, liked: boolean, likeCount: number) => void;
  onHidden?: (reviewId: number) => void;
};

export const ReviewCard = memo(function ReviewCard({
  review,
  compact,
  showTitle = true,
  variant = 'card',
  onLikeChange,
  onHidden,
}: ReviewCardProps) {
  const { user } = useAuth();
  const [liked, setLiked] = useState(review.likedByMe);
  const [likeCount, setLikeCount] = useState(review.likeCount);
  const [busy, setBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [message, setMessage] = useState('');
  const [hidden, setHidden] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const reducedMotion = useReducedMotion();
  const heartScale = useSharedValue(1);
  const wasLiked = useRef(liked);

  useEffect(() => {
    if (liked === wasLiked.current) return;
    wasLiked.current = liked;
    if (!liked || reducedMotion) return;
    heartScale.set(
      withSequence(
        withSpring(1.22, { duration: 160, dampingRatio: 1 }),
        withSpring(1, { duration: 200, dampingRatio: 1 })
      )
    );
  }, [heartScale, liked, reducedMotion]);

  const heartStyle = useAnimatedStyle(() => ({
    transform: [{ scale: heartScale.get() }],
  }));

  // Sync when the parent refetches (Feed focus) while this card stays
  // mounted. Render-time adjustment (React docs pattern) instead of an
  // effect, so optimistic local updates between refetches are preserved.
  const [prevReview, setPrevReview] = useState(review);
  if (
    prevReview.id !== review.id ||
    prevReview.likedByMe !== review.likedByMe ||
    prevReview.likeCount !== review.likeCount
  ) {
    setPrevReview(review);
    setLiked(review.likedByMe);
    setLikeCount(review.likeCount);
  }

  async function report() {
    try {
      await api('/api/reports', {
        method: 'POST',
        body: { reviewId: review.id, targetUserId: review.author.id, reason: 'other' },
      });
      setMessage('Thanks for the report. Our moderators will take a look.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not send the report. Try again.');
    }
  }

  async function block() {
    try {
      await api('/api/blocks', {
        method: 'POST',
        body: { userId: review.author.id, blocked: true },
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setHidden(true);
      onHidden?.(review.id);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not block this account. Try again.');
    }
  }

  async function remove() {
    const confirmed = await confirmAction({
      title: 'Delete this review?',
      message: 'This permanently deletes your review. This cannot be undone.',
      confirmLabel: 'Delete review',
      destructive: true,
    });
    if (!confirmed) return;
    try {
      await api(`/api/reviews/${review.id}`, { method: 'DELETE' });
      setHidden(true);
      onHidden?.(review.id);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not delete the review. Try again.');
    }
  }

  function openMenu() {
    if (!user) {
      router.push('/sign-in');
      return;
    }
    setMenuOpen(true);
  }

  function runMenuAction(action: () => Promise<void>) {
    setMenuOpen(false);
    setMessage('');
    void action();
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
        body: { reviewId: review.id, liked: nextLiked },
      });
      setLiked(result.liked);
      setLikeCount(result.likeCount);
      onLikeChange?.(review.id, result.liked, result.likeCount);
    } catch (error) {
      setLiked(!nextLiked);
      setLikeCount((count) => Math.max(0, count + (nextLiked ? -1 : 1)));
      setMessage(error instanceof Error ? error.message : 'Could not update your like.');
    } finally {
      setBusy(false);
    }
  }

  const isReel = variant === 'reel';
  const poster = posterUrl(review.posterPath, 'w185');
  const canExpand = isReel ? review.body.length > 170 : !showTitle && review.body.length > 150;
  const hasTags =
    !!review.verdict ||
    !!review.vibes?.length ||
    Object.keys(review.genreRatings).length > 0;
  const openTitle = () => {
    const hero = posterUrl(review.posterPath, 'w500');
    if (hero) void Image.prefetch(hero, 'memory-disk');
    if (review.mediaType === 'tv') router.push(`/tv/${review.movieId}`);
    else router.push(`/movie/${review.movieId}`);
  };

  if (hidden) return null;
  const menuModal = (
    <Modal
      visible={menuOpen}
      transparent
      statusBarTranslucent
      animationType="fade"
      onRequestClose={() => setMenuOpen(false)}>
      <View style={styles.menuBackdrop}>
        <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={() => setMenuOpen(false)} />
        <View accessibilityViewIsModal style={styles.menuPanel}>
          <Text accessibilityRole="header" style={styles.name}>
            {review.isMine ? 'Delete this review permanently?' : 'Review options'}
          </Text>
          {review.isMine ? (
            <PressScale
              accessibilityRole="button"
              haptic="selection"
              style={styles.menuAction}
              onPress={() => runMenuAction(remove)}>
              <Text style={styles.menuDanger}>Delete review</Text>
            </PressScale>
          ) : (
            <>
              <PressScale
                accessibilityRole="button"
                haptic="selection"
                style={styles.menuAction}
                onPress={() => runMenuAction(report)}>
                <Text style={styles.name}>Report review</Text>
              </PressScale>
              <PressScale
                accessibilityRole="button"
                haptic="selection"
                style={styles.menuAction}
                onPress={() => runMenuAction(block)}>
                <Text style={styles.menuDanger}>Block @{review.author.username}</Text>
              </PressScale>
            </>
          )}
          <PressScale
            accessibilityRole="button"
            haptic="selection"
            style={styles.menuAction}
            onPress={() => setMenuOpen(false)}>
            <Text style={styles.name}>Cancel</Text>
          </PressScale>
        </View>
      </View>
    </Modal>
  );

  if (isReel) {
    return (
      <View style={[styles.card, styles.reelCard]}>
        {menuModal}
        <View style={styles.reelHeader}>
          <PressScale
            accessibilityRole="button"
            accessibilityLabel={`View ${review.author.displayName}'s profile`}
            haptic="selection"
            hitSlop={6}
            scaleTo={0.98}
            containerStyle={styles.authorContainer}
            style={styles.author}
            onPress={() => router.push(`/user/${review.author.username}`)}>
            <Avatar
              name={review.author.displayName}
              uri={review.author.avatarUrl}
              seed={review.author.id}
              size={34}
            />
            <View style={styles.authorText}>
              <Text style={styles.reelAuthorName} numberOfLines={1}>
                {review.author.displayName}
              </Text>
              <Text style={styles.handle} numberOfLines={1}>
                @{review.author.username} · {timeAgo(review.createdAt)}
              </Text>
            </View>
          </PressScale>
          <View style={styles.reelHeaderRight}>
            <View
              accessibilityLabel={`Rated ${review.rating.toFixed(1)} out of 10`}
              style={styles.reelRating}>
              <Ionicons name="star" size={10} color={colors.gold} />
              <Text style={styles.reelRatingText}>{review.rating.toFixed(1)}</Text>
            </View>
            <PressScale
              accessibilityRole="button"
              accessibilityLabel="Review options"
              haptic="selection"
              hitSlop={10}
              onPress={openMenu}
              style={styles.menuButton}>
              <Ionicons name="ellipsis-horizontal" size={15} color={colors.textFaint} />
            </PressScale>
          </View>
        </View>

        <View style={styles.reelBody}>
          <PressScale
            accessibilityRole="button"
            accessibilityLabel={`Open ${review.title}`}
            haptic="selection"
            scaleTo={0.96}
            onPress={openTitle}>
            {poster ? (
              <Image
                source={{ uri: poster }}
                style={styles.reelPoster}
                contentFit="cover"
                cachePolicy="memory-disk"
                recyclingKey={`review:${review.id}`}
                transition={200}
              />
            ) : (
              <View style={[styles.reelPoster, styles.posterFallback]}>
                <Ionicons name="film-outline" size={20} color={colors.textFaint} />
              </View>
            )}
          </PressScale>
          <View style={styles.reelBodyText}>
            <PressScale
              accessibilityRole="button"
              accessibilityLabel={`Open ${review.title}`}
              haptic="selection"
              scaleTo={0.98}
              onPress={openTitle}>
              <Text style={styles.reelKind}>
                {review.mediaType === 'tv' ? 'Series' : 'Film'} · {releaseYear(review.releaseDate)}
              </Text>
              <Text style={styles.reelMovieTitle} numberOfLines={2}>
                {review.title}
              </Text>
            </PressScale>
            <PressScale
              accessibilityRole="button"
              accessibilityLabel={expanded ? 'Collapse review' : 'Expand review'}
              accessibilityHint={expanded ? undefined : 'Shows the full review'}
              scaleTo={0.99}
              onPress={() => setExpanded((value) => !value)}>
              <Text style={styles.reelReviewBody} numberOfLines={expanded ? undefined : 5}>
                {review.body}
              </Text>
            </PressScale>
            {canExpand ? (
              <PressScale
                accessibilityRole="button"
                accessibilityLabel={expanded ? 'Show less' : 'Read more'}
                accessibilityState={{ expanded }}
                haptic="selection"
                hitSlop={6}
                scaleTo={0.97}
                onPress={() => setExpanded((value) => !value)}
                style={styles.readMore}>
                <Text style={styles.readMoreText}>{expanded ? 'Show less' : 'Read more'}</Text>
                <Ionicons
                  name={expanded ? 'chevron-up' : 'chevron-down'}
                  size={12}
                  color={colors.gold}
                />
              </PressScale>
            ) : null}
          </View>
        </View>

        {hasTags ? (
          <View style={styles.tags}>
            {review.verdict ? <VerdictBadge verdict={review.verdict} /> : null}
            {review.vibes?.map((vibe) => (
              <View key={vibe} style={styles.tag}>
                <Text style={styles.tagText}>{vibe}</Text>
              </View>
            ))}
            {Object.entries(review.genreRatings)
              .slice(0, 4)
              .map(([genre, score]) => (
                <View key={genre} style={styles.tag}>
                  <Text style={styles.tagText}>
                    {genre} <Text style={styles.genreRatingScore}>{score}</Text>
                  </Text>
                </View>
              ))}
          </View>
        ) : null}

        {review.tagged?.length ? (
          <View style={styles.taggedRow}>
            <Text style={styles.tagged}>With </Text>
            {review.tagged.map((person, index) => (
              <PressScale
                key={person.id}
                accessibilityRole="button"
                accessibilityLabel={`View ${person.displayName}'s profile`}
                haptic="selection"
                scaleTo={0.95}
                hitSlop={6}
                onPress={() => router.push(`/user/${person.username}`)}>
                <Text style={styles.taggedHandle}>
                  @{person.username}{index < review.tagged.length - 1 ? ', ' : ''}
                </Text>
              </PressScale>
            ))}
          </View>
        ) : null}

        <View style={styles.reelFooter}>
          <PressScale
            accessibilityRole="button"
            accessibilityLabel={liked ? 'Unlike review' : 'Like review'}
            accessibilityState={{ selected: liked, disabled: busy }}
            disabled={busy}
            hitSlop={6}
            onPress={() => void toggleLike()}
            style={[styles.reelLikeButton, liked && styles.reelLikeButtonActive]}>
            <Animated.View style={heartStyle}>
              <Ionicons
                name={liked ? 'heart' : 'heart-outline'}
                size={14}
                color={liked ? colors.crimson : colors.textSecondary}
              />
            </Animated.View>
            <Text style={[styles.reelLikeText, liked && styles.likeCountActive]}>
              {likeCount > 0 ? likeCount : 'Like'}
            </Text>
          </PressScale>
          <PressScale
            accessibilityRole="button"
            accessibilityLabel={review.mediaType === 'tv' ? 'View series' : 'View film'}
            haptic="selection"
            hitSlop={6}
            onPress={openTitle}
            style={styles.reelFilmButton}>
            <Text style={styles.reelFilmButtonText}>
              {review.mediaType === 'tv' ? 'View series' : 'View film'}
            </Text>
            <Ionicons name="arrow-forward" size={12} color={colors.gold} />
          </PressScale>
        </View>
        {message ? (
          <Text accessibilityLiveRegion="polite" style={styles.handle}>{message}</Text>
        ) : null}
      </View>
    );
  }

  return (
    <View style={[styles.card, compact && styles.cardCompact, !showTitle && styles.cardInline]}>
      {menuModal}
      <View style={styles.header}>
        <PressScale
          accessibilityRole="button"
          accessibilityLabel={`View ${review.author.displayName}'s profile`}
          haptic="selection"
          hitSlop={6}
          scaleTo={0.98}
          containerStyle={styles.authorContainer}
          style={styles.author}
          onPress={() => router.push(`/user/${review.author.username}`)}>
          <Avatar
            name={review.author.displayName}
            uri={review.author.avatarUrl}
            seed={review.author.id}
            size={showTitle ? 30 : 32}
          />
          <View style={styles.authorText}>
            <Text style={styles.name} numberOfLines={1}>
              {review.author.displayName}
            </Text>
            <Text style={styles.handle} numberOfLines={1}>
              @{review.author.username} · {timeAgo(review.createdAt)}
            </Text>
          </View>
        </PressScale>
        <View style={styles.headerRight}>
          <StarRating value={review.rating} size={11} showValue />
          <PressScale
            accessibilityRole="button"
            accessibilityLabel="Review options"
            haptic="selection"
            hitSlop={10}
            onPress={openMenu}
            style={styles.menuButton}>
            <Ionicons name="ellipsis-horizontal" size={15} color={colors.textFaint} />
          </PressScale>
        </View>
      </View>

      {showTitle ? (
        <View style={styles.body}>
          <PressScale
            accessibilityRole="button"
            accessibilityLabel={`Open ${review.title}`}
            haptic="selection"
            scaleTo={0.96}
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
          </PressScale>
          <View style={styles.bodyText}>
            <PressScale
              accessibilityRole="button"
              accessibilityLabel={`Open ${review.title}`}
              haptic="selection"
              scaleTo={0.98}
              onPress={openTitle}>
              <Text style={styles.movieTitle} numberOfLines={1}>
                {review.title}
              </Text>
              <Text style={styles.movieMeta}>{releaseYear(review.releaseDate)}</Text>
            </PressScale>
            <PressScale
              accessibilityRole="button"
              accessibilityLabel={expanded ? 'Collapse review' : 'Expand review'}
              accessibilityHint={expanded ? undefined : 'Shows the full review'}
              scaleTo={0.99}
              onPress={() => setExpanded((value) => !value)}>
              <Text
                style={styles.reviewBody}
                numberOfLines={expanded ? undefined : compact ? 3 : 6}>
                {review.body}
              </Text>
            </PressScale>
          </View>
        </View>
      ) : (
        <Text
          style={[styles.reviewBody, styles.reviewBodyInline]}
          numberOfLines={expanded ? undefined : 4}>
          {review.body}
        </Text>
      )}

      {canExpand ? (
        <PressScale
          accessibilityRole="button"
          accessibilityLabel={expanded ? 'Show less' : 'Read more'}
          accessibilityState={{ expanded }}
          haptic="selection"
          hitSlop={6}
          scaleTo={0.97}
          onPress={() => setExpanded((value) => !value)}
          style={styles.readMore}>
          <Text style={styles.readMoreText}>{expanded ? 'Show less' : 'Read more'}</Text>
          <Ionicons
            name={expanded ? 'chevron-up' : 'chevron-down'}
            size={12}
            color={colors.gold}
          />
        </PressScale>
      ) : null}

      {hasTags ? (
        <View style={styles.tags}>
          {review.verdict ? <VerdictBadge verdict={review.verdict} /> : null}
          {review.vibes?.map((vibe) => (
            <View key={vibe} style={styles.tag}>
              <Text style={styles.tagText}>{vibe}</Text>
            </View>
          ))}
          {Object.entries(review.genreRatings)
            .slice(0, 4)
            .map(([genre, score]) => (
              <View key={genre} style={styles.tag}>
                <Text style={styles.tagText}>
                  {genre} <Text style={styles.genreRatingScore}>{score}</Text>
                </Text>
              </View>
            ))}
        </View>
      ) : null}

      {review.tagged?.length ? (
        <View style={styles.taggedRow}>
          <Text style={styles.tagged}>With </Text>
          {review.tagged.map((person, index) => (
            <PressScale
              key={person.id}
              accessibilityRole="button"
              accessibilityLabel={`View ${person.displayName}'s profile`}
              haptic="selection"
              scaleTo={0.95}
              hitSlop={6}
              onPress={() => router.push(`/user/${person.username}`)}>
              <Text style={styles.taggedHandle}>
                @{person.username}{index < review.tagged.length - 1 ? ', ' : ''}
              </Text>
            </PressScale>
          ))}
        </View>
      ) : null}

      <View style={[styles.footer, !showTitle && styles.footerInline]}>
        <PressScale
          accessibilityRole="button"
          accessibilityLabel={liked ? 'Unlike review' : 'Like review'}
          accessibilityState={{ selected: liked, disabled: busy }}
          disabled={busy}
          hitSlop={10}
          onPress={() => void toggleLike()}
          style={styles.likeButton}>
          <Animated.View style={heartStyle}>
            <Ionicons
              name={liked ? 'heart' : 'heart-outline'}
              size={16}
              color={liked ? colors.crimson : colors.textFaint}
            />
          </Animated.View>
          <Text style={[styles.likeCount, liked && styles.likeCountActive]}>
            {likeCount > 0 ? likeCount : 'Like'}
          </Text>
        </PressScale>
        {showTitle ? (
          <PressScale
            accessibilityRole="button"
            accessibilityLabel={review.mediaType === 'tv' ? 'View series' : 'View film'}
            haptic="selection"
            hitSlop={10}
            onPress={openTitle}
            style={styles.filmButton}>
            <Ionicons name="film-outline" size={13} color={colors.textFaint} />
            <Text style={styles.filmButtonText}>
              {review.mediaType === 'tv' ? 'View series' : 'View film'}
            </Text>
          </PressScale>
        ) : null}
      </View>
      {message ? <Text accessibilityLiveRegion="polite" style={styles.handle}>{message}</Text> : null}
    </View>
  );
});

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.panel,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: 12,
    gap: 10,
  },
  cardCompact: {
    backgroundColor: 'rgba(18,18,23,0.86)',
  },
  cardInline: {
    backgroundColor: colors.panel,
    borderRadius: radius.xl,
    borderColor: 'rgba(246,243,234,0.11)',
    padding: 14,
    gap: 11,
  },
  reelCard: {
    backgroundColor: colors.panel,
    borderRadius: radius.xl,
    borderColor: colors.border,
    padding: 16,
    gap: 13,
    shadowColor: '#000',
    shadowOpacity: 0.22,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
    elevation: 6,
  },
  reelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  reelHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  reelAuthorName: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 13.5,
  },
  reelRating: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.goldTint,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.goldBorder,
  },
  reelRatingText: {
    color: colors.goldBright,
    fontFamily: fonts.bold,
    fontSize: 11,
    letterSpacing: 0.1,
  },
  reelBody: {
    flexDirection: 'row',
    gap: 13,
    alignItems: 'flex-start',
  },
  reelPoster: {
    width: 82,
    height: 122,
    borderRadius: 11,
    backgroundColor: colors.panelRaised,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(246,243,234,0.12)',
  },
  reelBodyText: {
    flex: 1,
    gap: 4,
  },
  reelKind: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 10,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  reelMovieTitle: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 21,
    lineHeight: 24,
    letterSpacing: -0.1,
  },
  reelReviewBody: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 20,
    marginTop: 2,
  },
  reelFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  reelLikeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(246,243,234,0.04)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  reelLikeButtonActive: {
    backgroundColor: 'rgba(217,83,54,0.10)',
    borderColor: 'rgba(217,83,54,0.3)',
  },
  reelLikeText: {
    color: colors.textSecondary,
    fontFamily: fonts.semibold,
    fontSize: 11.5,
  },
  reelFilmButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 6,
    paddingLeft: 8,
  },
  reelFilmButtonText: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 11.5,
  },
  menuBackdrop: { flex: 1, padding: 24, justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.62)' },
  menuPanel: { alignSelf: 'center', width: '100%', maxWidth: 420, backgroundColor: colors.panel, borderRadius: radius.xl, padding: 18 },
  menuAction: { minHeight: 46, justifyContent: 'center' },
  menuDanger: { color: colors.danger, fontFamily: fonts.semibold },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  authorContainer: {
    flex: 1,
  },
  author: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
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
    fontSize: 13,
  },
  handle: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 11,
  },
  body: {
    flexDirection: 'row',
    gap: 10,
  },
  poster: {
    width: 56,
    height: 84,
    borderRadius: 8,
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
    fontSize: 13.5,
  },
  movieMeta: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 11,
    marginBottom: 3,
  },
  reviewBody: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 20,
  },
  reviewBodyInline: {
    fontSize: 13.5,
    lineHeight: 21,
  },
  readMore: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 3,
    marginTop: -4,
    paddingVertical: 2,
  },
  readMoreText: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 11.5,
  },
  tagged: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 10.5,
    marginTop: -4,
  },
  taggedRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    marginTop: -4,
  },
  taggedHandle: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 10.5,
  },
  tags: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  tag: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(246,243,234,0.045)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  tagText: {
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
  footerInline: {
    justifyContent: 'flex-start',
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
