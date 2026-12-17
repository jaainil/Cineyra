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
import Animated, {
  FadeIn,
  FadeInDown,
  FadeInUp,
  useReducedMotion,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Chip } from '@/components/ui/chip';
import { PressScale } from '@/components/ui/press-scale';
import { Skeleton } from '@/components/ui/skeleton';
import { DURATION, EASE_OUT } from '@/constants/motion';
import { colors, fonts, posterUrl, radius } from '@/constants/tokens';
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
  const selectedItems = byDate.get(selected) ?? [];
  const monthLabel = `${MONTHS[cursor.getMonth()]} ${cursor.getFullYear()}`;
  const [monthDirection, setMonthDirection] = useState(1);
  const reducedMotion = useReducedMotion();
  const monthKey = `${cursor.getFullYear()}-${cursor.getMonth()}`;
  const monthEntering = reducedMotion
    ? FadeIn.duration(DURATION.state)
    : (monthDirection < 0 ? FadeInUp : FadeInDown).duration(DURATION.move).easing(EASE_OUT);
  const dayEntering = reducedMotion
    ? FadeIn.duration(DURATION.state)
    : FadeInDown.duration(DURATION.move).easing(EASE_OUT);

  function moveMonth(delta: number) {
    setMonthDirection(delta);
    const next = new Date(cursor.getFullYear(), cursor.getMonth() + delta, 1);
    setCursor(next);
    const isCurrentMonth =
      next.getFullYear() === today.getFullYear() && next.getMonth() === today.getMonth();
    setSelected(isCurrentMonth ? toKey(today) : toKey(next));
  }

  function goToday() {
    setMonthDirection(1);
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
      <SafeAreaView style={styles.safe} edges={['top']}>
        <View style={styles.header}>
          <PressScale
            accessibilityRole="button"
            accessibilityLabel="Go back"
            haptic="selection"
            hitSlop={4}
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
            style={styles.iconButton}>
            <Ionicons name="arrow-back" size={19} color={colors.text} />
          </PressScale>
          <Text accessibilityRole="header" style={styles.headerTitle}>Release calendar</Text>
          <PressScale
            accessibilityRole="button"
            accessibilityLabel="Jump to today"
            haptic="selection"
            hitSlop={4}
            onPress={goToday}
            style={styles.todayButton}>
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
          <View style={styles.monthRow}>
            <PressScale
              accessibilityRole="button"
              accessibilityLabel="Previous month"
              haptic="selection"
              hitSlop={5}
              onPress={() => moveMonth(-1)}
              style={styles.chevron}>
              <Ionicons name="chevron-back" size={18} color={colors.text} />
            </PressScale>
            <View style={styles.monthTextWrap}>
              <Text accessibilityRole="header" style={styles.monthLabel}>{monthLabel}</Text>
              <Text style={styles.monthSub}>
                {query.isLoading
                  ? 'Loading releases…'
                  : `${(timing === 'announced' ? announced.length : items.length)} notable ${
                    (timing === 'announced' ? announced.length : items.length) === 1 ? 'release' : 'releases'
                  }`}
              </Text>
            </View>
            <PressScale
              accessibilityRole="button"
              accessibilityLabel="Next month"
              haptic="selection"
              hitSlop={5}
              onPress={() => moveMonth(1)}
              style={styles.chevron}>
              <Ionicons name="chevron-forward" size={18} color={colors.text} />
            </PressScale>
          </View>

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginBottom: 10 }}>
            <Chip label="All releases" active={filter === 'all'} haptic onPress={() => setFilter('all')} />
            <Chip label="Movies" active={filter === 'movie'} haptic onPress={() => setFilter('movie')} />
            <Chip label="TV seasons" active={filter === 'tv'} haptic onPress={() => setFilter('tv')} />
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginBottom: 12 }}>
            <Chip label="Any date" active={timing === 'all'} haptic onPress={() => setTiming('all')} />
            <Chip label="Released" active={timing === 'released'} haptic onPress={() => setTiming('released')} />
            <Chip label="Coming soon" active={timing === 'scheduled'} haptic onPress={() => setTiming('scheduled')} />
            <Chip label="Announced" active={timing === 'announced'} haptic onPress={() => setTiming('announced')} />
          </View>
          {filter !== 'movie' && query.data?.seasons === null ? (
            <PressScale
              accessibilityRole="button"
              accessibilityLabel="Retry loading season dates"
              haptic="selection"
              hitSlop={6}
              onPress={query.refresh}
              style={styles.inlineRetry}>
              <Ionicons name="alert-circle-outline" size={14} color={colors.gold} />
              <Text style={styles.inlineRetryText}>Season dates are unavailable. Tap to retry.</Text>
            </PressScale>
          ) : null}

          {timing !== 'announced' && <Animated.View key={monthKey} entering={monthEntering}>
          <View style={styles.weekdayRow}>
            {WEEKDAYS.map((day, index) => (
              <Text key={`${day}-${index}`} style={styles.weekday}>
                {day}
              </Text>
            ))}
          </View>

          <View style={styles.grid}>
            {weeks.map((week, weekIndex) => (
              <View key={`week-${weekIndex}`} style={styles.gridRow}>
                {week.map((date, index) => {
                  if (!date) {
                    return <View key={`empty-${weekIndex}-${index}`} style={styles.cellWrap} />;
                  }
                  const key = toKey(date);
                  const dayItems = byDate.get(key) ?? [];
                  const isSelected = key === selected;
                  const isToday = key === toKey(today);
                  const cover = dayItems[0]?.posterPath;

                  return (
                    <PressScale
                      key={key}
                      accessibilityRole="button"
                      accessibilityLabel={`${date.toLocaleDateString('en-IN', {
                        weekday: 'long',
                        day: 'numeric',
                        month: 'long',
                      })}, ${dayItems.length} ${dayItems.length === 1 ? 'release' : 'releases'}`}
                      accessibilityState={{ selected: isSelected }}
                      haptic="selection"
                      onPress={() => setSelected(key)}
                      containerStyle={styles.cellWrap}>
                      <View
                        style={[
                          styles.cell,
                          isToday && styles.cellToday,
                          isSelected && styles.cellSelected,
                        ]}>
                        {cover ? (
                          <>
                            <Image
                              source={{ uri: posterUrl(cover, 'w185') ?? '' }}
                              style={StyleSheet.absoluteFill}
                              contentFit="cover"
                              transition={200}
                              recyclingKey={`calendar-cell:${key}`}
                            />
                            <View style={styles.cellOverlay} />
                          </>
                        ) : null}
                        <Text
                          style={[
                            styles.cellDay,
                            (isSelected || dayItems.length > 0) && styles.cellDayActive,
                          ]}>
                          {date.getDate()}
                        </Text>
                        {dayItems.length > 0 ? (
                          <View style={styles.cellDots}>
                            {dayItems.slice(0, 3).map((item) => (
                              <View key={`${item.id}-${item.season ?? 'movie'}`} style={styles.cellDot} />
                            ))}
                          </View>
                        ) : null}
                      </View>
                    </PressScale>
                  );
                })}
              </View>
            ))}
          </View>

          <View style={styles.legend}>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: colors.gold }]} />
              <Text style={styles.legendText}>Release day</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={[styles.legendDot, { backgroundColor: colors.textFaint }]} />
              <Text style={styles.legendText}>Today</Text>
            </View>
          </View>

          <Animated.View key={`day-${selected}-${timing}`} entering={dayEntering}>
          <View style={styles.dayHeader}>
            <Text accessibilityRole="header" style={styles.dayTitle}>
              {new Date(`${selected}T00:00:00`).toLocaleDateString('en-IN', {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
              })}
            </Text>
            <Text style={styles.dayCount}>
              {selectedItems.length} {selectedItems.length === 1 ? 'release' : 'releases'}
            </Text>
          </View>
          </Animated.View>
          </Animated.View>}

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
          ) : query.error ? (
            <PressScale
              accessibilityRole="button"
              accessibilityLabel="Retry loading releases"
              haptic="selection"
              hitSlop={6}
              onPress={query.refresh}
              style={styles.inlineRetry}>
              <Ionicons name="alert-circle-outline" size={14} color={colors.danger} />
              <Text accessibilityLiveRegion="polite" style={styles.inlineRetryError}>
                Couldn’t load releases. Tap to retry.
              </Text>
            </PressScale>
          ) : timing === 'announced' && !announced.length ? (
            <Text style={styles.emptyText}>No undated announcements found for this selection.</Text>
          ) : (timing === 'announced' ? announced : selectedItems).length ? (
            <View style={styles.releaseList}>
              {(timing === 'announced' ? announced : selectedItems).map((movie) => {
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
                      <Text style={styles.releaseDate}>{movie.releaseDate}</Text>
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
            <View style={styles.emptyDay}>
              <Ionicons name="calendar-outline" size={20} color={colors.textFaint} />
              <Text style={styles.emptyText}>No notable releases on this day.</Text>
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
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 8,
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
  headerTitle: {
    color: colors.textSecondary,
    fontFamily: fonts.semibold,
    fontSize: 11,
    letterSpacing: 1.5,
  },
  todayButton: {
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(233,182,76,0.1)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(233,182,76,0.3)',
  },
  todayText: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 11,
  },
  content: {
    paddingHorizontal: 20,
    paddingBottom: 44,
  },
  monthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
  },
  monthTextWrap: { alignItems: 'center', gap: 1 },
  monthLabel: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 24,
    lineHeight: 27,
  },
  monthSub: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 11,
  },
  chevron: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  weekdayRow: {
    flexDirection: 'row',
    paddingBottom: 6,
  },
  weekday: {
    flex: 1,
    textAlign: 'center',
    color: colors.textFaint,
    fontFamily: fonts.semibold,
    fontSize: 10,
    letterSpacing: 0.4,
  },
  grid: {
    flexDirection: 'column',
  },
  gridRow: {
    flexDirection: 'row',
  },
  cellWrap: {
    flex: 1,
    padding: 2,
  },
  cell: {
    height: 54,
    borderRadius: 8,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    overflow: 'hidden',
    padding: 4,
    justifyContent: 'space-between',
  },
  cellToday: {
    borderColor: 'rgba(255,255,255,0.3)',
  },
  cellSelected: {
    borderColor: colors.gold,
    borderWidth: 1.5,
  },
  cellOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(8,8,11,0.52)',
  },
  cellDay: {
    color: colors.textFaint,
    fontFamily: fonts.semibold,
    fontSize: 11,
  },
  cellDayActive: {
    color: colors.text,
  },
  cellDots: {
    flexDirection: 'row',
    gap: 2,
  },
  cellDot: {
    width: 3.5,
    height: 3.5,
    borderRadius: 2,
    backgroundColor: colors.gold,
  },
  legend: {
    flexDirection: 'row',
    gap: 18,
    paddingTop: 12,
    paddingBottom: 4,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  legendDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
  },
  legendText: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 10.5,
  },
  dayHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingTop: 16,
    paddingBottom: 10,
    gap: 10,
  },
  dayTitle: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 19,
    lineHeight: 23,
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
  releaseText: { flex: 1, gap: 3 },
  releaseTitle: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 13,
    lineHeight: 16,
  },
  releaseMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  releaseMeta: {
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
    borderRadius: 999,
    backgroundColor: 'rgba(233,182,76,0.08)',
  },
  releaseRatingText: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 10,
  },
  loading: { paddingVertical: 30, alignItems: 'center' },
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
    gap: 6,
    minHeight: 36,
    paddingHorizontal: 2,
  },
  inlineRetryText: {
    color: colors.gold,
    fontFamily: fonts.body,
    fontSize: 11.5,
    flexShrink: 1,
  },
  inlineRetryError: {
    color: colors.danger,
    fontFamily: fonts.body,
    fontSize: 11.5,
    flexShrink: 1,
  },
  emptyDay: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 16,
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  emptyText: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 11.5,
  },
});
