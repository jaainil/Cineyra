import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import type { PropsWithChildren, ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PressScale } from '@/components/ui/press-scale';
import { colors, fonts, radius, spacing } from '@/constants/tokens';

export function LegalPage({
  title,
  updated,
  intro,
  children,
}: PropsWithChildren<{ title: string; updated?: string; intro?: ReactNode }>) {
  const insets = useSafeAreaInsets();
  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: insets.top + spacing.lg,
            paddingBottom: insets.bottom + spacing.xxxl,
            paddingLeft: Math.max(spacing.xl, insets.left),
            paddingRight: Math.max(spacing.xl, insets.right),
          },
        ]}
        showsVerticalScrollIndicator={false}>
        <View style={styles.topBar}>
          <PressScale
            accessibilityRole="button"
            accessibilityLabel="Go back"
            haptic="selection"
            hitSlop={4}
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/profile'))}
            style={styles.back}>
            <Ionicons name="arrow-back" size={19} color={colors.text} />
          </PressScale>
          <Text style={styles.topTitle}>Cineyra</Text>
          <View style={styles.placeholder} />
        </View>

        <View style={styles.heading}>
          <Text style={styles.eyebrow}>Support &amp; legal</Text>
          <Text accessibilityRole="header" style={styles.title}>{title}</Text>
          {updated ? <Text style={styles.updated}>Last updated {updated}</Text> : null}
        </View>
        {intro ? <View style={styles.intro}>{intro}</View> : null}
        {children}
      </ScrollView>
    </View>
  );
}

export function LegalSection({ title, children }: PropsWithChildren<{ title: string }>) {
  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

export function LegalText({ children }: PropsWithChildren) {
  return <Text selectable style={styles.body}>{children}</Text>;
}

export function LegalLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <PressScale
      accessibilityRole="link"
      accessibilityLabel={label}
      haptic="selection"
      onPress={onPress}
      style={styles.link}>
      <Text style={styles.linkText}>{label}</Text>
      <Ionicons name="chevron-forward" size={16} color={colors.gold} />
    </PressScale>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  content: {
    width: '100%',
    maxWidth: 680,
    alignSelf: 'center',
    gap: spacing.xl,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  back: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  placeholder: { width: 44 },
  topTitle: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 14,
  },
  heading: { gap: spacing.sm, paddingTop: spacing.sm },
  eyebrow: {
    color: colors.gold,
    fontFamily: fonts.bold,
    fontSize: 11,
    letterSpacing: 1.8,
    textTransform: 'uppercase',
  },
  title: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 42,
    lineHeight: 44,
  },
  updated: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 12,
  },
  intro: {
    padding: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  section: {
    gap: spacing.md,
    paddingTop: spacing.lg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  sectionTitle: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 25,
    lineHeight: 30,
  },
  body: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 24,
  },
  link: {
    minHeight: 48,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  linkText: { flex: 1, color: colors.text, fontFamily: fonts.semibold, fontSize: 14, lineHeight: 20 },
});
