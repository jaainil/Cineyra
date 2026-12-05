import { getUserId, unauthorized } from '@/server/auth';
import { openRouterJson } from '@/server/openrouter';
import { enforceAiQuota, enforceRateLimit } from '@/server/rate-limit';
import { searchMovies } from '@/server/tmdb';
import type { MovieSummary } from '@/types/movie';

type ReelResult = {
  titles?: { title?: string; year?: number | string }[];
};

type Media =
  | { kind: 'image'; url: string }
  | { kind: 'video'; url: string };

export async function POST(request: Request) {
  const userId = await getUserId(request);
  if (!userId) return unauthorized();

  const limited = await enforceRateLimit(request, {
    name: 'ai-reel',
    limit: 20,
    windowSeconds: 60 * 60,
    userId,
  });
  if (limited) return limited;
  const quota = await enforceAiQuota(userId, 'reel', 10);
  if (quota) return quota;

  const declared = Number(request.headers.get('content-length') ?? 0);
  if (Number.isFinite(declared) && declared > 13_000_000) {
    return Response.json({ error: 'Choose a screenshot or recording under 8 MB.' }, { status: 413 });
  }

  const body = await request.json().catch(() => null);
  const image = body && typeof body.image === 'string' ? body.image : '';
  const video = body && typeof body.video === 'string' ? body.video : '';
  const legacyUrl = body && typeof body.url === 'string' ? body.url.trim() : '';
  if (legacyUrl) {
    return Response.json(
      {
        error:
          'Link import is no longer supported. Upload a screenshot or screen recording of the list instead.',
      },
      { status: 400 }
    );
  }

  let media: Media | null = null;
  if (image.startsWith('data:image/') && image.length <= 12_000_000) {
    media = { kind: 'image', url: image };
  } else if (video) {
    if (!/^data:video\/(?:mp4|mov|webm);base64,/.test(video) || video.length > 11_200_000) {
      return Response.json({ error: 'Choose an MP4, MOV or WebM recording under 8 MB.' }, { status: 400 });
    }
    media = { kind: 'video', url: video };
  }

  if (!media) {
    return Response.json({ error: 'Upload a screenshot or screen recording of the list.' }, { status: 400 });
  }

  const mediaPart =
    media.kind === 'video'
      ? ({ type: 'video_url', video_url: { url: media.url } } as const)
      : ({ type: 'image_url', image_url: { url: media.url } } as const);

  const result = await openRouterJson<ReelResult>(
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
    { temperature: 0.2, maxTokens: 800, retries: 2 }
  );

  const titles = (result?.data.titles ?? [])
    .map((item) => ({
      title: typeof item.title === 'string' ? item.title.trim().slice(0, 180) : '',
      year: Number(item.year),
    }))
    .filter((item) => item.title.length > 1)
    .slice(0, 15);

  if (!titles.length) {
    return Response.json(
      { error: 'No movie titles were found in that post. Try a clearer screenshot.' },
      { status: 422 }
    );
  }

  const matches = await Promise.allSettled(
    titles.map((item) => searchMovies(item.title, 1))
  );
  const movies: MovieSummary[] = [];
  for (const [index, match] of matches.entries()) {
    if (match.status !== 'fulfilled') continue;
    const { title, year } = titles[index];
    const exact = match.value.results.filter((movie) => normalizeTitle(movie.title) === normalizeTitle(title));
    const movie = exact.find((item) => Number(item.releaseDate?.slice(0, 4)) === year) ?? exact[0];
    if (movie && !movies.some((item) => item.id === movie.id)) movies.push(movie);
  }

  return Response.json({
    movies,
    titles: titles.map((item) => item.title),
    source: 'ai',
    mediaKind: media.kind,
  });
}

function normalizeTitle(value: string) {
  return value.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]/gu, '');
}
