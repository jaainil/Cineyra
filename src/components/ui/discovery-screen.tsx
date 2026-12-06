import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import type { PropsWithChildren } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, fonts, radius } from '@/constants/tokens';

export function DiscoveryScreen({ title, children }: PropsWithChildren<{ title: string }>) {
  return (
    <SafeAreaView style={styles.root}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <Pressable accessibilityRole="button" accessibilityLabel="Go back" style={styles.back}
            onPress={() => router.canGoBack() ? router.back() : router.replace('/discover')}>
            <Ionicons name="arrow-back" color={colors.text} size={22} />
          </Pressable>
          <Text accessibilityRole="header" style={styles.title}>{title}</Text>
        </View>
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

export const discoveryStyles = StyleSheet.create({
  body: { color: colors.textSecondary, fontFamily: fonts.body, fontSize: 14, lineHeight: 21 },
  heading: { color: colors.text, fontFamily: fonts.display, fontSize: 27 },
  input: {
    color: colors.text, backgroundColor: colors.panel, borderColor: colors.borderStrong,
    borderWidth: 1, borderRadius: radius.md, paddingHorizontal: 14, minHeight: 48,
    fontFamily: fonts.body, fontSize: 15,
  },
  row: { flexDirection: 'row', gap: 10, alignItems: 'center', flexWrap: 'wrap' },
  item: {
    flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderStrong,
  },
  itemText: { flex: 1, color: colors.text, fontFamily: fonts.semibold, fontSize: 15 },
  action: { backgroundColor: colors.gold, padding: 14, borderRadius: radius.md, alignItems: 'center' },
  actionText: { color: colors.ink, fontFamily: fonts.bold, fontSize: 14 },
  error: { color: colors.danger, fontFamily: fonts.medium, fontSize: 14 },
});

export function DiscoveryInput({ label, value, onChangeText, editable }: {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  editable?: boolean;
}) {
  return <TextInput accessibilityLabel={label} placeholder={label}
    placeholderTextColor={colors.textSecondary} style={discoveryStyles.input}
    value={value} onChangeText={onChangeText} editable={editable} maxLength={160} />;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  content: { width: '100%', maxWidth: 760, alignSelf: 'center', padding: 20, paddingBottom: 44, gap: 16 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  back: { minHeight: 44, width: 44, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, color: colors.text, fontFamily: fonts.display, fontSize: 37 },
});
