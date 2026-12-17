import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EmptyState } from '@/components/ui/empty-state';
import { PosterCard } from '@/components/ui/poster-card';
import { PressScale } from '@/components/ui/press-scale';
import { DiscoveryInput } from '@/components/ui/discovery-screen';
import { Skeleton } from '@/components/ui/skeleton';
import { colors, fonts, posterUrl, radius } from '@/constants/tokens';
import { useApi } from '@/hooks/use-api';
import { useLibrary } from '@/lib/library-context';
import type { CollectionDetail } from '@/types/movie';

function param(value: string | string[] | undefined) {
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
}

export default function CollectionDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const collectionId = param(id);
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { getEntry } = useLibrary();
  const [search, setSearch] = useState('');
  const query = useApi<CollectionDetail>(
    collectionId ? `/api/collections/${encodeURIComponent(collectionId)}` : null
  );

  const data = query.data;
  const movies = useMemo(() => data?.movies ?? [], [data?.movies]);
  const visible = useMemo(
    () => movies.filter((movie) =>
      movie.title.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase())
    ),
    [movies, search]
  );
  const collection = data?.collection;
  const columns = width > 1000 ? 5 : width > 700 ? 4 : 3;
  const gap = 12;
  const horizontalPadding = 20;
  const cardWidth =
    (Math.min(width, 1100) - horizontalPadding * 2 - gap * (columns - 1)) / columns;
  const cover = posterUrl(movies[0]?.backdropPath ?? movies[0]?.posterPath, 'w780');

  if (!data) {
    if (query.isLoading) {
      const fallbackCard = (Math.min(width, 1100) - 40 - gap * (columns - 1)) / columns;
      return (
        <View style={styles.root}>
          <View style={styles.loadingHero}>
            <Skeleton width={38} height={38} radius={19} style={styles.loadingBack} />
            <View style={styles.loadingHeroText}>
              <Skeleton width={120} height={10} />
              <Skeleton width="70%" height={24} />
              <Skeleton width="50%" height={11} />
            </View>
          </View>
          <View style={styles.loadingSearch}>
            <Skeleton width="100%" height={46} radius={radius.md} />
          </View>
          <View style={styles.loadingGrid}>
            {[0, 1, 2].map((index) => (
              <Skeleton
                key={index}
                width={fallbackCard}
                height={fallbackCard * 1.5}
                radius={radius.md}
              />
            ))}
          </View>
        </View>
      );
    }
    return (
      <View style={styles.center}>
        {query.error && !/not found/i.test(query.error) ? (
          <EmptyState
            icon="cloud-offline-outline"
            title="Couldn’t load this collection"
            body={query.error}
            actionLabel="Retry"
            onAction={query.refresh}
          />
        ) : (
          <EmptyState
            icon="albums-outline"
            title="Collection not found"
            body="This shelf may have moved or been retired."
            actionLabel="Go back"
            onAction={() => (router.canGoBack() ? router.back() : router.replace('/collections'))}
          />
        )}
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.hero}>
          {cover ? (
            <Image
              source={{ uri: cover }}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              transition={300}
              recyclingKey={`collection-cover:${collectionId}`}
            />
          ) : null}
          <LinearGradient
            colors={[`${collection?.colors[0]}AA`, 'rgba(8,8,11,0.72)', colors.ink]}
            locations={[0, 0.55, 1]}
            style={StyleSheet.absoluteFill}
          />
          <LinearGradient
            colors={['rgba(8,8,11,0.75)', 'transparent']}
            style={styles.topFade}
          />

          <View style={[styles.topBar, { paddingTop: insets.top + 6 }]}>
            <PressScale
              accessibilityRole="button"
              accessibilityLabel="Go back"
              haptic="selection"
              hitSlop={4}
              onPress={() => (router.canGoBack() ? router.back() : router.replace('/collections'))}
              style={styles.iconButton}>
              <Ionicons name="arrow-back" size={19} color={colors.text} />
            </PressScale>
          </View>

          <View style={styles.heroContent}>
            <View style={styles.icon}>
              <Ionicons
                name={(collection?.icon ?? 'albums') as keyof typeof Ionicons.glyphMap}
                size={18}
                color={colors.gold}
              />
            </View>
            <Text accessibilityRole="header" style={styles.title}>{collection?.title}</Text>
            <Text style={styles.subtitle}>{collection?.subtitle}</Text>
            <Text style={styles.description}>{collection?.description}</Text>
            <Text style={styles.count}>
              {movies.length} films · curated by Cineyra
            </Text>
          </View>
        </View>

        <View style={styles.search}>
          <DiscoveryInput label="Search these films" value={search} onChangeText={setSearch} />
        </View>
        <View style={[styles.grid, { gap }]}>
          {!visible.length ? (
            <View style={styles.emptyGrid}>
              <Ionicons name="search-outline" size={20} color={colors.gold} />
              <Text style={styles.emptyTitle}>No matching titles</Text>
              <Text style={styles.emptyBody}>Try a shorter search or browse the whole shelf.</Text>
            </View>
          ) : null}
          {visible.map((movie) => (
            <PosterCard
              key={movie.id}
              movie={movie}
              width={cardWidth}
              entry={getEntry(movie.id)}
            />
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  content: { paddingBottom: 50 },
  center: {
    flex: 1,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  loadingHero: {
    height: 250,
    paddingHorizontal: 16,
    paddingBottom: 18,
    justifyContent: 'flex-end',
    backgroundColor: colors.panel,
  },
  loadingBack: {
    position: 'absolute',
    top: 14,
    left: 16,
  },
  loadingHeroText: {
    paddingHorizontal: 4,
    gap: 8,
  },
  loadingSearch: {
    paddingHorizontal: 20,
    paddingTop: 12,
  },
  loadingGrid: {
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 20,
    paddingTop: 16,
  },
  hero: {
    minHeight: 340,
    justifyContent: 'flex-end',
    backgroundColor: colors.panel,
  },
  topFade: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 140,
  },
  topBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 16,
    flexDirection: 'row',
  },
  iconButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(8,8,11,0.55)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  heroContent: {
    paddingHorizontal: 20,
    paddingBottom: 16,
    gap: 5,
  },
  icon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(233,182,76,0.1)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(233,182,76,0.3)',
    marginBottom: 4,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 28,
    lineHeight: 31,
    letterSpacing: -0.2,
  },
  subtitle: {
    color: colors.gold,
    fontFamily: fonts.medium,
    fontSize: 12,
  },
  description: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 19,
    maxWidth: 340,
    marginTop: 2,
  },
  count: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 11,
    marginTop: 4,
  },
  emptyGrid: {
    width: '100%',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 32,
  },
  emptyTitle: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 18,
  },
  emptyBody: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 12,
    textAlign: 'center',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 20,
    paddingTop: 16,
  },
  search: { marginHorizontal: 20, marginTop: 10, maxWidth: 550 },
});
