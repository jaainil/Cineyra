import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { css, useReducedMotion } from 'react-native-reanimated';

import { detailStyles } from '@/components/detail/detail-layout';
import { EmptyState } from '@/components/ui/empty-state';
import { PressScale, triggerHaptic } from '@/components/ui/press-scale';
import { Skeleton } from '@/components/ui/skeleton';
import { Swap } from '@/components/ui/swap';
import { CSS_EASE_OUT, DURATION, transitions } from '@/constants/motion';
import { colors, fonts, posterUrl, radius, touchTarget } from '@/constants/tokens';
import { useLoadReveal } from '@/hooks/use-load-reveal';
import { episodeKey, type EpisodeState, type EpisodeStore } from '@/lib/episode-store';
import { formatDate } from '@/lib/format';
import type { Episode, ShowDetail } from '@/types/tv';

/** Episodes shown before the list is expanded, so sections below stay reachable. */
const EPISODE_PREVIEW_COUNT = 5;
/** Long-running seasons can hold hundreds of episodes; reveal them in steps. */
const EPISODE_STEP = 40;

const NO_PROGRESS: EpisodeState = { logs: new Map(), loaded: false, loadError: '', saveError: '' };
const noSubscription = () => () => {};
const noProgress = () => NO_PROGRESS;

const motion = css.create({
  season: {
    transitionProperty: ['borderColor', 'backgroundColor'],
    transitionDuration: DURATION.state,
    transitionTimingFunction: CSS_EASE_OUT,
  },
  progress: {
    transitionProperty: 'width',
    transitionDuration: DURATION.enter,
    transitionTimingFunction: CSS_EASE_OUT,
  },
});

type EpisodesSectionProps = {
  showId: number;
  /** Null while signed out. */
  store: EpisodeStore | null;
  seasons: ShowDetail['seasons'];
  season: ShowDetail['seasons'][number] | undefined;
  onSeasonChange: (season: number) => void;
  posterPath: string | null;
  releaseDate: string | null;
  /** The series itself has not premiered, whatever its episode data says. */
  unreleased: boolean;
  episodes: Episode[];
  loading: boolean;
  loaded: boolean;
  error: string | null;
  onRetry: () => void;
};

/**
 * Owns the viewer's episode progress subscription, so logging an episode
 * re-renders this section (and one row) instead of the whole title screen.
 */
