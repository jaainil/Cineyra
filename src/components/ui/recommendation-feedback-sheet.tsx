import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, Keyframe, useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { discoveryStyles } from '@/components/ui/discovery-screen';
import { PressScale } from '@/components/ui/press-scale';
import { DURATION, EASE_OUT, EASE_SHEET } from '@/constants/motion';
import { colors, fonts, radius, spacing, touchTarget } from '@/constants/tokens';
import { FEEDBACK_LABELS, type FeedbackAction } from '@/lib/recommendation-feedback';
import type { RecommendationMovie } from '@/types/movie';

// The backdrop fades with the Modal; the panel rises from the edge it rests on.
const RISE = new Keyframe({
  0: { transform: [{ translateY: 64 }] },
  100: { transform: [{ translateY: 0 }], easing: EASE_SHEET },
}).duration(320);
const FADE = FadeIn.duration(DURATION.state).easing(EASE_OUT);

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
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  // Keep the title on screen while the closing sheet fades out.
  const [lastMovie, setLastMovie] = useState(movie);
  if (movie && movie !== lastMovie) setLastMovie(movie);
  return (
    <Modal
      visible={!!movie}
      transparent
      statusBarTranslucent
      navigationBarTranslucent
      animationType="fade"
      onRequestClose={onClose}>
      <View style={[
        styles.overlay,
        {
          paddingTop: insets.top + spacing.sm,
          paddingBottom: insets.bottom + spacing.sm,
          paddingLeft: Math.max(spacing.sm, insets.left),
          paddingRight: Math.max(spacing.sm, insets.right),
        },
      ]}>
        <Pressable
          accessible={false}
          focusable={false}
          importantForAccessibility="no-hide-descendants"
          style={StyleSheet.absoluteFill}
          onPress={onClose}
        />
        <Animated.View
          entering={reducedMotion ? FADE : RISE}
          style={styles.sheet}
          accessibilityViewIsModal
          onAccessibilityEscape={onClose}>
          <ScrollView style={styles.scroller} contentContainerStyle={styles.content} bounces={false}>
            <Text style={discoveryStyles.eyebrow}>Tune your picks</Text>
            <Text accessibilityRole="header" style={styles.title}>{(movie ?? lastMovie)?.title}</Text>
            <Text style={styles.hint}>
              Your feedback changes the next lineup. It never changes your ratings or reviews.
            </Text>

            {busy || error ? (
              <View style={[styles.status, error && styles.errorStatus]}>
                {error
                  ? <Ionicons name="alert-circle-outline" size={17} color={colors.danger} />
                  : <ActivityIndicator size="small" color={colors.gold} />}
                <Text accessibilityLiveRegion="polite" style={styles.statusText}>{error || 'Saving feedback…'}</Text>
              </View>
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
                  <Ionicons name="chevron-forward" size={14} color={colors.textSecondary} />
                </PressScale>
              );
            })}
          </ScrollView>
          <View style={styles.footer}>
            <PressScale
              accessibilityRole="button"
              haptic="selection"
              onPress={onClose}
              style={styles.cancel}>
              <Text style={styles.cancelText}>Cancel</Text>
            </PressScale>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  sheet: {
    width: '100%',
    maxWidth: 520,
    maxHeight: '100%',
    alignSelf: 'center',
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
    overflow: 'hidden',
  },
  scroller: { flexGrow: 0, flexShrink: 1 },
  content: { padding: spacing.lg, gap: spacing.sm },
  title: { color: colors.text, fontFamily: fonts.display, fontSize: 29, lineHeight: 32 },
  hint: { color: colors.textSecondary, fontFamily: fonts.body, fontSize: 13, lineHeight: 19, paddingBottom: spacing.xs },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    minHeight: 56,
    borderRadius: radius.md,
    backgroundColor: colors.panelInset,
  },
  optionIcon: {
    width: 34,
    height: 34,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.goldTint,
  },
  optionText: { flex: 1, minWidth: 0, gap: 2 },
  optionLabel: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 14,
    lineHeight: 19,
  },
  optionHint: { color: colors.textSecondary, fontFamily: fonts.body, fontSize: 12, lineHeight: 17 },
  footer: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.border, padding: spacing.sm },
  cancel: {
    minHeight: touchTarget,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: {
    color: colors.textSecondary,
    fontFamily: fonts.semibold,
    fontSize: 13,
  },
  disabled: { opacity: 0.55 },
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.goldWash,
  },
  errorStatus: { backgroundColor: colors.dangerTint },
  statusText: { flex: 1, minWidth: 0, color: colors.text, fontFamily: fonts.body, fontSize: 13, lineHeight: 18 },
});
