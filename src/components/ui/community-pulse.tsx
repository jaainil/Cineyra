import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, Text, View } from 'react-native';

import {
  VERDICT_COLORS,
  VIBE_COLORS,
  VIBE_OTHER_COLOR,
  colorWithAlpha,
} from '@/components/ui/community-palette';
import { colors, fonts, radius } from '@/constants/tokens';
import { verdictMeta } from '@/lib/verdict';
import type { CommunityStats } from '@/types/movie';

const MAX_NAMED_VIBES = 5;

type VibeSlice = { label: string; count: number; color: string };

/**
 * Whole-number shares that add up to 100, using the largest-remainder method
 * so no category is lost to rounding.
 */
function percentShares(values: number[]): number[] {
  const total = values.reduce((sum, value) => sum + value, 0);
  if (total <= 0) return values.map(() => 0);

  const exact = values.map((value) => (value / total) * 100);
  const shares = exact.map(Math.floor);
  let remainder = 100 - shares.reduce((sum, value) => sum + value, 0);

  const byFraction = exact
    .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((a, b) => b.fraction - a.fraction);

  for (let step = 0; remainder > 0; step += 1) {
    shares[byFraction[step % byFraction.length].index] += 1;
    remainder -= 1;
  }

  return shares;
}

/**
 * One editorial surface for the room's verdict and its vibe profile.
 * Replaces the separate gauge and donut cards so both signals read at a glance.
 */
export function CommunityPulse({ stats }: { stats?: CommunityStats | null }) {
  const verdicts = stats?.verdicts ?? [];
  const totalVotes = verdicts.reduce((sum, item) => sum + item.count, 0);

  const rankedVibes = (stats?.vibes ?? [])
    .filter((item) => item.count > 0)
    .sort((a, b) => b.count - a.count)
    .map((item) => ({ label: item.label as string, count: item.count }));
  const slices: VibeSlice[] =
    rankedVibes.length <= MAX_NAMED_VIBES + 1
      ? rankedVibes.map((item, index) => ({
          ...item,
          color: VIBE_COLORS[index] ?? VIBE_OTHER_COLOR,
        }))
      : [
          ...rankedVibes.slice(0, MAX_NAMED_VIBES).map((item, index) => ({
            ...item,
            color: VIBE_COLORS[index],
          })),
          {
            label: 'Other',
            count: rankedVibes
              .slice(MAX_NAMED_VIBES)
              .reduce((sum, item) => sum + item.count, 0),
            color: VIBE_OTHER_COLOR,
          },
        ];
  const totalVibePicks = slices.reduce((sum, item) => sum + item.count, 0);
  const vibeShares = percentShares(slices.map((item) => item.count));

  if (!totalVotes && !totalVibePicks) return null;

  const reviewCount = stats?.reviewCount ?? 0;
  const meta = reviewCount
    ? `${reviewCount} ${reviewCount === 1 ? 'review' : 'reviews'}`
    : null;

  return (
    <View style={styles.card}>
      <LinearGradient
        pointerEvents="none"
        colors={[colorWithAlpha(colors.gold, 0.1), colorWithAlpha(colors.gold, 0)]}
        start={{ x: 0, y: 0 }}
        end={{ x: 0.9, y: 0.85 }}
        style={StyleSheet.absoluteFill}
      />

      <View style={styles.header}>
        <Text accessibilityRole="header" style={styles.title}>
          Community pulse
        </Text>
        {meta ? <Text style={styles.meta}>{meta}</Text> : null}
      </View>

      {totalVotes ? (
        <VerdictBreakdown verdicts={verdicts} totalVotes={totalVotes} />
      ) : null}

      {totalVotes && totalVibePicks ? <View style={styles.divider} /> : null}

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
                        { flex: item.count, backgroundColor: item.color },
                      ]}
                    />
                    {item.count < totalVibePicks ? (
                      <View style={{ flex: totalVibePicks - item.count }} />
                    ) : null}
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

