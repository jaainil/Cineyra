import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/ui/avatar';
import { EmptyState } from '@/components/ui/empty-state';
import { MovieRail } from '@/components/ui/movie-rail';
import { PressScale } from '@/components/ui/press-scale';
import { ReviewCard } from '@/components/ui/review-card';
import { SectionHeader } from '@/components/ui/section-header';
import { Skeleton } from '@/components/ui/skeleton';
import { INDUSTRY_BY_KEY } from '@/constants/industries';
import { colors, fonts, posterUrl, radius } from '@/constants/tokens';
import { isNotFoundMessage, useApi } from '@/hooks/use-api';
import { useAuth } from '@/lib/auth-context';
import { formatWatchTime } from '@/lib/format';
import { entryToMovie } from '@/lib/movie-utils';
import type { PublicProfile } from '@/types/movie';

function param(value: string | string[] | undefined) {
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
}

export default function UserProfileScreen() {
  const { username } = useLocalSearchParams<{ username: string }>();
  const handle = param(username);
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const query = useApi<{ profile: PublicProfile }>(
    handle ? `/api/users/${encodeURIComponent(handle)}` : null
  );
  const [refreshing, setRefreshing] = useState(false);
  const [hidden, setHidden] = useState<Set<number>>(new Set());

  const profile = query.data?.profile ?? null;
  const isMe = !!profile && profile.id === user?.id;
  const movieFavorites = useMemo(
    () => (profile?.favorites ?? [])
      .filter((entry) => entry.mediaType === 'movie')
      .map(entryToMovie),
    [profile]
  );
  const seriesFavorites = useMemo(
    () => (profile?.favorites ?? [])
      .filter((entry) => entry.mediaType === 'tv')
      .map(entryToMovie),
    [profile]
  );

  useFocusEffect(
    useCallback(() => {
      query.refresh();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [handle])
  );

  async function onRefresh() {
    setRefreshing(true);
    try {
      await query.refreshAndWait();
    } finally {
      setRefreshing(false);
    }
  }

  if (!profile) {
    const goBack = () => (router.canGoBack() ? router.back() : router.replace('/feed'));
    return query.isLoading ? (
      <View style={[styles.skeletonPage, { paddingTop: insets.top + 8 }]}>
        <View style={styles.topBar}>
          <Skeleton width={38} height={38} radius={19} />
          <Skeleton width={72} height={11} />
          <View style={styles.iconPlaceholder} />
        </View>
        <View style={styles.identity}>
          <Skeleton width={84} height={84} radius={42} />
          <Skeleton width="48%" height={22} />
          <Skeleton width="32%" height={11} />
        </View>
        <Skeleton width="100%" height={64} radius={radius.lg} />
        <Skeleton width="100%" height={120} radius={radius.lg} />
        <Skeleton width="100%" height={160} radius={radius.lg} />
      </View>
    ) : (
      <View style={styles.center}>
        {query.error && !isNotFoundMessage(query.error) ? (
          <EmptyState
            icon="cloud-offline-outline"
            title="Couldn’t load this profile"
            body={query.error}
            actionLabel="Retry"
            onAction={query.refresh}
          />
        ) : (
          <EmptyState
            icon="person-outline"
            title="Profile not found"
            body="This cinephile may have changed their username."
            actionLabel="Go back"
            onAction={goBack}
          />
        )}
      </View>
    );
  }

  const joinedDate = profile.createdAt ? new Date(profile.createdAt) : null;
  const memberSince = joinedDate && !Number.isNaN(joinedDate.getTime())
    ? joinedDate.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
    : '';

  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 8, paddingBottom: 60 },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void onRefresh()}
            tintColor={colors.gold}
            colors={[colors.gold]}
            progressBackgroundColor={colors.panel}
          />
        }>
        <View style={styles.topBar}>
          <PressScale
            accessibilityRole="button"
            accessibilityLabel="Go back"
            haptic="selection"
            hitSlop={4}
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/feed'))}
            style={styles.iconButton}>
            <Ionicons name="arrow-back" size={19} color={colors.text} />
          </PressScale>
          <Text style={styles.topTitle}>Profile</Text>
          {isMe ? (
            <PressScale
              accessibilityRole="button"
              accessibilityLabel="Edit profile"
              haptic="selection"
              hitSlop={4}
              onPress={() => router.push('/profile')}
              style={styles.iconButton}>
              <Ionicons name="create-outline" size={17} color={colors.text} />
            </PressScale>
          ) : (
            <View style={styles.iconPlaceholder} />
          )}
        </View>

        <View style={styles.identity}>
          <Avatar
            name={profile.displayName}
            seed={profile.id}
            uri={profile.avatarUrl}
            size={84}
          />
          <Text accessibilityRole="header" style={styles.name}>{profile.displayName}</Text>
          <Text style={styles.handle}>@{profile.username}</Text>
          {memberSince ? <Text style={styles.joined}>Joined {memberSince}</Text> : null}
          {profile.bio ? <Text style={styles.bio}>{profile.bio}</Text> : null}
        </View>

        <View style={styles.stats}>
          <Stat value={profile.stats.watched} label="Watched" />
          <View style={styles.divider} />
          <Stat value={profile.stats.reviews} label="Reviews" />
          <View style={styles.divider} />
          <Stat value={profile.stats.favorites} label="Favourites" accent />
        </View>

        {profile.showWatchTime !== false ? (
          <View style={styles.watchTime}>
            <View style={styles.watchTimeIcon}>
              <Ionicons name="time-outline" size={17} color={colors.gold} />
            </View>
            <View style={styles.watchTimeText}>
              <Text style={styles.watchTimeLabel}>COLLECTIVE WATCH TIME</Text>
              <Text style={styles.watchTimeValue}>{formatWatchTime(profile.stats.watchMinutes)}</Text>
            </View>
          </View>
        ) : null}

        {profile.taste ? (
          <View style={styles.taste}>
            <SectionHeader
              title="Taste"
              eyebrow={`${profile.displayName.split(' ')[0]}'s film DNA`}
            />
            <View style={styles.tasteBody}>
              <View style={styles.tasteChips}>
                {profile.taste.industries.map((key) => (
                  <View key={key} style={styles.tasteChip}>
                    <Text style={styles.tasteChipText}>
                      {INDUSTRY_BY_KEY.get(key)?.label ?? key}
                    </Text>
                  </View>
                ))}
                {profile.taste.genres.map((genre) => (
                  <View key={genre.id} style={styles.tasteChip}>
                    <Text style={styles.tasteChipText}>{genre.name}</Text>
                  </View>
                ))}
              </View>

              {profile.taste.directors.length ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.directorRow}>
                  {profile.taste.directors.map((director) => (
                    <PressScale
                      key={director.id}
                      accessibilityRole="button"
                      accessibilityLabel={`${director.name}, view filmography`}
                      haptic="selection"
                      onPress={() => router.push(`/person/${director.id}`)}
                      style={styles.directorCard}>
                      {director.profilePath ? (
                        <Image
                          source={{ uri: posterUrl(director.profilePath, 'w185') ?? '' }}
                          style={styles.directorImage}
                          contentFit="cover"
                          transition={200}
                          recyclingKey={`director:${director.id}`}
                        />
                      ) : (
                        <View style={[styles.directorImage, styles.directorFallback]}>
                          <Ionicons name="person" size={20} color={colors.textFaint} />
                        </View>
                      )}
                      <Text style={styles.directorName} numberOfLines={2}>
                        {director.name}
                      </Text>
                    </PressScale>
                  ))}
                </ScrollView>
              ) : null}
            </View>
          </View>
        ) : null}

        {movieFavorites.length ? (
          <MovieRail
            title="Favourite films"
            eyebrow={`The canon of ${profile.displayName.split(' ')[0]}`}
            movies={movieFavorites}
            cardWidth={120}
          />
        ) : null}
        {seriesFavorites.length ? (
          <MovieRail
            title="Favourite series"
            eyebrow={`The canon of ${profile.displayName.split(' ')[0]}`}
            movies={seriesFavorites}
            mediaType="tv"
            cardWidth={120}
          />
        ) : null}

        <View style={styles.reviews}>
          <SectionHeader
            title="Reviews"
            eyebrow={`${profile.stats.reviews} ${profile.stats.reviews === 1 ? 'review' : 'reviews'}`}
          />
          {profile.reviews.length ? (
            <View style={styles.reviewList}>
              {profile.stats.reviews > profile.reviews.length ? (
                <Text style={styles.showingNote}>
                  Showing {profile.reviews.length} of {profile.stats.reviews} reviews
                </Text>
              ) : null}
              {profile.reviews
                .filter((review) => !hidden.has(review.id))
                .map((review) => (
                  <ReviewCard
                    key={review.id}
                    review={review}
                    onHidden={(id) => setHidden((previous) => new Set(previous).add(id))}
                  />
                ))}
            </View>
          ) : (
            <EmptyState
              icon="chatbubble-ellipses-outline"
              title="No reviews yet"
              body={
                isMe
                  ? 'You have a voice worth hearing. Review a film you love.'
                  : 'This profile has not published any reviews yet.'
              }
              actionLabel={isMe ? 'Find a film' : undefined}
              onAction={() => router.push('/discover')}
            />
          )}
        </View>
      </ScrollView>
    </View>
  );
}

