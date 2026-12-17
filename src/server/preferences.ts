import { DEFAULT_COUNTRY_CODE, normalizeCountryCode } from '@/constants/countries';
import { GENRE_BY_ID } from '@/constants/genres';
import { INDUSTRY_BY_KEY, languagesForIndustries } from '@/constants/industries';
import { VIBES, type Vibe } from '@/lib/vibes';
import { getSql } from '@/server/db';
import { invalidateProfile } from '@/server/profile-cache';
import { readPosterPath } from '@/server/validation';
import type { Genre, TasteDirector, TasteProfile } from '@/types/movie';

type Row = Record<string, any>;

function parseJsonArray<T>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[];
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

export function mapPreferences(row: Row): TasteProfile {
  const moods = Array.isArray(row.moods) ? row.moods : parseJsonArray<string>(row.moods);
  const discoveryLevel = Number(row.discovery_level);
  return {
    industries: Array.isArray(row.industries) ? (row.industries as string[]) : [],
    languages: Array.isArray(row.languages)
      ? (row.languages as string[]).filter((code) => /^[a-z]{2}$/.test(code))
      : [],
    genres: parseJsonArray<Genre>(row.genres).filter((genre) =>
      GENRE_BY_ID.has(Number(genre.id))
    ),
    directors: parseJsonArray<TasteDirector>(row.directors).filter(
      (director) => Number.isSafeInteger(Number(director.id)) && !!director.name
    ),
    moods: VIBES.filter((vibe) => moods.includes(vibe)).slice(0, 6),
    country: normalizeCountryCode(row.country) ?? DEFAULT_COUNTRY_CODE,
    onboardingCompleted: !!row.onboarding_completed,
    discoveryLevel: Number.isFinite(discoveryLevel)
      ? Math.max(0, Math.min(100, Math.round(discoveryLevel)))
      : 25,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : null,
  };
}

export async function getPreferences(userId: string): Promise<TasteProfile | null> {
  const sql = getSql();
  const rows = await sql`
    select industries, languages, genres, directors, moods, country,
           onboarding_completed, discovery_level, updated_at
    from public.user_preferences
    where user_id = ${userId}::uuid
    limit 1
  `;
  const row = rows[0] as Row | undefined;
  return row ? mapPreferences(row) : null;
}

export type SavePreferencesInput = {
  industries?: string[];
  languages?: string[];
  genres?: Genre[];
  directors?: TasteDirector[];
  moods?: Vibe[];
  country?: string;
  onboardingCompleted?: boolean;
  discoveryLevel?: number;
  starterMovieIds?: number[];
};

export async function savePreferences(
  userId: string,
  input: SavePreferencesInput
): Promise<{ preferences: TasteProfile; starterFilmsSaved: boolean }> {
  const industries = [
    ...new Set((input.industries ?? []).filter((key) => INDUSTRY_BY_KEY.has(key))),
  ];
  const explicitLanguages = input.languages === undefined
    ? undefined
    : [...new Set(input.languages.filter((code) => /^[a-z]{2}$/.test(code)))].slice(0, 20);
  const languages = explicitLanguages ?? languagesForIndustries(industries);
  const moods = [...new Set(input.moods ?? [])].filter((mood) => VIBES.includes(mood)).slice(0, 6);
  const discoveryLevel = input.discoveryLevel === undefined
    ? 25
    : Math.max(0, Math.min(100, Math.round(input.discoveryLevel)));
  const genres = (input.genres ?? [])
    .filter((genre) => GENRE_BY_ID.has(Number(genre.id)))
    .map((genre) => ({
      id: Number(genre.id),
      name: GENRE_BY_ID.get(Number(genre.id))?.name ?? genre.name,
    }))
    .filter((genre, index, all) => all.findIndex((item) => item.id === genre.id) === index)
    .slice(0, 50);
  const directors = (input.directors ?? [])
    .filter((director) => Number.isSafeInteger(Number(director.id)) && !!director.name)
    .map((director) => ({
      id: Number(director.id),
      name: String(director.name).slice(0, 120),
      // Only TMDB-style relative image paths are stored (same rule as posters).
      profilePath: readPosterPath(director.profilePath),
    }))
    .filter((director, index, all) => all.findIndex((item) => item.id === director.id) === index)
    .slice(0, 50);
  const country =
    input.country !== undefined
      ? normalizeCountryCode(input.country) ?? DEFAULT_COUNTRY_CODE
      : DEFAULT_COUNTRY_CODE;

  const sql = getSql();
  const rows = await sql`
    with starter_films as (
      insert into public.user_events (user_id, event_type, surface, metadata)
      select ${userId}::uuid, 'starter_films', 'onboarding', ${JSON.stringify(input.starterMovieIds ?? [])}::jsonb
      where ${!!input.starterMovieIds?.length}
        and coalesce((
          select metadata from public.user_events
          where user_id = ${userId}::uuid and event_type = 'starter_films'
          order by created_at desc, id desc limit 1
        ), '[]'::jsonb) <> ${JSON.stringify(input.starterMovieIds ?? [])}::jsonb
      returning 1
    ), saved as (
    insert into public.user_preferences (
      user_id, industries, languages, genres, directors, moods, country,
      onboarding_completed, discovery_level, updated_at
    )
    values (
      ${userId}::uuid, ${industries}, ${languages}, ${JSON.stringify(genres)}::jsonb,
      ${JSON.stringify(directors)}::jsonb, ${moods}, ${country},
      ${input.onboardingCompleted ?? false}, ${discoveryLevel}, now()
    )
    on conflict (user_id) do update set
      industries = case when ${input.industries !== undefined} then excluded.industries else user_preferences.industries end,
      languages = case
        when ${input.languages !== undefined} then excluded.languages
        when ${input.industries !== undefined} then excluded.languages
        else user_preferences.languages end,
      genres = case when ${input.genres !== undefined} then excluded.genres else user_preferences.genres end,
      directors = case when ${input.directors !== undefined} then excluded.directors else user_preferences.directors end,
      moods = case when ${input.moods !== undefined} then excluded.moods else user_preferences.moods end,
      country = case when ${input.country !== undefined} then excluded.country else user_preferences.country end,
      onboarding_completed = coalesce(${input.onboardingCompleted ?? null}::boolean, user_preferences.onboarding_completed),
      discovery_level = coalesce(${input.discoveryLevel ?? null}::int, user_preferences.discovery_level),
      updated_at = now()
    returning industries, languages, genres, directors, moods, country,
              onboarding_completed, discovery_level, updated_at
    )
    select saved.*, (select count(*) from starter_films) > 0 as starter_films_saved
    from saved
  `;

  await invalidateProfile(userId);
  return {
    preferences: mapPreferences(rows[0] as Row),
    starterFilmsSaved: !!rows[0].starter_films_saved,
  };
}
