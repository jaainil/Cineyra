import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';
import Animated, { css, useReducedMotion } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, fonts, radius, spacing } from '@/constants/tokens';
import { GlassSurface } from '@/components/ui/glass-surface';
import { PressScale } from '@/components/ui/press-scale';
import { SegmentedTabs, type SegmentedTab } from '@/components/ui/segmented-tabs';
import { CSS_EASE_OUT } from '@/constants/motion';
import { useAuth } from '@/lib/auth-context';

type Mode = 'signin' | 'signup';

const AUTH_TABS: SegmentedTab<Mode>[] = [
  { key: 'signup', label: 'Create account' },
  { key: 'signin', label: 'Sign in' },
];

const fieldMotion = css.create({
  wrap: {
    transitionProperty: ['borderColor', 'backgroundColor'],
    transitionDuration: 150,
    transitionTimingFunction: CSS_EASE_OUT,
  },
});

const posters = [
  'https://image.tmdb.org/t/p/w500/1pdfLvkbY9ohJlCjQH2CZjjYVvJ.jpg',
  'https://image.tmdb.org/t/p/w500/8Gxv8gSFCU0XGDykEGv7zR1n2ua.jpg',
  'https://image.tmdb.org/t/p/w500/gEU2QniE6E77NI6lCU6MxlNBvIx.jpg',
  'https://image.tmdb.org/t/p/w500/9gk7adHYeDvHkCSEqAvQNLV5Uge.jpg',
];

function leaveScreen() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

function finishAuth(returnTo?: string) {
  router.dismissTo(returnTo === '/scan-ticket' || returnTo === '/import-reel' ? returnTo : '/profile');
}

