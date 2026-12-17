import { describe, expect, it } from 'vitest';
import { installReferrer, parseInstallReferrer, parseSharedLink, playStoreLink, sharedLink, sharedRoute, sharedTarget } from './shared-links';
describe('shared destinations', () => {
  it.each(['movie', 'tv', 'review'] as const)('round-trips %s links through Play referrer', (kind) => {
    const target = { kind, id: 550 };
    expect(parseSharedLink(sharedLink(kind, 550))).toEqual(target);
    expect(parseInstallReferrer(installReferrer(target))).toEqual(target);
    expect(parseInstallReferrer(new URL(playStoreLink(target)).searchParams.get('referrer')!)).toEqual(target);
    expect(sharedRoute(target)).toBe('/' + kind + '/550');
  });
  it.each([
    'https://evil.example/s/movie/550', 'https://cineyar.altctrlai.com.evil.example/s/movie/550',
    'https://cineyar.altctrlai.com/s/movie/0', 'https://cineyar.altctrlai.com/s/movie/2147483648',
    'https://cineyar.altctrlai.com/s/review/9999999999999999', 'https://cineyar.altctrlai.com/s/settings/1',
    'https://cineyar.altctrlai.com/s/movie/1?redirect=https://evil.example',
    'http://cineyar.altctrlai.com/s/movie/550', 'https://user@cineyar.altctrlai.com/s/movie/550',
  ])('rejects %s', (value) => expect(parseSharedLink(value)).toBeNull());
  it('rejects ambiguous attribution and array parameters', () => {
    expect(parseInstallReferrer('cineyra_link=a&cineyra_link=b')).toBeNull();
    expect(sharedTarget('movie', ['550'])).toBeNull();
  });
});
