import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  DetailBackButton,
  DetailUnavailable,
  detailPosterGrid,
  detailStyles,
} from '@/components/detail/detail-layout';
import { DiscoveryInput } from '@/components/ui/discovery-screen';
import { EmptyState } from '@/components/ui/empty-state';
import { PosterCard } from '@/components/ui/poster-card';
import { Skeleton } from '@/components/ui/skeleton';
import { backdropUrl, colors, fonts, posterUrl, radius } from '@/constants/tokens';
import { useApi } from '@/hooks/use-api';
import { useLayoutDimensions } from '@/hooks/use-layout-dimensions';
import { useLibrary } from '@/lib/library-context';
import type { CollectionDetail } from '@/types/movie';

export default function CollectionDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { width } = useLayoutDimensions();
  const wide = width >= 720;
  const { columns, gap, cardWidth } = detailPosterGrid(width);
  const { getEntry } = useLibrary();
  const [search, setSearch] = useState('');
  const query = useApi<CollectionDetail>(id ? `/api/collections/${encodeURIComponent(id)}` : null);
  const data = query.data;
  const term = search.trim().toLocaleLowerCase();
  const visible = useMemo(
    () => term ? data?.movies.filter((movie) => movie.title.toLocaleLowerCase().includes(term)) : data?.movies,
    [data?.movies, term]
  );
  const heroHeight = wide ? 340 : 245;
  const backButton = (
    <View style={[detailStyles.frame, styles.topBar, { paddingTop: insets.top + 8 }]}>
      <DetailBackButton fallback="/collections" />
    </View>
  );

  if (!data) {
    if (!query.isLoading) {
      return (
        <DetailUnavailable
          error={query.error}
          onRetry={query.refresh}
          fallback="/collections"
          icon="albums-outline"
          retryTitle="Couldn’t load this collection"
          missingTitle="Collection not found"
          missingBody="This collection may have moved or been retired."
        />
      );
    }
    return (
      <View style={detailStyles.root}>
        <View style={[styles.hero, { minHeight: heroHeight }]}>{backButton}</View>
        <View
          accessible
          accessibilityLabel="Loading collection details"
          accessibilityState={{ busy: true }}
          style={[detailStyles.frame, styles.loadingBody]}>
          <Skeleton width={120} height={11} />
          <Skeleton width="72%" height={wide ? 46 : 34} />
          <Skeleton width="53%" height={13} />
          <Skeleton width="100%" height={48} radius={radius.md} />
          <View style={[styles.skeletonGrid, { gap }]}>
            {Array.from({ length: columns }, (_, index) => (
              <Skeleton key={index} width={cardWidth} height={cardWidth * 1.5} radius={radius.md} />
            ))}
          </View>
        </View>
      </View>
    );
  }

  const { collection, movies } = data;
  const count = movies.length;
  const artwork = movies.find((movie) => movie.backdropPath) ?? movies[0];
  const cover = backdropUrl(artwork?.backdropPath, wide ? 'w1280' : 'w780')
    ?? posterUrl(artwork?.posterPath, 'w780');

  return (
    <View style={detailStyles.root}>
      <FlatList
        key={columns}
        data={visible}
        numColumns={columns}
        keyExtractor={(movie) => String(movie.id)}
        columnWrapperStyle={[detailStyles.frame, { gap }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          <>
            <View style={[styles.hero, { minHeight: cover ? heroHeight : insets.top + 118 }]}>
              {cover ? (
                <Image
                  source={{ uri: cover }}
                  style={StyleSheet.absoluteFill}
                  contentFit="cover"
                  cachePolicy="memory-disk"
                  transition={180}
                  recyclingKey={`collection:${id}:${cover}`}
                />
              ) : null}
              <LinearGradient
                colors={[colors.overlay, 'transparent', 'transparent', colors.ink]}
                locations={[0, 0.28, 0.38, 1]}
                style={StyleSheet.absoluteFill}
              />
              {backButton}
            </View>
            <View style={[detailStyles.frame, styles.header]}>
              <View style={styles.identity}>
                <View style={styles.kicker}>
                  <Ionicons name={collection.icon as keyof typeof Ionicons.glyphMap} size={15} color={colors.gold} />
                  <Text style={detailStyles.eyebrow}>Cineyra collection</Text>
                </View>
                <Text accessibilityRole="header" style={[detailStyles.heading, wide && styles.titleWide]}>
                  {collection.title}
                </Text>
                {collection.subtitle ? <Text style={styles.subtitle}>{collection.subtitle}</Text> : null}
                {collection.description ? <Text style={detailStyles.body}>{collection.description}</Text> : null}
              </View>

              <View style={styles.catalog}>
                <View style={styles.catalogHeader}>
                  <Text accessibilityRole="header" style={[detailStyles.sectionTitle, styles.catalogTitle]}>
                    In this collection
                  </Text>
                  <Text accessibilityLiveRegion="polite" style={styles.count}>
                    {term ? `${visible?.length ?? 0} of ${count}` : `${count} ${count === 1 ? 'film' : 'films'}`}
                  </Text>
                </View>
                {count > 0 ? (
                  <View style={styles.search}>
                    <DiscoveryInput
                      label="Search these films"
                      leadingIcon="search-outline"
                      autoCorrect={false}
                      returnKeyType="search"
                      value={search}
                      onChangeText={setSearch}
                    />
                  </View>
                ) : null}
              </View>
            </View>
          </>
        }
        ListEmptyComponent={
          <View style={detailStyles.frame}>
            <View style={detailStyles.panel}>
              <EmptyState
                compact
                icon={count ? 'search-outline' : 'albums-outline'}
                title={count ? 'No matching titles' : 'No films listed'}
                body={count ? 'Try a different title or clear your search.' : 'There are no films in this collection yet.'}
                actionLabel={count ? 'Clear search' : undefined}
                onAction={count ? () => setSearch('') : undefined}
              />
            </View>
          </View>
        }
        renderItem={({ item }) => (
          <View style={styles.gridItem}>
            <PosterCard movie={item} width={cardWidth} entry={getEntry(item.id)} />
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { backgroundColor: colors.panel, overflow: 'hidden' },
  topBar: { alignItems: 'flex-start' },
  loadingBody: { marginTop: -24, gap: 14 },
  skeletonGrid: { flexDirection: 'row' },
  header: { marginTop: -22, gap: 24, paddingBottom: 16 },
  identity: { gap: 6, maxWidth: 650 },
  kicker: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  titleWide: { fontSize: 62, lineHeight: 64 },
  subtitle: { color: colors.text, fontFamily: fonts.displayItalic, fontSize: 23, lineHeight: 27 },
  catalog: {
    gap: 14,
    paddingTop: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  catalogHeader: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 },
  catalogTitle: { flexShrink: 1 },
  count: { color: colors.textFaint, fontFamily: fonts.semibold, fontSize: 12 },
  search: { width: '100%', maxWidth: 480 },
  gridItem: { marginBottom: 12 },
});