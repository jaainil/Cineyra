import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import type { PropsWithChildren } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PressScale } from '@/components/ui/press-scale';
import { colors, fonts, radius } from '@/constants/tokens';

export function DiscoveryScreen({ title, children }: PropsWithChildren<{ title: string }>) {
  return (
    <SafeAreaView style={styles.root}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
        <View style={styles.header}>
          <PressScale accessibilityRole="button" accessibilityLabel="Go back" style={styles.back}
            onPress={() => router.canGoBack() ? router.back() : router.replace('/discover')}>
            <Ionicons name="arrow-back" color={colors.text} size={22} />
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
  input: {
    color: colors.text, backgroundColor: colors.panel, borderColor: colors.border,
    borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, paddingHorizontal: 12, minHeight: 44,
    fontFamily: fonts.body, fontSize: 14,
  },
  row: { flexDirection: 'row', gap: 8, alignItems: 'center', flexWrap: 'wrap' },
  item: {
    flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border,
  },
  itemText: { flex: 1, color: colors.text, fontFamily: fonts.semibold, fontSize: 13.5 },
  action: {
    backgroundColor: colors.gold, paddingHorizontal: 16, paddingVertical: 11,
    borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center',
  },
  actionText: { color: colors.ink, fontFamily: fonts.bold, fontSize: 13 },
  error: { color: colors.danger, fontFamily: fonts.medium, fontSize: 12.5 },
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
  content: { width: '100%', maxWidth: 760, alignSelf: 'center', padding: 20, paddingBottom: 40, gap: 14 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  back: {
    height: 38, width: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.panel, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border,
  },
  title: { flex: 1, color: colors.text, fontFamily: fonts.display, fontSize: 26, lineHeight: 30 },
});
