import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';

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
    <View style={styles.row} accessible accessibilityLabel={`Rated ${value.toFixed(1)} out of 10`}>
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
    <View
      style={styles.badge}
      accessible
      accessibilityLabel={value > 0 ? `Rated ${value.toFixed(1)} out of 10` : 'Not rated'}>
      <Ionicons name="star" size={size} color={colors.gold} />
      <Text style={[styles.badgeText, { fontSize: size }]}>
        {value > 0 ? value.toFixed(1) : '—'}
      </Text>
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
    backgroundColor: colors.inkGlass,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  badgeText: {
    color: colors.text,
    fontFamily: fonts.semibold,
  },
});
