import { router, useLocalSearchParams } from 'expo-router';
import { Text } from 'react-native';
import { AuthButton } from '@/components/ui/auth-page';
import { DiscoveryScreen, discoveryStyles } from '@/components/ui/discovery-screen';
import { ReviewCard } from '@/components/ui/review-card';
import { useApi } from '@/hooks/use-api';
import { sharedTarget, sharedRoute } from '@/lib/shared-links';
import type { Review } from '@/types/movie';

export default function SharedReview() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const target = sharedTarget('review', id);
  const query = useApi<{ review: Review }>(target ? '/api/reviews/' + target.id : null);
  const review = query.data?.review;
  return (
    <DiscoveryScreen title="Shared review">
      {query.isLoading ? <Text accessibilityLiveRegion="polite" style={discoveryStyles.body}>Loading review…</Text>
        : review ? <>
          <ReviewCard key={review.id} review={review} onHidden={() => query.setData(null)} />
          <AuthButton label="View title" onPress={() => router.push(sharedRoute({ kind: review.mediaType, id: review.movieId }))} />
        </> : <>
          <Text style={discoveryStyles.body}>{query.error ?? 'This review is unavailable.'}</Text>
          {target ? <AuthButton label="Try again" onPress={query.refresh} /> : null}
          <AuthButton label="Sign in" onPress={() => router.push('/sign-in')} />
        </>}
    </DiscoveryScreen>
  );
}
