import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  DetailBackButton,
  DetailUnavailable,
  detailPosterGrid,
  detailStyles,
} from '@/components/detail/detail-layout';
import { EmptyState } from '@/components/ui/empty-state';
import { PosterCard } from '@/components/ui/poster-card';
import { PressScale } from '@/components/ui/press-scale';
import { Skeleton } from '@/components/ui/skeleton';
import { colors, fonts, posterUrl, radius, touchTarget } from '@/constants/tokens';
import { useApi } from '@/hooks/use-api';
import { useLayoutDimensions } from '@/hooks/use-layout-dimensions';
import { countryName } from '@/lib/format';
import { useLibrary } from '@/lib/library-context';
import type { CompanyDetail } from '@/types/movie';

export default function CompanyScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const companyId = Number(id);
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useLayoutDimensions();
  const wide = width >= 720;
  const stacked = !wide && fontScale >= 1.4;
  const { columns, gap, cardWidth } = detailPosterGrid(width);
  const { getEntry } = useLibrary();
  const query = useApi<CompanyDetail>(
    Number.isSafeInteger(companyId) && companyId > 0 ? `/api/companies/${companyId}` : null
  );
  const company = query.data;
  const topBar = (
    <View style={[detailStyles.frame, styles.topBar, { paddingTop: insets.top + 8 }]}>
      <DetailBackButton />
    </View>
  );

  if (!company) {
    if (!query.isLoading) {
      return (
        <DetailUnavailable
          error={query.error}
          onRetry={query.refresh}
          icon="business-outline"
          retryTitle="Couldn’t load this studio"
          missingTitle="Studio not found"
          missingBody="This production house isn’t listed in the catalog."
        />
      );
    }
    return (
      <View style={detailStyles.root}>
        {topBar}
        <View
          accessible
          accessibilityLabel="Loading studio details"
          accessibilityState={{ busy: true }}
          style={[detailStyles.frame, styles.header]}>
          <View style={[detailStyles.panel, styles.identity, wide && styles.identityWide, stacked && styles.identityStacked]}>
            <Skeleton width={wide ? 118 : 78} height={wide ? 100 : 74} radius={radius.md} />
            <View style={[styles.identityText, stacked && styles.identityTextStacked]}>
              <Skeleton width={98} height={11} />
              <Skeleton width="86%" height={wide ? 42 : 28} />
              <Skeleton width="68%" height={12} />
            </View>
          </View>
          <Skeleton width={140} height={20} />
          <View style={[styles.skeletonGrid, { gap }]}>
            {Array.from({ length: columns }, (_, index) => (
              <Skeleton key={index} width={cardWidth} height={cardWidth * 1.5} radius={radius.md} />
            ))}
          </View>
        </View>
      </View>
    );
  }

  const logo = posterUrl(company.logoPath, 'w185');
  const origin = countryName(company.originCountry);
  const location = [origin, company.headquarters].filter(Boolean).join(' · ');
  const homepage = company.homepage;
  const filmCount = company.movies.length;

  return (
    <View style={detailStyles.root}>
      {topBar}
      <FlatList
        key={columns}
        data={company.movies}
        numColumns={columns}
        keyExtractor={(movie) => String(movie.id)}
        contentContainerStyle={[detailStyles.frame, { paddingBottom: insets.bottom + 40 }]}
        columnWrapperStyle={{ gap }}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          <View style={styles.header}>
            <View style={[detailStyles.panel, styles.identity, wide && styles.identityWide, stacked && styles.identityStacked]}>
              <View style={[styles.logoWrap, wide && styles.logoWide, !logo && styles.logoFallback]}>
                {logo ? (
                  <Image
                    source={{ uri: logo }}
                    style={styles.logo}
                    contentFit="contain"
                    transition={150}
                    recyclingKey={`company:${company.id}`}
                  />
                ) : (
                  <Ionicons name="business-outline" size={28} color={colors.textFaint} />
                )}
              </View>
              <View style={[styles.identityText, stacked && styles.identityTextStacked]}>
                <Text style={detailStyles.eyebrow}>Production house</Text>
                <Text accessibilityRole="header" style={[detailStyles.heading, styles.name, wide && styles.nameWide]}>
                  {company.name}
                </Text>
                {location ? <Text style={styles.location}>{location}</Text> : null}
                {homepage ? (
                  <PressScale
                    accessibilityRole="link"
                    accessibilityLabel="Open official website"
                    haptic="selection"
                    containerStyle={styles.websiteWrap}
                    onPress={() => {
                      if (homepage.startsWith('https://')) void WebBrowser.openBrowserAsync(homepage);
                    }}
                    style={styles.website}>
                    <Text style={styles.websiteText}>Official website</Text>
                    <Ionicons name="open-outline" size={14} color={colors.gold} />
                  </PressScale>
                ) : null}
              </View>
            </View>

            {company.description ? (
              <View style={styles.description}>
                <Text accessibilityRole="header" style={detailStyles.sectionTitle}>About the studio</Text>
                <Text style={detailStyles.body}>{company.description}</Text>
              </View>
            ) : null}

            <View style={styles.sectionHead}>
              <Text accessibilityRole="header" style={[detailStyles.sectionTitle, styles.sectionTitle]}>
                From this studio
              </Text>
              <Text style={styles.count}>{filmCount} {filmCount === 1 ? 'film' : 'films'}</Text>
            </View>
          </View>
        }
        ListEmptyComponent={
          <View style={detailStyles.panel}>
            <EmptyState
              compact
              icon="film-outline"
              title="No films listed"
              body="We could not find any films for this production house."
            />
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
  topBar: { alignItems: 'flex-start', paddingBottom: 12 },
  header: { gap: 26, paddingBottom: 14 },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 16, padding: 14 },
  identityWide: { gap: 24, padding: 22 },
  identityStacked: { flexDirection: 'column', alignItems: 'stretch' },
  logoWrap: {
    width: 78,
    height: 74,
    borderRadius: radius.md,
    backgroundColor: colors.text,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 10,
  },
  logoWide: { width: 118, height: 100 },
  logo: { width: '100%', height: '100%' },
  logoFallback: { backgroundColor: colors.panelRaised },
  identityText: { flex: 1, minWidth: 0, gap: 6 },
  identityTextStacked: { flex: 0 },
  name: { fontSize: 38, lineHeight: 40 },
  nameWide: { fontSize: 58, lineHeight: 60 },
  location: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 13, lineHeight: 18 },
  websiteWrap: { alignSelf: 'flex-start', maxWidth: '100%' },
  website: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: touchTarget },
  websiteText: { color: colors.gold, fontFamily: fonts.semibold, fontSize: 12.5, flexShrink: 1 },
  description: { gap: 8, maxWidth: 680 },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 10,
    paddingTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  sectionTitle: { flexShrink: 1 },
  count: { color: colors.textFaint, fontFamily: fonts.semibold, fontSize: 12 },
  skeletonGrid: { flexDirection: 'row' },
  gridItem: { marginBottom: 12 },
});