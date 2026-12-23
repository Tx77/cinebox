import {
  normalizeTmdbGenres,
  normalizeTmdbNetworkId,
  normalizeTmdbProviderId,
  parseExternalSearchInput,
  type MediaType,
  type SyncTaskState,
  type TmdbSearchResult,
  type TvEpisode,
  type UserStatus,
} from '@cinebox/shared';
import type { ConfigManager } from '../config.js';
import { withTransaction, type CineboxDb } from '../db/index.js';
import { refreshMediaFts } from '../db/migrations.js';
import { fetchExternal } from './http.js';
import { cacheRemoteImage, getExpectedRelativePath } from './media-cache.js';

const TMDB_BASE = 'https://api.themoviedb.org/3';

function isBearerToken(key: string): boolean {
  return key.startsWith('eyJ') || key.length > 64;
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

  constructor(
    private db: CineboxDb,
    private configManager: ConfigManager
  ) {}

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

  async request<T>(
    endpoint: string,
    params: Record<string, string | number | undefined> = {},
    overrideKey?: string,
    overrideProxy?: string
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

    const res = await fetchExternal(url.toString(), { proxyUrl, headers, timeoutMs: 20000 });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`TMDB HTTP ${res.status}: ${text.slice(0, 180)}`);
    }
    return (await res.json()) as T;
  }

  async testConnection(overrideKey?: string, overrideProxy?: string): Promise<{ ok: boolean; message: string }> {
    try {
      await this.request('/configuration', {}, overrideKey, overrideProxy);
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
      const d = await this.request<any>(`/${parsed.mediaType}/${parsed.tmdbId}`, { language: 'zh-CN' });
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
      const found = await this.request<any>(`/find/${parsed.imdbId}`, {
        external_source: 'imdb_id',
        language: 'zh-CN',
      });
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

    const res = await this.request<any>('/search/multi', {
      query: parsed.query,
      language: 'zh-CN',
      include_adult: 'false',
    });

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
      .sort((a, b) => (b.vote_average || 0) - (a.vote_average || 0) || (b.width || 0) - (a.width || 0));
    if (textless[0]?.file_path) return textless[0].file_path;
    return detail.backdrop_path || null;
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
    opts: { cacheImages?: boolean } = {}
  ): Promise<number> {
    const cfg = this.configManager.get();
    const append =
      mediaType === 'movie'
        ? 'external_ids,credits,videos,watch/providers,recommendations,images,release_dates'
        : 'external_ids,credits,videos,watch/providers,recommendations,images,content_ratings';

    const zh = await this.request<any>(`/${mediaType}/${tmdbId}`, {
      language: 'zh-CN',
      append_to_response: append,
      include_image_language: 'null,zh,en',
    });

    let en: any = null;
    try {
      en = await this.request<any>(`/${mediaType}/${tmdbId}`, {
        language: 'en-US',
        append_to_response: 'videos',
      });
    } catch {
      en = null;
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

    const backdropRemote = this.pickBestBackdrop(zh);
    const posterRemote = zh.poster_path || null;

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

    const mediaId = withTransaction(this.db, () => {
      this.db
        .prepare(
          `INSERT INTO media_items (
            tmdb_id, media_type, imdb_id, title_zh, title_original, original_language,
            release_year, release_date, runtime_minutes, certification, origin_country, episode_status,
            tagline_zh, tagline_original, overview_zh, overview_original, studios_json,
            rating_tmdb, vote_count, backdrop_path, backdrop_remote, poster_path, poster_remote,
            blurhash, dominant_color, popularity, is_hero_candidate, source_tag, updated_at
          ) VALUES (
            ?, ?, ?, ?, ?, ?,
            ?, ?, ?, ?, ?, ?,
            ?, ?, ?, ?, ?,
            ?, ?, ?, ?, ?, ?,
            ?, ?, ?, ?, ?, datetime('now')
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
            effective_rating = COALESCE(media_items.rating_imdb, excluded.rating_tmdb, media_items.rating_douban, 0),
            vote_count = excluded.vote_count,
            backdrop_path = COALESCE(excluded.backdrop_path, media_items.backdrop_path),
            backdrop_remote = COALESCE(excluded.backdrop_remote, media_items.backdrop_remote),
            poster_path = COALESCE(excluded.poster_path, media_items.poster_path),
            poster_remote = COALESCE(excluded.poster_remote, media_items.poster_remote),
            blurhash = COALESCE(excluded.blurhash, media_items.blurhash),
            dominant_color = COALESCE(excluded.dominant_color, media_items.dominant_color),
            popularity = excluded.popularity,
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

      // Ensure effective_rating is initialized for newly inserted items
      this.db
        .prepare(
          `UPDATE media_items
           SET effective_rating = COALESCE(rating_imdb, rating_tmdb, rating_douban, 0)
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

      // Videos (merge zh + en YouTube trailers)
      const videoCandidates = [
        ...(zh.videos?.results ?? []).map((v: any) => ({ ...v, lang: 'zh' })),
        ...(en?.videos?.results ?? []).map((v: any) => ({ ...v, lang: 'en' })),
      ].filter((v) => v.site === 'YouTube' && v.key);

      const insertVideo = this.db.prepare(
        `INSERT OR IGNORE INTO media_videos (media_id, youtube_key, title, video_type, language, published_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      );
      for (const v of videoCandidates.slice(0, 8)) {
        insertVideo.run(id, v.key, v.name || 'Trailer', v.type || 'Trailer', v.lang, v.published_at || null);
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
      }

      refreshMediaFts(this.db, id);
      return id;
    });

    return mediaId;
  }

  async syncTvSeason(mediaId: number, seasonNumber: number): Promise<TvEpisode[]> {
    const row = this.db
      .prepare(`SELECT tmdb_id FROM media_items WHERE id = ? AND media_type = 'tv'`)
      .get(mediaId) as { tmdb_id: number } | undefined;
    if (!row) return [];

    const data = await this.request<any>(`/tv/${row.tmdb_id}/season/${seasonNumber}`, {
      language: 'zh-CN',
    });

    const episodes: TvEpisode[] = (data.episodes ?? []).map((ep: any) => ({
      episodeNumber: ep.episode_number,
      name: ep.name || `第 ${ep.episode_number} 集`,
      airDate: ep.air_date || null,
      runtime: ep.runtime || null,
      overview: ep.overview || null,
      stillUrl: ep.still_path ? `https://image.tmdb.org/t/p/w500${ep.still_path}` : null,
      voteAverage: typeof ep.vote_average === 'number' && ep.vote_average > 0 ? Number(ep.vote_average.toFixed(1)) : null,
    }));

    this.db
      .prepare(
        `UPDATE tv_seasons SET episodes_json = ?, updated_at = datetime('now')
         WHERE media_id = ? AND season_number = ?`
      )
      .run(JSON.stringify(episodes), mediaId, seasonNumber);

    return episodes;
  }

  async importFromTmdb(tmdbId: number, mediaType: MediaType, initialStatus?: UserStatus): Promise<number> {
    const mediaId = await this.syncMediaDetail(tmdbId, mediaType, 'manual', { cacheImages: true });
    if (initialStatus) {
      this.db
        .prepare(
          `INSERT INTO user_states (media_id, status, updated_at)
           VALUES (?, ?, datetime('now'))
           ON CONFLICT(media_id) DO UPDATE SET status = excluded.status, updated_at = datetime('now')`
        )
        .run(mediaId, initialStatus);
    }
    this.logSync('import', 'ok', `手动入库 ${mediaType}:${tmdbId}`, 1);
    return mediaId;
  }

  /**
   * Backfill studios_json (and original TV network providers) for existing real library items.
   */
  async backfillStudios(): Promise<{ updated: number; total: number }> {
    const rows = this.db
      .prepare(
        `SELECT id, tmdb_id, media_type FROM media_items
         WHERE studios_json = '[]' AND NOT (tmdb_id BETWEEN 910001 AND 910099)`
      )
      .all() as { id: number; tmdb_id: number; media_type: MediaType }[];

    let updated = 0;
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
        await new Promise((resolve) => setTimeout(resolve, 120));
      } catch {
        // continue on individual failure
      }
    }

    this.logSync('backfill-studios', 'ok', `回填出品方/首播台 ${updated}/${rows.length} 部`, updated);
    return { updated, total: rows.length };
  }

  async syncPersonFilmography(personId: number): Promise<number> {
    const person = this.db
      .prepare(`SELECT id, tmdb_person_id, name_original FROM people WHERE id = ?`)
      .get(personId) as { id: number; tmdb_person_id: number; name_original: string } | undefined;
    if (!person) throw new Error('影人不存在');

    const detail = await this.request<any>(`/person/${person.tmdb_person_id}`, {
      language: 'zh-CN',
      append_to_response: 'combined_credits',
    });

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
    for (const c of picked) {
      await this.syncMediaDetail(c.id, c.media_type, 'person', { cacheImages: false });
      synced++;
    }
    this.logSync('person', 'ok', `同步影人 ${person.name_original} 代表作`, synced);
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
      const [trendMovie, trendTv, topMovie, topTv] = await Promise.all([
        this.request<any>('/trending/movie/week', { language: 'zh-CN' }),
        this.request<any>('/trending/tv/week', { language: 'zh-CN' }),
        this.request<any>('/movie/top_rated', { language: 'zh-CN', page: 1 }),
        this.request<any>('/tv/top_rated', { language: 'zh-CN', page: 1 }),
      ]);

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

      for (let i = 0; i < targets.length; i++) {
        const t = targets[i];
        this.taskState.current = i + 1;
        this.taskState.stage = `同步 ${i + 1}/${targets.length} (${t.mediaType}:${t.tmdbId})`;
        try {
          await this.syncMediaDetail(t.tmdbId, t.mediaType, t.sourceTag, { cacheImages: t.cacheImages });
          added++;
        } catch {
          // continue on single item failure
        }
      }

      this.taskState = {
        ...this.taskState,
        running: false,
        stage: `完成，共同步 ${added} 部影视`,
        finishedAt: new Date().toISOString(),
      };
      this.logSync('init', 'ok', `初始化片库完成，同步 ${added} 部`, added);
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

  startDailySync(): boolean {
    if (this.taskState.running) return false;
    void this.runDailySync();
    return true;
  }

  async runDailySync(): Promise<void> {
    if (!this.configManager.get().tmdbApiKey) return;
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
          `SELECT m.tmdb_id, m.media_type FROM user_states u
           JOIN media_items m ON m.id = u.media_id
           WHERE u.status = 'watching' AND m.media_type = 'tv'`
        )
        .all() as { tmdb_id: number; media_type: MediaType }[];

      const [trendM, trendT, arch] = await Promise.all([
        this.request<any>('/trending/movie/day', { language: 'zh-CN' }),
        this.request<any>('/trending/tv/day', { language: 'zh-CN' }),
        this.request<any>('/discover/movie', {
          language: 'zh-CN',
          'vote_average.gte': 7.8,
          'vote_count.gte': 800,
          'primary_release_date.lte': '2023-12-31',
          sort_by: 'popularity.desc',
          page: Math.floor(Math.random() * 5) + 1,
        }),
      ]);

      const targets: { id: number; type: MediaType; tag: string }[] = [
        ...watchingRows.map((w) => ({ id: w.tmdb_id, type: w.media_type, tag: 'trending' })),
        ...(trendM.results ?? []).slice(0, 6).map((r: any) => ({ id: r.id, type: 'movie' as const, tag: 'trending' })),
        ...(trendT.results ?? []).slice(0, 6).map((r: any) => ({ id: r.id, type: 'tv' as const, tag: 'trending' })),
        ...(arch.results ?? []).slice(0, 5).map((r: any) => ({ id: r.id, type: 'movie' as const, tag: 'archaeology' })),
      ];

      this.taskState.total = targets.length;
      let added = 0;
      for (let i = 0; i < targets.length; i++) {
        const t = targets[i];
        this.taskState.current = i + 1;
        this.taskState.stage = `增量更新 ${i + 1}/${targets.length}`;
        try {
          await this.syncMediaDetail(t.id, t.type, t.tag, { cacheImages: i < 8 });
          added++;
        } catch {
          // skip individual failures
        }
      }

      this.taskState = {
        ...this.taskState,
        running: false,
        stage: `增量同步完成（${added} 部）`,
        finishedAt: new Date().toISOString(),
      };
      this.logSync('sync', 'ok', `增量同步完成，更新 ${added} 部`, added);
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
}
