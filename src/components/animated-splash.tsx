import { Image } from 'expo-image';
import * as SplashScreen from 'expo-splash-screen';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Platform,
  StyleSheet,
  Text,
} from 'react-native';

import { colors, fonts } from '@/constants/tokens';

/** The native splash renders the same asset in a 128pt box, so the hand-off is exact. */
const MARK_BOX = 128;
/** The reel artwork only fills ~40% of that box; scale it up to a real splash size. */
const MARK_SCALE = 2.4;

const splashMark = require('../../assets/images/splash-icon.png');
/** React Native Web has no native animated module. */
const USE_NATIVE_DRIVER = Platform.OS !== 'web';

type AnimatedSplashProps = {
  onFinish: () => void;
};

/**
 * An in-app continuation of the native splash. It starts with the reel at the
 * exact position and size of the native launch screen, then lets the mark grow
 * while the wordmark settles in, and finally fades into the app.
 */
export function AnimatedSplash({ onFinish }: AnimatedSplashProps) {
  const [overlayOpacity] = useState(() => new Animated.Value(1));
  const [markScale] = useState(() => new Animated.Value(1));
  const [ringOpacity] = useState(() => new Animated.Value(0));
  const [wordmarkOpacity] = useState(() => new Animated.Value(0));
  const [wordmarkY] = useState(() => new Animated.Value(10));
  const [ruleScale] = useState(() => new Animated.Value(0));
  const [taglineOpacity] = useState(() => new Animated.Value(0));
  const [taglineY] = useState(() => new Animated.Value(6));

  const mounted = useRef(true);
  const started = useRef(false);
  const finished = useRef(false);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const finish = useCallback(() => {
    if (finished.current) return;
    finished.current = true;
    onFinish();
  }, [onFinish]);

  const begin = useCallback(async () => {
    // The overlay is painted underneath the native splash at this point, so
    // hiding it reveals an identical frame before anything moves.
    try {
      await SplashScreen.hideAsync();
    } catch {
      // The overlay can still animate if the native splash is already gone.
    }
    if (!mounted.current) return;

    let reduceMotion = false;
    try {
      reduceMotion = await AccessibilityInfo.isReduceMotionEnabled();
    } catch {
      // Treat an unavailable setting as motion allowed.
    }
    if (!mounted.current) return;

    if (reduceMotion) {
      markScale.setValue(MARK_SCALE);
      ringOpacity.setValue(0.4);
      wordmarkOpacity.setValue(1);
      wordmarkY.setValue(0);
      ruleScale.setValue(1);
      taglineOpacity.setValue(1);
      taglineY.setValue(0);

      holdTimer.current = setTimeout(() => {
        Animated.timing(overlayOpacity, {
          toValue: 0,
          duration: 220,
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start(({ finished: done }) => {
          if (done) finish();
        });
      }, 400);
      return;
    }

    Animated.parallel([
      Animated.timing(markScale, {
        toValue: MARK_SCALE,
        duration: 900,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(ringOpacity, {
        toValue: 0.45,
        duration: 650,
        delay: 180,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(wordmarkOpacity, {
        toValue: 1,
        duration: 420,
        delay: 300,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(wordmarkY, {
        toValue: 0,
        duration: 620,
        delay: 300,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(ruleScale, {
        toValue: 1,
        duration: 480,
        delay: 430,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(taglineOpacity, {
        toValue: 1,
        duration: 400,
        delay: 470,
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
      Animated.timing(taglineY, {
        toValue: 0,
        duration: 560,
        delay: 470,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: USE_NATIVE_DRIVER,
      }),
    ]).start(({ finished: done }) => {
      if (!done || !mounted.current) return;

      // Let the finished lockup breathe for a beat before revealing the app.
      holdTimer.current = setTimeout(() => {
        Animated.timing(overlayOpacity, {
          toValue: 0,
          duration: 380,
          easing: Easing.in(Easing.quad),
          useNativeDriver: USE_NATIVE_DRIVER,
        }).start(({ finished: faded }) => {
          if (faded) finish();
        });
      }, 160);
    });
  }, [
    finish,
    markScale,
    overlayOpacity,
    ringOpacity,
    ruleScale,
    taglineOpacity,
    taglineY,
    wordmarkOpacity,
    wordmarkY,
  ]);

  const handleLayout = useCallback(() => {
    if (started.current) return;
    started.current = true;
    void begin();
  }, [begin]);

  useEffect(() => {
    return () => {
      mounted.current = false;
      if (holdTimer.current) clearTimeout(holdTimer.current);
      overlayOpacity.stopAnimation();
      markScale.stopAnimation();
      ringOpacity.stopAnimation();
      wordmarkOpacity.stopAnimation();
      wordmarkY.stopAnimation();
      ruleScale.stopAnimation();
      taglineOpacity.stopAnimation();
      taglineY.stopAnimation();
    };
  }, [
    markScale,
    overlayOpacity,
    ringOpacity,
    ruleScale,
    taglineOpacity,
    taglineY,
    wordmarkOpacity,
    wordmarkY,
  ]);

  return (
    <Animated.View
      accessibilityLabel="Cineyra is loading"
      accessibilityViewIsModal
      onLayout={handleLayout}
      style={[styles.overlay, { opacity: overlayOpacity }]}>
      <Animated.View style={[styles.mark, { transform: [{ scale: markScale }] }]}>
        <Animated.View style={[styles.ring, { opacity: ringOpacity }]} />
        <Image source={splashMark} style={styles.image} contentFit="contain" cachePolicy="memory-disk" />
      </Animated.View>

      <Animated.View
        style={[
          styles.copy,
          { opacity: wordmarkOpacity, transform: [{ translateY: wordmarkY }] },
        ]}>
        <Text allowFontScaling={false} style={styles.wordmark}>
          Cineyra
        </Text>
        <Animated.View style={[styles.rule, { transform: [{ scaleX: ruleScale }] }]} />
        <Animated.Text
          allowFontScaling={false}
          style={[
            styles.tagline,
            { opacity: taglineOpacity, transform: [{ translateY: taglineY }] },
          ]}>
          CINEMA THAT UNDERSTANDS YOU
        </Animated.Text>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.ink,
    zIndex: 1000,
  },
  mark: {
    width: MARK_BOX,
    height: MARK_BOX,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ring: {
    position: 'absolute',
    width: 86,
    height: 86,
    borderRadius: 43,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(233,182,76,0.5)',
  },
  image: {
    width: MARK_BOX,
    height: MARK_BOX,
  },
  copy: {
    position: 'absolute',
    top: '50%',
    left: 0,
    right: 0,
    marginTop: 77,
    alignItems: 'center',
  },
  wordmark: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 38,
    lineHeight: 42,
  },
  rule: {
    width: 24,
    height: 1,
    marginTop: 8,
    backgroundColor: colors.gold,
  },
  tagline: {
    marginTop: 10,
    color: colors.textFaint,
    fontFamily: fonts.semibold,
    fontSize: 8,
    letterSpacing: 2.4,
    textAlign: 'center',
  },
});