function VerdictBreakdown({
  verdicts,
  totalVotes,
}: {
  verdicts: CommunityStats['verdicts'];
  totalVotes: number;
}) {
  const shares = percentShares(verdicts.map((item) => item.count));
  const topCount = verdicts.reduce((best, item) => Math.max(best, item.count), 0);
  const leaders = verdicts
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => item.count === topCount);
  const lead = leaders[0];
  const leadMeta = verdictMeta(lead.item.verdict);
  const leadColor = leaders.length === 1 ? VERDICT_COLORS[lead.item.verdict] : colors.gold;
  const leadLabel = leaders
    .map(({ item }) => verdictMeta(item.verdict).label)
    .join(' · ');
  const leadHint = leaders.length === 1 ? leadMeta.hint : 'Split decision';
  const leadShare = shares[lead.index];
  const leadA11y =
    leaders.length === 1
      ? `${leadLabel} leads with ${leadShare} percent, ${lead.item.count} of ${totalVotes} ${
          totalVotes === 1 ? 'vote' : 'votes'
        }.`
      : `${leadLabel} are tied at the top with ${leadShare} percent each, ${lead.item.count} of ${totalVotes} ${
          totalVotes === 1 ? 'vote' : 'votes'
        }.`;

  return (
    <View style={styles.block}>
      <View
        accessible
        accessibilityLabel={leadA11y}
        style={styles.leadRow}>
        <View style={styles.leadText}>
          <Text style={styles.blockLabel}>
            {leaders.length === 1 ? 'The verdict' : 'Top verdicts'}
          </Text>
          <Text
            style={[styles.leadName, leaders.length > 1 && styles.leadNameCompact]}
            numberOfLines={2}>
            {leadLabel}
          </Text>
          <Text style={styles.leadHint}>{leadHint}</Text>
        </View>
        <View style={styles.leadScore}>
          <Text
            maxFontSizeMultiplier={1.2}
            style={[styles.leadShare, { color: leadColor }]}>
            {leadShare}
            <Text style={styles.leadShareMark}>%</Text>
          </Text>
          <Text style={styles.leadCount}>
            {lead.item.count} of {totalVotes} {totalVotes === 1 ? 'vote' : 'votes'}
          </Text>
        </View>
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
    borderRadius: radius.xl,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(246,243,234,0.11)',
    shadowColor: '#000',
    shadowOpacity: 0.24,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 2,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 19,
    lineHeight: 23,
    letterSpacing: -0.1,
  },
  meta: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 10.5,
    letterSpacing: 0.2,
    fontVariant: ['tabular-nums'],
  },
  block: { gap: 12 },
  blockHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 12,
  },
  blockLabel: {
    color: colors.textSecondary,
    fontFamily: fonts.semibold,
    fontSize: 12,
    letterSpacing: 0.1,
  },
  blockMeta: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 10.5,
  },
  leadRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 14,
  },
  leadText: { flex: 1, minWidth: 0, gap: 2 },
  leadName: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 28,
    lineHeight: 31,
    letterSpacing: -0.3,
    includeFontPadding: false,
  },
  leadNameCompact: {
    fontSize: 22,
    lineHeight: 26,
  },
  leadHint: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 11.5,
    lineHeight: 16,
  },
  leadScore: {
    alignItems: 'flex-end',
    gap: 2,
  },
  leadShare: {
    fontFamily: fonts.display,
    fontSize: 32,
    lineHeight: 32,
    letterSpacing: -0.5,
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
  },
  leadShareMark: {
    fontFamily: fonts.semibold,
    fontSize: 13,
    letterSpacing: 0,
  },
  leadCount: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 10,
    fontVariant: ['tabular-nums'],
  },
  distribution: {
    flexDirection: 'row',
    gap: 3,
    height: 10,
    marginTop: 2,
  },
  distributionSegment: {
    height: 10,
    borderRadius: 5,
  },
  verdictGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: 9,
    columnGap: 14,
  },
  verdictItem: {
    flexBasis: '46%',
    flexGrow: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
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
  verdictShare: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 12,
    lineHeight: 16,
    fontVariant: ['tabular-nums'],
  },
  muted: { opacity: 0.38 },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
  },
  vibeList: { gap: 10 },
  vibeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  vibeLabel: {
    width: 116,
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 12,
    lineHeight: 16,
  },
  vibeTrack: {
    flex: 1,
    flexDirection: 'row',
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
    backgroundColor: 'rgba(246,243,234,0.07)',
  },
  vibeFill: {
    height: 4,
    borderRadius: 2,
  },
  vibeShare: {
    width: 34,
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 11.5,
    lineHeight: 16,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
});