export const EpisodesSection = memo(function EpisodesSection({
  showId, store, seasons, season, onSeasonChange, posterPath, releaseDate, unreleased,
  episodes, loading, loaded, error, onRetry,
}: EpisodesSectionProps) {
  const progress = useSyncExternalStore(
    store?.subscribe ?? noSubscription, store?.getState ?? noProgress, noProgress,
  );
  const reducedMotion = useReducedMotion();
  const [revealed, setRevealed] = useState({ season: -1, count: EPISODE_PREVIEW_COUNT });
  // A screen lives for one viewing session; the calendar day is fixed at mount.
  const [today] = useState(() => new Date().toISOString().slice(0, 10));
  const listEntering = useLoadReveal(loading);
  const seasonNumber = season?.number ?? 0;

  const aired = useMemo(
    () => unreleased ? [] : episodes
      .filter((episode) => episode.airDate && episode.airDate <= today)
      .map((episode) => episode.number),
    [episodes, today, unreleased],
  );
  const airedSet = useMemo(() => new Set(aired), [aired]);
  const remaining = aired.filter((number) => !progress.logs.has(episodeKey(seasonNumber, number)));
  const watchedCount = aired.length - remaining.length;
  const complete = aired.length > 0 && !remaining.length;
  const canLog = !store || progress.loaded;
  const limit = revealed.season === seasonNumber ? revealed.count : EPISODE_PREVIEW_COUNT;
  const visible = episodes.slice(0, limit);
  const hiddenCount = episodes.length - visible.length;

  useEffect(() => {
    if (progress.saveError) triggerHaptic('error');
  }, [progress.saveError]);

  const toggle = useCallback((episode: number, watched: boolean) => {
    if (store) store.mark(seasonNumber, [episode], watched);
    else router.push('/sign-in');
  }, [store, seasonNumber]);

  if (!season) {
    return (
      <View style={styles.section}>
        <Text accessibilityRole="header" style={detailStyles.sectionTitle}>Episodes</Text>
        <View style={detailStyles.panel}>
          <EmptyState
            compact
            icon="tv-outline"
            title="No seasons listed"
            body="Season and episode details aren’t available for this series yet."
          />
        </View>
      </View>
    );
  }

  const status = !aired.length && (unreleased || loaded)
    ? 'No episodes have aired yet.'
    : loading
      ? 'Loading episodes…'
      : error && !loaded
        ? 'Episode details unavailable.'
        : !store
          ? 'Sign in to track episodes.'
          : progress.loadError
            ? 'Watch progress unavailable.'
            : !progress.loaded
              ? 'Loading watch progress…'
              : `${watchedCount} of ${aired.length} aired episodes watched`;

  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={detailStyles.sectionTitle}>Episodes</Text>
      {seasons.length > 1 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.seasonRail}
          contentContainerStyle={styles.seasonRow}>
          {seasons.map((item) => {
            const active = item.number === season.number;
            return (
              <PressScale
                key={item.number}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                accessibilityLabel={item.title}
                haptic="selection"
                onPress={() => onSeasonChange(item.number)}
                style={styles.seasonCard}>
                <Animated.View style={[styles.seasonPoster, motion.season, active && styles.seasonPosterActive]}>
                  {item.posterPath || posterPath ? (
                    <Image
                      source={posterUrl(item.posterPath ?? posterPath, 'w185')}
                      style={StyleSheet.absoluteFill}
                      contentFit="cover"
                      transition={reducedMotion ? 0 : 150}
                      recyclingKey={`season:${showId}:${item.number}`}
                    />
                  ) : (
                    <Ionicons name="tv-outline" size={22} color={colors.textFaint} />
                  )}
                </Animated.View>
                <Text style={[styles.seasonName, active && styles.seasonNameActive]} numberOfLines={2}>
                  {item.title}
                </Text>
              </PressScale>
            );
          })}
        </ScrollView>
      ) : null}

      <View style={styles.progressPanel}>
        <View style={styles.progressHeader}>
          <View style={styles.progressCopy}>
            <Text accessibilityRole="header" style={styles.progressTitle}>{season.title}</Text>
            <Text style={styles.hint}>{status}</Text>
            {unreleased && releaseDate ? (
              <Text style={styles.premiere}>Premieres {formatDate(releaseDate)}</Text>
            ) : null}
          </View>
          {complete && store ? (
            <View style={styles.completeBadge}>
              <Ionicons name="checkmark-circle" size={15} color={colors.gold} />
              <Text style={styles.actionText}>All caught up</Text>
            </View>
          ) : aired.length > 0 ? (
            <PressScale
              accessibilityRole="button"
              accessibilityLabel="Mark aired episodes watched"
              accessibilityState={{ disabled: !canLog }}
              haptic="light"
              disabled={!canLog}
              onPress={() => {
                if (store) store.mark(season.number, remaining, true);
                else router.push('/sign-in');
              }}
              style={[styles.action, !canLog && styles.disabled]}>
              <Ionicons name="checkmark-done-outline" size={17} color={colors.gold} />
              <Text style={styles.actionText}>Mark all watched</Text>
            </PressScale>
          ) : null}
        </View>
        {store && aired.length > 0 ? (
          <View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={styles.track}>
            <Animated.View
              style={[
                styles.trackFill,
                !reducedMotion && motion.progress,
                { width: `${Math.round((watchedCount / aired.length) * 100)}%` },
              ]}
            />
          </View>
        ) : null}
      </View>

      {progress.saveError ? (
        <Text accessibilityLiveRegion="polite" style={styles.error}>{progress.saveError}</Text>
      ) : null}
      {store && progress.loadError ? (
        <PressScale
          accessibilityRole="button"
          accessibilityLabel="Retry loading watch progress"
          haptic="selection"
          onPress={() => void store.load()}
          style={styles.retry}>
          <Ionicons name="refresh-outline" size={16} color={colors.gold} />
          <Text style={styles.actionText}>Retry loading watch progress</Text>
        </PressScale>
      ) : null}

      {loading ? (
        <View
          accessible
          accessibilityLabel="Loading episodes"
          accessibilityState={{ busy: true }}>
          {[0, 1, 2].map((index) => (
            <View key={index} style={[styles.row, index > 0 && styles.divider]}>
              <View style={styles.rowText}>
                <Skeleton width="68%" height={12} />
                <Skeleton width="34%" height={9} />
              </View>
              <Skeleton width={26} height={26} radius={13} />
            </View>
          ))}
        </View>
      ) : error && !loaded ? (
        <View style={detailStyles.panel}>
          <EmptyState
            compact
            icon="cloud-offline-outline"
            title="Couldn’t load episodes"
            body={error}
            actionLabel="Retry loading episodes"
            onAction={onRetry}
          />
        </View>
      ) : !episodes.length ? (
        <View style={detailStyles.panel}>
          <EmptyState
            compact
            icon="tv-outline"
            title="No episodes listed"
            body="Episode details for this season aren’t available yet."
          />
        </View>
      ) : (
        <Animated.View entering={listEntering}>
          {visible.map((episode, index) => (
            <EpisodeRow
              key={episode.number}
              episode={episode}
              aired={airedSet.has(episode.number)}
              // A stale catalog date must not make an old log look watched.
              watchedAt={airedSet.has(episode.number)
                ? progress.logs.get(episodeKey(season.number, episode.number)) : undefined}
              disabled={!canLog}
              divider={index > 0}
              onToggle={toggle}
            />
          ))}
        </Animated.View>
      )}

      {hiddenCount > 0 || limit > EPISODE_PREVIEW_COUNT ? (
        <PressScale
          accessibilityRole="button"
          accessibilityState={{ expanded: hiddenCount === 0 }}
          haptic="selection"
          hitSlop={6}
          onPress={() => setRevealed({
            season: season.number,
            count: hiddenCount ? limit + EPISODE_STEP : EPISODE_PREVIEW_COUNT,
          })}
          containerStyle={styles.toggleWrap}
          style={styles.toggle}>
          <Text style={styles.actionText}>
            {hiddenCount > EPISODE_STEP
              ? `Show ${EPISODE_STEP} more episodes`
              : hiddenCount
                ? `Show all ${episodes.length} episodes`
                : 'Show fewer episodes'}
          </Text>
          <Ionicons name={hiddenCount ? 'chevron-down' : 'chevron-up'} size={15} color={colors.gold} />
        </PressScale>
      ) : null}
    </View>
  );
});

