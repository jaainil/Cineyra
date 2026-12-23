import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Chip } from '@/components/ui/chip';
import { DiscoveryBackButton, DiscoveryHeading, discoveryStyles } from '@/components/ui/discovery-screen';
import { EmptyState } from '@/components/ui/empty-state';
import { PressScale } from '@/components/ui/press-scale';
import { Skeleton } from '@/components/ui/skeleton';
import { colors, fonts, posterUrl, radius, spacing, touchTarget } from '@/constants/tokens';
import { useApi } from '@/hooks/use-api';
import { countdownTone, getReleaseStatus } from '@/lib/release';
import type { MovieSummary } from '@/types/movie';

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

type CalendarItem = Pick<MovieSummary, 'id' | 'title' | 'posterPath' | 'releaseDate'> & {
  season?: number;
  voteAverage?: number;
  popularity?: number;
};

function toKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function monthBounds(cursor: Date) {
  const from = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const to = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0);
  return { from: toKey(from), to: toKey(to) };
}

function buildCells(cursor: Date) {
  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const firstWeekday = new Date(year, month, 1).getDay();
  const days = new Date(year, month + 1, 0).getDate();
  const cells: (Date | null)[] = [];

  for (let i = 0; i < firstWeekday; i += 1) cells.push(null);
  for (let day = 1; day <= days; day += 1) cells.push(new Date(year, month, day));
  while (cells.length % 7 !== 0) cells.push(null);

  return cells;
}

