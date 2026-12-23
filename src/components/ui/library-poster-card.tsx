import { memo, type ComponentProps } from 'react';

import { PosterCard } from '@/components/ui/poster-card';
import { useLibraryEntry } from '@/lib/library-context';

/** A poster that follows its own library entry instead of the whole library. */
export const LibraryPosterCard = memo(function LibraryPosterCard(
  props: Omit<ComponentProps<typeof PosterCard>, 'entry'>
) {
  const entry = useLibraryEntry(props.mediaType ?? props.movie.mediaType, props.movie.id);
  return <PosterCard {...props} entry={entry} />;
});
