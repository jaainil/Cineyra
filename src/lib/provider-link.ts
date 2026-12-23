import type { WatchProvider } from '@/types/movie';

/**
 * Used when the title's own page on a service isn't known (`provider.url`):
 * open the service's search for it. First match wins: "Crunchyroll Amazon Channel"
 * is watched on Prime Video, and so are the "Apple TV" channels sold there.
 */
const SERVICE_SEARCH: [name: RegExp, url: string][] = [
  [/amazon|prime video/i, 'https://www.primevideo.com/search?phrase='],
  [/netflix/i, 'https://www.netflix.com/search?q='],
  [/hotstar/i, 'https://www.hotstar.com/in/explore?search_query='],
  [/crunchyroll/i, 'https://www.crunchyroll.com/search?q='],
  [/apple tv/i, 'https://tv.apple.com/search?term='],
  [/zee5/i, 'https://www.zee5.com/search?q='],
  [/google play/i, 'https://play.google.com/store/search?c=movies&q='],
  [/youtube/i, 'https://www.youtube.com/results?search_query='],
  [/mubi/i, 'https://mubi.com/en/search/films?query='],
];

/** Where tapping a streaming service goes. Unlisted services use a web search. */
export function providerLink(provider: Pick<WatchProvider, 'name' | 'url'>, title: string) {
  if (provider.url) return provider.url;
  const service = SERVICE_SEARCH.find(([name]) => name.test(provider.name));
  return service
    ? service[1] + encodeURIComponent(title)
    : `https://www.google.com/search?q=${encodeURIComponent(`watch ${title} on ${provider.name}`)}`;
}
