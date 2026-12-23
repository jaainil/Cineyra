import { expect, test } from 'vitest';

import { providerLink } from '@/lib/provider-link';

test('opens the title’s own page when it is known', () => {
  expect(providerLink({ name: 'Netflix', url: 'https://www.netflix.com/title/80166185' }, 'Dangal'))
    .toBe('https://www.netflix.com/title/80166185');
});

test('opens the title in the service’s own search', () => {
  expect(providerLink({ name: 'Netflix Standard with Ads' }, 'Tom & Jerry?'))
    .toBe('https://www.netflix.com/search?q=Tom%20%26%20Jerry%3F');
  expect(providerLink({ name: 'JioHotstar' }, 'RRR'))
    .toBe('https://www.hotstar.com/in/explore?search_query=RRR');
});

test('sends channels sold through Amazon to Prime Video', () => {
  expect(providerLink({ name: 'Crunchyroll Amazon Channel' }, 'Naruto'))
    .toBe('https://www.primevideo.com/search?phrase=Naruto');
});

test('falls back to a web search for other services', () => {
  expect(providerLink({ name: 'Sony LIV' }, 'Scam 1992'))
    .toBe('https://www.google.com/search?q=watch%20Scam%201992%20on%20Sony%20LIV');
});
