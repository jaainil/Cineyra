import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState, type PropsWithChildren } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';
import Animated, { css } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PressScale } from '@/components/ui/press-scale';
import { CSS_EASE_OUT, DURATION } from '@/constants/motion';
import { colors, fonts, radius, spacing } from '@/constants/tokens';

export function AuthPage({
  title,
  subtitle,
  children,
}: PropsWithChildren<{ title: string; subtitle: string }>) {
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.root}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.flex}>
        <ScrollView
          contentContainerStyle={[
            styles.content,
            { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 40 },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          <View style={styles.topBar}>
            <PressScale
              accessibilityRole="button"
              accessibilityLabel="Go back"
              haptic="selection"
              hitSlop={4}
              onPress={() => (router.canGoBack() ? router.back() : router.replace('/sign-in'))}
              style={styles.back}>
              <Ionicons name="arrow-back" size={19} color={colors.text} />
            </PressScale>
            <Text style={styles.brand}>CINEYRA</Text>
            <View style={styles.placeholder} />
          </View>

          <Text accessibilityRole="header" style={styles.title}>{title}</Text>
          <Text style={styles.subtitle}>{subtitle}</Text>
          <View style={styles.body}>{children}</View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const fieldMotion = css.create({
  wrap: {
    transitionProperty: ['borderColor', 'backgroundColor'],
    transitionDuration: DURATION.state,
    transitionTimingFunction: CSS_EASE_OUT,
  },
});

export function AuthField({
  label,
  style,
  editable = true,
  onFocus,
  onBlur,
  ...inputProps
}: TextInputProps & { label: string }) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <Animated.View
        style={[
          styles.inputWrap,
          fieldMotion.wrap,
          focused && styles.inputWrapFocused,
          editable === false && styles.disabledField,
        ]}>
        <TextInput
          {...inputProps}
          accessibilityLabel={inputProps.accessibilityLabel ?? label}
          placeholderTextColor={inputProps.placeholderTextColor ?? colors.textFaint}
          selectionColor={colors.gold}
          editable={editable}
          style={[styles.input, style]}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
        />
      </Animated.View>
    </View>
  );
}

export function AuthButton({
  label,
  onPress,
  busy,
  disabled,
}: {
  label: string;
  onPress: () => void;
  busy?: boolean;
  disabled?: boolean;
}) {
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy: !!busy, disabled: !!(busy || disabled) }}
      haptic="light"
      disabled={busy || disabled}
      onPress={onPress}
      style={[styles.button, (busy || disabled) && styles.disabled]}>
      {busy ? (
        <ActivityIndicator color={colors.ink} />
      ) : (
        <Text style={styles.buttonText}>{label}</Text>
      )}
    </PressScale>
  );
}

export function AuthLink({
  label,
  onPress,
  disabled,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <PressScale
      accessibilityRole="link"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      haptic="selection"
      disabled={disabled}
      onPress={onPress}
      containerStyle={styles.linkWrap}
      style={[styles.link, disabled && styles.disabled]}>
      <Text style={styles.linkText}>{label}</Text>
    </PressScale>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  flex: { flex: 1 },
  content: { width: '100%', maxWidth: 480, alignSelf: 'center', paddingHorizontal: 20, gap: spacing.md },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  back: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  placeholder: { width: 40 },
  brand: {
    color: colors.textSecondary,
    fontFamily: fonts.bold,
    fontSize: 10,
    letterSpacing: 2.4,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 32,
    lineHeight: 35,
    marginTop: spacing.md,
  },
  subtitle: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 13.5,
    lineHeight: 21,
  },
  body: { gap: spacing.md, marginTop: spacing.sm },
  field: { gap: 6 },
  label: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 12.5,
  },
  inputWrap: {
    backgroundColor: colors.panelInset,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    minHeight: 46,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
  inputWrapFocused: {
    borderColor: colors.goldBorderStrong,
    backgroundColor: colors.goldWash,
  },
  disabledField: { opacity: 0.55 },
  input: {
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 14,
    paddingVertical: 10,
  },
  button: {
    minHeight: 46,
    padding: spacing.md,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.gold,
    marginTop: spacing.xs,
  },
  buttonText: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 14,
    textAlign: 'center',
  },
  linkWrap: { alignSelf: 'center' },
  link: { minHeight: 44, justifyContent: 'center', paddingVertical: spacing.sm },
  linkText: {
    color: colors.gold,
    fontFamily: fonts.medium,
    fontSize: 12.5,
  },
  disabled: { opacity: 0.6 },
});
