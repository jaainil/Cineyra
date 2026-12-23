import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { memo, useMemo, useState } from 'react';
import {
  FlatList,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DetailBackButton, DetailUnavailable, detailStyles } from '@/components/detail/detail-layout';
import { EmptyState } from '@/components/ui/empty-state';
import { MovieRail } from '@/components/ui/movie-rail';
import { PressScale } from '@/components/ui/press-scale';
import { SegmentedTabs, type SegmentedTab } from '@/components/ui/segmented-tabs';
import { Skeleton } from '@/components/ui/skeleton';
import { colors, fonts, posterUrl, radius, touchTarget } from '@/constants/tokens';
import { useApi } from '@/hooks/use-api';
import { useLayoutDimensions } from '@/hooks/use-layout-dimensions';
import { formatDate, releaseYear } from '@/lib/format';
import type { MediaKind, PersonCredit, PersonDetail } from '@/types/movie';

type CreditFilter = 'all' | MediaKind;

const FILTERS: SegmentedTab<CreditFilter>[] = [
  { key: 'all', label: 'All' },
  { key: 'movie', label: 'Films' },
  { key: 'tv', label: 'Series' },
];

const BIO_PREVIEW_LINES = 5;
const BIO_PREVIEW_CHARS = 220;

function param(value: string | string[] | undefined) {
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
}

function CreditSeparator() {
  return <View style={styles.separator} />;
}

const CreditRow = memo(function CreditRow({ credit }: { credit: PersonCredit }) {
  const creditPoster = posterUrl(credit.posterPath, 'w185');
  const kindLabel = credit.mediaType === 'tv' ? 'Series' : 'Film';
  const yearValue = credit.releaseDate ? releaseYear(credit.releaseDate) : null;
  const year = yearValue && yearValue !== '—' ? yearValue : null;
  const role = credit.character || credit.job || credit.department;
  const meta = [
    year,
    kindLabel,
    role && role !== kindLabel ? role : null,
  ].filter(Boolean).join(' · ');

  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={`${credit.title}. ${meta}`}
      haptic="selection"
      onPress={() => router.push(`/${credit.mediaType}/${credit.id}`)}
      style={styles.creditRow}>
      {creditPoster ? (
        <Image
          source={{ uri: creditPoster }}
          style={styles.creditPoster}
          contentFit="cover"
          transition={200}
          recyclingKey={`credit:${credit.mediaType}:${credit.id}`}
        />
      ) : (
        <View style={[styles.creditPoster, styles.creditPosterFallback]}>
          <Ionicons
            name={credit.mediaType === 'tv' ? 'tv-outline' : 'film-outline'}
            size={17}
            color={colors.textFaint}
          />
        </View>
      )}
      <View style={styles.creditText}>
        <Text style={styles.creditTitle} numberOfLines={2}>
          {credit.title}
        </Text>
        <Text style={styles.creditMeta} numberOfLines={2}>
          {meta}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={15} color={colors.textFaint} />
    </PressScale>
  );
});

function renderCredit({ item }: { item: PersonCredit }) {
  return <CreditRow credit={item} />;
}

