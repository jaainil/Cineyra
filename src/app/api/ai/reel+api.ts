import { aiError, aiRoute, msUntil, readAiMedia } from '@/server/ai-request';
import { openRouterConfigured, openRouterJson } from '@/server/openrouter';
import { searchMovies } from '@/server/tmdb';
import type { MovieSummary } from '@/types/movie';

type Media =
  | { kind: 'image'; url: string }
  | { kind: 'video'; url: string };

export const POST = aiRoute('reel', { hourly: 20, daily: 10, media: true }, async ({ body, signal, deadlineAt, charge, refund }) => {
  const legacyUrl = typeof body.url === 'string' ? body.url.trim() : '';
  if (legacyUrl) {
    return Response.json(
      {
        error:
          'Link import is no longer supported. Upload a screenshot or screen recording of the list instead.',
      },
      { status: 400 }
    );
  }

  const image = readAiMedia(body.image, 'image');
  const video = readAiMedia(body.video, 'video');
  let media: Media | null = null;
  if (image) {
    media = { kind: 'image', url: image };
  } else if (video) {
    media = { kind: 'video', url: video };
  }

  if (!media) {
    return aiError(400, 'invalid_input', 'Upload a supported screenshot or MP4, MOV or WebM recording.');
  }
  if (!openRouterConfigured()) return aiError(503, 'ai_unavailable', 'Import is temporarily unavailable.');
  const quota = await charge();
  if (quota) return quota;

  const mediaPart =
    media.kind === 'video'
      ? ({ type: 'video_url', video_url: { url: media.url } } as const)
      : ({ type: 'image_url', image_url: { url: media.url } } as const);

  const result = await openRouterJson<{ titles?: unknown }>(
    [
      {
        role: 'system',
        content: [
          'You extract film titles from screenshots and recordings of film lists, posts and reels.',
          'Read text overlays, captions, posters and audio.',
          'Return JSON only: {"titles":[{"title":"Exact title","year":2024}]}',
          'Only include titles you actually saw or heard. Never invent.',
          'Use exact release titles where possible. Maximum 20 titles.',
        ].join(' '),
      },
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: 'List every film mentioned in this post or reel.',
          },
          mediaPart,
        ],
      },
    ],
    { temperature: 0.2, maxTokens: 800, signal, retryTransient: true, deadlineAt }
  );

  if (!Array.isArray(result?.data.titles)) {
    return aiError(503, 'ai_unavailable', 'Import is temporarily unavailable. Try again in a moment.');
  }
  const titles = result.data.titles.slice(0, 20).flatMap((item: unknown) => {
    if (!item || typeof item !== 'object' || !('title' in item) || typeof item.title !== 'string') return [];
    const title = item.title.trim().slice(0, 180);
    const rawYear = 'year' in item ? item.year : null;
    const year = typeof rawYear === 'string' || typeof rawYear === 'number' ? Number(rawYear) : NaN;
    return title.length > 1 ? [{ title, year }] : [];
  }).slice(0, 15);

  if (!titles.length) {
    return aiError(422, 'no_match', 'No movie titles were found in that post. Try a clearer screenshot.');
  }

  // Budget the matching fan-out against the deadline with time to spare;
  // refund the charged quota if there is no realistic time left to match.
  const remaining = msUntil(deadlineAt);
  if (remaining < 2000) {
    await refund();
    return aiError(504, 'ai_timeout', 'Import timed out before matching. Try again — quota not used.');
  }
  const matchSignal = AbortSignal.any([signal, AbortSignal.timeout(Math.max(300, remaining - 600))]);
  const matches = await Promise.allSettled(
    titles.map((item) => searchMovies(item.title, 1, matchSignal))
  );
  const movies: MovieSummary[] = [];
  for (const [index, match] of matches.entries()) {
    if (match.status !== 'fulfilled') continue;
    const { title, year } = titles[index];
    const exact = match.value.results.filter((movie) => normalizeTitle(movie.title) === normalizeTitle(title));
    const movie = exact.find((item) => Number(item.releaseDate?.slice(0, 4)) === year) ?? exact[0];
    if (movie && !movies.some((item) => item.id === movie.id)) movies.push(movie);
  }
  if (!movies.length) {
    const live = matches.some((match) => match.status === 'fulfilled' && match.value.source === 'tmdb');
    return live
      ? aiError(422, 'no_match', 'We found titles but couldn’t match them to TMDB.')
      : aiError(503, 'catalog_unavailable', 'The movie catalog is temporarily unavailable.');
  }

  return Response.json({
    movies,
    titles: titles.map((item) => item.title),
    source: 'ai',
    mediaKind: media.kind,
  });
});

function normalizeTitle(value: string) {
  return value.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]/gu, '');
}
