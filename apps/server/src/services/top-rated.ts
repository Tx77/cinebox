import type { MediaType, Top10TabKey } from '@cinebox/shared';
import type { CineboxDb } from '../db/index.js';
import { safeUserId } from '../db/mapper.js';

export const TOP_RATED_MAX_ITEMS = 100;

export interface TopRatedSpecInput {
  totalItems: number;
  type?: 'all' | MediaType;
  topScope?: 'recent' | 'all';
  curatedDay: string;
}

export interface TopRatedSpec {
  whereSql: string;
  whereParams: (string | number)[];
  orderSql: string;
  orderParams: (string | number)[];
}

/**
 * Shared anti-bias Bayesian ranking specification for both Home Top 10 boards
 * and Catalog `section=top_rated` (Top 100 leaderboard).
 */
export function buildTopRatedSpec({
  totalItems,
  type = 'all',
  topScope = 'all',
  curatedDay,
}: TopRatedSpecInput): TopRatedSpec {
  const currentYear = Number(curatedDay.slice(0, 4));
  const isSmallLibrary = totalItems <= 50;

  if (isSmallLibrary) {
    const clauses: string[] = ['m.effective_rating > 0'];
    const whereParams: (string | number)[] = [];
    if (type === 'movie' || type === 'tv') {
      clauses.push('m.media_type = ?');
      whereParams.push(type);
    }
    if (topScope === 'recent') {
      clauses.push('m.release_year >= ? AND (m.release_date IS NULL OR m.release_date <= ?)');
      whereParams.push(currentYear - 2, curatedDay);
    }
    const m = 10;
    const priorC = 7.2;
    return {
      whereSql: clauses.join(' AND '),
      whereParams,
      orderSql: `(
        (CAST(m.vote_count AS REAL) / (m.vote_count + ?)) * m.effective_rating
        + (CAST(? AS REAL) / (m.vote_count + ?)) * ?
      ) DESC, m.vote_count DESC, m.popularity DESC`,
      orderParams: [m, m, m, priorC],
    };
  }

  if (topScope === 'recent') {
    const clauses: string[] = [
      'm.effective_rating > 0',
      'm.release_year >= ?',
      '(m.release_date IS NULL OR m.release_date <= ?)',
      'm.vote_count >= 300',
    ];
    const whereParams: (string | number)[] = [currentYear - 2, curatedDay];
    if (type === 'movie' || type === 'tv') {
      clauses.push('m.media_type = ?');
      whereParams.push(type);
    }
    const m = 1000;
    const priorC = 7.1;
    return {
      whereSql: clauses.join(' AND '),
      whereParams,
      orderSql: `(
        (CAST(m.vote_count AS REAL) / (m.vote_count + ?)) * m.effective_rating
        + (CAST(? AS REAL) / (m.vote_count + ?)) * ?
      ) DESC, m.vote_count DESC, m.popularity DESC`,
      orderParams: [m, m, m, priorC],
    };
  }

  if (type === 'movie') {
    const m = 3000;
    const priorC = 7.2;
    return {
      whereSql: "m.effective_rating > 0 AND m.media_type = 'movie' AND m.vote_count >= 1000",
      whereParams: [],
      orderSql: `(
        (CAST(m.vote_count AS REAL) / (m.vote_count + ?)) * m.effective_rating
        + (CAST(? AS REAL) / (m.vote_count + ?)) * ?
      ) DESC, m.vote_count DESC, m.popularity DESC`,
      orderParams: [m, m, m, priorC],
    };
  }

  if (type === 'tv') {
    const m = 2000;
    const priorC = 7.2;
    return {
      whereSql: "m.effective_rating > 0 AND m.media_type = 'tv' AND m.vote_count >= 800",
      whereParams: [],
      orderSql: `(
        (CAST(m.vote_count AS REAL) / (m.vote_count + ?)) * m.effective_rating
        + (CAST(? AS REAL) / (m.vote_count + ?)) * ?
      ) DESC, m.vote_count DESC, m.popularity DESC`,
      orderParams: [m, m, m, priorC],
    };
  }

  // all_time blended movie + tv leaderboard with distinct vote thresholds & damping
  const priorC = 7.2;
  return {
    whereSql:
      "m.effective_rating > 0 AND ((m.media_type = 'movie' AND m.vote_count >= 1500) OR (m.media_type = 'tv' AND m.vote_count >= 1000))",
    whereParams: [],
    orderSql: `(
      (CAST(m.vote_count AS REAL) / (m.vote_count + CASE WHEN m.media_type = 'tv' THEN 2500 ELSE 3000 END)) * m.effective_rating
      + (CAST(CASE WHEN m.media_type = 'tv' THEN 2500 ELSE 3000 END AS REAL) / (m.vote_count + CASE WHEN m.media_type = 'tv' THEN 2500 ELSE 3000 END)) * ?
    ) DESC, m.vote_count DESC, m.popularity DESC`,
    orderParams: [priorC],
  };
}

