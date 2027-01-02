import type { AwardBody, AwardCategoryGroup, AwardCuratedTagKey, EmmyTrackKey, GlobeTrackKey } from './taxonomy.js';

export type MediaType = 'movie' | 'tv';
export type UserStatus = 'watching' | 'watchlist' | 'watched' | 'skipped';
export type CopyFormat = 'original_year' | 'zh' | 'imdb_id';
export type AiPreset = 'deepseek' | 'ollama' | 'custom';
export type RatingsProviderPreference = 'auto' | 'mdblist' | 'omdb';

export type UserRole = 'admin' | 'user';
export type RegistrationMode = 'invite_only' | 'closed' | 'open';

export interface UserStateInfo {
  status: UserStatus;
  personalRating: number | null;
  note: string | null;
  watchedAt: string | null;
  updatedAt: string;
}

export interface AuthUser {
  id: number;
  username: string;
  role: UserRole;
  displayName: string;
  bio: string | null;
  avatarUrl: string | null;
  bannerTmdbId: number | null;
  bannerMediaType: MediaType | null;
  favoriteMedia: { tmdbId: number; mediaType: MediaType }[];
  defaultCopyFormat: CopyFormat;
  createdAt: string;
}

export interface AuthMeResponse {
  user: AuthUser | null;
  authenticated: boolean;
  catalogReadOnly: boolean;
  readOnly: boolean;
  registrationMode: RegistrationMode;
  needsSetup: boolean;
  canSetup: boolean;
}

