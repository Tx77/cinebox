import type {
  AdminUserSummary,
  AppConfigPublic,
  AppConfigUpdate,
  AuthMeResponse,
  AuthUser,
  AwardBody,
  AwardCeremonyDetail,
  AwardCeremonySummary,
  AwardChronicleResponse,
  AwardCuratedTagKey,
  AwardFilmDossier,
  BackupPayload,
  CatalogQuery,
  CatalogResponse,
  CollectionDetail,
  CollectionSummary,
  DiscoverCollectionDetail,
  DiscoverPayload,
  HomePayload,
  InviteCodeEntry,
  LanInfoPayload,
  ListsPayload,
  MediaCacheStats,
  MediaCard,
  MediaDetail,
  MediaType,
  PersonDetail,
  PersonSummary,
  ProfilePayload,
  ProfileUpdateInput,
  RegistrationMode,
  SearchResponse,
  SyncStatusPayload,
  TmdbSearchResult,
  TonightMoodKey,
  TonightPickResponse,
  TvSeasonDetail,
  UserSessionSummary,
  UserStatus,
} from '@cinebox/shared';

const SERVER_URL_KEY = 'cinebox_server_url';

export function getApiBase(): string {
  const saved = typeof window !== 'undefined' ? window.localStorage.getItem(SERVER_URL_KEY) : null;
  if (!saved) return '';
  return saved.replace(/\/+$/, '');
}

export function setApiBase(url: string): void {
  if (!url.trim()) {
    window.localStorage.removeItem(SERVER_URL_KEY);
  } else {
    window.localStorage.setItem(SERVER_URL_KEY, url.trim().replace(/\/+$/, ''));
  }
}

export type MediaWidthTier = 320 | 420 | 680 | 1280 | 1600;