function PersonSkeleton({ topInset, wide, stacked }: { topInset: number; wide: boolean; stacked: boolean }) {
  return (
    <View style={detailStyles.root}>
      <View style={[detailStyles.frame, styles.topBar, { paddingTop: topInset + 8 }]}>
        <DetailBackButton />
      </View>
      <View
        accessible
        accessibilityLabel="Loading person details"
        accessibilityState={{ busy: true }}
        style={[detailStyles.frame, styles.header]}>
        <View style={[detailStyles.panel, styles.identity, wide && styles.identityWide, stacked && styles.identityStacked]}>
          <Skeleton width={wide ? 138 : 92} height={wide ? 186 : 124} radius={radius.md} />
          <View style={[styles.identityText, stacked && styles.identityTextStacked]}>
            <Skeleton width="90%" height={26} />
            <Skeleton width="55%" height={11} />
            <Skeleton width="70%" height={10} />
            <Skeleton width="62%" height={10} />
          </View>
        </View>
        <View style={styles.section}>
          <Skeleton width={64} height={9} />
          <Skeleton width="100%" height={12} />
          <Skeleton width="96%" height={12} />
          <Skeleton width="88%" height={12} />
          <Skeleton width="70%" height={12} />
        </View>
        <View style={styles.section}>
          <Skeleton width={90} height={9} />
          {[0, 1, 2].map((index) => (
            <View key={index} style={styles.skeletonRow}>
              <Skeleton width={42} height={63} radius={radius.sm} />
              <View style={styles.skeletonRowText}>
                <Skeleton width="72%" height={13} />
                <Skeleton width="46%" height={10} />
              </View>
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

export default function PersonScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const personId = Number(param(id));
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useLayoutDimensions();
  const wide = width >= 720;
  const stacked = !wide && fontScale >= 1.4;
  const query = useApi<PersonDetail>(
    Number.isSafeInteger(personId) && personId > 0 ? `/api/people/${personId}` : null
  );
  const [expanded, setExpanded] = useState(false);
  const [filter, setFilter] = useState<CreditFilter>('all');

  const person = query.data;
  const knownFor = useMemo<PersonCredit[]>(
    () => (person
      ? [...person.credits].sort((a, b) => b.popularity - a.popularity).slice(0, 10)
      : []),
    [person]
  );
  const counts = useMemo(() => {
    let movie = 0;
    let tv = 0;
    for (const credit of person?.credits ?? []) {
      if (credit.mediaType === 'tv') tv += 1;
      else movie += 1;
    }
    return { movie, tv };
  }, [person]);
  const activeFilter: CreditFilter =
    filter === 'movie' && counts.movie === 0 ? 'all'
      : filter === 'tv' && counts.tv === 0 ? 'all'
        : filter;
  const visibleCredits = useMemo<PersonCredit[]>(
    () => (person
      ? activeFilter === 'all'
        ? person.credits
        : person.credits.filter((credit) => credit.mediaType === activeFilter)
      : []),
    [person, activeFilter]
  );

  if (!person) {
    if (query.isLoading) return <PersonSkeleton topInset={insets.top} wide={wide} stacked={stacked} />;
    return (
      <DetailUnavailable
        error={query.error}
        onRetry={query.refresh}
        icon="person-outline"
        retryTitle="Couldn’t load this person"
        missingTitle="Person not found"
        missingBody="This person isn’t listed in the catalog."
      />
    );
  }

  const photo = posterUrl(person.profilePath, 'w342');
  const canExpandBio = person.biography.length > BIO_PREVIEW_CHARS;
  const showFilters = counts.movie > 0 && counts.tv > 0;
  const sectionTitle =
    activeFilter === 'movie' ? 'Films' : activeFilter === 'tv' ? 'Series' : 'Every credit';
  const countLabel = `${visibleCredits.length} ${visibleCredits.length === 1 ? 'credit' : 'credits'}`;

  return (
    <View style={detailStyles.root}>
      <View style={[detailStyles.frame, styles.topBar, { paddingTop: insets.top + 8 }]}>
        <DetailBackButton />
      </View>
      <FlatList
        data={visibleCredits}
        keyExtractor={(credit) => `${credit.mediaType}:${credit.id}`}
        contentContainerStyle={[detailStyles.frame, { paddingBottom: insets.bottom + 40 }]}
        showsVerticalScrollIndicator={false}
        initialNumToRender={12}
        windowSize={7}
        maxToRenderPerBatch={10}
        ItemSeparatorComponent={CreditSeparator}
        ListHeaderComponent={
          <View style={styles.header}>
            <View style={[detailStyles.panel, styles.identity, wide && styles.identityWide, stacked && styles.identityStacked]}>
              {photo ? (
                <Image
                  source={{ uri: photo }}
                  style={[styles.photo, wide && styles.photoWide]}
                  contentFit="cover"
                  transition={200}
                  recyclingKey={`person:${person.id}`}
                />
              ) : (
                <View style={[styles.photo, wide && styles.photoWide, styles.photoFallback]}>
                  <Ionicons name="person" size={38} color={colors.textFaint} />
                </View>
              )}
              <View style={[styles.identityText, stacked && styles.identityTextStacked]}>
                <Text style={detailStyles.eyebrow}>Profile</Text>
                <Text accessibilityRole="header" style={[detailStyles.heading, styles.name, wide && styles.nameWide]}>
                  {person.name}
                </Text>
                {person.knownForDepartment ? (
                  <Text style={styles.knownFor}>Known for {person.knownForDepartment}</Text>
                ) : null}
                {person.birthday ? (
                  <View style={styles.factRow}>
                    <Ionicons
                      name="calendar-outline"
                      size={13}
                      color={colors.textFaint}
                      style={styles.factIcon}
                    />
                    <Text style={styles.fact}>
                      {person.deathday
                        ? `${formatDate(person.birthday)} – ${formatDate(person.deathday)}`
                        : formatDate(person.birthday)}
                    </Text>
                  </View>
                ) : null}
                {person.placeOfBirth ? (
                  <View style={styles.factRow}>
                    <Ionicons
                      name="location-outline"
                      size={13}
                      color={colors.textFaint}
                      style={styles.factIcon}
                    />
                    <Text style={styles.fact}>
                      {person.placeOfBirth}
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>

            <View style={styles.section}>
              <Text accessibilityRole="header" style={detailStyles.sectionTitle}>Biography</Text>
              <Text
                style={detailStyles.body}
                numberOfLines={canExpandBio && !expanded ? BIO_PREVIEW_LINES : undefined}>
                {person.biography || 'No biography has been listed yet.'}
              </Text>
              {canExpandBio ? (
                <PressScale
                  accessibilityRole="button"
                  accessibilityLabel={expanded ? 'Show less biography' : 'Read full biography'}
                  accessibilityState={{ expanded }}
                  haptic="selection"
                  onPress={() => setExpanded((value) => !value)}
                  containerStyle={styles.moreWrap}
                  style={styles.moreButton}>
                  <Text style={styles.more}>{expanded ? 'Show less' : 'Read more'}</Text>
                  <Ionicons
                    name={expanded ? 'chevron-up' : 'chevron-down'}
                    size={13}
                    color={colors.gold}
                  />
                </PressScale>
              ) : null}
            </View>

            {knownFor.length ? (
              <View style={styles.railWrap}>
                <MovieRail
                  title="Known for"
                  movies={knownFor}
                  cardWidth={120}
                />
              </View>
            ) : null}

            <View style={styles.filmographyHead}>
              <View style={styles.sectionHead}>
                <View style={styles.sectionHeadText}>
                  <Text style={detailStyles.eyebrow}>Filmography</Text>
                  <Text accessibilityRole="header" style={detailStyles.sectionTitle}>
                    {sectionTitle}
                  </Text>
                </View>
                <Text style={styles.count}>{countLabel}</Text>
              </View>
              {showFilters ? (
                <SegmentedTabs tabs={FILTERS} active={activeFilter} onChange={setFilter} />
              ) : null}
            </View>
          </View>
        }
        renderItem={renderCredit}
        ListEmptyComponent={
          <View style={detailStyles.panel}>
            <EmptyState
              compact
              icon="film-outline"
              title="No credits yet"
              body="We could not find any credits for this person."
            />
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  header: { gap: 26, paddingBottom: 14 },
  topBar: { alignItems: 'flex-start', paddingBottom: 12 },
  identity: {
    flexDirection: 'row',
    gap: 16,
    alignItems: 'center',
    padding: 12,
  },
  identityWide: { padding: 22, gap: 24 },
  identityStacked: { flexDirection: 'column', alignItems: 'stretch' },
  photo: {
    flexShrink: 0,
    width: 92,
    height: 124,
    borderRadius: radius.md,
    backgroundColor: colors.panelRaised,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  photoWide: { width: 138, height: 186 },
  photoFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  identityText: { flex: 1, minWidth: 0, gap: 6 },
  identityTextStacked: { flex: 0 },
  name: { fontSize: 38, lineHeight: 40 },
  nameWide: { fontSize: 58, lineHeight: 60 },
  knownFor: {
    color: colors.textSecondary,
    fontFamily: fonts.semibold,
    fontSize: 13,
    lineHeight: 18,
  },
  factRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
  },
  factIcon: { marginTop: 1 },
  fact: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 12,
    lineHeight: 17,
    flex: 1,
  },
  section: { gap: 8, maxWidth: 680 },
  moreWrap: { alignSelf: 'flex-start' },
  moreButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: touchTarget,
    justifyContent: 'center',
  },
  more: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 12,
  },
  railWrap: { marginHorizontal: -20 },
  filmographyHead: { gap: 14, paddingTop: 14, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 12,
  },
  sectionHeadText: { gap: 2, flex: 1, minWidth: 0 },
  count: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 12,
    paddingBottom: 4,
    flexShrink: 1,
    textAlign: 'right',
  },
  separator: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
  },
  creditRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 76,
    paddingVertical: 10,
  },
  creditPoster: {
    width: 42,
    height: 63,
    borderRadius: radius.sm,
    backgroundColor: colors.panelRaised,
  },
  creditPosterFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  creditText: { flex: 1, gap: 3, minWidth: 0 },
  creditTitle: {
    color: colors.text,
    fontFamily: fonts.medium,
    fontSize: 13.5,
    lineHeight: 18,
  },
  creditMeta: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 11.5,
    lineHeight: 15,
  },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 9,
  },
  skeletonRowText: { flex: 1, gap: 5 },
});
