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

import { EmptyState } from '@/components/ui/empty-state';
import { MovieRail } from '@/components/ui/movie-rail';
import { PressScale } from '@/components/ui/press-scale';
import { SegmentedTabs, type SegmentedTab } from '@/components/ui/segmented-tabs';
import { Skeleton } from '@/components/ui/skeleton';
import { colors, fonts, posterUrl, radius } from '@/constants/tokens';
import { useApi } from '@/hooks/use-api';
import { releaseYear } from '@/lib/format';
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

function TopBar({ topInset }: { topInset: number }) {
  return (
    <View style={[styles.topBar, { paddingTop: topInset + 8 }]}>
      <View style={styles.topBarRow}>
        <PressScale
          accessibilityRole="button"
          accessibilityLabel="Go back"
          haptic="selection"
          hitSlop={6}
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
          style={styles.iconButton}>
          <Ionicons name="arrow-back" size={19} color={colors.text} />
        </PressScale>
        <Text style={styles.topTitle}>Profile</Text>
        <View style={styles.iconPlaceholder} />
      </View>
    </View>
  );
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
        <Text style={styles.creditMeta} numberOfLines={1}>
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

function PersonSkeleton({ topInset }: { topInset: number }) {
  return (
    <View style={styles.root}>
      <View style={[styles.loading, { paddingTop: topInset + 8 }]}>
        <View style={styles.topBarRow}>
          <Skeleton width={38} height={38} radius={19} />
          <Skeleton width={74} height={11} />
          <View style={styles.iconPlaceholder} />
        </View>
        <View style={styles.identity}>
          <Skeleton width={100} height={136} radius={radius.lg} />
          <View style={[styles.identityText, { paddingTop: 10 }]}>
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
  const query = useApi<PersonDetail>(
    Number.isSafeInteger(personId) ? `/api/people/${personId}` : null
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
    if (query.isLoading) return <PersonSkeleton topInset={insets.top} />;
    return (
      <View style={styles.root}>
        <TopBar topInset={insets.top} />
        <View style={styles.center}>
          {query.error && !/not found/i.test(query.error) ? (
            <EmptyState
              icon="cloud-offline-outline"
              title="Couldn’t load this person"
              body={query.error}
              actionLabel="Retry"
              onAction={query.refresh}
            />
          ) : (
            <EmptyState
              icon="person-outline"
              title="Person not found"
              body="We could not load this filmography right now."
              actionLabel="Go back"
              onAction={() => (router.canGoBack() ? router.back() : router.replace('/'))}
            />
          )}
        </View>
      </View>
    );
  }

  const photo = posterUrl(person.profilePath, 'w342');
  const showFilters = counts.movie > 0 && counts.tv > 0;
  const sectionTitle =
    activeFilter === 'movie' ? 'Films' : activeFilter === 'tv' ? 'Series' : 'Every credit';
  const countLabel = `${visibleCredits.length} ${visibleCredits.length === 1 ? 'credit' : 'credits'}`;

  return (
    <View style={styles.root}>
      <TopBar topInset={insets.top} />
      <FlatList
        data={visibleCredits}
        keyExtractor={(credit) => `${credit.mediaType}:${credit.id}`}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 32 }]}
        showsVerticalScrollIndicator={false}
        initialNumToRender={12}
        windowSize={7}
        maxToRenderPerBatch={10}
        ItemSeparatorComponent={CreditSeparator}
        ListHeaderComponent={
          <View style={styles.header}>
            <View style={styles.identity}>
              {photo ? (
                <Image
                  source={{ uri: photo }}
                  style={styles.photo}
                  contentFit="cover"
                  transition={200}
                  recyclingKey={`person:${person.id}`}
                />
              ) : (
                <View style={[styles.photo, styles.photoFallback]}>
                  <Ionicons name="person" size={38} color={colors.textFaint} />
                </View>
              )}
              <View style={styles.identityText}>
                <Text accessibilityRole="header" style={styles.name}>{person.name}</Text>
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
                        ? `${person.birthday} – ${person.deathday}`
                        : person.birthday}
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
                    <Text style={styles.fact} numberOfLines={2}>
                      {person.placeOfBirth}
                    </Text>
                  </View>
                ) : null}
              </View>
            </View>

            {person.biography ? (
              <View style={styles.section}>
                <Text style={styles.eyebrow}>Biography</Text>
                <Text style={styles.bio} numberOfLines={expanded ? undefined : BIO_PREVIEW_LINES}>
                  {person.biography}
                </Text>
                {person.biography.length > BIO_PREVIEW_CHARS ? (
                  <PressScale
                    accessibilityRole="button"
                    accessibilityLabel={expanded ? 'Show less biography' : 'Read full biography'}
                    accessibilityState={{ expanded }}
                    haptic="selection"
                    hitSlop={8}
                    onPress={() => setExpanded((value) => !value)}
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
            ) : null}

            {knownFor.length ? (
              <View style={styles.railWrap}>
                <MovieRail
                  title="Known for"
                  eyebrow="Career highlights"
                  movies={knownFor}
                  cardWidth={120}
                />
              </View>
            ) : null}

            <View style={styles.filmographyHead}>
              <View style={styles.sectionHead}>
                <View style={styles.sectionHeadText}>
                  <Text style={styles.eyebrow}>Filmography</Text>
                  <Text accessibilityRole="header" style={styles.sectionTitle}>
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
          <View style={styles.emptyBleed}>
            <EmptyState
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
  root: { flex: 1, backgroundColor: colors.ink },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  loading: {
    flex: 1,
    paddingHorizontal: 20,
    gap: 20,
  },
  content: { paddingHorizontal: 20, paddingTop: 14 },
  header: { gap: 20, paddingBottom: 14 },
  topBar: {
    paddingHorizontal: 20,
    paddingBottom: 6,
  },
  topBarRow: {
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
  },
  identity: {
    flexDirection: 'row',
    gap: 16,
    alignItems: 'flex-start',
  },
  photo: {
    width: 100,
    height: 136,
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  photoFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  identityText: { flex: 1, gap: 6, paddingTop: 2 },
  name: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 27,
    lineHeight: 30,
  },
  knownFor: {
    color: colors.gold,
    fontFamily: fonts.medium,
    fontSize: 11.5,
    lineHeight: 15,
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
    fontSize: 11.5,
    lineHeight: 16,
    flex: 1,
  },
  section: { gap: 8 },
  eyebrow: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 9.5,
    letterSpacing: 1.6,
  },
  bio: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 13.5,
    lineHeight: 21,
  },
  moreButton: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 36,
    marginTop: -4,
    justifyContent: 'center',
  },
  more: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 12,
  },
  railWrap: { marginHorizontal: -20 },
  filmographyHead: { gap: 12 },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 12,
  },
  sectionHeadText: { gap: 2, flex: 1, minWidth: 0 },
  sectionTitle: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 20,
    lineHeight: 24,
  },
  count: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 11.5,
    paddingBottom: 4,
  },
  separator: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
  },
  creditRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 9,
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
  emptyBleed: { marginHorizontal: -20 },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 9,
  },
  skeletonRowText: { flex: 1, gap: 5 },
});
