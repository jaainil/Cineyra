import { Redirect, useLocalSearchParams } from 'expo-router';
import { Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useState } from 'react';

import { colors, fonts, radius } from '@/constants/tokens';
import { appSchemeUrl, appStoreUrl, playStoreUrl, readShareTarget, sharedUrl, targetPath } from '@/lib/shared-links';

export default function SharedLinkScreen() {
  const { kind, id } = useLocalSearchParams<{ kind: string; id: string }>();
  const target = readShareTarget(kind, id);
  const [message, setMessage] = useState('');
  if (!target) return <View style={styles.root}><Text style={styles.body}>This Cineyra link is invalid.</Text></View>;
  if (Platform.OS !== 'web') return <Redirect href={targetPath(target)} />;

  const iosStore = appStoreUrl(process.env.EXPO_PUBLIC_APP_STORE_ID);
  function open(url: string) {
    void Linking.openURL(url).catch(() => setMessage('Could not open the link. Try the install option or copy the shared link.'));
  }
  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.panel}>
        <Text style={styles.brand}>CINEYRA</Text>
        <Text accessibilityRole="header" style={styles.title}>Someone shared a {target.kind === 'tv' ? 'series' : target.kind} with you.</Text>
        <Text style={styles.body}>Open Cineyra to see it, or install the app to get started.</Text>
        <Pressable accessibilityRole="button" style={styles.primary} onPress={() => open(appSchemeUrl(target))}>
          <Text style={styles.primaryText}>Open in Cineyra</Text>
        </Pressable>
        <Pressable accessibilityRole="button" style={styles.secondary} onPress={() => open(playStoreUrl(target))}>
          <Text style={styles.body}>Get it on Google Play</Text>
        </Pressable>
        {iosStore ? (
          <Pressable accessibilityRole="button" style={styles.secondary} onPress={() => open(iosStore)}>
            <Text style={styles.body}>Download on the App Store</Text>
          </Pressable>
        ) : <Text style={styles.body}>The iOS store link is not available yet.</Text>}
        <Text style={styles.body}>After installation, reopen the original link. You can also copy the link below and use Open shared link from Cineyra's home screen.</Text>
        <Text selectable style={styles.link}>{sharedUrl(target)}</Text>
        {message ? <Text accessibilityLiveRegion="polite" style={styles.body}>{message}</Text> : null}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink, justifyContent: 'center', alignItems: 'center', padding: 24 },
  panel: { width: '100%', maxWidth: 480, gap: 16 },
  brand: { color: colors.gold, fontFamily: fonts.bold, letterSpacing: 3 },
  title: { color: colors.text, fontFamily: fonts.display, fontSize: 36 },
  body: { color: colors.textSecondary, fontFamily: fonts.body, fontSize: 15, lineHeight: 23 },
  primary: { backgroundColor: colors.gold, padding: 16, borderRadius: radius.lg, alignItems: 'center' },
  primaryText: { color: colors.ink, fontFamily: fonts.bold, fontSize: 16 },
  secondary: { borderColor: colors.border, borderWidth: 1, padding: 14, borderRadius: radius.lg, alignItems: 'center' },
  link: { color: colors.gold, fontFamily: fonts.body, fontSize: 13 },
});
