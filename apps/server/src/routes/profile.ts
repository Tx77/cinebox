import { Hono } from 'hono';
import { z } from 'zod';
import {
  getGenreLabel,
  type BackupPayload,
  type MediaCard,
  type MediaType,
  type ProfileDirectorStat,
  type ProfileGenreStat,
  type ProfilePayload,
  type UserSessionSummary,
} from '@cinebox/shared';
import { withTransaction, type CineboxDb } from '../db/index.js';
import { hydrateMediaCards, mediaSelectWithUser, mediaUrlFromPath, type RawMediaRow } from '../db/mapper.js';
import { parseFavoriteMediaJson, toPublicUser, type RawUserRow } from '../services/auth.js';
import { resolveCuratedDay } from '../services/tonight-picker.js';
import { clearSessionCookie, getCurrentSessionId, getCurrentUser } from './auth.js';

export const MAX_IMPORT_BYTES = 2 * 1024 * 1024; // Strict 2MB personal JSON import limit
const MAX_COLLECTIONS_PER_USER = 100;

const profileUpdateSchema = z.object({
  displayName: z.string().trim().min(1, '昵称不能为空').max(40, '昵称最多 40 字').optional(),
  bio: z.string().trim().max(240, '简介最多 240 字').nullable().optional(),
  avatarUrl: z
    .string()
    .trim()
    .max(400)
    .nullable()
    .optional()
    .refine(
      (v) => v == null || v === '' || (v.startsWith('/media/') && !v.includes('..')),
      '头像仅支持片库内资源路径或使用首字母徽标'
    ),
  bannerTmdbId: z.number().int().positive().nullable().optional(),
  bannerMediaType: z.enum(['movie', 'tv']).nullable().optional(),
  favoriteMedia: z
    .array(
      z.object({
        tmdbId: z.number().int().positive(),
        mediaType: z.enum(['movie', 'tv']),
      })
    )
    .max(4, '最多选择 4 部银幕挚爱')
    .optional(),
  defaultCopyFormat: z.enum(['original_year', 'zh', 'imdb_id']).optional(),
});

export const personalBackupSchema = z.object({
  version: z.literal(1),
  exportedAt: z.string().optional(),
  userStates: z
    .array(
      z.object({
        tmdbId: z.number().int().positive(),
        mediaType: z.enum(['movie', 'tv']),
        titleOriginal: z.string().max(200).optional().default(''),
        status: z.enum(['watching', 'watchlist', 'watched', 'skipped']),
        personalRating: z.number().int().min(1).max(10).nullable().optional(),
        note: z.string().max(600).nullable().optional(),
        watchedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
        updatedAt: z.string().max(40).optional(),
        progressText: z.string().max(80).nullable().optional(),
      })
    )
    .max(5000)
    .default([]),
  collections: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(60),
        description: z.string().max(240).nullable().optional(),
        isPinned: z.boolean().optional(),
        items: z
          .array(
            z.object({
              tmdbId: z.number().int().positive(),
              mediaType: z.enum(['movie', 'tv']),
              sortOrder: z.number().int().min(-10000).max(10000).optional(),
            })
          )
          .max(1000)
          .default([]),
      })
    )
    .max(MAX_COLLECTIONS_PER_USER)
    .default([]),
});

