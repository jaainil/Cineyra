import { useIsFocused } from 'expo-router';
import { useState } from 'react';
import { Platform } from 'react-native';

// Native tabs mount all routes up front. Defer expensive content until first
// focus, then keep it mounted so switching tabs preserves the user's place.
export function useTabVisited() {
  const focused = useIsFocused();
  const [visited, setVisited] = useState(Platform.OS === 'web' || focused);
  if (focused && !visited) setVisited(true);
  return visited;
}
