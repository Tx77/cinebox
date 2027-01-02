import { Hono } from 'hono';
import { z } from 'zod';
import { computeEffectiveRating, type CreditPerson, type MediaDetail, type MediaVideo, type TvEpisode, type TvSeasonDetail, type TvSeasonSummary } from '@cinebox/shared';
import type { CineboxDb } from '../db/index.js';
import { hydrateMediaCards, mediaSelectWithUser, mediaUrlFromPath, safeJsonArray, type RawMediaRow } from '../db/mapper.js';
import type { TmdbService } from '../services/tmdb.js';
import type { AiService } from '../services/ai.js';
import type { JobWorker } from '../services/job-worker.js';
import type { ConfigManager } from '../config.js';
import type { RatingsService } from '../services/ratings.js';
import { getExpectedRelativePath } from '../services/media-cache.js';
import { QuotaLimitError } from '../services/quota.js';
import { resolveCuratedDay } from '../services/tonight-picker.js';
import { getMediaAwardBadges } from './awards.js';
import { getCurrentUser, getCurrentUserId } from './auth.js';

const stateSchema = z.object({
  status: z.enum(['watching', 'watchlist', 'watched', 'skipped']).nullable(),
  personalRating: z.number().int().min(1).max(10).nullable().optional(),
  note: z.string().max(600).nullable().optional(),
  watchedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
});

const doubanPatchSchema = z.object({
  doubanRating: z.number().min(1).max(10).nullable(),
  doubanId: z.string().max(200).nullable().optional(),
});

