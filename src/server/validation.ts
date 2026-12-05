/** Shared request validation for values written to the database. */

export function readMediaType(value: unknown): 'movie' | 'tv' {
  return value === 'tv' ? 'tv' : 'movie';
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
