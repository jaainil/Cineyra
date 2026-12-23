import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useEffect, useEffectEvent, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  FadeIn,
  FadeOut,
  Keyframe,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { PressScale } from '@/components/ui/press-scale';
import { VerdictPicker } from '@/components/ui/verdict-picker';
import { DURATION, EASE_OUT } from '@/constants/motion';
import { colors, fonts, touchTarget } from '@/constants/tokens';
import { useDragPressGuard } from '@/hooks/use-drag-press-guard';
import type { Verdict } from '@/lib/verdict';

const VISIBLE_MS = 10_000;
const DISMISS_DISTANCE = 56;

const ENTER = new Keyframe({
  0: { opacity: 0, transform: [{ translateY: 48 }, { scale: 0.97 }] },
  100: { opacity: 1, transform: [{ translateY: 0 }, { scale: 1 }], easing: EASE_OUT },
}).duration(DURATION.enter);

const EXIT = new Keyframe({
  0: { opacity: 1, transform: [{ translateY: 0 }] },
  100: { opacity: 0, transform: [{ translateY: 32 }], easing: EASE_OUT },
}).duration(DURATION.exit);

// The tick lands just after the card settles.
const CHECK = new Keyframe({
  0: { opacity: 0, transform: [{ scale: 0.6 }] },
  60: { opacity: 1, transform: [{ scale: 1.12 }], easing: EASE_OUT },
  100: { opacity: 1, transform: [{ scale: 1 }], easing: EASE_OUT },
}).duration(300).delay(140);

const FADE_IN = FadeIn.duration(DURATION.state);
const FADE_OUT = FadeOut.duration(DURATION.state);

/**
 * Confirms a title was marked watched and asks for a verdict while it's fresh.
 * Picking one opens the review with it filled in. Swipe down to dismiss.
 */
export function WatchedToast({ poster, onVerdict, onDismiss }: {
  poster: string | null;
  onVerdict: (verdict: Verdict) => void;
  onDismiss: () => void;
}) {
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const [held, setHeld] = useState(false);
  const offset = useSharedValue(0);
  const { markDragEnd, guard } = useDragPressGuard();
  const expire = useEffectEvent(onDismiss);

  // Never leave while a finger is on it.
  useEffect(() => {
    if (held) return;
    const timer = setTimeout(() => expire(), VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [held]);

  const pan = usePanGesture({
    activeOffsetY: [-8, 8],
    onBegin: () => {
      'worklet';
      scheduleOnRN(setHeld, true);
    },
    onUpdate: (event) => {
      'worklet';
      // Follows the finger down, resists going up.
      offset.set(event.translationY > 0 ? event.translationY : event.translationY * 0.15);
    },
    onDeactivate: (event) => {
      'worklet';
      scheduleOnRN(markDragEnd);
      // A quick flick counts as much as a long drag.
      if (event.translationY + event.velocityY * 0.15 > DISMISS_DISTANCE) {
        offset.set(withTiming(320, { duration: DURATION.exit, easing: EASE_OUT }, (finished) => {
          if (finished) scheduleOnRN(onDismiss);
        }));
      } else {
        offset.set(withSpring(0, { duration: 400, dampingRatio: 0.8, velocity: event.velocityY }));
      }
    },
    onFinalize: () => {
      'worklet';
      scheduleOnRN(setHeld, false);
    },
  });
  const dragStyle = useAnimatedStyle(() => ({ transform: [{ translateY: offset.get() }] }));

  return (
    <Animated.View
      entering={reducedMotion ? FADE_IN : ENTER}
      exiting={reducedMotion ? FADE_OUT : EXIT}
      pointerEvents="box-none"
      style={[styles.wrap, { bottom: Math.max(insets.bottom, 12) }]}>
      <GestureDetector gesture={pan}>
        <Animated.View style={[styles.card, dragStyle]}>
          <View style={styles.header}>
            <View>
              {poster ? (
                <Image source={{ uri: poster }} style={styles.poster} contentFit="cover" />
              ) : (
                <View style={[styles.poster, styles.posterFallback]}>
                  <Ionicons name="film-outline" size={18} color={colors.textFaint} />
                </View>
              )}
              <Animated.View entering={reducedMotion ? undefined : CHECK} style={styles.check}>
                <Ionicons name="checkmark" size={13} color={colors.ink} />
              </Animated.View>
            </View>
            <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.copy}>
              <Text style={styles.caption}>Marked as watched</Text>
              <Text style={styles.question}>How was it?</Text>
            </View>
            <PressScale
              accessibilityRole="button"
              accessibilityLabel="Dismiss"
              onPress={onDismiss}
              style={styles.close}>
              <Ionicons name="close" size={20} color={colors.textSecondary} />
            </PressScale>
          </View>
          <VerdictPicker onSelect={(verdict) => guard(() => onVerdict(verdict))} labelFor={(label) => `${label}, write a review`} />
        </Animated.View>
      </GestureDetector>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 12,
    right: 12,
    zIndex: 3,
    alignItems: 'center',
  },
  card: {
    width: '100%',
    maxWidth: 460,
    gap: 16,
    padding: 16,
    borderRadius: 26,
    backgroundColor: '#242226',
    boxShadow: '0 18px 48px rgba(0,0,0,0.55)',
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  poster: { width: 44, height: 64, borderRadius: 8, backgroundColor: colors.panelRaised },
  posterFallback: { alignItems: 'center', justifyContent: 'center' },
  check: {
    position: 'absolute',
    right: -7,
    bottom: -5,
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.gold,
  },
  copy: { flex: 1, minWidth: 0, gap: 1 },
  caption: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 13, lineHeight: 18 },
  question: { color: colors.text, fontFamily: fonts.display, fontSize: 28, lineHeight: 33 },
  close: {
    width: touchTarget,
    height: touchTarget,
    alignSelf: 'flex-start',
    marginTop: -6,
    marginRight: -8,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