export function createMediaRoutes(
  db: CineboxDb,
  tmdb: TmdbService,
  ai: AiService,
  jobWorker: JobWorker,
  configManager: ConfigManager,
  ratings: RatingsService
): Hono {
  const app = new Hono();

  app.get('/media/resolve', (c) => {
    const tmdbId = Number(c.req.query('tmdbId'));
    const mediaType = c.req.query('mediaType');
    if (!Number.isInteger(tmdbId) || tmdbId <= 0 || (mediaType !== 'movie' && mediaType !== 'tv')) {
      return c.json({ error: 'Invalid tmdbId or mediaType' }, 400);
    }
    const row = db
      .prepare(`SELECT id FROM media_items WHERE tmdb_id = ? AND media_type = ? LIMIT 1`)
      .get(tmdbId, mediaType) as { id: number } | undefined;
    if (!row) return c.json({ error: 'Media not found' }, 404);
    return c.json({ id: Number(row.id) });
  });

  app.get('/media/:id', (c) => {
    const id = Number(c.req.param('id'));
    if (!Number.isFinite(id)) return c.json({ error: 'Invalid media id' }, 400);
    const userId = getCurrentUserId(c);

    const row = db
      .prepare(`${mediaSelectWithUser(userId)} WHERE m.id = ?`)
      .get(id) as unknown as RawMediaRow | undefined;
    if (!row) return c.json({ error: 'Media not found' }, 404);

    const [card] = hydrateMediaCards(db, [row]);

    const creditRows = db
      .prepare(
        `SELECT p.id, p.tmdb_person_id, p.name_zh, p.name_original, p.profile_path,
                mc.role_type, mc.character_name, mc.display_order
         FROM media_credits mc
         JOIN people p ON p.id = mc.person_id
         WHERE mc.media_id = ?
         ORDER BY CASE mc.role_type WHEN 'director' THEN 0 WHEN 'writer' THEN 1 WHEN 'cinematography' THEN 2 ELSE 3 END,
                  mc.display_order ASC`
      )
      .all(id) as any[];

    const credits: CreditPerson[] = creditRows.map((r) => ({
      id: r.id,
      tmdbPersonId: r.tmdb_person_id,
      nameZh: r.name_zh,
      nameOriginal: r.name_original,
      profileUrl: mediaUrlFromPath(r.profile_path),
      roleType: r.role_type,
      characterName: r.character_name,
      displayOrder: r.display_order,
    }));

    const videoRows = db
      .prepare(
        `SELECT id, youtube_key, title, video_type, language, published_at
         FROM media_videos
         WHERE media_id = ?
         ORDER BY CASE video_type WHEN 'Trailer' THEN 0 WHEN 'Teaser' THEN 1 WHEN 'Clip' THEN 2 WHEN 'Featurette' THEN 3 ELSE 4 END,
                  CASE language WHEN 'zh' THEN 0 ELSE 1 END,
                  published_at DESC,
                  id ASC`
      )
      .all(id) as any[];

    const videos: MediaVideo[] = videoRows.map((v) => ({
      id: v.id,
      youtubeKey: v.youtube_key,
      title: v.title,
      videoType: v.video_type,
      language: v.language,
      publishedAt: v.published_at,
    }));

    // Similar items (prefer explicit media_relations, fallback to shared genres)
    let simRows = db
      .prepare(
        `${mediaSelectWithUser(userId)}
         JOIN media_relations r ON r.target_media_id = m.id
         WHERE r.source_media_id = ?
         ORDER BY r.rank ASC
         LIMIT 12`
      )
      .all(id) as unknown as RawMediaRow[];

    if (simRows.length < 4 && card.genres.length > 0) {
      const existingIds = new Set([id, ...simRows.map((s) => s.id)]);
      const gp = card.genres.map(() => '?').join(',');
      const fallback = db
        .prepare(
          `${mediaSelectWithUser(userId)}
           WHERE m.id != ?
             AND EXISTS (SELECT 1 FROM media_genres mg WHERE mg.media_id = m.id AND mg.genre_key IN (${gp}))
           ORDER BY COALESCE(m.rating_imdb, m.rating_tmdb, 0) DESC, m.popularity DESC
           LIMIT 12`
        )
        .all(id, ...card.genres) as unknown as RawMediaRow[];
      for (const f of fallback) {
        if (!existingIds.has(f.id) && simRows.length < 12) {
          simRows.push(f);
          existingIds.add(f.id);
        }
      }
    }

    const seasonRows = db
      .prepare(
        `SELECT season_number, name, episode_count, air_date, overview, poster_path, episodes_json
         FROM tv_seasons
         WHERE media_id = ?
         ORDER BY CASE WHEN season_number = 0 THEN 1 ELSE 0 END, season_number ASC`
      )
      .all(id) as any[];

    const seasons: TvSeasonSummary[] = seasonRows.map((s) => ({
      seasonNumber: s.season_number,
      name: s.name,
      episodeCount: s.episode_count,
      airDate: s.air_date,
      overview: s.overview,
      posterUrl: mediaUrlFromPath(s.poster_path),
      hasCachedEpisodes: Boolean(s.episodes_json),
    }));

    const colRows = userId
      ? (db
          .prepare(
            `SELECT ci.collection_id
             FROM userdata.collection_items ci
             JOIN userdata.collections col ON col.id = ci.collection_id
             WHERE col.user_id = ? AND ci.tmdb_id = ? AND ci.media_type = ?`
          )
          .all(userId, card.tmdbId, card.mediaType) as { collection_id: number }[])
      : [];

    const detail: MediaDetail = {
      ...card,
      doubanId: row.douban_id,
      originalLanguage: row.original_language,
      studios: safeJsonArray(row.studios_json),
      llmModel: row.llm_model ?? null,
      refinedAt: row.refined_at ?? null,
      credits,
      videos,
      similar: hydrateMediaCards(db, simRows),
      seasons,
      collectionIds: colRows.map((r) => r.collection_id),
      awards: getMediaAwardBadges(db, card.tmdbId, card.mediaType),
    };

    return c.json(detail);
  });

  app.get('/media/:id/seasons/:season', async (c) => {
    const mediaId = Number(c.req.param('id'));
    const seasonNumber = Number(c.req.param('season'));
    const user = getCurrentUser(c);
    const forceRefresh =
      !configManager.readOnly && user?.role === 'admin' && c.req.query('refresh') === 'true';
    if (!Number.isFinite(mediaId) || !Number.isFinite(seasonNumber)) {
      return c.json({ error: 'Invalid parameters' }, 400);
    }

    const row = db
      .prepare(
        `SELECT season_number, name, episode_count, air_date, overview, poster_path, episodes_json
         FROM tv_seasons WHERE media_id = ? AND season_number = ?`
      )
      .get(mediaId, seasonNumber) as any | undefined;

    if (!row) return c.json({ error: 'Season not found' }, 404);

    let episodes: TvEpisode[] = [];
    if (row.episodes_json && !forceRefresh) {
      try {
        const parsed = JSON.parse(row.episodes_json) as (TvEpisode & { stillRemote?: string | null })[];
        let upgraded = false;
        const rewritten = parsed.map((ep) => {
          if (typeof ep.stillUrl === 'string' && ep.stillUrl.startsWith('https://image.tmdb.org/t/p/')) {
            const match = ep.stillUrl.match(/\/t\/p\/[^/]+(\/.*)$/);
            if (match?.[1]) {
              const stillRemote = match[1];
              upgraded = true;
              return {
                ...ep,
                stillUrl: `/media/${getExpectedRelativePath(stillRemote, 'still')}`,
                stillRemote,
              };
            }
          }
          return ep;
        });
        if (upgraded && !configManager.readOnly) {
          db.prepare(
            `UPDATE tv_seasons SET episodes_json = ?, updated_at = datetime('now')
             WHERE media_id = ? AND season_number = ?`
          ).run(JSON.stringify(rewritten), mediaId, seasonNumber);
        }
        episodes = rewritten.map(({ stillRemote: _r, ...rest }) => rest);
      } catch {
        episodes = [];
      }
    } else if (configManager.readOnly) {
      episodes = Array.from({ length: row.episode_count || 0 }, (_, idx) => ({
        episodeNumber: idx + 1,
        name: `第 ${idx + 1} 集`,
        airDate: null,
        runtime: null,
        overview: '当前为只读展示模式，未联网拉取本季分集详情。',
        stillUrl: null,
        voteAverage: null,
      }));
    } else {
      try {
        episodes = await tmdb.syncTvSeason(mediaId, seasonNumber);
      } catch {
        if (row.episodes_json) {
          try {
            const parsed = JSON.parse(row.episodes_json) as (TvEpisode & { stillRemote?: string | null })[];
            episodes = parsed.map(({ stillRemote: _r, ...rest }) => rest);
          } catch {
            episodes = [];
          }
        }
        if (episodes.length === 0) {
          // Fallback placeholder list for demo / offline mode
          episodes = Array.from({ length: row.episode_count || 0 }, (_, idx) => ({
            episodeNumber: idx + 1,
            name: `第 ${idx + 1} 集`,
            airDate: null,
            runtime: null,
            overview: '当前为离线或演示模式，配置 TMDB Key 后可拉取完整分集剧情。',
            stillUrl: null,
            voteAverage: null,
          }));
        }
      }
    }

    const payload: TvSeasonDetail = {
      seasonNumber: row.season_number,
      name: row.name,
      episodeCount: row.episode_count,
      airDate: row.air_date,
      overview: row.overview,
      posterUrl: mediaUrlFromPath(row.poster_path),
      hasCachedEpisodes: Boolean(row.episodes_json) || episodes.length > 0,
      episodes,
    };
    return c.json(payload);
  });

  app.post('/media/:id/state', async (c) => {
    const user = getCurrentUser(c);
    if (!user) return c.json({ error: '请先登录', authRequired: true }, 401);

    const mediaId = Number(c.req.param('id'));
    if (!Number.isFinite(mediaId)) return c.json({ error: 'Invalid media id' }, 400);

    const exists = db
      .prepare(`SELECT id, tmdb_id, media_type FROM media_items WHERE id = ?`)
      .get(mediaId) as { id: number; tmdb_id: number; media_type: 'movie' | 'tv' } | undefined;
    if (!exists) return c.json({ error: 'Media not found' }, 404);

    const body = await c.req.json().catch(() => null);
    const parsed = stateSchema.safeParse(body);
    if (!parsed.success) {
      return c.json({ error: 'Invalid state payload', details: parsed.error.flatten() }, 400);
    }

    const { status, personalRating, note, watchedAt } = parsed.data;
    if (status === null) {
      db.prepare(
        `DELETE FROM userdata.user_states WHERE user_id = ? AND tmdb_id = ? AND media_type = ?`
      ).run(user.id, exists.tmdb_id, exists.media_type);
      return c.json({ mediaId, userState: null });
    }

    const prev = db
      .prepare(
        `SELECT status, personal_rating, note, watched_at
         FROM userdata.user_states
         WHERE user_id = ? AND tmdb_id = ? AND media_type = ?`
      )
      .get(user.id, exists.tmdb_id, exists.media_type) as
      | { status: string; personal_rating: number | null; note: string | null; watched_at: string | null }
      | undefined;

    const nextRating = personalRating === undefined ? prev?.personal_rating ?? null : personalRating;
    const nextNote = note === undefined ? prev?.note ?? null : note;

    // watched_at rules: set automatically on first switch to watched; preserve on note/rating edits; clear when leaving watched
    let nextWatchedAt: string | null = null;
    if (status === 'watched') {
      if (watchedAt !== undefined) {
        nextWatchedAt = watchedAt;
      } else if (prev?.status === 'watched') {
        nextWatchedAt = prev.watched_at ?? resolveCuratedDay();
      } else {
        nextWatchedAt = resolveCuratedDay();
      }
    }

    db.prepare(
      `INSERT INTO userdata.user_states (user_id, tmdb_id, media_type, status, personal_rating, note, watched_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(user_id, tmdb_id, media_type) DO UPDATE SET
         status = excluded.status,
         personal_rating = excluded.personal_rating,
         note = excluded.note,
         watched_at = excluded.watched_at,
         updated_at = datetime('now')`
    ).run(user.id, exists.tmdb_id, exists.media_type, status, nextRating, nextNote, nextWatchedAt);

    const updated = db
      .prepare(
        `SELECT status, personal_rating, note, watched_at, updated_at
         FROM userdata.user_states
         WHERE user_id = ? AND tmdb_id = ? AND media_type = ?`
      )
      .get(user.id, exists.tmdb_id, exists.media_type) as any;

    // Trigger depth=1 snowball recommendation sync ONLY when catalog is writable (zero cinebox.db writes in READ_ONLY_MODE)
    if (
      !configManager.readOnly &&
      (status === 'watching' || status === 'watchlist' || status === 'watched') &&
      configManager.get().tmdbApiKey
    ) {
      jobWorker.enqueue('snowball_recommend', { mediaId }, 10);
    }

    return c.json({
      mediaId,
      userState: {
        status: updated.status,
        personalRating: updated.personal_rating,
        note: updated.note,
        watchedAt: updated.watched_at,
        updatedAt: updated.updated_at,
      },
    });
  });

  app.post('/media/:id/refine', async (c) => {
    const mediaId = Number(c.req.param('id'));
    if (!Number.isFinite(mediaId)) return c.json({ error: 'Invalid media id' }, 400);
    try {
      const result = await ai.refineMediaItem(mediaId, { force: true });
      if (result.skipped) {
        return c.json({ ok: false, skipped: true, message: result.reason ?? '已跳过' }, 400);
      }
      return c.json({ ok: true, result });
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
    }
  });

  app.patch('/media/:id/douban', async (c) => {
    const mediaId = Number(c.req.param('id'));
    if (!Number.isFinite(mediaId)) return c.json({ error: 'Invalid media id' }, 400);

    const parsed = doubanPatchSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: '豆瓣评分须为 1.0–10.0 或留空', details: parsed.error.flatten() }, 400);
    }

    const row = db
      .prepare(
        `SELECT id, douban_id, rating_imdb, imdb_votes, rating_tmdb, rating_rt,
                rating_rt_audience, rating_mc, rating_letterboxd
         FROM media_items WHERE id = ?`
      )
      .get(mediaId) as
      | {
          id: number;
          douban_id: string | null;
          rating_imdb: number | null;
          imdb_votes: number | null;
          rating_tmdb: number | null;
          rating_rt: number | null;
          rating_rt_audience: number | null;
          rating_mc: number | null;
          rating_letterboxd: number | null;
        }
      | undefined;

    if (!row) return c.json({ error: 'Media not found' }, 404);

    const nextDoubanRating =
      parsed.data.doubanRating === null ? null : Number(parsed.data.doubanRating.toFixed(1));

    let nextDoubanId: string | null = row.douban_id;
    if (parsed.data.doubanId !== undefined) {
      if (parsed.data.doubanId === null) {
        nextDoubanId = null;
      } else {
        const trimmed = parsed.data.doubanId.trim();
        if (!trimmed) {
          nextDoubanId = null;
        } else {
          const urlMatch = trimmed.match(/movie\.douban\.com\/subject\/(\d+)/i);
          if (urlMatch) {
            nextDoubanId = urlMatch[1];
          } else if (/^\d+$/.test(trimmed)) {
            nextDoubanId = trimmed;
          } else {
            return c.json({ error: '豆瓣链接或条目 ID 格式无效（请输入数字 ID 或 douban.com/subject/xxx）' }, 400);
          }
        }
      }
    }

    const effective = computeEffectiveRating({
      imdb: row.rating_imdb,
      douban: nextDoubanRating,
      letterboxd: row.rating_letterboxd,
      tmdb: row.rating_tmdb,
    });

    db.prepare(
      `UPDATE media_items
       SET rating_douban = ?,
           douban_id = ?,
           effective_rating = ?,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(nextDoubanRating, nextDoubanId, effective, mediaId);

    return c.json({
      ok: true,
      id: mediaId,
      doubanId: nextDoubanId,
      effectiveRating: effective,
      ratings: {
        tmdb: row.rating_tmdb,
        imdb: row.rating_imdb,
        imdbVotes: row.imdb_votes,
        rt: row.rating_rt,
        rtAudience: row.rating_rt_audience,
        mc: row.rating_mc,
        letterboxd: row.rating_letterboxd,
        douban: nextDoubanRating,
      },
    });
  });

  app.post('/media/:id/ratings', async (c) => {
    const mediaId = Number(c.req.param('id'));
    if (!Number.isFinite(mediaId)) return c.json({ error: 'Invalid media id' }, 400);
    try {
      const result = await ratings.fetchRatingsForMedia(mediaId, { force: true });
      if (result.skipped) {
        return c.json({ ok: false, skipped: true, message: result.reason ?? '已跳过' }, 400);
      }
      return c.json({ ok: true, result });
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
    }
  });

  app.post('/media/:id/refresh', async (c) => {
    const mediaId = Number(c.req.param('id'));
    if (!Number.isFinite(mediaId)) return c.json({ error: 'Invalid media id' }, 400);

    const row = db
      .prepare(`SELECT id, tmdb_id, media_type, source_tag FROM media_items WHERE id = ?`)
      .get(mediaId) as
      | { id: number; tmdb_id: number; media_type: 'movie' | 'tv'; source_tag: string | null }
      | undefined;

    if (!row) return c.json({ error: 'Media not found' }, 404);
    if (row.tmdb_id >= 910001 && row.tmdb_id <= 910099) {
      return c.json({ error: '演示条目不支持联网同步 TMDB 资料' }, 400);
    }
    if (!configManager.get().tmdbApiKey.trim()) {
      return c.json({ error: '尚未配置 TMDB API Key' }, 400);
    }

    try {
      await tmdb.syncMediaDetail(row.tmdb_id, row.media_type, row.source_tag || 'manual', {
        cacheImages: false,
        interactive: true,
      });
      const updated = db
        .prepare(
          `SELECT id, release_date, episode_status, rating_tmdb, tmdb_synced_at
           FROM media_items WHERE id = ?`
        )
        .get(mediaId) as {
        id: number;
        release_date: string | null;
        episode_status: string | null;
        rating_tmdb: number | null;
        tmdb_synced_at: string | null;
      };
      return c.json({
        ok: true,
        id: updated.id,
        releaseDate: updated.release_date,
        episodeStatus: updated.episode_status,
        ratingTmdb: updated.rating_tmdb,
        tmdbSyncedAt: updated.tmdb_synced_at,
      });
    } catch (err) {
      if (err instanceof QuotaLimitError) {
        return c.json({ error: err.message }, 429);
      }
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
    }
  });

  return app;
}
