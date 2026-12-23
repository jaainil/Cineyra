import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { AuthButton, AuthLink, AuthPage } from '@/components/ui/auth-page';
import { colors, fonts, radius, spacing } from '@/constants/tokens';
import { authClient } from '@/lib/auth-client';
import { useAuth } from '@/lib/auth-context';

type State = 'checking' | 'ok' | 'error';

export default function VerifyEmailScreen() {
  const params = useLocalSearchParams<{ token?: string; error?: string }>();
  const token = Array.isArray(params.token) ? params.token[0] : params.token;
  const linkError = Array.isArray(params.error) ? params.error[0] : params.error;
  const { refresh } = useAuth();
  // No token (bare/deep-linked visit, stripped URL) must NOT claim success:
  // only a token that verifies upstream may enter the 'ok' state.
  const [state, setState] = useState<State>(linkError || !token ? 'error' : 'checking');

  useEffect(() => {
    if (!token) return;
    let alive = true;
    void authClient
      .verifyEmail({ query: { token } })
      .then((result) => {
        if (!alive) return;
        if (result.error) {
          setState('error');
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          return;
        }
        setState('ok');
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        void refresh();
      })
      .catch(() => {
        if (alive) {
          setState('error');
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        }
      });
    return () => {
      alive = false;
    };
  }, [token, refresh]);

  return (
    <AuthPage
      title={state === 'error' ? 'Link unavailable.' : state === 'ok' ? 'Email verified.' : 'Verifying your email.'}
      subtitle={
        state === 'ok'
          ? 'Your email is verified. Sign in to finish setting up your diary.'
          : state === 'checking'
            ? 'We’re checking the verification link you opened.'
            : 'This verification link is invalid or has expired. Request a fresh one from the sign-in screen.'
      }>
      <View
        accessibilityRole={state === 'error' ? 'alert' : undefined}
        accessibilityLiveRegion="polite"
        accessibilityState={{ busy: state === 'checking' }}
        style={styles.status}>
        {state === 'checking' ? (
          <ActivityIndicator color={colors.gold} />
        ) : (
          <Ionicons
            name={state === 'ok' ? 'checkmark-circle' : 'alert-circle'}
            size={30}
            color={state === 'ok' ? colors.success : colors.danger}
          />
        )}
        <Text style={styles.statusText}>
          {state === 'checking'
            ? 'One moment…'
            : state === 'ok'
              ? 'Email verified'
              : 'Verification failed'}
        </Text>
      </View>

      {state !== 'checking' ? (
        <>
          <AuthButton
            label="Go to sign in"
            onPress={() => router.replace('/sign-in?mode=signin')}
          />
          {state === 'error' ? (
            <AuthLink
              label="Forgot your password?"
              onPress={() => router.replace('/forgot-password')}
            />
          ) : null}
        </>
      ) : null}
    </AuthPage>
  );
}

const styles = StyleSheet.create({
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.lg,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.panelInset,
  },
  statusText: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 14,
  },
});
