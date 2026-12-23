import { memo, useCallback } from 'react';
import { FlatList, Platform, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { SectionHeader } from '@/components/ui/section-header';
import { LibraryPosterCard } from '@/components/ui/library-poster-card';
import { Skeleton } from '@/components/ui/skeleton';
import { radius } from '@/constants/tokens';
import { useLoadReveal } from '@/hooks/use-load-reveal';
import type { MediaKind, MovieSummary, RecommendationMovie } from '@/types/movie';

function RailSeparator() {
  return <View style={styles.separator} />;
}

type MovieRailProps = {
  title: string;
  caption?: string;
  movies: MovieSummary[];
  ranked?: boolean;
  rankOffset?: number;
  actionLabel?: string;
  onAction?: () => void;
  cardWidth?: number;
  hideHeader?: boolean;
  communityCounts?: Record<number, number>;
  badgeLabels?: Record<number, string>;
  subtitles?: Record<number, string>;
  loading?: boolean;
  mediaType?: MediaKind;
  showReasons?: boolean;
  onFeedback?: (movie: MovieSummary) => void;
};

export const MovieRail = memo(function MovieRail({
  title,
  caption,
  movies,
  ranked,
  rankOffset = 0,
  actionLabel,
  onAction,
  cardWidth = 136,
  hideHeader,
  communityCounts,
  badgeLabels,
  subtitles,
  loading,
  mediaType,
  showReasons,
  onFeedback,
}: MovieRailProps) {
  const entering = useLoadReveal(!movies.length && !!loading);
  const renderItem = useCallback(({ item, index }: { item: MovieSummary; index: number }) => {
    const kind = mediaType ?? item.mediaType;
    return (
      <LibraryPosterCard
        movie={item}
        mediaType={kind}
        width={cardWidth}
        rank={ranked ? rankOffset + index + 1 : undefined}
        typeLabel={!mediaType && kind === 'tv' ? 'Series' : undefined}
        communityCount={communityCounts?.[item.id]}
        badgeLabel={badgeLabels?.[item.id]}
        subtitle={subtitles?.[item.id]}
        reason={showReasons ? (item as RecommendationMovie).reason : undefined}
        onFeedback={onFeedback}
      />
    );
  }, [mediaType, cardWidth, ranked, rankOffset, communityCounts, badgeLabels, subtitles, showReasons, onFeedback]);

  if (!movies.length) {
    if (!loading) return null;
    return (
      <View style={styles.wrap}>
        {hideHeader ? null : (
          <SectionHeader
            title={title}
            caption={caption}
            actionLabel={actionLabel}
            onAction={onAction}
          />
        )}
        <RailSkeleton cardWidth={cardWidth} />
      </View>
    );
  }

  return (
    <View style={styles.wrap}>
      {hideHeader ? null : (
        <SectionHeader
          title={title}
          caption={caption}
          actionLabel={actionLabel}
          onAction={onAction}
        />
      )}
      <Animated.View entering={entering}>
      <FlatList
        horizontal
        data={movies}
        keyExtractor={(movie) => `${mediaType ?? movie.mediaType}:${movie.id}`}
        showsHorizontalScrollIndicator={Platform.OS === 'web'}
        contentContainerStyle={styles.list}
        ItemSeparatorComponent={RailSeparator}
        renderItem={renderItem}
        windowSize={5}
        initialNumToRender={6}
        maxToRenderPerBatch={8}
      />
      </Animated.View>
    </View>
  );
});

const styles = StyleSheet.create({
  wrap: {
    gap: 12,
  },
  list: {
    paddingHorizontal: 20,
  },
  separator: {
    width: 12,
  },
  skeletonRow: {
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 20,
    overflow: 'hidden',
  },
  skeletonMeta: {
    marginTop: 7,
    gap: 5,
  },
});

function RailSkeleton({ cardWidth }: { cardWidth: number }) {
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.skeletonRow}>
      {[0, 1, 2].map((index) => (
        <View key={index} style={{ width: cardWidth }}>
          <Skeleton width={cardWidth} height={cardWidth * 1.5} radius={radius.lg} />
          <View style={styles.skeletonMeta}>
            <Skeleton width={cardWidth * 0.82} height={12} radius={4} />
            <Skeleton width={cardWidth * 0.46} height={9} radius={4} />
          </View>
        </View>
      ))}
    </View>
  );
}
