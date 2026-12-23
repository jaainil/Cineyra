import { Image } from 'expo-image';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useRef } from 'react';
import { StyleSheet } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { DURATION, EASE_OUT } from '@/constants/motion';

const splashMark = require('../../assets/images/splash-icon.png');

/** Reveal the ready app immediately, without a second animated launch sequence. */
export function AnimatedSplash({ onFinish }: { onFinish: () => void }) {
  const reduced = useReducedMotion();
  const opacity = useSharedValue(1);
  const started = useRef(false);
  const mounted = useRef(true);
  const fade = useAnimatedStyle(() => ({ opacity: opacity.get() }));

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      cancelAnimation(opacity);
    };
  }, [opacity]);

  async function handleLayout() {
    if (started.current) return;
    started.current = true;
    await SplashScreen.hideAsync().catch(() => undefined);
    if (!mounted.current) return;

    if (reduced) {
      onFinish();
    } else {
      opacity.set(withTiming(0, { duration: DURATION.state, easing: EASE_OUT }, (finished) => {
        if (finished) scheduleOnRN(onFinish);
      }));
    }
  }

  return (
    <Animated.View
      accessible
      accessibilityLabel="Cineyra is loading"
      accessibilityViewIsModal
      onLayout={handleLayout}
      style={[styles.overlay, fade]}>
      <Image source={splashMark} style={styles.image} contentFit="contain" />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    // Match the native launch screen configured by expo-splash-screen.
    backgroundColor: '#08080B',
    zIndex: 1000,
  },
  image: { width: 220, height: 220 },
});
