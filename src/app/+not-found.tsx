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
      <Stack.Screen options={{ title: 'Page not found' }} />
      <StatusBar style="light" />
      <View style={styles.body}>
        <EmptyState
          icon="film-outline"
          title="Page not found"
          body="This link might be out of date. Head home to find something to watch."
          actionLabel="Back to Home"
          onAction={() => router.replace('/')}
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
    width: '100%',
    maxWidth: 500,
    alignSelf: 'center',
  },
});
