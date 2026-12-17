// Stable public origin: independent of dev/preview API URLs.
export const SHARE_ORIGIN = 'https://cineyar.altctrlai.com';
export const SHARE_HOST = 'cineyar.altctrlai.com';
export const ANDROID_PACKAGE = 'com.juhenza.cineyra';

export type ShareTarget = { kind: 'movie' | 'tv' | 'review'; id: number };

export function readShareTarget(kind: unknown, id: unknown): ShareTarget | null {
  if (kind !== 'movie' && kind !== 'tv' && kind !== 'review') return null;
  if (typeof id !== 'string' || !/^[1-9]\d{0,9}$/.test(id)) return null;
  const number = Number(id);
  return number <= 2147483647 ? { kind, id: number } : null;
}

export function sharePath(target: ShareTarget): `/share/${ShareTarget['kind']}/${number}` {
  return `/share/${target.kind}/${target.id}`;
}

export function targetPath(target: ShareTarget): `/${ShareTarget['kind']}/${number}` {
  return `/${target.kind}/${target.id}`;
}

export function sharedUrl(target: ShareTarget): string {
  return SHARE_ORIGIN + sharePath(target);
}

export function appSchemeUrl(target: ShareTarget): string {
  return 'cineyra://' + sharePath(target).slice(1);
}

// Only accept exact canonical HTTPS URLs; never navigate arbitrary URLs from a referrer.
export function parseSharedUrl(value: string): ShareTarget | null {
  const match = /^https:\/\/cineyar\.altctrlai\.com\/share\/(movie|tv|review)\/([1-9]\d{0,9})\/?$/.exec(value.trim());
  return match ? readShareTarget(match[1], match[2]) : null;
}

export function playStoreUrl(target: ShareTarget): string {
  const referrer = 'cineyra_share=' + encodeURIComponent(sharedUrl(target));
  return 'https://play.google.com/store/apps/details?id=' + ANDROID_PACKAGE + '&referrer=' + encodeURIComponent(referrer);
}

export function parseInstallReferrer(value: string): ShareTarget | null {
  if (value.length > 2048) return null;
  try {
    const params = new URLSearchParams(value);
    const links = params.getAll('cineyra_share');
    return links.length === 1 ? parseSharedUrl(links[0]) : null;
  } catch {
    return null;
  }
}

export function appStoreUrl(appId: string | undefined): string | null {
  return appId && /^\d+$/.test(appId) ? 'https://apps.apple.com/app/id' + appId : null;
}
