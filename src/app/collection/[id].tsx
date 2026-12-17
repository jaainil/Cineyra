import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PosterCard } from '@/components/ui/poster-card';
import { PressScale } from '@/components/ui/press-scale';
import { DiscoveryInput } from '@/components/ui/discovery-screen';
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
  const movies = data?.movies ?? [];
  const visible = movies.filter((movie) => movie.title.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  const collection = data?.collection;
  const columns = width > 1000 ? 5 : width > 700 ? 4 : 3;
  const gap = 12;
  const horizontalPadding = 20;
  const cardWidth =
    (Math.min(width, 1100) - horizontalPadding * 2 - gap * (columns - 1)) / columns;
  const cover = posterUrl(movies[0]?.backdropPath ?? movies[0]?.posterPath, 'w780');

  if (!data) {
    return (
      <View style={styles.center}>
        {query.isLoading ? (
          <ActivityIndicator color={colors.gold} />
        ) : query.error && !/not found/i.test(query.error) ? (
          <>
            <Ionicons name="cloud-offline-outline" size={24} color={colors.danger} />
            <Text style={styles.missingText}>Couldn’t load this collection</Text>
            <Text style={styles.missingDetail}>{query.error}</Text>
            <PressScale onPress={query.refresh} style={styles.missingButton}>
              <Text style={styles.missingButtonText}>Retry</Text>
            </PressScale>
          </>
        ) : (
          <>
            <Ionicons name="albums-outline" size={24} color={colors.textFaint} />
            <Text style={styles.missingText}>Collection not found</Text>
            <PressScale
              onPress={() => (router.canGoBack() ? router.back() : router.replace('/collections'))}
              style={styles.missingButton}>
              <Text style={styles.missingButtonText}>Go back</Text>
            </PressScale>
          </>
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
              transition={400}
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
            <Text style={styles.title}>{collection?.title}</Text>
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
          {!visible.length && <Text style={styles.subtitle}>No matching titles in this selection.</Text>}
          {visible.map((movie) => (
            <PosterCard
              key={movie.id}
              movie={movie}
              width={cardWidth}
              entry={getEntry(movie.id)}
              onPress={() => router.push(`/movie/${movie.id}`)}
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
    gap: 8,
  },
  missingDetail: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 12.5,
    textAlign: 'center',
    maxWidth: 300,
  },
  missingText: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 19,
  },
  missingButton: {
    marginTop: 6,
    paddingHorizontal: 16,
    height: 40,
    borderRadius: radius.pill,
    backgroundColor: colors.panel,
    alignItems: 'center',
    justifyContent: 'center',
  },
  missingButtonText: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 12,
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
    fontSize: 10,
    marginTop: 4,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 20,
    paddingTop: 16,
  },
  search: { marginHorizontal: 20, marginTop: 10, maxWidth: 550 },
  pressed: { opacity: 0.7 },
});
