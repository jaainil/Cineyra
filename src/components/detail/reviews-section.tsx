import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Share, StyleSheet, Text, View } from 'react-native';

import { PressScale } from '@/components/ui/press-scale';
import { StarRating } from '@/components/ui/rating';
import { ReviewCard } from '@/components/ui/review-card';
import { Skeleton } from '@/components/ui/skeleton';
import { VerdictBadge } from '@/components/ui/verdict-badge';
import { VERDICT_COLORS, colorWithAlpha } from '@/components/ui/community-palette';
import { colors, fonts, radius } from '@/constants/tokens';
import { formatDate } from '@/lib/format';
import { sharedLink } from '@/lib/shared-links';
import { VERDICTS, type Verdict } from '@/lib/verdict';
import type { Review } from '@/types/movie';

const INITIAL_VISIBLE = 4;
const PAGE_SIZE = 4;

type ReviewFilter = 'all' | Verdict;

// The owning title screen keeps this state when its virtualized review cell
// scrolls out of the render window.
export function useReviewsSectionState() {
  const [hiddenIds, setHiddenIds] = useState<ReadonlySet<number>>(() => new Set());
  const [filter, setFilter] = useState<ReviewFilter>('all');
  const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE);
  return { hiddenIds, setHiddenIds, filter, setFilter, visibleCount, setVisibleCount };
}

type ReviewsSectionProps = {
  state?: ReturnType<typeof useReviewsSectionState>;
  reviews: Review[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onWrite: () => void;
  noun: string;
  canWrite?: boolean;
};

export function ReviewsSection({
  reviews,
  loading,
  error,
  onRetry,
  onWrite,
  noun,
  canWrite = true,
  state,
}: ReviewsSectionProps) {
  const localState = useReviewsSectionState();
  const { hiddenIds, setHiddenIds, filter, setFilter, visibleCount, setVisibleCount } = state ?? localState;

  const myReview = reviews.find((review) => review.isMine);
  const communityReviews = reviews.filter(
    (review) => !review.isMine && !hiddenIds.has(review.id)
  );
  const verdictOptions = VERDICTS.map((verdict) => ({
    verdict: verdict.id,
    label: verdict.label,
    tone: VERDICT_COLORS[verdict.id],
    count: communityReviews.filter((review) => review.verdict === verdict.id).length,
  })).filter((option) => option.count > 0);
  const showFilters = verdictOptions.length >= 2;
  const activeFilter: ReviewFilter =
    showFilters && verdictOptions.some((option) => option.verdict === filter)
      ? filter
      : 'all';
  const filteredReviews =
    activeFilter === 'all'
      ? communityReviews
      : communityReviews.filter((review) => review.verdict === activeFilter);
  const visibleReviews = filteredReviews.slice(0, visibleCount);
  const remaining = Math.max(0, filteredReviews.length - visibleReviews.length);

  const showSkeleton = loading && !reviews.length;
  const showError = !!error && !reviews.length;

  function chooseFilter(next: ReviewFilter) {
    setFilter(next);
    setVisibleCount(INITIAL_VISIBLE);
  }

  function hideReview(reviewId: number) {
    setHiddenIds((previous) => {
      if (previous.has(reviewId)) return previous;
      const next = new Set(previous);
      next.add(reviewId);
      return next;
    });
  }

  const subtitle = reviews.length
    ? `${reviews.length} ${reviews.length === 1 ? 'take' : 'takes'} on this ${noun}`
    : `Share the first take on this ${noun}`;

  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text accessibilityRole="header" style={styles.title}>
            Reviews
          </Text>
          <Text style={styles.subtitle}>{subtitle}</Text>
        </View>
        {canWrite ? (
          <PressScale
            accessibilityRole="button"
            accessibilityLabel={myReview ? 'Edit your review' : 'Write a review'}
            haptic="light"
            hitSlop={4}
            onPress={onWrite}
            style={styles.writeButton}>
            <Ionicons
              name={myReview ? 'create-outline' : 'pencil'}
              size={14}
              color={colors.ink}
            />
            <Text style={styles.writeButtonText}>
              {myReview ? 'Edit review' : 'Write review'}
            </Text>
          </PressScale>
        ) : null}
      </View>

      {myReview ? <MyReviewCard review={myReview} /> : null}

      {showSkeleton ? (
        <ReviewSkeletons />
      ) : showError ? (
        <PressScale
          accessibilityRole="button"
          accessibilityLabel="Retry loading reviews"
          haptic="selection"
          onPress={onRetry}
          style={styles.stateCard}>
          <Ionicons name="cloud-offline-outline" size={20} color={colors.danger} />
          <View style={styles.stateCopy}>
            <Text style={styles.stateTitle}>Couldn’t load reviews</Text>
            <Text style={styles.stateBody}>Tap to try again.</Text>
          </View>
          <Ionicons name="refresh-outline" size={16} color={colors.textFaint} />
        </PressScale>
      ) : (
        <>
          {showFilters ? (
            <View style={styles.filters}>
              <FilterChip
                label="All"
                count={communityReviews.length}
                active={activeFilter === 'all'}
                accessibilityLabel={`Show all reviews, ${communityReviews.length}`}
                onPress={() => chooseFilter('all')}
              />
              {verdictOptions.map((option) => (
                <FilterChip
                  key={option.verdict}
                  label={option.label}
                  count={option.count}
                  tone={option.tone}
                  active={activeFilter === option.verdict}
                  accessibilityLabel={`Show ${option.label} reviews, ${option.count}`}
                  onPress={() => chooseFilter(option.verdict)}
                />
              ))}
            </View>
          ) : null}

          {visibleReviews.length ? (
            <View style={styles.list}>
              {visibleReviews.map((review) => (
                <ReviewCard
                  key={review.id}
                  review={review}
                  compact
                  showTitle={false}
                  onHidden={hideReview}
                />
              ))}
            </View>
          ) : !myReview && !communityReviews.length ? (
            <View style={styles.empty}>
              <View style={styles.emptyIcon}>
                <Ionicons
                  name="chatbubble-ellipses-outline"
                  size={20}
                  color={colors.gold}
                />
              </View>
              <Text style={styles.emptyTitle}>No reviews yet</Text>
              <Text style={styles.emptyBody}>
                Be the first to share what you made of this {noun}.
              </Text>
            </View>
          ) : null}

          {!myReview && !communityReviews.length ? null : (
            <>
              {remaining > 0 ? (
                <PressScale
                  accessibilityRole="button"
                  accessibilityLabel={`Show ${remaining} more ${
                    remaining === 1 ? 'review' : 'reviews'
                  }`}
                  haptic="selection"
                  hitSlop={4}
                  onPress={() => setVisibleCount((count) => count + PAGE_SIZE)}
                  style={styles.moreButton}>
                  <Text style={styles.moreButtonText}>
                    Show {remaining} more {remaining === 1 ? 'review' : 'reviews'}
                  </Text>
                  <Ionicons name="chevron-down" size={15} color={colors.gold} />
                </PressScale>
              ) : null}
              {myReview && !communityReviews.length ? (
                <View style={styles.quietNote}>
                  <Ionicons name="sparkles-outline" size={14} color={colors.gold} />
                  <Text style={styles.quietNoteText}>
                    You’re the first to weigh in on this {noun}.
                  </Text>
                </View>
              ) : null}
            </>
          )}
        </>
      )}
    </View>
  );
}