export function importPersonalBackup(
  db: CineboxDb,
  userId: number,
  data: z.infer<typeof personalBackupSchema>
): {
  restoredStates: number;
  skippedStates: number;
  restoredCollections: number;
  skippedCollections: number;
  restoredCollectionItems: number;
} {
  return withTransaction(db, () => {
    const upsertState = db.prepare(
      `INSERT INTO userdata.user_states (user_id, tmdb_id, media_type, status, personal_rating, note, watched_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')))
       ON CONFLICT(user_id, tmdb_id, media_type) DO UPDATE SET
         status = excluded.status,
         personal_rating = excluded.personal_rating,
         note = excluded.note,
         watched_at = excluded.watched_at,
         updated_at = excluded.updated_at`
    );

    let restoredStates = 0;
    for (const s of data.userStates) {
      const watchedAt =
        s.status === 'watched'
          ? s.watchedAt ??
            (s.updatedAt && /^\d{4}-\d{2}-\d{2}/.test(s.updatedAt) ? s.updatedAt.slice(0, 10) : null)
          : null;
      upsertState.run(
        userId,
        s.tmdbId,
        s.mediaType,
        s.status,
        s.personalRating ?? null,
        s.note ?? null,
        watchedAt,
        s.updatedAt ?? null
      );
      restoredStates++;
    }

    const countRow = db
      .prepare(`SELECT COUNT(*) AS cnt FROM userdata.collections WHERE user_id = ?`)
      .get(userId) as { cnt: number };
    let currentColCount = Number(countRow.cnt || 0);

    const findCol = db.prepare(`SELECT id FROM userdata.collections WHERE user_id = ? AND name = ? LIMIT 1`);
    const insertCol = db.prepare(
      `INSERT INTO userdata.collections (user_id, name, description, is_pinned) VALUES (?, ?, ?, ?)`
    );
    const insertColItem = db.prepare(
      `INSERT OR IGNORE INTO userdata.collection_items (collection_id, tmdb_id, media_type, sort_order) VALUES (?, ?, ?, ?)`
    );

    let restoredCollections = 0;
    let skippedCollections = 0;
    let restoredCollectionItems = 0;
    for (const col of data.collections) {
      const existing = findCol.get(userId, col.name) as { id: number } | undefined;
      let colId: number;
      if (existing) {
        colId = existing.id;
      } else {
        if (currentColCount >= MAX_COLLECTIONS_PER_USER) {
          skippedCollections++;
          continue;
        }
        const ins = insertCol.run(userId, col.name, col.description ?? null, col.isPinned ? 1 : 0);
        colId = Number(ins.lastInsertRowid);
        currentColCount++;
        restoredCollections++;
      }
      for (const item of col.items) {
        const res = insertColItem.run(colId, item.tmdbId, item.mediaType, item.sortOrder ?? 0);
        if (Number(res.changes ?? 0) > 0) restoredCollectionItems++;
      }
    }

    return {
      restoredStates,
      skippedStates: 0,
      restoredCollections,
      skippedCollections,
      restoredCollectionItems,
    };
  });
}

