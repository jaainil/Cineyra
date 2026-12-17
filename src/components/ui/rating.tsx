import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { css, useReducedMotion } from 'react-native-reanimated';

import { CSS_EASE_OUT, DURATION } from '@/constants/motion';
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
        {Array.from({ length: 10 }, (_, index) => (
          <RatingSegment
            key={index + 1}
            score={index + 1}
            active={(value ?? 0) >= index + 1}
            disabled={disabled}
            onPress={() => {
              void Haptics.selectionAsync();
              onChange(index + 1);
            }}
          />
        ))}
      </View>
    </View>
  );
}

const segmentTransition = css.create({
  segment: {
    transitionProperty: ['transform', 'opacity', 'backgroundColor', 'borderColor'],
    transitionDuration: DURATION.state,
    transitionTimingFunction: CSS_EASE_OUT,
  },
});

function RatingSegment({
  score,
  active,
  disabled,
  onPress,
}: {
  score: number;
  active: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const reduced = useReducedMotion();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Rate ${score} out of 10`}
      accessibilityState={{ selected: active, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={styles.segmentWrap}>
      {({ pressed }) => (
        <Animated.View
          style={[
            styles.segment,
            segmentTransition.segment,
            active && styles.segmentActive,
            pressed && !disabled && !reduced && styles.segmentPressed,
          ]}>
          <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
            {score}
          </Text>
        </Animated.View>
      )}
    </Pressable>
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
    gap: 4,
  },
  segmentWrap: {
    flex: 1,
  },
  segment: {
    height: 38,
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
    fontSize: 10.5,
  },
  segmentTextActive: {
    color: colors.ink,
  },
});
