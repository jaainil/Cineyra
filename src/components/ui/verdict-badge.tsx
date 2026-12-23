import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';

import { VERDICT_COLORS, colorWithAlpha } from '@/components/ui/community-palette';
import { fonts, radius } from '@/constants/tokens';
import { verdictMeta, type Verdict } from '@/lib/verdict';

export function VerdictBadge({ verdict }: { verdict: Verdict }) {
  const meta = verdictMeta(verdict);
  const tone = VERDICT_COLORS[verdict];

  return (
    <View
      style={[
        styles.badge,
        {
          backgroundColor: colorWithAlpha(tone, 0.11),
          borderColor: colorWithAlpha(tone, 0.3),
        },
      ]}>
      <Ionicons name={meta.icon} size={12} color={tone} />
      <Text style={[styles.label, { color: tone }]}>{meta.label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  label: {
    fontFamily: fonts.bold,
    fontSize: 11,
    letterSpacing: 0.15,
  },
});