function querySingleTop10Board(
  db: CineboxDb,
  opts: TopRatedSpecInput & { userId?: number | null }
): number[] {
  const uid = safeUserId(opts.userId);
  const joinSql =
    uid > 0
      ? `LEFT JOIN userdata.user_states u ON u.user_id = ${uid} AND u.tmdb_id = m.tmdb_id AND u.media_type = m.media_type`
      : '';
  const notSkipped = uid > 0 ? `(u.status IS NULL OR u.status != 'skipped')` : '1=1';
  const primarySpec = buildTopRatedSpec(opts);
  const rows = db
    .prepare(
      `SELECT m.id
       FROM media_items m
       ${joinSql}
       WHERE ${notSkipped}
         AND (${primarySpec.whereSql})
       ORDER BY ${primarySpec.orderSql}
       LIMIT 10`
    )
    .all(...primarySpec.whereParams, ...primarySpec.orderParams) as { id: number }[];

  if (rows.length >= 10 || opts.totalItems <= 50) {
    return rows.map((r) => r.id);
  }

  // Relax vote threshold cleanly on medium libraries so a board is never unexpectedly sparse
  const relaxedClauses: string[] = ['m.effective_rating > 0'];
  const relaxedParams: (string | number)[] = [];
  if (opts.type === 'movie' || opts.type === 'tv') {
    relaxedClauses.push('m.media_type = ?');
    relaxedParams.push(opts.type);
  }
  if (opts.topScope === 'recent') {
    const currentYear = Number(opts.curatedDay.slice(0, 4));
    relaxedClauses.push('m.release_year >= ? AND (m.release_date IS NULL OR m.release_date <= ?)');
    relaxedParams.push(currentYear - 2, opts.curatedDay);
  }

  const m = opts.topScope === 'recent' ? 100 : 200;
  const priorC = 7.2;
  const relaxedRows = db
    .prepare(
      `SELECT m.id
       FROM media_items m
       ${joinSql}
       WHERE ${notSkipped}
         AND (${relaxedClauses.join(' AND ')})
       ORDER BY (
         (CAST(m.vote_count AS REAL) / (m.vote_count + ?)) * m.effective_rating
         + (CAST(? AS REAL) / (m.vote_count + ?)) * ?
       ) DESC, m.vote_count DESC, m.popularity DESC
       LIMIT 10`
    )
    .all(...relaxedParams, m, m, m, priorC) as { id: number }[];

  return relaxedRows.map((r) => r.id);
}

/**
 * Compute all 4 Home Top 10 boards (`recent`, `movie`, `tv`, `all_time`).
 */
export function queryTop10Boards(
  db: CineboxDb,
  opts: { totalItems: number; curatedDay: string; userId?: number | null }
): Record<Top10TabKey, number[]> {
  return {
    recent: querySingleTop10Board(db, {
      totalItems: opts.totalItems,
      type: 'all',
      topScope: 'recent',
      curatedDay: opts.curatedDay,
      userId: opts.userId,
    }),
    movie: querySingleTop10Board(db, {
      totalItems: opts.totalItems,
      type: 'movie',
      topScope: 'all',
      curatedDay: opts.curatedDay,
      userId: opts.userId,
    }),
    tv: querySingleTop10Board(db, {
      totalItems: opts.totalItems,
      type: 'tv',
      topScope: 'all',
      curatedDay: opts.curatedDay,
      userId: opts.userId,
    }),
    all_time: querySingleTop10Board(db, {
      totalItems: opts.totalItems,
      type: 'all',
      topScope: 'all',
      curatedDay: opts.curatedDay,
      userId: opts.userId,
    }),
  };
}
