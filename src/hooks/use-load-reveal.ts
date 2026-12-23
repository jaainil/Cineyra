import { useState } from 'react';
import { FadeIn } from 'react-native-reanimated';

import { DURATION, EASE_OUT } from '@/constants/motion';

const LOADED = FadeIn.duration(DURATION.enter).easing(EASE_OUT);

/**
 * `entering` for content that replaces a skeleton. Undefined when the content
 * was already there on mount, so cached and re-virtualized views never replay.
 * Opacity only, so it is safe with reduced motion.
 */
export function useLoadReveal(loading: boolean) {
  const [waited, setWaited] = useState(loading);
  if (loading && !waited) setWaited(true);
  return waited ? LOADED : undefined;
}
