import { Hono } from 'hono';
import { z } from 'zod';
import type { PersonSummary, SearchResponse } from '@cinebox/shared';
import type { CineboxDb } from '../db/index.js';
import { hydrateMediaCards, mediaSelectWithUser, mediaUrlFromPath, safeUserId, type RawMediaRow } from '../db/mapper.js';
import type { TmdbService } from '../services/tmdb.js';
import { getCurrentUserId } from './auth.js';

const importSchema = z.object({
  tmdbId: z.number().int().positive(),
  mediaType: z.enum(['movie', 'tv']),
  initialStatus: z.enum(['watching', 'watchlist', 'watched', 'skipped']).optional(),
});

function escapeFtsPhrase(q: string): string {
  return `"${q.replaceAll('"', '""')}"`;
}

export function createSearchRoutes(db: CineboxDb, tmdb: TmdbService): Hono {
  const app = new Hono();

  app.get('/search', (c) => {
    const raw = (c.req.query('q') || '').trim();
    if (!raw) {
      const empty: SearchResponse = { query: '', media: [], people: [] };
      return c.json(empty);
    }
    const userId = getCurrentUserId(c);
    const uid = safeUserId(userId);

    const compact = raw.replace(/\s+/g, '');
    let mediaRows: RawMediaRow[] = [];

    // FTS5 trigram only indexes >= 3 character sequences; fallback to LIKE for short queries (e.g. "沙丘").
    if (compact.length >= 3) {
      try {
        mediaRows = db
          .prepare(
            `${mediaSelectWithUser(userId)}
             JOIN media_fts f ON f.media_id = m.id
             WHERE media_fts MATCH ?
             ORDER BY m.popularity DESC
             LIMIT 16`
          )
          .all(escapeFtsPhrase(raw)) as unknown as RawMediaRow[];
      } catch {
        mediaRows = [];
      }
    }

    if (mediaRows.length === 0) {
      const like = `%${raw}%`;
      mediaRows = db
        .prepare(
          `${mediaSelectWithUser(userId)}
           WHERE m.title_zh LIKE ?
              OR m.title_original LIKE ?
              OR m.imdb_id LIKE ?
              OR EXISTS (
                SELECT 1 FROM media_credits mc
                JOIN people p ON p.id = mc.person_id
                WHERE mc.media_id = m.id AND (p.name_zh LIKE ? OR p.name_original LIKE ?)
              )
           ORDER BY m.popularity DESC
           LIMIT 16`
        )
        .all(like, like, like, like, like) as unknown as RawMediaRow[];
    }

    const like = `%${raw}%`;
    const userSelect =
      uid > 0
        ? `COUNT(DISTINCT CASE WHEN u.status = 'watched' THEN mc.media_id END) AS watched_count,
           COUNT(DISTINCT CASE WHEN u.status = 'watchlist' THEN mc.media_id END) AS watchlist_count`
        : `0 AS watched_count, 0 AS watchlist_count`;
    const userJoin =
      uid > 0
        ? `LEFT JOIN media_items m ON m.id = mc.media_id
           LEFT JOIN userdata.user_states u ON u.user_id = ${uid} AND u.tmdb_id = m.tmdb_id AND u.media_type = m.media_type`
        : '';
    const personRows = db
      .prepare(
        `SELECT p.id, p.tmdb_person_id, p.name_zh, p.name_original, p.profile_path, p.known_for_role,
                COUNT(DISTINCT mc.media_id) AS works_count,
                ${userSelect}
         FROM people p
         LEFT JOIN media_credits mc ON mc.person_id = p.id
         ${userJoin}
         WHERE p.name_zh LIKE ? OR p.name_original LIKE ?
         GROUP BY p.id
         ORDER BY works_count DESC
         LIMIT 8`
      )
      .all(like, like) as any[];

    const people: PersonSummary[] = personRows.map((r) => ({
      id: r.id,
      tmdbPersonId: r.tmdb_person_id,
      nameZh: r.name_zh,
      nameOriginal: r.name_original,
      profileUrl: mediaUrlFromPath(r.profile_path),
      knownForRole: r.known_for_role,
      worksCount: Number(r.works_count || 0),
      watchedCount: Number(r.watched_count || 0),
      watchlistCount: Number(r.watchlist_count || 0),
    }));

    const payload: SearchResponse = {
      query: raw,
      media: hydrateMediaCards(db, mediaRows),
      people,
    };
    return c.json(payload);
  });

  app.get('/tmdb/search', async (c) => {
    const q = (c.req.query('q') || '').trim();
    if (!q) return c.json({ results: [] });
    try {
      const results = await tmdb.searchOnline(q);
      return c.json({ results });
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err), results: [] }, 400);
    }
  });

  app.post('/tmdb/import', async (c) => {
    const userId = getCurrentUserId(c);
    const parsed = importSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Invalid import payload' }, 400);
    try {
      const mediaId = await tmdb.importFromTmdb(
        parsed.data.tmdbId,
        parsed.data.mediaType,
        parsed.data.initialStatus,
        userId
      );
      const row = db
        .prepare(`${mediaSelectWithUser(userId)} WHERE m.id = ?`)
        .get(mediaId) as unknown as RawMediaRow | undefined;
      return c.json({
        ok: true,
        mediaId,
        item: row ? hydrateMediaCards(db, [row])[0] : null,
      });
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
    }
  });

  return app;
}
