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
  // One leading slash, single-segment-per-directory paths only: rejects
  // "//host/…" protocol-relative forms, backslashes and dot segments that a
  // downstream URL join could reinterpret.
  if (!/^\/[A-Za-z0-9._~\-]+(?:\/[A-Za-z0-9._~\-]+)*$/.test(trimmed)) return null;
  if (trimmed.split('/').some((segment) => segment === '.' || segment === '..')) return null;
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

/**
 * True while a title has not come out anywhere yet. Uses the same UTC+14
 * allowance as watch dates, so a viewer already on release day is not blocked.
 */
export function isUnreleased(releaseDate: string | null | undefined, now = new Date()): boolean {
  if (!releaseDate) return false;
  return releaseDate.slice(0, 10) > new Date(now.getTime() + 14 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** Shared by every route that can record a title as watched. */
export function unreleasedResponse() {
  return Response.json(
    { error: 'This title isn’t out yet. You can log it once it’s released.', code: 'unreleased' },
    { status: 400, headers: { 'Cache-Control': 'no-store' } },
  );
}

/**
 * Validates a date-only watch date (YYYY-MM-DD) and returns the timestamp to
 * persist. A viewer's local "today" can be up to UTC+14, so dates up to 14
 * hours ahead of UTC are accepted, but the stored timestamp is clamped so it
 * never lies in the future.
 */
export function readWatchDate(value: unknown, now = new Date()): { date: string; watchedAt: string } | null {
  if (typeof value !== 'string') return null;
  const date = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < '1900-01-01') return null;
  const parsed = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(parsed) || new Date(parsed).toISOString().slice(0, 10) !== date) return null;
  const latestWatchDate = new Date(now.getTime() + 14 * 60 * 60 * 1000).toISOString().slice(0, 10);
  if (date > latestWatchDate) return null;
  const noon = Date.parse(`${date}T12:00:00Z`);
  return {
    date,
    watchedAt: new Date(Math.min(noon, now.getTime())).toISOString(),
  };
}

/**
 * Avatars must be remote HTTPS images; never store javascript: or data: URLs.
 * Embedded credentials and IP-literal/localhost hosts are also rejected: the
 * URL is loaded by every viewer's client, so it must not be able to point at
 * a LAN service or smuggle credentials that change the effective host.
 */
export function readAvatarUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 500) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'https:') return null;
    if (url.username || url.password) return null;
    const host = url.hostname.toLowerCase().replace(/\.$/, '');
    if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return null;
    // IP-literal hosts (v4, or v6 in brackets): avatar CDNs are DNS names.
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith('[') || host.includes(':')) return null;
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

/**
 * Strict bounded integer parsing: values outside [min, max] are rejected
 * instead of being clamped, so invalid pages/limits surface as 400s rather
 * than silently loading a different page than the client requested.
 */
export function readBoundedInt(
  value: string | number | null | undefined,
  min: number,
  max: number,
): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) return null;
  return parsed;
}
