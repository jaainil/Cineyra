/** Public identifiers only. Never put account tokens or review contents in links. */
export const SHARE_ORIGIN = 'https://cineyar.altctrlai.com';
export const ANDROID_PACKAGE = 'com.juhenza.cineyra';
export type SharedKind = 'movie' | 'tv' | 'review';
export type SharedTarget = { kind: SharedKind; id: number };

export function sharedTarget(kind: unknown, id: unknown): SharedTarget | null {
  if (kind !== 'movie' && kind !== 'tv' && kind !== 'review') return null;
  if (typeof id !== 'string' && typeof id !== 'number') return null;
  if (!/^[1-9]\d{0,15}$/.test(String(id))) return null;
  const numeric = Number(id);
  if (!Number.isSafeInteger(numeric) || (kind !== 'review' && numeric > 2147483647)) return null;
  return { kind, id: numeric };
}
export function sharedLink(kind: SharedKind, id: number): string {
  if (!sharedTarget(kind, id)) throw new Error('Invalid shared destination');
  return SHARE_ORIGIN + '/s/' + kind + '/' + id;
}
export function sharedRoute(target: SharedTarget): `/movie/${number}` | `/tv/${number}` | `/review/${number}` {
  return `/${target.kind}/${target.id}`;
}
export function parseSharedLink(input: string): SharedTarget | null {
  try {
    const url = new URL(input.trim());
    if (url.origin !== SHARE_ORIGIN || url.username || url.password || url.search || url.hash) return null;
    const match = /^\/s\/(movie|tv|review)\/([1-9]\d{0,15})\/?$/.exec(url.pathname);
    return match ? sharedTarget(match[1], match[2]) : null;
  } catch { return null; }
}
export function installReferrer(target: SharedTarget): string {
  return new URLSearchParams({ cineyra_link: sharedLink(target.kind, target.id) }).toString();
}
export function parseInstallReferrer(value: string): SharedTarget | null {
  if (value.length > 2048) return null;
  const params = new URLSearchParams(value);
  const links = params.getAll('cineyra_link');
  return links.length === 1 ? parseSharedLink(links[0]) : null;
}
export function playStoreLink(target: SharedTarget): string {
  return 'https://play.google.com/store/apps/details?id=' + ANDROID_PACKAGE
    + '&referrer=' + encodeURIComponent(installReferrer(target));
}
