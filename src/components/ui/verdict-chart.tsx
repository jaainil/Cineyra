import { StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { ChartCard } from '@/components/ui/chart-card';
import { arcPath, gapToDegrees, percentShares } from '@/components/ui/chart-utils';
import { Reveal } from '@/components/ui/reveal';
import { colors, fonts } from '@/constants/tokens';
import { verdictMeta, type Verdict } from '@/lib/verdict';
import type { CommunityStats } from '@/types/movie';

const VERDICT_COLORS: Record<Verdict, string> = {
  bakwaas: '#E4695A',
  time_pass: '#B08B6E',
  go_for_it: colors.gold,
  perfection: '#6BE3A2',
};

// The gauge is drawn on a 320 × 166 canvas, half-circle centred on the baseline.
const GAUGE = { width: 320, height: 166, cx: 160, cy: 152, r: 120, stroke: 17 };

export function VerdictChart({ stats }: { stats?: CommunityStats | null }) {
  const verdicts = stats?.verdicts ?? [];
  const total = verdicts.reduce((sum, item) => sum + item.count, 0);
  if (!total) return null;

  const shares = percentShares(verdicts.map((item) => item.count));
  const leaderIndex = verdicts.reduce(
    (best, item, index) => (item.count > verdicts[best].count ? index : best),
    0
  );
  const leader = verdicts[leaderIndex];
  const leaderColor = VERDICT_COLORS[leader.verdict];

  const capInset = gapToDegrees(GAUGE.stroke / 2 + 2, GAUGE.r);
  const visible = verdicts.filter((item) => item.count > 0);
  const shares180 = visible.map((item) => (item.count / total) * 180);
  const arcs = visible.map((item, index) => {
    const offset = shares180.slice(0, index).reduce((sum, span) => sum + span, 0);
    const start = 270 + offset + (index === 0 ? 0 : capInset);
    const end = 270 + offset + shares180[index] - (index === visible.length - 1 ? 0 : capInset);
    return {
      ...item,
      color: VERDICT_COLORS[item.verdict],
      d: arcPath(GAUGE.cx, GAUGE.cy, GAUGE.r, start, Math.max(end, start + 0.4)),
    };
  });

  const rows: typeof verdicts[] = [];
  for (let index = 0; index < verdicts.length; index += 2) {
    rows.push(verdicts.slice(index, index + 2));
  }

  return (
    <Reveal>
    <ChartCard label="VERDICTS" meta={`${total} ${total === 1 ? 'vote' : 'votes'}`}>
      <View
        style={styles.gauge}
        accessible
        accessibilityLabel={`Verdict gauge. ${verdictMeta(leader.verdict).label} leads with ${
          shares[leaderIndex]
        } percent, ${leader.count} of ${total} ${total === 1 ? 'vote' : 'votes'}.`}>
        <View
          style={styles.plot}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants">
          <Svg width="100%" height="100%" viewBox={`0 0 ${GAUGE.width} ${GAUGE.height}`}>
            <Path
              d={arcPath(GAUGE.cx, GAUGE.cy, GAUGE.r, 270, 450)}
              fill="none"
              stroke={colors.panelRaised}
              strokeWidth={GAUGE.stroke}
              strokeLinecap="round"
            />
            {arcs.map((item) => (
              <Path
                key={item.verdict}
                d={item.d}
                fill="none"
                stroke={item.color}
                strokeWidth={GAUGE.stroke}
                strokeLinecap="round"
              />
            ))}
          </Svg>
        </View>
        <View style={styles.center} pointerEvents="none">
          <Text maxFontSizeMultiplier={1.25} style={styles.kicker}>
            {verdictMeta(leader.verdict).label.toUpperCase()}
          </Text>
          <Text maxFontSizeMultiplier={1.2} style={[styles.percent, { color: leaderColor }]}>
            {shares[leaderIndex]}
            <Text maxFontSizeMultiplier={1.2} style={styles.percentMark}>
              %
            </Text>
          </Text>
          <Text maxFontSizeMultiplier={1.3} style={styles.votes}>
            {leader.count} of {total} votes
          </Text>
        </View>
      </View>

      <View style={styles.legend}>
        {rows.map((row, rowIndex) => (
          <View key={rowIndex} style={styles.legendRow}>
            {row.map((item) => {
              const index = verdicts.indexOf(item);
              const meta = verdictMeta(item.verdict);
              const muted = item.count === 0;
              return (
                <View
                  key={item.verdict}
                  style={styles.legendItem}
                  accessible
                  accessibilityLabel={`${meta.label}, ${shares[index]} percent, ${item.count} ${
                    item.count === 1 ? 'vote' : 'votes'
                  }`}>
                  <View
                    style={[
                      styles.dot,
                      { backgroundColor: VERDICT_COLORS[item.verdict] },
                      muted && styles.muted,
                    ]}
                  />
                  <Text
                    style={[styles.legendLabel, muted && styles.mutedLabel]}
                    numberOfLines={1}>
                    {meta.label}
                  </Text>
                  <Text style={[styles.legendPercent, muted && styles.mutedLabel]}>
                    {shares[index]}%
                  </Text>
                </View>
              );
            })}
          </View>
        ))}
      </View>
    </ChartCard>
    </Reveal>
  );
}

const styles = StyleSheet.create({
  gauge: {
    width: '100%',
    maxWidth: 380,
    alignSelf: 'center',
    aspectRatio: GAUGE.width / GAUGE.height,
  },
  plot: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  center: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'flex-end',
    // Padding percentages resolve against the parent width, which keeps the
    // text anchored to the arc baseline at every screen size.
    paddingBottom: '5.5%',
  },
  kicker: {
    color: colors.textSecondary,
    fontFamily: fonts.semibold,
    fontSize: 9,
    letterSpacing: 1.7,
  },
  percent: {
    fontFamily: fonts.display,
    fontSize: 36,
    lineHeight: 37,
    letterSpacing: -0.6,
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
  },
  percentMark: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    letterSpacing: 0,
  },
  votes: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 10.5,
    fontVariant: ['tabular-nums'],
  },
  legend: {
    marginTop: 2,
    paddingTop: 12,
    gap: 9,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  legendRow: {
    flexDirection: 'row',
    gap: 10,
  },
  legendItem: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  legendLabel: {
    flex: 1,
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 11.5,
    lineHeight: 15,
  },
  legendPercent: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 11.5,
    lineHeight: 15,
    fontVariant: ['tabular-nums'],
  },
  muted: { opacity: 0.35 },
  mutedLabel: { color: colors.textFaint },
});
