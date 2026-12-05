export function releaseYear(date: string | null | undefined) {
  if (!date) return '—';
  const year = date.slice(0, 4);
  return year.length === 4 ? year : '—';
}

export function formatRuntime(minutes: number) {
  if (!minutes) return null;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return `${rest}m`;
  return rest ? `${hours}h ${rest}m` : `${hours}h`;
}

/** Total watch time, including a friendly zero state. */
export function formatWatchTime(minutes: number) {
  return formatRuntime(Math.max(0, Math.round(minutes))) ?? '0m';
}

export function timeAgo(iso: string) {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return '';
  const seconds = Math.max(0, Math.floor((Date.now() - then) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  const weeks = Math.floor(days / 7);
  if (weeks < 5) return `${weeks}w ago`;
  return new Date(then).toLocaleDateString('en-IN', { month: 'short', day: 'numeric' });
}

export function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

export function compactNumber(value: number) {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K`;
  return String(value);
}

export function formatScore(score: number) {
  return score > 0 ? score.toFixed(1) : '—';
}

/** Dates shown in Indian English regardless of the device locale. */
export function formatDate(value: string | null | undefined) {
  if (!value) return '—';
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** TMDB budget/revenue are USD; show them compactly (e.g. $1.2B). */
export function formatUsd(value: number | null | undefined) {
  if (!value || value <= 0) return '—';
  return `$${compactNumber(value).replace(/\.0([KMB])$/, '$1')}`;
}

export function countryName(code: string | null | undefined) {
  if (!code) return '';
  try {
    const display = new Intl.DisplayNames(['en-IN'], { type: 'region' });
    return display.of(code.toUpperCase()) ?? code.toUpperCase();
  } catch {
    return code.toUpperCase();
  }
}
