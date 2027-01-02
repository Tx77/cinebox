import { Hono } from 'hono';
import { z } from 'zod';
import { computeEffectiveRating, type CollectionDetail, type CollectionSummary, type ListsPayload, type MediaType } from '@cinebox/shared';
import type { CineboxDb } from '../db/index.js';
import { hydrateMediaCards, mediaSelectWithUser, mediaUrlFromPath, type RawMediaRow } from '../db/mapper.js';
import { parseExcludeIds, pickRandomFromList } from '../services/tonight-picker.js';
import { getCurrentUser } from './auth.js';

const createCollectionSchema = z.object({
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().max(240).optional(),
  coverTmdbId: z.number().int().positive().nullable().optional(),
  coverMediaType: z.enum(['movie', 'tv']).nullable().optional(),
  isPinned: z.boolean().optional(),
});

const updateCollectionSchema = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  description: z.string().trim().max(240).nullable().optional(),
  coverTmdbId: z.number().int().positive().nullable().optional(),
  coverMediaType: z.enum(['movie', 'tv']).nullable().optional(),
  isPinned: z.boolean().optional(),
  sortOrder: z.number().int().min(-10000).max(10000).optional(),
});

const itemBodySchema = z.object({
  mediaId: z.number().int().positive(),
});

function loadCollectionCoverUrls(db: CineboxDb, colId: number, coverTmdbId: number | null, coverMediaType: MediaType | null): string[] {
  const urls: string[] = [];
  if (coverTmdbId && coverMediaType) {
    const row = db
      .prepare(`SELECT poster_path FROM media_items WHERE tmdb_id = ? AND media_type = ? LIMIT 1`)
      .get(coverTmdbId, coverMediaType) as { poster_path: string | null } | undefined;
    const u = mediaUrlFromPath(row?.poster_path ?? null);
    if (u) urls.push(u);
  }
  if (urls.length < 3) {
    const rows = db
      .prepare(
        `SELECT m.poster_path
         FROM userdata.collection_items ci
         JOIN media_items m ON m.tmdb_id = ci.tmdb_id AND m.media_type = ci.media_type
         WHERE ci.collection_id = ? AND m.poster_path IS NOT NULL
         ORDER BY ci.sort_order ASC, ci.added_at DESC
         LIMIT 4`
      )
      .all(colId) as { poster_path: string | null }[];
    for (const r of rows) {
      const u = mediaUrlFromPath(r.poster_path);
      if (u && !urls.includes(u)) urls.push(u);
      if (urls.length >= 3) break;
    }
  }
  return urls;
}

