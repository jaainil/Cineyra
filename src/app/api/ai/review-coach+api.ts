import { aiError, aiRoute } from '@/server/ai-request';
import { aiGatewayConfigured, chatJson } from '@/server/ai';
import { openRouterConfigured, openRouterJson } from '@/server/openrouter';

type CoachResult = { questions?: string[] };

export const POST = aiRoute('review-coach', { hourly: 60, daily: 30 }, async ({ body, signal, deadlineAt, charge }) => {
  const title =
    body && typeof body.title === 'string' ? body.title.trim().slice(0, 180) : '';
  const genres = Array.isArray(body?.genres)
    ? body.genres.filter((genre: unknown): genre is string => typeof genre === 'string')
      .slice(0, 8).map((genre) => genre.slice(0, 80))
    : [];
  const rating = Number(body?.rating);

  if (!title) {
    return aiError(400, 'invalid_input', 'A film title is required.');
  }
  if (!openRouterConfigured() && !aiGatewayConfigured()) {
    return aiError(503, 'ai_unavailable', 'Review Coach is temporarily unavailable.');
  }
  const quota = await charge();
  if (quota) return quota;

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

  const options = { temperature: 0.7, maxTokens: 350, signal, deadlineAt };
  const cloud = await openRouterJson<CoachResult>(messages, options);
  const result = Array.isArray(cloud?.data.questions) ? cloud.data : await chatJson<CoachResult>(messages, options);

  const questions = Array.isArray(result?.questions)
    ? result.questions
        .filter((question): question is string => typeof question === 'string')
        .map((question) => question.trim())
        .filter((question) => question.endsWith('?') && question.length <= 220)
        .slice(0, 3)
    : [];

  return questions.length
    ? Response.json({ questions, source: 'ai' })
    : aiError(503, 'ai_unavailable', 'Review Coach is temporarily unavailable. Use the built-in prompts below.');
});
