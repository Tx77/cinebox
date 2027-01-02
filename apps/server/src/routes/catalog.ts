import { Hono } from 'hono';
import { CORE_REGION_COUNTRIES, REGION_MAP, YEAR_STOP_MAP, type CatalogResponse, type MediaType } from '@cinebox/shared';
import type { CineboxDb } from '../db/index.js';
import { hydrateMediaCards, mediaSelectWithUser, safeUserId, type RawMediaRow } from '../db/mapper.js';
import { resolveCuratedDay } from '../services/tonight-picker.js';
import { TOP_RATED_MAX_ITEMS, buildTopRatedSpec } from '../services/top-rated.js';
import { getCurrentUserId } from './auth.js';

function getTotalMediaCount(db: CineboxDb): number {
  const row = db.prepare(`SELECT COUNT(*) AS total FROM media_items`).get() as { total: number };
  return Number(row.total || 0);
}

function buildCatalogWhere(
  query: Record<string, string | undefined>,
  ctx: { totalItems: number; curatedDay: string; userId: number | null }
): {
  whereSql: string;
  params: (string | number)[];
  topSpec: ReturnType<typeof buildTopRatedSpec> | null;
} {
  const clauses: string[] = ['1=1'];
  const params: (string | number)[] = [];
  let topSpec: ReturnType<typeof buildTopRatedSpec> | null = null;

  const type = query.type;
  const resolvedType: 'all' | MediaType = type === 'movie' || type === 'tv' ? type : 'all';
  if (type === 'movie' || type === 'tv') {
    clauses.push('m.media_type = ?');
    params.push(type);
  }

  const section = query.section;
  if (section === 'trending') {
    clauses.push("m.source_tag = 'trending'");
  } else if (section === 'top_rated') {
    const topScope: 'recent' | 'all' = query.topScope === 'recent' ? 'recent' : 'all';
    topSpec = buildTopRatedSpec({
      totalItems: ctx.totalItems,
      type: resolvedType,
      topScope,
      curatedDay: ctx.curatedDay,
    });
    clauses.push(`(${topSpec.whereSql})`);
    params.push(...topSpec.whereParams);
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

  const uid = safeUserId(ctx.userId);
  if (uid > 0) {
    const includeSkipped = query.includeSkipped === 'true';
    if (!includeSkipped) {
      clauses.push("(u.status IS NULL OR u.status != 'skipped')");
    }

    const hideWatched = query.hideWatched === 'true';
    if (hideWatched) {
      clauses.push("(u.status IS NULL OR u.status != 'watched')");
    }
  }

  return { whereSql: clauses.join(' AND '), params, topSpec };
}

export function createCatalogRoutes(db: CineboxDb): Hono {
  const app = new Hono();

  app.get('/catalog/count', (c) => {
    const q = c.req.query();
    const userId = getCurrentUserId(c);
    const uid = safeUserId(userId);
    const totalItems = getTotalMediaCount(db);
    const curatedDay = resolveCuratedDay();
    const { whereSql, params } = buildCatalogWhere(q, { totalItems, curatedDay, userId });
    const joinSql =
      uid > 0
        ? `LEFT JOIN userdata.user_states u ON u.user_id = ${uid} AND u.tmdb_id = m.tmdb_id AND u.media_type = m.media_type`
        : '';
    const row = db
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM media_items m
         ${joinSql}
         WHERE ${whereSql}`
      )
      .get(...params) as { cnt: number };

    const rawCount = Number(row.cnt || 0);
    const count = q.section === 'top_rated' ? Math.min(rawCount, TOP_RATED_MAX_ITEMS) : rawCount;
    return c.json({ count });
  });

  app.get('/catalog', (c) => {
    const q = c.req.query();
    const userId = getCurrentUserId(c);
    const uid = safeUserId(userId);
    const totalItems = getTotalMediaCount(db);
    const curatedDay = resolveCuratedDay();
    const { whereSql, params, topSpec } = buildCatalogWhere(q, { totalItems, curatedDay, userId });
    const joinSql =
      uid > 0
        ? `LEFT JOIN userdata.user_states u ON u.user_id = ${uid} AND u.tmdb_id = m.tmdb_id AND u.media_type = m.media_type`
        : '';

    const isTopRated = q.section === 'top_rated';
    const page = Math.max(1, Number(q.page || 1) || 1);
    const limit = Math.min(100, Math.max(1, Number(q.limit || 24) || 24));
    const offset = (page - 1) * limit;

    const sort = q.sort || 'rating';
    let orderSql = 'm.effective_rating DESC, m.popularity DESC';
    let orderParams: (string | number)[] = [];

    if (isTopRated && sort === 'rating' && topSpec) {
      orderSql = topSpec.orderSql;
      orderParams = topSpec.orderParams;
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
         ${joinSql}
         WHERE ${whereSql}`
      )
      .get(...params) as { cnt: number };
    const rawTotal = Number(totalRow.cnt || 0);
    const total = isTopRated ? Math.min(rawTotal, TOP_RATED_MAX_ITEMS) : rawTotal;

    const effectiveLimit = isTopRated ? Math.max(0, Math.min(limit, TOP_RATED_MAX_ITEMS - offset)) : limit;
    const rows =
      effectiveLimit > 0
        ? (db
            .prepare(
              `${mediaSelectWithUser(userId)}
               WHERE ${whereSql}
               ORDER BY ${orderSql}
               LIMIT ? OFFSET ?`
            )
            .all(...params, ...orderParams, effectiveLimit, offset) as unknown as RawMediaRow[])
        : [];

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
