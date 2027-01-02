import {
  getAwardBodyMeta,
  getLocalDateString,
  normalizeTmdbGenres,
  normalizeTmdbNetworkId,
  normalizeTmdbProviderId,
  parseExternalSearchInput,
  type AwardBody,
  type ExpandSummary,
  type MediaType,
  type SyncTaskState,
  type TmdbSearchResult,
  type TvEpisode,
  type UserStatus,
} from '@cinebox/shared';

export const AWARDS_EXPAND_QUOTA_RESERVE = 60;
export const AWARD_EXPAND_PRIORITY: readonly AwardBody[] = ['oscars', 'golden_globes', 'emmys'] as const;

export interface AwardExpandTarget {
  tmdbId: number;
  mediaType: MediaType;
  awardBody: AwardBody;
  hasWin: boolean;
  latestYear: number;
  awardRows: number;
}

export const STALE_REFRESH_MAX_PER_DAY = 12;
export const STALE_REFRESH_QUOTA_RESERVE = 80;

export interface StaleRefreshTarget {
  id: number;
  tmdbId: number;
  mediaType: MediaType;
  sourceTag: string | null;
  reason: 'release_transition' | 'ongoing_tv' | 'missing_providers' | 'upcoming_reschedule';
}
import type { ConfigManager } from '../config.js';
import { withTransaction, type CineboxDb } from '../db/index.js';
import { refreshMediaFts } from '../db/migrations.js';
import { fetchExternal } from './http.js';
import { cacheRemoteImage, getExpectedRelativePath } from './media-cache.js';
import { QuotaLimitError, type QuotaGuard } from './quota.js';

export type ExpandBucket = 'latest' | 'classic' | 'regional';

export interface ExpandTrack {
  key: string;
  label: string;
  bucket: ExpandBucket;
  endpoint: string;
  mediaType: MediaType;
  sourceTag: string;
  params: Record<string, string | number>;
}

const CURRENT_YEAR = new Date().getFullYear();

export const EXPAND_TRACKS: ExpandTrack[] = [
  // Latest & current releases (4 tracks)
  {
    key: 'this_year_movies',
    label: '当年热映新片',
    bucket: 'latest',
    endpoint: '/discover/movie',
    mediaType: 'movie',
    sourceTag: 'trending',
    params: { 'primary_release_date.gte': `${CURRENT_YEAR - 1}-01-01`, 'vote_count.gte': 50, sort_by: 'popularity.desc' },
  },
  {
    key: 'this_year_tv',
    label: '当年热播新剧',
    bucket: 'latest',
    endpoint: '/discover/tv',
    mediaType: 'tv',
    sourceTag: 'trending',
    params: { 'first_air_date.gte': `${CURRENT_YEAR - 1}-01-01`, 'vote_count.gte': 30, sort_by: 'popularity.desc' },
  },
  {
    key: 'recent_acclaimed_movies',
    label: '近五年口碑新片',
    bucket: 'latest',
    endpoint: '/discover/movie',
    mediaType: 'movie',
    sourceTag: 'trending',
    params: { 'primary_release_date.gte': '2021-01-01', 'vote_average.gte': 7.0, 'vote_count.gte': 300, sort_by: 'popularity.desc' },
  },
  {
    key: 'recent_acclaimed_tv',
    label: '近五年口碑热剧',
    bucket: 'latest',
    endpoint: '/discover/tv',
    mediaType: 'tv',
    sourceTag: 'trending',
    params: { 'first_air_date.gte': '2021-01-01', 'vote_average.gte': 7.3, 'vote_count.gte': 150, sort_by: 'popularity.desc' },
  },
  // Classics & acclaimed archive (4 tracks)
  {
    key: 'global_top_movies',
    label: '全球高分经典电影',
    bucket: 'classic',
    endpoint: '/discover/movie',
    mediaType: 'movie',
    sourceTag: 'archaeology',
    params: { 'vote_average.gte': 7.6, 'vote_count.gte': 1200, sort_by: 'vote_average.desc' },
  },
  {
    key: 'global_top_tv',
    label: '全球高分经典剧集',
    bucket: 'classic',
    endpoint: '/discover/tv',
    mediaType: 'tv',
    sourceTag: 'archaeology',
    params: { 'vote_average.gte': 7.8, 'vote_count.gte': 500, sort_by: 'vote_average.desc' },
  },
  {
    key: 'classic_90s_00s',
    label: '90/00年代黄金经典',
    bucket: 'classic',
    endpoint: '/discover/movie',
    mediaType: 'movie',
    sourceTag: 'archaeology',
    params: {
      'primary_release_date.gte': '1990-01-01',
      'primary_release_date.lte': '2009-12-31',
      'vote_average.gte': 7.5,
      'vote_count.gte': 1000,
      sort_by: 'popularity.desc',
    },
  },
  {
    key: 'classic_pre90',
    label: '1990年前影史瑰宝',
    bucket: 'classic',
    endpoint: '/discover/movie',
    mediaType: 'movie',
    sourceTag: 'archaeology',
    params: { 'primary_release_date.lte': '1989-12-31', 'vote_average.gte': 7.4, 'vote_count.gte': 300, sort_by: 'vote_count.desc' },
  },
  // Regional cinema gems (4 tracks)
  {
    key: 'chinese_classics',
    label: '华语高分佳作',
    bucket: 'regional',
    endpoint: '/discover/movie',
    mediaType: 'movie',
    sourceTag: 'archaeology',
    params: { with_original_language: 'zh', 'vote_average.gte': 7.2, 'vote_count.gte': 120, sort_by: 'vote_average.desc' },
  },
  {
    key: 'japanese_gems',
    label: '日本高分电影与动画',
    bucket: 'regional',
    endpoint: '/discover/movie',
    mediaType: 'movie',
    sourceTag: 'archaeology',
    params: { with_original_language: 'ja', 'vote_average.gte': 7.4, 'vote_count.gte': 250, sort_by: 'vote_average.desc' },
  },
  {
    key: 'korean_acclaimed',
    label: '韩国高分影视',
    bucket: 'regional',
    endpoint: '/discover/movie',
    mediaType: 'movie',
    sourceTag: 'archaeology',
    params: { with_original_language: 'ko', 'vote_average.gte': 7.3, 'vote_count.gte': 200, sort_by: 'vote_average.desc' },
  },
  {
    key: 'european_cinema',
    label: '欧洲口碑电影',
    bucket: 'regional',
    endpoint: '/discover/movie',
    mediaType: 'movie',
    sourceTag: 'archaeology',
    params: { with_origin_country: 'FR|DE|IT|ES|GB', 'vote_average.gte': 7.4, 'vote_count.gte': 400, sort_by: 'vote_average.desc' },
  },
];

const TMDB_BASE = 'https://api.themoviedb.org/3';

function isBearerToken(key: string): boolean {
  return key.startsWith('eyJ') || key.length > 64;
}

function parseSqliteUtcMs(ts: string): number {
  const normalized = ts.includes('T') ? ts : `${ts.replace(' ', 'T')}Z`;
  return new Date(normalized).getTime();
}

const VIDEO_TYPE_PRIORITY: Record<string, number> = {
  Trailer: 0,
  Teaser: 1,
  Clip: 2,
  Featurette: 3,
  'Behind the Scenes': 4,
};

export interface CuratedVideo {
  key: string;
  name: string;
  type: string;
  lang: 'zh' | 'en';
  published_at: string | null;
}

/**
 * Curates TMDB video lists: official trailers first, deduplicated by key & title,
 * and capped per type to avoid flooding a movie with redundant teasers/featurettes.
 */
export function curateTmdbVideos(zhVideos: any[], enVideos: any[]): CuratedVideo[] {
  const combined = [
    ...(Array.isArray(zhVideos) ? zhVideos : []).map((v: any) => ({ ...v, lang: 'zh' as const })),
    ...(Array.isArray(enVideos) ? enVideos : []).map((v: any) => ({ ...v, lang: 'en' as const })),
  ].filter((v) => v && v.site === 'YouTube' && typeof v.key === 'string' && v.key.trim());

  combined.sort((a, b) => {
    const offA = a.official === false ? 1 : 0;
    const offB = b.official === false ? 1 : 0;
    if (offA !== offB) return offA - offB;

    const typeA = VIDEO_TYPE_PRIORITY[String(a.type ?? '')] ?? 5;
    const typeB = VIDEO_TYPE_PRIORITY[String(b.type ?? '')] ?? 5;
    if (typeA !== typeB) return typeA - typeB;

    const langA = a.lang === 'zh' ? 0 : 1;
    const langB = b.lang === 'zh' ? 0 : 1;
    if (langA !== langB) return langA - langB;

    const dateA = a.published_at ? Date.parse(String(a.published_at)) || 0 : 0;
    const dateB = b.published_at ? Date.parse(String(b.published_at)) || 0 : 0;
    return dateB - dateA;
  });

  const seenKeys = new Set<string>();
  const seenTitles = new Set<string>();
  const out: CuratedVideo[] = [];
  let trailerCount = 0;
  let teaserCount = 0;
  let extraCount = 0;

  for (const v of combined) {
    if (out.length >= 6) break;
    const key = String(v.key).trim();
    const title = String(v.name || 'Trailer').trim();
    const normTitle = title.toLowerCase();
    if (seenKeys.has(key) || seenTitles.has(normTitle)) continue;

    const type = String(v.type || 'Trailer');
    if (type === 'Trailer') {
      if (trailerCount >= 3) continue;
      trailerCount++;
    } else if (type === 'Teaser') {
      if (teaserCount >= 2) continue;
      teaserCount++;
    } else if (type === 'Clip' || type === 'Featurette' || type === 'Behind the Scenes') {
      if (extraCount >= 2) continue;
      extraCount++;
    }

    seenKeys.add(key);
    seenTitles.add(normTitle);
    out.push({
      key,
      name: title,
      type,
      lang: v.lang,
      published_at: v.published_at ? String(v.published_at) : null,
    });
  }

  return out;
}

export class TmdbService {
  private taskState: SyncTaskState = {
    running: false,
    taskType: null,
    stage: '空闲',
    current: 0,
    total: 0,
    startedAt: null,
    finishedAt: null,
    error: null,
  };
  private onMediaSynced: ((mediaId: number) => void) | null = null;
  private onExpandCompleted: ((info: { added: number }) => void) | null = null;
  private onSyncCompleted: ((info: { updated: number }) => void) | null = null;

  constructor(
    private db: CineboxDb,
    private configManager: ConfigManager,
    private quota: QuotaGuard
  ) {}

  setOnMediaSynced(cb: (mediaId: number) => void): void {
    this.onMediaSynced = cb;
  }

  setOnExpandCompleted(cb: (info: { added: number }) => void): void {
    this.onExpandCompleted = cb;
  }

  setOnSyncCompleted(cb: (info: { updated: number }) => void): void {
    this.onSyncCompleted = cb;
  }

  getTaskState(): SyncTaskState {
    return { ...this.taskState };
  }

  private logSync(action: string, status: string, message: string, itemsAdded = 0): void {
    this.db
      .prepare(
        `INSERT INTO sync_logs (action, status, message, items_added) VALUES (?, ?, ?, ?)`
      )
      .run(action, status, message, itemsAdded);
  }

  private isFreshInDb(tmdbId: number, mediaType: MediaType, maxAgeHours: number): boolean {
    const row = this.db
      .prepare(
        `SELECT COALESCE(tmdb_synced_at, updated_at) AS synced_at FROM media_items
         WHERE tmdb_id = ? AND media_type = ? AND NOT (tmdb_id BETWEEN 910001 AND 910099)
         LIMIT 1`
      )
      .get(tmdbId, mediaType) as { synced_at: string } | undefined;
    if (!row?.synced_at) return false;
    const updatedMs = parseSqliteUtcMs(row.synced_at);
    if (!Number.isFinite(updatedMs)) return false;
    return Date.now() - updatedMs < maxAgeHours * 3600 * 1000;
  }

