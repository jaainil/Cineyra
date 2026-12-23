import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useState, type ComponentRef, type PropsWithChildren, type ReactNode, type Ref } from 'react';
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
import { colors, fonts, radius, spacing, touchTarget } from '@/constants/tokens';

export function DiscoveryHeading({ eyebrow, title, body }: {
  eyebrow: string;
  title: string;
  body?: string;
}) {
  return (
    <View style={styles.heading}>
      <Text style={discoveryStyles.eyebrow}>{eyebrow}</Text>
      <Text accessibilityRole="header" style={styles.title}>{title}</Text>
      {body ? <Text style={styles.lede}>{body}</Text> : null}
    </View>
  );
}

export function DiscoveryBackButton({ onPress }: { onPress: () => void }) {
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel="Go back"
      haptic="selection"
      style={styles.back}
      onPress={onPress}>
      <Ionicons name="arrow-back" color={colors.text} size={19} />
    </PressScale>
  );
}

export function DiscoveryScreen({ title, children }: PropsWithChildren<{ title: string }>) {
  return (
    <SafeAreaView style={styles.root}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={styles.content}>
        <View style={styles.navigation}>
          <DiscoveryBackButton onPress={() => (router.canGoBack() ? router.back() : router.replace('/discover'))} />
        </View>
        <DiscoveryHeading eyebrow="The library" title={title} />
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

export const discoveryStyles = StyleSheet.create({
  body: { color: colors.textSecondary, fontFamily: fonts.body, fontSize: 14, lineHeight: 21 },
  eyebrow: {
    color: colors.gold,
    fontFamily: fonts.bold,
    fontSize: 10,
    lineHeight: 15,
    letterSpacing: 1.6,
    textTransform: 'uppercase',
  },
  heading: { color: colors.text, fontFamily: fonts.display, fontSize: 24, lineHeight: 28 },
  inputWrap: {
    backgroundColor: colors.panel,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingLeft: spacing.lg,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  inputWrapFocused: {
    borderColor: colors.goldBorderStrong,
    backgroundColor: colors.goldWash,
  },
  inputDisabled: { opacity: 0.55 },
  input: {
    flex: 1,
    minWidth: 0,
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 16,
    paddingRight: spacing.sm,
    paddingVertical: spacing.md,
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
  leadingIcon,
  trailingAction,
  ref,
  style,
  editable = true,
  onFocus,
  onBlur,
  ...inputProps
}: TextInputProps & {
  label: string;
  leadingIcon?: keyof typeof Ionicons.glyphMap;
  trailingAction?: ReactNode;
  ref?: Ref<ComponentRef<typeof TextInput>>;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <Animated.View
      style={[
        discoveryStyles.inputWrap,
        discoveryInputMotion.wrap,
        focused && discoveryStyles.inputWrapFocused,
        editable === false && discoveryStyles.inputDisabled,
      ]}>
      {leadingIcon ? (
        <Ionicons
          accessible={false}
          name={leadingIcon}
          size={18}
          color={focused ? colors.gold : colors.textSecondary}
        />
      ) : null}
      <TextInput
        {...inputProps}
        ref={ref}
        accessibilityLabel={inputProps.accessibilityLabel ?? label}
        placeholder={inputProps.placeholder ?? label}
        placeholderTextColor={inputProps.placeholderTextColor ?? colors.textFaint}
        selectionColor={inputProps.selectionColor ?? colors.gold}
        underlineColorAndroid="transparent"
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
      {trailingAction}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  content: { width: '100%', maxWidth: 760, alignSelf: 'center', padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.lg },
  navigation: { alignItems: 'flex-start' },
  back: {
    height: touchTarget,
    width: touchTarget,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  heading: { gap: spacing.xs },
  title: { color: colors.text, fontFamily: fonts.display, fontSize: 42, lineHeight: 45 },
  lede: { color: colors.textSecondary, fontFamily: fonts.body, fontSize: 14, lineHeight: 21, maxWidth: 440 },
});
