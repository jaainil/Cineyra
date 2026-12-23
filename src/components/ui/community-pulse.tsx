import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, Text, View } from 'react-native';
import Svg, {
  Circle,
  Defs,
  LinearGradient as SvgLinearGradient,
  Stop,
} from 'react-native-svg';

import {
  VERDICT_COLORS,
  VIBE_COLORS,
  VIBE_OTHER_COLOR,
  colorWithAlpha,
} from '@/components/ui/community-palette';
import { StarRating } from '@/components/ui/rating';
import { colors, fonts, radius } from '@/constants/tokens';
import {
  buildVibeSlices,
  highScoreShare,
  percentShares,
  ratingBins,
  ratingHeadline,
} from '@/lib/community-charts';
import { verdictMeta } from '@/lib/verdict';
import type { CommunityStats } from '@/types/movie';

const RING_SIZE = 100;
const RING_STROKE = 8;
const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const HISTOGRAM_HEIGHT = 52;
const HISTOGRAM_MIN_BAR = 4;

/**
 * The room's read on a title: average score ring, rating spread histogram,
 * verdict split and vibe profile, all in one editorial card.
 */
export function CommunityPulse({ stats }: { stats?: CommunityStats | null }) {
  const verdicts = stats?.verdicts ?? [];
  const totalVotes = verdicts.reduce((sum, item) => sum + item.count, 0);
  const ratingCount = stats?.ratingCount ?? 0;
  const averageRating = stats?.averageRating ?? 0;

  const rankedVibes = buildVibeSlices(stats?.vibes);
  const slices = rankedVibes.map((item, index) => ({
    ...item,
    color:
      item.label === 'Other'
        ? VIBE_OTHER_COLOR
        : (VIBE_COLORS[index] ?? VIBE_OTHER_COLOR),
  }));
  const totalVibePicks = slices.reduce((sum, item) => sum + item.count, 0);
  const vibeShares = percentShares(slices.map((item) => item.count));

  if (!totalVotes && !totalVibePicks && !ratingCount) return null;

  const reviewCount = stats?.reviewCount ?? 0;
  const meta = reviewCount
    ? `${reviewCount} ${reviewCount === 1 ? 'review' : 'reviews'}`
    : null;

  return (
    <View style={styles.card}>
      <LinearGradient
        pointerEvents="none"
        colors={[colors.goldWash, 'transparent']}
        start={{ x: 0, y: 0 }}
        end={{ x: 0.9, y: 0.85 }}
        style={StyleSheet.absoluteFill}
      />

      <View style={styles.header}>
        <View style={styles.titleRow}>
          <View style={styles.titleDot} />
          <Text accessibilityRole="header" style={styles.title}>
            Community pulse
          </Text>
        </View>
        {meta ? <Text style={styles.meta}>{meta}</Text> : null}
      </View>

      {ratingCount > 0 || totalVotes ? (
        <HeroSummary
          average={averageRating}
          ratingCount={ratingCount}
          verdicts={verdicts}
          totalVotes={totalVotes}
        />
      ) : null}

      {ratingCount > 0 ? (
        <RatingSpread
          distribution={stats?.ratingDistribution}
          ratingCount={ratingCount}
        />
      ) : null}

      {totalVotes ? <VerdictSplit verdicts={verdicts} totalVotes={totalVotes} /> : null}

      {totalVibePicks ? (
        <View style={styles.block}>
          <View style={styles.blockHeader}>
            <Text style={styles.blockLabel}>The vibe</Text>
            <Text style={styles.blockMeta}>Each review picks up to three</Text>
          </View>
          <View style={styles.vibeList}>
            {slices.map((item, index) => {
              const share = vibeShares[index];
              return (
                <View
                  key={item.label}
                  accessible
                  accessibilityLabel={`${item.label}, ${share} percent of vibe picks, ${item.count} ${
                    item.count === 1 ? 'pick' : 'picks'
                  }`}
                  style={styles.vibeRow}>
                  <View style={[styles.vibeDot, { backgroundColor: item.color }]} />
                  <Text style={styles.vibeLabel} numberOfLines={1}>
                    {item.label}
                  </Text>
                  <View
                    pointerEvents="none"
                    style={styles.vibeTrack}
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants">
                    <View
                      style={[
                        styles.vibeFill,
                        { width: `${share}%`, backgroundColor: item.color },
                      ]}
                    />
                  </View>
                  <Text style={styles.vibeShare}>{share}%</Text>
                </View>
              );
            })}
          </View>
        </View>
      ) : null}
    </View>
  );
}

