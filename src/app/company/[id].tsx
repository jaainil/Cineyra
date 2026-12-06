import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EmptyState } from '@/components/ui/empty-state';
import { PosterCard } from '@/components/ui/poster-card';
import { colors, fonts, posterUrl, radius, spacing } from '@/constants/tokens';
import { useApi } from '@/hooks/use-api';
import { useLibrary } from '@/lib/library-context';
import type { CompanyDetail } from '@/types/movie';

function param(value: string | string[] | undefined) {
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
}

export default function CompanyScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const companyId = Number(param(id));
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { getEntry } = useLibrary();
  const query = useApi<CompanyDetail>(
    Number.isSafeInteger(companyId) ? `/api/companies/${companyId}` : null
  );

  const company = query.data;

  if (!company) {
    return (
      <View style={styles.center}>
        {query.isLoading ? (
          <ActivityIndicator color={colors.gold} />
        ) : (
          query.error && !/not found/i.test(query.error) ? (
            <EmptyState
              icon="cloud-offline-outline"
              title="Couldn’t load this studio"
              body={query.error}
              actionLabel="Retry"
              onAction={query.refresh}
            />
          ) : (
            <EmptyState
              icon="business-outline"
              title="Studio not found"
              body="We could not load this production house right now."
              actionLabel="Go back"
              onAction={() => (router.canGoBack() ? router.back() : router.replace('/'))}
            />
          )
        )}
      </View>
    );
  }

  const columns = width > 1000 ? 5 : width > 700 ? 4 : 3;
  const gap = 12;
  const cardWidth =
    (Math.min(width, 1100) - 40 - gap * (columns - 1)) / columns;
  const logo = posterUrl(company.logoPath, 'w185');
  const meta = [company.originCountry, company.headquarters].filter(Boolean).join(' · ');

  return (
    <View style={styles.root}>
      <FlatList
        key={`company-${columns}`}
        data={company.movies}
        numColumns={columns}
        keyExtractor={(movie) => String(movie.id)}
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 8, paddingBottom: 80 },
        ]}
        columnWrapperStyle={columns > 1 ? { gap } : undefined}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          <View style={styles.header}>
            <View style={styles.topBar}>
              <Pressable
                accessibilityLabel="Go back"
                onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
                style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}>
                <Ionicons name="arrow-back" size={19} color={colors.text} />
              </Pressable>
              <Text style={styles.topTitle}>Production house</Text>
              <View style={styles.iconPlaceholder} />
            </View>

            <View style={styles.identity}>
              {logo ? (
                <View style={styles.logoWrap}>
                  <Image
                    source={{ uri: logo }}
                    style={styles.logo}
                    contentFit="contain"
                    transition={250}
                  />
                </View>
              ) : (
                <View style={[styles.logoWrap, styles.logoFallback]}>
                  <Ionicons name="business" size={28} color={colors.textFaint} />
                </View>
              )}
              <View style={styles.identityText}>
                <Text style={styles.name}>{company.name}</Text>
                {meta ? <Text style={styles.meta}>{meta}</Text> : null}
                {company.homepage ? (
                  <Pressable
                    onPress={() => {
                      // Defense in depth: the API already filters to HTTPS,
                      // but never hand a non-HTTPS scheme to the browser.
                      try {
                        if (new URL(company.homepage!).protocol === 'https:') {
                          void WebBrowser.openBrowserAsync(company.homepage!);
                        }
                      } catch {
                        // Ignore malformed homepage URLs.
                      }
                    }}
                    style={({ pressed }) => [styles.website, pressed && styles.pressed]}>
                    <Ionicons name="open-outline" size={13} color={colors.gold} />
                    <Text style={styles.websiteText}>Official website</Text>
                  </Pressable>
                ) : null}
              </View>
            </View>

            {company.description ? (
              <View style={styles.section}>
                <Text style={styles.eyebrow}>ABOUT</Text>
                <Text style={styles.description}>{company.description}</Text>
              </View>
            ) : null}

            <View style={styles.sectionHead}>
              <View style={styles.sectionHeadText}>
                <Text style={styles.eyebrow}>FILMS</Text>
                <Text style={styles.sectionTitle}>From this studio</Text>
              </View>
              <Text style={styles.count}>{company.movies.length}</Text>
            </View>
          </View>
        }
        ListEmptyComponent={
          <EmptyState
            icon="film-outline"
            title="No films listed"
            body="We could not find any films for this production house."
          />
        }
        renderItem={({ item }) => (
          <PosterCard
            movie={item}
            width={cardWidth}
            entry={getEntry(item.id)}
            onPress={() => router.push(`/movie/${item.id}`)}
          />
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  center: {
    flex: 1,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  content: { paddingHorizontal: 20 },
  header: { gap: spacing.xl, paddingBottom: spacing.xl },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  iconButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  iconPlaceholder: { width: 38 },
  topTitle: {
    color: colors.textSecondary,
    fontFamily: fonts.semibold,
    fontSize: 11,
    letterSpacing: 1.4,
    textTransform: 'uppercase',
  },
  identity: {
    flexDirection: 'row',
    gap: 16,
    alignItems: 'center',
  },
  logoWrap: {
    width: 88,
    height: 88,
    borderRadius: radius.lg,
    backgroundColor: 'rgba(255,255,255,0.92)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 10,
  },
  logo: { width: '100%', height: '100%' },
  logoFallback: { backgroundColor: colors.panel },
  identityText: { flex: 1, gap: 5 },
  name: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 28,
    lineHeight: 31,
  },
  meta: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 10.5,
  },
  website: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
  },
  websiteText: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 10.5,
  },
  section: { gap: 8 },
  eyebrow: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 9,
    letterSpacing: 1.8,
  },
  description: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 12.5,
    lineHeight: 20,
  },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
  },
  sectionHeadText: { gap: 2 },
  sectionTitle: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 27,
    lineHeight: 31,
  },
  count: {
    color: colors.textFaint,
    fontFamily: fonts.semibold,
    fontSize: 11,
    paddingBottom: 4,
  },
  pressed: { opacity: 0.7 },
});