const EpisodeRow = memo(function EpisodeRow({
  episode, aired, watchedAt, disabled, divider, onToggle,
}: {
  episode: Episode;
  aired: boolean;
  watchedAt: string | undefined;
  disabled: boolean;
  divider: boolean;
  onToggle: (episode: number, watched: boolean) => void;
}) {
  const content = (
    <>
      <Text style={styles.number}>{episode.number}</Text>
      <View style={styles.rowText}>
        <Text style={[styles.title, !aired && styles.titleUpcoming]}>{episode.title}</Text>
        <Text style={styles.meta}>
          {watchedAt
            ? `Watched ${formatDate(watchedAt.slice(0, 10))}`
            : episode.airDate
              ? `${aired ? '' : 'Airs '}${formatDate(episode.airDate)}`
              : 'Air date to be announced'}
          {episode.runtime ? ` · ${episode.runtime} min` : ''}
        </Text>
      </View>
    </>
  );

  // Nothing to tick yet, so no checkbox-like icon that could read as "watched".
  if (!aired) {
    return (
      <View
        accessible
        accessibilityLabel={`Episode ${episode.number}: ${episode.title}, not aired yet`}
        style={[styles.row, divider && styles.divider]}>
        {content}
      </View>
    );
  }

  return (
    <PressScale
      accessibilityRole="checkbox"
      accessibilityLabel={`Episode ${episode.number}: ${episode.title}${watchedAt ? ', watched' : ''}`}
      accessibilityState={{ checked: !!watchedAt, disabled }}
      disabled={disabled}
      haptic="selection"
      onPress={() => onToggle(episode.number, !watchedAt)}
      style={[styles.row, divider && styles.divider]}>
      {content}
      <Animated.View style={[styles.check, transitions.surface, !!watchedAt && styles.checkOn]}>
        <Swap id={watchedAt ? 'on' : 'off'}>
          {watchedAt ? <Ionicons name="checkmark" size={16} color={colors.ink} /> : null}
        </Swap>
      </Animated.View>
    </PressScale>
  );
});

