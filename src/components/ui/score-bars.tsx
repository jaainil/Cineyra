import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { PressScale, triggerHaptic } from '@/components/ui/press-scale';
import { transitions } from '@/constants/motion';
import { colors, fonts } from '@/constants/tokens';
import { useDragPressGuard } from '@/hooks/use-drag-press-guard';

const STEPS = Array.from({ length: 10 }, (_, index) => index + 1);
const LEAD_MIN = 18;
const LEAD_MAX = 72;

/** Score from 1 to 10: tap a bar, or drag across them. */
export function ScoreBars({
  value,
  onChange,
  labelFor,
  compact = false,
}: {
  value: number | undefined;
  onChange: (value: number) => void;
  labelFor: (score: number) => string;
  /** Thin even bars for secondary scores. */
  compact?: boolean;
}) {
  const [width, setWidth] = useState(0);
  const lastStep = useSharedValue(0);
  const { markDragEnd, guard } = useDragPressGuard();

  function commit(score: number) {
    triggerHaptic('selection');
    onChange(score);
  }

  const pan = usePanGesture({
    // Sideways drags score; vertical drags keep scrolling the page.
    activeOffsetX: [-8, 8],
    failOffsetY: [-14, 14],
    onBegin: () => {
      'worklet';
      lastStep.set(0);
    },
    onUpdate: (event) => {
      'worklet';
      if (!width) return;
      const step = Math.min(10, Math.max(1, Math.ceil((event.x / width) * 10)));
      if (step === lastStep.get()) return;
      lastStep.set(step);
      scheduleOnRN(commit, step);
    },
    onDeactivate: () => {
      'worklet';
      scheduleOnRN(markDragEnd);
    },
  });

  return (
    <GestureDetector gesture={pan}>
      <View
        collapsable={false}
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        style={styles.row}>
        {STEPS.map((score) => {
          const filled = (value ?? 0) >= score;
          return (
            <PressScale
              key={score}
              accessibilityRole="button"
              accessibilityLabel={labelFor(score)}
              accessibilityState={{ selected: value === score }}
              onPress={() => guard(() => commit(score))}
              containerStyle={styles.step}
              style={[styles.hit, compact ? styles.hitCompact : styles.hitLead]}>
              <Animated.View
                style={[
                  styles.bar,
                  transitions.surface,
                  { height: compact ? 10 : LEAD_MIN + ((score - 1) / 9) * (LEAD_MAX - LEAD_MIN) },
                  filled && styles.barFilled,
                ]}
              />
              {compact ? null : (
                <Text
                  maxFontSizeMultiplier={1.2}
                  style={[styles.number, value === score && styles.numberActive]}>
                  {score}
                </Text>
              )}
            </PressScale>
          );
        })}
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  // The gap lives inside each step so there are no dead zones between bars.
  row: { flexDirection: 'row', marginHorizontal: -2.5 },
  step: { flex: 1, minWidth: 0 },
  hit: { alignItems: 'center', paddingHorizontal: 2.5 },
  hitLead: { minHeight: 100, justifyContent: 'flex-end', gap: 8 },
  hitCompact: { minHeight: 44, justifyContent: 'center' },
  bar: { width: '100%', borderRadius: 6, backgroundColor: colors.panelRaised },
  barFilled: { backgroundColor: colors.gold },
  number: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 12,
    lineHeight: 16,
    fontVariant: ['tabular-nums'],
  },
  numberActive: { color: colors.text, fontFamily: fonts.bold },
});
