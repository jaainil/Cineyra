import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, { css } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PressScale } from '@/components/ui/press-scale';
import { Reveal } from '@/components/ui/reveal';
import { Skeleton } from '@/components/ui/skeleton';
import { CSS_EASE_OUT, DURATION } from '@/constants/motion';
import { colors, fonts, posterUrl, radius, spacing } from '@/constants/tokens';
import { useApi } from '@/hooks/use-api';
import type { CollectionPreview } from '@/types/movie';

const searchMotion = css.create({
  bar: {
    transitionProperty: ['borderColor', 'backgroundColor'],
    transitionDuration: DURATION.state,
    transitionTimingFunction: CSS_EASE_OUT,
  },
});

export default function CollectionsScreen() {
  const query = useApi<{ collections: CollectionPreview[] }>('/api/collections');
  const [search, setSearch] = useState('');
  const [focused, setFocused] = useState(false);

  const collections = useMemo(() => {
    const list = query.data?.collections ?? [];
    const needle = search.trim().toLowerCase();
    if (!needle) return list;
    return list.filter(
      (collection) =>
        collection.title.toLowerCase().includes(needle) ||
        collection.subtitle.toLowerCase().includes(needle) ||
        collection.description.toLowerCase().includes(needle)
    );
  }, [query.data, search]);

  return (
    <View style={styles.root}>
      <SafeAreaView style={styles.safe} edges={['top']}>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          <View style={styles.header}>
            <PressScale
              accessibilityRole="button"
              accessibilityLabel="Go back"
              haptic="selection"
              hitSlop={4}
              onPress={() => (router.canGoBack() ? router.back() : router.replace('/discover'))}
              style={styles.iconButton}>
              <Ionicons name="arrow-back" size={19} color={colors.text} />
            </PressScale>
            <View style={styles.headerText}>
              <Text style={styles.eyebrow}>Discover</Text>
              <Text accessibilityRole="header" style={styles.title}>Collections</Text>
            </View>
          </View>

          <Text style={styles.subtitle}>
            Browse themed shelves to find your next film.
          </Text>

          <Animated.View
            style={[styles.searchBar, searchMotion.bar, focused && styles.searchBarFocused]}>
            <Ionicons name="search" size={17} color={focused ? colors.gold : colors.textFaint} />
            <TextInput
              accessibilityLabel="Search collections"
              value={search}
              onChangeText={setSearch}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              placeholder="Search collections…"
              placeholderTextColor={colors.textFaint}
              selectionColor={colors.gold}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              style={styles.searchInput}
            />
            {search.length ? (
              <PressScale
                accessibilityRole="button"
                accessibilityLabel="Clear search"
                haptic="selection"
                style={styles.clearButton}
                onPress={() => setSearch('')}>
                <Ionicons name="close-circle" size={16} color={colors.textFaint} />
              </PressScale>
            ) : null}
          </Animated.View>

          {query.isLoading ? (
            <View
              accessible
              accessibilityLabel="Loading collections"
              accessibilityState={{ busy: true }}
              style={styles.loading}>
              {[0, 1, 2].map((index) => (
                <Skeleton key={index} width="100%" height={156} radius={radius.lg} />
              ))}
            </View>
          ) : collections.length ? (
            <Reveal style={styles.list}>
              {collections.map((collection) => {
                const cover = posterUrl(collection.preview[0]?.posterPath, 'w500');
                return (
                  <PressScale
                    key={collection.id}
                    accessibilityRole="button"
                    accessibilityLabel={`${collection.title}${collection.count ? `, ${collection.count} films` : ''}`}
                    haptic="selection"
                    onPress={() => router.push(`/collection/${collection.id}`)}
                    style={styles.card}>
                    {cover ? (
                      <Image
                        source={{ uri: cover }}
                        style={StyleSheet.absoluteFill}
                        contentFit="cover"
                        transition={200}
                        recyclingKey={`collection:${collection.id}`}
                      />
                    ) : null}
                    <LinearGradient
                      colors={[`${collection.colors[0]}A6`, colors.overlay, colors.ink]}
                      locations={[0, 0.55, 1]}
                      style={StyleSheet.absoluteFill}
                    />
                    <View style={styles.cardTop}>
                      <View style={styles.cardIcon}>
                        <Ionicons
                          name={collection.icon as keyof typeof Ionicons.glyphMap}
                          size={16}
                          color={colors.gold}
                        />
                      </View>
                      <View style={styles.countPill}>
                        <Text style={styles.countText}>
                          {collection.count ? `${collection.count} films` : 'Curated'}
                        </Text>
                      </View>
                    </View>
                    <View style={styles.cardBottom}>
                      <Text style={styles.cardTitle}>{collection.title}</Text>
                      <Text style={styles.cardSubtitle} numberOfLines={1}>
                        {collection.subtitle}
                      </Text>
                      <View style={styles.previewRow}>
                        {collection.preview.slice(0, 4).map((movie) => (
                          <Image
                            key={movie.id}
                            source={{ uri: posterUrl(movie.posterPath, 'w185') ?? '' }}
                            style={styles.previewPoster}
                            contentFit="cover"
                            transition={200}
                            recyclingKey={`preview:${collection.id}:${movie.id}`}
                          />
                        ))}
                      </View>
                    </View>
                    <View style={styles.arrow}>
                      <Ionicons name="arrow-forward" size={16} color={colors.ink} />
                    </View>
                  </PressScale>
                );
              })}
            </Reveal>
          ) : query.error && !query.data ? (
            <View style={styles.empty}>
              <Ionicons name="cloud-offline-outline" size={22} color={colors.danger} />
              <Text accessibilityRole="header" style={styles.emptyTitle}>Collections didn’t load</Text>
              <Text accessibilityLiveRegion="polite" style={styles.emptyBody}>{query.error}</Text>
              <PressScale
                accessibilityRole="button"
                accessibilityLabel="Retry loading collections"
                haptic="selection"
                hitSlop={4}
                onPress={query.refresh}
                style={styles.retryButton}>
                <Text style={styles.retryButtonText}>Retry</Text>
              </PressScale>
            </View>
          ) : (
            <View style={styles.empty}>
              <Ionicons name="albums-outline" size={22} color={colors.textFaint} />
              <Text accessibilityRole="header" style={styles.emptyTitle}>
                {search.trim() ? 'No matching collections' : 'No collections yet'}
              </Text>
              <Text accessibilityLiveRegion="polite" style={styles.emptyBody}>
                {search.trim() ? 'Try another word or clear your search.' : 'Check back for new shelves.'}
              </Text>
              {search.trim() ? (
                <PressScale
                  accessibilityRole="button"
                  accessibilityLabel="Clear collection filters"
                  onPress={() => setSearch('')}
                  style={styles.retryButton}>
                  <Text style={styles.retryButtonText}>Clear search</Text>
                </PressScale>
              ) : null}
            </View>
          )}
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  safe: { flex: 1 },
  content: {
    paddingHorizontal: 20,
    paddingBottom: 44,
    gap: spacing.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingTop: 6,
  },
  iconButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  headerText: { flex: 1, gap: 2 },
  eyebrow: {
    color: colors.gold,
    fontFamily: fonts.bold,
    fontSize: 10,
    letterSpacing: 1.8,
    textTransform: 'uppercase',
  },
  clearButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  title: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 38,
    lineHeight: 42,
    letterSpacing: -0.2,
  },
  subtitle: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 12.5,
    lineHeight: 18,
    maxWidth: 330,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 48,
    borderRadius: radius.md,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: 12,
  },
  searchBarFocused: {
    borderColor: colors.goldBorderStrong,
    backgroundColor: colors.goldWash,
  },
  searchInput: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 14,
    height: '100%',
    paddingVertical: 0,
  },
  list: { gap: 10, marginTop: 2 },
  card: {
    minHeight: 168,
    borderRadius: radius.lg,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.14)',
    padding: 12,
    justifyContent: 'space-between',
    backgroundColor: colors.panel,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cardIcon: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(8,8,11,0.45)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.2)',
  },
  countPill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: 'rgba(8,8,11,0.45)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  countText: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 9.5,
  },
  cardBottom: { gap: 3, paddingEnd: 34 },
  cardTitle: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 21,
    lineHeight: 23,
  },
  cardSubtitle: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 12,
  },
  previewRow: {
    flexDirection: 'row',
    gap: 5,
    marginTop: 7,
  },
  previewPoster: {
    width: 24,
    height: 36,
    borderRadius: 4,
    backgroundColor: colors.panelRaised,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.18)',
  },
  arrow: {
    position: 'absolute',
    right: 12,
    bottom: 14,
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.gold,
  },
  loading: { gap: 10, paddingVertical: 8 },
  retryButton: {
    minHeight: 44,
    paddingHorizontal: 18,
    borderRadius: radius.pill,
    backgroundColor: colors.panelRaised,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryButtonText: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 12.5,
  },
  empty: {
    alignItems: 'center',
    gap: 6,
    paddingVertical: 50,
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
  },
});
