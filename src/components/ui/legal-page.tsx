import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import type { PropsWithChildren, ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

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
          { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 48 },
        ]}
        showsVerticalScrollIndicator={false}>
        <View style={styles.topBar}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Go back"
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/profile'))}
            style={({ pressed }) => [styles.back, pressed && styles.pressed]}>
            <Ionicons name="arrow-back" size={19} color={colors.text} />
          </Pressable>
          <Text style={styles.topTitle}>Cineyra</Text>
          <View style={styles.placeholder} />
        </View>

        <Text style={styles.title}>{title}</Text>
        {updated ? <Text style={styles.updated}>Last updated {updated}</Text> : null}
        {intro ? <View style={styles.intro}>{intro}</View> : null}
        {children}
      </ScrollView>
    </View>
  );
}

export function LegalSection({ title, children }: PropsWithChildren<{ title: string }>) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

export function LegalText({ children }: PropsWithChildren) {
  return <Text selectable style={styles.body}>{children}</Text>;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  content: { paddingHorizontal: spacing.xl, gap: spacing.lg },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  back: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  placeholder: { width: 38 },
  topTitle: {
    color: colors.textSecondary,
    fontFamily: fonts.semibold,
    fontSize: 10,
    letterSpacing: 1.6,
    textTransform: 'uppercase',
  },
  title: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 40,
    lineHeight: 43,
    marginTop: spacing.sm,
  },
  updated: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 10.5,
    marginTop: -8,
  },
  intro: {
    padding: 14,
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  section: { gap: 7 },
  sectionTitle: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 10,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
  },
  body: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 12.5,
    lineHeight: 20,
  },
  pressed: { opacity: 0.7 },
});
