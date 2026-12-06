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
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, fonts, radius, spacing, touchTarget, typeSize } from '@/constants/tokens';
import { GlassSurface } from '@/components/ui/glass-surface';
import { useAuth } from '@/lib/auth-context';

type Mode = 'signin' | 'signup';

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
  const [verifying, setVerifying] = useState(false);
  const [verified, setVerified] = useState<string | null>(null);

  const isSignup = mode === 'signup';

  function switchMode(next: Mode) {
    if (next === mode || busy || resending || verifying) return;
    void Haptics.selectionAsync();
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
    } else {
      setError(result.error);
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
          transition={400}
        />
        <Image
          source={{ uri: posters[1] }}
          style={[styles.backdrop, styles.backdropB]}
          contentFit="cover"
          transition={400}
        />
        <Image
          source={{ uri: posters[2] }}
          style={[styles.backdrop, styles.backdropC]}
          contentFit="cover"
          transition={400}
        />
        <Image
          source={{ uri: posters[3] }}
          style={[styles.backdrop, styles.backdropD]}
          contentFit="cover"
          transition={400}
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
                <Ionicons name="film" size={18} color={colors.ink} />
              </View>
              <Text style={styles.brandName}>CINEYRA</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              onPress={leaveScreen}
              style={({ pressed }) => [styles.closeButton, pressed && styles.pressed]}>
              <Ionicons name="close" size={22} color={colors.text} />
            </Pressable>
          </View>

          <ScrollView
            contentContainerStyle={styles.scroll}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}>
            <Text accessibilityRole="header" style={styles.headline}>
              Your life in <Text style={styles.headlineAccent}>frames.</Text>
            </Text>
            <Text style={styles.subhead}>
              Keep a diary of what you watch, build a watchlist, and read reviews from other film lovers.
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
                <Pressable
                  accessibilityRole="button"
                  onPress={() => finishAuth(params.returnTo)}
                  style={({ pressed }) => [styles.cta, pressed && styles.ctaPressed]}>
                  <Text style={styles.ctaText}>{params.returnTo ? 'Continue' : 'Go to my account'}</Text>
                  <Ionicons name="arrow-forward" size={18} color={colors.ink} />
                </Pressable>
                <Pressable accessibilityRole="button" onPress={() => void signOut()} style={styles.textButton}>
                  <Text style={styles.textButtonLabel}>Sign out</Text>
                </Pressable>
              </GlassSurface>
            ) : (
              <GlassSurface
                glassEffectStyle="regular"
                tintColor="rgba(8,8,11,0.42)"
                fallbackTint="rgba(18,18,23,0.92)"
                style={styles.card}>
                <View accessibilityRole="tablist" style={styles.switcher}>
                  <Pressable
                    accessibilityRole="tab"
                    accessibilityState={{ selected: isSignup }}
                    disabled={busy || resending || verifying}
                    onPress={() => switchMode('signup')}
                    style={[styles.switchItem, isSignup && styles.switchItemActive]}>
                    <Text style={[styles.switchLabel, isSignup && styles.switchLabelActive]}>
                      Create account
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="tab"
                    accessibilityState={{ selected: !isSignup }}
                    disabled={busy || resending || verifying}
                    onPress={() => switchMode('signin')}
                    style={[styles.switchItem, !isSignup && styles.switchItemActive]}>
                    <Text style={[styles.switchLabel, !isSignup && styles.switchLabelActive]}>
                      Sign in
                    </Text>
                  </Pressable>
                </View>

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
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                      style={styles.passwordToggle}
                      onPress={() => setShowPassword((v) => !v)}>
                      <Ionicons
                        name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                        size={20}
                        color={colors.textFaint}
                      />
                    </Pressable>
                  }
                />

                {!isSignup ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => router.push('/forgot-password')}
                    style={styles.forgotButton}>
                    <Text style={styles.forgotText}>Forgot password?</Text>
                  </Pressable>
                ) : null}

                {notice ? (
                  <View style={styles.verifyBox}>
                    <Ionicons name="mail-unread-outline" size={18} color={colors.gold} />
                    <View style={styles.verifyText}>
                      <Text style={styles.verifyTitle}>Verify your email</Text>
                      <Text style={styles.verifyBody}>{notice}</Text>
                      <View style={styles.codeRow}>
                        <TextInput
                          accessibilityLabel="Verification code"
                          value={code}
                          onChangeText={(value) => setCode(value.replace(/[^0-9]/g, ''))}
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
                        <Pressable
                          accessibilityRole="button"
                          disabled={verifying || code.length < 4 || !pendingEmail}
                          onPress={() => void verify()}
                          style={({ pressed }) => [
                            styles.codeButton,
                            pressed && styles.pressed,
                            (verifying || code.length < 4 || !pendingEmail) && styles.codeButtonDisabled,
                          ]}>
                          <Text style={styles.codeButtonText}>
                            {verifying ? 'Checking…' : 'Verify'}
                          </Text>
                        </Pressable>
                      </View>
                      {!pendingEmail ? (
                        <Text style={styles.verifyHint}>
                          Enter the email address on your account above to use the code or resend the link.
                        </Text>
                      ) : null}
                      <View style={styles.verifyActions}>
                        <Pressable
                          accessibilityRole="button"
                          disabled={resending || !pendingEmail}
                          onPress={() => void resend()}
                          style={({ pressed }) => [styles.verifyAction, pressed && styles.pressed]}>
                          <Text style={styles.verifyActionText}>
                            {resending ? 'Sending…' : 'Resend email'}
                          </Text>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => {
                            setNotice(null);
                            setError(null);
                            switchMode('signin');
                          }}
                          style={({ pressed }) => [styles.verifyAction, pressed && styles.pressed]}>
                          <Text style={styles.verifyActionText}>I’ve verified</Text>
                        </Pressable>
                      </View>
                    </View>
                  </View>
                ) : null}

                {verified ? (
                  <View style={styles.successBox}>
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

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={isSignup ? 'Create account' : 'Sign in'}
                  accessibilityState={{ busy, disabled: busy }}
                  testID="sign-in-submit"
                  disabled={busy}
                  onPress={() => void submit()}
                  style={({ pressed }) => [
                    styles.cta,
                    pressed && styles.ctaPressed,
                    busy && styles.ctaBusy,
                  ]}>
                  {busy ? (
                    <ActivityIndicator color={colors.ink} />
                  ) : (
                    <>
                      <Text style={styles.ctaText}>
                        {isSignup ? 'Create account' : 'Sign in'}
                      </Text>
                      <Ionicons name="arrow-forward" size={18} color={colors.ink} />
                    </>
                  )}
                </Pressable>

              </GlassSurface>
            )}

            <Pressable accessibilityRole="button" onPress={leaveScreen} style={styles.guestButton}>
              <Text style={styles.guestLabel}>Continue as guest</Text>
            </Pressable>

            <Text style={styles.legalLinks}>
              By continuing you agree to our{' '}
              <Text
                accessibilityRole="link"
                onPress={() => router.push('/legal/terms')}
                style={styles.legalLink}>
                Terms of Use
              </Text>{' '}
              and{' '}
              <Text
                accessibilityRole="link"
                onPress={() => router.push('/legal/privacy')}
                style={styles.legalLink}>
                Privacy Policy
              </Text>
              .
            </Text>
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
      <View style={[styles.inputWrap, focused && styles.inputWrapFocused]}>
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
      </View>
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
    transform: [{ rotate: '-9deg' }],
    opacity: 0.5,
  },
  backdropB: {
    top: -130,
    right: -80,
    transform: [{ rotate: '8deg' }],
    opacity: 0.42,
  },
  backdropC: {
    top: 60,
    left: 60,
    transform: [{ rotate: '4deg' }],
    opacity: 0.18,
  },
  backdropD: {
    top: 40,
    right: 40,
    transform: [{ rotate: '-5deg' }],
    opacity: 0.16,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.sm,
  },
  brand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  brandMark: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.gold,
  },
  brandName: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 12,
    letterSpacing: 3.2,
  },
  closeButton: {
    width: touchTarget,
    height: touchTarget,
    borderRadius: radius.pill,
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
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.xxl,
    paddingBottom: spacing.xxl,
    gap: spacing.lg,
  },
  headline: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 52,
    lineHeight: 54,
    letterSpacing: -0.5,
  },
  headlineAccent: {
    fontFamily: fonts.displayItalic,
    color: colors.gold,
  },
  subhead: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: typeSize.body,
    lineHeight: 24,
    marginBottom: spacing.sm,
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
    minHeight: touchTarget,
    paddingVertical: spacing.sm,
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
    fontSize: typeSize.secondary,
    textAlign: 'center',
  },
  switchLabelActive: {
    color: colors.text,
  },
  field: {
    gap: 7,
  },
  fieldLabel: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: typeSize.secondary,
    marginLeft: 2,
  },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.panelInset,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    minHeight: 52,
  },
  inputWrapFocused: {
    borderColor: 'rgba(233,182,76,0.55)',
    backgroundColor: 'rgba(233,182,76,0.04)',
  },
  input: {
    flex: 1,
    minWidth: 0,
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: typeSize.body,
    paddingVertical: spacing.md,
  },
  passwordToggle: {
    marginRight: -spacing.md,
    width: touchTarget,
    minHeight: touchTarget,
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
    fontSize: typeSize.secondary,
    lineHeight: 21,
  },
  forgotButton: {
    alignSelf: 'flex-end',
    minHeight: touchTarget,
    justifyContent: 'center',
  },
  forgotText: {
    color: colors.gold,
    fontFamily: fonts.medium,
    fontSize: typeSize.secondary,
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
    minHeight: touchTarget,
    justifyContent: 'center',
  },
  verifyActionText: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: typeSize.secondary,
  },
  codeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    paddingTop: 6,
  },
  codeInput: {
    flexGrow: 1,
    minWidth: 125,
    minHeight: touchTarget,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: 'rgba(233,182,76,0.35)',
    backgroundColor: 'rgba(8,8,11,0.5)',
    paddingHorizontal: 10,
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: typeSize.body,
  },
  codeButton: {
    minHeight: touchTarget,
    paddingHorizontal: 14,
    borderRadius: radius.sm,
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
    fontSize: typeSize.secondary,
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
    gap: 8,
    backgroundColor: colors.gold,
    borderRadius: radius.md,
    minHeight: 52,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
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
    fontSize: typeSize.body,
    textAlign: 'center',
  },
  legalLinks: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: typeSize.caption,
    lineHeight: 18,
    textAlign: 'center',
    paddingHorizontal: spacing.sm,
  },
  legalLink: {
    color: colors.gold,
    fontFamily: fonts.medium,
  },
  guestButton: {
    alignSelf: 'center',
    minHeight: touchTarget,
    justifyContent: 'center',
  },
  guestLabel: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: typeSize.secondary,
  },
  avatar: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  avatarLetter: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 22,
  },
  signedInTitle: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 28,
    textAlign: 'center',
  },
  signedInEmail: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 13,
    textAlign: 'center',
    marginBottom: spacing.sm,
  },
  textButton: {
    alignSelf: 'center',
    padding: spacing.sm,
    minHeight: touchTarget,
    justifyContent: 'center',
  },
  textButtonLabel: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 13,
  },
});
