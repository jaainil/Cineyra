import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Chip } from '@/components/ui/chip';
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
    await query.refreshAndWait();
    setRefreshing(false);
  }

  return (
    <View style={styles.root}>
      <SafeAreaView style={styles.safe} edges={['top']}>
        <View style={styles.header}>
          <Pressable
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
            style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}>
            <Ionicons name="arrow-back" size={19} color={colors.text} />
          </Pressable>
          <Text style={styles.headerTitle}>Release calendar</Text>
          <Pressable
            onPress={goToday}
            style={({ pressed }) => [styles.todayButton, pressed && styles.pressed]}>
            <Text style={styles.todayText}>Today</Text>
          </Pressable>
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
            <Pressable
              onPress={() => moveMonth(-1)}
              style={({ pressed }) => [styles.chevron, pressed && styles.pressed]}>
              <Ionicons name="chevron-back" size={18} color={colors.text} />
            </Pressable>
            <View style={styles.monthTextWrap}>
              <Text style={styles.monthLabel}>{monthLabel}</Text>
              <Text style={styles.monthSub}>
                {(timing === 'announced' ? announced.length : items.length)} notable{' '}
                {(timing === 'announced' ? announced.length : items.length) === 1 ? 'release' : 'releases'}
              </Text>
            </View>
            <Pressable
              onPress={() => moveMonth(1)}
              style={({ pressed }) => [styles.chevron, pressed && styles.pressed]}>
              <Ionicons name="chevron-forward" size={18} color={colors.text} />
            </Pressable>
          </View>

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
            <Chip label="All releases" active={filter === 'all'} onPress={() => setFilter('all')} />
            <Chip label="Movies" active={filter === 'movie'} onPress={() => setFilter('movie')} />
            <Chip label="TV seasons" active={filter === 'tv'} onPress={() => setFilter('tv')} />
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
            <Chip label="Any date" active={timing === 'all'} onPress={() => setTiming('all')} />
            <Chip label="Released" active={timing === 'released'} onPress={() => setTiming('released')} />
            <Chip label="Coming soon" active={timing === 'scheduled'} onPress={() => setTiming('scheduled')} />
            <Chip label="Announced" active={timing === 'announced'} onPress={() => setTiming('announced')} />
          </View>
          {filter !== 'movie' && query.data?.seasons === null &&
            <Text style={styles.emptyText} onPress={query.refresh}>Season dates are unavailable. Tap to retry.</Text>}

          {timing !== 'announced' && <>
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
                    <Pressable
                      key={key}
                      accessibilityRole="button"
                      accessibilityLabel={`${key}, ${dayItems.length} releases`}
                      accessibilityState={{ selected: isSelected }}
                      onPress={() => setSelected(key)}
                      style={({ pressed }) => [styles.cellWrap, pressed && styles.pressed]}>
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
                    </Pressable>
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

          <View style={styles.dayHeader}>
            <Text style={styles.dayTitle}>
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
          </>}

          {query.isLoading ? (
            <View style={styles.loading}>
              <ActivityIndicator color={colors.gold} />
            </View>
          ) : query.error ? (
            <Text style={styles.emptyText} onPress={query.refresh}>Couldn’t load releases. Tap to retry.</Text>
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
                  <Pressable
                    key={`${movie.id}-${movie.season ?? 'movie'}`}
                    onPress={() => movie.season
                      ? router.push({ pathname: '/tv/[id]', params: { id: movie.id, season: movie.season } })
                      : router.push(`/movie/${movie.id}`)}
                    style={({ pressed }) => [styles.releaseRow, pressed && styles.pressed]}>
                    <Image
                      source={{ uri: posterUrl(movie.posterPath, 'w185') ?? '' }}
                      style={styles.releasePoster}
                      contentFit="cover"
                      transition={200}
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
                  </Pressable>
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
    fontSize: 10.5,
    letterSpacing: 1.5,
    textTransform: 'uppercase',
  },
  todayButton: {
    height: 32,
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
    fontSize: 10.5,
  },
  content: {
    paddingHorizontal: 20,
    paddingBottom: 50,
  },
  monthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
  },
  monthTextWrap: { alignItems: 'center', gap: 2 },
  monthLabel: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 30,
    lineHeight: 32,
  },
  monthSub: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 10,
  },
  chevron: {
    width: 36,
    height: 36,
    borderRadius: 18,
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
    fontSize: 9,
    letterSpacing: 0.5,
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
    height: 64,
    borderRadius: 8,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    overflow: 'hidden',
    padding: 5,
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
    fontSize: 10,
  },
  dayHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingTop: 20,
    paddingBottom: 12,
    gap: 10,
  },
  dayTitle: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 23,
  },
  dayCount: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 10.5,
  },
  releaseList: { gap: 10 },
  releaseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  releasePoster: {
    width: 44,
    height: 66,
    borderRadius: 7,
    backgroundColor: colors.panelRaised,
  },
  releaseText: { flex: 1, gap: 3 },
  releaseTitle: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 13,
    lineHeight: 17,
  },
  releaseMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  releaseMeta: {
    color: colors.success,
    fontFamily: fonts.medium,
    fontSize: 10.5,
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
    fontSize: 9.5,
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
    fontSize: 9.5,
  },
  loading: { paddingVertical: 30, alignItems: 'center' },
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
  pressed: { opacity: 0.7 },
});
