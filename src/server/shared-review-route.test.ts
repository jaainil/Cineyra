import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/reviews/[id]+api';
const auth = vi.hoisted(() => ({ getUserId: vi.fn<() => Promise<string | null>>(async () => null), unauthorized: vi.fn() }));
const community = vi.hoisted(() => ({ getReviewById: vi.fn(), deleteReview: vi.fn() }));
vi.mock('@/server/auth', () => auth);
vi.mock('@/server/community', () => community);
vi.mock('@/server/recommendations', () => ({ invalidateRecommendations: vi.fn() }));
vi.mock('@/server/rate-limit', () => ({ enforceRateLimit: vi.fn(async () => null) }));
afterEach(() => { vi.clearAllMocks(); });
describe('shared review access', () => {
  it('passes the viewer to the visibility-filtered lookup', async () => {
    auth.getUserId.mockResolvedValueOnce('viewer');
    community.getReviewById.mockResolvedValueOnce({ id: 123 });
    const response = await GET(new Request('https://example.test/api/reviews/123'), { id: '123' });
    expect(response.status).toBe(200);
    expect(community.getReviewById).toHaveBeenCalledWith(123, 'viewer');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(await response.json()).toEqual({ review: { id: 123 } });
  });
  it('does not reveal whether an unavailable review is private, blocked or missing', async () => {
    community.getReviewById.mockResolvedValueOnce(null);
    const response = await GET(new Request('https://example.test/api/reviews/123'), { id: '123' });
    expect(response.status).toBe(404);
    expect(community.getReviewById).toHaveBeenCalledWith(123, null);
  });
  it('rejects invalid IDs without a lookup', async () => {
    const response = await GET(new Request('https://example.test/api/reviews/0'), { id: '0' });
    expect(response.status).toBe(400);
    expect(community.getReviewById).not.toHaveBeenCalled();
  });
});
