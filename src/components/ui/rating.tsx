import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';

import { PressScale } from '@/components/ui/press-scale';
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
        {Array.from({ length: 10 }, (_, index) => (
          <RatingSegment
            key={index + 1}
            score={index + 1}
            active={(value ?? 0) >= index + 1}
            selected={value === index + 1}
            disabled={disabled}
            onPress={() => onChange(index + 1)}
          />
        ))}
      </View>
    </View>
  );
}

function RatingSegment({
  score,
  active,
  selected,
  disabled,
  onPress,
}: {
  score: number;
  active: boolean;
  selected: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={`Rate ${score} out of 10`}
      accessibilityState={{ selected, disabled }}
      haptic="selection"
      disabled={disabled}
      onPress={onPress}
      containerStyle={styles.segmentWrap}
      style={[
        styles.segment,
        active && styles.segmentActive,
        selected && styles.segmentSelected,
        disabled && styles.segmentDisabled,
      ]}>
      <Text style={[
        styles.segmentText,
        active && styles.segmentTextActive,
        selected && styles.segmentTextSelected,
      ]}>
        {score}
      </Text>
    </PressScale>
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
    fontSize: 12.5,
    letterSpacing: 0.2,
  },
  barValue: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 12.5,
  },
  bar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  segmentWrap: {
    flexBasis: '18%',
    flexGrow: 1,
    minWidth: 44,
  },
  segment: {
    minHeight: 44,
    borderRadius: 8,
    backgroundColor: colors.panelInset,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentActive: {
    backgroundColor: colors.goldTint,
    borderColor: colors.goldBorder,
  },
  segmentSelected: {
    backgroundColor: colors.gold,
    borderColor: colors.gold,
  },
  segmentDisabled: {
    opacity: 0.55,
  },
  segmentText: {
    color: colors.textFaint,
    fontFamily: fonts.semibold,
    fontSize: 11,
  },
  segmentTextActive: {
    color: colors.gold,
  },
  segmentTextSelected: {
    color: colors.ink,
  },
});
