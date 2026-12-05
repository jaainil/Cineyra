import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, fonts } from '@/constants/tokens';

export function StarRating({
  value,
  size = 13,
  showValue = false,
}: {
  value: number;
  size?: number;
  showValue?: boolean;
}) {
  const stars = value / 2;
  return (
    <View style={styles.row}>
      {[1, 2, 3, 4, 5].map((index) => {
        const filled = stars >= index;
        const half = !filled && stars >= index - 0.5;
        return (
          <Ionicons
            key={index}
            name={filled ? 'star' : half ? 'star-half' : 'star-outline'}
            size={size}
            color={filled || half ? colors.gold : colors.textFaint}
          />
        );
      })}
      {showValue ? (
        <Text style={[styles.value, { fontSize: size - 1 }]}>{value.toFixed(1)}</Text>
      ) : null}
    </View>
  );
}

export function RatingBadge({ value, size = 11 }: { value: number; size?: number }) {
  return (
    <View style={styles.badge}>
      <Ionicons name="star" size={size} color={colors.gold} />
      <Text style={[styles.badgeText, { fontSize: size }]}>
        {value > 0 ? value.toFixed(1) : '—'}
      </Text>
    </View>
  );
}

export function RatingBar({
  value,
  onChange,
  disabled,
}: {
  value: number | null;
  onChange: (value: number) => void;
  disabled?: boolean;
}) {
  return (
    <View style={styles.barWrap}>
      <View style={styles.barHeader}>
        <Text style={styles.barLabel}>Your rating</Text>
        <Text style={styles.barValue}>{value ? `${value}/10` : 'Not rated'}</Text>
      </View>
      <View style={styles.bar}>
        {Array.from({ length: 10 }, (_, index) => {
          const score = index + 1;
          const active = (value ?? 0) >= score;
          return (
            <Pressable
              key={score}
              accessibilityLabel={`Rate ${score} out of 10`}
              disabled={disabled}
              onPress={() => {
                void Haptics.selectionAsync();
                onChange(score);
              }}
              style={({ pressed }) => [
                styles.segment,
                active && styles.segmentActive,
                pressed && !disabled && styles.segmentPressed,
              ]}>
              <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
                {score}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  value: {
    color: colors.textSecondary,
    fontFamily: fonts.semibold,
    marginLeft: 4,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(8,8,11,0.72)',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  badgeText: {
    color: colors.text,
    fontFamily: fonts.semibold,
  },
  barWrap: {
    gap: 10,
  },
  barHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
  },
  barLabel: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 12,
    letterSpacing: 0.3,
    textTransform: 'uppercase',
  },
  barValue: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 12,
  },
  bar: {
    flexDirection: 'row',
    gap: 4,
  },
  segment: {
    flex: 1,
    height: 44,
    borderRadius: 8,
    backgroundColor: colors.panelInset,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentActive: {
    backgroundColor: colors.gold,
    borderColor: colors.gold,
  },
  segmentPressed: {
    transform: [{ scale: 0.94 }],
  },
  segmentText: {
    color: colors.textFaint,
    fontFamily: fonts.semibold,
    fontSize: 11,
  },
  segmentTextActive: {
    color: colors.ink,
  },
});
