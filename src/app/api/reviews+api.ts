import { getUserId, unauthorized } from '@/server/auth';
import { invalidateRecommendations } from '@/server/recommendations';
import { readVerdict } from '@/lib/verdict';
import { readVibes } from '@/lib/vibes';
import {
  getFeedReviews,
  getMovieReviews,
  getMovieStats,
  getMyReview,
  getProfileByUsername,
  getReviewsByAuthor,
  saveReview,
} from '@/server/community';
import { enforceRateLimit } from '@/server/rate-limit';
import { apiError } from '@/server/log';
import { readMediaType, readPosterPath, readReleaseDate, readTitle } from '@/server/validation';

export async function GET(request: Request) {
  const userId = await getUserId(request);
  const limited = await enforceRateLimit(request, {
    name: 'reviews-read',
    limit: 120,
    windowSeconds: 60,
    userId,
  });
  if (limited) return limited;
  const url = new URL(request.url);

  const movieParam = url.searchParams.get('movieId');
  const mediaType = url.searchParams.get('mediaType') === 'tv' ? 'tv' : 'movie';
  const mine = url.searchParams.get('mine') === '1';
  const username = url.searchParams.get('username');
  if (url.searchParams.get('author') === 'me') {
    if (!userId) return unauthorized();
    const offset = Math.max(0, Math.min(100_000, Number(url.searchParams.get('offset')) || 0));
    const reviews = await getReviewsByAuthor(userId, userId, 24, Math.floor(offset));
    return Response.json({ reviews }, { headers: { 'Cache-Control': 'private, no-store' } });
  }
  const titleId = Number(movieParam);
  if (movieParam !== null && (!Number.isInteger(titleId) || titleId < 1 || titleId > 2147483647)) {
    return Response.json({ error: 'Invalid movieId' }, { status: 400 });
  }

  if (mine) {
    if (!userId) return unauthorized();
    if (!movieParam) return Response.json({ error: 'movieId is required' }, { status: 400 });
    const review = await getMyReview(titleId, userId, mediaType);
    return Response.json({ reviews: review ? [review] : [] }, { headers: { 'Cache-Control': 'private, no-store' } });
  }

  if (username) {
    const profile = await getProfileByUsername(username, userId);
    if (!profile) return Response.json({ error: 'Profile not found' }, { status: 404 });
    return Response.json(
      { reviews: profile.reviews },
      { headers: { 'Cache-Control': 'private, no-store' } }
    );
  }

  if (movieParam !== null) {
    const [reviews, community] = await Promise.all([
      getMovieReviews(titleId, userId, mediaType),
      getMovieStats(titleId, mediaType),
    ]);
    return Response.json({ reviews, community }, { headers: { 'Cache-Control': 'private, no-store' } });
  }

  const limitParam = Number(url.searchParams.get('limit') ?? '30');
  const limit = Number.isFinite(limitParam) ? Math.min(Math.max(limitParam, 1), 50) : 30;
  const reviews = await getFeedReviews(userId, limit);
  return Response.json({ reviews }, { headers: { 'Cache-Control': 'private, no-store' } });
}

export async function POST(request: Request) {
  const userId = await getUserId(request);
  if (!userId) return unauthorized();

  const limited = await enforceRateLimit(request, {
    name: 'reviews-write',
    limit: 30,
    windowSeconds: 60,
    userId,
  });
  if (limited) return limited;

  let body: any;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const movieId = Number(body?.movieId);
  const rating = Number(body?.rating);
  const text = typeof body?.body === 'string' ? body.body.trim() : '';
  const title = readTitle(body?.title) ?? '';

  if (!Number.isInteger(movieId) || movieId < 1 || movieId > 2147483647) {
    return Response.json({ error: 'movieId is required' }, { status: 400 });
  }
  if (!Number.isInteger(rating) || rating < 1 || rating > 10) {
    return Response.json({ error: 'rating must be 1-10' }, { status: 400 });
  }
  if (text.length < 1) {
    return Response.json({ error: 'Write a few words first' }, { status: 400 });
  }
  if (text.length > 5000) {
    return Response.json({ error: 'Review is too long (5000 characters max)' }, { status: 400 });
  }
  if (!title) {
    return Response.json({ error: 'Movie title is required' }, { status: 400 });
  }

  const genreRatings: Record<string, number> = {};
  if (body?.genreRatings && typeof body.genreRatings === 'object') {
    for (const [key, raw] of Object.entries(body.genreRatings).slice(0, 8)) {
      const genre = String(key).trim().slice(0, 40);
      const score = Number(raw);
      if (genre && Number.isInteger(score) && score >= 1 && score <= 10) {
        genreRatings[genre] = score;
      }
    }
  }

  let review: Awaited<ReturnType<typeof saveReview>>;
  try {
    review = await saveReview(userId, {
      movieId,
      mediaType: readMediaType(body.mediaType),
      title,
      rating,
      body: text,
      genreRatings,
      vibes: body.vibes === undefined ? undefined : readVibes(body.vibes),
      verdict: body.verdict === undefined ? undefined : readVerdict(body.verdict),
      taggedUserIds: Array.isArray(body.taggedUserIds)
        ? body.taggedUserIds.filter((id: unknown): id is string => typeof id === 'string').slice(0, 10)
        : undefined,
      posterPath: readPosterPath(body.posterPath),
      releaseDate: readReleaseDate(body.releaseDate),
    });
  } catch (error) {
    return apiError(request, 'reviews.create', error);
  }

  invalidateRecommendations(userId);
  return Response.json({ review }, { status: 201, headers: { 'Cache-Control': 'no-store' } });
}
