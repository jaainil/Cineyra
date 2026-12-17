import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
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
import { Skeleton } from '@/components/ui/skeleton';
import { colors, fonts, posterUrl, radius } from '@/constants/tokens';
import { useApi } from '@/hooks/use-api';
import { releaseYear } from '@/lib/format';
import type { PersonDetail } from '@/types/movie';

function param(value: string | string[] | undefined) {
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
}

export default function PersonScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const personId = Number(param(id));
  const insets = useSafeAreaInsets();
  const query = useApi<PersonDetail>(
    Number.isSafeInteger(personId) ? `/api/people/${personId}` : null
  );
  const [expanded, setExpanded] = useState(false);

  const person = query.data;
  const knownFor = useMemo(
    () => (person ? [...person.credits]
      .filter((credit) => credit.character)
      .sort((a, b) => b.popularity - a.popularity)
      .slice(0, 10) : []),
    [person]
  );
  const knownForFilms = knownFor.filter((credit) => credit.mediaType === 'movie');
  const knownForSeries = knownFor.filter((credit) => credit.mediaType === 'tv');

  if (!person) {
    return (
      <View style={styles.root}>
        {query.isLoading ? (
          <View style={[styles.content, { paddingTop: insets.top + 8 }]}>
            <View style={styles.topBar}>
              <Skeleton width={38} height={38} radius={19} />
              <Skeleton width={92} height={11} />
              <View style={styles.iconPlaceholder} />
            </View>
            <View style={styles.identity}>
              <Skeleton width={104} height={140} radius={radius.lg} />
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
                <Skeleton key={index} width="100%" height={80} radius={radius.md} />
              ))}
            </View>
          </View>
        ) : query.error && !/not found/i.test(query.error) ? (
          <View style={styles.center}>
            <EmptyState
              icon="cloud-offline-outline"
              title="Couldn’t load this person"
              body={query.error}
              actionLabel="Retry"
              onAction={query.refresh}
            />
          </View>
        ) : (
          <View style={styles.center}>
            <EmptyState
              icon="person-outline"
              title="Person not found"
              body="We could not load this filmography right now."
              actionLabel="Go back"
              onAction={() => (router.canGoBack() ? router.back() : router.replace('/'))}
            />
          </View>
        )}
      </View>
    );
  }

  const photo = posterUrl(person.profilePath, 'w342');

  return (
    <View style={styles.root}>
      <FlatList
        data={person.credits}
        keyExtractor={(credit) => `${credit.mediaType}:${credit.id}`}
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 8, paddingBottom: 80 },
        ]}
        showsVerticalScrollIndicator={false}
        initialNumToRender={12}
        windowSize={7}
        maxToRenderPerBatch={10}
        ListHeaderComponent={
          <>
        <View style={styles.topBar}>
          <PressScale
            accessibilityRole="button"
            accessibilityLabel="Go back"
            haptic="selection"
            hitSlop={4}
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
            style={styles.iconButton}>
            <Ionicons name="arrow-back" size={19} color={colors.text} />
          </PressScale>
          <Text style={styles.topTitle}>Filmography</Text>
          <View style={styles.iconPlaceholder} />
        </View>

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
              <Ionicons name="person" size={40} color={colors.textFaint} />
            </View>
          )}
          <View style={styles.identityText}>
            <Text accessibilityRole="header" style={styles.name}>{person.name}</Text>
            {person.knownForDepartment ? (
              <Text style={styles.knownFor}>Known for {person.knownForDepartment}</Text>
            ) : null}
            {person.birthday ? (
              <View style={styles.factRow}>
                <Ionicons name="calendar-outline" size={13} color={colors.textFaint} />
                <Text style={styles.fact}>
                  {person.deathday
                    ? `${person.birthday} – ${person.deathday}`
                    : person.birthday}
                </Text>
              </View>
            ) : null}
            {person.placeOfBirth ? (
              <View style={styles.factRow}>
                <Ionicons name="location-outline" size={13} color={colors.textFaint} />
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
            <Text style={styles.bio} numberOfLines={expanded ? undefined : 6}>
              {person.biography}
            </Text>
            {person.biography.length > 320 ? (
              <PressScale
                accessibilityRole="button"
                accessibilityLabel={expanded ? 'Show less biography' : 'Read full biography'}
                accessibilityState={{ expanded }}
                haptic="selection"
                hitSlop={8}
                onPress={() => setExpanded((value) => !value)}
                style={styles.moreButton}>
                <Text style={styles.more}>{expanded ? 'Show less' : 'Read more'}</Text>
              </PressScale>
            ) : null}
          </View>
        ) : null}

        {knownForFilms.length ? (
          <View style={styles.railWrap}>
            <MovieRail
              title="Known for"
              eyebrow="The roles people remember"
              movies={knownForFilms}
              cardWidth={120}
            />
          </View>
        ) : null}
        {knownForSeries.length ? (
          <View style={styles.railWrap}>
            <MovieRail
              title="Known for series"
              eyebrow="The roles people remember"
              movies={knownForSeries}
              mediaType="tv"
              cardWidth={120}
            />
          </View>
        ) : null}

        <View style={styles.section}>
          <View style={styles.sectionHead}>
            <View style={styles.sectionHeadText}>
              <Text style={styles.eyebrow}>Filmography</Text>
              <Text style={styles.sectionTitle}>Every credit</Text>
            </View>
            <Text style={styles.count}>{person.credits.length}</Text>
          </View>
        </View>
          </>
        }
        renderItem={({ item: credit }) => {
          const creditPoster = posterUrl(credit.posterPath, 'w185');
          const role = credit.character || credit.job || credit.department || 'Film';
          return (
                  <PressScale
                    accessibilityRole="button"
                    accessibilityLabel={`${credit.title}. ${role}`}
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
                        <Ionicons name="film-outline" size={18} color={colors.textFaint} />
                      </View>
                    )}
                    <View style={styles.creditText}>
                      <Text style={styles.creditTitle} numberOfLines={2}>
                        {credit.title}
                      </Text>
                      <Text style={styles.creditMeta} numberOfLines={1}>
                        {[releaseYear(credit.releaseDate), role].filter(Boolean).join(' · ')}
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={16} color={colors.textFaint} />
                  </PressScale>
          );
        }}
        ListEmptyComponent={
          <EmptyState
            icon="film-outline"
            title="No credits yet"
            body="We could not find any films for this person."
          />
        }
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
  content: { paddingHorizontal: 20, gap: 18 },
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
  },
  identity: {
    flexDirection: 'row',
    gap: 16,
    alignItems: 'flex-start',
  },
  photo: {
    width: 92,
    height: 124,
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
  },
  photoFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  identityText: { flex: 1, gap: 6, paddingTop: 2 },
  name: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 26,
    lineHeight: 29,
  },
  knownFor: {
    color: colors.gold,
    fontFamily: fonts.medium,
    fontSize: 11,
  },
  factRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  fact: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 10.5,
    flex: 1,
  },
  section: { gap: 10 },
  eyebrow: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 9.5,
    letterSpacing: 1.6,
  },
  bio: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 20,
  },
  moreButton: {
    alignSelf: 'flex-start',
    minHeight: 32,
    justifyContent: 'center',
  },
  more: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 11.5,
  },
  railWrap: { marginHorizontal: -20 },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
  },
  sectionHeadText: { gap: 2 },
  sectionTitle: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 20,
    lineHeight: 24,
  },
  count: {
    color: colors.textFaint,
    fontFamily: fonts.semibold,
    fontSize: 11,
    paddingBottom: 4,
  },
  creditList: { gap: 10 },
  creditRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 8,
    borderRadius: radius.md,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  creditPoster: {
    width: 40,
    height: 58,
    borderRadius: 8,
    backgroundColor: colors.panelRaised,
  },
  creditPosterFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  creditText: { flex: 1, gap: 3 },
  creditTitle: {
    color: colors.text,
    fontFamily: fonts.medium,
    fontSize: 13,
    lineHeight: 16,
  },
  creditMeta: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 10.5,
  },
});