function Stat({
  value,
  label,
  accent,
}: {
  value: number;
  label: string;
  accent?: boolean;
}) {
  return (
    <View style={styles.stat}>
      <Text style={[styles.statValue, accent && styles.statValueAccent]}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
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
  skeletonPage: {
    flex: 1,
    backgroundColor: colors.ink,
    paddingHorizontal: 20,
    gap: 16,
  },
  content: { paddingHorizontal: 20, gap: 20 },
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
    alignItems: 'center',
    gap: 5,
  },
  name: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 26,
    lineHeight: 30,
    marginTop: 2,
  },
  handle: {
    color: colors.gold,
    fontFamily: fonts.medium,
    fontSize: 12,
  },
  joined: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 10.5,
  },
  bio: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
    maxWidth: 320,
    marginTop: 4,
  },
  stats: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.panel,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingVertical: 12,
  },
  stat: { flex: 1, alignItems: 'center', gap: 1 },
  statValue: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 20,
    lineHeight: 22,
  },
  statValueAccent: { color: colors.gold },
  statLabel: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 10,
  },
  divider: {
    width: StyleSheet.hairlineWidth,
    height: 22,
    backgroundColor: colors.border,
  },
  watchTime: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    padding: 12,
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  watchTimeIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(233,182,76,0.09)',
  },
  watchTimeText: { flex: 1, gap: 1 },
  watchTimeLabel: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 9.5,
    letterSpacing: 1.3,
  },
  watchTimeValue: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 20,
    lineHeight: 23,
  },
  taste: { gap: 12, marginHorizontal: -20 },
  tasteBody: { paddingHorizontal: 20, gap: 12 },
  tasteChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  tasteChip: {
    height: 28,
    paddingHorizontal: 10,
    borderRadius: radius.pill,
    justifyContent: 'center',
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  tasteChipText: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 10.5,
  },
  directorRow: { gap: 12, paddingRight: 20 },
  directorCard: { width: 72, alignItems: 'center', gap: 5 },
  directorImage: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.panel,
  },
  directorFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  directorName: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 9.5,
    textAlign: 'center',
    lineHeight: 12,
  },
  reviews: { gap: 12 },
  reviewList: { gap: 12 },
  showingNote: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 11,
    textAlign: 'center',
  },
  pressed: { opacity: 0.7 },
});
