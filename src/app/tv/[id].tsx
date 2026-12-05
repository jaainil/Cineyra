import { useLocalSearchParams } from 'expo-router';

import TitleScreen from '@/components/detail/title-screen';

export default function ShowScreen() {
  const { id, season } = useLocalSearchParams<{ id: string; season?: string }>();
  return <TitleScreen mediaType="tv" id={Number(id)} initialSeason={season ? Number(season) : undefined} />;
}
