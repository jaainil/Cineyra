/** Shared request validation for values written to the database. */

/**
 * Strict media-type parsing: omitted values default to 'movie' (back-compat
 * for clients that never send it), but any other unrecognized value is null
 * so routes can 400 instead of silently filing a TV entry under 'movie'.
 */
export function readMediaType(value: unknown): 'movie' | 'tv' | null {
  if (value === undefined || value === null || value === '' || value === 'movie') return 'movie';
  if (value === 'tv') return 'tv';
  return null;
}

export function readTitle(value: unknown, max = 300): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, max);
}

/** TMDB image paths are relative, e.g. "/abc123.jpg". */
export function readPosterPath(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 200) return null;
  if (trimmed.includes('..')) return null;
  if (!/^\/[A-Za-z0-9._~\-/]+$/.test(trimmed)) return null;
  return trimmed;
}

export function readReleaseDate(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const parsed = new Date(`${trimmed}T00:00:00Z`);
  if (!Number.isFinite(parsed.getTime())) return null;
  if (parsed.toISOString().slice(0, 10) !== trimmed) return null;
  return trimmed;
}

/** Avatars must be remote HTTPS images; never store javascript: or data: URLs. */
export function readAvatarUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 500) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'https:') return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function readPositiveInt(value: unknown, max = 2_147_483_647): number | null {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > max) return null;
  return parsed;
}

/**
 * Strict integer query-param parsing: `2.5`/`abc` yield null instead of being
 * forwarded to SQL LIMIT (Postgres 500) or TMDB (with_genres=NaN). Callers
 * decide whether null means "use the default" or "400".
 */
export function parseBoundedInt(
  value: string | number | null | undefined,
  min: number,
  max: number,
): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || !Number.isFinite(parsed)) return null;
  return Math.min(max, Math.max(min, parsed));
}
