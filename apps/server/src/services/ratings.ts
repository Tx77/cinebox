import { isUpcomingRelease, type MediaType } from '@cinebox/shared';
import type { ConfigManager } from '../config.js';
import type { CineboxDb } from '../db/index.js';
import { fetchExternal } from './http.js';
import { QuotaLimitError, type QuotaGuard } from './quota.js';
import { resolveCuratedDay } from './tonight-picker.js';

export type RatingsProvider = 'omdb' | 'mdblist';

export interface ParsedRatings {
  imdb: number | null;
  rt: number | null;
  mc: number | null;
  limitReached?: boolean;
  error?: string;
}

export interface RatingsFetchResult {
  skipped: boolean;
  reason?: string;
  provider?: RatingsProvider;
  imdb?: number | null;
  rt?: number | null;
  mc?: number | null;
}

function parseImdbScore(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '' || raw === 'N/A') return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0 || n > 10) return null;
  return Number(n.toFixed(1));
}

function parsePercentInt(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '' || raw === 'N/A') return null;
  const match = String(raw).match(/(\d+(?:\.\d+)?)/);
  if (!match) return null;
  const n = Math.round(Number(match[1]));
  if (!Number.isFinite(n) || n < 0 || n > 100) return null;
  return n;
}

function parseSqliteUtcMs(ts: string): number {
  const normalized = ts.includes('T') ? ts : `${ts.replace(' ', 'T')}Z`;
  return new Date(normalized).getTime();
}

export function parseOmdbResponse(data: Record<string, any>): ParsedRatings {
  if (data.Response === 'False') {
    const errText = String(data.Error ?? 'OMDb returned error');
    const limitReached = /limit|exceeded/i.test(errText);
    return { imdb: null, rt: null, mc: null, limitReached, error: errText };
  }

  const imdb = parseImdbScore(data.imdbRating);
  let rt: number | null = null;
  let mc = parsePercentInt(data.Metascore);

  const ratings: any[] = Array.isArray(data.Ratings) ? data.Ratings : [];
  for (const r of ratings) {
    const src = String(r?.Source ?? '').toLowerCase();
    if (src === 'rotten tomatoes' && rt === null) {
      rt = parsePercentInt(r?.Value);
    } else if (src === 'metacritic' && mc === null) {
      mc = parsePercentInt(r?.Value);
    }
  }

  return { imdb, rt, mc };
}

export function parseMdblistResponse(data: Record<string, any>): ParsedRatings {
  let imdb: number | null = null;
  let rt: number | null = null;
  let mc: number | null = null;

  const ratings: any[] = Array.isArray(data.ratings) ? data.ratings : [];
  for (const r of ratings) {
    const src = String(r?.source ?? '').toLowerCase();
    if (src === 'imdb' && imdb === null) {
      imdb = parseImdbScore(r?.value);
      if (imdb === null && typeof r?.score === 'number' && r.score > 0 && r.score <= 100) {
        imdb = Number((r.score / 10).toFixed(1));
      }
    } else if ((src === 'tomatoes' || src === 'rotten tomatoes') && rt === null) {
      rt = parsePercentInt(r?.value ?? r?.score);
    } else if (src === 'metacritic' && mc === null) {
      mc = parsePercentInt(r?.value ?? r?.score);
    }
  }

  return { imdb, rt, mc };
}

export class RatingsService {
  constructor(
    private db: CineboxDb,
    private configManager: ConfigManager,
    private quota: QuotaGuard
  ) {}

  getCandidateProviders(): RatingsProvider[] {
    const cfg = this.configManager.get().ratings;
    const ordered: RatingsProvider[] =
      cfg.provider === 'omdb'
        ? ['omdb']
        : cfg.provider === 'mdblist'
          ? ['mdblist']
          : ['mdblist', 'omdb'];

    return ordered.filter((p) => {
      const key = p === 'omdb' ? cfg.omdbApiKey : cfg.mdblistApiKey;
      return Boolean(key.trim()) && this.quota.isAvailable(p);
    });
  }

  hasAnyConfiguredKey(): boolean {
    const cfg = this.configManager.get().ratings;
    return Boolean(cfg.omdbApiKey.trim() || cfg.mdblistApiKey.trim());
  }

