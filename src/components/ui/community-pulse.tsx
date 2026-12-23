import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { css, useReducedMotion } from 'react-native-reanimated';

import {
  VERDICT_COLORS,
  VIBE_COLORS,
  VIBE_OTHER_COLOR,
  colorWithAlpha,
} from '@/components/ui/community-palette';
import { CSS_EASE_OUT } from '@/constants/motion';
import { colors, fonts } from '@/constants/tokens';
import { useLayoutDimensions } from '@/hooks/use-layout-dimensions';
import {
  buildVibeSlices,
  highScoreShare,
  percentShares,
  ratingBins,
  ratingHeadline,
} from '@/lib/community-charts';
import { VERDICTS, verdictMeta } from '@/lib/verdict';
import type { CommunityStats } from '@/types/movie';

const HISTOGRAM_HEIGHT = 84;
const HISTOGRAM_MIN_BAR = 5;
const VIBE_MIN_SIZE = 19;
const VIBE_MAX_SIZE = 34;

const VERDICT_RANK = VERDICTS.map((item) => item.id);

// The charts draw once, as the card scrolls into view.
const draw = css.create({
  chart: {
    transitionProperty: ['transform', 'opacity'],
    transitionDuration: 420,
    transitionTimingFunction: CSS_EASE_OUT,
  },
});

const plural = (count: number, noun: string) =>
  `${count.toLocaleString('en-IN')} ${noun}${count === 1 ? '' : 's'}`;

/**
 * The room's read on a title, told in order: the score, how people scored it,
 * the verdict they landed on, and how it felt. Tinted by the leading verdict.
 */
