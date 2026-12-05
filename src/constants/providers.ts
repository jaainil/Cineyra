export type OttProvider = {
  id: number;
  name: string;
  shortName: string;
  logoPath: string | null;
  color: string;
};

/**
 * Curated India streaming services (TMDB provider ids, region IN).
 * Used by the home "By service" filter and the film detail "Where to watch".
 */
export const OTT_PROVIDERS: OttProvider[] = [
  {
    id: 8,
    name: 'Netflix',
    shortName: 'Netflix',
    logoPath: '/rK1KljqmbvO9HQa1PBFLILWah72.png',
    color: '#E50914',
  },
  {
    id: 119,
    name: 'Amazon Prime Video',
    shortName: 'Prime',
    logoPath: '/gMZdpavHmxFNnLpMHwVxfqeux2g.png',
    color: '#00A8E1',
  },
  {
    id: 2336,
    name: 'JioHotstar',
    shortName: 'JioHotstar',
    logoPath: '/ledoS6EgdjTNq8F1e6wubUQer18.png',
    color: '#1F80E0',
  },
  {
    id: 283,
    name: 'Crunchyroll',
    shortName: 'Crunchyroll',
    logoPath: '/uFL3c4Cq8M6WoLymlC5Y8bmGytV.png',
    color: '#F47521',
  },
  {
    id: 237,
    name: 'Sony LIV',
    shortName: 'Sony LIV',
    logoPath: '/coM4QWbmIOa0xJ5cGR9BRmoV25B.png',
    color: '#7B2CBF',
  },
  {
    id: 350,
    name: 'Apple TV',
    shortName: 'Apple TV',
    logoPath: '/v9SnyvYt0U3KGgBH3Sbh3z4yODe.png',
    color: '#A6A6A6',
  },
  {
    id: 232,
    name: 'ZEE5',
    shortName: 'ZEE5',
    logoPath: '/uQvhdtB8skccsGHmvKi3y5bqBsX.png',
    color: '#8230C6',
  },
  {
    id: 532,
    name: 'aha',
    shortName: 'aha',
    logoPath: '/i8cMQ9Hw8oDcOO4rV6GYlO7VBDH.png',
    color: '#FF4D6D',
  },
];

export const OTT_PROVIDER_IDS = new Set(OTT_PROVIDERS.map((provider) => provider.id));

export function getOttProvider(id: number) {
  return OTT_PROVIDERS.find((provider) => provider.id === id) ?? null;
}
