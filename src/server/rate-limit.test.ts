import { describe, expect, it } from 'vitest';

import { clientIp } from '@/server/rate-limit';

function requestWith(headers: Record<string, string>) {
  return new Request('https://example.test/api', { headers });
}

describe('clientIp', () => {
  it('trusts the platform-set x-real-ip over client-supplied forwarding headers', () => {
    expect(
      clientIp(
        requestWith({
          'x-real-ip': '203.0.113.7',
          'x-forwarded-for': '198.51.100.9, 203.0.113.7',
          'cf-connecting-ip': '192.0.2.1',
        })
      )
    ).toBe('203.0.113.7');
  });

  it('ignores a spoofed cf-connecting-ip when no trusted header is present', () => {
    expect(clientIp(requestWith({ 'cf-connecting-ip': '192.0.2.1' }))).toBe('unknown');
  });

  it('falls back to the last X-Forwarded-For hop, never the client-claimed first entry', () => {
    expect(
      clientIp(requestWith({ 'x-forwarded-for': '198.51.100.9, 203.0.113.7' }))
    ).toBe('203.0.113.7');
    expect(
      clientIp(requestWith({ 'x-forwarded-for': '198.51.100.9' }))
    ).toBe('198.51.100.9');
  });

  it('returns unknown when no forwarding information exists', () => {
    expect(clientIp(requestWith({}))).toBe('unknown');
  });
});