function HeroSummary({
  average,
  ratingCount,
  verdicts,
  totalVotes,
}: {
  average: number;
  ratingCount: number;
  verdicts: CommunityStats['verdicts'];
  totalVotes: number;
}) {
  const shares = percentShares(verdicts.map((item) => item.count));
  const topCount = verdicts.reduce((best, item) => Math.max(best, item.count), 0);
  const leaders = verdicts
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => item.count === topCount);
  const lead = leaders[0];
  const leadMeta = lead ? verdictMeta(lead.item.verdict) : null;
  const leadColor = lead && leaders.length === 1 ? VERDICT_COLORS[lead.item.verdict] : colors.gold;
  const leadLabel = leaders
    .map(({ item }) => verdictMeta(item.verdict).label)
    .join(' · ');
  const leadHint = leaders.length === 1 ? leadMeta?.hint : 'Split decision';
  // Equal counts can get different rounded labels in the distribution.
  const leadShare = lead
    ? leaders.length > 1
      ? Math.round((lead.item.count / totalVotes) * 100)
      : shares[lead.index]
    : 0;
  const headline = ratingHeadline(average);

  return (
    <View style={styles.hero}>
      {ratingCount ? <ScoreRing average={average} count={ratingCount} /> : null}
      <View style={styles.heroText}>
        {lead ? (
          <>
            <Text style={styles.heroLabel}>
              {leaders.length === 1 ? 'The verdict' : 'Top verdicts'}
            </Text>
            <Text
              style={[styles.leadName, leaders.length > 1 && styles.leadNameCompact]}
              numberOfLines={2}>
              {leadLabel}
            </Text>
            <Text style={styles.leadHint}>{leadHint}</Text>
            <View style={styles.leadMetaRow}>
              <View
                style={[
                  styles.leadPill,
                  {
                    backgroundColor: colorWithAlpha(leadColor, 0.14),
                    borderColor: colorWithAlpha(leadColor, 0.42),
                  },
                ]}>
                <Text style={[styles.leadPillText, { color: leadColor }]}>
                  {leaders.length > 1 ? `${leadShare}% each` : `${leadShare}%`}
                </Text>
              </View>
              <Text style={styles.leadCount}>
                {lead.item.count} of {totalVotes} {totalVotes === 1 ? 'vote' : 'votes'}
              </Text>
            </View>
          </>
        ) : (
          <>
            <Text style={styles.heroLabel}>Average score</Text>
            <Text style={styles.leadName}>{headline ?? 'Community rating'}</Text>
            <StarRating value={average} size={13} />
            <Text style={styles.leadCount}>
              {ratingCount} {ratingCount === 1 ? 'rating' : 'ratings'}
            </Text>
          </>
        )}
      </View>
    </View>
  );
}

function ScoreRing({ average, count }: { average: number; count: number }) {
  const ratio = Math.min(Math.max(average / 10, 0), 1);
  const dash = RING_CIRCUMFERENCE * ratio;
  const center = RING_SIZE / 2;

  return (
    <View
      accessible
      accessibilityLabel={`Average score ${average.toFixed(1)} out of 10 from ${count} ${
        count === 1 ? 'rating' : 'ratings'
      }`}
      style={styles.ringWrap}>
      <View
        pointerEvents="none"
        style={StyleSheet.absoluteFill}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants">
        <Svg width={RING_SIZE} height={RING_SIZE}>
          <Defs>
            <SvgLinearGradient id="communityPulseRing" x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor={colors.goldBright} />
              <Stop offset="0.6" stopColor={colors.gold} />
              <Stop offset="1" stopColor={colors.goldDeep} />
            </SvgLinearGradient>
          </Defs>
          <Circle
            cx={center}
            cy={center}
            r={RING_RADIUS}
            stroke="rgba(246,243,234,0.08)"
            strokeWidth={RING_STROKE}
            fill="none"
          />
          {dash > 0 ? (
            <Circle
              cx={center}
              cy={center}
              r={RING_RADIUS}
              stroke="url(#communityPulseRing)"
              strokeWidth={RING_STROKE}
              strokeLinecap="round"
              strokeDasharray={`${dash} ${RING_CIRCUMFERENCE - dash}`}
              fill="none"
              transform={`rotate(-90 ${center} ${center})`}
            />
          ) : null}
        </Svg>
      </View>
      <View style={styles.ringCenter} pointerEvents="none">
        <Text maxFontSizeMultiplier={1.2} style={styles.ringScore}>
          {average.toFixed(1)}
        </Text>
        <Text style={styles.ringOutOf}>out of 10</Text>
      </View>
    </View>
  );
}

