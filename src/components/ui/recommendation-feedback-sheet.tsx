import { Ionicons } from '@expo/vector-icons';
import { useMemo } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  FadeIn,
  SlideInDown,
  useReducedMotion,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PressScale } from '@/components/ui/press-scale';
import { EASE_SHEET } from '@/constants/motion';
import { colors, fonts, radius } from '@/constants/tokens';
import { FEEDBACK_LABELS, type FeedbackAction } from '@/lib/recommendation-feedback';
import type { RecommendationMovie } from '@/types/movie';

export function RecommendationFeedbackSheet({
  movie,
  busy,
  error,
  onClose,
  onSelect,
}: {
  movie: RecommendationMovie | null;
  busy?: boolean;
  error?: string;
  onClose: () => void;
  onSelect: (action: FeedbackAction) => void;
}) {
  const reducedMotion = useReducedMotion();
  const insets = useSafeAreaInsets();
  const entering = useMemo(
    () => reducedMotion
      ? FadeIn.duration(180)
      : SlideInDown.duration(280).easing(EASE_SHEET),
    [reducedMotion]
  );
  return (
    <Modal
      visible={!!movie}
      transparent
      statusBarTranslucent
      animationType="fade"
      onRequestClose={onClose}>
      <Pressable
        style={[styles.backdrop, { paddingBottom: Math.max(14, insets.bottom + 10) }]}
        onPress={onClose}>
        <Pressable onPress={(event) => event.stopPropagation()}>
          <Animated.View style={styles.sheet} entering={entering}>
          <Text style={styles.eyebrow}>TUNE YOUR RECOMMENDATIONS</Text>
          <Text style={styles.title} numberOfLines={2}>{movie?.title}</Text>
          <Text style={styles.hint}>
            Your feedback changes the next lineup. It never changes your ratings or reviews.
          </Text>
          {error ? (
            <Text accessibilityLiveRegion="polite" style={styles.errorText}>{error}</Text>
          ) : null}
          {FEEDBACK_LABELS.map((option) => {
            const icon =
              option.action === 'more_like_this' ? 'sparkles-outline'
                : option.action === 'less_like_this' ? 'trending-down-outline'
                  : option.action === 'already_watched' ? 'checkmark-done-outline'
                    : 'close-circle-outline';
            return (
              <PressScale
                key={option.action}
                accessibilityRole="button"
                accessibilityLabel={`${option.label}. ${option.hint}`}
                accessibilityState={{ disabled: !!busy }}
                haptic="selection"
                disabled={busy}
                onPress={() => onSelect(option.action)}
                style={[styles.option, busy && styles.disabled]}>
                <View style={styles.optionIcon}>
                  <Ionicons name={icon} size={17} color={colors.gold} />
                </View>
                <View style={styles.optionText}>
                  <Text style={styles.optionLabel}>{option.label}</Text>
                  <Text style={styles.optionHint}>{option.hint}</Text>
                </View>
                <Ionicons name="chevron-forward" size={14} color={colors.textFaint} />
              </PressScale>
            );
          })}
          <PressScale
            accessibilityRole="button"
            haptic="selection"
            onPress={onClose}
            style={styles.cancel}>
            <Text style={styles.cancelText}>Cancel</Text>
          </PressScale>
          </Animated.View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.66)',
    justifyContent: 'flex-end',
    padding: 14,
  },
  sheet: {
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
    padding: 16,
    gap: 10,
  },
  eyebrow: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 10,
    letterSpacing: 1.4,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 21,
    lineHeight: 24,
    marginTop: -4,
  },
  hint: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 11.5,
    lineHeight: 16,
    marginBottom: 2,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    padding: 11,
    borderRadius: radius.md,
    backgroundColor: colors.panelInset,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  optionIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(233,182,76,0.09)',
  },
  optionText: { flex: 1, gap: 1 },
  optionLabel: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 13,
  },
  optionHint: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 11,
  },
  cancel: {
    height: 44,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 12.5,
  },
  disabled: { opacity: 0.55 },
  errorText: {
    color: colors.danger,
    fontFamily: fonts.body,
    fontSize: 12.5,
    lineHeight: 18,
  },
});
