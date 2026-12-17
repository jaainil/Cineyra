import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { ChartCard } from '@/components/ui/chart-card';
import { arcPath, gapToDegrees, percentShares } from '@/components/ui/chart-utils';
import { Reveal } from '@/components/ui/reveal';
import { colors, fonts } from '@/constants/tokens';
import type { CommunityStats } from '@/types/movie';

// Rank-based palette: the leading vibe always carries the gold accent.
const VIBE_COLORS = ['#E9B64C', '#E4573D', '#6BE3A2', '#8FA8E8', '#C48CE8', '#62C9DB'];
const OTHER_COLOR = '#8A8F9C';

const DONUT = { size: 172, cx: 86, cy: 86, r: 70, stroke: 14 };
const GAP_PX = 4;
const MAX_NAMES = 5;

type VibeSlice = { label: string; count: number; color: string };

export function VibeChart({ stats }: { stats?: CommunityStats | null }) {
  if (!stats?.vibes?.length) return null;

  const ranked = stats.vibes
    .filter((item) => item.count > 0)
    .sort((a, b) => b.count - a.count)
    .map((item) => ({ label: item.label as string, count: item.count }));
  if (!ranked.length) return null;

  const slices: VibeSlice[] =
    ranked.length <= MAX_NAMES + 1
      ? ranked.map((item, index) => ({ ...item, color: VIBE_COLORS[index] ?? OTHER_COLOR }))
      : [
          ...ranked.slice(0, MAX_NAMES).map((item, index) => ({
            ...item,
            color: VIBE_COLORS[index],
          })),
          {
            label: 'Other',
            count: ranked.slice(MAX_NAMES).reduce((sum, item) => sum + item.count, 0),
            color: OTHER_COLOR,
          },
        ];

  const total = slices.reduce((sum, item) => sum + item.count, 0);
  const shares = percentShares(slices.map((item) => item.count));
  const top = slices[0];

  const gap = gapToDegrees(GAP_PX, DONUT.r);
  const spans = slices.map((item) => (item.count / total) * 360);
  const arcs = slices.map((item, index) => {
    const offset = spans.slice(0, index).reduce((sum, span) => sum + span, 0);
    const start = offset + gap / 2;
    const end = offset + spans[index] - gap / 2;
    return {
      ...item,
      d: arcPath(DONUT.cx, DONUT.cy, DONUT.r, start, Math.max(end, start + 0.5)),
    };
  });

  return (
    <Reveal delay={60}>
    <ChartCard
      label="VIBE CHART"
      meta={`${stats.reviewCount} ${stats.reviewCount === 1 ? 'review' : 'reviews'}`}
      note="Each review can pick up to three vibes.">
      <View
        style={styles.donut}
        accessible
        accessibilityLabel={`Vibe donut. ${top.label} leads with ${shares[0]} percent of ${total} ${
          total === 1 ? 'pick' : 'picks'
        }.`}>
        <View
          style={styles.plot}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants">
          <Svg width="100%" height="100%" viewBox={`0 0 ${DONUT.size} ${DONUT.size}`}>
            {arcs.length === 1 ? (
              <Circle
                cx={DONUT.cx}
                cy={DONUT.cy}
                r={DONUT.r}
                fill="none"
                stroke={top.color}
                strokeWidth={DONUT.stroke}
              />
            ) : (
              arcs.map((item) => (
                <Path
                  key={item.label}
                  d={item.d}
                  fill="none"
                  stroke={item.color}
                  strokeWidth={DONUT.stroke}
                />
              ))
            )}
          </Svg>
        </View>
        <View style={styles.donutCenter} pointerEvents="none">
          <Text maxFontSizeMultiplier={1.25} style={styles.donutLabel} numberOfLines={1}>
            {top.label}
          </Text>
          <Text maxFontSizeMultiplier={1.2} style={[styles.donutPercent, { color: top.color }]}>
            {shares[0]}
            <Text maxFontSizeMultiplier={1.2} style={styles.donutPercentMark}>
              %
            </Text>
          </Text>
          <Text maxFontSizeMultiplier={1.3} style={styles.donutCaption}>
            OF ALL VIBES
          </Text>
        </View>
      </View>

      <View style={styles.legend}>
        {slices.map((item, index) => (
          <View
            key={item.label}
            style={styles.legendRow}
            accessible
            accessibilityLabel={`${item.label}, ${shares[index]} percent, ${item.count} ${
              item.count === 1 ? 'pick' : 'picks'
            }`}>
            <View style={[styles.dot, { backgroundColor: item.color }]} />
            <Text style={styles.legendLabel} numberOfLines={1}>
              {item.label}
            </Text>
            <Text style={styles.legendPercent}>{shares[index]}%</Text>
          </View>
        ))}
      </View>
    </ChartCard>
    </Reveal>
  );
}

const styles = StyleSheet.create({
  donut: {
    width: '62%',
    maxWidth: 188,
    aspectRatio: 1,
    alignSelf: 'center',
    marginVertical: 2,
  },
  plot: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  donutCenter: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: '14%',
  },
  donutLabel: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 11,
    lineHeight: 14,
    textAlign: 'center',
  },
  donutPercent: {
    fontFamily: fonts.display,
    fontSize: 28,
    lineHeight: 29,
    letterSpacing: -0.4,
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
  },
  donutPercentMark: {
    fontFamily: fonts.semibold,
    fontSize: 12,
    letterSpacing: 0,
  },
  donutCaption: {
    marginTop: 2,
    color: colors.textFaint,
    fontFamily: fonts.semibold,
    fontSize: 8,
    letterSpacing: 1.1,
  },
  legend: {
    marginTop: 2,
    paddingTop: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  legendLabel: {
    flex: 1,
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 12,
    lineHeight: 16,
  },
  legendPercent: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 12,
    lineHeight: 16,
    fontVariant: ['tabular-nums'],
  },
});
