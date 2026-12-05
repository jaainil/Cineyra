import { router } from 'expo-router';
import { useState } from 'react';
import { Text, StyleSheet } from 'react-native';

import { AuthButton, AuthField, AuthLink, AuthPage } from '@/components/ui/auth-page';
import { colors, fonts } from '@/constants/tokens';
import { useAuth } from '@/lib/auth-context';

export default function ForgotPasswordScreen() {
  const { requestPasswordReset } = useAuth();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit() {
    if (busy) return;
    setError('');
    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Enter a valid email address.');
      return;
    }
    setBusy(true);
    const result = await requestPasswordReset(cleanEmail);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.replace({
      pathname: '/reset-password',
      params: { email: cleanEmail },
    });
  }

  return (
    <AuthPage
      title="Reset your password."
      subtitle="Enter the email on your account and we’ll send a 6-digit reset code.">
      <AuthField
        label="Email"
        value={email}
        onChangeText={setEmail}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        placeholder="you@example.com"
        returnKeyType="go"
        onSubmitEditing={() => void submit()}
      />
      {!!error && <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
      <AuthButton label="Send reset code" busy={busy} onPress={() => void submit()} />
      <AuthLink label="Back to sign in" onPress={() => (router.canGoBack() ? router.back() : router.replace('/sign-in?mode=signin'))} />
    </AuthPage>
  );
}

const styles = StyleSheet.create({
  error: {
    color: colors.danger,
    fontFamily: fonts.body,
    fontSize: 11.5,
    lineHeight: 16,
  },
});
