import type { Verdict } from '@/lib/verdict';
import type { Vibe } from '@/lib/vibes';

export type Genre = {
  id: number;
  name: string;
};

export type MediaKind = 'movie' | 'tv';

/** A film or series result from the unified catalog search. */
export type SearchItem = {
  id: number;
  mediaType: MediaKind;
  title: string;
  overview: string;
  posterPath: string | null;
  releaseDate: string | null;
  voteAverage: number;
  voteCount: number;
  genreIds: number[];
  originalLanguage: string;
  popularity: number;
};

export type CatalogSearch = {
  page: number;
  totalPages: number;
  totalResults: number;
  results: SearchItem[];
  source: 'tmdb' | 'offline';
  fuzzy: boolean;
};

export type MovieSummary = {
  id: number;
  // Widened from the 'movie' literal so library entries can round-trip
  // through entryToMovie without losing that they are series.
  mediaType: MediaKind;
  title: string;
  originalTitle?: string;
  overview: string;
  posterPath: string | null;
  backdropPath: string | null;
  releaseDate: string | null;
  voteAverage: number;
  voteCount: number;
  genreIds: number[];
  originalLanguage: string;
  originCountry?: string[];
  popularity: number;
};

export type CastMember = {
  id: number;
  name: string;
  character: string;
  profilePath: string | null;
  order: number;
};

export type CrewMember = {
  id: number;
  name: string;
  job: string;
  profilePath: string | null;
};

export type WatchProvider = {
  id: number;
  name: string;
  logoPath: string | null;
  /** The title's own page on this service, when known. */
  url?: string;
};

export type ProductionCompany = {
  id: number;
  name: string;
  logoPath: string | null;
  originCountry: string | null;
};

export type ProductionCountry = {
  code: string;
  name: string;
};

export type CollectionInfo = {
  id: number;
  name: string;
  posterPath: string | null;
  backdropPath: string | null;
};

export type PersonCredit = MovieSummary & {
  character: string | null;
  job: string | null;
  department: string | null;
};

export type PersonDetail = {
  id: number;
  name: string;
  biography: string;
  birthday: string | null;
  deathday: string | null;
  placeOfBirth: string | null;
  profilePath: string | null;
  knownForDepartment: string | null;
  homepage: string | null;
  alsoKnownAs: string[];
  credits: PersonCredit[];
};

export type CompanyDetail = {
  id: number;
  name: string;
  description: string;
  headquarters: string | null;
  homepage: string | null;
  originCountry: string | null;
  logoPath: string | null;
  movies: MovieSummary[];
};

export type MovieDetail = MovieSummary & {
  runtime: number;
  tagline: string | null;
  status: string;
  genres: Genre[];
  budget: number;
  revenue: number;
  productionCountries: ProductionCountry[];
  originCountry: string[];
  collection: CollectionInfo | null;
  cast: CastMember[];
  crew: CrewMember[];
  productionCompanies: ProductionCompany[];
  similar: MovieSummary[];
  providers: WatchProvider[];
  streamingLink: string | null;
  /** Server only: where a provider's direct link comes from. */
  homepage?: string | null;
  wikidataId?: string | null;
  trailerKey: string | null;
  community?: CommunityStats;
};

export type HomeSection = 'trending' | 'popular' | 'topRated' | 'upcoming' | 'nowPlaying' | 'regional' | 'genres';

export type HomeSectionSource =
  | { status: 'live' | 'offline' | 'unavailable' }
  | { status: 'stale'; fetchedAt: string };

export type HomeFeed = {
  trending: MovieSummary[];
  popular: MovieSummary[];
  topRated: MovieSummary[];
  upcoming: MovieSummary[];
  nowPlaying: MovieSummary[];
  /** Recent releases from the viewer's own film industry. */
  regional: MovieSummary[];
  /** ISO country used for the regional releases above. */
  country: string;
  genres: Genre[];
  source: 'tmdb' | 'offline';
  /** Optional for compatibility with older deployed API versions. */
  sections?: Record<HomeSection, HomeSectionSource>;
};

export type SearchResults = {
  page: number;
  totalPages: number;
  totalResults: number;
  results: MovieSummary[];
  source: 'tmdb' | 'offline';
  /** True when typo recovery produced these results. */
  fuzzy?: boolean;
};

export type InterestWindow = 'week' | 'month' | 'quarter' | 'year' | 'all';

export type InterestedMovie = MovieSummary & {
  communityCount: number;
};

export type InterestFeed = {
  window: InterestWindow;
  movies: InterestedMovie[];
  source: 'tmdb' | 'offline';
};

export type LibraryEntry = {
  id: number;
  movieId: number;
  mediaType: MediaKind;
  title: string;
  posterPath: string | null;
  releaseDate: string | null;
  status: 'watchlist' | 'watched';
  /** A whole-show decision, independent of logged TV episodes. */
  tvManuallyWatched?: boolean;
  rating: number | null;
  favorite: boolean;
  watchedAt: string | null;
  runtime: number | null;
  updatedAt: string;
};

export type ReviewAuthor = {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
};