function FilterChip({
  label,
  count,
  tone,
  active,
  accessibilityLabel,
  onPress,
}: {
  label: string;
  count: number;
  tone?: string;
  active: boolean;
  accessibilityLabel: string;
  onPress: () => void;
}) {
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ selected: active }}
      haptic="selection"
      hitSlop={4}
      scaleTo={0.96}
      onPress={onPress}
      style={[styles.filterChip, active && styles.filterChipActive]}>
      {tone ? (
        <View
          style={[
            styles.filterDot,
            { backgroundColor: active ? colors.ink : tone },
          ]}
        />
      ) : null}
      <Text style={[styles.filterLabel, active && styles.filterLabelActive]}>
        {label}
      </Text>
      <Text style={[styles.filterCount, active && styles.filterCountActive]}>
        {count}
      </Text>
    </PressScale>
  );
}

function MyReviewCard({ review }: { review: Review }) {
  const [expanded, setExpanded] = useState(false);
  const genres = Object.entries(review.genreRatings).slice(0, 4);
  const hasTags = review.verdict || review.vibes?.length || genres.length;
  const canExpand = review.body.length > 180;

  return (
    <View style={styles.myCard}>
      <View style={styles.myHeader}>
        <View style={styles.myLabelRow}>
          <View style={styles.myDot} />
          <Text style={styles.myLabel}>Your review</Text>
        </View>
        <StarRating value={review.rating} size={12} showValue />
        <PressScale accessibilityRole="button" accessibilityLabel="Share your review link" hitSlop={8}
          onPress={() => void Share.share({ message: 'Read a review on Cineyra. ' + sharedLink('review', review.id) }).catch(() => {})}>
          <Ionicons name="share-outline" color={colors.gold} size={18} />
        </PressScale>
      </View>
      {review.watchedAt ? (
        <Text style={styles.myWatched}>
          Watched {formatDate(review.watchedAt.slice(0, 10))}
        </Text>
      ) : null}
      <Text style={styles.myBody} numberOfLines={expanded ? undefined : 5}>
        {review.body}
      </Text>
      {canExpand ? (
        <PressScale
          accessibilityRole="button"
          accessibilityLabel={expanded ? 'Show less of your review' : 'Read more of your review'}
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
        <View style={styles.myTags}>
          {review.verdict ? <VerdictBadge verdict={review.verdict} /> : null}
          {review.vibes?.map((vibe) => (
            <View key={vibe} style={styles.tag}>
              <Text style={styles.tagText}>{vibe}</Text>
            </View>
          ))}
          {genres.map(([genre, score]) => (
            <View key={genre} style={styles.tag}>
              <Text style={styles.tagText}>
                {genre} <Text style={styles.tagScore}>{score}</Text>
              </Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function ReviewSkeletons() {
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.skeletons}>
      {[0, 1].map((index) => (
        <View key={index} style={styles.skeletonCard}>
          <View style={styles.skeletonHeader}>
            <Skeleton width={32} height={32} radius={16} />
            <View style={styles.skeletonAuthor}>
              <Skeleton width="46%" height={11} />
              <Skeleton width="30%" height={9} />
            </View>
            <Skeleton width={62} height={12} radius={6} />
          </View>
          <Skeleton width="100%" height={11} />
          <Skeleton width="92%" height={11} />
          <Skeleton width="64%" height={11} />
          <View style={styles.skeletonFooter}>
            <Skeleton width={44} height={14} radius={7} />
            <Skeleton width={58} height={20} radius={10} />
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 14 },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 12,
  },
  headerText: { flex: 1, minWidth: 0, gap: 2 },
  title: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 22,
    lineHeight: 26,
    letterSpacing: -0.1,
  },
  subtitle: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 11.5,
    lineHeight: 16,
  },
  writeButton: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 42,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: colors.gold,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  writeButtonText: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 11.5,
    letterSpacing: 0.1,
  },
  myCard: {
    gap: 10,
    padding: 14,
    borderRadius: radius.xl,
    backgroundColor: colorWithAlpha(colors.gold, 0.06),
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colorWithAlpha(colors.gold, 0.3),
  },
  myHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  myLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  myDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.gold,
  },
  myLabel: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 12,
    letterSpacing: 0.1,
  },
  myWatched: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 10.5,
    marginTop: -4,
  },
  myBody: {
    color: colors.text,
    fontFamily: fonts.body,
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
  myTags: {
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
  tagScore: {
    color: colors.gold,
    fontFamily: fonts.bold,
  },
  filters: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
    paddingHorizontal: 11,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(246,243,234,0.035)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  filterChipActive: {
    backgroundColor: colors.gold,
    borderColor: colors.gold,
  },
  filterDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  filterLabel: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 11.5,
  },
  filterLabelActive: {
    color: colors.ink,
    fontFamily: fonts.semibold,
  },
  filterCount: {
    color: colors.textFaint,
    fontFamily: fonts.semibold,
    fontSize: 10,
    fontVariant: ['tabular-nums'],
  },
  filterCountActive: {
    color: 'rgba(11,10,8,0.62)',
  },
  list: { gap: 10 },
  moreButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    minHeight: 46,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(227,179,65,0.06)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(227,179,65,0.26)',
  },
  moreButtonText: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 12,
  },
  empty: {
    alignItems: 'center',
    gap: 7,
    paddingVertical: 24,
    paddingHorizontal: 20,
    borderRadius: radius.xl,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  emptyIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.goldTint,
    marginBottom: 2,
  },
  emptyTitle: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 20,
    lineHeight: 23,
  },
  emptyBody: {
    maxWidth: 240,
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 12,
    lineHeight: 18,
    textAlign: 'center',
  },
  quietNote: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 4,
  },
  quietNoteText: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 11.5,
  },
  stateCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: radius.xl,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  stateCopy: { flex: 1, gap: 2 },
  stateTitle: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 13,
  },
  stateBody: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 11.5,
  },
  skeletons: { gap: 10 },
  skeletonCard: {
    gap: 10,
    padding: 14,
    borderRadius: radius.xl,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  skeletonHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  skeletonAuthor: { flex: 1, gap: 5 },
  skeletonFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 2,
  },
});
