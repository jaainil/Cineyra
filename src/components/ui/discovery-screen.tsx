import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState, type PropsWithChildren } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from 'react-native';
import Animated, { css } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PressScale } from '@/components/ui/press-scale';
import { CSS_EASE_OUT, DURATION } from '@/constants/motion';
import { colors, fonts, radius } from '@/constants/tokens';

export function DiscoveryScreen({ title, children }: PropsWithChildren<{ title: string }>) {
  return (
    <SafeAreaView style={styles.root}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <PressScale
            accessibilityRole="button"
            accessibilityLabel="Go back"
            haptic="selection"
            hitSlop={4}
            style={styles.back}
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/discover'))}>
            <Ionicons name="arrow-back" color={colors.text} size={20} />
          </PressScale>
          <Text accessibilityRole="header" style={styles.title}>{title}</Text>
        </View>
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

export const discoveryStyles = StyleSheet.create({
  body: { color: colors.textSecondary, fontFamily: fonts.body, fontSize: 13, lineHeight: 20 },
  heading: { color: colors.text, fontFamily: fonts.display, fontSize: 20, lineHeight: 24 },
  inputWrap: {
    backgroundColor: colors.panel,
    borderColor: colors.border,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    minHeight: 46,
    justifyContent: 'center',
  },
  inputWrapFocused: {
    borderColor: colors.goldBorderStrong,
    backgroundColor: colors.goldWash,
  },
  inputDisabled: { opacity: 0.55 },
  input: {
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 14,
    paddingVertical: 10,
  },
  row: { flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' },
  item: {
    flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border,
  },
  itemText: { flex: 1, color: colors.text, fontFamily: fonts.semibold, fontSize: 13.5 },
  action: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 46,
    backgroundColor: colors.gold,
    paddingHorizontal: 16,
    borderRadius: radius.pill,
  },
  actionText: { color: colors.ink, fontFamily: fonts.bold, fontSize: 13 },
  error: { color: colors.danger, fontFamily: fonts.medium, fontSize: 12.5 },
});

const discoveryInputMotion = css.create({
  wrap: {
    transitionProperty: ['borderColor', 'backgroundColor'],
    transitionDuration: DURATION.state,
    transitionTimingFunction: CSS_EASE_OUT,
  },
});

export function DiscoveryInput({
  label,
  style,
  editable = true,
  onFocus,
  onBlur,
  ...inputProps
}: TextInputProps & { label: string }) {
  const [focused, setFocused] = useState(false);
  return (
    <Animated.View
      style={[
        discoveryStyles.inputWrap,
        discoveryInputMotion.wrap,
        focused && discoveryStyles.inputWrapFocused,
        editable === false && discoveryStyles.inputDisabled,
      ]}>
      <TextInput
        {...inputProps}
        accessibilityLabel={inputProps.accessibilityLabel ?? label}
        placeholder={inputProps.placeholder ?? label}
        placeholderTextColor={inputProps.placeholderTextColor ?? colors.textFaint}
        selectionColor={colors.gold}
        editable={editable}
        style={[discoveryStyles.input, style]}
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
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  content: { width: '100%', maxWidth: 760, alignSelf: 'center', padding: 20, paddingBottom: 40, gap: 14 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  back: {
    height: 40, width: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.panel, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border,
  },
  title: { flex: 1, color: colors.text, fontFamily: fonts.display, fontSize: 26, lineHeight: 30 },
});
