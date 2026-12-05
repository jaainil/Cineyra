import { getUserId, unauthorized } from '@/server/auth';
import { chatJson } from '@/server/ai';
import { openRouterJson } from '@/server/openrouter';
import { enforceAiQuota, enforceRateLimit } from '@/server/rate-limit';

type CoachResult = { questions?: string[] };

export async function POST(request: Request) {
  const userId = await getUserId(request);
  if (!userId) return unauthorized();

  const limited = await enforceRateLimit(request, {
    name: 'ai-review-coach',
    limit: 60,
    windowSeconds: 60 * 60,
    userId,
  });
  if (limited) return limited;
  const quota = await enforceAiQuota(userId, 'review-coach', 30);
  if (quota) return quota;

  const body = await request.json().catch(() => null);
  const title =
    body && typeof body.title === 'string' ? body.title.trim().slice(0, 180) : '';
  const genres = Array.isArray(body?.genres)
    ? body.genres.filter((genre: unknown): genre is string => typeof genre === 'string').slice(0, 8)
    : [];
  const rating = Number(body?.rating);

  if (!title) {
    return Response.json({ error: 'A film title is required.' }, { status: 400 });
  }

  const messages = [
    {
      role: 'system' as const,
      content: [
        'You are Cineyra’s review coach.',
        'Write three short, open-ended, spoiler-free questions that help someone write an honest review.',
        'Reference the genre and mood, never invented plot details.',
        'Return JSON only: {"questions":["...","...","..."]}.',
        'Each question must end with a question mark and be under 180 characters.',
      ].join(' '),
    },
    {
      role: 'user' as const,
      content: JSON.stringify({
        title,
        genres,
        rating: Number.isFinite(rating) && rating >= 1 && rating <= 10 ? rating : null,
      }),
    },
  ];

  const cloud = await openRouterJson<CoachResult>(messages, {
    temperature: 0.7,
    maxTokens: 350,
  });
  const result =
    cloud?.data ??
    (await chatJson<CoachResult>(messages, {
      temperature: 0.7,
      maxTokens: 350,
    }));

  const questions = Array.isArray(result?.questions)
    ? result.questions
        .filter((question): question is string => typeof question === 'string')
        .map((question) => question.trim())
        .filter((question) => question.endsWith('?') && question.length <= 220)
        .slice(0, 3)
    : [];

  return Response.json({
    questions,
    source: questions.length ? 'ai' : 'unavailable',
  });
}