export function createListsRoutes(db: CineboxDb): Hono {
  const app = new Hono();

  app.get('/lists', (c) => {
    const user = getCurrentUser(c);
    if (!user) return c.json({ error: '请先登录', authRequired: true }, 401);

    const rows = db
      .prepare(
        `${mediaSelectWithUser(user.id)}
         WHERE u.status IS NOT NULL
         ORDER BY u.updated_at DESC`
      )
      .all() as unknown as RawMediaRow[];

    const hydrated = hydrateMediaCards(db, rows);
    const watching = hydrated.filter((i) => i.userState?.status === 'watching');
    const watchlist = hydrated.filter((i) => i.userState?.status === 'watchlist');
    const watched = hydrated
      .filter((i) => i.userState?.status === 'watched')
      .sort((a, b) => {
        const da = a.userState?.watchedAt || a.userState?.updatedAt?.slice(0, 10) || '';
        const dbDate = b.userState?.watchedAt || b.userState?.updatedAt?.slice(0, 10) || '';
        if (dbDate !== da) return dbDate.localeCompare(da);
        return (b.userState?.updatedAt || '').localeCompare(a.userState?.updatedAt || '');
      });
    const skipped = hydrated.filter((i) => i.userState?.status === 'skipped');

    const colRows = db
      .prepare(
        `SELECT id, name, description, cover_tmdb_id, cover_media_type, is_pinned, sort_order, created_at, updated_at
         FROM userdata.collections
         WHERE user_id = ?
         ORDER BY is_pinned DESC, sort_order ASC, updated_at DESC`
      )
      .all(user.id) as {
      id: number;
      name: string;
      description: string | null;
      cover_tmdb_id: number | null;
      cover_media_type: MediaType | null;
      is_pinned: number;
      sort_order: number;
      created_at: string;
      updated_at: string;
    }[];

    const collections = colRows.map((col) => {
      const itemRows = db
        .prepare(
          `${mediaSelectWithUser(user.id)}
           JOIN userdata.collection_items ci ON ci.tmdb_id = m.tmdb_id AND ci.media_type = m.media_type
           WHERE ci.collection_id = ?
           ORDER BY ci.sort_order ASC, ci.added_at DESC`
        )
        .all(col.id) as unknown as RawMediaRow[];
      const items = hydrateMediaCards(db, itemRows);
      const totalCntRow = db
        .prepare(`SELECT COUNT(*) AS cnt FROM userdata.collection_items WHERE collection_id = ?`)
        .get(col.id) as { cnt: number };
      return {
        id: Number(col.id),
        name: col.name,
        description: col.description,
        coverTmdbId: col.cover_tmdb_id ?? null,
        coverMediaType: col.cover_media_type ?? null,
        isPinned: Boolean(col.is_pinned),
        sortOrder: Number(col.sort_order || 0),
        itemCount: Number(totalCntRow.cnt || items.length),
        coverUrls: loadCollectionCoverUrls(db, col.id, col.cover_tmdb_id, col.cover_media_type),
        createdAt: col.created_at,
        updatedAt: col.updated_at,
        items,
      };
    });

    const collectionIdsByMediaId: Record<number, number[]> = {};
    for (const col of collections) {
      for (const item of col.items) {
        const list = collectionIdsByMediaId[item.id] ?? [];
        if (!list.includes(col.id)) list.push(col.id);
        collectionIdsByMediaId[item.id] = list;
      }
    }

    const payload: ListsPayload = {
      watching,
      watchlist,
      watched,
      skipped,
      collections,
      collectionIdsByMediaId,
      counts: {
        watching: watching.length,
        watchlist: watchlist.length,
        watched: watched.length,
        skipped: skipped.length,
        collections: collections.length,
      },
    };
    return c.json(payload);
  });

  app.get('/lists/random', (c) => {
    const user = getCurrentUser(c);
    if (!user) return c.json({ error: '请先登录', authRequired: true }, 401);

    const q = c.req.query();
    const status = q.status || 'watchlist';
    const genre = q.genre;
    const maxRuntime = q.maxRuntime ? Number(q.maxRuntime) : 0;
    const collectionIdRaw = q.collectionId ? Number(q.collectionId) : undefined;
    if (collectionIdRaw !== undefined && (!Number.isInteger(collectionIdRaw) || collectionIdRaw <= 0)) {
      return c.json({ error: 'Invalid collectionId' }, 400);
    }
    const excludeIds = parseExcludeIds(q.exclude);

    const item = pickRandomFromList(db, {
      userId: user.id,
      status,
      collectionId: collectionIdRaw,
      genre,
      maxRuntime,
      excludeIds,
    });

    return c.json({ item });
  });

  app.get('/collections', (c) => {
    const user = getCurrentUser(c);
    if (!user) return c.json({ error: '请先登录', authRequired: true }, 401);

    const rows = db
      .prepare(
        `SELECT id, name, description, cover_tmdb_id, cover_media_type, is_pinned, sort_order, created_at, updated_at
         FROM userdata.collections
         WHERE user_id = ?
         ORDER BY is_pinned DESC, sort_order ASC, updated_at DESC`
      )
      .all(user.id) as any[];
    const items: CollectionSummary[] = rows.map((r) => {
      const cnt = (
        db.prepare(`SELECT COUNT(*) AS cnt FROM userdata.collection_items WHERE collection_id = ?`).get(r.id) as {
          cnt: number;
        }
      ).cnt;
      return {
        id: Number(r.id),
        name: r.name,
        description: r.description,
        coverTmdbId: r.cover_tmdb_id ?? null,
        coverMediaType: r.cover_media_type ?? null,
        isPinned: Boolean(r.is_pinned),
        sortOrder: Number(r.sort_order || 0),
        itemCount: Number(cnt || 0),
        coverUrls: loadCollectionCoverUrls(db, r.id, r.cover_tmdb_id ?? null, r.cover_media_type ?? null),
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      };
    });
    return c.json({ items });
  });

  app.post('/collections', async (c) => {
    const user = getCurrentUser(c);
    if (!user) return c.json({ error: '请先登录', authRequired: true }, 401);

    const countRow = db
      .prepare(`SELECT COUNT(*) AS cnt FROM userdata.collections WHERE user_id = ?`)
      .get(user.id) as { cnt: number };
    if (Number(countRow.cnt || 0) >= 100) {
      return c.json({ error: '单个账号最多创建 100 个合集' }, 400);
    }

    const parsed = createCollectionSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Invalid collection payload' }, 400);

    const coverTmdbId = parsed.data.coverTmdbId ?? null;
    const coverMediaType = parsed.data.coverMediaType ?? null;
    if ((coverTmdbId && !coverMediaType) || (!coverTmdbId && coverMediaType)) {
      return c.json({ error: 'coverTmdbId 和 coverMediaType 必须成对指定' }, 400);
    }

    const res = db
      .prepare(
        `INSERT INTO userdata.collections (user_id, name, description, cover_tmdb_id, cover_media_type, is_pinned, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, 0)`
      )
      .run(
        user.id,
        parsed.data.name,
        parsed.data.description ?? null,
        coverTmdbId,
        coverMediaType,
        parsed.data.isPinned ? 1 : 0
      );
    const id = Number(res.lastInsertRowid);
    const row = db
      .prepare(
        `SELECT id, name, description, cover_tmdb_id, cover_media_type, is_pinned, sort_order, created_at, updated_at
         FROM userdata.collections WHERE id = ? AND user_id = ?`
      )
      .get(id, user.id) as any;
    return c.json(
      {
        id: Number(row.id),
        name: row.name,
        description: row.description,
        coverTmdbId: row.cover_tmdb_id ?? null,
        coverMediaType: row.cover_media_type ?? null,
        isPinned: Boolean(row.is_pinned),
        sortOrder: Number(row.sort_order || 0),
        itemCount: 0,
        coverUrls: loadCollectionCoverUrls(db, id, row.cover_tmdb_id ?? null, row.cover_media_type ?? null),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      },
      201
    );
  });

  app.get('/collections/:id', (c) => {
    const user = getCurrentUser(c);
    if (!user) return c.json({ error: '请先登录', authRequired: true }, 401);

    const colId = Number(c.req.param('id'));
    if (!Number.isInteger(colId) || colId <= 0) return c.json({ error: 'Invalid collection id' }, 400);

    const col = db
      .prepare(
        `SELECT id, name, description, cover_tmdb_id, cover_media_type, is_pinned, sort_order, created_at, updated_at
         FROM userdata.collections
         WHERE id = ? AND user_id = ?`
      )
      .get(colId, user.id) as
      | {
          id: number;
          name: string;
          description: string | null;
          cover_tmdb_id: number | null;
          cover_media_type: MediaType | null;
          is_pinned: number;
          sort_order: number;
          created_at: string;
          updated_at: string;
        }
      | undefined;
    if (!col) return c.json({ error: 'Collection not found' }, 404);

    const itemRows = db
      .prepare(
        `${mediaSelectWithUser(user.id)}
         JOIN userdata.collection_items ci ON ci.tmdb_id = m.tmdb_id AND ci.media_type = m.media_type
         WHERE ci.collection_id = ?
         ORDER BY ci.sort_order ASC, ci.added_at DESC`
      )
      .all(col.id) as unknown as RawMediaRow[];
    const items = hydrateMediaCards(db, itemRows);
    const totalCntRow = db
      .prepare(`SELECT COUNT(*) AS cnt FROM userdata.collection_items WHERE collection_id = ?`)
      .get(col.id) as { cnt: number };

    const ratingVals = items
      .map((item) => computeEffectiveRating(item.ratings))
      .filter((n) => Number.isFinite(n) && n > 0);
    const avgRating =
      ratingVals.length > 0
        ? Math.round((ratingVals.reduce((acc, v) => acc + v, 0) / ratingVals.length) * 10) / 10
        : null;

    const detail: CollectionDetail = {
      id: Number(col.id),
      name: col.name,
      description: col.description,
      coverTmdbId: col.cover_tmdb_id ?? null,
      coverMediaType: col.cover_media_type ?? null,
      isPinned: Boolean(col.is_pinned),
      sortOrder: Number(col.sort_order || 0),
      itemCount: Number(totalCntRow.cnt || items.length),
      coverUrls: loadCollectionCoverUrls(db, col.id, col.cover_tmdb_id, col.cover_media_type),
      createdAt: col.created_at,
      updatedAt: col.updated_at,
      items,
      stats: {
        totalCount: items.length,
        movieCount: items.filter((i) => i.mediaType === 'movie').length,
        tvCount: items.filter((i) => i.mediaType === 'tv').length,
        avgRating,
        watchedCount: items.filter((i) => i.userState?.status === 'watched').length,
      },
    };
    return c.json(detail);
  });

  app.put('/collections/:id', async (c) => {
    const user = getCurrentUser(c);
    if (!user) return c.json({ error: '请先登录', authRequired: true }, 401);

    const colId = Number(c.req.param('id'));
    if (!Number.isInteger(colId) || colId <= 0) return c.json({ error: 'Invalid collection id' }, 400);

    const existing = db
      .prepare(
        `SELECT id, name, description, cover_tmdb_id, cover_media_type, is_pinned, sort_order
         FROM userdata.collections
         WHERE id = ? AND user_id = ?`
      )
      .get(colId, user.id) as
      | {
          id: number;
          name: string;
          description: string | null;
          cover_tmdb_id: number | null;
          cover_media_type: MediaType | null;
          is_pinned: number;
          sort_order: number;
        }
      | undefined;
    if (!existing) return c.json({ error: 'Collection not found' }, 404);

    const parsed = updateCollectionSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Invalid collection payload' }, 400);

    const d = parsed.data;
    const nextName = d.name ?? existing.name;
    const nextDesc = d.description === undefined ? existing.description : d.description;
    let nextCoverId = d.coverTmdbId === undefined ? existing.cover_tmdb_id : d.coverTmdbId;
    let nextCoverType = d.coverMediaType === undefined ? existing.cover_media_type : d.coverMediaType;
    if (d.coverTmdbId === null || d.coverMediaType === null) {
      nextCoverId = null;
      nextCoverType = null;
    } else if ((nextCoverId && !nextCoverType) || (!nextCoverId && nextCoverType)) {
      return c.json({ error: 'coverTmdbId 和 coverMediaType 必须成对指定' }, 400);
    }
    const nextPinned = d.isPinned === undefined ? existing.is_pinned : d.isPinned ? 1 : 0;
    const nextSortOrder = d.sortOrder === undefined ? existing.sort_order : d.sortOrder;

    db.prepare(
      `UPDATE userdata.collections
       SET name = ?, description = ?, cover_tmdb_id = ?, cover_media_type = ?, is_pinned = ?, sort_order = ?, updated_at = datetime('now')
       WHERE id = ? AND user_id = ?`
    ).run(nextName, nextDesc, nextCoverId, nextCoverType, nextPinned, nextSortOrder, colId, user.id);

    const row = db
      .prepare(
        `SELECT id, name, description, cover_tmdb_id, cover_media_type, is_pinned, sort_order, created_at, updated_at
         FROM userdata.collections WHERE id = ? AND user_id = ?`
      )
      .get(colId, user.id) as any;
    const cnt = (
      db.prepare(`SELECT COUNT(*) AS cnt FROM userdata.collection_items WHERE collection_id = ?`).get(colId) as {
        cnt: number;
      }
    ).cnt;

    const summary: CollectionSummary = {
      id: Number(row.id),
      name: row.name,
      description: row.description,
      coverTmdbId: row.cover_tmdb_id ?? null,
      coverMediaType: row.cover_media_type ?? null,
      isPinned: Boolean(row.is_pinned),
      sortOrder: Number(row.sort_order || 0),
      itemCount: Number(cnt || 0),
      coverUrls: loadCollectionCoverUrls(db, colId, row.cover_tmdb_id ?? null, row.cover_media_type ?? null),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
    return c.json(summary);
  });

  app.delete('/collections/:id', (c) => {
    const user = getCurrentUser(c);
    if (!user) return c.json({ error: '请先登录', authRequired: true }, 401);

    const id = Number(c.req.param('id'));
    if (!Number.isFinite(id)) return c.json({ error: 'Invalid id' }, 400);
    const res = db.prepare(`DELETE FROM userdata.collections WHERE id = ? AND user_id = ?`).run(id, user.id);
    if (Number(res.changes ?? 0) === 0) return c.json({ error: 'Collection not found' }, 404);
    return c.json({ ok: true });
  });

  app.post('/collections/:id/items', async (c) => {
    const user = getCurrentUser(c);
    if (!user) return c.json({ error: '请先登录', authRequired: true }, 401);

    const colId = Number(c.req.param('id'));
    const parsed = itemBodySchema.safeParse(await c.req.json().catch(() => null));
    if (!Number.isFinite(colId) || !parsed.success) return c.json({ error: 'Invalid request' }, 400);

    const col = db
      .prepare(`SELECT id FROM userdata.collections WHERE id = ? AND user_id = ?`)
      .get(colId, user.id);
    if (!col) return c.json({ error: 'Collection not found' }, 404);

    const media = db
      .prepare(`SELECT tmdb_id, media_type FROM media_items WHERE id = ?`)
      .get(parsed.data.mediaId) as { tmdb_id: number; media_type: MediaType } | undefined;
    if (!media) return c.json({ error: 'Media not found' }, 404);

    db.prepare(
      `INSERT OR IGNORE INTO userdata.collection_items (collection_id, tmdb_id, media_type, sort_order)
       VALUES (?, ?, ?, 0)`
    ).run(colId, media.tmdb_id, media.media_type);
    db.prepare(`UPDATE userdata.collections SET updated_at = datetime('now') WHERE id = ? AND user_id = ?`).run(
      colId,
      user.id
    );
    return c.json({ ok: true });
  });

  app.delete('/collections/:id/items/:mediaId', (c) => {
    const user = getCurrentUser(c);
    if (!user) return c.json({ error: '请先登录', authRequired: true }, 401);

    const colId = Number(c.req.param('id'));
    const mediaId = Number(c.req.param('mediaId'));
    if (!Number.isFinite(colId) || !Number.isFinite(mediaId)) return c.json({ error: 'Invalid request' }, 400);

    const col = db
      .prepare(`SELECT id FROM userdata.collections WHERE id = ? AND user_id = ?`)
      .get(colId, user.id);
    if (!col) return c.json({ error: 'Collection not found' }, 404);

    const media = db
      .prepare(`SELECT tmdb_id, media_type FROM media_items WHERE id = ?`)
      .get(mediaId) as { tmdb_id: number; media_type: MediaType } | undefined;
    if (media) {
      db.prepare(
        `DELETE FROM userdata.collection_items WHERE collection_id = ? AND tmdb_id = ? AND media_type = ?`
      ).run(colId, media.tmdb_id, media.media_type);
    }
    db.prepare(`UPDATE userdata.collections SET updated_at = datetime('now') WHERE id = ? AND user_id = ?`).run(
      colId,
      user.id
    );
    return c.json({ ok: true });
  });

  return app;
}