function RatingSpread({
  distribution,
  ratingCount,
}: {
  distribution?: number[];
  ratingCount: number;
}) {
  const bins = ratingBins(distribution);
  const maxCount = bins.reduce((best, bin) => Math.max(best, bin.count), 0);
  const mode = bins.reduce((best, bin) => (bin.count > best.count ? bin : best), bins[0]);
  const highShare = highScoreShare(distribution);
  const distributionLabel = bins
    .filter((bin) => bin.count > 0)
    .map((bin) => `${bin.score} out of 10: ${bin.count} ${bin.count === 1 ? 'rating' : 'ratings'}`)
    .join(', ');

  return (
    <View style={styles.block}>
      <View style={styles.blockHeader}>
        <Text style={styles.blockLabel}>Rating spread</Text>
        {mode.count > 0 ? (
          <Text style={styles.blockMeta}>Most rate it {mode.score}/10</Text>
        ) : (
          <Text style={styles.blockMeta}>
            {ratingCount} {ratingCount === 1 ? 'rating' : 'ratings'}
          </Text>
        )}
      </View>

      <View
        accessible
        accessibilityLabel={`Rating spread. ${distributionLabel}`}
        style={styles.histogramWrap}>
        <View
          pointerEvents="none"
          style={styles.histogram}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants">
          {bins.map((bin) => {
            const isLead = bin.count > 0 && bin.count === mode.count;
            const height =
              bin.count > 0 && maxCount > 0
                ? Math.max(
                    HISTOGRAM_MIN_BAR,
                    Math.round((bin.count / maxCount) * HISTOGRAM_HEIGHT)
                  )
                : 0;
            return (
              <View key={bin.score} style={styles.histColumn}>
                <View style={styles.histTrack}>
                  {height > 0 ? (
                    <View
                      style={[
                        styles.histBar,
                        { height },
                        isLead ? styles.histBarLead : styles.histBarMuted,
                      ]}
                    />
                  ) : null}
                </View>
                <Text style={[styles.histScore, isLead && styles.histScoreLead]}>
                  {bin.score}
                </Text>
              </View>
            );
          })}
        </View>
      </View>

      {highShare > 0 ? (
        <View style={styles.insightRow}>
          <Ionicons name="trending-up" size={12} color={colors.gold} />
          <Text style={styles.insightText}>
            {highShare}% scored it 8 or higher
          </Text>
        </View>
      ) : null}
    </View>
  );
}

