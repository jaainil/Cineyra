import {
  InstrumentSerif_400Regular,
  InstrumentSerif_400Regular_Italic,
} from '@expo-google-fonts/instrument-serif';
import {
  Manrope_400Regular,
  Manrope_500Medium,
  Manrope_600SemiBold,
  Manrope_700Bold,
  Manrope_800ExtraBold,
} from '@expo-google-fonts/manrope';
import { isRunningInExpoGo } from 'expo';
import { useFonts } from 'expo-font';
import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import { NavigationBar } from 'expo-navigation-bar';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { useReducedMotion } from 'react-native-reanimated';

import { AnimatedSplash } from '@/components/animated-splash';
import { DeferredShareRouter } from '@/components/deferred-share-router';
import { EmptyState } from '@/components/ui/empty-state';
import { PressScale } from '@/components/ui/press-scale';
import { colors, fonts, radius } from '@/constants/tokens';
import { captureError, startErrorTracking } from '@/lib/telemetry';
import { AccountDataProvider } from '@/lib/account-data';
import { AuthProvider } from '@/lib/auth-context';
import { LibraryProvider } from '@/lib/library-context';

const hasNativeSplash = Platform.OS !== 'web';
if (hasNativeSplash) {
  void SplashScreen.preventAutoHideAsync().catch(() => {});
  if (!isRunningInExpoGo()) {
    try {
      SplashScreen.setOptions({ duration: 0, fade: false });
    } catch {
      // Older dev clients without setOptions still fall back cleanly.
    }
  }
}
void startErrorTracking();

/**
 * Root error boundary (Expo Router): without this, any render crash anywhere
 * in the app falls through to a blank white screen with no way back.
 */
export function ErrorBoundary({ error, retry }: { error: Error; retry: () => void }) {
  useEffect(() => {
    void captureError(error);
  }, [error]);

  return (
    <View style={styles.errorRoot}>
      <StatusBar style="light" />
      <View style={styles.errorBody}>
        <EmptyState
          icon="alert-circle-outline"
          title="The projector jammed"
          body="Something went wrong on this screen. Your lists and reviews are safe — give it another go."
        />
        <View style={styles.errorActions}>
          <PressScale
            accessibilityRole="button"
            accessibilityLabel="Try again"
            haptic="selection"
            hitSlop={4}
            onPress={retry}
            style={styles.errorPrimary}>
            <Text style={styles.errorPrimaryText}>Try again</Text>
          </PressScale>
        </View>
      </View>
    </View>
  );
}

const theme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    primary: colors.gold,
    background: colors.ink,
    card: colors.panel,
    text: colors.text,
    border: colors.border,
  },
};

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    InstrumentSerif_400Regular,
    InstrumentSerif_400Regular_Italic,
    Manrope_400Regular,
    Manrope_500Medium,
    Manrope_600SemiBold,
    Manrope_700Bold,
    Manrope_800ExtraBold,
  });
  const [showSplash, setShowSplash] = useState(hasNativeSplash);
  const reducedMotion = useReducedMotion();

  const handleSplashFinish = useCallback(() => setShowSplash(false), []);

  if (!fontsLoaded && !fontError) {
    return null;
  }

  return (
    <GestureHandlerRootView style={styles.root}>
    <KeyboardProvider>
      <AuthProvider>
        <AccountDataProvider>
        <LibraryProvider>
        <ThemeProvider value={theme}>
          <NavigationBar style="dark" hidden={false} />
          <StatusBar style="light" />
          <View style={styles.root}>
            <View
              accessibilityElementsHidden={showSplash}
              importantForAccessibility={showSplash ? 'no-hide-descendants' : 'auto'}
              style={styles.root}>
              <Stack
                screenOptions={{
                  headerShown: false,
                  contentStyle: { backgroundColor: colors.ink },
                  animation: reducedMotion ? 'fade' : 'default',
                  animationMatchesGesture: !reducedMotion,
                }}>
                <Stack.Screen name="(tabs)" />
                <Stack.Screen
                  name="sign-in"
                  options={{ presentation: 'modal' }}
                />
                <Stack.Screen
                  name="library-sheet"
                  options={{ presentation: 'modal' }}
                />
                <Stack.Screen
                  name="write-review"
                  options={{ presentation: 'modal' }}
                />
                <Stack.Screen
                  name="forgot-password"
                  options={{ presentation: 'modal' }}
                />
              </Stack>
            </View>
            <DeferredShareRouter />
            {showSplash ? <AnimatedSplash onFinish={handleSplashFinish} /> : null}
          </View>
        </ThemeProvider>
        </LibraryProvider>
        </AccountDataProvider>
      </AuthProvider>
    </KeyboardProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.ink,
  },
  errorRoot: {
    flex: 1,
    backgroundColor: colors.ink,
  },
  errorBody: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  errorActions: {
    flexDirection: 'row',
    justifyContent: 'center',
  },
  errorPrimary: {
    minHeight: 44,
    paddingHorizontal: 22,
    borderRadius: radius.pill,
    backgroundColor: colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorPrimaryText: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 13,
  },
});
