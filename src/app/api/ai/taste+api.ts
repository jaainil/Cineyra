import { DIRECTOR_SUGGESTIONS } from '@/constants/directors';
import { GENRES } from '@/constants/genres';
import { INDUSTRIES, INDUSTRY_BY_KEY } from '@/constants/industries';
import { aiError, aiRoute } from '@/server/ai-request';
import { aiGatewayConfigured, chatJson } from '@/server/ai';
import { openRouterConfigured, openRouterJson } from '@/server/openrouter';
import { searchPeople } from '@/server/tmdb';

type AiTaste = { summary?: unknown; industries?: unknown; genres?: unknown; directors?: unknown };

type Suggestion = {
  summary: string;
  industries: string[];
  genres: { id: number; name: string }[];
  directors: { id: number; name: string; profilePath: string | null }[];
};

const INDUSTRY_HINTS: Record<string, string[]> = {
  bollywood: ['bollywood', 'hindi', 'bombay'],
  hollywood: ['hollywood', 'english', 'american', 'british'],
  tollywood: ['tollywood', 'telugu'],
  kollywood: ['kollywood', 'tamil'],
  mollywood: ['mollywood', 'malayalam'],
  sandalwood: ['sandalwood', 'kannada'],
  bengali: ['bengali', 'bengal'],
  marathi: ['marathi'],
  punjabi: ['punjabi'],
  korean: ['korean', 'k-drama', 'korea'],
  japanese: ['japanese', 'anime', 'japan'],
  world: ['world cinema', 'international', 'foreign'],
};

const GENRE_HINTS: Record<number, string[]> = {
  28: ['action', 'fight', 'explosion'],
  12: ['adventure', 'journey', 'quest'],
  16: ['animation', 'animated', 'anime'],
  35: ['comedy', 'comedies', 'funny', 'laugh', 'feel-good'],
  80: ['crime', 'gangster', 'heist'],
  99: ['documentary', 'true story', 'real life'],
  18: ['drama', 'emotional', 'moving'],
  10751: ['family', 'kids', 'wholesome'],
  14: ['fantasy', 'magic', 'myth'],
  36: ['history', 'historical', 'period'],
  27: ['horror', 'scary', 'fear'],
  10402: ['music', 'musical', 'concert'],
  9648: ['mystery', 'whodunit', 'puzzle'],
  10749: ['romance', 'romantic', 'rom-com'],
  878: ['science fiction', 'sci-fi', 'space', 'future'],
  53: ['thriller', 'tense', 'suspense'],
  10752: ['war', 'battle', 'soldier'],
  37: ['western', 'cowboy'],
};