function VerdictSplit({
  verdicts,
  totalVotes,
}: {
  verdicts: CommunityStats['verdicts'];
  totalVotes: number;
}) {
  const shares = percentShares(verdicts.map((item) => item.count));

  return (
    <View style={styles.block}>
      <View style={styles.blockHeader}>
        <Text style={styles.blockLabel}>Verdict split</Text>
        <Text style={styles.blockMeta}>
          {totalVotes} {totalVotes === 1 ? 'vote' : 'votes'}
        </Text>
      </View>

      <View
        pointerEvents="none"
        style={styles.distribution}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants">
        {verdicts
          .filter((item) => item.count > 0)
          .map((item) => (
            <View
              key={item.verdict}
              style={[
                styles.distributionSegment,
                {
                  flex: item.count,
                  backgroundColor: VERDICT_COLORS[item.verdict],
                },
              ]}
            />
          ))}
      </View>

      <View style={styles.verdictGrid}>
        {verdicts.map((item, index) => {
          const itemMeta = verdictMeta(item.verdict);
          const muted = item.count === 0;
          return (
            <View
              key={item.verdict}
              accessible
              accessibilityLabel={`${itemMeta.label}, ${shares[index]} percent, ${item.count} ${
                item.count === 1 ? 'vote' : 'votes'
              }`}
              style={[styles.verdictItem, muted && styles.muted]}>
              <View
                style={[
                  styles.verdictDot,
                  { backgroundColor: VERDICT_COLORS[item.verdict] },
                ]}
              />
              <Text style={styles.verdictLabel} numberOfLines={1}>
                {itemMeta.label}
              </Text>
              <Text style={styles.verdictCount}>{item.count}</Text>
              <Text style={styles.verdictShare}>{shares[index]}%</Text>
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
    padding: 18,
    gap: 16,
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  titleDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.gold,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 24,
    lineHeight: 28,
    letterSpacing: -0.1,
  },
  meta: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 10.5,
    letterSpacing: 0.2,
    fontVariant: ['tabular-nums'],
  },
  hero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  ringWrap: {
    width: RING_SIZE,
    height: RING_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringCenter: {
    alignItems: 'center',
    gap: 1,
  },
  ringScore: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 30,
    lineHeight: 30,
    letterSpacing: -0.4,
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
  },
  ringOutOf: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 8.5,
    letterSpacing: 0.3,
  },
  heroText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  heroLabel: {
    color: colors.textSecondary,
    fontFamily: fonts.semibold,
    fontSize: 12,
    letterSpacing: 0.1,
  },
  leadName: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 27,
    lineHeight: 30,
    letterSpacing: -0.3,
    includeFontPadding: false,
  },
  leadNameCompact: {
    fontSize: 21,
    lineHeight: 25,
  },
  leadHint: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 11.5,
    lineHeight: 16,
  },
  leadMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 7,
    marginTop: 5,
  },
  leadPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  leadPillText: {
    fontFamily: fonts.bold,
    fontSize: 10.5,
    fontVariant: ['tabular-nums'],
  },
  leadCount: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 10,
    fontVariant: ['tabular-nums'],
  },
  block: {
    gap: 12,
    paddingTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  blockHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    columnGap: 12,
    rowGap: 4,
  },
  blockLabel: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 13,
  },
  blockMeta: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 11,
  },
  histogramWrap: {
    paddingTop: 2,
  },
  histogram: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 4,
    paddingBottom: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  histColumn: {
    flex: 1,
    alignItems: 'center',
    gap: 5,
  },
  histTrack: {
    height: HISTOGRAM_HEIGHT,
    width: '100%',
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  histBar: {
    width: '100%',
    maxWidth: 18,
    borderTopLeftRadius: 4,
    borderTopRightRadius: 4,
    borderBottomLeftRadius: 1,
    borderBottomRightRadius: 1,
  },
  histBarLead: {
    backgroundColor: colors.gold,
  },
  histBarMuted: {
    backgroundColor: colors.goldBorderStrong,
  },
  histScore: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 9,
    lineHeight: 11,
    fontVariant: ['tabular-nums'],
  },
  histScoreLead: {
    color: colors.gold,
    fontFamily: fonts.bold,
  },
  insightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: -4,
  },
  insightText: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 11,
  },
  distribution: {
    flexDirection: 'row',
    gap: 3,
    height: 8,
  },
  distributionSegment: {
    height: 8,
    borderRadius: 4,
  },
  verdictGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: 9,
    columnGap: 10,
  },
  verdictItem: {
    flexBasis: '46%',
    flexGrow: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  verdictDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  verdictLabel: {
    flex: 1,
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 12,
    lineHeight: 16,
  },
  verdictCount: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 10,
    lineHeight: 16,
    fontVariant: ['tabular-nums'],
  },
  verdictShare: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 12,
    lineHeight: 16,
    fontVariant: ['tabular-nums'],
  },
  muted: { opacity: 0.38 },
  vibeList: { gap: 10 },
  vibeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  vibeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  vibeLabel: {
    flexBasis: '44%',
    flexShrink: 1,
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 12,
    lineHeight: 16,
  },
  vibeTrack: {
    flex: 1,
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
    backgroundColor: 'rgba(246,243,234,0.07)',
  },
  vibeFill: {
    height: 6,
    borderRadius: 3,
  },
  vibeShare: {
    minWidth: 34,
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 11.5,
    lineHeight: 16,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
});
