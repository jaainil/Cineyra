import { useLocalSearchParams } from 'expo-router';

import TitleScreen from '@/components/detail/title-screen';

export default function MovieScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <TitleScreen key={id} mediaType="movie" id={Number(id)} />;
}
