import { Hono } from 'hono';
import { CORE_REGION_COUNTRIES, REGION_MAP, YEAR_STOP_MAP, type CatalogResponse } from '@cinebox/shared';
import type { CineboxDb } from '../db/index.js';
import { MEDIA_SELECT_WITH_USER, hydrateMediaCards, type RawMediaRow } from '../db/mapper.js';

function buildCatalogWhere(query: Record<string, string | undefined>): {
  whereSql: string;
  params: (string | number)[];
} {
  const clauses: string[] = ['1=1'];
  const params: (string | number)[] = [];

  const type = query.type;
  if (type === 'movie' || type === 'tv') {
    clauses.push('m.media_type = ?');
    params.push(type);
  }

  const section = query.section;
  if (section === 'trending') {
    clauses.push("m.source_tag = 'trending'");
  } else if (section === 'top_rated') {
    clauses.push('(m.rating_imdb IS NOT NULL OR m.rating_tmdb IS NOT NULL) AND m.vote_count >= 100');
  } else if (section === 'archaeology') {
    clauses.push('(m.release_year IS NOT NULL AND m.release_year <= 2023)');
  }

  const genre = query.genre;
  if (genre && genre !== 'all') {
    clauses.push('EXISTS (SELECT 1 FROM media_genres mg WHERE mg.media_id = m.id AND mg.genre_key = ?)');
    params.push(genre);
  }

  const region = query.region;
  if (region && region !== 'all') {
    if (region === 'other') {
      const ph = CORE_REGION_COUNTRIES.map(() => '?').join(',');
      clauses.push(`(m.origin_country IS NULL OR m.origin_country NOT IN (${ph}))`);
      params.push(...CORE_REGION_COUNTRIES);
    } else {
      const def = REGION_MAP.get(region);
      if (def && def.countries.length > 0) {
        const ph = def.countries.map(() => '?').join(',');
        clauses.push(`m.origin_country IN (${ph})`);
        params.push(...def.countries);
      }
    }
  }

  const provider = query.provider;
  if (provider && provider !== 'all') {
    clauses.push('EXISTS (SELECT 1 FROM media_providers mp WHERE mp.media_id = m.id AND mp.provider_key = ?)');
    params.push(provider);
  }

  const studio = query.studio?.trim();
  if (studio) {
    clauses.push(
      "m.studios_json IS NOT NULL AND m.studios_json != '' AND EXISTS (SELECT 1 FROM json_each(m.studios_json) WHERE value = ?)"
    );
    params.push(studio);
  }

  const yearStop = query.yearStop;
  if (yearStop && yearStop !== 'all') {
    const def = YEAR_STOP_MAP.get(yearStop);
    if (def && def.minYear !== null && def.maxYear !== null) {
      clauses.push('m.release_year BETWEEN ? AND ?');
      params.push(def.minYear, def.maxYear);
    } else if (/^\d{4}$/.test(yearStop)) {
      clauses.push('m.release_year = ?');
      params.push(Number(yearStop));
    }
  }

  const vibe = query.vibe;
  if (vibe && vibe.trim()) {
    clauses.push('EXISTS (SELECT 1 FROM media_vibe_tags vt WHERE vt.media_id = m.id AND vt.tag = ?)');
    params.push(vibe.trim());
  }

  const minRating = query.minRating ? Number(query.minRating) : 0;
  if (Number.isFinite(minRating) && minRating > 0) {
    clauses.push('m.effective_rating >= ?');
    params.push(minRating);
  }

  const includeSkipped = query.includeSkipped === 'true';
  if (!includeSkipped) {
    clauses.push("(u.status IS NULL OR u.status != 'skipped')");
  }

  const hideWatched = query.hideWatched === 'true';
  if (hideWatched) {
    clauses.push("(u.status IS NULL OR u.status != 'watched')");
  }

  return { whereSql: clauses.join(' AND '), params };
}

export function createCatalogRoutes(db: CineboxDb): Hono {
  const app = new Hono();

  app.get('/catalog/count', (c) => {
    const q = c.req.query();
    const { whereSql, params } = buildCatalogWhere(q);
    const row = db
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM media_items m
         LEFT JOIN user_states u ON u.media_id = m.id
         WHERE ${whereSql}`
      )
      .get(...params) as { cnt: number };

    return c.json({ count: Number(row.cnt || 0) });
  });

  app.get('/catalog', (c) => {
    const q = c.req.query();
    const { whereSql, params } = buildCatalogWhere(q);

    const page = Math.max(1, Number(q.page || 1) || 1);
    const limit = Math.min(100, Math.max(1, Number(q.limit || 24) || 24));
    const offset = (page - 1) * limit;

    const sort = q.sort || 'rating';
    let orderSql = 'm.effective_rating DESC, m.popularity DESC';
    let orderParams: (string | number)[] = [];

    if (q.section === 'top_rated' && sort === 'rating') {
      // Match Home Top 10 Bayesian weighted rating so View-All continues seamlessly
      const cntRow = db.prepare(`SELECT COUNT(*) AS total FROM media_items`).get() as { total: number };
      const avgRow = db
        .prepare(`SELECT AVG(COALESCE(rating_imdb, rating_tmdb)) AS avg_r FROM media_items WHERE rating_tmdb IS NOT NULL OR rating_imdb IS NOT NULL`)
        .get() as { avg_r: number | null };
      const globalAvg = avgRow.avg_r ?? 7.0;
      const minVotes = Number(cntRow.total || 0) > 20 ? 200 : 10;
      orderSql = `(
        (CAST(m.vote_count AS REAL) / (m.vote_count + ?)) * COALESCE(m.rating_imdb, m.rating_tmdb, 0)
        + (CAST(? AS REAL) / (m.vote_count + ?)) * ?
      ) DESC, m.popularity DESC`;
      orderParams = [minVotes, minVotes, minVotes, globalAvg];
    } else if (sort === 'year') {
      orderSql = 'COALESCE(m.release_year, 0) DESC, m.effective_rating DESC';
    } else if (sort === 'popularity') {
      orderSql = 'm.popularity DESC, m.effective_rating DESC';
    } else if (sort === 'recent') {
      orderSql = 'm.created_at DESC, m.id DESC';
    }

    const totalRow = db
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM media_items m
         LEFT JOIN user_states u ON u.media_id = m.id
         WHERE ${whereSql}`
      )
      .get(...params) as { cnt: number };
    const total = Number(totalRow.cnt || 0);

    const rows = db
      .prepare(
        `${MEDIA_SELECT_WITH_USER}
         WHERE ${whereSql}
         ORDER BY ${orderSql}
         LIMIT ? OFFSET ?`
      )
      .all(...params, ...orderParams, limit, offset) as unknown as RawMediaRow[];

    const payload: CatalogResponse = {
      items: hydrateMediaCards(db, rows),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };

    return c.json(payload);
  });

  return app;
}
