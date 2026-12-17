import { describe, expect, it } from 'vitest';
import { appStoreUrl, parseInstallReferrer, parseSharedUrl, playStoreUrl, readShareTarget, sharedUrl, targetPath } from './shared-links';

describe('Cineyra share links', () => {
  it.each(['movie', 'tv', 'review'] as const)('round-trips %s through the Play Store referrer', (kind) => {
    const target = { kind, id: 123 };
    expect(parseSharedUrl(sharedUrl(target))).toEqual(target);
    expect(targetPath(target)).toBe('/' + kind + '/123');
    const referrer = new URL(playStoreUrl(target)).searchParams.get('referrer');
    expect(parseInstallReferrer(referrer!)).toEqual(target);
  });
  it('rejects malformed, ambiguous, or external destinations', () => {
    for (const url of [
      'https://evil.example/share/movie/1',
      'https://cineyar.altctrlai.com.evil.example/share/movie/1',
      'https://cineyar.altctrlai.com/share/movie/0',
      'https://cineyar.altctrlai.com/share/movie/1e2',
      'https://cineyar.altctrlai.com/share/movie/2147483648',
      'https://cineyar.altctrlai.com/share/user/1',
      'https://cineyar.altctrlai.com/share/review/1?redirect=https://evil.example',
      'cineyra://share/movie/1',
    ]) expect(parseSharedUrl(url)).toBeNull();
    expect(readShareTarget('movie', ['1'])).toBeNull();
    expect(parseInstallReferrer('utm_source=organic')).toBeNull();
    expect(parseInstallReferrer('cineyra_share=a&cineyra_share=b')).toBeNull();
    expect(appStoreUrl(undefined)).toBeNull();
    expect(appStoreUrl('123456789')).toBe('https://apps.apple.com/app/id123456789');
  });
});