export function CommunityPulse({ stats, visible = true }: {
  stats?: CommunityStats | null;
  /** Holds the charts at their baseline until the card is on screen. */
  visible?: boolean;
}) {
  const reducedMotion = useReducedMotion();
  const drawn = visible || reducedMotion;
  const { width } = useLayoutDimensions();
  const wide = width >= 720;
  const verdicts = stats?.verdicts ?? [];
  const totalVotes = verdicts.reduce((sum, item) => sum + item.count, 0);
  const ratingCount = stats?.ratingCount ?? 0;
  const reviewCount = stats?.reviewCount ?? 0;
  const average = stats?.averageRating ?? 0;
  const vibes = buildVibeSlices(stats?.vibes);

  if (!totalVotes && !vibes.length && !ratingCount) return null;

  const topCount = verdicts.reduce((best, item) => Math.max(best, item.count), 0);
  const leaders = totalVotes ? verdicts.filter((item) => item.count === topCount) : [];
  const tint = leaders.length === 1 ? VERDICT_COLORS[leaders[0].verdict] : colors.gold;
  const hasSpread = ratingBins(stats?.ratingDistribution).some((bin) => bin.count > 0);
  const counts = [
    ratingCount ? plural(ratingCount, 'rating') : null,
    reviewCount ? plural(reviewCount, 'review') : null,
  ].filter(Boolean).join(' · ');

  return (
    <View style={[styles.card, wide && styles.cardWide]}>
      <LinearGradient
        pointerEvents="none"
        colors={[colorWithAlpha(tint, 0.2), colorWithAlpha(tint, 0.05), colorWithAlpha(tint, 0)]}
        locations={[0, 0.45, 1]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0.7, y: 1 }}
        style={StyleSheet.absoluteFill}
      />

      <Text accessibilityRole="header" style={styles.title}>Community pulse</Text>

      <View style={[styles.body, wide && styles.bodyWide]}>
        {ratingCount ? (
          <View style={[styles.column, wide && styles.columnWide]}>
            <View
              accessible
              accessibilityLabel={`Average score ${average.toFixed(1)} out of 10 from ${plural(ratingCount, 'rating')}`}
              style={styles.scoreRow}>
              <Text maxFontSizeMultiplier={1.2} style={styles.score}>{average.toFixed(1)}</Text>
              <View style={styles.scoreCopy}>
                <Text style={styles.headline}>{ratingHeadline(average) ?? 'Community rating'}</Text>
                <Text style={styles.caption}>{counts}</Text>
              </View>
            </View>
            {hasSpread ? <RatingSpread distribution={stats?.ratingDistribution} tint={tint} drawn={drawn} /> : null}
          </View>
        ) : null}

        {totalVotes || vibes.length ? (
          <View style={[styles.column, wide && styles.columnWide]}>
            {totalVotes ? (
              <VerdictSplit verdicts={verdicts} leaders={leaders} totalVotes={totalVotes} drawn={drawn} />
            ) : null}
            {vibes.length ? <Vibes vibes={vibes} /> : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}

function RatingSpread({ distribution, tint, drawn }: {
  distribution?: number[];
  tint: string;
  drawn: boolean;
}) {
  const bins = ratingBins(distribution);
  const maxCount = Math.max(...bins.map((bin) => bin.count));
  const highShare = highScoreShare(distribution);
  const label = bins
    .filter((bin) => bin.count > 0)
    .map((bin) => `${bin.score} out of 10: ${plural(bin.count, 'rating')}`)
    .join(', ');

  return (
    <View style={styles.spread}>
      <View accessible accessibilityLabel={`Rating spread. ${label}`} style={styles.histogram}>
        {bins.map((bin, index) => {
          const lead = bin.count === maxCount;
          return (
            <View key={bin.score} style={styles.histColumn}>
              <Animated.View
                style={[
                  styles.histBar,
                  draw.chart,
                  { transitionDelay: index * 24 },
                  !drawn && styles.histBarFlat,
                  {
                    height: bin.count
                      ? Math.max(HISTOGRAM_MIN_BAR, Math.round((bin.count / maxCount) * HISTOGRAM_HEIGHT))
                      : 2,
                    backgroundColor: lead
                      ? tint
                      : colorWithAlpha(colors.text, bin.count ? 0.2 : 0.08),
                  },
                ]}
              />
              <Text maxFontSizeMultiplier={1.2} style={[styles.histScore, lead && styles.histScoreLead]}>
                {bin.score}
              </Text>
            </View>
          );
        })}
      </View>
      {highShare > 0 ? (
        <Text style={styles.caption}>{highShare}% scored it 8 or higher</Text>
      ) : null}
    </View>
  );
}

function VerdictSplit({
  verdicts,
  leaders,
  totalVotes,
  drawn,
}: {
  verdicts: CommunityStats['verdicts'];
  leaders: CommunityStats['verdicts'];
  totalVotes: number;
  drawn: boolean;
}) {
  const shares = percentShares(verdicts.map((item) => item.count));
  // Best verdict first, so the bar and list read from praise to pan.
  const ordered = verdicts
    .map((item, index) => ({ ...item, share: shares[index] }))
    .sort((a, b) => VERDICT_RANK.indexOf(b.verdict) - VERDICT_RANK.indexOf(a.verdict));
  const lead = leaders[0];
  let heading: ReactNode;
  if (leaders.length === 1) {
    const share = shares[verdicts.indexOf(lead)];
    heading = (
      <>
        {share}% say{' '}
        <Text style={[styles.leadName, { color: VERDICT_COLORS[lead.verdict] }]}>
          {verdictMeta(lead.verdict).label}
        </Text>
      </>
    );
  } else {
    heading = `Split between ${leaders.map((item) => verdictMeta(item.verdict).label).join(' and ')}`;
  }

  return (
    <View style={styles.group}>
      <Text style={styles.statement}>{heading}</Text>
      <Animated.View
        pointerEvents="none"
        style={[styles.bar, draw.chart, !drawn && styles.barFlat]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants">
        {ordered.filter((item) => item.count > 0).map((item) => (
          <View
            key={item.verdict}
            style={[styles.barSegment, { flex: item.count, backgroundColor: VERDICT_COLORS[item.verdict] }]}
          />
        ))}
      </Animated.View>
      <View style={styles.verdicts}>
        {ordered.map((item) => {
          const label = verdictMeta(item.verdict).label;
          return (
            <View
              key={item.verdict}
              accessible
              accessibilityLabel={`${label}, ${item.share} percent, ${plural(item.count, 'vote')} of ${totalVotes}`}
              style={[styles.verdict, !item.count && styles.muted]}>
              <View style={[styles.dot, { backgroundColor: VERDICT_COLORS[item.verdict] }]} />
              <Text style={styles.verdictLabel} numberOfLines={1}>{label}</Text>
              <Text style={styles.verdictShare}>{item.share}%</Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

/** Feelings set in type: the more often one was picked, the larger it reads. */
function Vibes({ vibes }: { vibes: ReturnType<typeof buildVibeSlices> }) {
  const shares = percentShares(vibes.map((item) => item.count));
  const top = Math.max(...vibes.map((item) => item.count));

  return (
    <View style={styles.group}>
      <Text style={styles.label}>How it felt</Text>
      <View style={styles.vibes}>
        {vibes.map((item, index) => {
          const size = Math.round(VIBE_MIN_SIZE + (item.count / top) * (VIBE_MAX_SIZE - VIBE_MIN_SIZE));
          const color = item.label === 'Other' ? VIBE_OTHER_COLOR : (VIBE_COLORS[index] ?? VIBE_OTHER_COLOR);
          return (
            <View
              key={item.label}
              accessible
              accessibilityLabel={`${item.label}, ${shares[index]} percent of vibe picks, ${plural(item.count, 'pick')}`}
              style={styles.vibe}>
              <Text
                maxFontSizeMultiplier={1.3}
                style={[styles.vibeName, { color, fontSize: size, lineHeight: Math.round(size * 1.18) }]}>
                {item.label}
              </Text>
              <Text style={styles.vibeShare}>{shares[index]}%</Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    overflow: 'hidden',
    padding: 20,
    gap: 18,
    borderRadius: 24,
    backgroundColor: colors.panel,
  },
  cardWide: { padding: 32, gap: 24 },
  title: { color: colors.textSecondary, fontFamily: fonts.semibold, fontSize: 14, lineHeight: 19 },
  body: { gap: 32 },
  bodyWide: { flexDirection: 'row', gap: 56 },
  column: { gap: 28 },
  columnWide: { flex: 1, minWidth: 0 },
  scoreRow: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  score: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 84,
    lineHeight: 88,
    letterSpacing: -2,
    includeFontPadding: false,
  },
  scoreCopy: { flex: 1, minWidth: 0, gap: 4 },
  headline: { color: colors.text, fontFamily: fonts.display, fontSize: 24, lineHeight: 27 },
  caption: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 13, lineHeight: 18 },
  spread: { gap: 12 },
  histogram: { flexDirection: 'row', alignItems: 'flex-end', gap: 5 },
  histColumn: { flex: 1, alignItems: 'center', gap: 7 },
  histBar: { width: '100%', borderRadius: 5, transformOrigin: 'bottom' },
  histBarFlat: { opacity: 0.4, transform: [{ scaleY: 0.06 }] },
  histScore: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 11,
    lineHeight: 14,
    fontVariant: ['tabular-nums'],
  },
  histScoreLead: { color: colors.text, fontFamily: fonts.bold },
  group: { gap: 14 },
  statement: { color: colors.text, fontFamily: fonts.display, fontSize: 27, lineHeight: 32 },
  leadName: { fontFamily: fonts.displayItalic },
  bar: { flexDirection: 'row', gap: 3, height: 12, transformOrigin: 'left' },
  barFlat: { opacity: 0.4, transform: [{ scaleX: 0.06 }] },
  barSegment: { height: 12, minWidth: 6, borderRadius: 6 },
  verdicts: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 10, columnGap: 24 },
  verdict: { flexBasis: '40%', flexGrow: 1, minWidth: 124, flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  verdictLabel: { flex: 1, color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 13, lineHeight: 18 },
  verdictShare: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 13,
    lineHeight: 18,
    fontVariant: ['tabular-nums'],
  },
  muted: { opacity: 0.45 },
  label: { color: colors.textSecondary, fontFamily: fonts.semibold, fontSize: 13, lineHeight: 18 },
  vibes: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 20, rowGap: 6 },
  vibe: { flexDirection: 'row', alignItems: 'baseline', gap: 5 },
  vibeName: { fontFamily: fonts.display },
  vibeShare: { color: colors.textFaint, fontFamily: fonts.medium, fontSize: 12, fontVariant: ['tabular-nums'] },
});
