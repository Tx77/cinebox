export type MediaType = 'movie' | 'tv';
export type UserStatus = 'watching' | 'watchlist' | 'watched' | 'skipped';
export type CopyFormat = 'original_year' | 'zh' | 'imdb_id';
export type AiPreset = 'deepseek' | 'ollama' | 'custom';

export interface UserStateInfo {
  status: UserStatus;
  progressText: string | null;
  personalRating: number | null;
  note: string | null;
  updatedAt: string;
}

export interface RatingsBundle {
  tmdb: number | null;
  imdb: number | null;
  rt: number | null;
  mc: number | null;
  douban: number | null;
}

export interface MediaCard {
  id: number;
  tmdbId: number;
  mediaType: MediaType;
  imdbId: string | null;
  titleZh: string | null;
  titleOriginal: string;
  releaseYear: number | null;
  releaseDate: string | null;
  runtimeMinutes: number | null;
  certification: string | null;
  originCountry: string | null;
  episodeStatus: string | null;
  genres: string[];
  providers: string[];
  taglineZh: string | null;
  taglineOriginal: string | null;
  overviewZh: string | null;
  overviewOriginal: string | null;
  overviewZhRefined: string | null;
  vibeTags: string[];
  ratings: RatingsBundle;
  voteCount: number;
  popularity: number;
  backdropUrl: string | null;
  posterUrl: string | null;
  blurhash: string | null;
  dominantColor: string | null;
  primaryTrailerKey: string | null;
  sourceTag: string | null;
  userState: UserStateInfo | null;
}

export interface CreditPerson {
  id: number;
  tmdbPersonId: number;
  nameZh: string | null;
  nameOriginal: string;
  profileUrl: string | null;
  roleType: 'cast' | 'director' | 'writer' | 'cinematography';
  characterName: string | null;
  displayOrder: number;
}

export interface MediaVideo {
  id: number;
  youtubeKey: string;
  title: string;
  videoType: string | null;
  language: string | null;
  publishedAt: string | null;
}

export interface TvSeasonSummary {
  seasonNumber: number;
  name: string;
  episodeCount: number;
  airDate: string | null;
  overview: string | null;
  posterUrl: string | null;
  hasCachedEpisodes: boolean;
}

export interface TvEpisode {
  episodeNumber: number;
  name: string;
  airDate: string | null;
  runtime: number | null;
  overview: string | null;
  stillUrl: string | null;
  voteAverage: number | null;
}

export interface TvSeasonDetail extends TvSeasonSummary {
  episodes: TvEpisode[];
}

export interface CollectionSummary {
  id: number;
  name: string;
  description: string | null;
  itemCount: number;
  coverUrls: string[];
  createdAt: string;
  updatedAt: string;
}

export interface MediaDetail extends MediaCard {
  doubanId: string | null;
  originalLanguage: string | null;
  studios: string[];
  llmModel: string | null;
  refinedAt: string | null;
  credits: CreditPerson[];
  videos: MediaVideo[];
  similar: MediaCard[];
  seasons: TvSeasonSummary[];
  collectionIds: number[];
}

export interface HomePayload {
  hero: MediaCard[];
  watching: MediaCard[];
  trending: MediaCard[];
  top10: MediaCard[];
  recommended: {
    anchorTitleZh: string | null;
    anchorTitleOriginal: string | null;
    items: MediaCard[];
  } | null;
  archaeology: MediaCard[];
  genreCovers: Record<string, string>;
  stats: {
    totalItems: number;
    demoItems: number;
    realItems: number;
  };
}

export type CatalogSection = 'trending' | 'top_rated' | 'archaeology';

export interface CatalogQuery {
  section?: CatalogSection;
  type?: 'all' | MediaType;
  genre?: string;
  region?: string;
  yearStop?: string;
  provider?: string;
  vibe?: string;
  minRating?: number;
  hideWatched?: boolean;
  includeSkipped?: boolean;
  sort?: 'rating' | 'year' | 'popularity' | 'recent';
  page?: number;
  limit?: number;
}

export interface CatalogResponse {
  items: MediaCard[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface ListsPayload {
  watching: MediaCard[];
  watchlist: MediaCard[];
  watched: MediaCard[];
  skipped: MediaCard[];
  collections: (CollectionSummary & { items: MediaCard[] })[];
  counts: {
    watching: number;
    watchlist: number;
    watched: number;
    skipped: number;
    collections: number;
  };
}

export interface PersonSummary {
  id: number;
  tmdbPersonId: number;
  nameZh: string | null;
  nameOriginal: string;
  profileUrl: string | null;
  knownForRole: string | null;
  worksCount: number;
  watchedCount: number;
  watchlistCount: number;
}

export interface PersonDetail {
  id: number;
  tmdbPersonId: number;
  nameZh: string | null;
  nameOriginal: string;
  profileUrl: string | null;
  biography: string | null;
  birthday: string | null;
  placeOfBirth: string | null;
  knownForRole: string | null;
  stats: {
    totalWorks: number;
    watchedWorks: number;
    watchlistWorks: number;
  };
  works: (MediaCard & { roles: string[]; characterName: string | null })[];
}

export interface SearchResponse {
  query: string;
  media: MediaCard[];
  people: PersonSummary[];
}

export interface TmdbSearchResult {
  tmdbId: number;
  mediaType: MediaType;
  titleZh: string | null;
  titleOriginal: string;
  releaseYear: number | null;
  overview: string | null;
  ratingTmdb: number | null;
  posterPath: string | null;
  alreadyInLibraryId: number | null;
}

export interface CustomLinkTemplate {
  id: string;
  label: string;
  urlTemplate: string;
}

export interface AiConfigPublic {
  enabled: boolean;
  preset: AiPreset;
  baseUrl: string;
  hasApiKey: boolean;
  apiKeyMasked: string;
  model: string;
}

export interface AppConfigPublic {
  port: number;
  hasTmdbApiKey: boolean;
  tmdbApiKeyMasked: string;
  proxyUrl: string;
  watchRegions: string[];
  authEnabled: boolean;
  defaultCopyFormat: CopyFormat;
  customLinks: CustomLinkTemplate[];
  ai: AiConfigPublic;
}

export interface AppConfigUpdate {
  tmdbApiKey?: string;
  proxyUrl?: string;
  watchRegions?: string[];
  authPassword?: string;
  defaultCopyFormat?: CopyFormat;
  customLinks?: CustomLinkTemplate[];
  ai?: {
    enabled?: boolean;
    preset?: AiPreset;
    baseUrl?: string;
    apiKey?: string;
    model?: string;
  };
}

export interface SyncTaskState {
  running: boolean;
  taskType: 'init' | 'sync' | 'person' | null;
  stage: string;
  current: number;
  total: number;
  startedAt: string | null;
  finishedAt: string | null;
  error: string | null;
}

export interface JobQueueStats {
  pending: number;
  running: number;
  done: number;
  failed: number;
  currentType: string | null;
}

export interface SyncStatusPayload {
  task: SyncTaskState;
  jobs: JobQueueStats;
  stats: {
    totalMedia: number;
    movies: number;
    tv: number;
    demoItems: number;
    people: number;
    refinedCount: number;
    lastSyncedAt: string | null;
  };
  recentLogs: {
    id: number;
    action: string;
    status: string;
    message: string;
    itemsAdded: number;
    createdAt: string;
  }[];
}

export interface LanInfoPayload {
  port: number;
  primaryUrl: string;
  urls: string[];
  qrSvg: string;
}
