import { router } from 'expo-router';
import { FlatList, StyleSheet, View } from 'react-native';

import { SectionHeader } from '@/components/ui/section-header';
import { PosterCard } from '@/components/ui/poster-card';
import { Skeleton } from '@/components/ui/skeleton';
import { useLibrary } from '@/lib/library-context';
import type { MediaKind, MovieSummary, RecommendationMovie } from '@/types/movie';

type MovieRailProps = {
  title: string;
  eyebrow?: string;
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

export function MovieRail({
  title,
  eyebrow,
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
  mediaType = 'movie',
  showReasons,
  onFeedback,
}: MovieRailProps) {
  const { getEntryFor } = useLibrary();

  if (!movies.length) {
    if (!loading) return null;
    return (
      <View style={styles.wrap}>
        {hideHeader ? null : (
          <SectionHeader
            title={title}
            eyebrow={eyebrow}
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
          eyebrow={eyebrow}
          actionLabel={actionLabel}
          onAction={onAction}
        />
      )}
      <FlatList
        horizontal
        data={movies}
        keyExtractor={(movie) => `${mediaType}:${movie.id}`}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.list}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        renderItem={({ item, index }) => (
          <PosterCard
            movie={item}
            mediaType={mediaType}
            width={cardWidth}
            rank={ranked ? rankOffset + index + 1 : undefined}
            entry={getEntryFor(mediaType, item.id)}
            communityCount={communityCounts?.[item.id]}
            badgeLabel={badgeLabels?.[item.id]}
            subtitle={subtitles?.[item.id]}
            reason={showReasons ? (item as RecommendationMovie).reason : undefined}
            onFeedback={onFeedback ? () => onFeedback(item) : undefined}
            onPress={() => router.push(`/${mediaType}/${item.id}`)}
          />
        )}
        windowSize={5}
        initialNumToRender={6}
        maxToRenderPerBatch={8}
      />
    </View>
  );
}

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
});

function RailSkeleton({ cardWidth }: { cardWidth: number }) {
  return (
    <View style={styles.skeletonRow}>
      {[0, 1, 2].map((index) => (
        <View key={index} style={{ width: cardWidth, gap: 8 }}>
          <Skeleton width={cardWidth} height={cardWidth * 1.5} radius={14} />
          <Skeleton width={cardWidth * 0.82} height={11} />
          <Skeleton width={cardWidth * 0.45} height={9} />
        </View>
      ))}
    </View>
  );
}
