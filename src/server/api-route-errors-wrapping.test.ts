import { afterEach, expect, it, vi } from 'vitest';

import { PATCH as patchReport } from '@/app/api/reports+api';
import { DELETE as deleteReminder, GET as getReminders } from '@/app/api/reminders+api';
import { GET as getProgress, POST as postProgress } from '@/app/api/tv/progress+api';

const auth = vi.hoisted(() => ({
  getUserId: vi.fn(async () => '00000000-0000-4000-8000-000000000001'),
  unauthorized: vi.fn(() => Response.json({ error: 'Unauthorized' }, { status: 401 })),
}));
const rateLimit = vi.hoisted(() => ({
  enforceRateLimit: vi.fn(async () => null),
}));
const db = vi.hoisted(() => ({
  getSql: vi.fn(),
  lockWrite: vi.fn(),
}));
const reminders = vi.hoisted(() => ({
  deleteReleaseReminder: vi.fn(),
  getReleaseReminders: vi.fn(),
  REMINDER_LEADS: [0, 1, 3, 7, 14],
  saveReleaseReminder: vi.fn(),
}));
const community = vi.hoisted(() => ({
  clearNotifications: vi.fn(),
  getNotifications: vi.fn(),
  getUnreadNotificationCount: vi.fn(),
  markNotificationsRead: vi.fn(),
}));
const tvProgress = vi.hoisted(() => ({
  deleteTvEntry: vi.fn(),
  getTvProgressPage: vi.fn(),
  removeTvEpisodes: vi.fn(),
  saveTvProgress: vi.fn(),
}));
const tmdb = vi.hoisted(() => ({
  getSeason: vi.fn(),
  getShow: vi.fn(),
}));

vi.mock('@/server/auth', () => auth);
vi.mock('@/server/rate-limit', () => rateLimit);
vi.mock('@/server/db', () => db);
vi.mock('@/server/release-reminders', () => reminders);
vi.mock('@/server/community', () => community);
vi.mock('@/server/tv-progress', () => tvProgress);
vi.mock('@/server/tmdb', () => tmdb);

function dbOutage() {
  return Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
}

function request(path: string, init?: RequestInit) {
  return new Request(`https://example.test${path}`, {
    ...init,
    headers: { 'x-request-id': 'req-wrap', ...(init?.headers ?? {}) },
  });
}

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
  delete process.env.ADMIN_USER_IDS;
});

it('returns structured 503s when report moderation persistence fails', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  process.env.ADMIN_USER_IDS = '00000000-0000-4000-8000-000000000001';
  // A tagged query thenable is awaited by the route; rejection exercises its catch.
  db.getSql.mockReturnValue(() => Promise.reject(dbOutage()));

  const response = await patchReport(request('/api/reports', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ reportId: 1, action: 'dismiss' }),
  }));
  expect(response.status).toBe(503);
  expect(response.headers.get('retry-after')).toBe('5');
  expect(await response.json()).toMatchObject({
    code: 'service_unavailable',
    requestId: 'req-wrap',
  });
});

it('returns structured 503s for reminder reads and deletes when the database is unavailable', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  reminders.getReleaseReminders.mockRejectedValueOnce(dbOutage());
  reminders.deleteReleaseReminder.mockRejectedValueOnce(dbOutage());

  const read = await getReminders(request('/api/reminders'));
  expect(read.status).toBe(503);
  expect(await read.json()).toMatchObject({
    code: 'service_unavailable',
    requestId: 'req-wrap',
  });

  const removed = await deleteReminder(request('/api/reminders?movieId=1&mediaType=movie', {
    method: 'DELETE',
  }));
  expect(removed.status).toBe(503);
  expect(await removed.json()).toMatchObject({
    code: 'service_unavailable',
    requestId: 'req-wrap',
  });
});

it('returns structured 503s for TV progress reads and writes when persistence fails', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  tvProgress.getTvProgressPage.mockRejectedValueOnce(dbOutage());
  tvProgress.deleteTvEntry.mockRejectedValueOnce(dbOutage());

  const read = await getProgress(request('/api/tv/progress'));
  expect(read.status).toBe(503);
  expect(await read.json()).toMatchObject({
    code: 'service_unavailable',
    requestId: 'req-wrap',
  });

  const write = await postProgress(request('/api/tv/progress', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: 101, watched: false }),
  }));
  expect(write.status).toBe(503);
  expect(await write.json()).toMatchObject({
    code: 'service_unavailable',
    requestId: 'req-wrap',
  });
});
