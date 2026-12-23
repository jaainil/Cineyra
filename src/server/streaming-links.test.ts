import { afterEach, expect, it, vi } from 'vitest';

import { withDirectLinks } from '@/server/streaming-links';

afterEach(() => vi.unstubAllGlobals());

const provider = (name: string, id = 1) => ({ id, name, logoPath: null });
const claim = (value: string, rank = 'normal') => ({ rank, mainsnak: { datavalue: { value } } });
function stubWikidata(entity: string, claims: object) {
  const fetch = vi.fn(async (_url: string) => Response.json({ entities: { [entity]: { claims } } }));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

it('uses the homepage only for the service it belongs to, without a lookup', async () => {
  const fetch = stubWikidata('Q1', {});
  const result = await withDirectLinks({
    homepage: 'https://www.primevideo.com/detail/0RV81WUUHUNK1H2SSUO4FFF6T5',
    wikidataId: 'Q1',
    providers: [provider('Amazon Prime Video'), provider('JioHotstar', 2)],
  }, 'tv');
  expect(result.providers[0].url).toBe('https://www.primevideo.com/detail/0RV81WUUHUNK1H2SSUO4FFF6T5');
  expect(result.providers[1].url).toBeUndefined();
  expect(result).not.toHaveProperty('homepage');
  expect(fetch).not.toHaveBeenCalled();
});

it('builds links from Wikidata ids once and keeps Amazon channels out', async () => {
  const fetch = stubWikidata('Q2', { P1874: [claim('80166185')], P9586: [claim('umc.cmc.abc')] });
  const detail = {
    homepage: 'https://film.example/',
    wikidataId: 'Q2',
    providers: [provider('Netflix'), provider('Apple TV Store', 2), provider('Apple TV Amazon Channel', 3)],
  };
  const result = await withDirectLinks(detail, 'movie');
  await withDirectLinks(detail, 'movie');
  expect(result.providers.map((item) => item.url)).toEqual([
    'https://www.netflix.com/title/80166185', 'https://tv.apple.com/movie/umc.cmc.abc', undefined,
  ]);
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('gives no link for ambiguous or malformed ids', async () => {
  stubWikidata('Q3', { P1874: [claim('1'), claim('2')], P7299: [claim('../account')] });
  const result = await withDirectLinks(
    { wikidataId: 'Q3', providers: [provider('Netflix'), provider('MUBI', 2)] }, 'movie');
  expect(result.providers.every((item) => !item.url)).toBe(true);
});

it('still returns the providers when Wikidata fails', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline'); }));
  const providers = [provider('Netflix')];
  expect((await withDirectLinks({ wikidataId: 'Q4', providers }, 'tv')).providers).toEqual(providers);
});