  async request<T>(
    endpoint: string,
    params: Record<string, string | number | undefined> = {},
    overrideKey?: string,
    overrideProxy?: string,
    opts: { interactive?: boolean } = {}
  ): Promise<T> {
    const cfg = this.configManager.get();
    const apiKey = (overrideKey ?? cfg.tmdbApiKey).trim();
    if (!apiKey) {
      throw new Error('尚未配置 TMDB API Key');
    }
    const proxyUrl = overrideProxy ?? cfg.proxyUrl;

    const url = new URL(`${TMDB_BASE}${endpoint}`);
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== '') url.searchParams.set(k, String(v));
    }

    const headers: Record<string, string> = { Accept: 'application/json' };
    if (isBearerToken(apiKey)) {
      headers.Authorization = `Bearer ${apiKey}`;
    } else {
      url.searchParams.set('api_key', apiKey);
    }

    const maxRetries = 2;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      this.quota.consume('tmdb', { interactive: opts.interactive });
      await this.quota.pace('tmdb');

      const res = await fetchExternal(url.toString(), { proxyUrl, headers, timeoutMs: 20000 });
      if (res.status === 429) {
        if (attempt < maxRetries) {
          const retryAfterRaw = Number(res.headers.get('retry-after'));
          const waitSec = Number.isFinite(retryAfterRaw) && retryAfterRaw > 0
            ? Math.max(2, Math.min(30, retryAfterRaw))
            : Math.min(30, 2 * Math.pow(2, attempt));
          await new Promise((resolve) => setTimeout(resolve, waitSec * 1000));
          continue;
        }
        const msg = 'TMDB 429 触发限流，已暂停 15 分钟';
        this.quota.markBlocked('tmdb', 15 * 60 * 1000, msg);
        throw new QuotaLimitError('tmdb', 'COOLDOWN', msg);
      }

      if (res.status === 401 || res.status === 403) {
        const text = await res.text().catch(() => '');
        throw new Error(`TMDB 鉴权失败 (HTTP ${res.status}): ${text.slice(0, 140)}`);
      }

      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`TMDB HTTP ${res.status}: ${text.slice(0, 180)}`);
      }
      return (await res.json()) as T;
    }

    throw new QuotaLimitError('tmdb', 'COOLDOWN', 'TMDB 触发限流保护');
  }

  async testConnection(overrideKey?: string, overrideProxy?: string): Promise<{ ok: boolean; message: string }> {
    try {
      await this.request('/configuration', {}, overrideKey, overrideProxy, { interactive: true });
      return { ok: true, message: 'TMDB 连通正常' };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : String(err) };
    }
  }

  async searchOnline(rawQuery: string): Promise<TmdbSearchResult[]> {
    const parsed = parseExternalSearchInput(rawQuery);
    const existingMap = new Map<string, number>();
    const existingRows = this.db
      .prepare(`SELECT id, tmdb_id, media_type FROM media_items`)
      .all() as { id: number; tmdb_id: number; media_type: string }[];
    for (const r of existingRows) {
      existingMap.set(`${r.media_type}:${r.tmdb_id}`, r.id);
    }

    if (parsed.kind === 'tmdb') {
      const d = await this.request<any>(
        `/${parsed.mediaType}/${parsed.tmdbId}`,
        { language: 'zh-CN' },
        undefined,
        undefined,
        { interactive: true }
      );
      const dateStr = parsed.mediaType === 'movie' ? d.release_date : d.first_air_date;
      return [
        {
          tmdbId: d.id,
          mediaType: parsed.mediaType,
          titleZh: parsed.mediaType === 'movie' ? d.title : d.name,
          titleOriginal: parsed.mediaType === 'movie' ? d.original_title : d.original_name,
          releaseYear: dateStr ? Number(String(dateStr).slice(0, 4)) || null : null,
          overview: d.overview || null,
          ratingTmdb: typeof d.vote_average === 'number' ? Number(d.vote_average.toFixed(1)) : null,
          posterPath: d.poster_path || null,
          alreadyInLibraryId: existingMap.get(`${parsed.mediaType}:${d.id}`) ?? null,
        },
      ];
    }

    if (parsed.kind === 'imdb') {
      const found = await this.request<any>(
        `/find/${parsed.imdbId}`,
        {
          external_source: 'imdb_id',
          language: 'zh-CN',
        },
        undefined,
        undefined,
        { interactive: true }
      );
      const out: TmdbSearchResult[] = [];
      for (const m of found.movie_results ?? []) {
        out.push({
          tmdbId: m.id,
          mediaType: 'movie',
          titleZh: m.title || null,
          titleOriginal: m.original_title || m.title,
          releaseYear: m.release_date ? Number(String(m.release_date).slice(0, 4)) || null : null,
          overview: m.overview || null,
          ratingTmdb: m.vote_average ? Number(m.vote_average.toFixed(1)) : null,
          posterPath: m.poster_path || null,
          alreadyInLibraryId: existingMap.get(`movie:${m.id}`) ?? null,
        });
      }
      for (const t of found.tv_results ?? []) {
        out.push({
          tmdbId: t.id,
          mediaType: 'tv',
          titleZh: t.name || null,
          titleOriginal: t.original_name || t.name,
          releaseYear: t.first_air_date ? Number(String(t.first_air_date).slice(0, 4)) || null : null,
          overview: t.overview || null,
          ratingTmdb: t.vote_average ? Number(t.vote_average.toFixed(1)) : null,
          posterPath: t.poster_path || null,
          alreadyInLibraryId: existingMap.get(`tv:${t.id}`) ?? null,
        });
      }
      return out;
    }

    const res = await this.request<any>(
      '/search/multi',
      {
        query: parsed.query,
        language: 'zh-CN',
        include_adult: 'false',
      },
      undefined,
      undefined,
      { interactive: true }
    );

    return (res.results ?? [])
      .filter((r: any) => r.media_type === 'movie' || r.media_type === 'tv')
      .slice(0, 12)
      .map((r: any) => {
        const isMovie = r.media_type === 'movie';
        const dateStr = isMovie ? r.release_date : r.first_air_date;
        return {
          tmdbId: r.id,
          mediaType: r.media_type as MediaType,
          titleZh: isMovie ? r.title || null : r.name || null,
          titleOriginal: isMovie ? r.original_title || r.title : r.original_name || r.name,
          releaseYear: dateStr ? Number(String(dateStr).slice(0, 4)) || null : null,
          overview: r.overview || null,
          ratingTmdb: r.vote_average ? Number(r.vote_average.toFixed(1)) : null,
          posterPath: r.poster_path || null,
          alreadyInLibraryId: existingMap.get(`${r.media_type}:${r.id}`) ?? null,
        };
      });
  }

  private extractCertification(detail: any, mediaType: MediaType): string | null {
    if (mediaType === 'movie') {
      const results = detail.release_dates?.results ?? [];
      const us = results.find((r: any) => r.iso_3166_1 === 'US');
      const cert = us?.release_dates?.find((d: any) => d.certification)?.certification;
      return cert || null;
    }
    const results = detail.content_ratings?.results ?? [];
    const us = results.find((r: any) => r.iso_3166_1 === 'US');
    return us?.rating || null;
  }

  private pickBestBackdrop(detail: any): string | null {
    const backdrops: any[] = detail.images?.backdrops ?? [];
    const textless = backdrops
      .filter((b) => b.iso_639_1 === null && b.file_path)
      .sort((a, b) => {
        const hdA = (a.width || 0) >= 1920 ? 1 : 0;
        const hdB = (b.width || 0) >= 1920 ? 1 : 0;
        if (hdA !== hdB) return hdB - hdA;
        return (b.vote_average || 0) - (a.vote_average || 0) || (b.width || 0) - (a.width || 0);
      });
    if (textless[0]?.file_path) return textless[0].file_path;
    return detail.backdrop_path || null;
  }

  private pickBestPoster(detail: any): string | null {
    const posters: any[] = detail.images?.posters ?? [];
    const valid = posters.filter((p) => p?.file_path);
    if (valid.length === 0) return null;
    const langRank = (lang: string | null | undefined) => {
      if (lang === 'zh') return 0;
      if (lang === 'en') return 1;
      if (lang === null || lang === undefined) return 2;
      return 3;
    };
    valid.sort((a, b) => {
      const rA = langRank(a.iso_639_1);
      const rB = langRank(b.iso_639_1);
      if (rA !== rB) return rA - rB;
      return (b.vote_average || 0) - (a.vote_average || 0) || (b.vote_count || 0) - (a.vote_count || 0);
    });
    return valid[0].file_path || null;
  }

  private formatEpisodeStatus(detail: any): string | null {
    if (!detail.last_episode_to_air) {
      if (detail.status === 'Ended') return '已完结';
      return null;
    }
    const ep = detail.last_episode_to_air;
    const tag = `S${String(ep.season_number).padStart(2, '0')}E${String(ep.episode_number).padStart(2, '0')}`;
    if (detail.status === 'Ended') return `已完结 · ${tag}`;
    if (detail.status === 'Returning Series') return `更新至 ${tag}`;
    return tag;
  }

  async syncMediaDetail(
    tmdbId: number,
    mediaType: MediaType,
    sourceTag: string,
    opts: { cacheImages?: boolean; interactive?: boolean } = {}
  ): Promise<number> {
    const cfg = this.configManager.get();
    const append =
      mediaType === 'movie'
        ? 'external_ids,credits,videos,watch/providers,recommendations,images,release_dates'
        : 'external_ids,credits,videos,watch/providers,recommendations,images,content_ratings';

    const zh = await this.request<any>(
      `/${mediaType}/${tmdbId}`,
      {
        language: 'zh-CN',
        append_to_response: append,
        include_image_language: 'null,zh,en',
      },
      undefined,
      undefined,
      { interactive: opts.interactive }
    );

    let en: any = null;
    if (zh.original_language !== 'zh') {
      try {
        en = await this.request<any>(
          `/${mediaType}/${tmdbId}`,
          {
            language: 'en-US',
            append_to_response: 'videos',
          },
          undefined,
          undefined,
          { interactive: opts.interactive }
        );
      } catch (err) {
        if (err instanceof QuotaLimitError) throw err;
        en = null;
      }
    }

    const isMovie = mediaType === 'movie';
    const titleZh = (isMovie ? zh.title : zh.name) || null;
    const titleOriginal = (isMovie ? zh.original_title : zh.original_name) || titleZh || `TMDB ${tmdbId}`;
    const releaseDate = (isMovie ? zh.release_date : zh.first_air_date) || null;
    const releaseYear = releaseDate ? Number(String(releaseDate).slice(0, 4)) || null : null;
    const runtimeMinutes = isMovie
      ? zh.runtime || null
      : Array.isArray(zh.episode_run_time) && zh.episode_run_time.length > 0
        ? zh.episode_run_time[0]
        : zh.last_episode_to_air?.runtime || null;
    const certification = this.extractCertification(zh, mediaType);
    const originCountry = Array.isArray(zh.origin_country) && zh.origin_country.length > 0
      ? zh.origin_country[0]
      : Array.isArray(zh.production_countries) && zh.production_countries.length > 0
        ? zh.production_countries[0].iso_3166_1
        : null;
    const episodeStatus = isMovie ? null : this.formatEpisodeStatus(zh);

    const backdropRemote = this.pickBestBackdrop(zh) || en?.backdrop_path || null;
    const posterRemote = zh.poster_path || en?.poster_path || this.pickBestPoster(zh);

    let backdropLocal: string | null = backdropRemote ? getExpectedRelativePath(backdropRemote, 'backdrop') : null;
    let posterLocal: string | null = posterRemote ? getExpectedRelativePath(posterRemote, 'poster') : null;
    let blurhash: string | null = null;
    let dominantColor: string | null = null;

    if (opts.cacheImages) {
      const [bd, ps] = await Promise.all([
        backdropRemote ? cacheRemoteImage(this.configManager.mediaDir, backdropRemote, 'backdrop', cfg.proxyUrl) : null,
        posterRemote ? cacheRemoteImage(this.configManager.mediaDir, posterRemote, 'poster', cfg.proxyUrl) : null,
      ]);
      if (bd) {
        backdropLocal = bd.localPath;
        blurhash = bd.blurhash ?? blurhash;
        dominantColor = bd.dominantColor ?? dominantColor;
      }
      if (ps) {
        posterLocal = ps.localPath;
        blurhash = blurhash ?? ps.blurhash;
        dominantColor = dominantColor ?? ps.dominantColor;
      }
    }

    const genreIds = (zh.genres ?? []).map((g: any) => Number(g.id)).filter(Boolean);
    const normalizedGenres = normalizeTmdbGenres(genreIds, mediaType);

    const studiosSet = new Set<string>();
    if (!isMovie && Array.isArray(zh.networks)) {
      for (const net of zh.networks) {
        if (net?.name && typeof net.name === 'string') studiosSet.add(net.name.trim());
      }
    }
    if (Array.isArray(zh.production_companies)) {
      for (const pc of zh.production_companies) {
        if (pc?.name && typeof pc.name === 'string') studiosSet.add(pc.name.trim());
      }
    }
    const studios = Array.from(studiosSet).slice(0, isMovie ? 3 : 4);

    const providers: { key: string; region: string }[] = [];
    // Include original TV networks first so shows always retain their home platform
    if (!isMovie && Array.isArray(zh.networks)) {
      for (const net of zh.networks) {
        const key = normalizeTmdbNetworkId(Number(net.id));
        if (key) providers.push({ key, region: 'ORIGINAL' });
      }
    }
    const wpResults = zh['watch/providers']?.results ?? {};
    for (const region of cfg.watchRegions) {
      const bucket = wpResults[region];
      const flatrate: any[] = bucket?.flatrate ?? [];
      for (const p of flatrate) {
        const key = normalizeTmdbProviderId(Number(p.provider_id));
        if (key) providers.push({ key, region });
      }
    }

    const prevEpisodeStatus = !isMovie
      ? ((
          this.db
            .prepare(`SELECT episode_status FROM media_items WHERE tmdb_id = ? AND media_type = 'tv' LIMIT 1`)
            .get(tmdbId) as { episode_status: string | null } | undefined
        )?.episode_status ?? null)
      : null;

    const mediaId = withTransaction(this.db, () => {
      this.db
        .prepare(
          `INSERT INTO media_items (
            tmdb_id, media_type, imdb_id, title_zh, title_original, original_language,
            release_year, release_date, runtime_minutes, certification, origin_country, episode_status,
            tagline_zh, tagline_original, overview_zh, overview_original, studios_json,
            rating_tmdb, vote_count, backdrop_path, backdrop_remote, poster_path, poster_remote,
            blurhash, dominant_color, popularity, is_hero_candidate, source_tag, tmdb_synced_at, updated_at
          ) VALUES (
            ?, ?, ?, ?, ?, ?,
            ?, ?, ?, ?, ?, ?,
            ?, ?, ?, ?, ?,
            ?, ?, ?, ?, ?, ?,
            ?, ?, ?, ?, ?, datetime('now'), datetime('now')
          )
          ON CONFLICT(tmdb_id, media_type) DO UPDATE SET
            imdb_id = COALESCE(excluded.imdb_id, media_items.imdb_id),
            title_zh = COALESCE(excluded.title_zh, media_items.title_zh),
            title_original = excluded.title_original,
            original_language = excluded.original_language,
            release_year = excluded.release_year,
            release_date = excluded.release_date,
            runtime_minutes = COALESCE(excluded.runtime_minutes, media_items.runtime_minutes),
            certification = COALESCE(excluded.certification, media_items.certification),
            origin_country = COALESCE(excluded.origin_country, media_items.origin_country),
            episode_status = COALESCE(excluded.episode_status, media_items.episode_status),
            tagline_zh = COALESCE(excluded.tagline_zh, media_items.tagline_zh),
            tagline_original = COALESCE(excluded.tagline_original, media_items.tagline_original),
            overview_zh = COALESCE(excluded.overview_zh, media_items.overview_zh),
            overview_original = COALESCE(excluded.overview_original, media_items.overview_original),
            studios_json = CASE WHEN excluded.studios_json != '[]' THEN excluded.studios_json ELSE media_items.studios_json END,
            rating_tmdb = excluded.rating_tmdb,
            effective_rating = CASE
              WHEN (CASE WHEN media_items.rating_imdb > 0 THEN 1 ELSE 0 END
                  + CASE WHEN media_items.rating_douban > 0 THEN 1 ELSE 0 END
                  + CASE WHEN media_items.rating_letterboxd > 0 THEN 1 ELSE 0 END) > 0
              THEN ROUND(
                (COALESCE(CASE WHEN media_items.rating_imdb > 0 THEN media_items.rating_imdb END, 0)
               + COALESCE(CASE WHEN media_items.rating_douban > 0 THEN media_items.rating_douban END, 0)
               + COALESCE(CASE WHEN media_items.rating_letterboxd > 0 THEN media_items.rating_letterboxd * 2.0 END, 0))
                /
                (CASE WHEN media_items.rating_imdb > 0 THEN 1 ELSE 0 END
               + CASE WHEN media_items.rating_douban > 0 THEN 1 ELSE 0 END
               + CASE WHEN media_items.rating_letterboxd > 0 THEN 1 ELSE 0 END),
                2
              )
              ELSE COALESCE(excluded.rating_tmdb, 0)
            END,
            vote_count = excluded.vote_count,
            backdrop_path = COALESCE(excluded.backdrop_path, media_items.backdrop_path),
            backdrop_remote = COALESCE(excluded.backdrop_remote, media_items.backdrop_remote),
            poster_path = COALESCE(excluded.poster_path, media_items.poster_path),
            poster_remote = COALESCE(excluded.poster_remote, media_items.poster_remote),
            blurhash = COALESCE(excluded.blurhash, media_items.blurhash),
            dominant_color = COALESCE(excluded.dominant_color, media_items.dominant_color),
            popularity = excluded.popularity,
            tmdb_synced_at = datetime('now'),
            updated_at = datetime('now')`
        )
        .run(
          tmdbId,
          mediaType,
          zh.external_ids?.imdb_id || zh.imdb_id || null,
          titleZh,
          titleOriginal,
          zh.original_language || null,
          releaseYear,
          releaseDate,
          runtimeMinutes,
          certification,
          originCountry,
          episodeStatus,
          zh.tagline || null,
          en?.tagline || null,
          zh.overview || null,
          en?.overview || null,
          JSON.stringify(studios),
          typeof zh.vote_average === 'number' ? Number(zh.vote_average.toFixed(1)) : null,
          Number(zh.vote_count || 0),
          backdropLocal,
          backdropRemote,
          posterLocal,
          posterRemote,
          blurhash,
          dominantColor,
          Number(zh.popularity || 0),
          sourceTag === 'trending' && backdropRemote ? 1 : 0,
          sourceTag
        );

      const idRow = this.db
        .prepare(`SELECT id FROM media_items WHERE tmdb_id = ? AND media_type = ?`)
        .get(tmdbId, mediaType) as { id: number };
      const id = idRow.id;

      // Ensure effective_rating is initialized/synced with multi-source blend formula
      this.db
        .prepare(
          `UPDATE media_items
           SET effective_rating = CASE
             WHEN (CASE WHEN rating_imdb > 0 THEN 1 ELSE 0 END
                 + CASE WHEN rating_douban > 0 THEN 1 ELSE 0 END
                 + CASE WHEN rating_letterboxd > 0 THEN 1 ELSE 0 END) > 0
             THEN ROUND(
               (COALESCE(CASE WHEN rating_imdb > 0 THEN rating_imdb END, 0)
              + COALESCE(CASE WHEN rating_douban > 0 THEN rating_douban END, 0)
              + COALESCE(CASE WHEN rating_letterboxd > 0 THEN rating_letterboxd * 2.0 END, 0))
               /
               (CASE WHEN rating_imdb > 0 THEN 1 ELSE 0 END
              + CASE WHEN rating_douban > 0 THEN 1 ELSE 0 END
              + CASE WHEN rating_letterboxd > 0 THEN 1 ELSE 0 END),
               2
             )
             ELSE COALESCE(rating_tmdb, 0)
           END
           WHERE id = ?`
        )
        .run(id);

      // Genres
      this.db.prepare(`DELETE FROM media_genres WHERE media_id = ?`).run(id);
      const insertGenre = this.db.prepare(
        `INSERT OR IGNORE INTO media_genres (media_id, genre_key) VALUES (?, ?)`
      );
      for (const gk of normalizedGenres) insertGenre.run(id, gk);

      // Providers
      this.db.prepare(`DELETE FROM media_providers WHERE media_id = ?`).run(id);
      const insertProvider = this.db.prepare(
        `INSERT OR IGNORE INTO media_providers (media_id, provider_key, region) VALUES (?, ?, ?)`
      );
      for (const p of providers) insertProvider.run(id, p.key, p.region);

      // Credits (top directors/writers/cinematography + top 12 cast)
      this.db.prepare(`DELETE FROM media_credits WHERE media_id = ?`).run(id);
      const upsertPerson = this.db.prepare(
        `INSERT INTO people (tmdb_person_id, name_original, profile_path, profile_remote, known_for_role, updated_at)
         VALUES (?, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(tmdb_person_id) DO UPDATE SET
           name_original = excluded.name_original,
           profile_path = COALESCE(excluded.profile_path, people.profile_path),
           profile_remote = COALESCE(excluded.profile_remote, people.profile_remote)`
      );
      const getPersonId = this.db.prepare(`SELECT id FROM people WHERE tmdb_person_id = ?`);
      const insertCredit = this.db.prepare(
        `INSERT OR IGNORE INTO media_credits (media_id, person_id, role_type, character_name, display_order)
         VALUES (?, ?, ?, ?, ?)`
      );

      const crew: any[] = zh.credits?.crew ?? [];
      let order = 0;
      for (const c of crew) {
        let role: 'director' | 'writer' | 'cinematography' | null = null;
        if (c.job === 'Director') role = 'director';
        else if (c.job === 'Screenplay' || c.job === 'Writer') role = 'writer';
        else if (c.job === 'Director of Photography') role = 'cinematography';
        if (!role) continue;
        const pLocal = c.profile_path ? getExpectedRelativePath(c.profile_path, 'profile') : null;
        upsertPerson.run(c.id, c.name || c.original_name, pLocal, c.profile_path || null, role);
        const pRow = getPersonId.get(c.id) as { id: number };
        insertCredit.run(id, pRow.id, role, c.job || null, order++);
      }

      const cast: any[] = (zh.credits?.cast ?? []).slice(0, 12);
      for (let i = 0; i < cast.length; i++) {
        const c = cast[i];
        const pLocal = c.profile_path ? getExpectedRelativePath(c.profile_path, 'profile') : null;
        upsertPerson.run(c.id, c.name || c.original_name, pLocal, c.profile_path || null, 'cast');
        const pRow = getPersonId.get(c.id) as { id: number };
        insertCredit.run(id, pRow.id, 'cast', c.character || null, i);
      }

      // Videos (replace cleanly with curated zh + en YouTube trailers/teasers)
      const curatedVideos = curateTmdbVideos(zh.videos?.results ?? [], en?.videos?.results ?? []);
      this.db.prepare(`DELETE FROM media_videos WHERE media_id = ?`).run(id);
      const insertVideo = this.db.prepare(
        `INSERT OR IGNORE INTO media_videos (media_id, youtube_key, title, video_type, language, published_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      );
      for (const v of curatedVideos) {
        insertVideo.run(id, v.key, v.name, v.type, v.lang, v.published_at);
      }

      // Recommendations links
      this.db.prepare(`DELETE FROM media_relations WHERE source_media_id = ?`).run(id);
      const recs: any[] = (zh.recommendations?.results ?? []).slice(0, 10);
      const insertRel = this.db.prepare(
        `INSERT OR IGNORE INTO media_relations (source_media_id, target_tmdb_id, target_media_type, target_media_id, relation_type, rank)
         VALUES (?, ?, ?, ?, 'recommended', ?)`
      );
      const findLocal = this.db.prepare(`SELECT id FROM media_items WHERE tmdb_id = ? AND media_type = ?`);
      for (let i = 0; i < recs.length; i++) {
        const r = recs[i];
        const rType = (r.media_type || mediaType) as MediaType;
        if (rType !== 'movie' && rType !== 'tv') continue;
        const local = findLocal.get(r.id, rType) as { id: number } | undefined;
        insertRel.run(id, r.id, rType, local?.id ?? null, i);
      }

      // Backfill reverse relation pointers pointing to this item
      this.db
        .prepare(
          `UPDATE media_relations SET target_media_id = ? WHERE target_tmdb_id = ? AND target_media_type = ?`
        )
        .run(id, tmdbId, mediaType);

      // TV seasons overview
      if (!isMovie && Array.isArray(zh.seasons)) {
        const upsertSeason = this.db.prepare(
          `INSERT INTO tv_seasons (media_id, season_number, name, episode_count, air_date, overview, poster_path, poster_remote, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
           ON CONFLICT(media_id, season_number) DO UPDATE SET
             name = excluded.name,
             episode_count = excluded.episode_count,
             air_date = excluded.air_date,
             overview = COALESCE(excluded.overview, tv_seasons.overview),
             poster_path = COALESCE(excluded.poster_path, tv_seasons.poster_path),
             poster_remote = COALESCE(excluded.poster_remote, tv_seasons.poster_remote),
             episodes_json = CASE WHEN excluded.episode_count != tv_seasons.episode_count THEN NULL ELSE tv_seasons.episodes_json END,
             updated_at = datetime('now')`
        );
        for (const s of zh.seasons) {
          if (s.season_number < 0) continue;
          const spLocal = s.poster_path ? getExpectedRelativePath(s.poster_path, 'poster') : null;
          upsertSeason.run(
            id,
            s.season_number,
            s.name || `第 ${s.season_number} 季`,
            s.episode_count || 0,
            s.air_date || null,
            s.overview || null,
            spLocal,
            s.poster_path || null
          );
        }
        if (
          prevEpisodeStatus &&
          episodeStatus &&
          prevEpisodeStatus !== episodeStatus &&
          typeof zh.last_episode_to_air?.season_number === 'number'
        ) {
          this.db
            .prepare(`UPDATE tv_seasons SET episodes_json = NULL WHERE media_id = ? AND season_number = ?`)
            .run(id, zh.last_episode_to_air.season_number);
        }
      }

      refreshMediaFts(this.db, id);
      return id;
    });

    this.onMediaSynced?.(mediaId);
    return mediaId;
  }

  async syncTvSeason(mediaId: number, seasonNumber: number): Promise<TvEpisode[]> {
    const row = this.db
      .prepare(`SELECT tmdb_id, original_language FROM media_items WHERE id = ? AND media_type = 'tv'`)
      .get(mediaId) as { tmdb_id: number; original_language: string | null } | undefined;
    if (!row) return [];

    const zh = await this.request<any>(
      `/tv/${row.tmdb_id}/season/${seasonNumber}`,
      {
        language: 'zh-CN',
      },
      undefined,
      undefined,
      { interactive: true }
    );

    const zhEpisodes: any[] = Array.isArray(zh.episodes) ? zh.episodes : [];
    const needsEnFallback =
      row.original_language !== 'zh' &&
      zhEpisodes.some(
        (ep) =>
          !ep?.overview ||
          !String(ep.overview).trim() ||
          !ep?.name ||
          /^(第\s*\d+\s*集|Episode\s*\d+)$/i.test(String(ep.name).trim())
      );

    const enMap = new Map<number, any>();
    if (needsEnFallback) {
      try {
        const en = await this.request<any>(
          `/tv/${row.tmdb_id}/season/${seasonNumber}`,
          { language: 'en-US' },
          undefined,
          undefined,
          { interactive: true }
        );
        for (const ep of en.episodes ?? []) {
          if (typeof ep?.episode_number === 'number') enMap.set(ep.episode_number, ep);
        }
      } catch {
        // gracefully keep zh-CN results if en-US fallback fails or hits quota
      }
    }

    const storedEpisodes = zhEpisodes.map((ep: any) => {
      const enEp = enMap.get(ep.episode_number);
      const rawName = String(ep.name ?? '').trim();
      const name =
        (!rawName || /^(第\s*\d+\s*集|Episode\s*\d+)$/i.test(rawName)) && enEp?.name
          ? String(enEp.name).trim()
          : rawName || `第 ${ep.episode_number} 集`;
      const stillRemote: string | null = ep.still_path || enEp?.still_path || null;
      const stillUrl = stillRemote ? `/media/${getExpectedRelativePath(stillRemote, 'still')}` : null;
      const zhOverview = typeof ep.overview === 'string' && ep.overview.trim() ? ep.overview.trim() : null;
      const enOverview = typeof enEp?.overview === 'string' && enEp.overview.trim() ? enEp.overview.trim() : null;

      return {
        episodeNumber: ep.episode_number,
        name,
        airDate: ep.air_date || enEp?.air_date || null,
        runtime: ep.runtime || enEp?.runtime || null,
        overview: zhOverview || enOverview || null,
        stillUrl,
        stillRemote,
        voteAverage: typeof ep.vote_average === 'number' && ep.vote_average > 0 ? Number(ep.vote_average.toFixed(1)) : null,
      };
    });

    this.db
      .prepare(
        `UPDATE tv_seasons SET episodes_json = ?, updated_at = datetime('now')
         WHERE media_id = ? AND season_number = ?`
      )
      .run(JSON.stringify(storedEpisodes), mediaId, seasonNumber);

    return storedEpisodes.map(({ stillRemote: _r, ...rest }) => rest);
  }

  async importFromTmdb(
    tmdbId: number,
    mediaType: MediaType,
    initialStatus?: UserStatus,
    userId?: number | null
  ): Promise<number> {
    const mediaId = await this.syncMediaDetail(tmdbId, mediaType, 'manual', {
      cacheImages: true,
      interactive: true,
    });
    if (initialStatus && userId && Number.isSafeInteger(userId) && userId > 0) {
      this.db
        .prepare(
          `INSERT INTO userdata.user_states (user_id, tmdb_id, media_type, status, watched_at, updated_at)
           VALUES (?, ?, ?, ?, CASE WHEN ? = 'watched' THEN date('now') ELSE NULL END, datetime('now'))
           ON CONFLICT(user_id, tmdb_id, media_type) DO UPDATE SET
             status = excluded.status,
             watched_at = CASE
               WHEN excluded.status = 'watched' AND userdata.user_states.status != 'watched' THEN date('now')
               WHEN excluded.status != 'watched' THEN NULL
               ELSE userdata.user_states.watched_at
             END,
             updated_at = datetime('now')`
        )
        .run(userId, tmdbId, mediaType, initialStatus, initialStatus);
    }
    this.logSync('import', 'ok', `手动入库 ${mediaType}:${tmdbId}`, 1);
    return mediaId;
  }

  /**
   * Backfill studios_json (and original TV network providers) for existing real library items.
   */
  async backfillStudios(limit = 40): Promise<{ updated: number; total: number }> {
    const safeLimit = Math.max(1, Math.min(100, Math.round(limit)));
    const rows = this.db
      .prepare(
        `SELECT id, tmdb_id, media_type FROM media_items
         WHERE studios_json = '[]' AND NOT (tmdb_id BETWEEN 910001 AND 910099)
         LIMIT ?`
      )
      .all(safeLimit) as { id: number; tmdb_id: number; media_type: MediaType }[];

    let updated = 0;
    let quotaStopped = false;
    const updateStudios = this.db.prepare(
      `UPDATE media_items SET studios_json = ?, updated_at = datetime('now') WHERE id = ?`
    );
    const insertProvider = this.db.prepare(
      `INSERT OR IGNORE INTO media_providers (media_id, provider_key, region) VALUES (?, ?, 'ORIGINAL')`
    );

    for (const r of rows) {
      try {
        const d = await this.request<any>(`/${r.media_type}/${r.tmdb_id}`, { language: 'zh-CN' });
        const studiosSet = new Set<string>();
        if (r.media_type === 'tv' && Array.isArray(d.networks)) {
          for (const net of d.networks) {
            if (net?.name && typeof net.name === 'string') studiosSet.add(net.name.trim());
            const pk = normalizeTmdbNetworkId(Number(net?.id));
            if (pk) insertProvider.run(r.id, pk);
          }
        }
        if (Array.isArray(d.production_companies)) {
          for (const pc of d.production_companies) {
            if (pc?.name && typeof pc.name === 'string') studiosSet.add(pc.name.trim());
          }
        }
        const studios = Array.from(studiosSet).slice(0, r.media_type === 'movie' ? 3 : 4);
        if (studios.length > 0) {
          updateStudios.run(JSON.stringify(studios), r.id);
          updated++;
        }
      } catch (err) {
        if (err instanceof QuotaLimitError) {
          quotaStopped = true;
          break;
        }
        // continue on individual failure
      }
    }

    const msg = quotaStopped
      ? `回填出品方/首播台触及配额上限，已安全停止（${updated}/${rows.length}）`
      : `回填出品方/首播台 ${updated}/${rows.length} 部`;
    this.logSync('backfill-studios', 'ok', msg, updated);
    return { updated, total: rows.length };
  }

  async syncPersonFilmography(personId: number): Promise<number> {
    const person = this.db
      .prepare(`SELECT id, tmdb_person_id, name_original FROM people WHERE id = ?`)
      .get(personId) as { id: number; tmdb_person_id: number; name_original: string } | undefined;
    if (!person) throw new Error('影人不存在');

    const detail = await this.request<any>(
      `/person/${person.tmdb_person_id}`,
      {
        language: 'zh-CN',
        append_to_response: 'combined_credits',
      },
      undefined,
      undefined,
      { interactive: true }
    );

    this.db
      .prepare(
        `UPDATE people SET biography = COALESCE(?, biography), birthday = COALESCE(?, birthday),
         place_of_birth = COALESCE(?, place_of_birth), updated_at = datetime('now') WHERE id = ?`
      )
      .run(detail.biography || null, detail.birthday || null, detail.place_of_birth || null, person.id);

    const creditsRaw: any[] = [
      ...(detail.combined_credits?.crew ?? []).filter(
        (c: any) => c.job === 'Director' || c.job === 'Writer' || c.job === 'Screenplay'
      ),
      ...(detail.combined_credits?.cast ?? []),
    ];

    const seen = new Set<string>();
    const picked = creditsRaw
      .filter((c) => (c.media_type === 'movie' || c.media_type === 'tv') && (c.vote_count || 0) >= 80)
      .sort((a, b) => (b.popularity || 0) - (a.popularity || 0))
      .filter((c) => {
        const key = `${c.media_type}:${c.id}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, 10);

    let synced = 0;
    let skippedFresh = 0;
    let quotaStopped = false;
    for (const c of picked) {
      if (this.isFreshInDb(c.id, c.media_type, 168)) {
        skippedFresh++;
        continue;
      }
      try {
        await this.syncMediaDetail(c.id, c.media_type, 'person', { cacheImages: false });
        synced++;
      } catch (err) {
        if (err instanceof QuotaLimitError) {
          quotaStopped = true;
          break;
        }
      }
    }
    const msg = quotaStopped
      ? `同步影人 ${person.name_original} 触及配额上限，已停止（新增 ${synced}，跳过近期 ${skippedFresh}）`
      : `同步影人 ${person.name_original} 代表作（同步 ${synced}，跳过近期 ${skippedFresh}）`;
    this.logSync('person', 'ok', msg, synced);
    return synced;
  }

  startInitLibrary(): boolean {
    if (this.taskState.running) return false;
    void this.runInitLibrary();
    return true;
  }

  private async runInitLibrary(): Promise<void> {
    this.taskState = {
      running: true,
      taskType: 'init',
      stage: '拉取热门榜单...',
      current: 0,
      total: 1,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      error: null,
    };

    try {
      const trendMovie = await this.request<any>('/trending/movie/week', { language: 'zh-CN' });
      const trendTv = await this.request<any>('/trending/tv/week', { language: 'zh-CN' });
      const topMovie = await this.request<any>('/movie/top_rated', { language: 'zh-CN', page: 1 });
      const topTv = await this.request<any>('/tv/top_rated', { language: 'zh-CN', page: 1 });

      const targets: { tmdbId: number; mediaType: MediaType; sourceTag: string; cacheImages: boolean }[] = [];
      const seen = new Set<string>();
      const push = (id: number, type: MediaType, tag: string, cache: boolean) => {
        const key = `${type}:${id}`;
        if (seen.has(key)) return;
        seen.add(key);
        targets.push({ tmdbId: id, mediaType: type, sourceTag: tag, cacheImages: cache });
      };

      (trendMovie.results ?? []).slice(0, 16).forEach((r: any, idx: number) => push(r.id, 'movie', 'trending', idx < 8));
      (trendTv.results ?? []).slice(0, 14).forEach((r: any, idx: number) => push(r.id, 'tv', 'trending', idx < 6));
      (topMovie.results ?? []).slice(0, 16).forEach((r: any) => push(r.id, 'movie', 'archaeology', false));
      (topTv.results ?? []).slice(0, 12).forEach((r: any) => push(r.id, 'tv', 'archaeology', false));

      this.taskState.total = targets.length;
      let added = 0;
      let skipped = 0;
      let quotaMessage: string | null = null;

      for (let i = 0; i < targets.length; i++) {
        const t = targets[i];
        this.taskState.current = i + 1;
        if (this.isFreshInDb(t.tmdbId, t.mediaType, 168)) {
          skipped++;
          this.taskState.stage = `跳过近期已同步 ${i + 1}/${targets.length}`;
          continue;
        }
        this.taskState.stage = `同步 ${i + 1}/${targets.length} (${t.mediaType}:${t.tmdbId})`;
        try {
          await this.syncMediaDetail(t.tmdbId, t.mediaType, t.sourceTag, { cacheImages: t.cacheImages });
          added++;
        } catch (err) {
          if (err instanceof QuotaLimitError) {
            quotaMessage = `触及今日 TMDB 安全配额上限，已安全停止（同步 ${added} 部）`;
            break;
          }
          // continue on single item failure
        }
      }

      const stage = quotaMessage
        ? quotaMessage
        : `完成，共同步 ${added} 部影视${skipped > 0 ? `（跳过近期 ${skipped}）` : ''}`;
      this.taskState = {
        ...this.taskState,
        running: false,
        stage,
        finishedAt: new Date().toISOString(),
        error: quotaMessage,
      };
      this.logSync('init', 'ok', stage, added);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.taskState = {
        ...this.taskState,
        running: false,
        stage: '同步失败',
        finishedAt: new Date().toISOString(),
        error: msg,
      };
      this.logSync('init', 'error', msg, 0);
    }
  }

  startDailySync(force = false): { started: boolean; reason?: string } {
    if (this.taskState.running) {
      return { started: false, reason: '已有同步任务正在运行' };
    }
    if (!this.quota.isAvailable('tmdb', 3)) {
      const snap = this.quota.getSnapshot('tmdb');
      return {
        started: false,
        reason: snap.blockedUntil
          ? `TMDB 处于限流冷静期（${snap.lastError || '请稍后再试'}）`
          : `今日 TMDB 配额不足（${snap.used}/${snap.limit}）`,
      };
    }

    const minInterval = this.configManager.get().limits.syncMinIntervalMinutes;
    if (!force && minInterval > 0) {
      const last = this.db
        .prepare(`SELECT created_at FROM sync_logs WHERE action = 'sync' AND status = 'ok' ORDER BY id DESC LIMIT 1`)
        .get() as { created_at: string } | undefined;
      if (last?.created_at) {
        const elapsedMin = (Date.now() - parseSqliteUtcMs(last.created_at)) / 60000;
        if (elapsedMin >= 0 && elapsedMin < minInterval) {
          const remain = Math.max(1, Math.ceil(minInterval - elapsedMin));
          return {
            started: false,
            reason: `距上次增量同步不足 ${minInterval} 分钟（请在约 ${remain} 分钟后再试）`,
          };
        }
      }
    }

    void this.runDailySync({ force });
    return { started: true };
  }

  hasSyncedToday(): boolean {
    const row = this.db
      .prepare(
        `SELECT 1 FROM sync_logs
         WHERE action = 'sync' AND status = 'ok'
           AND date(created_at, 'localtime') = date('now', 'localtime')
         LIMIT 1`
      )
      .get();
    return Boolean(row);
  }

  hasFreshnessRefreshedToday(): boolean {
    const row = this.db
      .prepare(
        `SELECT 1 FROM sync_logs
         WHERE action = 'freshness' AND status = 'ok'
           AND date(created_at, 'localtime') = date('now', 'localtime')
         LIMIT 1`
      )
      .get();
    return Boolean(row);
  }

  selectStaleRefreshTargets(
    limit = STALE_REFRESH_MAX_PER_DAY,
    today = getLocalDateString(),
    excludeKeys: Set<string> = new Set()
  ): StaleRefreshTarget[] {
    const safeLimit = Math.max(0, Math.min(STALE_REFRESH_MAX_PER_DAY, Math.round(limit)));
    if (safeLimit === 0) return [];

    const selected: StaleRefreshTarget[] = [];
    const seen = new Set<string>(excludeKeys);

    const pushRows = (
      rows: { id: number; tmdb_id: number; media_type: MediaType; source_tag: string | null }[],
      reason: StaleRefreshTarget['reason']
    ) => {
      for (const r of rows) {
        if (selected.length >= safeLimit) break;
        const key = `${r.media_type}:${r.tmdb_id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        selected.push({
          id: r.id,
          tmdbId: r.tmdb_id,
          mediaType: r.media_type,
          sourceTag: r.source_tag,
          reason,
        });
      }
    };

    const baseWhere = `NOT (tmdb_id BETWEEN 910001 AND 910099)`;
    const orderSql = `ORDER BY COALESCE(tmdb_synced_at, updated_at) ASC, id ASC LIMIT ?`;

    // Bucket 1: Release transition (upcoming within 7d or released within 180d still missing scores / synced before release)
    if (selected.length < safeLimit) {
      const b1 = this.db
        .prepare(
          `SELECT id, tmdb_id, media_type, source_tag FROM media_items
           WHERE ${baseWhere}
             AND release_date IS NOT NULL AND release_date != ''
             AND release_date <= date(?, '+7 days')
             AND release_date >= date(?, '-180 days')
             AND COALESCE(tmdb_synced_at, updated_at) <= datetime('now', '-3 days')
             AND (
               date(COALESCE(tmdb_synced_at, updated_at)) < release_date
               OR (release_date <= ? AND (rating_tmdb IS NULL OR rating_tmdb = 0 OR vote_count = 0))
             )
           ${orderSql}`
        )
        .all(today, today, today, safeLimit) as {
        id: number;
        tmdb_id: number;
        media_type: MediaType;
        source_tag: string | null;
      }[];
      pushRows(b1, 'release_transition');
    }

    // Bucket 2: Ongoing TV series (returning or recent TV without episode status)
    if (selected.length < safeLimit) {
      const b2 = this.db
        .prepare(
          `SELECT id, tmdb_id, media_type, source_tag FROM media_items
           WHERE ${baseWhere}
             AND media_type = 'tv'
             AND COALESCE(tmdb_synced_at, updated_at) <= datetime('now', '-7 days')
             AND (
               episode_status LIKE '更新至%'
               OR (
                 episode_status IS NULL
                 AND release_date IS NOT NULL AND release_date != ''
                 AND release_date <= ?
                 AND release_date >= date(?, '-365 days')
               )
             )
           ${orderSql}`
        )
        .all(today, today, safeLimit - selected.length + seen.size) as {
        id: number;
        tmdb_id: number;
        media_type: MediaType;
        source_tag: string | null;
      }[];
      pushRows(b2, 'ongoing_tv');
    }

    // Bucket 3: Recent movies (<= 180d) missing streaming providers
    if (selected.length < safeLimit) {
      const b3 = this.db
        .prepare(
          `SELECT id, tmdb_id, media_type, source_tag FROM media_items
           WHERE ${baseWhere}
             AND media_type = 'movie'
             AND release_date IS NOT NULL AND release_date != ''
             AND release_date <= ?
             AND release_date >= date(?, '-180 days')
             AND COALESCE(tmdb_synced_at, updated_at) <= datetime('now', '-14 days')
             AND NOT EXISTS (SELECT 1 FROM media_providers mp WHERE mp.media_id = media_items.id)
           ${orderSql}`
        )
        .all(today, today, safeLimit - selected.length + seen.size) as {
        id: number;
        tmdb_id: number;
        media_type: MediaType;
        source_tag: string | null;
      }[];
      pushRows(b3, 'missing_providers');
    }

    // Bucket 4: Far-future upcoming titles (monthly check for rescheduled release dates)
    if (selected.length < safeLimit) {
      const b4 = this.db
        .prepare(
          `SELECT id, tmdb_id, media_type, source_tag FROM media_items
           WHERE ${baseWhere}
             AND release_date IS NOT NULL AND release_date != ''
             AND release_date > date(?, '+7 days')
             AND COALESCE(tmdb_synced_at, updated_at) <= datetime('now', '-30 days')
           ${orderSql}`
        )
        .all(today, safeLimit - selected.length + seen.size) as {
        id: number;
        tmdb_id: number;
        media_type: MediaType;
        source_tag: string | null;
      }[];
      pushRows(b4, 'upcoming_reschedule');
    }

    return selected;
  }

  async runFreshnessPass(
    opts: { limit?: number; today?: string; excludeKeys?: Set<string>; force?: boolean } = {}
  ): Promise<{ refreshed: number; skippedReason?: string }> {
    if (!this.configManager.get().tmdbApiKey) {
      return { refreshed: 0, skippedReason: 'no_api_key' };
    }
    if (!opts.force && this.hasFreshnessRefreshedToday()) {
      return { refreshed: 0, skippedReason: 'already_refreshed_today' };
    }
    if (!this.quota.isAvailable('tmdb', STALE_REFRESH_QUOTA_RESERVE)) {
      return { refreshed: 0, skippedReason: 'quota_reserve' };
    }

    const targets = this.selectStaleRefreshTargets(
      Math.min(opts.limit ?? STALE_REFRESH_MAX_PER_DAY, STALE_REFRESH_MAX_PER_DAY),
      opts.today ?? getLocalDateString(),
      opts.excludeKeys ?? new Set()
    );

    let refreshed = 0;
    let quotaStopped = false;

    for (let i = 0; i < targets.length; i++) {
      if (!this.quota.isAvailable('tmdb', STALE_REFRESH_QUOTA_RESERVE)) {
        quotaStopped = true;
        break;
      }
      const t = targets[i];
      if (this.taskState.running) {
        this.taskState.stage = `状态保鲜 ${i + 1}/${targets.length}`;
      }
      try {
        await this.syncMediaDetail(t.tmdbId, t.mediaType, t.sourceTag || 'trending', {
          cacheImages: false,
        });
        refreshed++;
      } catch (err) {
        if (err instanceof QuotaLimitError) {
          quotaStopped = true;
          break;
        }
        // skip individual item errors
      }
    }

    if (!quotaStopped) {
      const msg =
        targets.length === 0
          ? '状态保鲜巡检完成（今日无待更新项）'
          : `状态保鲜巡检完成（更新 ${refreshed}/${targets.length} 部）`;
      this.logSync('freshness', 'ok', msg, refreshed);
    } else {
      this.logSync('freshness', 'ok', `状态保鲜触及配额保底线，已安全停止（更新 ${refreshed} 部）`, refreshed);
    }

    return { refreshed, skippedReason: quotaStopped ? 'quota_reserve' : undefined };
  }

  async runDailySync(opts: { force?: boolean } = {}): Promise<void> {
    if (!this.configManager.get().tmdbApiKey) return;
    if (this.taskState.running) return;
    if (!opts.force && this.hasSyncedToday()) return;

    this.taskState = {
      running: true,
      taskType: 'sync',
      stage: '增量追新与追更检测...',
      current: 0,
      total: 1,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      error: null,
    };

    try {
      const watchingRows = this.db
        .prepare(
          `SELECT DISTINCT tmdb_id, media_type FROM userdata.user_states
           WHERE status = 'watching' AND media_type = 'tv'`
        )
        .all() as { tmdb_id: number; media_type: MediaType }[];

      const trendM = await this.request<any>('/trending/movie/day', { language: 'zh-CN' });
      const trendT = await this.request<any>('/trending/tv/day', { language: 'zh-CN' });
      const arch = await this.request<any>('/discover/movie', {
        language: 'zh-CN',
        'vote_average.gte': 7.8,
        'vote_count.gte': 800,
        'primary_release_date.lte': '2023-12-31',
        sort_by: 'popularity.desc',
        page: Math.floor(Math.random() * 5) + 1,
      });

      const targets: { id: number; type: MediaType; tag: string; maxAgeHours: number }[] = [
        ...watchingRows.map((w) => ({ id: w.tmdb_id, type: w.media_type, tag: 'trending', maxAgeHours: 12 })),
        ...(trendM.results ?? []).slice(0, 6).map((r: any) => ({ id: r.id, type: 'movie' as const, tag: 'trending', maxAgeHours: 24 })),
        ...(trendT.results ?? []).slice(0, 6).map((r: any) => ({ id: r.id, type: 'tv' as const, tag: 'trending', maxAgeHours: 24 })),
        ...(arch.results ?? []).slice(0, 5).map((r: any) => ({ id: r.id, type: 'movie' as const, tag: 'archaeology', maxAgeHours: 24 })),
      ];

      this.taskState.total = targets.length;
      let added = 0;
      let skipped = 0;
      let quotaMessage: string | null = null;
      const syncedKeys = new Set<string>();

      for (let i = 0; i < targets.length; i++) {
        const t = targets[i];
        this.taskState.current = i + 1;
        if (this.isFreshInDb(t.id, t.type, t.maxAgeHours)) {
          skipped++;
          syncedKeys.add(`${t.type}:${t.id}`);
          this.taskState.stage = `跳过近期已同步 ${i + 1}/${targets.length}`;
          continue;
        }
        this.taskState.stage = `增量更新 ${i + 1}/${targets.length}`;
        try {
          await this.syncMediaDetail(t.id, t.type, t.tag, { cacheImages: i < 8 });
          syncedKeys.add(`${t.type}:${t.id}`);
          added++;
        } catch (err) {
          if (err instanceof QuotaLimitError) {
            quotaMessage = `触及今日 TMDB 安全配额上限，已安全停止（同步 ${added} 部）`;
            break;
          }
          // skip individual failures
        }
      }

      let freshnessRefreshed = 0;
      if (!quotaMessage) {
        const fresh = await this.runFreshnessPass({
          excludeKeys: syncedKeys,
          force: opts.force,
        });
        freshnessRefreshed = fresh.refreshed;
      }

      const totalUpdated = added + freshnessRefreshed;
      const freshnessNote = freshnessRefreshed > 0 ? `，保鲜 ${freshnessRefreshed} 部` : '';
      const stage = quotaMessage
        ? quotaMessage
        : `增量同步完成（${added} 部${freshnessNote}${skipped > 0 ? `，跳过近期 ${skipped}` : ''}）`;
      this.taskState = {
        ...this.taskState,
        running: false,
        stage,
        finishedAt: new Date().toISOString(),
        error: quotaMessage,
      };
      this.logSync('sync', 'ok', stage, totalUpdated);
      if (totalUpdated > 0) {
        try {
          this.onSyncCompleted?.({ updated: totalUpdated });
        } catch {
          // ignore callback errors
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.taskState = {
        ...this.taskState,
        running: false,
        stage: '增量同步失败',
        finishedAt: new Date().toISOString(),
        error: msg,
      };
      this.logSync('sync', 'error', msg, 0);
    }
  }

  private getOrderedTracks(preferredTrackKey?: string): ExpandTrack[] {
    const cursorRows = this.db
      .prepare(`SELECT track_key, last_run_at FROM expand_cursors`)
      .all() as { track_key: string; last_run_at: string | null }[];
    const lastRunMap = new Map(cursorRows.map((r) => [r.track_key, r.last_run_at]));

    const ordered = [...EXPAND_TRACKS].sort((a, b) => {
      const la = lastRunMap.get(a.key) ?? null;
      const lb = lastRunMap.get(b.key) ?? null;
      if (!la && lb) return -1;
      if (la && !lb) return 1;
      if (!la && !lb) return 0;
      return la! < lb! ? -1 : la! > lb! ? 1 : 0;
    });

    if (preferredTrackKey) {
      const idx = ordered.findIndex((t) => t.key === preferredTrackKey);
      if (idx > 0) {
        const [picked] = ordered.splice(idx, 1);
        ordered.unshift(picked);
      }
    }
    return ordered;
  }

  selectMissingAwardMediaTargets(limit: number): AwardExpandTarget[] {
    const safeLimit = Math.max(0, Math.round(limit));
    if (safeLimit === 0) return [];
    const rows = this.db
      .prepare(
        `SELECT
           ma.tmdb_id,
           ma.media_type,
           MIN(CASE ma.award_body
             WHEN 'oscars' THEN 0
             WHEN 'golden_globes' THEN 1
             WHEN 'emmys' THEN 2
             ELSE 3
           END) AS body_rank,
           MAX(ma.is_winner) AS has_win,
           MAX(ma.ceremony_year) AS latest_year,
           COUNT(*) AS award_rows
         FROM media_awards ma
         LEFT JOIN media_items m
           ON m.tmdb_id = ma.tmdb_id AND m.media_type = ma.media_type
         WHERE ma.award_body IN ('oscars', 'golden_globes', 'emmys')
           AND ma.tmdb_id IS NOT NULL AND ma.tmdb_id > 0
           AND m.id IS NULL
         GROUP BY ma.tmdb_id, ma.media_type
         ORDER BY has_win DESC, body_rank ASC, latest_year DESC, award_rows DESC, ma.tmdb_id ASC
         LIMIT ?`
      )
      .all(safeLimit) as {
      tmdb_id: number;
      media_type: MediaType;
      body_rank: number;
      has_win: number;
      latest_year: number;
      award_rows: number;
    }[];

    return rows.map((r) => ({
      tmdbId: Number(r.tmdb_id),
      mediaType: r.media_type === 'tv' ? 'tv' : 'movie',
      awardBody: r.body_rank === 0 ? 'oscars' : r.body_rank === 1 ? 'golden_globes' : 'emmys',
      hasWin: Boolean(r.has_win),
      latestYear: Number(r.latest_year || 0),
      awardRows: Number(r.award_rows || 0),
    }));
  }

  selectUnboundAwardMediaTargets(limit: number): {
    awardBody: AwardBody;
    mediaType: MediaType;
    imdbId: string | null;
    filmTitleEn: string | null;
    filmTitleZh: string | null;
    ceremonyYear: number;
    hasWin: boolean;
  }[] {
    const safeLimit = Math.max(0, Math.round(limit));
    if (safeLimit === 0) return [];
    const rows = this.db
      .prepare(
        `SELECT
           MIN(CASE ma.award_body
             WHEN 'oscars' THEN 0
             WHEN 'golden_globes' THEN 1
             WHEN 'emmys' THEN 2
             ELSE 3
           END) AS body_rank,
           ma.media_type,
           MAX(ma.imdb_id) AS imdb_id,
           MAX(ma.film_title_en) AS film_title_en,
           MAX(ma.film_title_zh) AS film_title_zh,
           MAX(ma.ceremony_year) AS ceremony_year,
           MAX(ma.is_winner) AS has_win,
           COUNT(*) AS award_rows
         FROM media_awards ma
         WHERE ma.award_body IN ('oscars', 'golden_globes', 'emmys')
           AND ma.tmdb_id IS NULL
           AND (
             (ma.imdb_id IS NOT NULL AND TRIM(ma.imdb_id) != '')
             OR (ma.film_title_en IS NOT NULL AND TRIM(ma.film_title_en) != '')
           )
         GROUP BY ma.media_type, COALESCE(NULLIF(LOWER(TRIM(ma.imdb_id)), ''), LOWER(TRIM(ma.film_title_en)))
         ORDER BY has_win DESC, (CASE WHEN MAX(ma.imdb_id) IS NOT NULL THEN 0 ELSE 1 END) ASC, body_rank ASC, ceremony_year DESC, award_rows DESC
         LIMIT ?`
      )
      .all(safeLimit) as {
      body_rank: number;
      media_type: MediaType;
      imdb_id: string | null;
      film_title_en: string | null;
      film_title_zh: string | null;
      ceremony_year: number;
      has_win: number;
    }[];

    return rows.map((r) => ({
      awardBody: r.body_rank === 0 ? 'oscars' : r.body_rank === 1 ? 'golden_globes' : 'emmys',
      mediaType: r.media_type === 'tv' ? 'tv' : 'movie',
      imdbId: r.imdb_id?.trim().toLowerCase() || null,
      filmTitleEn: r.film_title_en?.trim() || null,
      filmTitleZh: r.film_title_zh?.trim() || null,
      ceremonyYear: Number(r.ceremony_year || 0),
      hasWin: Boolean(r.has_win),
    }));
  }

  private async resolveUnboundAwardTmdbId(target: {
    mediaType: MediaType;
    imdbId: string | null;
    filmTitleEn: string | null;
    ceremonyYear: number;
  }): Promise<{ tmdbId: number; mediaType: MediaType } | null> {
    if (target.imdbId && /^tt\d+$/i.test(target.imdbId)) {
      const found = await this.request<any>(`/find/${target.imdbId}`, {
        external_source: 'imdb_id',
        language: 'zh-CN',
      });
      if (target.mediaType === 'tv') {
        const tvHit = (found.tv_results ?? []).find((x: any) => {
          const y = x.first_air_date ? Number(String(x.first_air_date).slice(0, 4)) : 0;
          return !y || !target.ceremonyYear || y <= target.ceremonyYear + 1;
        });
        if (tvHit?.id) return { tmdbId: Number(tvHit.id), mediaType: 'tv' };
      }
      const movieHit = (found.movie_results ?? []).find((x: any) => {
        const y = x.release_date ? Number(String(x.release_date).slice(0, 4)) : 0;
        return !y || !target.ceremonyYear || y <= target.ceremonyYear + 1;
      });
      if (movieHit?.id) return { tmdbId: Number(movieHit.id), mediaType: 'movie' };
      return null;
    }

    if (!target.filmTitleEn) return null;
    if (target.mediaType === 'tv') {
      const sr = await this.request<any>('/search/tv', {
        query: target.filmTitleEn,
        language: 'en-US',
      });
      const normTitle = target.filmTitleEn.trim().toLowerCase().replace(/\s+/g, ' ');
      const candidates = (sr.results ?? []).filter((r: any) => {
        const y = r.first_air_date ? Number(String(r.first_air_date).slice(0, 4)) : 0;
        return !y || !target.ceremonyYear || y <= target.ceremonyYear + 1;
      });
      const exact = candidates.find(
        (r: any) =>
          (r.name || '').trim().toLowerCase().replace(/\s+/g, ' ') === normTitle ||
          (r.original_name || '').trim().toLowerCase().replace(/\s+/g, ' ') === normTitle
      );
      if (exact?.id) return { tmdbId: Number(exact.id), mediaType: 'tv' };
      return null;
    }

    const sr = await this.request<any>('/search/movie', {
      query: target.filmTitleEn,
      language: 'en-US',
      ...(target.ceremonyYear >= 1920 ? { year: target.ceremonyYear - 1 } : {}),
    });
    const normTitle = target.filmTitleEn.trim().toLowerCase().replace(/\s+/g, ' ');
    let match = (sr.results ?? []).find((r: any) => {
      const y = r.release_date ? Number(String(r.release_date).slice(0, 4)) : 0;
      const titleOk =
        (r.title || '').trim().toLowerCase().replace(/\s+/g, ' ') === normTitle ||
        (r.original_title || '').trim().toLowerCase().replace(/\s+/g, ' ') === normTitle;
      return titleOk && (!y || !target.ceremonyYear || y <= target.ceremonyYear + 1);
    });
    if (!match && target.ceremonyYear >= 1920) {
      const sr2 = await this.request<any>('/search/movie', {
        query: target.filmTitleEn,
        language: 'en-US',
      });
      match = (sr2.results ?? []).find((r: any) => {
        const y = r.release_date ? Number(String(r.release_date).slice(0, 4)) : 0;
        const titleOk =
          (r.title || '').trim().toLowerCase().replace(/\s+/g, ' ') === normTitle ||
          (r.original_title || '').trim().toLowerCase().replace(/\s+/g, ' ') === normTitle;
        return titleOk && y > 0 && Math.abs(y - target.ceremonyYear) <= 2;
      });
    }
    return match?.id ? { tmdbId: Number(match.id), mediaType: 'movie' } : null;
  }

  getPendingAwardMediaCounts(): Record<'oscars' | 'golden_globes' | 'emmys', number> {
    const counts: Record<'oscars' | 'golden_globes' | 'emmys', number> = {
      oscars: 0,
      golden_globes: 0,
      emmys: 0,
    };
    const rows = this.db
      .prepare(
        `SELECT ma.award_body, COUNT(DISTINCT ma.tmdb_id || ':' || ma.media_type) AS cnt
         FROM media_awards ma
         LEFT JOIN media_items m
           ON m.tmdb_id = ma.tmdb_id AND m.media_type = ma.media_type
         WHERE ma.award_body IN ('oscars', 'golden_globes', 'emmys')
           AND ma.tmdb_id IS NOT NULL AND ma.tmdb_id > 0
           AND m.id IS NULL
         GROUP BY ma.award_body`
      )
      .all() as { award_body: AwardBody; cnt: number }[];

    for (const r of rows) {
      if (r.award_body === 'oscars' || r.award_body === 'golden_globes' || r.award_body === 'emmys') {
        counts[r.award_body] = Number(r.cnt || 0);
      }
    }
    return counts;
  }

  getPendingUnboundAwardCount(): number {
    const row = this.db
      .prepare(
        `SELECT COUNT(DISTINCT ma.media_type || ':' || LOWER(TRIM(ma.imdb_id))) AS cnt
         FROM media_awards ma
         WHERE ma.award_body IN ('oscars', 'golden_globes', 'emmys')
           AND ma.tmdb_id IS NULL
           AND ma.imdb_id IS NOT NULL AND TRIM(ma.imdb_id) != ''`
      )
      .get() as { cnt: number };
    return Number(row.cnt || 0);
  }

  hasPendingAwardMedia(): boolean {
    const counts = this.getPendingAwardMediaCounts();
    return counts.oscars + counts.golden_globes + counts.emmys > 0 || this.getPendingUnboundAwardCount() > 0;
  }

  getExpandSummary(): ExpandSummary {
    const pendingCounts = this.getPendingAwardMediaCounts();
    const totalPending = pendingCounts.oscars + pendingCounts.golden_globes + pendingCounts.emmys;
    const firstPending = AWARD_EXPAND_PRIORITY.find((b) => pendingCounts[b] > 0) ?? null;
    const currentReal = this.getRealMediaCount();
    const maxLib = this.configManager.get().limits.maxLibraryItems;
    const lastLog = this.db
      .prepare(`SELECT created_at FROM sync_logs WHERE action = 'expand' AND status = 'ok' ORDER BY id DESC LIMIT 1`)
      .get() as { created_at: string } | undefined;

    if (currentReal >= maxLib && firstPending) {
      return {
        nextTrackKey: `awards_${firstPending}`,
        nextTrackLabel: `剩余额度补齐 · ${getAwardBodyMeta(firstPending).nameZh}（三大奖共待补 ${totalPending} 部）`,
        totalTracks: EXPAND_TRACKS.length,
        lastExpandedAt: lastLog?.created_at ?? null,
      };
    }

    const nextTrack = this.getOrderedTracks()[0] ?? EXPAND_TRACKS[0];
    const awardNote =
      totalPending > 0 ? ` · 剩余额度补齐三大奖 ${totalPending} 部` : '';
    return {
      nextTrackKey: nextTrack.key,
      nextTrackLabel: `${nextTrack.label}${awardNote}`,
      totalTracks: EXPAND_TRACKS.length,
      lastExpandedAt: lastLog?.created_at ?? null,
    };
  }

  getRealMediaCount(): number {
    const row = this.db
      .prepare(`SELECT COUNT(*) AS cnt FROM media_items WHERE NOT (tmdb_id BETWEEN 910001 AND 910099)`)
      .get() as { cnt: number };
    return Number(row.cnt || 0);
  }

  hasExpandedToday(): boolean {
    const row = this.db
      .prepare(
        `SELECT 1 FROM sync_logs
         WHERE action = 'expand' AND status = 'ok'
           AND date(created_at, 'localtime') = date('now', 'localtime')
         LIMIT 1`
      )
      .get();
    return Boolean(row);
  }

  startExpandLibrary(opts: { limit?: number; trackKey?: string } = {}): {
    started: boolean;
    reason?: string;
    trackLabel?: string;
  } {
    if (this.taskState.running) {
      return { started: false, reason: '已有同步或扩库任务正在运行' };
    }
    const snap = this.quota.getSnapshot('tmdb');
    if (snap.blockedUntil) {
      return {
        started: false,
        reason: `TMDB 处于限流冷静期（${snap.lastError || '请稍后再试'}）`,
      };
    }
    if (!this.quota.isAvailable('tmdb', 4)) {
      return {
        started: false,
        reason: `今日 TMDB 配额不足（${snap.used}/${snap.limit}）`,
      };
    }

    const limits = this.configManager.get().limits;
    const currentReal = this.getRealMediaCount();
    const pendingCounts = this.getPendingAwardMediaCounts();
    const firstPendingBody = AWARD_EXPAND_PRIORITY.find((b) => pendingCounts[b] > 0) ?? null;
    const hasPendingAwards = Boolean(firstPendingBody) || this.getPendingUnboundAwardCount() > 0;
    const remainingCap = Math.max(0, limits.maxLibraryItems - currentReal);
    const awardsOnly = remainingCap <= 0 && hasPendingAwards && !opts.trackKey;

    if (remainingCap <= 0 && !awardsOnly) {
      return {
        started: false,
        reason: `片库已达到目标上限（${currentReal}/${limits.maxLibraryItems}），已自动进入日常追新维护期`,
      };
    }
    if (awardsOnly && snap.remaining <= AWARDS_EXPAND_QUOTA_RESERVE) {
      return {
        started: false,
        reason: `今日 TMDB 剩余配额已进入预留区（剩余 ${snap.remaining} / 预留 ${AWARDS_EXPAND_QUOTA_RESERVE}），明日继续补齐三大奖`,
      };
    }

    const defaultLimit = limits.expandBatchSize;
    const rawLimit = opts.limit ?? defaultLimit;
    const requestedLimit = Math.max(10, Math.min(300, Math.round(Number(rawLimit) || defaultLimit)));
    const genericTargetLimit = Math.min(remainingCap, requestedLimit);
    const nextTrack = this.getOrderedTracks(opts.trackKey)[0];
    const trackLabel = awardsOnly
      ? `剩余额度补齐 · ${firstPendingBody ? getAwardBodyMeta(firstPendingBody).nameZh : '三大奖历史'}`
      : nextTrack.label;

    void this.runExpandLibrary(genericTargetLimit, opts.trackKey);
    return { started: true, trackLabel };
  }

  async enrichPersonProfile(personId: number): Promise<boolean> {
    if (!this.configManager.get().tmdbApiKey) return false;
    const row = this.db
      .prepare(`SELECT id, tmdb_person_id, name_zh, name_original, biography, birthday, place_of_birth FROM people WHERE id = ?`)
      .get(personId) as
      | {
          id: number;
          tmdb_person_id: number;
          name_zh: string | null;
          name_original: string;
          biography: string | null;
          birthday: string | null;
          place_of_birth: string | null;
        }
      | undefined;
    if (!row) return false;

    const zh = await this.request<any>(`/person/${row.tmdb_person_id}`, { language: 'zh-CN' });
    let bio = typeof zh.biography === 'string' && zh.biography.trim() ? zh.biography.trim() : null;
    let birthday = typeof zh.birthday === 'string' && zh.birthday.trim() ? zh.birthday.trim() : null;
    let place = typeof zh.place_of_birth === 'string' && zh.place_of_birth.trim() ? zh.place_of_birth.trim() : null;
    let nameZh: string | null = row.name_zh;

    const akaList: string[] = Array.isArray(zh.also_known_as) ? zh.also_known_as : [];
    const cjkRe = /[\u4e00-\u9fff]/;
    if (!nameZh) {
      if (typeof zh.name === 'string' && cjkRe.test(zh.name)) nameZh = zh.name.trim();
      else {
        const hit = akaList.find((n) => typeof n === 'string' && cjkRe.test(n) && n.length <= 24);
        if (hit) nameZh = hit.trim();
      }
    }

    if (!bio) {
      try {
        const en = await this.request<any>(`/person/${row.tmdb_person_id}`, { language: 'en-US' });
        if (typeof en.biography === 'string' && en.biography.trim()) bio = en.biography.trim();
        if (!birthday && typeof en.birthday === 'string' && en.birthday.trim()) birthday = en.birthday.trim();
        if (!place && typeof en.place_of_birth === 'string' && en.place_of_birth.trim()) place = en.place_of_birth.trim();
      } catch {
        // keep zh data if en fallback fails
      }
    }

    if (bio || birthday || place || nameZh !== row.name_zh) {
      this.db
        .prepare(
          `UPDATE people
           SET name_zh = COALESCE(?, name_zh),
               biography = COALESCE(?, biography),
               birthday = COALESCE(?, birthday),
               place_of_birth = COALESCE(?, place_of_birth),
               updated_at = datetime('now')
           WHERE id = ?`
        )
        .run(nameZh, bio, birthday, place, personId);
      return true;
    }
    return false;
  }

  private async runExpandLibrary(genericTargetCount: number, preferredTrackKey?: string): Promise<void> {
    this.taskState = {
      running: true,
      taskType: 'expand',
      stage: '准备安全扩库...',
      current: 0,
      total: Math.max(1, genericTargetCount),
      startedAt: new Date().toISOString(),
      finishedAt: null,
      error: null,
    };

    try {
      const existingRows = this.db
        .prepare(`SELECT tmdb_id, media_type FROM media_items`)
        .all() as { tmdb_id: number; media_type: string }[];
      const existingSet = new Set(existingRows.map((r) => `${r.media_type}:${r.tmdb_id}`));

      const limits = this.configManager.get().limits;
      const maxLibraryItems = limits.maxLibraryItems;
      const initialRealCount = this.getRealMediaCount();

      let added = 0;
      let genericAdded = 0;
      let awardAdded = 0;
      let awardsBoundResolved = 0;
      const awardBodyAdded: Record<AwardBody, number> = {
        oscars: 0,
        golden_globes: 0,
        emmys: 0,
      };
      let quotaMessage: string | null = null;

      // Phase 1: Regular 12-track expansion first (bounded by genericTargetCount & maxLibraryItems)
      const genericAllowed = Math.max(
        0,
        Math.min(genericTargetCount, maxLibraryItems - initialRealCount)
      );

      const strategy = limits.expandStrategy ?? 'balanced';
      const weights: Record<ExpandBucket, number> =
        strategy === 'latest_first'
          ? { latest: 0.75, classic: 0.15, regional: 0.1 }
          : strategy === 'classics_first'
            ? { latest: 0.25, classic: 0.5, regional: 0.25 }
            : { latest: 0.45, classic: 0.35, regional: 0.2 };

      const bucketTargets: Record<ExpandBucket, number> = {
        latest: Math.round(genericAllowed * weights.latest),
        classic: Math.round(genericAllowed * weights.classic),
        regional: Math.max(
          0,
          genericAllowed -
            Math.round(genericAllowed * weights.latest) -
            Math.round(genericAllowed * weights.classic)
        ),
      };
      const bucketAdded: Record<ExpandBucket, number> = { latest: 0, classic: 0, regional: 0 };

      const orderedTracks = this.getOrderedTracks(preferredTrackKey);
      const bucketOrder: ExpandBucket[] =
        strategy === 'classics_first'
          ? ['classic', 'regional', 'latest']
          : ['latest', 'classic', 'regional'];

      const getCursor = this.db.prepare(`SELECT next_page FROM expand_cursors WHERE track_key = ?`);
      const upsertCursor = this.db.prepare(
        `INSERT INTO expand_cursors (track_key, next_page, last_run_at, items_added)
         VALUES (?, ?, datetime('now'), ?)
         ON CONFLICT(track_key) DO UPDATE SET
           next_page = excluded.next_page,
           last_run_at = datetime('now'),
           items_added = expand_cursors.items_added + excluded.items_added`
      );

      let pagesFetched = 0;
      const maxPages = Math.min(80, Math.max(12, Math.ceil(genericAllowed / 8) + 12));
      const touchedTracks = new Set<string>();

      const runPass = async (respectBucketCaps: boolean) => {
        for (let round = 0; round < 20; round++) {
          if (genericAdded >= genericAllowed || pagesFetched >= maxPages || quotaMessage) break;
          let progressed = false;

          for (const bucket of bucketOrder) {
            if (genericAdded >= genericAllowed || pagesFetched >= maxPages || quotaMessage) break;
            if (respectBucketCaps && bucketAdded[bucket] >= bucketTargets[bucket]) continue;

            const bucketTracks = orderedTracks.filter((t) => t.bucket === bucket);
            if (bucketTracks.length === 0) continue;
            const track = bucketTracks[round % bucketTracks.length];

            const curRow = getCursor.get(track.key) as { next_page: number } | undefined;
            const page = curRow?.next_page && curRow.next_page >= 1 ? curRow.next_page : 1;
            let trackAdded = 0;

            this.taskState.stage = `探索「${track.label}」第 ${page} 页...`;
            try {
              const res = await this.request<any>(track.endpoint, {
                language: 'zh-CN',
                ...track.params,
                page,
              });
              pagesFetched++;
              progressed = true;
              const results: any[] = Array.isArray(res.results) ? res.results : [];
              const nextPage = results.length === 0 || page >= 50 ? 1 : page + 1;

              for (const r of results) {
                if (genericAdded >= genericAllowed) break;
                if (respectBucketCaps && bucketAdded[bucket] >= bucketTargets[bucket]) break;
                const key = `${track.mediaType}:${r.id}`;
                if (existingSet.has(key)) continue;

                this.taskState.stage = `常规扩库「${track.label}」${genericAdded + 1}/${genericAllowed}`;
                try {
                  await this.syncMediaDetail(r.id, track.mediaType, track.sourceTag, { cacheImages: false });
                  existingSet.add(key);
                  added++;
                  genericAdded++;
                  bucketAdded[bucket]++;
                  trackAdded++;
                  this.taskState.current = added;
                } catch (err) {
                  if (err instanceof QuotaLimitError) {
                    quotaMessage = `触及今日 TMDB 安全配额上限，已安全停止（新增 ${added} 部）`;
                    break;
                  }
                  // skip individual item errors
                }
              }

              upsertCursor.run(track.key, nextPage, trackAdded);
              if (trackAdded > 0) touchedTracks.add(track.label);
            } catch (err) {
              if (err instanceof QuotaLimitError) {
                quotaMessage = `触及今日 TMDB 安全配额上限，已安全停止（新增 ${added} 部）`;
                break;
              }
              // continue to next track
            }
          }

          if (!progressed) break;
        }
      };

      if (!quotaMessage && genericAllowed > 0) {
        await runPass(true);
        if (genericAdded < genericAllowed && pagesFetched < maxPages && !quotaMessage) {
          await runPass(false);
        }
      }

      // Phase 2: Spend ALL remaining daily TMDB quota (down to AWARDS_EXPAND_QUOTA_RESERVE)
      // to fill missing Oscars -> Golden Globes -> Emmys titles regardless of expandBatchSize or maxLibraryItems.
      let awardsReserveHit = false;
      if (!preferredTrackKey && !quotaMessage) {
        const triedKeys = new Set<string>();
        const triedUnboundKeys = new Set<string>();
        const estRemainingAwards = Math.max(0, Math.floor((this.quota.getSnapshot('tmdb').remaining - AWARDS_EXPAND_QUOTA_RESERVE) / 2));
        if (estRemainingAwards > 0) {
          this.taskState.total = Math.max(this.taskState.total, added + estRemainingAwards);
        }

        // 2A: Sync missing media_awards rows that already have tmdb_id
        while (!quotaMessage) {
          const snap = this.quota.getSnapshot('tmdb');
          if (snap.remaining <= AWARDS_EXPAND_QUOTA_RESERVE || snap.blockedUntil) {
            awardsReserveHit = true;
            break;
          }
          const batch = this.selectMissingAwardMediaTargets(60).filter(
            (t) => !existingSet.has(`${t.mediaType}:${t.tmdbId}`) && !triedKeys.has(`${t.mediaType}:${t.tmdbId}`)
          );
          if (batch.length === 0) break;

          for (const t of batch) {
            const curSnap = this.quota.getSnapshot('tmdb');
            if (curSnap.remaining <= AWARDS_EXPAND_QUOTA_RESERVE || curSnap.blockedUntil) {
              awardsReserveHit = true;
              break;
            }
            const key = `${t.mediaType}:${t.tmdbId}`;
            triedKeys.add(key);
            if (existingSet.has(key)) continue;

            this.taskState.stage = `剩余额度补齐「${getAwardBodyMeta(t.awardBody).nameZh}」· 剩余 ${curSnap.remaining} 次`;
            try {
              await this.syncMediaDetail(t.tmdbId, t.mediaType, t.awardBody, { cacheImages: false });
              existingSet.add(key);
              added++;
              awardAdded++;
              awardBodyAdded[t.awardBody]++;
              this.taskState.current = added;
              if (this.taskState.total < added) this.taskState.total = added;
            } catch (err) {
              if (err instanceof QuotaLimitError) {
                quotaMessage = `触及今日 TMDB 安全配额上限，已安全停止（新增 ${added} 部）`;
                break;
              }
              // skip individual item errors
            }
          }
          if (awardsReserveHit || quotaMessage) break;
        }

        // 2B: Resolve & backfill historical media_awards rows missing tmdb_id (via IMDb ID or strict title+year search)
        if (!awardsReserveHit && !quotaMessage) {
          const unbound = this.selectUnboundAwardMediaTargets(80);
          const updateByImdb = this.db.prepare(
            `UPDATE media_awards SET tmdb_id = ?, media_type = ? WHERE tmdb_id IS NULL AND media_type = ? AND LOWER(TRIM(imdb_id)) = ?`
          );
          const updateByTitle = this.db.prepare(
            `UPDATE media_awards SET tmdb_id = ?, media_type = ? WHERE tmdb_id IS NULL AND media_type = ? AND LOWER(TRIM(film_title_en)) = ?`
          );

          for (const u of unbound) {
            const curSnap = this.quota.getSnapshot('tmdb');
            if (curSnap.remaining <= AWARDS_EXPAND_QUOTA_RESERVE || curSnap.blockedUntil) {
              awardsReserveHit = true;
              break;
            }
            const uKey = `${u.mediaType}:${u.imdbId || (u.filmTitleEn || '').toLowerCase()}`;
            if (triedUnboundKeys.has(uKey)) continue;
            triedUnboundKeys.add(uKey);

            try {
              const resolved = await this.resolveUnboundAwardTmdbId(u);
              if (!resolved) continue;
              if (u.imdbId) {
                updateByImdb.run(resolved.tmdbId, resolved.mediaType, u.mediaType, u.imdbId);
              } else if (u.filmTitleEn) {
                updateByTitle.run(resolved.tmdbId, resolved.mediaType, u.mediaType, u.filmTitleEn.toLowerCase());
              }
              awardsBoundResolved++;

              const mKey = `${resolved.mediaType}:${resolved.tmdbId}`;
              if (!existingSet.has(mKey)) {
                this.taskState.stage = `补绑并同步「${getAwardBodyMeta(u.awardBody).nameZh}」· 剩余 ${curSnap.remaining} 次`;
                await this.syncMediaDetail(resolved.tmdbId, resolved.mediaType, u.awardBody, { cacheImages: false });
                existingSet.add(mKey);
                added++;
                awardAdded++;
                awardBodyAdded[u.awardBody]++;
                this.taskState.current = added;
                if (this.taskState.total < added) this.taskState.total = added;
              }
            } catch (err) {
              if (err instanceof QuotaLimitError) {
                quotaMessage = `触及今日 TMDB 安全配额上限，已安全停止（新增 ${added} 部）`;
                break;
              }
              // skip individual errors
            }
          }
        }
      }

      const trackSummary = [...touchedTracks].slice(0, 4).join(' / ');
      const awardParts = AWARD_EXPAND_PRIORITY.filter((b) => awardBodyAdded[b] > 0).map(
        (b) => `${getAwardBodyMeta(b).nameZh} ${awardBodyAdded[b]}`
      );
      const reserveNote = awardsReserveHit ? `（已预留 ${AWARDS_EXPAND_QUOTA_RESERVE} 次交互额度）` : '';
      const boundNote = awardsBoundResolved > 0 ? `，补绑 ${awardsBoundResolved} 项` : '';
      const stage = quotaMessage
        ? quotaMessage
        : awardAdded > 0
          ? `安全扩库完成，新增 ${added} 部（${
              genericAdded > 0
                ? `常规 新片 ${bucketAdded.latest} / 经典 ${bucketAdded.classic} / 地区 ${bucketAdded.regional} · `
                : ''
            }三大奖 ${awardParts.join(' / ')}${boundNote}）${reserveNote}`
          : `安全扩库完成，新增 ${added} 部（新片 ${bucketAdded.latest} / 经典 ${bucketAdded.classic} / 地区 ${bucketAdded.regional}${trackSummary ? ` · ${trackSummary}` : ''}）${reserveNote}`;
      this.taskState = {
        ...this.taskState,
        running: false,
        stage,
        finishedAt: new Date().toISOString(),
        error: quotaMessage,
      };
      this.logSync('expand', 'ok', stage, added);
      if (added > 0) {
        try {
          this.onExpandCompleted?.({ added });
        } catch {
          // ignore callback errors
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.taskState = {
        ...this.taskState,
        running: false,
        stage: '扩库失败',
        finishedAt: new Date().toISOString(),
        error: msg,
      };
      this.logSync('expand', 'error', msg, 0);
    }
  }
}
