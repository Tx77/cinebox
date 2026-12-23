import { Hono } from 'hono';
import { GENRE_DEFS, type HomePayload } from '@cinebox/shared';
import type { CineboxDb } from '../db/index.js';
import { MEDIA_SELECT_WITH_USER, hydrateMediaCards, type RawMediaRow } from '../db/mapper.js';

export function createHomeRoutes(db: CineboxDb): Hono {
  const app = new Hono();

  app.get('/home', (c) => {
    const totalRow = db
      .prepare(
        `SELECT
           COUNT(*) AS total,
           SUM(CASE WHEN tmdb_id BETWEEN 910001 AND 910099 THEN 1 ELSE 0 END) AS demo_cnt
         FROM media_items`
      )
      .get() as { total: number; demo_cnt: number | null };

    const totalItems = Number(totalRow.total || 0);
    const demoItems = Number(totalRow.demo_cnt || 0);

    // Hero: 4-5 high-profile items with backdrop, excluding skipped
    const heroRows = db
      .prepare(
        `${MEDIA_SELECT_WITH_USER}
         WHERE m.backdrop_path IS NOT NULL
           AND (u.status IS NULL OR u.status != 'skipped')
         ORDER BY m.is_hero_candidate DESC, m.popularity DESC, COALESCE(m.rating_imdb, m.rating_tmdb, 0) DESC
         LIMIT 5`
      )
      .all() as unknown as RawMediaRow[];

    // Watching: conditional row for TV shows currently watching
    const watchingRows = db
      .prepare(
        `${MEDIA_SELECT_WITH_USER}
         WHERE u.status = 'watching'
         ORDER BY u.updated_at DESC
         LIMIT 12`
      )
      .all() as unknown as RawMediaRow[];

    // Trending 16:9 row
    const trendingRows = db
      .prepare(
        `${MEDIA_SELECT_WITH_USER}
         WHERE (u.status IS NULL OR u.status != 'skipped')
         ORDER BY CASE WHEN m.source_tag = 'trending' THEN 0 ELSE 1 END, m.release_year DESC, m.popularity DESC
         LIMIT 12`
      )
      .all() as unknown as RawMediaRow[];

    // Top 10: Bayesian weighted rating to prevent obscure 2-vote items from dominating
    const avgRow = db
      .prepare(`SELECT AVG(COALESCE(rating_imdb, rating_tmdb)) AS avg_r FROM media_items WHERE rating_tmdb IS NOT NULL OR rating_imdb IS NOT NULL`)
      .get() as { avg_r: number | null };
    const globalAvg = avgRow.avg_r ?? 7.0;
    const minVotes = totalItems > 20 ? 200 : 10;

    const top10Rows = db
      .prepare(
        `${MEDIA_SELECT_WITH_USER}
         WHERE (u.status IS NULL OR u.status != 'skipped')
           AND (m.rating_imdb IS NOT NULL OR m.rating_tmdb IS NOT NULL)
         ORDER BY (
           (CAST(m.vote_count AS REAL) / (m.vote_count + ?)) * COALESCE(m.rating_imdb, m.rating_tmdb, 0)
           + (CAST(? AS REAL) / (m.vote_count + ?)) * ?
         ) DESC, m.popularity DESC
         LIMIT 10`
      )
      .all(minVotes, minVotes, minVotes, globalAvg) as unknown as RawMediaRow[];

    // Recommended ("因为你喜欢..."): anchored on most recently watched or watchlist item
    const anchor = db
      .prepare(
        `SELECT m.id, m.title_zh, m.title_original
         FROM user_states u
         JOIN media_items m ON m.id = u.media_id
         WHERE u.status IN ('watched', 'watchlist', 'watching')
         ORDER BY CASE u.status WHEN 'watched' THEN 0 WHEN 'watching' THEN 1 ELSE 2 END, u.updated_at DESC
         LIMIT 1`
      )
      .get() as { id: number; title_zh: string | null; title_original: string } | undefined;

    let recommended: HomePayload['recommended'] = null;
    if (anchor) {
      const recRows = db
        .prepare(
          `${MEDIA_SELECT_WITH_USER}
           JOIN media_relations r ON r.target_media_id = m.id
           WHERE r.source_media_id = ?
             AND (u.status IS NULL OR u.status != 'skipped')
           ORDER BY r.rank ASC
           LIMIT 10`
        )
        .all(anchor.id) as unknown as RawMediaRow[];

      if (recRows.length > 0) {
        recommended = {
          anchorTitleZh: anchor.title_zh,
          anchorTitleOriginal: anchor.title_original,
          items: hydrateMediaCards(db, recRows),
        };
      }
    }

    // Archaeology: classics from <= 2023
    const archRows = db
      .prepare(
        `${MEDIA_SELECT_WITH_USER}
         WHERE (m.release_year IS NULL OR m.release_year <= 2023)
           AND (u.status IS NULL OR u.status != 'skipped')
         ORDER BY CASE WHEN m.source_tag = 'archaeology' THEN 0 ELSE 1 END, COALESCE(m.rating_imdb, m.rating_tmdb, 0) DESC
         LIMIT 12`
      )
      .all() as unknown as RawMediaRow[];

    // Genre covers for catalog pills
    const genreCovers: Record<string, string> = {};
    for (const def of GENRE_DEFS) {
      const row = db
        .prepare(
          `SELECT m.backdrop_path
           FROM media_genres mg
           JOIN media_items m ON m.id = mg.media_id
           WHERE mg.genre_key = ? AND m.backdrop_path IS NOT NULL
           ORDER BY m.popularity DESC
           LIMIT 1`
        )
        .get(def.key) as { backdrop_path: string } | undefined;
      if (row?.backdrop_path) {
        genreCovers[def.key] = `/media/${row.backdrop_path.replace(/^\/+/, '')}`;
      }
    }

    const payload: HomePayload = {
      hero: hydrateMediaCards(db, heroRows),
      watching: hydrateMediaCards(db, watchingRows),
      trending: hydrateMediaCards(db, trendingRows),
      top10: hydrateMediaCards(db, top10Rows),
      recommended,
      archaeology: hydrateMediaCards(db, archRows),
      genreCovers,
      stats: {
        totalItems,
        demoItems,
        realItems: Math.max(0, totalItems - demoItems),
      },
    };

    return c.json(payload);
  });

  return app;
}
