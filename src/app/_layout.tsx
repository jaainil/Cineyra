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
import { useFonts } from 'expo-font';
import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import { NavigationBar } from 'expo-navigation-bar';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { AnimatedSplash } from '@/components/animated-splash';
import { EmptyState } from '@/components/ui/empty-state';
import { colors, fonts, radius } from '@/constants/tokens';
import { captureError, startErrorTracking } from '@/lib/telemetry';
import { AccountDataProvider } from '@/lib/account-data';
import { AuthProvider } from '@/lib/auth-context';
import { LibraryProvider } from '@/lib/library-context';

const hasNativeSplash = Platform.OS !== 'web';
if (hasNativeSplash) {
  void SplashScreen.preventAutoHideAsync().catch(() => {});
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
          body="Something went wrong on this screen. Your lists and reviews are safe — try again, or head back home."
        />
        <View style={styles.errorActions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Try again"
            onPress={retry}
            style={({ pressed }) => [styles.errorPrimary, pressed && styles.pressed]}>
            <Text style={styles.errorPrimaryText}>Try again</Text>
          </Pressable>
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

  const handleSplashFinish = useCallback(() => setShowSplash(false), []);

  if (!fontsLoaded && !fontError) {
    return null;
  }

  return (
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
                }}>
                <Stack.Screen name="(tabs)" />
                <Stack.Screen name="movie/[id]" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="tv/[id]" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="scan-ticket" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="person/[id]" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="company/[id]" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="import-reel" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="user/[username]" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="calendar" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="collections" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="collection/[id]" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen
                  name="sign-in"
                  options={{ presentation: 'modal', animation: 'slide_from_bottom' }}
                />
                <Stack.Screen
                  name="onboarding"
                  options={{ animation: 'slide_from_right' }}
                />
                <Stack.Screen
                  name="for-you"
                  options={{ animation: 'slide_from_right' }}
                />
                <Stack.Screen
                  name="library-sheet"
                  options={{ presentation: 'modal', animation: 'slide_from_bottom' }}
                />
                <Stack.Screen
                  name="write-review"
                  options={{ presentation: 'modal', animation: 'slide_from_bottom' }}
                />
                <Stack.Screen name="notifications" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="settings" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="legal/privacy" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="legal/terms" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen name="legal/about" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen
                  name="legal/delete-account"
                  options={{ animation: 'slide_from_right' }}
                />
                <Stack.Screen name="verify-email" options={{ animation: 'slide_from_right' }} />
                <Stack.Screen
                  name="forgot-password"
                  options={{ presentation: 'modal', animation: 'slide_from_bottom' }}
                />
                <Stack.Screen name="reset-password" options={{ animation: 'slide_from_right' }} />
              </Stack>
            </View>
            {showSplash ? <AnimatedSplash onFinish={handleSplashFinish} /> : null}
          </View>
        </ThemeProvider>
      </LibraryProvider>
      </AccountDataProvider>
    </AuthProvider>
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
    height: 42,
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
  pressed: {
    opacity: 0.75,
  },
});