export default function SignInScreen() {
  const { user, isLoading, signIn, signUp, signOut, resendVerification, verifyEmailCode } = useAuth();
  const reducedMotion = useReducedMotion();
  const params = useLocalSearchParams<{ mode?: string; returnTo?: string }>();
  const [mode, setMode] = useState<Mode>(params.mode === 'signup' ? 'signup' : 'signin');
  const identifierRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const passwordRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const [name, setName] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingEmail, setPendingEmail] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  const [code, setCode] = useState('');
  const [codeFocused, setCodeFocused] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [verified, setVerified] = useState<string | null>(null);

  const isSignup = mode === 'signup';

  function switchMode(next: Mode) {
    if (next === mode || busy || resending || verifying) return;
    setMode(next);
    setError(null);
    setNotice(null);
  }

  async function resend() {
    if (resending || !pendingEmail) return;
    setResending(true);
    const result = await resendVerification(pendingEmail);
    setResending(false);
    if (result.ok) {
      setError(null);
      setNotice(`We sent another verification email to ${pendingEmail}. Check spam if it is not there.`);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } else {
      setError(result.error);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    }
  }

  async function verify() {
    if (verifying || !pendingEmail) return;
    Keyboard.dismiss();
    setError(null);
    const cleanCode = code.replace(/\s/g, '');
    if (!/^\d{4,8}$/.test(cleanCode)) {
      setError('Enter the code from the email.');
      return;
    }
    setVerifying(true);
    const result = await verifyEmailCode({ email: pendingEmail, code: cleanCode });
    setVerifying(false);
    if (!result.ok) {
      setError(result.error);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setCode('');
    setNotice(null);
    setPendingEmail('');
    if (result.signedIn) {
      finishAuth(params.returnTo);
      return;
    }
    setVerified('Email verified. Sign in with your password.');
    switchMode('signin');
    setIdentifier(pendingEmail);
  }

  async function submit() {
    if (busy) return;
    Keyboard.dismiss();
    setError(null);
    setVerified(null);

    const cleanIdentifier = identifier.trim().replace(/^@/, '');
    const cleanName = name.trim();
    const looksLikeEmail = cleanIdentifier.includes('@');

    if (isSignup && cleanName.length < 2) {
      setError('Tell us what to call you.');
      return;
    }
    if (!cleanIdentifier) {
      setError(isSignup ? 'Enter your email address.' : 'Enter your email or username.');
      return;
    }
    if (looksLikeEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanIdentifier)) {
      setError('Enter a valid email address.');
      return;
    }
    if (!isSignup && !looksLikeEmail && !/^[a-z0-9_]{3,24}$/i.test(cleanIdentifier)) {
      setError('Usernames are 3–24 characters: letters, numbers and underscores.');
      return;
    }
    if (isSignup && !looksLikeEmail) {
      setError('Enter a valid email address.');
      return;
    }
    if (!password) {
      setError('Enter your password.');
      return;
    }
    if (isSignup && password.length < 8) {
      setError('Use at least 8 characters for your password.');
      return;
    }

    setBusy(true);
    try {
      const result = isSignup
        ? await signUp({ name: cleanName, email: cleanIdentifier.toLowerCase(), password })
        : await signIn({ identifier: cleanIdentifier, password });

      if (!result.ok) {
        setError(result.error);
        if (result.needsVerification) {
          const verificationEmail = result.email || (looksLikeEmail ? cleanIdentifier : '');
          setPendingEmail(verificationEmail);
          setNotice(
            verificationEmail
              ? `We sent a verification email to ${verificationEmail}. Open the link inside, or enter the code if it includes one.`
              : 'Open the verification link we emailed you, or enter the code if it includes one.'
          );
        }
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        return;
      }

      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (isSignup) router.dismissTo('/onboarding');
      else finishAuth(params.returnTo);
    } catch {
      setError('Could not connect to sign-in. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.root}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Image
          source={{ uri: posters[0] }}
          style={[styles.backdrop, styles.backdropA]}
          contentFit="cover"
          transition={reducedMotion ? 0 : 300}
        />
        <Image
          source={{ uri: posters[1] }}
          style={[styles.backdrop, styles.backdropB]}
          contentFit="cover"
          transition={reducedMotion ? 0 : 300}
        />
        <Image
          source={{ uri: posters[2] }}
          style={[styles.backdrop, styles.backdropC]}
          contentFit="cover"
          transition={reducedMotion ? 0 : 300}
        />
        <Image
          source={{ uri: posters[3] }}
          style={[styles.backdrop, styles.backdropD]}
          contentFit="cover"
          transition={reducedMotion ? 0 : 300}
        />
        <LinearGradient
          colors={['rgba(8,8,11,0.35)', 'rgba(8,8,11,0.86)', colors.ink]}
          locations={[0, 0.55, 1]}
          style={StyleSheet.absoluteFill}
        />
      </View>

      <SafeAreaView edges={['top', 'bottom', 'left', 'right']} style={styles.safe}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.flex}>
          <View style={styles.topBar}>
            <View style={styles.brand}>
              <View style={styles.brandMark}>
                <Ionicons name="film" size={15} color={colors.ink} />
              </View>
              <Text style={styles.brandName}>CINEYRA</Text>
            </View>
            <PressScale
              accessibilityRole="button"
              accessibilityLabel="Close"
              haptic="selection"
              hitSlop={4}
              onPress={leaveScreen}
              style={styles.closeButton}>
              <Ionicons name="close" size={19} color={colors.text} />
            </PressScale>
          </View>

          <ScrollView
            contentContainerStyle={styles.scroll}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>
            <Text accessibilityRole="header" style={styles.headline}>
              Sign in to Cineyra
            </Text>
            <Text style={styles.subhead}>
              Your watchlist, ratings and reviews follow your account across devices.
            </Text>

            {isLoading ? (
              <View style={styles.loadingCard}>
                <ActivityIndicator accessibilityLabel="Checking your session" color={colors.gold} />
              </View>
            ) : user ? (
              <GlassSurface
                glassEffectStyle="regular"
                tintColor="rgba(8,8,11,0.42)"
                fallbackTint="rgba(18,18,23,0.92)"
                style={styles.card}>
                <View style={styles.avatar}>
                  <Text style={styles.avatarLetter}>
                    {(user.name || user.email).slice(0, 1).toUpperCase()}
                  </Text>
                </View>
                <Text style={styles.signedInTitle}>You’re signed in</Text>
                <Text style={styles.signedInEmail}>{user.email}</Text>
                <PressScale
                  accessibilityRole="button"
                  haptic="light"
                  onPress={() => finishAuth(params.returnTo)}
                  style={styles.cta}>
                  <Text style={styles.ctaText}>{params.returnTo ? 'Continue' : 'Go to my account'}</Text>
                  <Ionicons name="arrow-forward" size={16} color={colors.ink} />
                </PressScale>
                <PressScale
                  accessibilityRole="button"
                  accessibilityLabel="Sign out"
                  haptic="selection"
                  hitSlop={4}
                  onPress={() => void signOut()}
                  style={styles.textButton}>
                  <Text style={styles.textButtonLabel}>Sign out</Text>
                </PressScale>
              </GlassSurface>
            ) : (
              <GlassSurface
                glassEffectStyle="regular"
                tintColor="rgba(8,8,11,0.42)"
                fallbackTint="rgba(18,18,23,0.92)"
                style={styles.card}>
                <SegmentedTabs
                  tabs={AUTH_TABS}
                  active={mode}
                  onChange={switchMode}
                  style={styles.switcher}
                />

                {isSignup && (
                  <Field
                    label="Name"
                    icon="person-outline"
                    placeholder="What should we call you?"
                    value={name}
                    onChangeText={setName}
                    autoCapitalize="words"
                    autoComplete="name"
                    returnKeyType="next"
                    onSubmitEditing={() => identifierRef.current?.focus()}
                  />
                )}

                <Field
                  label={isSignup ? 'Email' : 'Email or username'}
                  icon={isSignup ? 'mail-outline' : 'person-circle-outline'}
                  placeholder={isSignup ? 'you@example.com' : 'Email or @username'}
                  value={identifier}
                  onChangeText={setIdentifier}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete={isSignup ? 'email' : 'username'}
                  keyboardType="email-address"
                  returnKeyType="next"
                  inputRef={identifierRef}
                  onSubmitEditing={() => passwordRef.current?.focus()}
                />

                <Field
                  label="Password"
                  icon="lock-closed-outline"
                  placeholder={isSignup ? 'At least 8 characters' : 'Your password'}
                  value={password}
                  onChangeText={setPassword}
                  autoCapitalize="none"
                  autoComplete={isSignup ? 'new-password' : 'current-password'}
                  secureTextEntry={!showPassword}
                  returnKeyType="go"
                  inputRef={passwordRef}
                  onSubmitEditing={() => void submit()}
                  right={
                    <PressScale
                      accessibilityRole="button"
                      accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                      haptic="selection"
                      hitSlop={4}
                      style={styles.passwordToggle}
                      onPress={() => setShowPassword((v) => !v)}>
                      <Ionicons
                        name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                        size={18}
                        color={colors.textFaint}
                      />
                    </PressScale>
                  }
                />

                {!isSignup ? (
                  <PressScale
                    accessibilityRole="button"
                    accessibilityLabel="Forgot password"
                    haptic="selection"
                    hitSlop={4}
                    onPress={() => router.push('/forgot-password')}
                    containerStyle={styles.forgotButtonWrap}
                    style={styles.forgotButton}>
                    <Text style={styles.forgotText}>Forgot password?</Text>
                  </PressScale>
                ) : null}

                {notice ? (
                  <View accessibilityLiveRegion="polite" style={styles.verifyBox}>
                    <Ionicons name="mail-unread-outline" size={18} color={colors.gold} />
                    <View style={styles.verifyText}>
                      <Text style={styles.verifyTitle}>Verify your email</Text>
                      <Text style={styles.verifyBody}>{notice}</Text>
                      <View style={styles.codeRow}>
                        <Animated.View
                          style={[
                            styles.codeInputWrap,
                            fieldMotion.wrap,
                            codeFocused && styles.inputWrapFocused,
                          ]}>
                          <TextInput
                            accessibilityLabel="Verification code"
                            value={code}
                            onChangeText={(value) => setCode(value.replace(/[^0-9]/g, ''))}
                            onFocus={() => setCodeFocused(true)}
                            onBlur={() => setCodeFocused(false)}
                            placeholder="6-digit code"
                            placeholderTextColor={colors.textFaint}
                            keyboardType="number-pad"
                            autoComplete="one-time-code"
                            textContentType="oneTimeCode"
                            maxLength={8}
                            style={styles.codeInput}
                            selectionColor={colors.gold}
                            returnKeyType="done"
                            onSubmitEditing={() => void verify()}
                          />
                        </Animated.View>
                        <PressScale
                          accessibilityRole="button"
                          accessibilityLabel="Verify code"
                          accessibilityState={{
                            busy: verifying,
                            disabled: verifying || code.length < 4 || !pendingEmail,
                          }}
                          haptic="light"
                          hitSlop={4}
                          disabled={verifying || code.length < 4 || !pendingEmail}
                          onPress={() => void verify()}
                          style={[
                            styles.codeButton,
                            (verifying || code.length < 4 || !pendingEmail) && styles.codeButtonDisabled,
                          ]}>
                          {verifying ? (
                            <ActivityIndicator size="small" color={colors.ink} />
                          ) : (
                            <Text style={styles.codeButtonText}>Verify</Text>
                          )}
                        </PressScale>
                      </View>
                      {!pendingEmail ? (
                        <Text style={styles.verifyHint}>
                          Enter the email address on your account above to use the code or resend the link.
                        </Text>
                      ) : null}
                      <View style={styles.verifyActions}>
                        <PressScale
                          accessibilityRole="button"
                          accessibilityLabel="Resend verification email"
                          accessibilityState={{ busy: resending, disabled: resending || !pendingEmail }}
                          haptic="selection"
                          hitSlop={4}
                          disabled={resending || !pendingEmail}
                          onPress={() => void resend()}
                          style={styles.verifyAction}>
                          <Text style={styles.verifyActionText}>
                            {resending ? 'Sending…' : 'Resend email'}
                          </Text>
                        </PressScale>
                        <PressScale
                          accessibilityRole="button"
                          haptic="selection"
                          hitSlop={4}
                          onPress={() => {
                            setNotice(null);
                            setError(null);
                            switchMode('signin');
                          }}
                          style={styles.verifyAction}>
                          <Text style={styles.verifyActionText}>I’ve verified</Text>
                        </PressScale>
                      </View>
                    </View>
                  </View>
                ) : null}

                {verified ? (
                  <View accessibilityLiveRegion="polite" style={styles.successBox}>
                    <Ionicons name="checkmark-circle" size={16} color={colors.success} />
                    <Text style={styles.successText}>{verified}</Text>
                  </View>
                ) : null}

                {error ? (
                  <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.errorBox}>
                    <Ionicons name="alert-circle" size={16} color={colors.danger} />
                    <Text style={styles.errorText}>{error}</Text>
                  </View>
                ) : null}

                <PressScale
                  accessibilityRole="button"
                  accessibilityLabel={isSignup ? 'Create account' : 'Sign in'}
                  accessibilityState={{ busy, disabled: busy }}
                  haptic="light"
                  testID="sign-in-submit"
                  disabled={busy}
                  onPress={() => void submit()}
                  style={[styles.cta, busy && styles.ctaBusy]}>
                  {busy ? (
                    <ActivityIndicator color={colors.ink} />
                  ) : (
                    <>
                      <Text style={styles.ctaText}>
                        {isSignup ? 'Create account' : 'Sign in'}
                      </Text>
                      <Ionicons name="arrow-forward" size={16} color={colors.ink} />
                    </>
                  )}
                </PressScale>

              </GlassSurface>
            )}

            <PressScale
              accessibilityRole="button"
              accessibilityLabel="Continue as guest"
              haptic="selection"
              hitSlop={4}
              onPress={leaveScreen}
              style={styles.guestButton}>
              <Text style={styles.guestLabel}>Continue as guest</Text>
            </PressScale>

            <View style={styles.legalLinks}>
              <Text style={styles.legalText}>By continuing you agree to our </Text>
              <PressScale
                accessibilityRole="link"
                haptic="selection"
                hitSlop={6}
                onPress={() => router.push('/legal/terms')}>
                <Text style={styles.legalLink}>Terms of Use</Text>
              </PressScale>
              <Text style={styles.legalText}> and </Text>
              <PressScale
                accessibilityRole="link"
                haptic="selection"
                hitSlop={6}
                onPress={() => router.push('/legal/privacy')}>
                <Text style={styles.legalLink}>Privacy Policy</Text>
              </PressScale>
              <Text style={styles.legalText}>.</Text>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

function Field({
  label,
  icon,
  right,
  inputRef,
  ...inputProps
}: TextInputProps & {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  right?: React.ReactNode;
  inputRef?: React.RefObject<React.ComponentRef<typeof TextInput> | null>;
}) {
  const [focused, setFocused] = useState(false);

  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <Animated.View style={[styles.inputWrap, fieldMotion.wrap, focused && styles.inputWrapFocused]}>
        <Ionicons name={icon} size={18} color={focused ? colors.gold : colors.textFaint} />
        <TextInput
          accessibilityLabel={label}
          placeholderTextColor={colors.textFaint}
          selectionColor={colors.gold}
          {...inputProps}
          ref={inputRef}
          onFocus={(event) => {
            setFocused(true);
            inputProps.onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            inputProps.onBlur?.(event);
          }}
          style={styles.input}
        />
        {right}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.ink,
    // Backdrop posters intentionally bleed off-edge; clip them so web
    // doesn't gain a horizontal scrollbar (scrollWidth > viewport).
    overflow: 'hidden',
  },
  flex: { flex: 1 },
  safe: { flex: 1 },
  backdrop: {
    position: 'absolute',
    width: 250,
    height: 375,
    borderRadius: radius.lg,
  },
  backdropA: {
    top: -110,
    left: -70,
    opacity: 0.5,
  },
  backdropB: {
    top: -130,
    right: -80,
    opacity: 0.42,
  },
  backdropC: {
    top: 60,
    left: 60,
    opacity: 0.18,
  },
  backdropD: {
    top: 40,
    right: 40,
    opacity: 0.16,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: spacing.sm,
  },
  brand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  brandMark: {
    width: 26,
    height: 26,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.gold,
  },
  brandName: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 11.5,
    letterSpacing: 2.8,
  },
  closeButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  pressed: { opacity: 0.7 },
  scroll: {
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingTop: 24,
    paddingBottom: 28,
    gap: 14,
  },
  headline: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 34,
    lineHeight: 37,
    letterSpacing: -0.3,
  },
  subhead: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 13.5,
    lineHeight: 21,
    marginBottom: spacing.xs,
  },
  card: {
    backgroundColor: 'transparent',
    borderRadius: radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
  },
  loadingCard: {
    backgroundColor: colors.panel,
    borderRadius: radius.xl,
    padding: spacing.xxl,
    alignItems: 'center',
  },
  switcher: {
    flexDirection: 'row',
    backgroundColor: colors.panelInset,
    borderRadius: radius.pill,
    padding: 3,
    marginBottom: spacing.xs,
  },
  switchItem: {
    flex: 1,
    minHeight: 36,
    paddingVertical: 6,
    paddingHorizontal: spacing.xs,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  switchItemActive: {
    backgroundColor: colors.panelRaised,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  switchLabel: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 12.5,
    textAlign: 'center',
  },
  switchLabelActive: {
    color: colors.text,
  },
  field: {
    gap: 6,
  },
  fieldLabel: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 12.5,
    marginLeft: 2,
  },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.panelInset,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingHorizontal: 12,
    minHeight: 46,
  },
  inputWrapFocused: {
    borderColor: colors.goldBorderStrong,
    backgroundColor: colors.goldWash,
  },
  input: {
    flex: 1,
    minWidth: 0,
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 14,
    paddingVertical: 10,
  },
  passwordToggle: {
    marginRight: -10,
    width: 40,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(255,114,104,0.09)',
    borderRadius: radius.sm,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  errorText: {
    flex: 1,
    color: colors.danger,
    fontFamily: fonts.body,
    fontSize: 12.5,
    lineHeight: 19,
  },
  forgotButtonWrap: { alignSelf: 'flex-end' },
  forgotButton: {
    minHeight: 40,
    justifyContent: 'center',
  },
  forgotText: {
    color: colors.gold,
    fontFamily: fonts.medium,
    fontSize: 12.5,
  },
  verifyBox: {
    flexDirection: 'row',
    gap: 10,
    backgroundColor: 'rgba(233,182,76,0.08)',
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(233,182,76,0.3)',
    padding: 12,
  },
  verifyText: {
    flex: 1,
    gap: 3,
  },
  verifyTitle: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 12,
  },
  verifyBody: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 11.5,
    lineHeight: 16,
  },
  verifyHint: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 11,
    lineHeight: 16,
  },
  verifyActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: spacing.lg,
  },
  verifyAction: {
    minHeight: 40,
    justifyContent: 'center',
  },
  verifyActionText: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 12.5,
  },
  codeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    paddingTop: 6,
  },
  codeInputWrap: {
    flexGrow: 1,
    minWidth: 125,
    minHeight: 44,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(233,182,76,0.35)',
    backgroundColor: 'rgba(8,8,11,0.5)',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  codeInput: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 14,
    paddingHorizontal: 10,
    paddingVertical: 10,
    minHeight: 44,
  },
  codeButton: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.gold,
  },
  codeButtonDisabled: {
    opacity: 0.45,
  },
  codeButtonText: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 12.5,
  },
  successBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(76,201,138,0.1)',
    borderRadius: radius.sm,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  successText: {
    flex: 1,
    color: colors.success,
    fontFamily: fonts.body,
    fontSize: 12.5,
    lineHeight: 18,
  },
  cta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: colors.gold,
    borderRadius: radius.pill,
    minHeight: 46,
    paddingHorizontal: spacing.lg,
    paddingVertical: 10,
    marginTop: spacing.xs,
  },
  ctaPressed: {
    backgroundColor: colors.goldBright,
    transform: [{ scale: 0.99 }],
  },
  ctaBusy: {
    opacity: 0.85,
  },
  ctaText: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 14,
    textAlign: 'center',
  },
  legalLinks: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
  },
  legalText: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 11.5,
    lineHeight: 17,
  },
  legalLink: {
    color: colors.gold,
    fontFamily: fonts.medium,
    fontSize: 11.5,
  },
  guestButton: {
    alignSelf: 'center',
    minHeight: 44,
    justifyContent: 'center',
  },
  guestLabel: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 12.5,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  avatarLetter: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 20,
  },
  signedInTitle: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 22,
    textAlign: 'center',
  },
  signedInEmail: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 12.5,
    textAlign: 'center',
    marginBottom: spacing.sm,
  },
  textButton: {
    alignSelf: 'center',
    padding: spacing.sm,
    minHeight: 44,
    justifyContent: 'center',
  },
  textButtonLabel: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 13,
  },
});