export type Review = {
  id: number;
  movieId: number;
  mediaType: 'movie' | 'tv';
  title: string;
  posterPath: string | null;
  releaseDate: string | null;
  /** Present only on the viewer's own review, from their library watch date. */
  watchedAt?: string | null;
  rating: number;
  body: string;
  genreRatings: Record<string, number>;
  vibes: Vibe[];
  verdict: Verdict | null;
  tagged: ReviewAuthor[];
  createdAt: string;
  updatedAt: string;
  author: ReviewAuthor;
  likeCount: number;
  likedByMe: boolean;
  isMine: boolean;
};

export type CollectionPreview = {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  colors: [string, string];
  icon: string;
  count: number;
  preview: MovieSummary[];
};

export type CollectionDetail = {
  collection: Omit<CollectionPreview, 'preview'>;
  movies: MovieSummary[];
};

/** A favourite as other people see it: no rating, watch date or library status. */
export type PublicFavorite = Pick<
  LibraryEntry,
  'movieId' | 'mediaType' | 'title' | 'posterPath' | 'releaseDate'
>;

/** What anyone may see. Keep private library fields in OwnProfile. */
export type PublicProfile = {
  id: string;
  username: string;
  displayName: string;
  bio: string | null;
  avatarUrl: string | null;
  createdAt: string;
  stats: {
    watched: number;
    reviews: number;
    favorites: number;
    watchMinutes: number;
  };
  reviews: Review[];
  favorites: PublicFavorite[];
  taste: Pick<TasteProfile, 'industries' | 'genres' | 'directors'> | null;
  /** False when the owner hid watch time; clients must hide the card, not show 0m. */
  showWatchTime?: boolean;
};

/** The owner's view of their own profile, including private library details. */
export type OwnProfile = Omit<PublicProfile, 'stats' | 'favorites' | 'taste'> & {
  stats: PublicProfile['stats'] & { watchlist: number };
  favorites: LibraryEntry[];
  taste: TasteProfile | null;
};

export type CommunityStats = {
  ratingCount: number;
  averageRating: number;
  reviewCount: number;
  /** Counts for scores 1 through 10, in order. Absent on older cached payloads. */
  ratingDistribution?: number[];
  vibes: { label: Vibe; count: number }[];
  verdicts: { verdict: Verdict; count: number }[];
};

export type AppNotification = {
  id: number;
  type: 'review_tag' | 'release_reminder' | string;
  movieId: number | null;
  reviewId: number | null;
  mediaType: 'movie' | 'tv';
  title: string | null;
  body: string | null;
  releaseDate?: string | null;
  read: boolean;
  tagStatus?: 'pending' | 'accepted' | 'declined' | null;
  createdAt: string;
  actor: ReviewAuthor | null;
};

export type TasteDirector = {
  id: number;
  name: string;
  profilePath: string | null;
};

export type TasteProfile = {
  industries: string[];
  /** Explicit original-language preferences. */
  languages: string[];
  genres: Genre[];
  directors: TasteDirector[];
  /** Experiences the viewer actively enjoys. */
  moods: string[];
  /** ISO 3166-1 alpha-2 country used for streaming availability and release regions. */
  country: string;
  onboardingCompleted: boolean;
  /** 0 = stay in the comfort zone, 100 = surprise me. */
  discoveryLevel: number;
  updatedAt?: string | null;
};

export type TasteDnaBar = {
  key: string;
  label: string;
  /** 0 = strong dislike, 0.5 = neutral, 1 = strong affinity. */
  affinity: number;
  /** 0 = one weak signal, 1 = many consistent signals. */
  confidence: number;
  count: number;
};

export type TasteDna = {
  genres: TasteDnaBar[];
  emotions: TasteDnaBar[];
  industries: TasteDnaBar[];
  languages: TasteDnaBar[];
  negativeGenres: TasteDnaBar[];
  sampleSize: number;
  confidence: number;
  updatedAt: string | null;
};

export type PersonSearchResult = {
  id: number;
  name: string;
  profilePath: string | null;
  knownForDepartment: string | null;
  knownFor: string[];
};

export type RecommendationMovie = MovieSummary & {
  /** A grounded explanation taken from the actual ranking features. */
  reason?: string;
};

export type RecommendationRail = {
  key: string;
  title: string;
  movies: RecommendationMovie[];
};

export type RecommendationFeed = {
  requestId: string;
  modelVersion: string;
  reserve?: RecommendationMovie[];
  personalized: boolean;
  hero: RecommendationMovie | null;
  heroReason?: string;
  rails: RecommendationRail[];
  taste: TasteProfile | null;
  tasteDna: TasteDna | null;
};

export type RecommendationCompany = 'solo' | 'partner' | 'friends' | 'family';

export type RecommendationContext = {
  moods: string[];
  maxRuntime: number | null;
  company: RecommendationCompany | null;
  /** 0 = comfort zone, 100 = surprise me. */
  exploration: number;
};

export type ContextualRecommendation = {
  requestId: string;
  modelVersion: string;
  context: RecommendationContext;
  items: RecommendationMovie[];
  tasteDna: TasteDna | null;
};

export type UserSettings = {
  profileVisibility: 'public' | 'private';
  allowTagging: boolean;
  showWatchTime: boolean;
  emailNotifications: boolean;
  taggingNotifications: boolean;
  releaseReminders: boolean;
};

export type BlockedUser = {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  blockedAt: string;
};
