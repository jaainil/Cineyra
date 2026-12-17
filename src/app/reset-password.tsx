import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text } from 'react-native';

import { AuthButton, AuthField, AuthLink, AuthPage } from '@/components/ui/auth-page';
import { triggerHaptic } from '@/components/ui/press-scale';
import { colors, fonts, radius } from '@/constants/tokens';
import { useAuth } from '@/lib/auth-context';

export default function ResetPasswordScreen() {
  const params = useLocalSearchParams<{ token?: string; email?: string; error?: string }>();
  const token = Array.isArray(params.token) ? params.token[0] : params.token;
  const emailParam = Array.isArray(params.email) ? params.email[0] : params.email;
  const linkError = Array.isArray(params.error) ? params.error[0] : params.error;
  const { resetPassword, resetPasswordWithCode, requestPasswordReset } = useAuth();

  const [email, setEmail] = useState(emailParam ?? '');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);
  const redirectTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isLinkFlow = !!token;

  async function submit() {
    if (busy) return;
    setError('');
    setNotice('');
    if (password.length < 8) {
      setError('Use at least 8 characters for your password.');
      return;
    }
    if (password !== confirm) {
      setError('The passwords do not match.');
      return;
    }

    if (token) {
      setBusy(true);
      const result = await resetPassword({ token, password });
      setBusy(false);
      if (!result.ok) {
        setError(result.error);
        triggerHaptic('error');
        return;
      }
    } else {
      const cleanEmail = email.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        setError('Enter the email on your account.');
        return;
      }
      const cleanCode = code.replace(/\s/g, '');
      if (!/^\d{4,8}$/.test(cleanCode)) {
        setError('Enter the code from your email.');
        return;
      }
      setBusy(true);
      const result = await resetPasswordWithCode({ email: cleanEmail, code: cleanCode, password });
      setBusy(false);
      if (!result.ok) {
        setError(result.error);
        triggerHaptic('error');
        return;
      }
    }

    // Inline confirmation on every platform (Alert.alert is a no-op on web,
    // so web users previously got no feedback before the redirect).
    setNotice('Password updated. Sign in with your new password.');
    triggerHaptic('success');
    redirectTimer.current = setTimeout(() => {
      router.replace('/sign-in?mode=signin');
    }, 1400);
  }

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setTimeout(() => setResendCooldown((value) => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  useEffect(() => () => {
    if (redirectTimer.current) clearTimeout(redirectTimer.current);
  }, []);

  async function resend() {
    if (resending || busy || resendCooldown > 0) return;
    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Enter the email on your account.');
      return;
    }
    setError('');
    setNotice('');
    setResending(true);
    setResendCooldown(60);
    const result = await requestPasswordReset(cleanEmail);
    setResending(false);
    if (!result.ok) {
      setError(result.error);
      triggerHaptic('error');
      return;
    }
    setNotice(`We sent a new code to ${cleanEmail}.`);
    triggerHaptic('selection');
  }

  if (linkError && !token) {
    return (
      <AuthPage
        title="Link expired."
        subtitle="This password reset link is invalid or expired. Request a fresh code instead.">
        <Text style={styles.error}>
          {linkError === 'INVALID_TOKEN'
            ? 'That reset link has expired or was already used.'
            : 'That reset link could not be verified.'}
        </Text>
        <AuthButton
          label="Request a new code"
          onPress={() => router.replace('/forgot-password')}
        />
        <AuthLink label="Back to sign in" onPress={() => router.replace('/sign-in?mode=signin')} />
      </AuthPage>
    );
  }

  return (
    <AuthPage
      title="Choose a new password."
      subtitle={
        isLinkFlow
          ? 'Use at least eight characters. You’ll be signed out everywhere else.'
          : 'Enter the 6-digit code we emailed you, then choose a new password.'
      }>
      {!isLinkFlow ? (
        <>
          <AuthField
            label="Email"
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            placeholder="you@example.com"
          />
          <AuthField
            label="Reset code"
            value={code}
            onChangeText={(value) => setCode(value.replace(/[^0-9]/g, ''))}
            keyboardType="number-pad"
            autoComplete="one-time-code"
            textContentType="oneTimeCode"
            maxLength={8}
            placeholder="6-digit code"
          />
        </>
      ) : null}

      <AuthField
        label="New password"
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoCapitalize="none"
        autoComplete="new-password"
        placeholder="At least 8 characters"
      />
      <AuthField
        label="Confirm password"
        value={confirm}
        onChangeText={setConfirm}
        secureTextEntry
        autoCapitalize="none"
        autoComplete="new-password"
        placeholder="Repeat the password"
      />

      {!!notice && (
        <Text accessibilityLiveRegion="polite" style={styles.notice}>{notice}</Text>
      )}
      {!!error && (
        <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>
      )}

      <AuthButton label="Update password" busy={busy} onPress={() => void submit()} />
      {!isLinkFlow ? (
        <AuthLink
          label={
            resending
              ? 'Sending…'
              : resendCooldown > 0
                ? `Send a new code in ${resendCooldown}s`
                : 'Send a new code'
          }
          disabled={resending || resendCooldown > 0}
          onPress={() => void resend()}
        />
      ) : null}
      <AuthLink label="Back to sign in" onPress={() => router.replace('/sign-in?mode=signin')} />
    </AuthPage>
  );
}

const styles = StyleSheet.create({
  notice: {
    color: colors.success,
    backgroundColor: 'rgba(127,176,105,0.10)',
    borderRadius: radius.sm,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: fonts.body,
    fontSize: 12.5,
    lineHeight: 18,
  },
  error: {
    color: colors.danger,
    backgroundColor: colors.dangerTint,
    borderRadius: radius.sm,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: fonts.body,
    fontSize: 12.5,
    lineHeight: 18,
  },
});
