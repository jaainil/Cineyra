import { router, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ReviewCard } from '@/components/ui/review-card';
import { EmptyState } from '@/components/ui/empty-state';
import { colors, fonts } from '@/constants/tokens';
import { useApi } from '@/hooks/use-api';
import { readShareTarget } from '@/lib/shared-links';
import type { Review } from '@/types/movie';

export default function SharedReviewScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const target = readShareTarget('review', id);
  const query = useApi<{ review: Review }>(target ? '/api/reviews/' + target.id : null);
  const goBack = () => router.canGoBack() ? router.back() : router.replace('/');
  return (
    <SafeAreaView style={styles.root}>
      <ScrollView contentContainerStyle={styles.content}>
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={goBack}>
          <Text style={styles.back}>‹ Back</Text>
        </Pressable>
        <Text accessibilityRole="header" style={styles.title}>Shared review</Text>
        {query.isLoading ? <ActivityIndicator color={colors.gold} /> : query.data?.review ? (
          <ReviewCard key={query.data.review.id} review={query.data.review}
            onLikeChange={(reviewId, likedByMe, likeCount) => {
              if (query.data?.review.id === reviewId) query.setData({ review: { ...query.data.review, likedByMe, likeCount } });
            }}
            onHidden={() => query.setData(null)} />
        ) : (
          <View>
            <EmptyState icon="chatbubble-outline" title="Review unavailable"
              body={query.error && !/not found/i.test(query.error) ? query.error : 'This review may be private, deleted, or unavailable to you.'}
              actionLabel={target ? 'Try again' : 'Go home'} onAction={target ? query.refresh : goBack} />
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  content: { padding: 20, gap: 20 },
  back: { color: colors.gold, fontFamily: fonts.bold, fontSize: 16, paddingVertical: 8 },
  title: { color: colors.text, fontFamily: fonts.display, fontSize: 30 },
});