export default function CalendarScreen() {
  const params = useLocalSearchParams<{ month?: string }>();
  const initial = params.month ? new Date(`${params.month}-01T00:00:00`) : new Date();
  const [cursor, setCursor] = useState(
    Number.isNaN(initial.getTime()) ? new Date() : initial
  );
  const today = new Date();
  const [selected, setSelected] = useState(() => params.month ? monthBounds(cursor).from : toKey(today));
  const [filter, setFilter] = useState<'all' | 'movie' | 'tv'>('all');
  const [timing, setTiming] = useState<'all' | 'released' | 'scheduled' | 'announced'>('all');
  const { from, to } = monthBounds(cursor);
  const query = useApi<{ items: MovieSummary[]; seasons: CalendarItem[] | null }>(
    `/api/movies/calendar?from=${from}&to=${to}`
  );
  const [refreshing, setRefreshing] = useState(false);

  const todayKey = toKey(today);
  const available: CalendarItem[] = [
    ...(filter === 'tv' ? [] : query.data?.items ?? []),
    ...(filter === 'movie' ? [] : query.data?.seasons ?? []),
  ];
  const announced = available.filter((item) => !item.releaseDate);
  const items = available.filter((item) => timing !== 'announced' && (timing === 'all' || (
    !!item.releaseDate && (timing === 'scheduled' ? item.releaseDate > todayKey : item.releaseDate <= todayKey)
  ))).filter((item) => !!item.releaseDate);
  const byDate = new Map<string, CalendarItem[]>();
  for (const item of items) {
    if (!item.releaseDate) continue;
    const list = byDate.get(item.releaseDate) ?? [];
    list.push(item);
    byDate.set(item.releaseDate, list);
  }
  for (const list of byDate.values()) {
    list.sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0));
  }

  const cells = buildCells(cursor);
  // Render fixed 7-cell rows. Percentage widths round up in Yoga, which pushed
  // the seventh column onto the next row and shifted every date by one.
  const weeks: (Date | null)[][] = [];
  for (let index = 0; index < cells.length; index += 7) {
    weeks.push(cells.slice(index, index + 7));
  }
  const dayReleases = timing === 'announced' ? announced : byDate.get(selected) ?? [];
  const monthLabel = `${MONTHS[cursor.getMonth()]} ${cursor.getFullYear()}`;
  const releaseCount = timing === 'announced' ? announced.length : items.length;
  const seasonsUnavailable = filter !== 'movie' && query.data?.seasons === null;
  const onlySeasonsUnavailable = filter === 'tv' && seasonsUnavailable;
  const canShowReleases = !!query.data && !onlySeasonsUnavailable;
  const releaseLabel = (count: number) =>
    `${count} ${seasonsUnavailable ? (count === 1 ? 'movie release' : 'movie releases') : (count === 1 ? 'release' : 'releases')}`;

  function moveMonth(delta: number) {
    const next = new Date(cursor.getFullYear(), cursor.getMonth() + delta, 1);
    setCursor(next);
    const isCurrentMonth =
      next.getFullYear() === today.getFullYear() && next.getMonth() === today.getMonth();
    setSelected(isCurrentMonth ? toKey(today) : toKey(next));
  }

  function goToday() {
    setCursor(new Date(today.getFullYear(), today.getMonth(), 1));
    setSelected(toKey(today));
  }

  async function onRefresh() {
    setRefreshing(true);
    try {
      await query.refreshAndWait();
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <View style={styles.root}>
      <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
        <View style={styles.header}>
          <DiscoveryBackButton onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
          <PressScale
            accessibilityRole="button"
            accessibilityLabel="Jump to today"
            haptic="selection"
            onPress={goToday}
            style={styles.todayButton}>
            <Ionicons name="today-outline" size={16} color={colors.gold} />
            <Text style={styles.todayText}>Today</Text>
          </PressScale>
        </View>

        <ScrollView
          contentContainerStyle={styles.content}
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
          <DiscoveryHeading
            eyebrow="On the calendar"
            title="Release calendar"
            body="See when films and TV seasons are due, and which dates have yet to be announced."
          />
          <View style={styles.monthRow}>
            <PressScale
              accessibilityRole="button"
              accessibilityLabel="Previous month"
              haptic="selection"
              onPress={() => moveMonth(-1)}
              style={styles.chevron}>
              <Ionicons name="chevron-back" size={18} color={colors.text} />
            </PressScale>
            <View style={styles.monthTextWrap}>
              <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={styles.monthLabel}>{monthLabel}</Text>
              <Text style={styles.monthSub}>
                {query.isLoading ? 'Loading releases…'
                  : !query.data ? 'Releases unavailable'
                  : onlySeasonsUnavailable ? 'Season dates unavailable'
                  : `${releaseLabel(releaseCount)}${query.error ? ' · last loaded' : ''}`}
              </Text>
            </View>
            <PressScale
              accessibilityRole="button"
              accessibilityLabel="Next month"
              haptic="selection"
              onPress={() => moveMonth(1)}
              style={styles.chevron}>
              <Ionicons name="chevron-forward" size={18} color={colors.text} />
            </PressScale>
          </View>

          <View style={styles.filters}>
            <Text accessibilityRole="header" style={discoveryStyles.eyebrow}>Release type</Text>
            <View style={styles.filterOptions}>
              <Chip label="All releases" active={filter === 'all'} style={styles.chip} haptic onPress={() => setFilter('all')} />
              <Chip label="Movies" active={filter === 'movie'} style={styles.chip} haptic onPress={() => setFilter('movie')} />
              <Chip label="TV seasons" active={filter === 'tv'} style={styles.chip} haptic onPress={() => setFilter('tv')} />
            </View>
            <Text accessibilityRole="header" style={discoveryStyles.eyebrow}>Release status</Text>
            <View style={styles.filterOptions}>
              <Chip label="Any date" active={timing === 'all'} style={styles.chip} haptic onPress={() => setTiming('all')} />
              <Chip label="Released" active={timing === 'released'} style={styles.chip} haptic onPress={() => setTiming('released')} />
              <Chip label="Coming soon" active={timing === 'scheduled'} style={styles.chip} haptic onPress={() => setTiming('scheduled')} />
              <Chip label="Announced" active={timing === 'announced'} style={styles.chip} haptic onPress={() => setTiming('announced')} />
            </View>
          </View>
          {query.error ? (
            <PressScale
              accessibilityRole="button"
              accessibilityLabel="Retry loading releases"
              haptic="selection"
              onPress={query.refresh}
              style={[styles.inlineRetry, styles.errorRetry]}>
              <Ionicons name="alert-circle-outline" size={17} color={colors.danger} />
              <Text accessibilityLiveRegion="polite" style={styles.inlineRetryText}>
                {query.data ? 'Couldn’t refresh releases. Showing the last loaded dates. Tap to retry.'
                  : 'Couldn’t load releases. Tap to retry.'}
              </Text>
              <Ionicons name="refresh-outline" size={17} color={colors.danger} />
            </PressScale>
          ) : null}
          {seasonsUnavailable && !query.error ? (
            <PressScale
              accessibilityRole="button"
              accessibilityLabel="Retry loading season dates"
              haptic="selection"
              onPress={query.refresh}
              style={styles.inlineRetry}>
              <Ionicons name="alert-circle-outline" size={17} color={colors.gold} />
              <Text style={styles.inlineRetryText}>Season dates are unavailable. Tap to retry.</Text>
              <Ionicons name="refresh-outline" size={17} color={colors.gold} />
            </PressScale>
          ) : null}

          {timing !== 'announced' ? (
            <View style={styles.calendarPanel}>
              <View style={styles.weekdayRow} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                {WEEKDAYS.map((day, index) => (
                  <Text key={`${day}-${index}`} style={styles.weekday}>{day}</Text>
                ))}
              </View>

              {weeks.map((week, weekIndex) => (
                <View key={`week-${weekIndex}`} style={styles.gridRow}>
                  {week.map((date, index) => {
                    if (!date) return <View key={`empty-${weekIndex}-${index}`} style={styles.cellWrap} />;
                    const key = toKey(date);
                    const dayItems = byDate.get(key);
                    const count = dayItems?.length ?? 0;
                    const isSelected = key === selected;
                    const isToday = key === todayKey;
                    const cover = posterUrl(dayItems?.[0]?.posterPath, 'w185');

                    return (
                      <PressScale
                        key={key}
                        accessibilityRole="button"
                        accessibilityLabel={`${isToday ? 'Today, ' : ''}${date.toLocaleDateString('en-IN', {
                          weekday: 'long',
                          day: 'numeric',
                          month: 'long',
                        })}${canShowReleases ? `, ${releaseLabel(count)}` : ''}`}
                        accessibilityState={{ selected: isSelected }}
                        haptic="selection"
                        onPress={() => setSelected(key)}
                        containerStyle={styles.cellWrap}
                        style={[styles.cell, isToday && styles.cellToday, isSelected && styles.cellSelected]}>
                        {cover ? (
                          <>
                            <Image
                              source={cover}
                              style={StyleSheet.absoluteFill}
                              contentFit="cover"
                              transition={200}
                              recyclingKey={`calendar-cell:${key}`}
                            />
                            <View style={styles.cellOverlay} />
                          </>
                        ) : null}
                        <Text style={[
                          styles.cellDay,
                          (isSelected || isToday || count > 0) && styles.cellDayActive,
                          isToday && styles.cellDayToday,
                        ]}>
                          {date.getDate()}
                        </Text>
                        {dayItems?.length ? (
                          <View style={styles.cellDots}>
                            {dayItems.slice(0, 3).map((item) => (
                              <View key={`${item.id}-${item.season ?? 'movie'}`} style={styles.cellDot} />
                            ))}
                          </View>
                        ) : null}
                      </PressScale>
                    );
                  })}
                </View>
              ))}

              <View style={styles.legend}>
                <View style={styles.legendItem}>
                  <View style={styles.cellDot} />
                  <Text style={styles.legendText}>Release day</Text>
                </View>
                <View style={styles.legendItem}>
                  <View style={[styles.legendMark, styles.legendToday]} />
                  <Text style={styles.legendText}>Today</Text>
                </View>
                <View style={styles.legendItem}>
                  <View style={[styles.legendMark, styles.legendSelected]} />
                  <Text style={styles.legendText}>Selected</Text>
                </View>
              </View>
            </View>
          ) : null}

          <View style={styles.dayHeader}>
            <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={styles.dayTitle}>
              {timing === 'announced' ? 'Dates to be announced'
                : new Date(`${selected}T00:00:00`).toLocaleDateString('en-IN', {
                    weekday: 'long',
                    day: 'numeric',
                    month: 'long',
                  })}
            </Text>
            {canShowReleases ? (
              <Text style={styles.dayCount}>
                {releaseLabel(dayReleases.length)}
              </Text>
            ) : null}
          </View>

          {query.isLoading ? (
            <View
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={styles.skeletonList}>
              {[0, 1, 2].map((index) => (
                <View key={index} style={styles.skeletonRow}>
                  <Skeleton width={40} height={60} radius={7} />
                  <View style={styles.skeletonText}>
                    <Skeleton width="70%" height={12} />
                    <Skeleton width="42%" height={9} />
                  </View>
                </View>
              ))}
            </View>
          ) : !canShowReleases ? null
          : timing === 'announced' && !announced.length ? (
            <View style={styles.emptyPanel}>
              <EmptyState
                icon="calendar-outline"
                title={seasonsUnavailable ? 'No movie announcements' : 'No announcements'}
                body={seasonsUnavailable ? 'No undated movie announcements found for this selection.'
                  : 'No undated announcements found for this selection.'}
                compact
              />
            </View>
          ) : dayReleases.length ? (
            <View style={styles.releaseList}>
              {dayReleases.map((movie) => {
                const release = getReleaseStatus(movie.releaseDate);
                const urgent = countdownTone(release) === 'urgent';
                const isUpcoming = release.kind === 'upcoming';
                const pending = isUpcoming || !movie.releaseDate;
                return (
                  <PressScale
                    key={`${movie.id}-${movie.season ?? 'movie'}`}
                    accessibilityRole="button"
                    haptic="selection"
                    onPress={() => movie.season
                      ? router.push({ pathname: '/tv/[id]', params: { id: movie.id, season: movie.season } })
                      : router.push(`/movie/${movie.id}`)}
                    style={styles.releaseRow}>
                    <Image
                      source={{ uri: posterUrl(movie.posterPath, 'w185') ?? '' }}
                      style={styles.releasePoster}
                      contentFit="cover"
                      transition={200}
                      recyclingKey={`calendar:${movie.id}:${movie.season ?? 'movie'}`}
                    />
                    <View style={styles.releaseText}>
                      <Text style={styles.releaseTitle} numberOfLines={2}>
                        {movie.title}
                      </Text>
                      <View style={styles.releaseMetaRow}>
                        <Ionicons
                          name={pending ? 'time-outline' : 'checkmark-circle-outline'}
                          size={12}
                          color={pending ? (urgent ? colors.danger : colors.gold) : colors.success}
                        />
                        <Text
                          style={[
                            styles.releaseMeta,
                            pending && styles.releaseMetaUpcoming,
                            urgent && styles.releaseMetaUrgent,
                          ]}>
                          {isUpcoming
                            ? `In ${release.days} ${release.days === 1 ? 'day' : 'days'}`
                            : movie.releaseDate ? 'Released' : 'Release date to be announced'}
                        </Text>
                      </View>
                      {movie.releaseDate ? <Text style={styles.releaseDate}>{movie.releaseDate}</Text> : null}
                    </View>
                    {!!movie.voteAverage && movie.voteAverage > 0 ? (
                      <View style={styles.releaseRating}>
                        <Ionicons name="star" size={10} color={colors.gold} />
                        <Text style={styles.releaseRatingText}>
                          {movie.voteAverage.toFixed(1)}
                        </Text>
                      </View>
                    ) : null}
                  </PressScale>
                );
              })}
            </View>
          ) : (
            <View style={styles.emptyPanel}>
              <EmptyState
                icon="calendar-outline"
                title={seasonsUnavailable ? 'No movie releases on this day'
                  : releaseCount ? 'A quiet day' : 'No releases in this view'}
                body={seasonsUnavailable ? 'Season dates couldn’t be loaded.' : 'No notable releases on this day.'}
                compact
              />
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
  header: {
    width: '100%',
    maxWidth: 760,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  todayButton: {
    minHeight: touchTarget,
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.goldWash,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.goldBorder,
  },
  todayText: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 13,
  },
  content: {
    width: '100%',
    maxWidth: 760,
    alignSelf: 'center',
    gap: spacing.lg,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xxxl,
  },
  monthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    padding: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  monthTextWrap: { flex: 1, minWidth: 0, alignItems: 'center', gap: spacing.xs },
  monthLabel: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 29,
    lineHeight: 32,
    textAlign: 'center',
  },
  monthSub: { color: colors.textSecondary, fontFamily: fonts.body, fontSize: 12, textAlign: 'center' },
  chevron: {
    width: touchTarget,
    height: touchTarget,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  filters: { gap: spacing.sm },
  filterOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { minHeight: touchTarget },
  calendarPanel: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.xs,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.panelInset,
  },
  weekdayRow: {
    flexDirection: 'row',
    paddingBottom: 6,
  },
  weekday: {
    flex: 1,
    textAlign: 'center',
    color: colors.textSecondary,
    fontFamily: fonts.semibold,
    fontSize: 11,
  },
  gridRow: {
    flexDirection: 'row',
  },
  cellWrap: { flex: 1, minWidth: 0, padding: 2 },
  cell: {
    minHeight: 50,
    borderRadius: radius.sm,
    backgroundColor: colors.panel,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    alignItems: 'center',
    paddingVertical: spacing.xs,
    justifyContent: 'space-between',
  },
  cellToday: { borderColor: colors.textSecondary },
  cellSelected: { borderColor: colors.gold, backgroundColor: colors.goldTintStrong },
  cellOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.overlay,
  },
  cellDay: {
    color: colors.textSecondary,
    fontFamily: fonts.semibold,
    fontSize: 13,
  },
  cellDayActive: { color: colors.text },
  cellDayToday: { textDecorationLine: 'underline' },
  cellDots: {
    flexDirection: 'row',
    gap: 2,
  },
  cellDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.gold,
  },
  legend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  legendMark: { width: 9, height: 9, borderRadius: 2, borderWidth: 1 },
  legendToday: { borderColor: colors.textSecondary },
  legendSelected: { borderColor: colors.gold, backgroundColor: colors.goldTintStrong },
  legendText: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 11,
  },
  dayHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  dayTitle: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 26,
    lineHeight: 30,
  },
  dayCount: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 11,
  },
  releaseList: { gap: 10 },
  releaseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    padding: 9,
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  releasePoster: {
    width: 40,
    height: 60,
    borderRadius: 7,
    backgroundColor: colors.panelRaised,
  },
  releaseText: { flex: 1, minWidth: 0, gap: 3 },
  releaseTitle: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 14,
    lineHeight: 19,
  },
  releaseMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  releaseMeta: {
    flexShrink: 1,
    color: colors.success,
    fontFamily: fonts.medium,
    fontSize: 11,
  },
  releaseMetaUpcoming: {
    color: colors.gold,
  },
  releaseMetaUrgent: {
    color: colors.danger,
  },
  releaseDate: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 10.5,
  },
  releaseRating: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.goldTint,
  },
  releaseRatingText: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 10,
  },
  skeletonList: { gap: 10 },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    padding: 9,
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  skeletonText: { flex: 1, gap: 6 },
  inlineRetry: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: touchTarget,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.goldBorder,
    backgroundColor: colors.goldWash,
  },
  inlineRetryText: { flex: 1, color: colors.text, fontFamily: fonts.body, fontSize: 13, lineHeight: 18 },
  errorRetry: { backgroundColor: colors.dangerTint, borderColor: colors.danger },
  emptyPanel: {
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
});