export function createProfileRoutes(db: CineboxDb): Hono {
  const app = new Hono();

  app.get('/profile', (c) => {
    const authUser = getCurrentUser(c);
    if (!authUser) return c.json({ error: '请先登录', authRequired: true }, 401);

    const userRow = db
      .prepare(`SELECT * FROM userdata.users WHERE id = ?`)
      .get(authUser.id) as unknown as RawUserRow | undefined;
    if (!userRow) return c.json({ error: '用户不存在' }, 404);
    const user = toPublicUser(userRow);

    const today = resolveCuratedDay();
    const currentYear = Number(today.slice(0, 4));
    const yearPrefix = `${currentYear}-`;

    const countsRow = db
      .prepare(
        `SELECT
           SUM(CASE WHEN status = 'watched' THEN 1 ELSE 0 END) AS watched_cnt,
           SUM(CASE WHEN status = 'watching' THEN 1 ELSE 0 END) AS watching_cnt,
           SUM(CASE WHEN status = 'watchlist' THEN 1 ELSE 0 END) AS watchlist_cnt,
           SUM(CASE WHEN status = 'skipped' THEN 1 ELSE 0 END) AS skipped_cnt,
           AVG(CASE WHEN personal_rating IS NOT NULL THEN personal_rating ELSE NULL END) AS avg_rating,
           SUM(CASE WHEN status = 'watched' AND COALESCE(watched_at, date(updated_at)) LIKE ? THEN 1 ELSE 0 END) AS this_year_cnt
         FROM userdata.user_states
         WHERE user_id = ?`
      )
      .get(`${yearPrefix}%`, user.id) as {
      watched_cnt: number | null;
      watching_cnt: number | null;
      watchlist_cnt: number | null;
      skipped_cnt: number | null;
      avg_rating: number | null;
      this_year_cnt: number | null;
    };

    const colCntRow = db
      .prepare(`SELECT COUNT(*) AS cnt FROM userdata.collections WHERE user_id = ?`)
      .get(user.id) as { cnt: number };

    // Honest screen hours: movie runtime sum + TV episode runtime (only single runtime unit when no per-episode tracking)
    const hoursRow = db
      .prepare(
        `SELECT COALESCE(SUM(
           CASE
             WHEN m.media_type = 'movie' THEN COALESCE(m.runtime_minutes, 0)
             ELSE COALESCE(m.runtime_minutes, 0)
           END
         ), 0) AS total_minutes
         FROM userdata.user_states u
         JOIN media_items m ON m.tmdb_id = u.tmdb_id AND m.media_type = u.media_type
         WHERE u.user_id = ? AND u.status = 'watched'`
      )
      .get(user.id) as { total_minutes: number | null };

    const sessionsCntRow = db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM userdata.user_sessions
         WHERE user_id = ? AND expires_at > datetime('now')`
      )
      .get(user.id) as { cnt: number };

    // Favorites in exact user order
    const favRefs = parseFavoriteMediaJson(userRow.favorite_media_json);
    let favorites: MediaCard[] = [];
    if (favRefs.length > 0) {
      const pairCond = favRefs.map(() => `(m.tmdb_id = ? AND m.media_type = ?)`).join(' OR ');
      const pairParams = favRefs.flatMap((f) => [f.tmdbId, f.mediaType]);
      const favRows = db
        .prepare(`${mediaSelectWithUser(user.id)} WHERE ${pairCond}`)
        .all(...pairParams) as unknown as RawMediaRow[];
      const hydratedFavs = hydrateMediaCards(db, favRows);
      const favMap = new Map(hydratedFavs.map((m) => [`${m.tmdbId}:${m.mediaType}`, m]));
      favorites = favRefs
        .map((ref) => favMap.get(`${ref.tmdbId}:${ref.mediaType}`) ?? null)
        .filter((x): x is MediaCard => x !== null);
    }

    // Recent diary (watched items ordered by watched_at DESC, updated_at DESC)
    const diaryRows = db
      .prepare(
        `${mediaSelectWithUser(user.id)}
         WHERE u.status = 'watched'
         ORDER BY COALESCE(u.watched_at, date(u.updated_at)) DESC, u.updated_at DESC
         LIMIT 12`
      )
      .all() as unknown as RawMediaRow[];
    const recentDiary = hydrateMediaCards(db, diaryRows);

    // Banner ambient still (user-picked -> first favorite with backdrop -> top watched backdrop)
    let bannerUrl: string | null = null;
    let bannerMediaTitle: string | null = null;
    if (user.bannerTmdbId && user.bannerMediaType) {
      const bRow = db
        .prepare(
          `SELECT title_zh, title_original, backdrop_path, poster_path
           FROM media_items WHERE tmdb_id = ? AND media_type = ? LIMIT 1`
        )
        .get(user.bannerTmdbId, user.bannerMediaType) as
        | { title_zh: string | null; title_original: string; backdrop_path: string | null; poster_path: string | null }
        | undefined;
      if (bRow) {
        bannerUrl = mediaUrlFromPath(bRow.backdrop_path || bRow.poster_path);
        bannerMediaTitle = bRow.title_zh || bRow.title_original;
      }
    }
    if (!bannerUrl) {
      const favBackdrop = favorites.find((f) => Boolean(f.backdropUrl));
      if (favBackdrop) {
        bannerUrl = favBackdrop.backdropUrl;
        bannerMediaTitle = favBackdrop.titleZh || favBackdrop.titleOriginal;
      } else {
        const watchedBackdrop = db
          .prepare(
            `SELECT m.title_zh, m.title_original, m.backdrop_path
             FROM userdata.user_states u
             JOIN media_items m ON m.tmdb_id = u.tmdb_id AND m.media_type = u.media_type
             WHERE u.user_id = ? AND u.status = 'watched' AND m.backdrop_path IS NOT NULL
             ORDER BY COALESCE(u.personal_rating, 0) DESC, COALESCE(u.watched_at, date(u.updated_at)) DESC
             LIMIT 1`
          )
          .get(user.id) as
          | { title_zh: string | null; title_original: string; backdrop_path: string | null }
          | undefined;
        if (watchedBackdrop) {
          bannerUrl = mediaUrlFromPath(watchedBackdrop.backdrop_path);
          bannerMediaTitle = watchedBackdrop.title_zh || watchedBackdrop.title_original;
        }
      }
    }

    // Normalized genre taste spectrum (strictly from user's watched items)
    const genreRows = db
      .prepare(
        `SELECT mg.genre_key, COUNT(DISTINCT m.id) AS cnt
         FROM userdata.user_states u
         JOIN media_items m ON m.tmdb_id = u.tmdb_id AND m.media_type = u.media_type
         JOIN media_genres mg ON mg.media_id = m.id
         WHERE u.user_id = ? AND u.status = 'watched'
         GROUP BY mg.genre_key
         ORDER BY cnt DESC, mg.genre_key ASC
         LIMIT 6`
      )
      .all(user.id) as { genre_key: string; cnt: number }[];
    const totalGenreHits = genreRows.reduce((acc, g) => acc + Number(g.cnt || 0), 0);
    const genreSpectrum: ProfileGenreStat[] = genreRows.map((g) => ({
      genreKey: g.genre_key,
      labelZh: getGenreLabel(g.genre_key, 'zh'),
      labelEn: getGenreLabel(g.genre_key, 'en'),
      count: Number(g.cnt || 0),
      percent: totalGenreHits > 0 ? Math.round((Number(g.cnt || 0) / totalGenreHits) * 100) : 0,
    }));

    // Frequently watched directors (strictly from user's watched items)
    const directorRows = db
      .prepare(
        `SELECT p.id, p.name_zh, p.name_original, p.profile_path, COUNT(DISTINCT m.id) AS cnt
         FROM userdata.user_states u
         JOIN media_items m ON m.tmdb_id = u.tmdb_id AND m.media_type = u.media_type
         JOIN media_credits mc ON mc.media_id = m.id AND mc.role_type = 'director'
         JOIN people p ON p.id = mc.person_id
         WHERE u.user_id = ? AND u.status = 'watched'
         GROUP BY p.id
         ORDER BY cnt DESC, CASE WHEN p.profile_path IS NOT NULL AND p.profile_path != '' THEN 0 ELSE 1 END, p.id ASC
         LIMIT 6`
      )
      .all(user.id) as {
      id: number;
      name_zh: string | null;
      name_original: string;
      profile_path: string | null;
      cnt: number;
    }[];
    const topDirectors: ProfileDirectorStat[] = directorRows.map((d) => ({
      id: Number(d.id),
      nameZh: d.name_zh,
      nameOriginal: d.name_original,
      profileUrl: mediaUrlFromPath(d.profile_path),
      watchedCount: Number(d.cnt || 0),
    }));

    const payload: ProfilePayload = {
      user,
      bannerUrl,
      bannerMediaTitle,
      stats: {
        watchedCount: Number(countsRow.watched_cnt || 0),
        watchingCount: Number(countsRow.watching_cnt || 0),
        watchlistCount: Number(countsRow.watchlist_cnt || 0),
        skippedCount: Number(countsRow.skipped_cnt || 0),
        collectionsCount: Number(colCntRow.cnt || 0),
        totalHours: Math.round(Number(hoursRow.total_minutes || 0) / 60),
        avgPersonalRating:
          countsRow.avg_rating != null && Number.isFinite(countsRow.avg_rating)
            ? Math.round(Number(countsRow.avg_rating) * 10) / 10
            : null,
        watchedThisYearCount: Number(countsRow.this_year_cnt || 0),
        currentYear,
      },
      favorites,
      recentDiary,
      genreSpectrum,
      topDirectors,
      sessionsCount: Number(sessionsCntRow.cnt || 0),
    };

    return c.json(payload);
  });

  app.put('/profile', async (c) => {
    const authUser = getCurrentUser(c);
    if (!authUser) return c.json({ error: '请先登录', authRequired: true }, 401);

    const parsed = profileUpdateSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message || '资料格式无效' }, 400);
    }

    const current = db
      .prepare(`SELECT * FROM userdata.users WHERE id = ?`)
      .get(authUser.id) as unknown as RawUserRow | undefined;
    if (!current) return c.json({ error: '用户不存在' }, 404);

    const d = parsed.data;
    const nextDisplayName = d.displayName ?? current.display_name;
    const nextBio = d.bio === undefined ? current.bio : d.bio ? d.bio : null;
    const nextAvatar =
      d.avatarUrl === undefined ? current.avatar_url : d.avatarUrl ? d.avatarUrl : null;

    let nextBannerId = d.bannerTmdbId === undefined ? current.banner_tmdb_id : d.bannerTmdbId;
    let nextBannerType = d.bannerMediaType === undefined ? current.banner_media_type : d.bannerMediaType;
    if (d.bannerTmdbId === null || d.bannerMediaType === null) {
      nextBannerId = null;
      nextBannerType = null;
    } else if ((nextBannerId && !nextBannerType) || (!nextBannerId && nextBannerType)) {
      return c.json({ error: '氛围剧照必须同时指定 tmdbId 与 mediaType' }, 400);
    }

    let nextFavoritesJson = current.favorite_media_json;
    if (d.favoriteMedia !== undefined) {
      const seen = new Set<string>();
      const deduped: { tmdbId: number; mediaType: MediaType }[] = [];
      for (const f of d.favoriteMedia) {
        const k = `${f.tmdbId}:${f.mediaType}`;
        if (!seen.has(k)) {
          seen.add(k);
          deduped.push({ tmdbId: f.tmdbId, mediaType: f.mediaType });
        }
        if (deduped.length >= 4) break;
      }
      nextFavoritesJson = JSON.stringify(deduped);
    }

    const nextCopyFormat = d.defaultCopyFormat ?? current.default_copy_format;

    db.prepare(
      `UPDATE userdata.users
       SET display_name = ?,
           bio = ?,
           avatar_url = ?,
           banner_tmdb_id = ?,
           banner_media_type = ?,
           favorite_media_json = ?,
           default_copy_format = ?,
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      nextDisplayName,
      nextBio,
      nextAvatar,
      nextBannerId,
      nextBannerType,
      nextFavoritesJson,
      nextCopyFormat,
      authUser.id
    );

    const updated = db
      .prepare(`SELECT * FROM userdata.users WHERE id = ?`)
      .get(authUser.id) as unknown as RawUserRow;

    return c.json({ ok: true, user: toPublicUser(updated) });
  });

  app.get('/profile/sessions', (c) => {
    const authUser = getCurrentUser(c);
    if (!authUser) return c.json({ error: '请先登录', authRequired: true }, 401);
    const currentSessionId = getCurrentSessionId(c);

    // Explicitly omit token_hash so session secrets never leave the DB
    const rows = db
      .prepare(
        `SELECT id, device_label, ip_hint, expires_at, last_seen_at, created_at
         FROM userdata.user_sessions
         WHERE user_id = ? AND expires_at > datetime('now')
         ORDER BY CASE WHEN id = ? THEN 0 ELSE 1 END, last_seen_at DESC`
      )
      .all(authUser.id, currentSessionId ?? -1) as {
      id: number;
      device_label: string | null;
      ip_hint: string | null;
      expires_at: string;
      last_seen_at: string;
      created_at: string;
    }[];

    const items: UserSessionSummary[] = rows.map((r) => ({
      id: Number(r.id),
      deviceLabel: r.device_label ?? null,
      ipHint: r.ip_hint ?? null,
      expiresAt: r.expires_at,
      lastSeenAt: r.last_seen_at,
      createdAt: r.created_at,
      isCurrent: Number(r.id) === currentSessionId,
    }));

    return c.json({ items });
  });

  app.delete('/profile/sessions/:id', (c) => {
    const authUser = getCurrentUser(c);
    if (!authUser) return c.json({ error: '请先登录', authRequired: true }, 401);
    const currentSessionId = getCurrentSessionId(c);
    const rawId = c.req.param('id');

    if (rawId === 'others') {
      const res = db
        .prepare(`DELETE FROM userdata.user_sessions WHERE user_id = ? AND id != ?`)
        .run(authUser.id, currentSessionId ?? -1);
      return c.json({ ok: true, removedCount: Number(res.changes ?? 0), revokedCurrent: false });
    }

    const sessionId = Number(rawId);
    if (!Number.isInteger(sessionId) || sessionId <= 0) {
      return c.json({ error: '无效会话 ID' }, 400);
    }

    const res = db
      .prepare(`DELETE FROM userdata.user_sessions WHERE id = ? AND user_id = ?`)
      .run(sessionId, authUser.id);
    if (Number(res.changes ?? 0) === 0) {
      return c.json({ error: '会话不存在' }, 404);
    }
    const revokedCurrent = sessionId === currentSessionId;
    if (revokedCurrent) {
      clearSessionCookie(c);
    }
    return c.json({ ok: true, removedCount: 1, revokedCurrent });
  });

  app.get('/profile/export', (c) => {
    const authUser = getCurrentUser(c);
    if (!authUser) return c.json({ error: '请先登录', authRequired: true }, 401);

    const stateRows = db
      .prepare(
        `SELECT u.tmdb_id, u.media_type, COALESCE(m.title_original, '') AS title_original,
                u.status, u.personal_rating, u.note, u.watched_at, u.updated_at
         FROM userdata.user_states u
         LEFT JOIN media_items m ON m.tmdb_id = u.tmdb_id AND m.media_type = u.media_type
         WHERE u.user_id = ?
         ORDER BY u.updated_at DESC`
      )
      .all(authUser.id) as any[];

    const colRows = db
      .prepare(
        `SELECT id, name, description, is_pinned
         FROM userdata.collections
         WHERE user_id = ?
         ORDER BY is_pinned DESC, sort_order ASC, updated_at DESC`
      )
      .all(authUser.id) as { id: number; name: string; description: string | null; is_pinned: number }[];

    const getColItems = db.prepare(
      `SELECT ci.tmdb_id, ci.media_type, ci.sort_order
       FROM userdata.collection_items ci
       WHERE ci.collection_id = ?
       ORDER BY ci.sort_order ASC, ci.added_at DESC`
    );

    const payload: BackupPayload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      userStates: stateRows.map((r) => ({
        tmdbId: Number(r.tmdb_id),
        mediaType: r.media_type,
        titleOriginal: r.title_original,
        status: r.status,
        personalRating: r.personal_rating ?? null,
        note: r.note ?? null,
        watchedAt: r.watched_at ?? null,
        updatedAt: r.updated_at,
      })),
      collections: colRows.map((col) => {
        const items = getColItems.all(col.id) as {
          tmdb_id: number;
          media_type: MediaType;
          sort_order: number;
        }[];
        return {
          name: col.name,
          description: col.description ?? null,
          isPinned: Boolean(col.is_pinned),
          items: items.map((i) => ({
            tmdbId: Number(i.tmdb_id),
            mediaType: i.media_type,
            sortOrder: Number(i.sort_order || 0),
          })),
        };
      }),
    };

    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const safeUser = authUser.username.replace(/[^a-zA-Z0-9_.-]/g, '_');
    return c.body(JSON.stringify(payload, null, 2), 200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="cinebox-profile-${safeUser}-${stamp}.json"`,
    });
  });

  app.post('/profile/import', async (c) => {
    const authUser = getCurrentUser(c);
    if (!authUser) return c.json({ error: '请先登录', authRequired: true }, 401);

    const contentLengthHeader = c.req.header('content-length');
    if (contentLengthHeader) {
      const declared = Number(contentLengthHeader);
      if (Number.isFinite(declared) && declared > MAX_IMPORT_BYTES) {
        return c.json({ error: '导入文件不能超过 2MB' }, 413);
      }
    }

    const rawText = await c.req.text();
    if (Buffer.byteLength(rawText, 'utf8') > MAX_IMPORT_BYTES) {
      return c.json({ error: '导入文件不能超过 2MB' }, 413);
    }

    let rawJson: unknown;
    try {
      rawJson = JSON.parse(rawText);
    } catch {
      return c.json({ error: 'JSON 解析失败，请检查文件内容' }, 400);
    }

    const parsed = personalBackupSchema.safeParse(rawJson);
    if (!parsed.success) {
      return c.json({ error: '备份文件格式不正确', details: parsed.error.flatten() }, 400);
    }

    const summary = importPersonalBackup(db, authUser.id, parsed.data);

    return c.json({ ok: true, ...summary });
  });

  return app;
}