const styles = StyleSheet.create({
  section: { gap: 18 },
  seasonRail: { marginHorizontal: -20 },
  seasonRow: { gap: 12, paddingHorizontal: 20 },
  seasonCard: { width: 104, gap: 8 },
  seasonPoster: {
    height: 150,
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: colors.panel,
    borderWidth: 2,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  seasonPosterActive: { borderColor: colors.text },
  seasonName: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 12, lineHeight: 16 },
  seasonNameActive: { color: colors.text, fontFamily: fonts.semibold },
  progressPanel: { gap: 16 },
  progressHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
  progressCopy: { flexGrow: 1, flexShrink: 1, flexBasis: 150, gap: 3 },
  progressTitle: { color: colors.text, fontFamily: fonts.display, fontSize: 24, lineHeight: 27 },
  hint: { color: colors.textSecondary, fontFamily: fonts.body, fontSize: 13, lineHeight: 18 },
  premiere: { color: colors.gold, fontFamily: fonts.semibold, fontSize: 13, lineHeight: 18 },
  track: { height: 4, borderRadius: 2, overflow: 'hidden', backgroundColor: colors.goldTint },
  trackFill: { height: '100%', borderRadius: 2, backgroundColor: colors.gold },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: touchTarget,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.goldTint,
  },
  actionText: { color: colors.gold, fontFamily: fonts.semibold, fontSize: 13, flexShrink: 1 },
  completeBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: touchTarget },
  disabled: { opacity: 0.5 },
  error: { color: colors.danger, fontFamily: fonts.body, fontSize: 13, lineHeight: 18 },
  retry: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: touchTarget,
    paddingHorizontal: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 72,
    paddingVertical: 14,
  },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  number: {
    minWidth: 34,
    color: colors.textFaint,
    fontFamily: fonts.display,
    fontSize: 28,
    lineHeight: 32,
    fontVariant: ['tabular-nums'],
  },
  rowText: { flex: 1, minWidth: 0, gap: 3 },
  title: { color: colors.text, fontFamily: fonts.semibold, fontSize: 15, lineHeight: 21 },
  titleUpcoming: { color: colors.textSecondary },
  meta: { color: colors.textFaint, fontFamily: fonts.body, fontSize: 12, lineHeight: 16 },
  check: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1.5,
    borderColor: colors.textFaint,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panelRaised,
  },
  checkOn: { backgroundColor: colors.gold, borderColor: colors.gold },
  toggleWrap: { alignSelf: 'center' },
  toggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: touchTarget,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: radius.md,
    backgroundColor: colors.panel,
  },
});
