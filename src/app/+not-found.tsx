import { Stack, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { StyleSheet, View } from 'react-native';

import { EmptyState } from '@/components/ui/empty-state';
import { colors } from '@/constants/tokens';

/**
 * Custom 404 for unmatched routes. Without this file Expo Router renders its
 * default page, which exposes the dev Sitemap link on the production web app.
 */
export default function NotFoundScreen() {
  const router = useRouter();

  return (
    <View style={styles.root}>
      <Stack.Screen options={{ title: 'Not found' }} />
      <StatusBar style="light" />
      <View style={styles.body}>
        <EmptyState
          icon="film-outline"
          title="This reel is missing"
          body="The page you followed isn't in the vault — it may have moved, or the link is broken."
          actionLabel="Back to Home"
          onAction={() => (router.canGoBack() ? router.back() : router.replace('/'))}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.ink,
  },
  body: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
});
