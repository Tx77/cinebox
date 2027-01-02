import { Hono } from 'hono';
import type { PersonDetail, PersonSummary } from '@cinebox/shared';
import type { CineboxDb } from '../db/index.js';
import { hydrateMediaCards, mediaSelectWithUser, mediaUrlFromPath, safeUserId, type RawMediaRow } from '../db/mapper.js';
import type { TmdbService } from '../services/tmdb.js';
import type { ConfigManager } from '../config.js';
import { getPersonAwardSummaries } from './awards.js';
import { getCurrentUserId } from './auth.js';

export function createPeopleRoutes(
  db: CineboxDb,
  tmdb: TmdbService,
  configManager: ConfigManager
): Hono {
  const app = new Hono();

  app.get('/people', (c) => {
    const q = (c.req.query('q') || '').trim();
    const userId = getCurrentUserId(c);
    const uid = safeUserId(userId);
    const params: (string | number)[] = [];
    let where = '';
    if (q) {
      where = 'WHERE p.name_zh LIKE ? OR p.name_original LIKE ?';
      params.push(`%${q}%`, `%${q}%`);
    }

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

    const rows = db
      .prepare(
        `SELECT p.id, p.tmdb_person_id, p.name_zh, p.name_original, p.profile_path, p.known_for_role,
                COUNT(DISTINCT mc.media_id) AS works_count,
                ${userSelect}
         FROM people p
         LEFT JOIN media_credits mc ON mc.person_id = p.id
         ${userJoin}
         ${where}
         GROUP BY p.id
         ORDER BY works_count DESC, p.id ASC
         LIMIT 60`
      )
      .all(...params) as any[];

    const items: PersonSummary[] = rows.map((r) => ({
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

    return c.json({ items });
  });

  app.get('/people/:id', async (c) => {
    const id = Number(c.req.param('id'));
    if (!Number.isFinite(id)) return c.json({ error: 'Invalid person id' }, 400);

    let p = db
      .prepare(`SELECT * FROM people WHERE id = ?`)
      .get(id) as any | undefined;
    if (!p) return c.json({ error: 'Person not found' }, 404);

    if (!configManager.readOnly && !p.biography && configManager.get().tmdbApiKey) {
      const updated = await tmdb.enrichPersonProfile(id).catch(() => false);
      if (updated) {
        p = db.prepare(`SELECT * FROM people WHERE id = ?`).get(id) as any;
      }
    }

    const userId = getCurrentUserId(c);
    const workRows = db
      .prepare(
        `${mediaSelectWithUser(userId)}
         JOIN media_credits mc ON mc.media_id = m.id
         WHERE mc.person_id = ?
         GROUP BY m.id
         ORDER BY COALESCE(m.release_year, 0) DESC, COALESCE(m.rating_imdb, m.rating_tmdb, 0) DESC`
      )
      .all(id) as unknown as RawMediaRow[];

    const roleRows = db
      .prepare(`SELECT media_id, role_type, character_name FROM media_credits WHERE person_id = ?`)
      .all(id) as { media_id: number; role_type: string; character_name: string | null }[];

    const rolesMap = new Map<number, { roles: string[]; characterName: string | null }>();
    for (const rr of roleRows) {
      const entry = rolesMap.get(rr.media_id) ?? { roles: [], characterName: null };
      if (!entry.roles.includes(rr.role_type)) entry.roles.push(rr.role_type);
      if (!entry.characterName && rr.character_name) entry.characterName = rr.character_name;
      rolesMap.set(rr.media_id, entry);
    }

    const hydrated = hydrateMediaCards(db, workRows);
    const works = hydrated.map((w) => {
      const info = rolesMap.get(w.id) ?? { roles: [], characterName: null };
      return { ...w, roles: info.roles, characterName: info.characterName };
    });

    const detail: PersonDetail = {
      id: p.id,
      tmdbPersonId: p.tmdb_person_id,
      nameZh: p.name_zh,
      nameOriginal: p.name_original,
      profileUrl: mediaUrlFromPath(p.profile_path),
      biography: p.biography,
      birthday: p.birthday,
      placeOfBirth: p.place_of_birth,
      knownForRole: p.known_for_role,
      stats: {
        totalWorks: works.length,
        watchedWorks: works.filter((w) => w.userState?.status === 'watched').length,
        watchlistWorks: works.filter((w) => w.userState?.status === 'watchlist').length,
      },
      works,
      awards: (() => {
        const summaries = getPersonAwardSummaries(db, p.tmdb_person_id);
        return summaries[0] ?? null;
      })(),
      awardsByBody: getPersonAwardSummaries(db, p.tmdb_person_id),
    };

    return c.json(detail);
  });

  app.post('/people/:id/sync', async (c) => {
    const id = Number(c.req.param('id'));
    if (!Number.isFinite(id)) return c.json({ error: 'Invalid person id' }, 400);
    try {
      const synced = await tmdb.syncPersonFilmography(id);
      return c.json({ ok: true, synced });
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
    }
  });

  return app;
}
