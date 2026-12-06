import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import type { PropsWithChildren } from 'react';
import {
  ActivityIndicator,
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
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, fonts, radius, spacing, touchTarget, typeSize } from '@/constants/tokens';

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
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Go back"
              onPress={() => (router.canGoBack() ? router.back() : router.replace('/sign-in'))}
              style={({ pressed }) => [styles.back, pressed && styles.pressed]}>
              <Ionicons name="arrow-back" size={19} color={colors.text} />
            </Pressable>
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

export function AuthField({ label, ...inputProps }: TextInputProps & { label: string }) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.textFaint}
        selectionColor={colors.gold}
        style={styles.input}
        {...inputProps}
      />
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
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy, disabled: busy || disabled }}
      disabled={busy || disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        pressed && styles.pressed,
        (busy || disabled) && styles.disabled,
      ]}>
      {busy ? (
        <ActivityIndicator color={colors.ink} />
      ) : (
        <Text style={styles.buttonText}>{label}</Text>
      )}
    </Pressable>
  );
}

export function AuthLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="link" onPress={onPress} style={styles.link}>
      <Text style={styles.linkText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  flex: { flex: 1 },
  content: { width: '100%', maxWidth: 480, alignSelf: 'center', paddingHorizontal: spacing.xl, gap: spacing.md },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  back: {
    width: touchTarget,
    height: touchTarget,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  placeholder: { width: touchTarget },
  brand: {
    color: colors.textSecondary,
    fontFamily: fonts.bold,
    fontSize: 10,
    letterSpacing: 2.4,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 40,
    lineHeight: 42,
    marginTop: spacing.lg,
  },
  subtitle: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: typeSize.body,
    lineHeight: 24,
  },
  body: { gap: spacing.md, marginTop: spacing.sm },
  field: { gap: 6 },
  label: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: typeSize.secondary,
  },
  input: {
    backgroundColor: colors.panelInset,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: typeSize.body,
    minHeight: touchTarget,
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  button: {
    minHeight: 50,
    padding: spacing.md,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.gold,
    marginTop: spacing.xs,
  },
  buttonText: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: typeSize.body,
    textAlign: 'center',
  },
  link: { alignSelf: 'center', minHeight: touchTarget, justifyContent: 'center', paddingVertical: spacing.sm },
  linkText: {
    color: colors.gold,
    fontFamily: fonts.medium,
    fontSize: typeSize.secondary,
  },
  disabled: { opacity: 0.6 },
  pressed: { opacity: 0.75 },
});
