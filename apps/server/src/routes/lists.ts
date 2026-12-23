import { Hono } from 'hono';
import { z } from 'zod';
import type { ListsPayload } from '@cinebox/shared';
import type { CineboxDb } from '../db/index.js';
import { MEDIA_SELECT_WITH_USER, hydrateMediaCards, type RawMediaRow } from '../db/mapper.js';

const createCollectionSchema = z.object({
  name: z.string().trim().min(1).max(60),
  description: z.string().trim().max(240).optional(),
});

const itemBodySchema = z.object({
  mediaId: z.number().int().positive(),
});

export function createListsRoutes(db: CineboxDb): Hono {
  const app = new Hono();

  app.get('/lists', (c) => {
    const rows = db
      .prepare(
        `${MEDIA_SELECT_WITH_USER}
         WHERE u.status IS NOT NULL
         ORDER BY u.updated_at DESC`
      )
      .all() as unknown as RawMediaRow[];

    const hydrated = hydrateMediaCards(db, rows);
    const watching = hydrated.filter((i) => i.userState?.status === 'watching');
    const watchlist = hydrated.filter((i) => i.userState?.status === 'watchlist');
    const watched = hydrated.filter((i) => i.userState?.status === 'watched');
    const skipped = hydrated.filter((i) => i.userState?.status === 'skipped');

    const colRows = db
      .prepare(`SELECT id, name, description, created_at, updated_at FROM collections ORDER BY updated_at DESC`)
      .all() as { id: number; name: string; description: string | null; created_at: string; updated_at: string }[];

    const collections = colRows.map((col) => {
      const itemRows = db
        .prepare(
          `${MEDIA_SELECT_WITH_USER}
           JOIN collection_items ci ON ci.media_id = m.id
           WHERE ci.collection_id = ?
           ORDER BY ci.added_at DESC`
        )
        .all(col.id) as unknown as RawMediaRow[];
      const items = hydrateMediaCards(db, itemRows);
      return {
        id: col.id,
        name: col.name,
        description: col.description,
        itemCount: items.length,
        coverUrls: items.map((i) => i.posterUrl).filter((u): u is string => Boolean(u)).slice(0, 4),
        createdAt: col.created_at,
        updatedAt: col.updated_at,
        items,
      };
    });

    const payload: ListsPayload = {
      watching,
      watchlist,
      watched,
      skipped,
      collections,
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
    const q = c.req.query();
    const status = q.status || 'watchlist';
    const genre = q.genre;
    const maxRuntime = q.maxRuntime ? Number(q.maxRuntime) : 0;

    const clauses: string[] = ['u.status = ?'];
    const params: (string | number)[] = [status];

    if (genre && genre !== 'all') {
      clauses.push('EXISTS (SELECT 1 FROM media_genres mg WHERE mg.media_id = m.id AND mg.genre_key = ?)');
      params.push(genre);
    }
    if (Number.isFinite(maxRuntime) && maxRuntime > 0) {
      clauses.push('(m.runtime_minutes IS NULL OR m.runtime_minutes <= ?)');
      params.push(maxRuntime);
    }

    const row = db
      .prepare(
        `${MEDIA_SELECT_WITH_USER}
         WHERE ${clauses.join(' AND ')}
         ORDER BY RANDOM()
         LIMIT 1`
      )
      .get(...params) as unknown as RawMediaRow | undefined;

    if (!row) return c.json({ item: null });
    return c.json({ item: hydrateMediaCards(db, [row])[0] });
  });

  app.get('/collections', (c) => {
    const rows = db
      .prepare(`SELECT id, name, description, created_at, updated_at FROM collections ORDER BY updated_at DESC`)
      .all() as any[];
    return c.json({
      items: rows.map((r) => {
        const cnt = (
          db.prepare(`SELECT COUNT(*) AS cnt FROM collection_items WHERE collection_id = ?`).get(r.id) as {
            cnt: number;
          }
        ).cnt;
        return {
          id: r.id,
          name: r.name,
          description: r.description,
          itemCount: Number(cnt || 0),
          coverUrls: [],
          createdAt: r.created_at,
          updatedAt: r.updated_at,
        };
      }),
    });
  });

  app.post('/collections', async (c) => {
    const parsed = createCollectionSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Invalid collection payload' }, 400);

    const res = db
      .prepare(`INSERT INTO collections (name, description) VALUES (?, ?)`)
      .run(parsed.data.name, parsed.data.description ?? null);
    const id = Number(res.lastInsertRowid);
    const row = db.prepare(`SELECT id, name, description, created_at, updated_at FROM collections WHERE id = ?`).get(id) as any;
    return c.json(
      {
        id: row.id,
        name: row.name,
        description: row.description,
        itemCount: 0,
        coverUrls: [],
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      },
      201
    );
  });

  app.delete('/collections/:id', (c) => {
    const id = Number(c.req.param('id'));
    if (!Number.isFinite(id)) return c.json({ error: 'Invalid id' }, 400);
    db.prepare(`DELETE FROM collections WHERE id = ?`).run(id);
    return c.json({ ok: true });
  });

  app.post('/collections/:id/items', async (c) => {
    const colId = Number(c.req.param('id'));
    const parsed = itemBodySchema.safeParse(await c.req.json().catch(() => null));
    if (!Number.isFinite(colId) || !parsed.success) return c.json({ error: 'Invalid request' }, 400);

    db.prepare(`INSERT OR IGNORE INTO collection_items (collection_id, media_id) VALUES (?, ?)`).run(
      colId,
      parsed.data.mediaId
    );
    db.prepare(`UPDATE collections SET updated_at = datetime('now') WHERE id = ?`).run(colId);
    return c.json({ ok: true });
  });

  app.delete('/collections/:id/items/:mediaId', (c) => {
    const colId = Number(c.req.param('id'));
    const mediaId = Number(c.req.param('mediaId'));
    if (!Number.isFinite(colId) || !Number.isFinite(mediaId)) return c.json({ error: 'Invalid request' }, 400);

    db.prepare(`DELETE FROM collection_items WHERE collection_id = ? AND media_id = ?`).run(colId, mediaId);
    db.prepare(`UPDATE collections SET updated_at = datetime('now') WHERE id = ?`).run(colId);
    return c.json({ ok: true });
  });

  return app;
}
