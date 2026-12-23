import { BlurView } from 'expo-blur';
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import { Platform, StyleSheet, View, type ViewProps } from 'react-native';

import { colors } from '@/constants/tokens';

/**
 * True only when the compiled app can render Apple's Liquid Glass material.
 * iOS 26+, iOS 26 beta builds without the API, and everything else fall back.
 */
export function liquidGlassSupported() {
  if (Platform.OS !== 'ios') return false;
  try {
    return isLiquidGlassAvailable() && isGlassEffectAPIAvailable();
  } catch {
    return false;
  }
}

type GlassSurfaceProps = ViewProps & {
  glassEffectStyle?: 'clear' | 'regular' | 'none';
  tintColor?: string;
  isInteractive?: boolean;
  /** Use BlurView behind the fallback tint (iOS < 26, Android, web). */
  fallbackBlur?: boolean;
  fallbackTint?: string;
};

/**
 * Native iOS 26 Liquid Glass with a BlurView/tint fallback everywhere else.
 * Never animate opacity below 1 on this view or its parents.
 */
export function GlassSurface({
  glassEffectStyle = 'regular',
  tintColor,
  isInteractive = false,
  fallbackBlur = true,
  fallbackTint = colors.inkGlass,
  style,
  children,
  ...rest
}: GlassSurfaceProps) {
  if (liquidGlassSupported()) {
    return (
      <GlassView
        {...rest}
        style={style}
        glassEffectStyle={glassEffectStyle}
        tintColor={tintColor}
        isInteractive={isInteractive}>
        {children}
      </GlassView>
    );
  }

  return (
    <View {...rest} style={[style, styles.fallback]}>
      {fallbackBlur ? <BlurView intensity={45} tint="dark" style={StyleSheet.absoluteFill} /> : null}
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { backgroundColor: fallbackTint }]}
      />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  fallback: { overflow: 'hidden' },
});