export function resolveMediaUrl(url: string | null, width?: MediaWidthTier): string | null {
  if (!url) return null;
  if (url.startsWith('http://') || url.startsWith('https://')) return url;
  const full = `${getApiBase()}${url}`;
  if (width && url.startsWith('/media/') && !url.startsWith('/media/yt/')) {
    return `${full}${full.includes('?') ? '&' : '?'}w=${width}`;
  }
  return full;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public authRequired = false
  ) {
    super(message);
  }
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${getApiBase()}${path}`, {
    credentials: 'include',
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    let authRequired = res.status === 401;
    try {
      const data = (await res.json()) as { error?: string; message?: string; authRequired?: boolean };
      msg = data.error || data.message || msg;
      if (data.authRequired) authRequired = true;
    } catch {
      // ignore json parse error
    }
    throw new ApiError(res.status, msg, authRequired);
  }
  return (await res.json()) as T;
}

function toQueryString(params: Record<string, string | number | boolean | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '' && v !== null) sp.set(k, String(v));
  }
  const str = sp.toString();
  return str ? `?${str}` : '';
}

export const api = {
  health: () => apiFetch<{ ok: boolean }>('/api/health'),
  authMe: () => apiFetch<AuthMeResponse>('/api/auth/me'),
  authSetup: (payload: { username: string; password: string; displayName?: string; setupToken?: string }) =>
    apiFetch<{ ok: boolean; user: AuthUser }>('/api/auth/setup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  authRegister: (payload: { username: string; password: string; displayName?: string; inviteCode?: string }) =>
    apiFetch<{ ok: boolean; user: AuthUser }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  login: (username: string, password: string) =>
    apiFetch<{ ok: boolean; user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
  logout: () => apiFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  getHome: (params?: { day?: string; seed?: string }) =>
    apiFetch<HomePayload>(`/api/home${toQueryString({ day: params?.day, seed: params?.seed })}`),
  getTonight: (params?: { mood?: TonightMoodKey; exclude?: number[]; day?: string }) =>
    apiFetch<TonightPickResponse>(
      `/api/home/tonight${toQueryString({
        mood: params?.mood,
        exclude: params?.exclude && params.exclude.length > 0 ? params.exclude.join(',') : undefined,
        day: params?.day,
      })}`
    ),
  getDiscover: (params?: { day?: string; seed?: string; exclude?: string[] }) =>
    apiFetch<DiscoverPayload>(
      `/api/discover${toQueryString({
        day: params?.day,
        seed: params?.seed,
        exclude: params?.exclude && params.exclude.length > 0 ? params.exclude.join(',') : undefined,
      })}`
    ),
  getDiscoverCollection: (slug: string, params?: { day?: string }) =>
    apiFetch<DiscoverCollectionDetail>(
      `/api/discover/collections/${encodeURIComponent(slug)}${toQueryString({ day: params?.day })}`
    ),
  getCatalog: (q: CatalogQuery) =>
    apiFetch<CatalogResponse>(`/api/catalog${toQueryString(q as Record<string, any>)}`),
  getCatalogCount: (q: CatalogQuery) =>
    apiFetch<{ count: number }>(`/api/catalog/count${toQueryString(q as Record<string, any>)}`),

  resolveMediaByTmdb: (tmdbId: number, mediaType: MediaType) =>
    apiFetch<{ id: number }>(`/api/media/resolve${toQueryString({ tmdbId, mediaType })}`),
  getMediaDetail: (id: number) => apiFetch<MediaDetail>(`/api/media/${id}`),
  getTvSeason: (id: number, season: number, refresh = false) =>
    apiFetch<TvSeasonDetail>(`/api/media/${id}/seasons/${season}${refresh ? '?refresh=true' : ''}`),
  updateMediaState: (
    id: number,
    payload: {
      status: UserStatus | null;
      personalRating?: number | null;
      note?: string | null;
      watchedAt?: string | null;
    }
  ) =>
    apiFetch<{ mediaId: number; userState: MediaCard['userState'] }>(`/api/media/${id}/state`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getLists: () => apiFetch<ListsPayload>('/api/lists'),
  getRandomFromList: (q: {
    status?: string;
    collectionId?: number;
    genre?: string;
    maxRuntime?: number;
    exclude?: number[];
  }) =>
    apiFetch<{ item: MediaCard | null }>(
      `/api/lists/random${toQueryString({
        status: q.status,
        collectionId: q.collectionId,
        genre: q.genre,
        maxRuntime: q.maxRuntime,
        exclude: q.exclude && q.exclude.length > 0 ? q.exclude.join(',') : undefined,
      })}`
    ),
  getCollectionDetail: (id: number) => apiFetch<CollectionDetail>(`/api/collections/${id}`),
  createCollection: (name: string, description?: string, opts?: { isPinned?: boolean }) =>
    apiFetch<CollectionSummary>('/api/collections', {
      method: 'POST',
      body: JSON.stringify({ name, description, isPinned: opts?.isPinned }),
    }),
  updateCollection: (
    id: number,
    payload: {
      name?: string;
      description?: string | null;
      coverTmdbId?: number | null;
      coverMediaType?: MediaType | null;
      isPinned?: boolean;
      sortOrder?: number;
    }
  ) =>
    apiFetch<CollectionSummary>(`/api/collections/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteCollection: (id: number) =>
    apiFetch<{ ok: boolean }>(`/api/collections/${id}`, { method: 'DELETE' }),
  addToCollection: (collectionId: number, mediaId: number) =>
    apiFetch<{ ok: boolean }>(`/api/collections/${collectionId}/items`, {
      method: 'POST',
      body: JSON.stringify({ mediaId }),
    }),
  removeFromCollection: (collectionId: number, mediaId: number) =>
    apiFetch<{ ok: boolean }>(`/api/collections/${collectionId}/items/${mediaId}`, {
      method: 'DELETE',
    }),

  getProfile: () => apiFetch<ProfilePayload>('/api/profile'),
  updateProfile: (payload: ProfileUpdateInput) =>
    apiFetch<{ ok: boolean; user: AuthUser }>('/api/profile', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  getProfileSessions: () => apiFetch<{ items: UserSessionSummary[] }>('/api/profile/sessions'),
  revokeProfileSession: (id: number | 'others') =>
    apiFetch<{ ok: boolean; removedCount: number; revokedCurrent: boolean }>(
      `/api/profile/sessions/${id}`,
      { method: 'DELETE' }
    ),
  getProfileExportUrl: () => `${getApiBase()}/api/profile/export`,
  importProfile: (payload: BackupPayload) =>
    apiFetch<{
      ok: boolean;
      restoredStates: number;
      restoredCollections: number;
      skippedCollections: number;
      restoredCollectionItems: number;
    }>('/api/profile/import', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getAdminInvites: () =>
    apiFetch<{ registrationMode: RegistrationMode; items: InviteCodeEntry[] }>(
      '/api/auth/admin/invites'
    ),
  createAdminInvite: (expiresInDays?: number) =>
    apiFetch<{ ok: boolean; invite: InviteCodeEntry }>('/api/auth/admin/invites', {
      method: 'POST',
      body: JSON.stringify({ expiresInDays }),
    }),
  deleteAdminInvite: (code: string) =>
    apiFetch<{ ok: boolean }>(`/api/auth/admin/invites/${encodeURIComponent(code)}`, {
      method: 'DELETE',
    }),
  getAdminUsers: () => apiFetch<{ items: AdminUserSummary[] }>('/api/auth/admin/users'),
  updateAuthSettings: (registrationMode: RegistrationMode) =>
    apiFetch<{ ok: boolean; registrationMode: RegistrationMode }>('/api/auth/admin/settings', {
      method: 'PATCH',
      body: JSON.stringify({ registrationMode }),
    }),

  getPeople: (q?: string) =>
    apiFetch<{ items: PersonSummary[] }>(`/api/people${toQueryString({ q })}`),
  getPersonDetail: (id: number) => apiFetch<PersonDetail>(`/api/people/${id}`),
  syncPerson: (id: number) =>
    apiFetch<{ ok: boolean; synced: number }>(`/api/people/${id}/sync`, { method: 'POST' }),

  searchLocal: (q: string) => apiFetch<SearchResponse>(`/api/search${toQueryString({ q })}`),
  searchTmdb: (q: string) =>
    apiFetch<{ results: TmdbSearchResult[]; error?: string }>(`/api/tmdb/search${toQueryString({ q })}`),
  importTmdb: (tmdbId: number, mediaType: 'movie' | 'tv', initialStatus?: UserStatus) =>
    apiFetch<{ ok: boolean; mediaId: number; item: MediaCard | null }>('/api/tmdb/import', {
      method: 'POST',
      body: JSON.stringify({ tmdbId, mediaType, initialStatus }),
    }),

  getConfig: () => apiFetch<AppConfigPublic>('/api/config'),
  updateConfig: (patch: AppConfigUpdate) =>
    apiFetch<AppConfigPublic>('/api/config', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  testTmdb: (apiKey?: string, proxyUrl?: string) =>
    apiFetch<{ ok: boolean; message: string }>('/api/admin/test-tmdb', {
      method: 'POST',
      body: JSON.stringify({ apiKey, proxyUrl }),
    }),
  testAi: (payload: { baseUrl?: string; apiKey?: string; model?: string }) =>
    apiFetch<{ ok: boolean; message: string }>('/api/admin/test-ai', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  refineBatch: (limit = 30, includeRefined = false) =>
    apiFetch<{ ok: boolean; enqueued: number; jobs: SyncStatusPayload['jobs'] }>(
      '/api/admin/refine-batch',
      {
        method: 'POST',
        body: JSON.stringify({ limit, includeRefined }),
      }
    ),
  refineMedia: (id: number) =>
    apiFetch<{ ok: boolean; result?: { taglineZh: string; overviewZhRefined: string; vibeTags: string[]; model: string } }>(
      `/api/media/${id}/refine`,
      { method: 'POST' }
    ),
  testRatings: (payload: { provider: 'omdb' | 'mdblist'; apiKey?: string; proxyUrl?: string }) =>
    apiFetch<{ ok: boolean; message: string }>('/api/admin/test-ratings', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  ratingsBatch: (limit = 30, includeUpdated = false) =>
    apiFetch<{ ok: boolean; enqueued: number; jobs: SyncStatusPayload['jobs'] }>(
      '/api/admin/ratings-batch',
      {
        method: 'POST',
        body: JSON.stringify({ limit, includeUpdated }),
      }
    ),
  refreshMediaRatings: (id: number) =>
    apiFetch<{
      ok: boolean;
      result?: {
        provider: string;
        imdb: number | null;
        imdbVotes?: number | null;
        rt: number | null;
        rtAudience?: number | null;
        mc: number | null;
        letterboxd?: number | null;
      };
    }>(`/api/media/${id}/ratings`, { method: 'POST' }),
  updateMediaDouban: (
    id: number,
    payload: { doubanRating: number | null; doubanId?: string | null }
  ) =>
    apiFetch<{
      ok: boolean;
      id: number;
      doubanId: string | null;
      effectiveRating: number;
      ratings: MediaCard['ratings'];
    }>(`/api/media/${id}/douban`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  refreshMediaMetadata: (id: number) =>
    apiFetch<{
      ok: boolean;
      id: number;
      releaseDate: string | null;
      episodeStatus: string | null;
      ratingTmdb: number | null;
      tmdbSyncedAt: string | null;
    }>(`/api/media/${id}/refresh`, { method: 'POST' }),
  importBackup: (payload: BackupPayload) =>
    apiFetch<{
      ok: boolean;
      restoredStates: number;
      skippedStates: number;
      restoredCollections: number;
      restoredCollectionItems: number;
    }>('/api/admin/import-backup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  pruneCache: () =>
    apiFetch<{ ok: boolean; removedFiles: number; freedBytes: number; cache: MediaCacheStats }>(
      '/api/admin/cache-prune',
      { method: 'POST' }
    ),
  clearAllCache: () =>
    apiFetch<{ ok: boolean; removedFiles: number; freedBytes: number; cache: MediaCacheStats }>(
      '/api/admin/cache-clear',
      { method: 'POST' }
    ),
  expandLibrary: (limit?: number, trackKey?: string) =>
    apiFetch<{ ok: boolean; started: boolean; trackLabel?: string }>('/api/admin/expand', {
      method: 'POST',
      body: JSON.stringify({ limit, trackKey }),
    }),
  getExportListsUrl: () => `${getApiBase()}/api/admin/export`,
  getBackupDbUrl: () => `${getApiBase()}/api/admin/backup-db`,
  getAdminStatus: () => apiFetch<SyncStatusPayload>('/api/admin/status'),
  initLibrary: () => apiFetch<{ ok: boolean; started: boolean }>('/api/admin/init', { method: 'POST' }),
  syncNow: (force = false) =>
    apiFetch<{ ok: boolean; started: boolean }>('/api/admin/sync', {
      method: 'POST',
      body: JSON.stringify({ force }),
    }),
  seedDemo: () => apiFetch<{ ok: boolean; count: number }>('/api/admin/seed-demo', { method: 'POST' }),
  clearDemo: () => apiFetch<{ ok: boolean; removed: number }>('/api/admin/clear-demo', { method: 'POST' }),
  getLanInfo: () => apiFetch<LanInfoPayload>('/api/admin/lan-info'),

  // Phase 5.8: Awards Archive
  getAwardCeremonies: (body: AwardBody = 'oscars') =>
    apiFetch<{ awardBody: AwardBody; ceremonies: AwardCeremonySummary[] }>(
      `/api/awards/ceremonies${toQueryString({ body })}`
    ),
  getAwardCeremony: (year: number, body: AwardBody = 'oscars') =>
    apiFetch<AwardCeremonyDetail>(`/api/awards/ceremonies/${year}${toQueryString({ body })}`),
  getAwardFilmDossier: (
    tmdbId: number,
    year?: number,
    body: AwardBody = 'oscars',
    mediaType?: 'movie' | 'tv'
  ) =>
    apiFetch<AwardFilmDossier>(
      `/api/awards/films/${tmdbId}${toQueryString({ body, year, mediaType })}`
    ),
  getAwardFilmDossierByTitle: (
    title: string,
    year?: number,
    body: AwardBody = 'oscars',
    mediaType?: 'movie' | 'tv'
  ) =>
    apiFetch<AwardFilmDossier>(
      `/api/awards/dossier${toQueryString({ body, year, mediaType, title })}`
    ),
  getAwardChronicle: (params: {
    body?: AwardBody;
    category?: string;
    decade?: string | null;
    tag?: AwardCuratedTagKey | null;
    collectionYear?: number | null;
  }) =>
    apiFetch<AwardChronicleResponse>(
      `/api/awards/chronicle${toQueryString({
        body: params.body ?? 'oscars',
        category: params.category ?? 'all',
        decade: params.decade ?? undefined,
        tag: params.tag ?? undefined,
        collectionYear: params.collectionYear ?? undefined,
      })}`
    ),
  seedAwards: (body: AwardBody = 'oscars') =>
    apiFetch<{ ok: boolean; awardBody: AwardBody; ceremoniesUpserted: number; awardsInserted: number }>(
      '/api/admin/awards/seed',
      {
        method: 'POST',
        body: JSON.stringify({ body }),
      }
    ),
  syncAwardsCeremony: (year?: number, force = false, body: AwardBody = 'oscars') =>
    apiFetch<{ ok: boolean; awardBody: AwardBody; message: string; status: string }>(
      '/api/admin/awards/sync',
      {
        method: 'POST',
        body: JSON.stringify({ year, force, body }),
      }
    ),
};