export interface InviteCodeEntry {
  code: string;
  createdBy: number;
  createdByUsername?: string | null;
  usedBy: number | null;
  usedByUsername?: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface UserSessionSummary {
  id: number;
  deviceLabel: string | null;
  ipHint: string | null;
  expiresAt: string;
  lastSeenAt: string;
  createdAt: string;
  isCurrent: boolean;
}

export interface AdminUserSummary {
  id: number;
  username: string;
  role: UserRole;
  displayName: string;
  createdAt: string;
  watchedCount: number;
  watchlistCount: number;
  collectionsCount: number;
}

export interface ProfileStats {
  watchedCount: number;
  watchingCount: number;
  watchlistCount: number;
  skippedCount: number;
  collectionsCount: number;
  totalHours: number;
  avgPersonalRating: number | null;
  watchedThisYearCount: number;
  currentYear: number;
}

export interface ProfileGenreStat {
  genreKey: string;
  labelZh: string;
  labelEn: string;
  count: number;
  percent: number;
}

export interface ProfileDirectorStat {
  id: number;
  nameZh: string | null;
  nameOriginal: string;
  profileUrl: string | null;
  watchedCount: number;
}

export interface ProfilePayload {
  user: AuthUser;
  bannerUrl: string | null;
  bannerMediaTitle: string | null;
  stats: ProfileStats;
  favorites: MediaCard[];
  recentDiary: MediaCard[];
  genreSpectrum: ProfileGenreStat[];
  topDirectors: ProfileDirectorStat[];
  sessionsCount: number;
}

export interface ProfileUpdateInput {
  displayName?: string;
  bio?: string | null;
  avatarUrl?: string | null;
  bannerTmdbId?: number | null;
  bannerMediaType?: MediaType | null;
  favoriteMedia?: { tmdbId: number; mediaType: MediaType }[];
  defaultCopyFormat?: CopyFormat;
}

export interface RatingsBundle {
  tmdb: number | null;
  imdb: number | null;
  imdbVotes?: number | null;
  rt: number | null;
  rtAudience?: number | null;
  mc: number | null;
  letterboxd?: number | null;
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
  coverTmdbId: number | null;
  coverMediaType: MediaType | null;
  isPinned: boolean;
  sortOrder: number;
  itemCount: number;
  coverUrls: string[];
  createdAt: string;
  updatedAt: string;
}

export interface CollectionDetail extends CollectionSummary {
  items: MediaCard[];
  stats: {
    totalCount: number;
    movieCount: number;
    tvCount: number;
    avgRating: number | null;
    watchedCount: number;
  };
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
  awards?: MediaAwardBadge[];
}

export type HomeHeroSlotKey =
  | 'today_feature'
  | 'series_spotlight'
  | 'archive_rescreen'
  | 'world_cinema'
  | 'fresh_arrival'
  | 'watchlist_radar'
  | 'editors_pick';

export interface HomeHeroItem extends MediaCard {
  slotKey: HomeHeroSlotKey;
  kickerZh: string;
  kickerEn: string;
  reasonZh: string;
  reasonEn: string;
}

export type TonightMoodKey =
  | 'all'
  | 'quick'
  | 'masterpiece'
  | 'hidden_gem'
  | 'recent'
  | 'watchlist';

export interface TonightCreditBrief {
  id: number;
  nameZh: string | null;
  nameOriginal: string;
  profileUrl: string | null;
  roleType: CreditPerson['roleType'];
}

export interface TonightPickItem {
  media: MediaCard;
  mood: TonightMoodKey;
  kickerZh: string;
  kickerEn: string;
  reasonZh: string;
  reasonEn: string;
  credits: TonightCreditBrief[];
  poolCount: number;
}

export interface TonightPickResponse {
  item: TonightPickItem | null;
  availableMoods: TonightMoodKey[];
}

export interface HomeTrailerItem {
  media: MediaCard;
  youtubeKey: string;
  videoTitle: string;
  videoType: string | null;
  language: string | null;
}

export interface HomeArchaeologySection {
  themeKey: string;
  titleZh: string;
  titleEn: string;
  subtitleZh: string;
  subtitleEn: string;
  catalogUrl: string | null;
  items: MediaCard[];
}

export type Top10TabKey = 'recent' | 'movie' | 'tv' | 'all_time';

export interface HomePayload {
  curatedDay: string;
  seed: string;
  isCustomSeed: boolean;
  hero: HomeHeroItem[];
  watching: MediaCard[];
  trending: MediaCard[];
  tonightInitial: TonightPickItem | null;
  watchlistCount: number;
  top10: MediaCard[];
  top10Boards: Record<Top10TabKey, MediaCard[]>;
  recommended: {
    anchorTitleZh: string | null;
    anchorTitleOriginal: string | null;
    items: MediaCard[];
  } | null;
  trailerLounge: HomeTrailerItem[];
  archaeology: HomeArchaeologySection;
  /** @deprecated 保留空对象向后兼容，后端不再执行 14 次无效查询 */
  genreCovers: Record<string, string>;
  awardsShowcase?: AwardShowcaseEntry[];
  stats: {
    totalItems: number;
    demoItems: number;
    realItems: number;
  };
}

export type CatalogSection = 'trending' | 'top_rated' | 'archaeology';

export interface CatalogQuery {
  section?: CatalogSection;
  topScope?: 'recent' | 'all';
  type?: 'all' | MediaType;
  genre?: string;
  region?: string;
  yearStop?: string;
  provider?: string;
  studio?: string;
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
  collectionIdsByMediaId?: Record<number, number[]>;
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
  awards?: PersonAwardSummary | null;
  awardsByBody?: PersonAwardSummary[];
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

export interface RatingsConfigPublic {
  enabled: boolean;
  provider: RatingsProviderPreference;
  hasOmdbApiKey: boolean;
  omdbApiKeyMasked: string;
  hasMdblistApiKey: boolean;
  mdblistApiKeyMasked: string;
}

export type ExpandStrategy = 'balanced' | 'latest_first' | 'classics_first';

export interface RateLimitsConfig {
  tmdbDailyLimit: number;
  omdbDailyLimit: number;
  mdblistDailyLimit: number;
  snowballDailyMaxItems: number;
  syncMinIntervalMinutes: number;
  expandBatchSize: number;
  maxLibraryItems: number;
  expandStrategy: ExpandStrategy;
  autoExpandDaily: boolean;
  mediaCacheMaxMb: number;
}

export interface ExpandSummary {
  nextTrackKey: string;
  nextTrackLabel: string;
  totalTracks: number;
  lastExpandedAt: string | null;
}

export interface ProviderQuotaSnapshot {
  provider: 'tmdb' | 'omdb' | 'mdblist' | 'snowball_items';
  dayUtc: string;
  used: number;
  limit: number;
  remaining: number;
  blockedUntil: string | null;
  lastError: string | null;
}

export interface MediaCacheStats {
  totalFiles: number;
  totalBytes: number;
  orphanFiles: number;
  orphanBytes: number;
}

export interface BackupUserStateEntry {
  tmdbId: number;
  mediaType: MediaType;
  titleOriginal: string;
  status: UserStatus;
  personalRating: number | null;
  note: string | null;
  watchedAt?: string | null;
  updatedAt: string;
  progressText?: string | null;
}

export interface BackupCollectionEntry {
  name: string;
  description: string | null;
  isPinned?: boolean;
  items: { tmdbId: number; mediaType: MediaType; sortOrder?: number }[];
}

export interface BackupPayload {
  version: 1;
  exportedAt: string;
  userStates: BackupUserStateEntry[];
  collections: BackupCollectionEntry[];
}

export interface AppConfigPublic {
  readOnly: boolean;
  port: number;
  hasTmdbApiKey: boolean;
  tmdbApiKeyMasked: string;
  proxyUrl: string;
  watchRegions: string[];
  authEnabled: boolean;
  defaultCopyFormat: CopyFormat;
  customLinks: CustomLinkTemplate[];
  ai: AiConfigPublic;
  ratings: RatingsConfigPublic;
  limits: RateLimitsConfig;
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
  ratings?: {
    enabled?: boolean;
    provider?: RatingsProviderPreference;
    omdbApiKey?: string;
    mdblistApiKey?: string;
  };
  limits?: Partial<RateLimitsConfig>;
}

export interface SyncTaskState {
  running: boolean;
  taskType: 'init' | 'sync' | 'expand' | 'person' | null;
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
  quotas: ProviderQuotaSnapshot[];
  cache: MediaCacheStats;
  expand: ExpandSummary;
  stats: {
    totalMedia: number;
    movies: number;
    tv: number;
    demoItems: number;
    people: number;
    refinedCount: number;
    ratedImdbCount: number;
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

export type DiscoverCollectionKind =
  | 'evergreen'
  | 'vibe'
  | 'slice'
  | 'hidden_gem'
  | 'anniversary'
  | 'awards_cross';

export interface DiscoverMediaPreview {
  id: number;
  mediaType: MediaType;
  titleZh: string | null;
  titleOriginal: string;
  releaseYear: number | null;
  rating: number | null;
  backdropUrl: string | null;
  posterUrl: string | null;
  blurhash: string | null;
  dominantColor: string | null;
}

export interface DiscoverStudioSummary {
  name: string;
  taglineZh: string | null;
  taglineEn: string | null;
  count: number;
  avgRating: number | null;
}

export interface DiscoverDuoCard {
  id: string;
  director: { id: number; nameZh: string | null; nameOriginal: string; profileUrl: string | null };
  actor: { id: number; nameZh: string | null; nameOriginal: string; profileUrl: string | null };
  worksCount: number;
  avgRating: number | null;
  backdropUrl: string | null;
  blurhash: string | null;
  dominantColor: string | null;
  works: DiscoverMediaPreview[];
}

export interface DiscoverSpotlight {
  id: string;
  slug?: string;
  kickerZh: string;
  kickerEn: string;
  titleZh: string;
  titleEn: string;
  subtitle: string;
  count: number;
  avgRating: number | null;
  backdropUrl: string | null;
  blurhash: string | null;
  dominantColor: string | null;
  targetUrl: string;
  catalogFallbackUrl?: string | null;
  previewPosters: string[];
}

export interface DiscoverCollectionCard {
  id: string;
  slug: string;
  kind?: DiscoverCollectionKind;
  isFeatured?: boolean;
  kickerZh: string;
  kickerEn: string;
  titleZh: string;
  titleEn: string;
  subtitleZh?: string | null;
  subtitleEn?: string | null;
  count: number;
  avgRating: number | null;
  watchedCount?: number;
  backdropUrl: string | null;
  blurhash: string | null;
  dominantColor: string | null;
  targetUrl: string;
  catalogFallbackUrl?: string | null;
  previewPosters: string[];
}

export interface DiscoverStudioCard {
  name: string;
  taglineZh: string | null;
  taglineEn: string | null;
  count: number;
  avgRating: number | null;
  backdropUrl: string | null;
  blurhash: string | null;
  dominantColor: string | null;
  previewPosters: string[];
  featuredWorks: DiscoverMediaPreview[];
}

export interface DiscoverDirectorCard {
  id: number;
  nameZh: string | null;
  nameOriginal: string;
  profileUrl: string | null;
  biography: string | null;
  worksCount: number;
  avgRating: number | null;
  backdropUrl: string | null;
  blurhash: string | null;
  dominantColor: string | null;
  topTitles: string[];
  topWorks?: { id: number; title: string }[];
  previewPosters: string[];
}

export interface DiscoverActorCard {
  id: number;
  nameZh: string | null;
  nameOriginal: string;
  profileUrl: string | null;
  worksCount: number;
  topTitles: string[];
}

export interface DiscoverEraCard {
  key: string;
  labelZh: string;
  labelEn: string;
  subtitleZh: string;
  subtitleEn: string;
  count: number;
  backdropUrl: string | null;
  blurhash: string | null;
  dominantColor: string | null;
  featuredWorks: DiscoverMediaPreview[];
}

export interface DiscoverAwardSummary {
  body: AwardBody;
  year: number;
  labelZh: string;
  labelEn: string;
  categoryKey: string;
  isTopWinner: boolean;
}

export interface DiscoverCollectionDetail {
  slug: string;
  kind: DiscoverCollectionKind | 'era' | 'duo';
  kickerZh: string;
  kickerEn: string;
  titleZh: string;
  titleEn: string;
  descriptionZh: string;
  descriptionEn: string;
  defaultView: 'timeline' | 'wall';
  backdropUrl: string | null;
  blurhash: string | null;
  dominantColor: string | null;
  catalogFallbackUrl: string | null;
  duo?: {
    director: DiscoverDuoCard['director'];
    actor: DiscoverDuoCard['actor'];
  };
  stats: {
    totalCount: number;
    avgRating: number | null;
    yearRange: [number, number] | null;
    watchedCount?: number;
  };
  awardsByMediaId?: Record<number, DiscoverAwardSummary[]>;
  items: MediaCard[];
}

export interface DiscoverPayload {
  curatedDay: string;
  seed: string;
  isCustomSeed: boolean;
  spotlights: DiscoverSpotlight[];
  collections: DiscoverCollectionCard[];
  studios: DiscoverStudioCard[];
  allStudios: DiscoverStudioSummary[];
  directors: DiscoverDirectorCard[];
  duos: DiscoverDuoCard[];
  actors: DiscoverActorCard[];
  eras: DiscoverEraCard[];
  awardsShowcase?: AwardShowcaseEntry[];
  stats: {
    totalItems: number;
    totalStudios: number;
    totalDirectors: number;
  };
}

// ============================================================================
// Phase 5.8: Awards Showcase DTOs (Oscars baseline + Emmys schema slot)
// ============================================================================

export type AwardCeremonyStatus = 'upcoming' | 'partial' | 'finalized';

export interface AwardHighlights {
  biggestWinner: {
    tmdbId: number | null;
    titleZh: string | null;
    titleEn: string | null;
    wins: number;
    nominations: number;
  } | null;
  biggestSnub: {
    tmdbId: number | null;
    titleZh: string | null;
    titleEn: string | null;
    wins: number;
    nominations: number;
  } | null;
  topStudios: string[];
  curatedTags?: AwardCuratedTagKey[];
}

export interface AwardCeremonySummary {
  awardBody: AwardBody;
  ceremonyNumber: number;
  ceremonyYear: number;
  ceremonyDate: string | null;
  status: AwardCeremonyStatus;
  editorialTagline: string | null;
  highlights: AwardHighlights | null;
  bestPicture: {
    tmdbId: number | null;
    mediaId: number | null;
    titleZh: string | null;
    titleEn: string | null;
    posterUrl: string | null;
    backdropUrl: string | null;
    blurhash: string | null;
    dominantColor: string | null;
    directorName: string | null;
    network?: string | null;
    ratings: RatingsBundle | null;
  } | null;
  bestSeries?: {
    tmdbId: number | null;
    mediaId: number | null;
    titleZh: string | null;
    titleEn: string | null;
    posterUrl: string | null;
    backdropUrl: string | null;
    blurhash: string | null;
    dominantColor: string | null;
    directorName: string | null;
    network?: string | null;
    ratings: RatingsBundle | null;
  } | null;
  wonFilmsCount: number;
  totalNominations: number;
  inLibraryCount: number;
}

export interface AwardNominationItem {
  id: number;
  categoryKey: string;
  categoryNameZh: string;
  categoryNameEn: string;
  categoryGroup: AwardCategoryGroup;
  isWinner: boolean;
  recipientName: string | null;
  personTmdbId: number | null;
  personId: number | null;
  personProfileUrl: string | null;
  characterOrNote: string | null;
  track?: string | null;
  seasonNumber?: number | null;
}

export interface AwardFilmQueueItem {
  tmdbId: number | null;
  mediaId: number | null;
  mediaType: MediaType;
  imdbId: string | null;
  titleZh: string | null;
  titleOriginal: string;
  releaseYear: number | null;
  runtimeMinutes: number | null;
  originCountry: string | null;
  originalLanguage: string | null;
  directorName: string | null;
  studios: string[];
  posterUrl: string | null;
  backdropUrl: string | null;
  blurhash: string | null;
  dominantColor: string | null;
  primaryTrailerKey: string | null;
  ratings: RatingsBundle | null;
  userState: UserStateInfo | null;
  winsCount: number;
  nominationsCount: number;
  isBestPictureWinner: boolean;
  citationZh: string | null;
  /** Ordered list of category results (winners first) for PrecisionLightSlits */
  slits: {
    categoryKey: string;
    categoryNameZh: string;
    categoryNameEn: string;
    isWinner: boolean;
    recipientName: string | null;
  }[];
  wonCategories: string[];
  curatedTags: AwardCuratedTagKey[];
  track?: string | null;
  network?: string | null;
  seasonNumber?: number | null;
  seasonAirYear?: number | null;
}

export interface AwardHonorCard {
  categoryKey: string;
  categoryNameZh: string;
  categoryNameEn: string;
  categoryGroup: AwardCategoryGroup;
  mediaType?: MediaType;
  tmdbId: number | null;
  mediaId: number | null;
  filmTitleZh: string | null;
  filmTitleEn: string | null;
  filmBackdropUrl: string | null;
  filmBlurhash: string | null;
  filmDominantColor: string | null;
  recipientName: string | null;
  personTmdbId: number | null;
  personId: number | null;
  personProfileUrl: string | null;
  characterOrNote: string | null;
  track?: string | null;
}

export interface AwardCeremonyDetail {
  ceremony: AwardCeremonySummary;
  winningFilms: AwardFilmQueueItem[];
  actingDirectingWinners: AwardHonorCard[];
  featureWinners: AwardHonorCard[];
  craftWinners: AwardHonorCard[];
  bestPictureNominees: AwardFilmQueueItem[];
  trackWinners?: Partial<Record<EmmyTrackKey, AwardFilmQueueItem>>;
  globeTrackWinners?: Partial<Record<GlobeTrackKey, AwardFilmQueueItem>>;
  dualBiggestWinners?: {
    movie: {
      tmdbId: number | null;
      titleZh: string | null;
      titleEn: string | null;
      wins: number;
      nominations: number;
    } | null;
    tv: {
      tmdbId: number | null;
      titleZh: string | null;
      titleEn: string | null;
      wins: number;
      nominations: number;
    } | null;
  };
  oscarOverlap?: {
    totalOverlapCount: number;
    items: {
      tmdbId: number | null;
      mediaId: number | null;
      titleZh: string | null;
      titleEn: string | null;
      oscarWins: number;
      oscarNominations: number;
      globeWins: number;
      isOscarBestPicture: boolean;
    }[];
  };
  networkBreakdown?: { network: string; wins: number; nominations: number }[];
}

export interface AwardPersonArcNode {
  ceremonyYear: number;
  ceremonyNumber: number;
  categoryKey: string;
  categoryNameZh: string;
  categoryNameEn: string;
  isWinner: boolean;
  tmdbId: number | null;
  mediaId: number | null;
  filmTitleZh: string | null;
  filmTitleEn: string | null;
}

export interface AwardPersonArc {
  personTmdbId: number;
  personId: number | null;
  name: string;
  profileUrl: string | null;
  totalWins: number;
  totalNominations: number;
  spanYears: number;
  firstYear: number;
  latestYear: number;
  nodes: AwardPersonArcNode[];
}

export interface AwardFilmDossier {
  awardBody: AwardBody;
  ceremonyYear: number;
  ceremonyNumber: number;
  ceremonyDate: string | null;
  film: AwardFilmQueueItem;
  nominations: AwardNominationItem[];
  personArcs: AwardPersonArc[];
  stills: {
    backdropUrl: string | null;
    blurhash: string | null;
    dominantColor: string | null;
    videos: MediaVideo[];
  };
  otherYears: { ceremonyYear: number; ceremonyNumber: number; winsCount: number; nominationsCount: number }[];
  cumulativeTotals?: { winsCount: number; nominationsCount: number; editionsCount: number };
  seriesArc?: {
    ceremonyYear: number;
    ceremonyNumber: number;
    seasonNumber: number | null;
    seasonAirYear?: number | null;
    winsCount: number;
    nominationsCount: number;
  }[];
  crossAwards?: {
    awardBody: AwardBody;
    ceremonyYear: number;
    ceremonyNumber: number;
    winsCount: number;
    nominationsCount: number;
  }[];
}

export interface AwardChronicleItem {
  ceremonyYear: number;
  ceremonyNumber: number;
  categoryKey: string;
  categoryNameZh: string;
  categoryNameEn: string;
  mediaType?: MediaType;
  tmdbId: number | null;
  mediaId: number | null;
  titleZh: string | null;
  titleOriginal: string;
  posterUrl: string | null;
  backdropUrl: string | null;
  blurhash: string | null;
  dominantColor: string | null;
  recipientName: string | null;
  winsCount: number;
  nominationsCount: number;
  isWatched: boolean;
  userStatus: UserStatus | null;
  curatedTags: AwardCuratedTagKey[];
}

export interface AwardCollectionCover {
  tmdbId: number | null;
  mediaId: number | null;
  mediaType: MediaType;
  titleZh: string | null;
  titleOriginal: string;
  posterUrl: string | null;
  backdropUrl: string | null;
  blurhash: string | null;
  dominantColor: string | null;
  categoryKey: string;
  categoryNameZh: string;
  categoryNameEn: string;
}

export interface AwardYearCollectionCard {
  ceremonyYear: number;
  ceremonyNumber: number;
  primary: AwardCollectionCover;
  backCovers: AwardCollectionCover[];
  highlightTitles: {
    titleZh: string | null;
    titleOriginal: string;
    categoryNameZh: string;
    categoryNameEn: string;
  }[];
  totalWorksCount: number;
  winningCount: number;
  nomineeOnlyCount: number;
  watchedCount: number;
  isPrimaryWatched: boolean;
}

export interface AwardCollectionItem {
  ceremonyYear: number;
  ceremonyNumber: number;
  mediaType: MediaType;
  mediaTypes: MediaType[];
  tmdbId: number | null;
  mediaId: number | null;
  titleZh: string | null;
  titleOriginal: string;
  posterUrl: string | null;
  backdropUrl: string | null;
  blurhash: string | null;
  dominantColor: string | null;
  winsCount: number;
  nominationsCount: number;
  isTopWinner: boolean;
  track: string | null;
  tracks: string[];
  network: string | null;
  wonCategoriesZh: string[];
  wonCategoriesEn: string[];
  isWatched: boolean;
  userStatus: UserStatus | null;
  curatedTags: AwardCuratedTagKey[];
}

export interface AwardCollectionDetail {
  awardBody: AwardBody;
  ceremonyYear: number;
  ceremonyNumber: number;
  ceremonyDate: string | null;
  heroBackdropUrl: string | null;
  heroBlurhash: string | null;
  heroDominantColor: string | null;
  heroTitleZh: string | null;
  heroTitleOriginal: string | null;
  adjacentYears: {
    prev: number | null;
    next: number | null;
  };
  winningCount: number;
  nomineeOnlyCount: number;
  totalWorksCount: number;
  watchedCount: number;
  items: AwardCollectionItem[];
}

export interface AwardChronicleResponse {
  awardBody: AwardBody;
  category: string;
  decade: string | null;
  tag: AwardCuratedTagKey | null;
  availableDecades?: string[];
  mode?: 'collections' | 'collection_detail' | 'category';
  collections?: AwardYearCollectionCard[];
  collectionDetail?: AwardCollectionDetail | null;
  items: AwardChronicleItem[];
  watchedCount: number;
  totalCount: number;
}

export interface MediaAwardBadge {
  awardBody: AwardBody;
  ceremonyYear: number;
  ceremonyNumber: number;
  tmdbId: number | null;
  winsCount: number;
  nominationsCount: number;
  isBestPictureWinner: boolean;
  isTopWinner?: boolean;
  mediaType?: MediaType;
  topCategoriesZh: string[];
}

export interface AwardShowcaseWinner {
  mediaId: number | null;
  tmdbId: number | null;
  mediaType: MediaType;
  titleZh: string | null;
  titleOriginal: string;
  posterUrl: string | null;
  blurhash: string | null;
  dominantColor: string | null;
  categoryKey: string;
  categoryLabelZh: string;
  categoryLabelEn: string;
}

export interface AwardShowcaseEntry {
  body: AwardBody;
  ceremonyRangeLabelZh: string;
  ceremonyRangeLabelEn: string;
  ceremonyCount: number;
  minYear: number;
  maxYear: number;
  latestCeremonyNumber: number;
  latestYear: number;
  totalRecords: number;
  watchedCount?: number;
  topWinnerTitleZh: string | null;
  topWinnerTitleEn: string | null;
  secondaryTopTitleZh: string | null;
  secondaryTopTitleEn: string | null;
  headlineZh: string;
  headlineEn: string;
  heroBackdropUrl: string | null;
  heroBlurhash: string | null;
  heroDominantColor: string | null;
  featuredWinners: AwardShowcaseWinner[];
}

export interface PersonAwardSummary {
  awardBody: AwardBody;
  totalWins: number;
  totalNominations: number;
  highlights: {
    ceremonyYear: number;
    ceremonyNumber: number;
    categoryNameZh: string;
    categoryNameEn: string;
    isWinner: boolean;
    tmdbId: number | null;
    filmTitleZh: string | null;
    filmTitleEn: string | null;
  }[];
}
