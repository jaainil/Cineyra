import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, fonts, radius } from '@/constants/tokens';
import { parseSharedUrl, targetPath } from '@/lib/shared-links';

export default function OpenSharedLinkScreen() {
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  function open() {
    const target = parseSharedUrl(value);
    if (!target) {
      setError('Paste a valid Cineyra movie, series, or review share link.');
      return;
    }
    router.replace(targetPath(target));
  }
  return (
    <SafeAreaView style={styles.root}>
      <Pressable accessibilityRole="button" onPress={() => router.canGoBack() ? router.back() : router.replace('/')}>
        <Text style={styles.back}>‹ Back</Text>
      </Pressable>
      <Text accessibilityRole="header" style={styles.title}>Open shared link</Text>
      <Text style={styles.body}>Paste the Cineyra link you received before installing the app.</Text>
      <TextInput accessibilityLabel="Cineyra share link" autoCapitalize="none" autoCorrect={false}
        keyboardType="url" value={value} onChangeText={(text) => { setValue(text); setError(''); }}
        placeholder="https://cineyar.altctrlai.com/share/..." placeholderTextColor={colors.textFaint}
        style={styles.input} onSubmitEditing={open} />
      {error ? <Text accessibilityLiveRegion="polite" style={styles.body}>{error}</Text> : null}
      <Pressable accessibilityRole="button" style={styles.button} onPress={open}>
        <Text style={styles.buttonText}>Open link</Text>
      </Pressable>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink, padding: 24, gap: 18 },
  back: { color: colors.gold, fontFamily: fonts.bold, paddingVertical: 8 },
  title: { color: colors.text, fontFamily: fonts.display, fontSize: 32 },
  body: { color: colors.textSecondary, fontFamily: fonts.body, lineHeight: 22 },
  input: { color: colors.text, backgroundColor: colors.panel, borderRadius: radius.lg, padding: 16 },
  button: { backgroundColor: colors.gold, borderRadius: radius.lg, padding: 16, alignItems: 'center' },
  buttonText: { color: colors.ink, fontFamily: fonts.bold },
});