function matchesHint(text: string, hint: string) {
  if (hint.includes(' ') || hint.includes('-')) return text.includes(hint);
  const escaped = hint.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\b${escaped}(s|es|ic|ical|ing|ed)?\\b`).test(text);
}

function heuristicTaste(description: string): Suggestion {
  const text = description.toLowerCase();
  const industries = INDUSTRIES.filter((industry) =>
    (INDUSTRY_HINTS[industry.key] ?? []).some((hint) => matchesHint(text, hint))
  )
    .map((industry) => industry.key)
    .slice(0, 4);
  const genres = GENRES.filter((genre) =>
    (GENRE_HINTS[genre.id] ?? []).some((hint) => matchesHint(text, hint))
  ).slice(0, 6);
  const names = Object.values(DIRECTOR_SUGGESTIONS)
    .flat()
    .filter((name) => text.includes(name.toLowerCase()))
    .slice(0, 3);

  return {
    summary: industries.length || genres.length
      ? 'We picked up on the words in your description. Adjust any chip that feels wrong.'
      : 'Tell us a little more — a mood, a language, a director, or a film you love.',
    industries,
    genres,
    directors: names.map((name) => ({
      id: 0,
      name,
      profilePath: null,
    })),
  };
}

async function resolveDirectors(names: string[], signal: AbortSignal) {
  const unique = [...new Set(names.map((name) => name.trim()).filter(Boolean))].slice(0, 4);
  const results = await Promise.allSettled(unique.map((name) => searchPeople(name, signal)));
  const directors: { id: number; name: string; profilePath: string | null }[] = [];
  for (const result of results) {
    if (result.status !== 'fulfilled') continue;
    const person =
      result.value.find((item) => item.knownForDepartment === 'Directing') ??
      result.value[0];
    if (person && !directors.some((director) => director.id === person.id)) {
      directors.push({
        id: person.id,
        name: person.name,
        profilePath: person.profilePath,
      });
    }
  }
  return directors;
}

function stringList(value: unknown, limit: number) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string')
    .slice(0, limit).map((item) => item.trim().slice(0, 120)) : [];
}

export const POST = aiRoute('taste', { hourly: 30, daily: 20 }, async ({ body, signal, deadlineAt, charge }) => {
  const description =
    body && typeof body.description === 'string'
      ? body.description.trim().slice(0, 800)
      : '';
  if (description.length < 8) {
    return aiError(400, 'invalid_input', 'Tell us a little more about what you love.');
  }

  const currentIndustries = stringList(body.industries, 20).filter((key) => INDUSTRY_BY_KEY.has(key));
  const currentGenres = stringList(body.genres, 20);

  const allowedIndustries = INDUSTRIES.map((industry) => `${industry.key} (${industry.label})`).join(', ');
  const allowedGenres = GENRES.map((genre) => genre.name).join(', ');

  const messages = [
    {
      role: 'system' as const,
      content: [
        'You are Cineyra’s taste interviewer.',
        'Turn a short free-text answer into film taste signals.',
        'Return JSON only, with this shape:',
        '{"summary":"one short sentence","industries":["key"],"genres":["Genre"],"directors":["Name"]}',
        `Allowed industry keys: ${allowedIndustries}.`,
        `Allowed genres: ${allowedGenres}.`,
        'Use 0-4 industries, 0-6 genres and 0-3 director names.',
        'Never invent genres or industries outside the allowed lists.',
      ].join(' '),
    },
    {
      role: 'user' as const,
      content: JSON.stringify({
        description,
        currentIndustries,
        currentGenres,
        popularDirectors: Object.values(DIRECTOR_SUGGESTIONS).flat().slice(0, 40),
      }),
    },
  ];

  let ai: AiTaste | null = null;
  if (openRouterConfigured() || aiGatewayConfigured()) {
    const quota = await charge();
    if (quota) return quota;
    const options = { temperature: 0.5, maxTokens: 500, signal, deadlineAt };
    const cloud = await openRouterJson<AiTaste>(messages, options);
    ai = cloud?.data ?? await chatJson<AiTaste>(messages, options);
    if (!ai || ![ai.industries, ai.genres, ai.directors].some(Array.isArray)) ai = null;
  }
  const source = ai ? 'ai' : 'heuristic';

  const fallback = heuristicTaste(description);

  const industries = [
    ...new Set(
      (ai ? stringList(ai.industries, 6) : fallback.industries).filter(
        (key) => INDUSTRY_BY_KEY.has(key)
      )
    ),
  ].slice(0, 6);

  const genreNames = ai ? stringList(ai.genres, 12) : fallback.genres.map((genre) => genre.name);
  const genres = GENRES.filter((genre) =>
    genreNames.some((name) => name.toLowerCase() === genre.name.toLowerCase())
  );

  const directorNames = ai
    ? stringList(ai.directors, 4)
    : fallback.directors.map((director) => director.name);
  const remaining = deadlineAt - Date.now();
  const directors =
    remaining > 1200
      ? await resolveDirectors(
          directorNames,
          AbortSignal.any([signal, AbortSignal.timeout(Math.max(300, remaining - 700))]),
        )
      : [];

  return Response.json({
    suggestion: {
      summary:
        typeof ai?.summary === 'string' && ai.summary.trim()
          ? ai.summary.trim().slice(0, 240)
          : fallback.summary,
      industries,
      genres,
      directors,
    },
    source,
  });
});
