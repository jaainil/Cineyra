import { Redirect, useLocalSearchParams } from 'expo-router';
import { sharedRoute, sharedTarget } from '@/lib/shared-links';

export default function SharedDestination() {
  const { kind, id } = useLocalSearchParams<{ kind: string; id: string }>();
  const target = sharedTarget(kind, id);
  return <Redirect href={target ? sharedRoute(target) : '/open-shared-link'} />;
}