  async testConnection(
    provider: RatingsProvider,
    overrideKey?: string,
    overrideProxy?: string
  ): Promise<{ ok: boolean; message: string }> {
    const cfg = this.configManager.get();
    const apiKey = (
      overrideKey !== undefined && overrideKey.trim()
        ? overrideKey
        : provider === 'omdb'
          ? cfg.ratings.omdbApiKey
          : cfg.ratings.mdblistApiKey
    ).trim();

    if (!apiKey) {
      return { ok: false, message: `请先填写 ${provider === 'omdb' ? 'OMDb' : 'MDBList'} API Key` };
    }

    const proxyUrl = overrideProxy !== undefined ? overrideProxy : cfg.proxyUrl;
    const url =
      provider === 'omdb'
        ? `https://www.omdbapi.com/?i=tt0111161&apikey=${encodeURIComponent(apiKey)}`
        : `https://api.mdblist.com/imdb/tt0111161?apikey=${encodeURIComponent(apiKey)}`;

    try {
      const res = await fetchExternal(url, { proxyUrl, timeoutMs: 15000 });
      if (res.status === 429) {
        return { ok: false, message: '触发 HTTP 429 配额限制' };
      }
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        return { ok: false, message: `HTTP ${res.status}: ${text.slice(0, 120)}` };
      }
      const data = (await res.json()) as Record<string, any>;
      if (provider === 'omdb') {
        const parsed = parseOmdbResponse(data);
        if (parsed.error) return { ok: false, message: parsed.error };
        return {
          ok: true,
          message: `OMDb 连通正常（IMDb ${parsed.imdb ?? '-'} / RT ${parsed.rt ?? '-'}% / MC ${parsed.mc ?? '-'}）`,
        };
      }
      const parsed = parseMdblistResponse(data);
      return {
        ok: true,
        message: `MDBList 连通正常（IMDb ${parsed.imdb ?? '-'} / RT ${parsed.rt ?? '-'}% / MC ${parsed.mc ?? '-'}）`,
      };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : String(err) };
    }
  }

  async fetchRatingsForMedia(
    mediaId: number,
    opts: { force?: boolean } = {}
  ): Promise<RatingsFetchResult> {
    const cfg = this.configManager.get();
    if (!opts.force && !cfg.ratings.enabled) {
      return { skipped: true, reason: '多源评分未启用' };
    }

    const row = this.db
      .prepare(
        `SELECT id, tmdb_id, media_type, imdb_id, release_date, ratings_updated_at
         FROM media_items WHERE id = ?`
      )
      .get(mediaId) as
      | {
          id: number;
          tmdb_id: number;
          media_type: MediaType;
          imdb_id: string | null;
          release_date: string | null;
          ratings_updated_at: string | null;
        }
      | undefined;

    if (!row) return { skipped: true, reason: '作品不存在' };
    if (row.tmdb_id >= 910001 && row.tmdb_id <= 910099) {
      return { skipped: true, reason: '演示条目跳过外部评分拉取' };
    }
    if (!opts.force && isUpcomingRelease(row.release_date, resolveCuratedDay())) {
      return { skipped: true, reason: '影片尚未上映，跳过外部评分拉取' };
    }

    if (!opts.force && row.ratings_updated_at) {
      const updatedMs = parseSqliteUtcMs(row.ratings_updated_at);
      if (Number.isFinite(updatedMs) && Date.now() - updatedMs < 14 * 24 * 3600 * 1000) {
        return { skipped: true, reason: '14 天内已更新过评分' };
      }
    }

    const candidates = this.getCandidateProviders();
    if (candidates.length === 0) {
      if (!this.hasAnyConfiguredKey()) {
        return { skipped: true, reason: '未配置 OMDb 或 MDBList API Key' };
      }
      throw new QuotaLimitError(
        cfg.ratings.provider === 'omdb' ? 'omdb' : 'mdblist',
        'DAILY_LIMIT',
        '多源评分服务今日配额已耗尽或处于冷静期'
      );
    }

    let lastQuotaError: QuotaLimitError | null = null;
    let lastError: string | null = null;

    for (const provider of candidates) {
      if (provider === 'omdb' && !row.imdb_id) {
        continue;
      }

      const apiKey = provider === 'omdb' ? cfg.ratings.omdbApiKey.trim() : cfg.ratings.mdblistApiKey.trim();
      const url =
        provider === 'omdb'
          ? `https://www.omdbapi.com/?i=${encodeURIComponent(row.imdb_id!)}&apikey=${encodeURIComponent(apiKey)}`
          : row.imdb_id
            ? `https://api.mdblist.com/imdb/${encodeURIComponent(row.imdb_id)}?apikey=${encodeURIComponent(apiKey)}`
            : `https://api.mdblist.com/tmdb/${row.media_type === 'tv' ? 'show' : 'movie'}/${row.tmdb_id}?apikey=${encodeURIComponent(apiKey)}`;

      try {
        this.quota.consume(provider);
        await this.quota.pace(provider);

        const res = await fetchExternal(url, { proxyUrl: cfg.proxyUrl, timeoutMs: 15000 });
        if (res.status === 429) {
          const msg = `${provider === 'omdb' ? 'OMDb' : 'MDBList'} 触发 429 限流，今日暂停拉取`;
          this.quota.markBlocked(provider, 'end_of_day', msg);
          lastQuotaError = new QuotaLimitError(provider, 'COOLDOWN', msg);
          continue;
        }
        if (!res.ok) {
          const text = await res.text().catch(() => '');
          lastError = `${provider} HTTP ${res.status}: ${text.slice(0, 120)}`;
          continue;
        }

        const data = (await res.json()) as Record<string, any>;
        const parsed = provider === 'omdb' ? parseOmdbResponse(data) : parseMdblistResponse(data);

        if (parsed.limitReached) {
          const msg = parsed.error || '已触发每日配额上限，今日暂停拉取';
          this.quota.markBlocked(provider, 'end_of_day', msg);
          lastQuotaError = new QuotaLimitError(provider, 'COOLDOWN', msg);
          continue;
        }
        if (parsed.error) {
          lastError = parsed.error;
          continue;
        }

        this.db
          .prepare(
            `UPDATE media_items
             SET rating_imdb = COALESCE(?, rating_imdb),
                 rating_rt = COALESCE(?, rating_rt),
                 rating_mc = COALESCE(?, rating_mc),
                 effective_rating = COALESCE(COALESCE(?, rating_imdb), rating_tmdb, rating_douban, 0),
                 ratings_updated_at = datetime('now'),
                 updated_at = datetime('now')
             WHERE id = ?`
          )
          .run(parsed.imdb, parsed.rt, parsed.mc, parsed.imdb, mediaId);

        return {
          skipped: false,
          provider,
          imdb: parsed.imdb,
          rt: parsed.rt,
          mc: parsed.mc,
        };
      } catch (err) {
        if (err instanceof QuotaLimitError) {
          lastQuotaError = err;
          continue;
        }
        lastError = err instanceof Error ? err.message : String(err);
      }
    }

    if (lastQuotaError) throw lastQuotaError;
    if (lastError) return { skipped: true, reason: lastError };
    return { skipped: true, reason: '缺少 IMDb ID，无法从当前评分源拉取' };
  }
}
